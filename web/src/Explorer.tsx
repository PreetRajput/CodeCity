import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Boxes, ChevronDown, ChevronRight, CodeXml, Package, Search, Waypoints, X } from 'lucide-react'
import { groupBy, matches, type CodeClass, type Endpoint, type Graph, type Method, type Scope } from './graph'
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
  visible: Scope
  layout: Layout
  active?: Endpoint
  selected?: CodeClass
  onEndpoint: (endpoint: Endpoint) => void
  onSelect: (item: CodeClass, method?: Method) => void
}

export function Explorer({ graph, visible, layout, active, selected, onEndpoint, onSelect }: Props) {
  const [mode, setMode] = useState(graph.endpoints.length ? 'Endpoints' : 'Classes')
  const [limit, setLimit] = useState(120)
  const classes = mode === 'Classes', methods = mode === 'Methods'
  const [query, setQuery] = useState('')
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === '/' && !event.ctrlKey && !event.metaKey && !document.querySelector('dialog[open]') && document.activeElement !== input.current) {
        event.preventDefault()
        input.current?.focus()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  const filtering = !!query.trim()
  const endpoints = visible.endpoints.filter(e => {
    const step = graph.methods.get(e.methodId)!
    return matches(query, e.verb, e.route, step.owner.name, step.method.name)
  })
  const groups = groupBy(endpoints.slice(0, limit), e => graph.methods.get(e.methodId)!.owner.id)
  const sorted = [...groups].sort(([, a], [, b]) => b.length - a.length)
  const results = methods ? [...graph.methods.values()].filter(({ owner, method }) =>
    visible.classes.has(owner.id) && matches(query, owner.name, owner.namespace, method.signature, method.name)) : []
  let count = 0
  const districts = classes ? layout.districts.map(d => ({ ...d, items: d.buildings.filter(({ owner }) =>
    matches(query, owner.name, owner.namespace, owner.kind, ...owner.methods.map(m => m.name)) && ++count <= limit) }))
    .filter(d => d.items.length) : []
  const total = methods ? results.length : classes ? count : endpoints.length
  const tab = (label: string, Icon?: typeof Boxes) =>
    <button aria-pressed={mode === label} onClick={() => { setMode(label); setQuery(''); setLimit(120) }}>
      {Icon && <Icon size={14} />}{label}</button>

  return <aside className="explorer" aria-label="Code explorer">
    <div className="tabs">
      {tab('Endpoints', Waypoints)}
      {tab('Classes', Boxes)}
      {tab('Methods', CodeXml)}
    </div>
    <label className="search">
      <Search size={17} />
      <input ref={input} value={query} onChange={e => { setQuery(e.target.value); setLimit(120) }}
        onKeyDown={e => {
          if (e.key === 'Escape') { e.stopPropagation(); setQuery(''); input.current?.blur() }
          if (e.key === 'Enter') {
            if (classes && districts.length) onSelect(districts[0].items[0].owner)
            if (methods && results.length) onSelect(results[0].owner, results[0].method)
            if (!classes && !methods && sorted.length) onEndpoint(sorted[0][1][0])
          }
        }}
        placeholder={'Search ' + mode.toLowerCase() + '...'} />
      {query ? <button aria-label="Clear search" onClick={() => setQuery('')}><X size={15} /></button> : <kbd>/</kbd>}
    </label>
    <div className="list">
      {methods ? results.slice(0, limit).map(({ owner, method }) =>
        <button className="method-result" key={method.id} title={method.signature}
          onClick={() => onSelect(owner, method)}>
          <code>{method.name}()</code><small>{owner.name} · {method.location.file.split('/').pop()}:{method.location.line}</small>
        </button>) : classes ? districts.map(d =>
        <Group key={d.name} title={d.label} count={d.items.length} color={d.color} filtering={filtering}>
          {d.items.map(({ owner }) => <button key={owner.id} title={owner.project + ' · ' + owner.namespace} className="row class"
            aria-pressed={owner === selected} onClick={() => onSelect(owner)}>
            <span className="dot" style={{ background: d.color }} />{owner.name}</button>)}
        </Group>) :
        sorted.map(([id, items]) =>
          <Group key={id} title={graph.classes.get(id)!.name} count={items.length} filtering={filtering}>
            {items.map(e => <button key={e.methodId + e.verb + e.route} className="row endpoint"
              aria-pressed={active === e} onClick={() => onEndpoint(e)} title={e.verb + ' ' + e.route}
              aria-label={e.verb + ' ' + e.route}>
              <Verb verb={e.verb} /><span>{e.route.split('/').slice(1).map((part, i) =>
                <span key={i}><wbr />/{part}</span>)}</span>
            </button>)}
          </Group>)}
      {total > limit && <button className="example" onClick={() => setLimit(limit + 120)}>Show more · {total - limit} remaining</button>}
      {!total && <div className="empty">
        No matching {mode.toLowerCase()}.
        {filtering && <button onClick={() => setQuery('')}>Clear search</button>}
      </div>}
    </div>
    <footer className="stats">
      <span><strong>{visible.endpoints.length}</strong>Endpoints</span>
      <span><strong>{visible.classes.size}</strong>Classes</span>
      <span><strong>{visible.methodCount}</strong>Methods</span>
    </footer>
  </aside>
}
