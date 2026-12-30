import { Fragment, useMemo, useState } from 'react'
import { ArrowLeft, ArrowRight, GitCompareArrows, History, PanelLeft, Route } from 'lucide-react'
import { City } from '../city/City'
import { source, type Call, type CodeClass } from '../graph'
import { CallEvidence } from '../RequestPath'
import { explain } from './impact'
import { cityView, planCity, type Filter, type View } from './map'
import { short } from './HistoryDialog'
import type { Session } from './share'
import { Share } from './ReviewTools'
import { pullUrl } from './pull'
import { Dashboard } from './Dashboard'
import { DiffDialog } from './DiffDialog'
import type { Delta } from './compare'
import { AskButton, Assistant } from '../assistant/Assistant'
import type { Reference } from '../assistant/evidence'
import { TourCard } from '../Walkthrough'

interface Props {
  session: Session
  paused: boolean
  guided: boolean
  finishTour(): void
  choose(): void
  exit(): void
}

export function Review({ session, paused, choose, exit, guided, finishTour }: Props) {
  const { pair, review, initial, pull } = session
  const [before, after] = pair
  const plan = useMemo(() => planCity(review), [review])
  const [view, setView] = useState<View>(initial?.view ?? 'changes')
  const [filter, setFilter] = useState<Filter>(initial?.filter ?? 'all')
  const [sidebar, setSidebar] = useState(window.innerWidth > 850)
  const [selected, setSelected] = useState<string | undefined>(initial?.selected)
  const [diff, setDiff] = useState(false)
  const [file, setFile] = useState<Delta<string>>()
  const [ask, setAsk] = useState(false)
  const [at, setAt] = useState<Reference>()
  const [focus, setFocus] = useState<{ id: string; method?: string }>()
  const [edge, setEdge] = useState<Call>()
  const [active, setActive] = useState(() => initial?.active ?? review.endpoints.keys().next().value)
  const layout = useMemo(() => cityView(plan, review, view, filter), [plan, review, view, filter])
  // In the overlay prefer the new graph, except for endpoints that disappeared.
  const impact = view === 'before' || (view === 'changes' && active && !review.head.endpoints.has(active))
    ? review.base : review.head
  const endpoint = active && impact.endpoints.get(active)
  const path = useMemo(() => endpoint ? explain(impact, endpoint.methodId) : undefined, [impact, endpoint])
  const visible = path && path.steps.length <= 64 && path.steps.every(step => layout.buildings.has(step.owner.id))
  const item = selected ? review.classes.get(selected) : undefined
  const lesson = guided && review.changed.find(c => c.owner.name === 'OrderRepository')

  function inspect(owner: CodeClass, reference?: Reference) {
    setFocus(undefined)
    setAt(reference)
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
    setFocus(undefined)
    setEdge(undefined)
    setActive(key)
    setSelected(undefined)
    if (!impact.endpoints.has(key)) setView('changes')
    if (filter !== 'all') setFilter('related')
    if (window.innerWidth <= 850) setSidebar(false)
  }

  return <main className="review">
    <header className="top">
      <h1><img src={import.meta.env.BASE_URL + 'mark.svg'} alt="" />CodeCity</h1><div className="separator" />
      <span className="project"><History size={17} /><b>{pull?.repository ?? after.graph.repository?.name ?? 'StoreApi fixture'}</b></span>
      {pull ? <a className="revision-button" href={pullUrl(pull)} target="_blank" rel="noreferrer" title={pull.title}>
        #{pull.number} <code title={pull.mergeBase}>{short(pull.mergeBase)}</code><ArrowRight size={15} />
        <code title={pull.head}>{short(pull.head)}</code>
      </a> : <button className="revision-button" onClick={() => { finishTour(); choose() }} aria-label="Choose revisions">
        <code title={before.revision.message}>{short(before.revision.sha)}</code><ArrowRight size={15} />
        <code title={after.revision.message}>{short(after.revision.sha)}</code><span>Choose revisions</span>
      </button>}
      <AskButton open={ask} toggle={() => { finishTour(); setAsk(!ask) }} />
      <Share session={session} selection={{ view, filter, active, selected }} />
      <button className="guide" aria-label="Exit review" onClick={exit}><ArrowLeft size={16} /><span>Exit review</span></button>
    </header>
    <div className="workspace">
      <Assistant open={ask} close={() => setAsk(false)}
        context={{ graph: review.after, selected: item?.owner, review, side: view === 'before' ? 'before' : 'after',
          revisions: pair.map(s => s.revision.sha).join(' → ') }}
        jump={({ owner, method, ref }, read) => {
          setFilter('all')
          setView(ref.side === 'before' ? 'before' : 'after')
          setSelected(owner!.id)
          setAt(ref)
          setFocus({ id: owner!.id, method: method?.name })
          setDiff(read)
          if (window.innerWidth <= 850) setAsk(false)
        }} walk={({ path, tour }, index) => {
          trace(tour.endpoint)
          setView(tour.side === 'before' ? 'before' : 'after')
          const step = index === undefined ? undefined : path.steps[index]
          if (step) {
            setSelected(step.owner.id)
            setFocus({ id: step.owner.id, method: step.method.name })
          }
          if (window.innerWidth <= 850) setAsk(false)
        }} />
      {lesson && <TourCard step={5} title="Check the changed query" close={finishTour}>
        <p>The orange building is OrderRepository. Line 11 adds a quantity check. Follow the path below to see why the order lookup is worth retesting.</p>
        <button className="primary" onClick={() => { inspect(lesson.owner); finishTour() }}>Inspect SQL change</button>
        <button className="example" onClick={finishTour}>Explore the review</button>
      </TourCard>}
      {sidebar && !ask && !lesson && <Dashboard review={review} pull={pull} active={active} inspect={inspect} inspectFile={setFile} trace={trace}
        selected={selected} filter={filter} change={next => { setView('changes'); setFilter(next) }} />}
      <div className="viewport">
        <button className="toggle icon floating" aria-label="Toggle dashboard" aria-pressed={sidebar && !ask}
          onClick={() => { finishTour(); setAsk(false); setSidebar(guided || ask || !sidebar) }}><PanelLeft /></button>
        <div className="views floating">
          {(['before', 'changes', 'after'] as const).map(v => <button key={v} aria-pressed={view === v}
            onClick={() => { setView(v); setEdge(undefined) }}>{v === 'changes' && <GitCompareArrows size={15} />}{v}</button>)}
        </div>
        <City layout={layout} paused={paused || diff || !!file} focus={focus} path={visible ? path : undefined}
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
    {diff && item && <DiffDialog pair={pair} change={item} at={at} close={() => setDiff(false)} />}
    {file && <DiffDialog pair={pair} change={file} close={() => setFile(undefined)} />}
  </main>
}
