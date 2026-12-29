import { useRef } from 'react'
import { Boxes, FolderClosed, GitFork, SlidersHorizontal, Waypoints, X } from 'lucide-react'
import { allFilters, groupBy, type Filters, type Graph, type Scope } from './graph'
const singular: Record<string, string> = {
  Projects: 'Project', Classes: 'Class', Endpoints: 'Endpoint', Dependencies: 'Dependency',
}

export function Overview({ graph, visible, filters, change }: {
  graph: Graph; visible: Scope; filters: Filters; change: (value: Filters) => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const filtered = Object.values(filters).filter(Boolean).length
  const { classes, endpoints, dependencies } = visible
  const projects = groupBy([...graph.classes.values()], c => c.project ?? graph.project)
  const items = filters.project ? projects.get(filters.project) ?? [] : [...graph.classes.values()]
  const namespaces = [...new Set(items.map(c => c.namespace))].sort()
  const visibleProjects = new Set([...classes.values()].map(c => c.project ?? graph.project))
  const totals = [
    { name: 'Projects', value: filtered ? visibleProjects.size : graph.projects.length, Icon: FolderClosed },
    { name: 'Classes', value: classes.size, Icon: Boxes },
    { name: 'Endpoints', value: endpoints.length, Icon: Waypoints },
    { name: 'Dependencies', value: dependencies, Icon: GitFork },
  ]
  const summary = totals.map(({ name, value, Icon }) =>
    <span key={name}><Icon size={15} /><strong>{value}</strong>{value === 1 ? singular[name] : name}</span>)
  return <>
    <button className="metrics" aria-label="Open overview and filters" onClick={() => ref.current?.showModal()}>
      {summary}<span className="filter-button"><SlidersHorizontal size={15} />Filters{filtered ? ' · ' + filtered : ''}</span>
    </button>
    <dialog className="overview" ref={ref} aria-label="Repository overview">
      <button className="icon" aria-label="Close filters" onClick={() => ref.current?.close()}><X /></button>
      <h2>Repository overview</h2>
      {graph.repository && <p>{graph.project} · {graph.repository.branch} · {graph.repository.commit.slice(0, 10)}</p>}
      <div className="totals">{summary}</div>
      <label>Project<select value={filters.project} onChange={e => change({ ...filters, project: e.target.value, namespace: '' })}>
        <option value="">All projects</option>
        {graph.projects.map(p => <option key={p} value={p}>{p} ({projects.get(p)?.length ?? 0})</option>)}
      </select></label>
      <label>Namespace<select value={filters.namespace} onChange={e => change({ ...filters, namespace: e.target.value })}>
        <option value="">All namespaces</option>
        {namespaces.map(name => <option key={name}>{name}</option>)}
      </select></label>
      <label>Class type<select value={filters.kind} onChange={e => change({ ...filters, kind: e.target.value })}>
        <option value="">All types</option>
        <option value="controller">Controllers</option>
        <option value="class">Other classes</option>
      </select></label>
      <p>Counts reflect the visible city. Dependencies count distinct directed class pairs. Paths stop at hidden classes.</p>
      <footer><button onClick={() => change(allFilters)}>Reset filters</button>
        <button className="primary" onClick={() => ref.current?.close()}>Show city</button></footer>
    </dialog>
  </>
}
