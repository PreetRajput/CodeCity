import { Fragment, useMemo, useState } from 'react'
import { ArrowLeft, ArrowRight, GitCompareArrows, History, PanelLeft, Route } from 'lucide-react'
import { City } from '../city/City'
import { source, type Call, type CodeClass } from '../graph'
import { CallEvidence } from '../RequestPath'
import { compare } from './compare'
import { explain } from './impact'
import { cityView, planCity, type Filter, type View } from './map'
import { short, type Pair } from './HistoryDialog'
import { Dashboard } from './Dashboard'
import { DiffDialog } from './DiffDialog'

interface Props {
  pair: Pair
  paused: boolean
  choose(): void
  exit(): void
}

export function Review({ pair, paused, choose, exit }: Props) {
  const [before, after] = pair
  const review = useMemo(() => compare(before.graph, after.graph), [before, after])
  const plan = useMemo(() => planCity(review), [review])
  const [view, setView] = useState<View>('changes')
  const [filter, setFilter] = useState<Filter>('all')
  const [sidebar, setSidebar] = useState(window.innerWidth > 850)
  const [selected, setSelected] = useState<string>()
  const [diff, setDiff] = useState(false)
  const [edge, setEdge] = useState<Call>()
  const [active, setActive] = useState(() => review.endpoints.keys().next().value)
  const layout = useMemo(() => cityView(plan, review, view, filter), [plan, review, view, filter])
  // In the overlay prefer the new graph, except for endpoints that disappeared.
  const impact = view === 'before' || (view === 'changes' && active && !review.head.endpoints.has(active))
    ? review.base : review.head
  const endpoint = active && impact.endpoints.get(active)
  const path = useMemo(() => endpoint ? explain(impact, endpoint.methodId) : undefined, [impact, endpoint])
  const visible = path && path.steps.length <= 64 && path.steps.every(step => layout.buildings.has(step.owner.id))
  const item = selected ? review.classes.get(selected) : undefined

  function inspect(owner: CodeClass) {
    setEdge(undefined)
    if (!layout.buildings.has(owner.id)) {
      setFilter('all')
      setView('changes')
    }
    setSelected(owner.id)
    setDiff(true)
    if (window.innerWidth <= 850) setSidebar(false)
  }

  function trace(key: string) {
    setEdge(undefined)
    setActive(key)
    setSelected(undefined)
    if (!impact.endpoints.has(key)) setView('changes')
    if (filter !== 'all') setFilter('related')
    if (window.innerWidth <= 850) setSidebar(false)
  }

  return <main className="review">
    <header className="top">
      <h1><img src="/mark.svg" alt="" />CodeCity</h1><div className="separator" />
      <span className="project"><History size={17} /><b>{after.graph.repository?.name ?? 'StoreApi fixture'}</b></span>
      <button className="revision-button" onClick={choose} aria-label="Choose revisions">
        <code title={before.revision.message}>{short(before.revision.sha)}</code><ArrowRight size={15} />
        <code title={after.revision.message}>{short(after.revision.sha)}</code><span>Choose revisions</span>
      </button>
      <button className="guide" aria-label="Exit review" onClick={exit}><ArrowLeft size={16} /><span>Exit review</span></button>
    </header>
    <div className="workspace">
      {sidebar && <Dashboard review={review} active={active} inspect={inspect} trace={trace}
        selected={selected} filter={filter} change={next => { setView('changes'); setFilter(next) }} />}
      <div className="viewport">
        <button className="toggle icon floating" aria-label="Toggle dashboard" aria-pressed={sidebar}
          onClick={() => setSidebar(!sidebar)}><PanelLeft /></button>
        <div className="views floating">
          {(['before', 'changes', 'after'] as const).map(v => <button key={v} aria-pressed={view === v}
            onClick={() => { setView(v); setEdge(undefined) }}>{v === 'changes' && <GitCompareArrows size={15} />}{v}</button>)}
        </div>
        <City layout={layout} paused={paused || diff} path={visible ? path : undefined}
          selected={selected ? layout.buildings.get(selected)?.owner : undefined} onSelect={inspect} />
        {!layout.buildings.size && <button className="empty-map floating" onClick={() => setFilter('all')}>No visible buildings · Reset filters</button>}
        <section className="path impact" aria-label="Impact explanation">
          <header><h2><Route size={18} />Potential impact</h2>
            {endpoint && <span className="route-name"><b className={'verb ' + endpoint.verb}>{endpoint.verb}</b>
              <code>{endpoint.route}</code></span>}
            <span className="side">{impact.side} · {short(pair[impact === review.base ? 0 : 1].revision.sha)}</span>
            <span>Static evidence only. Runtime behavior may differ.</span>
          </header>
          {path ? <div className="flow" key={active}>
            {path.steps.map(({ method, owner, incoming }, i) => <Fragment key={method.id}>
              {incoming && <button className={'witness ' + incoming.confidence}
                onClick={() => setEdge(edge === incoming ? undefined : incoming)}
                title={incoming.evidence + ' · ' + source(incoming.location)}>
                {incoming.confidence}<ArrowRight size={15} /></button>}
              <button className="step" onClick={() => inspect(owner)} title={method.signature + ' · ' + source(method.location)}>
                <b>{i + 1}</b><span>{owner.name}<code>{method.name}()</code></span>
              </button>
            </Fragment>)}
            {path.reference ? <button className="cause" onClick={() => inspect(impact.graph.classes.get(path.reference!)!)}>
              Verified type use · {impact.graph.classes.get(path.reference)?.name}</button> :
              <span className="cause">{path.reason}</span>}
            {!visible && <small>Map path hidden by filters or length</small>}
          </div> : <p>{active ? 'No impact path for this selection in the displayed revision.' :
            'No affected endpoints identified in the analyzed graphs.'}</p>}
          {edge && path?.steps.some(s => s.incoming === edge) && <CallEvidence edge={edge} close={() => setEdge(undefined)} />}
        </section>
      </div>
    </div>
    {diff && item && <DiffDialog pair={pair} item={item} close={() => setDiff(false)} />}
  </main>
}
