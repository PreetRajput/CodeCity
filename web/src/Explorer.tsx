import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Boxes, ChevronDown, ChevronRight, CodeXml, Package, Search, Waypoints, X } from 'lucide-react'
import { groupBy, matches, type CodeClass, type Endpoint, type Graph } from './graph'
import type { Layout } from './city/layout'

export function Verb({ verb }: { verb: string }) {
  return <span className={'verb ' + verb}>{verb}</span>
}

function Group({ title, count, children, color, filtering }: {
  title: string; count: number; children: ReactNode; color?: string; filtering: boolean
}) {
  const [closed, setClosed] = useState(false)
  const expanded = filtering || !closed
  const Chevron = expanded ? ChevronDown : ChevronRight
  return <div className="group">
    <button className="group-title" onClick={() => setClosed(!closed)} aria-expanded={expanded}
      disabled={filtering}>
      <Chevron size={15} />{color ? <Package size={16} color={color} /> : <CodeXml size={16} />}
      <span>{title}</span><small>{count}</small>
    </button>
    {expanded && children}
  </div>
}

interface Props {
  graph: Graph
  layout: Layout
  active?: Endpoint
  selected?: CodeClass
  onEndpoint: (endpoint: Endpoint) => void
  onSelect: (item: CodeClass) => void
}

export function Explorer({ graph, layout, active, selected, onEndpoint, onSelect }: Props) {
  const [classes, setClasses] = useState(false)
  const [query, setQuery] = useState('')
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === '/' && !event.ctrlKey && !event.metaKey && document.activeElement !== input.current) {
        event.preventDefault()
        input.current?.focus()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  const filtering = !!query.trim()
  const endpoints = graph.endpoints.filter(e => {
    const step = graph.methods.get(e.methodId)!
    return matches(query, e.verb, e.route, step.owner.name, step.method.name)
  })
  const groups = groupBy(endpoints, e => graph.methods.get(e.methodId)!.owner.id)
  const sorted = [...groups].sort(([, a], [, b]) => b.length - a.length)
  const districts = layout.districts.map(d => ({ ...d, items: d.buildings.filter(({ owner }) =>
    matches(query, owner.name, owner.namespace, ...owner.methods.map(m => m.name))) })).filter(d => d.items.length)
  const tab = (mode: boolean, label: string, Icon: typeof Boxes) =>
    <button aria-pressed={mode === classes} onClick={() => { setClasses(mode); setQuery('') }}>
      <Icon size={16} />{label}</button>

  return <aside className="explorer" aria-label="Code explorer">
    <div className="tabs">
      {tab(false, 'Endpoints', Waypoints)}
      {tab(true, 'Classes', Boxes)}
    </div>
    <label className="search">
      <Search size={17} />
      <input ref={input} value={query} onChange={e => setQuery(e.target.value)}
        onKeyDown={e => {
          if (e.key === 'Escape') { e.stopPropagation(); setQuery(''); input.current?.blur() }
          if (e.key === 'Enter') {
            if (classes && districts.length) onSelect(districts[0].items[0].owner)
            if (!classes && sorted.length) onEndpoint(sorted[0][1][0])
          }
        }}
        placeholder={classes ? 'Search classes...' : 'Search endpoints...'} />
      {query ? <button aria-label="Clear search" onClick={() => setQuery('')}><X size={15} /></button> : <kbd>/</kbd>}
    </label>
    <div className="list">
      {classes ? districts.map(d =>
        <Group key={d.name} title={d.label} count={d.items.length} color={d.color} filtering={filtering}>
          {d.items.map(({ owner }) => <button key={owner.id} className="row class"
            aria-pressed={owner === selected} onClick={() => onSelect(owner)}>
            <span className="dot" style={{ background: d.color }} />{owner.name}</button>)}
        </Group>) :
        sorted.map(([id, items]) =>
          <Group key={id} title={graph.classes.get(id)!.name} count={items.length} filtering={filtering}>
            {items.map(e => <button key={e.methodId + e.verb + e.route} className="row endpoint"
              aria-pressed={active === e} onClick={() => onEndpoint(e)} title={e.verb + ' ' + e.route}>
              <Verb verb={e.verb} /><span>{e.route}</span>
            </button>)}
          </Group>)}
      {!(classes ? districts : sorted).length && <div className="empty">
        No matching {classes ? 'classes' : 'endpoints'}.
        {filtering && <button onClick={() => setQuery('')}>Clear search</button>}
      </div>}
    </div>
    <footer className="stats">
      <span><strong>{graph.endpoints.length}</strong>Endpoints</span>
      <span><strong>{graph.classes.size}</strong>Classes</span>
      <span><strong>{graph.methods.size}</strong>Methods</span>
    </footer>
  </aside>
}
