import { readFileSync } from 'node:fs'
import { afterEach, expect, test, vi } from 'vitest'
import { indexGraph, type Analysis } from '../graph'
import { retrieve } from '../assistant/retrieve'
import { locate } from '../assistant/evidence'
import { compare } from './compare'
import { comparison, openPull, pullUrl, type Pull } from './pull'
import { fixtureGraphs, type History } from './revisions'
import { parseShare, restore, shareUrl, type Selection } from './share'

const data = (id: string): Analysis => JSON.parse(readFileSync('public/fixture/' + id + '.json', 'utf8'))
const { commits } = JSON.parse(readFileSync('public/fixture/history.json', 'utf8')) as History
const [latest, middle, oldest] = commits
const host = { origin: 'https://city.example', pathname: '/maps/' }
const signal = new AbortController().signal
const pull: Pull = {
  repository: 'example/Store', number: 15, title: 'Filter orders', description: 'Untrusted body',
  author: 'dev', headRepository: 'contributor/Store', baseTip: latest.sha, mergeBase: oldest.sha, head: middle.sha,
}
const response = (result: unknown) => new Response(JSON.stringify({ result }) + '\n',
  { headers: { 'Content-Type': 'application/x-ndjson' } })
const selection: Selection = { view: 'after', filter: 'related' }
afterEach(() => vi.unstubAllGlobals())

test('top-level edits have line evidence without fabricated classes or endpoints', () => {
  const before = indexGraph(data(oldest.sha)), after = indexGraph(data(oldest.sha))
  before.sources!['Startup.cs'] = 'var app = Build();\napp.Run();'
  after.sources!['Startup.cs'] = 'var app = Build();\napp.UseRouting();\napp.Run();'
  const review = compare(before, after)
  expect(review.changed).toHaveLength(0)
  expect(review.endpoints.size).toBe(0)
  expect(review.files).toEqual([{ status: 'modified', before: 'Startup.cs', after: 'Startup.cs' }])
  const context = { graph: after, review }
  const edit = retrieve(context, 'What changed?').evidence.find(e => e.ref)!
  expect(edit.fact.text).toContain('app.UseRouting()')
  expect(locate(context, edit.ref!)?.ref).toEqual({ side: 'after', file: 'Startup.cs', line: 2 })
})

test('pull import consumes the exact common ancestor and fork SHA, then shares only public pins and opaque selections', async () => {
  const requests: { action: string; commit?: string; url: string }[] = []
  vi.stubGlobal('fetch', vi.fn(async (_url: string, options: RequestInit) => {
    const req = JSON.parse(String(options.body))
    requests.push(req)
    if (req.action === 'pull') return response(pull)
    const name = req.url.replace('https://github.com/', '')
    return response({ ...data(req.commit), repository: { name, branch: 'pinned', commit: req.commit } })
  }))
  const session = await openPull(pullUrl(pull), signal, () => {})
  expect(requests).toEqual([
    { action: 'pull', url: pullUrl(pull) },
    { action: 'pin', url: 'https://github.com/example/Store', commit: oldest.sha },
    { action: 'pin', url: 'https://github.com/contributor/Store', commit: middle.sha },
  ])
  const { review } = session
  expect(review.changed.map(c => c.owner.name)).toEqual(['OrderRepository'])
  expect(review.changed[0].methods.map(d => d.after!.name)).toEqual(['FindById'])
  expect([...review.endpoints.values()]).toMatchObject([{ verb: 'GET', route: '/api/orders/{id}' }])
  const advice = retrieve({ graph: review.after, review }, 'Which endpoints should I retest?')
  expect(advice.evidence.filter(c => c.tour)).toHaveLength(1)
  expect(advice.evidence.at(-1)?.fact.text).toContain('Consider retesting GET /api/orders/{id}')
  const initial = { ...selection, active: [...review.endpoints.keys()][0], selected: review.changed[0].id }
  const link = shareUrl(session, initial, host)
  expect(link).toContain('https://city.example/maps/#review=1')
  expect(link).not.toMatch(/dev|\.cs|orders|FindById|OrderRepository|Untrusted|contributor|SQL|token/i)
  expect(parseShare(new URL(link).hash)).toMatchObject({ repository: 'example/Store', pr: '15',
    before: oldest.sha, after: middle.sha })
  const restored = await restore(new URL(link).hash, signal, () => {})
  expect(restored.initial).toEqual(initial)
  expect(requests.filter(r => r.action === 'pin')).toHaveLength(2)
})

test('stale PR links never substitute a moved head or download a replacement', async () => {
  const network = vi.fn(async () => response({ ...pull, head: latest.sha }))
  vi.stubGlobal('fetch', network)
  await expect(openPull(pullUrl(pull), signal, () => {}, { before: oldest.sha, after: middle.sha })).rejects.toThrow(/stale/)
  expect(network).toHaveBeenCalledOnce()
})

test('a locally loaded snapshot cannot publish arbitrary repository names or paths', () => {
  const graphs = [oldest, middle].map(revision => ({ revision, graph: indexGraph({
    ...data(revision.sha), repository: { name: 'private/example', branch: 'main', commit: revision.sha },
  }) }))
  const session = comparison([graphs[0], graphs[1]])
  expect(() => shareUrl(session, selection, host)).toThrow(/verified public/)
  expect(fixtureGraphs.has(graphs[0].graph)).toBe(false)
})

test('rejects malformed, ambiguous or unsupported links before networking', async () => {
  const network = vi.fn()
  vi.stubGlobal('fetch', network)
  const start = '#review=1&repo=store&from=' + oldest.sha + '&to=' + middle.sha + '&view=changes&filter=all'
  for (const bad of [start + '&pr=5', start + '&repo=demo', start + '&file=foo', start + '&building=abc',
    start.replace('store', 'x/..'), start.replace('changes', 'surprise'), start.replace('review=1', 'review=2'),
    start.replace(oldest.sha, 'main')]) await expect(restore(bad, signal, () => {})).rejects.toThrow(/invalid/)
  expect(network).not.toHaveBeenCalled()
})

test('a missing or mismatched archive never opens a comparison', async () => {
  const before = 'e'.repeat(40)
  vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(response({ ...pull, mergeBase: before }))
    .mockResolvedValueOnce(response({ ...data(oldest.sha), repository: { name: pull.repository, commit: oldest.sha } })))
  await expect(openPull(pullUrl(pull), signal, () => {})).rejects.toThrow(/unavailable.*pinned/)
})
