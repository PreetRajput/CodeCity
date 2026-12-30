import { indexGraph, type Analysis, type Graph } from '../graph'

export type Revision = { sha: string; message: string; author: string; date: string }
export type History = { commits: Revision[]; more: boolean }
export type Snapshot = { graph: Graph; revision: Revision }
type Progress = (label: string) => void
type Repository = NonNullable<Analysis['repository']>

const lengths = new WeakMap<object, number>()
const analysisSize = (data: Analysis) => (lengths.get(data) ?? JSON.stringify(data).length) * 2

export async function request<T>(body: object, signal: AbortSignal, progress: Progress): Promise<T> {
  const response = await fetch('/__codecity/import', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal,
  })
  if (!response.body || !response.headers.get('Content-Type')?.includes('application/x-ndjson'))
    throw new Error('The analyzer is unavailable. Start the full CodeCity server and retry.')
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
  let buffer = ''
  let result: T | undefined
  // Wait for worker exit before a second revision takes the single worker slot.
  while (true) {
    const { done, value } = await reader.read()
    if (done) {
      if (!result) throw new Error('The analyzer stopped before finishing. Try a smaller repository.')
      return result
    }
    let start = 0, end
    while ((end = value.indexOf('\n', start)) >= 0) {
      const line = buffer + value.slice(start, end)
      const event = JSON.parse(line)
      buffer = ''
      start = end + 1
      if (event.error) throw new Error(event.error)
      if (event.progress) progress(event.progress)
      if (event.result) {
        result = event.result
        // Reuse the received size for cache eviction without reserializing the graph.
        if (typeof result === 'object' && result !== null) lengths.set(result, line.length)
      }
    }
    buffer += value.slice(start)
  }
}

type Entry = { snapshot: Snapshot; size: number }
const key = (repo: string, sha: string) => repo.toLowerCase() + '@' + sha.toLowerCase()

// Session-only LRU. The byte budget is measured on the serialized snapshot,
// excluding JS object overhead and the active pair held by the review.
export class SnapshotCache {
  private entries = new Map<string, Entry>()
  private used = 0
  constructor(private capacity = 4, private budget = 64 * 1024 * 1024) {}

  get(repo: string, sha: string) {
    const id = key(repo, sha), item = this.entries.get(id)
    if (item) {
      this.entries.delete(id)
      this.entries.set(id, item)
      return item.snapshot
    }
  }

  list(repo: string) {
    return [...this.entries].filter(([id]) => id.startsWith(repo.toLowerCase() + '@'))
      .map(([, entry]) => entry.snapshot)
  }

  put(repo: string, snapshot: Snapshot, size: number) {
    const id = key(repo, snapshot.revision.sha)
    this.used -= this.entries.get(id)?.size ?? 0
    this.entries.delete(id)
    if (size > this.budget) return
    this.entries.set(id, { snapshot, size })
    this.used += size
    while (this.used > this.budget || this.entries.size > this.capacity) {
      const oldest = this.entries.keys().next().value!
      this.used -= this.entries.get(oldest)!.size
      this.entries.delete(oldest)
    }
  }
}

export const snapshots = new SnapshotCache()
// Provenance belongs to the loader, never to fields in local analysis.json.
export const publicGraphs = new WeakSet<Graph>()
export const fixtureGraphs = new WeakSet<Graph>()
const pinnedGraphs = new WeakSet<Graph>()
export const fixture = 'local:StoreApi'
export const repoUrl = (name: string) => 'https://github.com/' + name

async function local<T>(file: string, signal: AbortSignal): Promise<T> {
  const response = await fetch(import.meta.env.BASE_URL + 'fixture/' + file + '.json', { signal, cache: 'no-store' })
  if (!response.ok || !response.headers.get('content-type')?.includes('application/json'))
    throw new Error('Run npm run analyze to generate the StoreApi Git fixture, then reload.')
  return response.json()
}

export function history(repo: Repository | null | undefined, page: number, signal: AbortSignal, progress: Progress) {
  if (!repo) return local<History>('history', signal)
  return request<History>({ action: 'history', url: repoUrl(repo.name), page, branch: repo.branch,
    commit: repo.commit }, signal, progress)
}

export async function analyze(url: string, branch: string, revision: Revision, signal: AbortSignal, progress: Progress) {
  const sha = revision.sha.toLowerCase()
  if (!/^[0-9a-f]{40}$/.test(sha)) throw new Error('Enter a full 40-character commit SHA.')
  const match = /^https:\/\/github\.com\/([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/i.exec(url.trim())
  const cached = match && snapshots.get(match[1], sha)
  if (cached && !pinnedGraphs.has(cached.graph) && cached.graph.repository?.branch === branch)
    return { graph: cached.graph, revision }
  const data = await request<Analysis>({ action: 'analyze', url, branch, commit: sha }, signal, progress)
  if (data.repository?.commit !== sha) throw new Error('The returned snapshot does not match the selected revision.')
  const snapshot = { graph: indexGraph(data), revision }
  publicGraphs.add(snapshot.graph)
  snapshots.put(data.repository.name, snapshot, analysisSize(data))
  return snapshot
}

export async function pinned(name: string, revision: Revision, signal: AbortSignal, progress: Progress) {
  const cached = snapshots.get(name, revision.sha)
  if (cached && publicGraphs.has(cached.graph)) return { graph: cached.graph, revision }
  const data = await request<Analysis>({ action: 'pin', url: repoUrl(name), commit: revision.sha }, signal, progress)
  if (data.repository?.name.toLowerCase() !== name.toLowerCase() || data.repository.commit !== revision.sha)
    throw new Error('The returned snapshot does not match the pinned repository and revision.')
  const snapshot = { graph: indexGraph(data), revision }
  pinnedGraphs.add(snapshot.graph)
  publicGraphs.add(snapshot.graph)
  snapshots.put(name, snapshot, analysisSize(data))
  return snapshot
}

export async function resolveSnapshot(current: Graph, revision: Revision, signal: AbortSignal, progress: Progress) {
  const repo = current.repository
  if (repo?.commit === revision.sha) return { graph: current, revision }
  const cached = snapshots.get(repo?.name ?? fixture, revision.sha)
  if (cached) return { graph: cached.graph, revision }
  if (repo && pinnedGraphs.has(current)) return pinned(repo.name, revision, signal, progress)
  if (repo) return analyze(repoUrl(repo.name), repo.branch, revision, signal, progress)
  return fixtureSnapshot(revision, signal)
}

export async function fixtureSnapshot(revision: Revision, signal: AbortSignal) {
  const cached = snapshots.get(fixture, revision.sha)
  if (cached) return cached
  if (!/^[a-f0-9]{40}$/.test(revision.sha)) throw new Error('Invalid fixture revision.')
  const data = await local<Analysis>(revision.sha, signal)
  const snapshot = { graph: indexGraph(data), revision }
  fixtureGraphs.add(snapshot.graph)
  snapshots.put(fixture, snapshot, JSON.stringify(data).length * 2)
  return snapshot
}
