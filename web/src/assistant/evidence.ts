import { trace, type CodeClass, type Endpoint, type Graph, type Location, type Method, type Path } from '../graph'
import { endpointKey, explain } from '../review/impact'
import type { Comparison } from '../review/compare'
import type { Fact } from './protocol'

export interface Context {
  graph: Graph
  endpoint?: Endpoint
  selected?: CodeClass
  method?: Method
  review?: Comparison
  revisions?: string
  side?: 'before' | 'after'
}
export type Side = 'current' | 'before' | 'after'
export type Reference = Location & { side: Side; ownerId?: string; methodId?: string }
export interface Tour {
  side: Side
  endpoint: string
  methods: string[]
  branch: number
}
export type Evidence = { fact: Fact; ref?: Reference; tour?: Tour }
export type Jump = { graph: Graph; ref: Reference; owner?: CodeClass; method?: Method }
export type Walk = { endpoint: Endpoint; branch: number; path: Path; tour: Tour }

export function graphAt(context: Context, side: Side) {
  if (side === 'current') return context.review ? undefined : context.graph
  return context.review?.[side]
}

export function locate(context: Context, ref: Reference): Jump | undefined {
  const graph = graphAt(context, ref.side)
  const file = graph?.sources?.[ref.file]
  if (!graph || typeof file !== 'string' || !Number.isInteger(ref.line) || ref.line < 1 ||
    ref.line > file.split(/\r\n?|\n/).length) return
  const owner = ref.ownerId ? graph.classes.get(ref.ownerId) : undefined
  const step = ref.methodId ? graph.methods.get(ref.methodId) : undefined
  if (ref.ownerId && !owner || ref.methodId && (!step || step.owner !== owner)) return
  for (const item of [owner, step?.method]) {
    if (!item) continue
    const contained = item.declarations?.some(d => d.file === ref.file && ref.line >= d.line &&
      ref.line < d.line + file.slice(d.start, d.end).split(/\r\n?|\n/).length)
    if (!contained && (item.location.file !== ref.file || item.location.line !== ref.line)) return
  }
  return { graph, ref, owner, method: step?.method }
}

// Recompute the precise branch on the selected graph. A list of known method
// IDs alone is insufficient evidence of an actual directed call sequence.
export function resolveTour(context: Context, tour: Tour): Walk | undefined {
  const graph = graphAt(context, tour.side)
  if (!graph || !Number.isInteger(tour.branch) || tour.branch < 0 || tour.branch >= 64) return
  const endpoint = graph.endpoints.find(e => endpointKey(e) === tour.endpoint)
  if (!endpoint) return
  const impact = tour.side === 'before' ? context.review?.base : context.review?.head
  if (impact && (!impact.endpoints.has(tour.endpoint) || tour.branch !== 0)) return
  const path = impact ? explain(impact, endpoint.methodId) : trace(graph, endpoint).paths[tour.branch]
  if (!path || !path.steps.length || path.steps.length > 64 || tour.methods.length !== path.steps.length) return
  if (!path.steps.every(({ owner, method, incoming }, i) => method.id === tour.methods[i] &&
    graph.classes.get(owner.id) === owner && graph.methods.get(method.id)?.owner === owner &&
    (!i || (incoming && incoming.from === tour.methods[i - 1] && incoming.to === method.id &&
      graph.calls.get(incoming.from)?.includes(incoming))))) return
  return { endpoint, path, tour, branch: tour.branch }
}
