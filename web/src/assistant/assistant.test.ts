import { readFileSync } from 'node:fs'
import { test, expect } from 'vitest'
import { indexGraph, type Analysis } from '../graph'
import { compare } from '../review/compare'
import { retrieve } from './retrieve'
import { locate, resolveTour } from './evidence'
import { maxContext, validChoice, validPrompt } from './protocol'

const read = <T>(path: string): T => JSON.parse(readFileSync('public/' + path + '.json', 'utf8'))
const sample = () => read<Analysis>('analysis')
const graph = indexGraph(sample())
const lookup = 'Walk me through GET /api/orders/{id}'
const { evidence, prompt } = retrieve({ graph }, lookup)

test('selects only the relevant endpoint chain and cites the actual dependency registration', () => {
  expect(validPrompt(prompt)).toBe(true)
  expect(JSON.stringify(prompt)).not.toMatch(/InventoryService|CustomerService|ConnectionString|LegacySearch/)
  expect(JSON.stringify(prompt)).toContain('AddScoped<IOrderRepository, OrderRepository>')
  const tour = resolveTour({ graph }, evidence[0].tour!)!
  expect(tour.path.steps.map(s => s.owner.name)).toEqual([
    'OrdersController', 'OrderService', 'OrderRepository', 'StoreDatabase',
  ])
  expect(tour.path.steps.map(s => s.incoming?.confidence)).toEqual([undefined, 'verified', 'inferred', 'verified'])
  const entry = evidence.find(c => c.ref?.file === 'Data/OrderRepository.cs')!
  expect(entry.ref?.line).toBe(10)
  expect(locate({ graph }, entry.ref!)?.method?.name).toBe('FindById')
  expect(graph.sources![entry.ref!.file].split('\n')[entry.ref!.line - 1]).toContain('FindById')
})

test('rejects invented IDs, valid methods in the wrong order, incorrect owners, stale sides and invalid lines', () => {
  const { ref, tour } = evidence[0]
  expect(resolveTour({ graph }, { ...tour!, methods: [...tour!.methods].reverse() })).toBeUndefined()
  expect(resolveTour({ graph }, { ...tour!, methods: ['missing'] })).toBeUndefined()
  expect(resolveTour({ graph }, { ...tour!, endpoint: 'missing' })).toBeUndefined()
  expect(locate({ graph }, { ...ref!, ownerId: evidence[1].ref!.ownerId })).toBeUndefined()
  expect(locate({ graph }, { ...ref!, side: 'before' })).toBeUndefined()
  expect(locate({ graph }, { ...ref!, line: 1 })).toBeUndefined()
  expect(locate({ graph }, { ...ref!, line: 99999 })).toBeUndefined()
  expect(locate({ graph }, { ...ref!, file: '../missing.cs' })).toBeUndefined()
  expect(validChoice({ id: 'E1', show: 'walk' }, prompt.facts)).toBe(true)
  for (const proposal of [{ id: 'E2', show: 'walk' }, { id: 'E999', show: 'quote' },
    { id: 'E1', show: 'shell' }, { id: 'E1', show: 'walk', method: 'fake' }])
    expect(validChoice(proposal, prompt.facts)).toBe(false)
})

test('compares the generated Git snapshots with separate observations, possible impact and pinned lines', () => {
  const { commits } = read<{ commits: { sha: string }[] }>('fixture/history')
  const load = (n: number) => indexGraph(read<Analysis>('fixture/' + commits[n].sha))
  const review = compare(load(2), load(0))
  const context = { graph: review.after, review }
  const answer = retrieve(context, 'What changed between these commits?')
  expect(answer.evidence[0].fact.text).toContain('1 added, 1 removed and 3 modified')
  const change = answer.evidence.find(c => c.ref?.file === 'Data/OrderRepository.cs')!
  expect(change.fact.kind).toBe('Observed')
  expect(change.fact.text).toContain('OrderRepository.FindById()')
  expect(change.fact.excerpt).toContain('AND quantity > 0')
  expect(change.fact.text).toContain('quantity to be greater than 0')
  expect(locate(context, change.ref!)?.ref).toMatchObject({ side: 'after', line: 11 })
  const affected = answer.evidence.filter(c => c.fact.kind === 'Potential impact')
  expect(affected).toHaveLength(3)
  for (const entry of affected) {
    expect(resolveTour(context, entry.tour!)).toBeDefined()
    expect(entry.fact.text).not.toMatch(/broken|will fail/i)
  }
  const removed = affected.find(c => c.tour!.side === 'before')!
  expect(resolveTour(context, { ...removed.tour!, side: 'after' })).toBeUndefined()
})

test('retrieves auth markers from top-level source without claiming a policy ran or exposing an assignment', () => {
  expect(retrieve({ graph }, 'Where is authentication?').evidence[0].fact.kind).toBe('Coverage')
  const data = sample()
  data.sources!['Program.cs'] += '\napp.UseAuthentication();\nvar password = "do-not-send";'
  const other = indexGraph(data)
  const result = retrieve({ graph: other }, 'How is login configured?')
  expect(result.evidence[0].fact.text).toContain('UseAuthentication')
  expect(locate({ graph: other }, result.evidence[0].ref!)?.ref.file).toBe('Program.cs')
  expect(JSON.stringify(result.prompt)).not.toContain('do-not-send')
  expect(result.evidence.at(-1)?.fact.kind).toBe('Coverage')
})

test('uses bounded previous questions on follow-ups and admits missing evidence', () => {
  const recent = Array.from({ length: 10 }, () => ({ question: 'Describe ProductService', answer: 'a'.repeat(1000) }))
  const result = retrieve({ graph }, 'What depends on it?', recent)
  expect(result.evidence[0].fact.text).toContain('ProductService')
  expect(result.prompt.recent).toHaveLength(3)
  expect(JSON.stringify(result.prompt).length).toBeLessThanOrEqual(maxContext)
  expect(validPrompt({ ...prompt, question: 'a'.repeat(901) })).toBe(false)
  expect(retrieve({ graph }, 'GET /imaginary').evidence[0].fact.kind).toBe('Coverage')
  expect(retrieve({ graph }, 'GET /api/orders/missing').evidence[0].fact.kind).toBe('Coverage')
  expect(retrieve({ graph }, 'PATCH /api/orders').evidence[0].fact.kind).toBe('Coverage')
  const arbitrary = { ...prompt, tools: [] }
  expect(validPrompt(arbitrary)).toBe(false)
})
