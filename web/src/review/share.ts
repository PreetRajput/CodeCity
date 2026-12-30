import type { View, Filter } from './map'
import { comparison, openPull, publicPair, pullUrl, staticDemo, validName, validSha } from './pull'
import { fixtureGraphs, fixtureSnapshot, history, publicGraphs } from './revisions'

type Review = ReturnType<typeof comparison>
export type Selection = { view: View; filter: Filter; active?: string; selected?: string }
export type Session = Review & { initial?: Selection }
const views: View[] = ['changes', 'before', 'after']
const filters: Filter[] = ['all', 'related', 'changed', 'added', 'removed', 'modified']
const keys = ['review', 'repo', 'pr', 'from', 'to', 'view', 'filter', 'endpoint', 'building']
const invalid = () => new Error('This review link is invalid or uses an unsupported version. Ask for a new link.')

// A compact public selection key, not a security token. Never serialize an ID
// directly because project-qualified IDs contain paths. Reject ambiguous keys.
function selectionKey(id: string) {
  let hash = 14695981039346656037n
  for (let i = 0; i < id.length; i++) hash = BigInt.asUintN(64, (hash ^ BigInt(id.charCodeAt(i))) * 1099511628211n)
  return hash.toString(16).padStart(16, '0')
}

function lookup(ids: Iterable<string>, key: string | null) {
  if (!key) return
  const matches = [...ids].filter(id => selectionKey(id) === key)
  if (matches.length !== 1) throw new Error('The saved selection no longer matches this graph. Request a new review link.')
  return matches[0]
}

export function shareUrl(session: Session, selection: Selection, location: Pick<Location, 'origin' | 'pathname'>) {
  const { pair, pull, review } = session
  if (!/^https?:\/\//.test(location.origin) || !pair.every(s => validSha(s.revision.sha)))
    throw new Error('This review needs a web address and two pinned commits.')
  const local = pair.every(s => fixtureGraphs.has(s.graph))
  const repo = local ? 'store' : pair[0].graph.repository?.name
  if (!repo || (!local && (!pair.every(s => publicGraphs.has(s.graph)) || !validName(repo) ||
    !pair.every(s => s.graph.repository?.commit === s.revision.sha) ||
    (pull?.headRepository ?? repo).toLowerCase() !== pair[1].graph.repository?.name.toLowerCase())))
    throw new Error('Only the bundled demo and verified public GitHub snapshots can be shared.')
  const params = new URLSearchParams({ review: '1', repo, from: pair[0].revision.sha, to: pair[1].revision.sha,
    view: selection.view, filter: selection.filter })
  if (pull) params.set('pr', String(pull.number))
  if (selection.active) {
    const key = selectionKey(selection.active)
    lookup(review.endpoints.keys(), key)
    params.set('endpoint', key)
  }
  if (selection.selected) {
    const key = selectionKey(selection.selected)
    lookup(review.classes.keys(), key)
    params.set('building', key)
  }
  return location.origin + location.pathname + '#' + params
}

export function parseShare(hash: string) {
  if (!hash.startsWith('#review=') || hash.length > 600) throw invalid()
  const p = new URLSearchParams(hash.slice(1))
  p.forEach((_, key) => { if (!keys.includes(key) || p.getAll(key).length !== 1) throw invalid() })
  const repository = p.get('repo') ?? ''
  const before = p.get('from') ?? '', after = p.get('to') ?? ''
  const view = p.get('view') as View, filter = p.get('filter') as Filter
  const pr = p.get('pr'), endpoint = p.get('endpoint'), building = p.get('building')
  if (p.get('review') !== '1' || (repository !== 'store' && !validName(repository)) ||
    !validSha(before) || !validSha(after) || !views.includes(view) || !filters.includes(filter) ||
    (pr !== null && (repository === 'store' || !/^[1-9][0-9]{0,9}$/.test(pr) || Number(pr) > 2147483647)) ||
    [endpoint, building].some(value => value !== null && !/^[a-f0-9]{16}$/.test(value))) throw invalid()
  return { repository, before, after, view, filter, pr, endpoint, building }
}

export async function restore(hash: string, signal: AbortSignal, progress: (text: string) => void): Promise<Session> {
  const data = parseShare(hash)
  const { repository, before, after, view, filter, pr } = data
  let session: Review
  if (repository === 'store') {
    const { commits } = await history(null, 1, signal, progress)
    const a = commits.find(c => c.sha === before), b = commits.find(c => c.sha === after)
    if (!a || !b) throw new Error('This shared fixture revision is unavailable. Ask for a link from the current demo.')
    session = comparison([await fixtureSnapshot(a, signal), await fixtureSnapshot(b, signal)])
  } else {
    if (staticDemo) throw new Error('Public GitHub reviews require the local analyzer. This site only contains the StoreApi demo.')
    session = pr ? await openPull(pullUrl({ repository, number: Number(pr) }), signal, progress, data)
      : await publicPair(repository, before, after, signal, progress)
  }
  const active = lookup(session.review.endpoints.keys(), data.endpoint)
  const selected = lookup(session.review.classes.keys(), data.building)
  return { ...session, initial: { view, filter, active, selected } }
}
