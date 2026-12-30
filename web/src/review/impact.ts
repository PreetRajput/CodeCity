import type { Call, Endpoint, Graph, Path, Step } from '../graph'
import type { Change } from './compare'

export const endpointKey = (e: Endpoint) => JSON.stringify([e.methodId, e.verb, e.route])

type Cause = { reason: string; reference?: string; next?: Call }
export type Explanation = Path & { reason: string; reference?: string; confidence: Call['confidence'] }

// A separate multi-source reverse search for each revision. No endpoint can
// inherit a path made by splicing an old call to a new call.
export function impacts(graph: Graph, changed: Change[], side: 'before' | 'after') {
  const causes = new Map<string, Cause>()
  const surfaces = new Set<string>()
  const classes = new Set<string>()
  for (const entry of changed) {
    if (!entry[side]) continue
    classes.add(entry.id)
    if (entry.surfaceChanged) surfaces.add(entry.id)
    for (const method of entry.methods) {
      const target = method[side]
      if (target) causes.set(target.id, { reason: 'Method ' + method.status })
    }
    for (const route of entry.endpoints) {
      const endpoint = route[side]
      if (endpoint) causes.set(endpoint.methodId, { reason: 'Endpoint ' + route.status })
    }
  }

  // Class-level dependencies are broader than calls. Keep their reach separate
  // so changing a single method does not implicate every action on its caller.
  for (const id of classes)
    for (const link of graph.neighbors.get(id)!.incoming) classes.add(link.owner.id)

  const incoming = new Map<string, Call[]>()
  for (const { method } of graph.methods.values()) {
    const reference = method.references?.find(id => surfaces.has(id))
    if (reference && !causes.has(method.id))
      causes.set(method.id, { reason: 'References changed type', reference })
    for (const edge of graph.calls.get(method.id) ?? []) {
      if (!incoming.has(edge.to)) incoming.set(edge.to, [])
      incoming.get(edge.to)!.push(edge)
    }
  }

  // Each method enters the queue once. Store one shortest witness, so cycles
  // and shared callees do not require enumerating every possible path.
  const queue = [...causes.keys()]
  for (let i = 0; i < queue.length; i++) {
    const callee = queue[i]
    classes.add(graph.methods.get(callee)!.owner.id)
    for (const edge of incoming.get(callee) ?? []) {
      if (causes.has(edge.from)) continue
      causes.set(edge.from, { reason: 'Static caller', next: edge })
      queue.push(edge.from)
    }
  }
  const endpoints = new Map<string, Endpoint>()
  for (const e of graph.endpoints)
    if (causes.has(e.methodId)) endpoints.set(endpointKey(e), e)
  return { graph, classes, causes, endpoints, side }
}

export type Impacts = ReturnType<typeof impacts>

export function explain(impact: Impacts, methodId: string): Explanation | undefined {
  let id = methodId
  const steps: Step[] = []
  let incoming: Call | undefined
  let confidence: Call['confidence'] = 'verified'
  while (true) {
    const cause = impact.causes.get(id)
    if (!cause) return
    steps.push({ ...impact.graph.methods.get(id)!, incoming })
    if (!cause.next) return { steps, cycle: false, confidence, reason: cause.reason, reference: cause.reference }
    incoming = cause.next
    if (incoming.confidence === 'inferred') confidence = 'inferred'
    id = incoming.to
  }
}
