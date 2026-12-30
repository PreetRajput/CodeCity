import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import { indexGraph, type Analysis } from '../graph'
import { compare } from './compare'
import { lineDiff } from './diff'
import { explain } from './impact'
import { cityView, colors, planCity } from './map'
import { SnapshotCache, type History } from './revisions'

// These are Roslyn results over actual git archive output from scripts/fixture.mjs.
const load = <T>(id: string): T => JSON.parse(readFileSync('public/fixture/' + id + '.json', 'utf8'))
const [head, middle, base] = load<History>('history').commits.map(revision =>
  ({ revision, graph: indexGraph(load<Analysis>(revision.sha)) }))
const review = compare(base.graph, head.graph)
const find = (name: string) => review.changed.find(c => c.owner.name === name)!

test('classifies all and only edited declarations, including additions and removals in reverse', () => {
  expect(review.changed.map(c => c.status + ' ' + c.owner.name).sort()).toEqual([
    'added SearchTerm', 'modified OrderRepository', 'modified ProductService',
    'modified ProductsController', 'removed LegacySearch',
  ])
  const reversed = compare(head.graph, base.graph)
  expect(reversed.classes.get(find('LegacySearch').id)?.status).toBe('added')
  expect(reversed.classes.get(find('SearchTerm').id)?.status).toBe('removed')
  expect(compare(base.graph, base.graph).changed).toEqual([])
})

test('binds the dependency swap to ProductService.Search and tracks old and new routes separately', () => {
  const product = find('ProductService')
  expect(product.methods.map(m => m.after?.name)).toEqual(['Search'])
  expect(review.dependencies.map(d => [d.owner.name, d.link.status, (d.link.before ?? d.link.after)?.owner.name]))
    .toEqual([['ProductService', 'removed', 'LegacySearch'], ['ProductService', 'added', 'SearchTerm']])
  expect(find('ProductsController').endpoints.map(e => [e.status, (e.before ?? e.after)?.route]))
    .toEqual([['removed', '/api/products'], ['added', '/api/products/search']])
  expect([...review.endpoints.values()].map(e => e.verb + ' ' + e.route).sort()).toEqual([
    'GET /api/orders/{id}', 'GET /api/products', 'GET /api/products/search',
  ])
  expect([...review.head.endpoints.values()].some(e => e.route === '/api/products')).toBe(false)
  expect([...review.base.endpoints.values()].some(e => e.route === '/api/products/search')).toBe(false)
})

test('shows the exact changed source and both line numbers, with absent sides blank', () => {
  const order = find('OrderRepository')
  const diff = lineDiff(review.before, review.after, order.before, order.after)
  expect([diff.limited, diff.added, diff.removed]).toEqual([false, 1, 1])
  const row = diff.rows.find(r => !r.same)!
  expect(row.left).toMatchObject({ file: 'Data/OrderRepository.cs', number: 11 })
  expect(row.right?.number).toBe(11)
  expect(row.left?.text).toContain('id = @id"')
  expect(row.right?.text).toContain('id = @id AND quantity > 0"')
  const added = lineDiff(review.before, review.after, undefined, find('SearchTerm').after)
  expect(added.rows.every(r => !r.left && r.right)).toBe(true)
})

test('a single repository method edit reaches just one action through the two actual call sites', () => {
  const result = compare(base.graph, middle.graph)
  expect(result.changed.map(c => c.owner.name)).toEqual(['OrderRepository'])
  expect(result.changed[0].methods.map(d => d.before?.name)).toEqual(['FindById'])
  expect(result.endpoints.size).toBe(1)
  const [endpoint] = result.endpoints.values()
  expect(endpoint).toMatchObject({ verb: 'GET', route: '/api/orders/{id}' })
  for (const impact of [result.base, result.head]) {
    const path = explain(impact, endpoint.methodId)!
    expect(path.steps.map(s => s.owner.name + '.' + s.method.name)).toEqual([
      'OrdersController.GetById', 'OrderService.GetById', 'OrderRepository.FindById',
    ])
    expect(path.steps.map(s => s.incoming?.confidence)).toEqual([undefined, 'verified', 'inferred'])
    expect(path.confidence).toBe('inferred')
    expect(path.steps[2].incoming?.evidence).toContain('AddScoped<IOrderRepository, OrderRepository>')
    for (const { incoming, method } of path.steps.slice(1)) {
      const { file, line } = incoming!.location
      expect(impact.graph.sources![file].split('\n')[line - 1]).toContain('.' + method.name + '(')
    }
    expect(impact.causes.size).toBe(3)
  }
})

test('keeps lots fixed across views and filters without mutating either source graph', () => {
  const plan = planCity(review)
  const before = cityView(plan, review, 'before', 'all')
  const after = cityView(plan, review, 'after', 'all')
  for (const [id, lot] of before.buildings) {
    if (after.buildings.has(id)) expect(after.buildings.get(id)?.center).toEqual(lot.center)
  }
  const changed = cityView(plan, review, 'changes', 'changed')
  expect(changed.buildings.size).toBe(5)
  for (const c of review.changed) expect(changed.buildings.get(c.id)?.color).toBe(colors[c.status])
  expect(cityView(plan, review, 'after', 'removed').buildings.size).toBe(0)
  expect(cityView(plan, review, 'before', 'added').buildings.size).toBe(0)
  expect(cityView(plan, review, 'changes', 'related').buildings.size).toBeLessThan(plan.buildings.size)
})

test('a bound model reference identifies a dependent method without manufacturing a call', () => {
  const original = load<Analysis>(base.revision.sha)
  const changed = structuredClone(original)
  const model = changed.classes.find(c => c.name === 'Order')!
  // Simulate a change in the property surface while keeping the bound fixture methods.
  model.surface = 'changed'
  const result = compare(indexGraph(original), indexGraph(changed))
  const get = changed.endpoints.find(e => e.verb === 'GET' && e.route === '/api/orders/{id}')!
  const path = explain(result.head, get.methodId)!
  expect(path.reference).toBe(model.id)
  expect(path.steps).toHaveLength(1)
  expect(path.steps[0].incoming).toBeUndefined()
  expect(path.confidence).toBe('verified')
  expect([...result.endpoints.values()].some(e => e.route.startsWith('/api/products'))).toBe(false)
})

test('large diffs stop without returning a misleading partial edit count', () => {
  const cls = find('SearchTerm').owner
  const file = cls.location.file
  const text = '\n'.repeat(51000)
  const graph = { ...review.after, sources: { [file]: text } }
  const giant = { ...cls, declarations: [{ file, start: 0, end: text.length, line: 1 }] }
  expect(lineDiff(review.before, graph, undefined, giant)).toMatchObject({ limited: true, rows: [] })
})

test('cache keys include repository and exact SHA, and evict by recency and byte budget', () => {
  const cache = new SnapshotCache(2, 10)
  cache.put('a/b', base, 4)
  cache.put('c/d', base, 4)
  expect(cache.get('A/B', base.revision.sha.toUpperCase())).toBe(base)
  cache.put('a/b', middle, 4)
  expect(cache.get('c/d', base.revision.sha)).toBeUndefined()
  expect(cache.list('a/b')).toEqual([base, middle])
  cache.put('a/b', head, 7)
  expect(cache.list('a/b')).toEqual([head])
  cache.put('a/b', base, 11)
  expect(cache.list('a/b')).toEqual([head])
})
