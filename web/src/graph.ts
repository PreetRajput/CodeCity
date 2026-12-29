export interface Location { file: string; line: number }
export interface Method { id: string; name: string; signature: string; location: Location }
export interface CodeClass {
  id: string
  name: string
  namespace: string
  kind: 'controller' | 'class'
  location: Location
  methods: Method[]
  dependencies: string[]
}
export interface Call {
  from: string
  to: string
  confidence: 'verified' | 'inferred'
  evidence: string
  location: Location
}
export interface Endpoint { verb: string; route: string; methodId: string }
export interface Analysis {
  project: string
  classes: CodeClass[]
  endpoints: Endpoint[]
  calls: Call[]
  diagnostics: string[]
}
export type Step = { owner: CodeClass; method: Method; incoming?: Call }
export type Path = { steps: Step[]; cycle: boolean }

export function indexGraph(analysis: Analysis) {
  const classes = new Map(analysis.classes.map(c => [c.id, c]))
  if (classes.size !== analysis.classes.length) throw new Error('Ambiguous class IDs in analysis')
  const methods = new Map<string, Step>()
  for (const owner of classes.values())
    for (const method of owner.methods) {
      if (methods.has(method.id)) throw new Error('Ambiguous method IDs in analysis')
      methods.set(method.id, { owner, method })
    }

  const calls = new Map<string, Call[]>()
  for (const call of analysis.calls) {
    if (!methods.has(call.from) || !methods.has(call.to)) throw new Error('Unknown method in call graph')
    if (!calls.has(call.from)) calls.set(call.from, [])
    calls.get(call.from)!.push(call)
  }
  if (analysis.endpoints.some(e => !methods.has(e.methodId))) throw new Error('Unknown endpoint method')
  return { ...analysis, classes, calls, methods }
}
export type Graph = ReturnType<typeof indexGraph>

// Enumerate separate root-to-leaf paths. A shared callee must be visited for
// each caller, but never recursively re-expanded within the same branch.
export function trace(graph: Graph, endpoint?: Endpoint) {
  const paths: Path[] = []
  let truncated = false
  if (endpoint) {
    const stack: Step[][] = [[graph.methods.get(endpoint.methodId)!]]
    while (stack.length && paths.length < 64) {
      const steps = stack.pop()!
      const last = steps[steps.length - 1]
      const cycle = steps.slice(0, -1).some(s => s.method.id === last.method.id)
      const next = graph.calls.get(last.method.id) ?? []
      if (cycle || !next.length || steps.length === 64) {
        if (!cycle && next.length) truncated = true
        paths.push({ steps, cycle })
      } else {
        for (let i = next.length - 1; i >= 0; i--) {
          const incoming = next[i]
          stack.push([...steps, { ...graph.methods.get(incoming.to)!, incoming }])
        }
      }
    }
    truncated ||= stack.length > 0
  }
  return { paths, truncated }
}

export function groupBy<T>(values: T[], key: (value: T) => string) {
  const groups = new Map<string, T[]>()
  for (const value of values) {
    const name = key(value)
    if (!groups.has(name)) groups.set(name, [])
    groups.get(name)!.push(value)
  }
  return groups
}

export function matches(query: string, ...fields: string[]) {
  const haystack = fields.join(' ').toLowerCase()
  return query.toLowerCase().trim().split(/\s+/).every(word => haystack.includes(word))
}

export const source = (location: Location) => location.file + ':' + location.line
