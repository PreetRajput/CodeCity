import type { CodeClass, Endpoint, Graph, Link, Method, SourceRange } from '../graph'
import { endpointKey, impacts } from './impact'

export type Status = 'added' | 'removed' | 'modified' | 'unchanged'
export type Delta<T> = { before?: T; after?: T; status: Status }
export type Change = Delta<CodeClass> & {
  id: string
  owner: CodeClass
  methods: Delta<Method>[]
  dependencies: Delta<Link>[]
  endpoints: Delta<Endpoint>[]
  surfaceChanged: boolean
}

const byId = <T extends { id: string }>(t: T) => t.id
const sorted = (values: string[]) => JSON.stringify([...new Set(values)].sort())

export function parts(graph: Graph, item?: { declarations?: SourceRange[] }) {
  return (item?.declarations ?? []).map(range => {
    const file = graph.sources?.[range.file]
    if (!file || range.start < 0 || range.end > file.length) throw new Error('Snapshot is missing declaration source.')
    return { ...range, text: file.slice(range.start, range.end).replace(/\r\n?/g, '\n') }
  })
}

// Positions, leading trivia and line numbers alone cannot change a declaration.
// Compare every partial declaration, without including unrelated sibling classes.
function body(graph: Graph, item: CodeClass | Method) {
  if (!item.declarations?.length) throw new Error('Rebuild the analyzer with npm run analyze and reload the repository.')
  return JSON.stringify(parts(graph, item).map(p => p.text).sort())
}

function changes<T>(before: T[], after: T[], key: (item: T) => string, differs?: (a: T, b: T) => boolean) {
  const a = new Map(before.map(item => [key(item), item]))
  const b = new Map(after.map(item => [key(item), item]))
  const result: Delta<T>[] = []
  for (const [id, item] of a) {
    const next = b.get(id)
    if (!next) result.push({ before: item, status: 'removed' })
    else if (differs?.(item, next)) result.push({ before: item, after: next, status: 'modified' })
  }
  for (const [id, item] of b) if (!a.has(id)) result.push({ after: item, status: 'added' })
  return result
}

function routes(graph: Graph) {
  const result = new Map<string, Endpoint[]>()
  for (const e of graph.endpoints) {
    const id = graph.methods.get(e.methodId)!.owner.id
    if (!result.has(id)) result.set(id, [])
    result.get(id)!.push(e)
  }
  return result
}

function methodKey(graph: Graph, method: Method) {
  const calls = graph.calls.get(method.id) ?? []
  return JSON.stringify([body(graph, method), method.signature, sorted(method.references ?? []),
    sorted(calls.map(c => JSON.stringify([c.to, c.confidence])))])
}

export function compare(before: Graph, after: Graph) {
  const classes = new Map<string, Change>()
  const oldRoutes = routes(before), newRoutes = routes(after)
  const ids = new Set([...before.classes.keys(), ...after.classes.keys()])
  for (const id of ids) {
    const a = before.classes.get(id), b = after.classes.get(id)
    const methods = changes(a?.methods ?? [], b?.methods ?? [], byId,
      (m, n) => methodKey(before, m) !== methodKey(after, n))
    const dependencies = changes(before.neighbors.get(id)?.outgoing ?? [], after.neighbors.get(id)?.outgoing ?? [],
      link => link.owner.id, (x, y) => x.confidence !== y.confidence)
    const endpoints = changes(oldRoutes.get(id) ?? [], newRoutes.get(id) ?? [], endpointKey)
    const surfaceChanged = !a || !b || a.surface !== b.surface
    const status = !a ? 'added' : !b ? 'removed' : surfaceChanged || methods.length || dependencies.length ||
      endpoints.length || body(before, a) !== body(after, b) ? 'modified' : 'unchanged'
    classes.set(id, { id, owner: b ?? a!, before: a, after: b, status, methods, dependencies, endpoints, surfaceChanged })
  }

  const changed = [...classes.values()].filter(c => c.status !== 'unchanged')
  const base = impacts(before, changed, 'before')
  const head = impacts(after, changed, 'after')
  const endpoints = new Map([...base.endpoints, ...head.endpoints])
  const related = new Set([...base.classes, ...head.classes, ...changed.map(c => c.id)])
  const dependencies = changed.flatMap(c => c.dependencies.map(link => ({ owner: c.owner, link })))
  // Top-level statements and imports can change outside every class declaration.
  const files = changes(Object.keys(before.sources ?? {}), Object.keys(after.sources ?? {}), file => file,
    file => before.sources![file].replace(/\r\n?/g, '\n') !== after.sources![file].replace(/\r\n?/g, '\n'))
  return { before, after, classes, changed, dependencies, endpoints, related, base, head, files }
}

export type Comparison = ReturnType<typeof compare>
