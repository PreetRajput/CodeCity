import { describe, expect, it } from 'vitest'
import { layout } from './city/layout'
import { allFilters, githubSource, indexGraph, matches, scope, trace, type Call, type CodeClass } from './graph'

const location = { file: 'Fixture.cs', line: 1 }
const get = { verb: 'GET', route: '/api/orders/{id}', methodId: 'get' }
const post = { verb: 'POST', route: '/api/orders', methodId: 'post' }

function codeClass(namespace: string, name: string, methods: string[], dependencies: string[] = []): CodeClass {
  return {
    id: namespace + '.' + name, name, namespace, dependencies, location,
    kind: namespace === 'Api.Controllers' ? 'controller' : 'class',
    methods: methods.map(id => ({ id, name: id, signature: id + '()', location })),
  }
}

const classes = [
  codeClass('Api.Controllers', 'Orders', ['get', 'post'], ['Api.Services.Orders']),
  codeClass('Api.Services', 'Orders', ['lookup']),
  codeClass('Api.Services', 'Inventory', ['check']),
  codeClass('Store.Data', 'Database', ['query']),
  codeClass('Audit.Data', 'Database', []),
]
const empty = { project: 'Fixture', classes: [], endpoints: [], calls: [], diagnostics: [] }

function call(from: string, to: string, confidence: Call['confidence'] = 'verified'): Call {
  return { from, to, confidence, location, evidence: confidence === 'verified' ? 'direct' : 'DI registration' }
}

function graph(...calls: Call[]) {
  return indexGraph({ ...empty, classes, endpoints: [get, post], calls })
}

describe('endpoint traces', () => {
  it('keeps branches separate even when both reach the same database method', () => {
    const viaDi = call('lookup', 'query', 'inferred')
    const result = trace(graph(call('get', 'lookup'), call('get', 'check'), viaDi, call('check', 'query')), get)

    expect(result.paths.map(path => path.steps.map(step => step.method.id))).toEqual([
      ['get', 'lookup', 'query'],
      ['get', 'check', 'query'],
    ])
    const [first, second] = result.paths
    expect(first.steps[2].incoming).toEqual(viaDi)
    expect(second.steps[2].incoming?.confidence).toBe('verified')
    expect(result.paths.every(path => !path.cycle)).toBe(true)
    expect(result.truncated).toBe(false)
  })

  it('ends a recursive branch at the repeated method and continues its sibling', () => {
    const { paths, truncated } = trace(graph(call('get', 'lookup'), call('lookup', 'get'), call('lookup', 'query')), get)
    expect(paths.map(path => [path.cycle, ...path.steps.map(s => s.method.id)])).toEqual([
      [true, 'get', 'lookup', 'get'],
      [false, 'get', 'lookup', 'query'],
    ])
    expect(truncated).toBe(false)
  })

  it('does not follow class dependencies or calls from a different controller action', () => {
    const indexed = graph(call('get', 'lookup'))
    const { paths } = trace(indexed, post)
    expect(paths).toHaveLength(1)
    expect(paths[0].steps.map(s => s.method.id)).toEqual(['post'])
    expect(paths[0].steps[0].incoming).toBeUndefined()
    expect(trace(indexed).paths).toEqual([])
  })

  it('rejects a call that refers to an unknown method', () => {
    expect(() => graph(call('get', 'missing'))).toThrow(/unknown method/i)
  })

  it('rejects ambiguous IDs instead of silently discarding a class or method', () => {
    const duplicateMethod = codeClass('Api.Services', 'Another', ['lookup'])
    expect(() => indexGraph({ ...empty, classes: [...classes, classes[0]] })).toThrow(/ambiguous class/i)
    expect(() => indexGraph({ ...empty, classes: [...classes, duplicateMethod] })).toThrow(/ambiguous method/i)
  })
})

it('matches every search word across verb, route and action, ignoring case and whitespace', () => {
  const fields = [get.verb, get.route, 'OrdersController.GetById']
  expect(matches('  byId   /API/orders  get ', ...fields)).toBe(true)
  expect(matches('post orders', ...fields)).toBe(false)
  expect(matches(' ', ...fields)).toBe(true)
})

it('keeps the camera span finite even with no classes to draw', () => {
  const city = layout(indexGraph(empty))
  expect(city.districts).toEqual([])
  expect(city.buildings.size).toBe(0)
  expect(Number.isFinite(city.span)).toBe(true)
})

it('indexes incoming and outgoing dependencies without counting repeated calls twice', () => {
  const g = graph(call('get', 'lookup'), call('post', 'lookup'), call('lookup', 'query', 'inferred'))
  expect(scope(g, allFilters).dependencies).toBe(2)
  expect(g.neighbors.get('Api.Services.Orders')?.incoming).toEqual([{ owner: classes[0], confidence: 'verified' }])
  expect(g.neighbors.get('Store.Data.Database')?.incoming).toEqual([{ owner: classes[1], confidence: 'inferred' }])
})

it('stops at hidden methods without synthesizing a shortcut', () => {
  const g = graph(call('get', 'lookup'), call('lookup', 'query', 'inferred'))
  const subset = scope(g, { ...allFilters, namespace: 'Api.Controllers' })
  expect(subset.endpoints).toHaveLength(2)
  expect(subset.dependencies).toBe(0)
  const { paths, outside } = trace(g, get, subset.classes)
  expect(outside).toBe(true)
  expect(paths[0].steps.map(s => s.method.id)).toEqual(['get'])
})

it('encodes each source path segment at the pinned revision', () => {
  const repository = { name: 'org/repo', branch: 'feature/demo', commit: '1'.repeat(40) }
  expect(githubSource(indexGraph({ ...empty, repository }), { file: 'src/Foo #1.cs', line: 27 }))
    .toBe('https://github.com/org/repo/blob/' + repository.commit + '/src/Foo%20%231.cs#L27')
})

it('packs a large mixed-size city into unique lots within camera bounds', () => {
  const many = Array.from({ length: 1500 }, (_, i) => codeClass('Api.Area' + (i < 280 ? 0 : i % 121), 'Class' + i, []))
  const city = layout(indexGraph({ ...empty, classes: many }))
  const lots = [...city.buildings.values()]
  expect(new Set(lots.map(l => l.center.join(','))).size).toBe(1500)
  expect(lots.every(({ center: [x, , z] }) => Math.abs(x - z) * Math.SQRT2 < city.span)).toBe(true)
})

it('maps each namespace and class exactly once, including duplicate short names and a class with no methods', () => {
  const { districts, buildings } = layout(graph())
  expect(districts.map(d => d.name).sort()).toEqual(['Api.Controllers', 'Api.Services', 'Audit.Data', 'Store.Data'])
  expect(new Set(districts.map(d => d.label)).size).toBe(districts.length)
  const lots = districts.flatMap(d => d.buildings)
  expect(lots.map(b => b.owner.id).sort()).toEqual(classes.map(c => c.id).sort())
  expect(new Set(lots.map(b => b.center.join(','))).size).toBe(classes.length)
  for (const district of districts) {
    for (const lot of district.buildings) {
      expect(lot.owner.namespace).toBe(district.name)
      expect(buildings.get(lot.owner.id)).toBe(lot)
    }
  }
})
