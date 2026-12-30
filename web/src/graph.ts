export interface Location { file: string; line: number }
export interface SourceRange extends Location { start: number; end: number }
export interface Method {
  id: string; name: string; signature: string; location: Location
  declarations?: SourceRange[]
  references?: string[]
}
export interface CodeClass {
  id: string
  name: string
  namespace: string
  kind: 'controller' | 'class'
  location: Location
  methods: Method[]
  dependencies: string[]
  project?: string
  declarations?: SourceRange[]
  surface?: string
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
  projects?: string[]
  sources?: Record<string, string>
  repository?: { name: string; branch: string; commit: string } | null
  classes: CodeClass[]
  endpoints: Endpoint[]
  calls: Call[]
  diagnostics: string[]
}
export type Step = { owner: CodeClass; method: Method; incoming?: Call }
export type Path = { steps: Step[]; cycle: boolean }
export type Link = { owner: CodeClass; confidence: Call['confidence'] }
export type Neighbors = { incoming: Link[]; outgoing: Link[] }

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
  const neighbors = new Map<string, Neighbors>()
  for (const owner of classes.values()) neighbors.set(owner.id, { incoming: [], outgoing: [] })
  for (const owner of classes.values()) {
    const targets = new Map<string, Call['confidence']>()
    for (const method of owner.methods)
      for (const call of calls.get(method.id) ?? [])
        targets.set(methods.get(call.to)!.owner.id, call.confidence)
    for (const id of owner.dependencies) targets.set(id, 'verified')
    for (const [id, confidence] of targets) {
      if (owner.id === id || !classes.has(id)) continue
      neighbors.get(owner.id)!.outgoing.push({ owner: classes.get(id)!, confidence })
      neighbors.get(id)!.incoming.push({ owner, confidence })
    }
  }
  return { ...analysis, projects: analysis.projects ?? [analysis.project], classes, calls, methods, neighbors }
}
export type Graph = ReturnType<typeof indexGraph>

// Enumerate separate root-to-leaf paths. A shared callee must be visited for
// each caller, but never recursively re-expanded within the same branch.
export function trace(graph: Graph, endpoint?: Endpoint, visible = graph.classes) {
  const paths: Path[] = []
  let truncated = false
  let outside = false
  if (endpoint) {
    const stack: Step[][] = [[graph.methods.get(endpoint.methodId)!]]
    while (stack.length && paths.length < 64) {
      const steps = stack.pop()!
      const last = steps[steps.length - 1]
      const cycle = steps.slice(0, -1).some(s => s.method.id === last.method.id)
      const all = graph.calls.get(last.method.id) ?? []
      const next = all.filter(edge => visible.has(graph.methods.get(edge.to)!.owner.id))
      outside ||= next.length !== all.length
      if (cycle || !next.length || steps.length === 64) {
        if (!cycle && next.length) truncated = true
        paths.push({ steps, cycle })
      } else {
        const capacity = Math.max(0, 64 - paths.length - stack.length)
        if (next.length > capacity) truncated = true
        for (let i = Math.min(next.length, capacity) - 1; i >= 0; i--) {
          const incoming = next[i]
          stack.push([...steps, { ...graph.methods.get(incoming.to)!, incoming }])
        }
      }
    }
    truncated ||= stack.length > 0
  }
  return { paths, truncated, outside }
}

export const allFilters = { project: '', namespace: '', kind: '' }
export type Filters = typeof allFilters

export function scope(graph: Graph, filters: Filters) {
  const classes = new Map([...graph.classes].filter(([, c]) =>
    (!filters.project || (c.project ?? graph.project) === filters.project) &&
    (!filters.namespace || c.namespace === filters.namespace) &&
    (!filters.kind || c.kind === filters.kind)))
  const endpoints = graph.endpoints.filter(e => classes.has(graph.methods.get(e.methodId)!.owner.id))
  let dependencies = 0, methodCount = 0
  for (const owner of classes.values()) {
    methodCount += owner.methods.length
    dependencies += graph.neighbors.get(owner.id)!.outgoing.filter(d => classes.has(d.owner.id)).length
  }
  return { classes, endpoints, dependencies, methodCount }
}
export type Scope = ReturnType<typeof scope>

export function githubSource(graph: Graph, at: Location) {
  const repo = graph.repository
  if (!repo) return
  return 'https://github.com/' + repo.name + '/blob/' + repo.commit + '/' +
    at.file.split('/').map(encodeURIComponent).join('/') + '#L' + at.line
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
