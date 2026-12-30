import { useEffect, useMemo, useRef, useState } from 'react'
import { CircleHelp, FolderClosed, Github, History, PanelLeft, X } from 'lucide-react'
import { allFilters, indexGraph, scope, trace, type CodeClass, type Endpoint, type Graph, type Method } from './graph'
import { layout } from './city/layout'
import { City } from './city/City'
import { Explorer } from './Explorer'
import { Inspector } from './Inspector'
import { RequestPath } from './RequestPath'
import { ImportDialog } from './ImportDialog'
import { HistoryDialog, type Pair } from './review/HistoryDialog'
import { Review } from './review/Review'
import { Overview } from './Overview'
import { AskButton, Assistant } from './assistant/Assistant'
import type { Reference } from './assistant/evidence'

function diagnosticCount(graph: Graph) {
  return graph.diagnostics.at(-1) === 'Additional diagnostics omitted.' ? '100+' : graph.diagnostics.length
}

function Guide({ graph, close }: { graph: Graph; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => { dialog.current?.showModal() }, [])
  return <dialog ref={dialog} onClose={close} aria-label="City guide">
    <button className="icon" aria-label="Close guide" onClick={close}><X /></button>
    <h2>City guide</h2>
    <p>Each district is a namespace. Buildings are classes. Height roughly reflects the number of declared methods. Click a building or path step to see source lines, methods and dependencies.</p>
    <h3>Exploring the city</h3>
    <p>Press <kbd>/</kbd> to search. Drag to orbit, scroll to zoom, or right-drag to pan. Use two fingers to pinch or pan on touch screens. Reset the camera with the focus icon.</p>
    <h3>Reading a request path</h3>
    <p>Play a journey to reveal each method in turn. Selecting a building switches the map to incoming and outgoing dependencies. Close the inspector to return to the request. Use Filters to narrow the city.</p>
    <p>Select an endpoint to see possible static calls. Use the branch arrows for alternate paths. Numbers show call depth along one path. Click a connector for its source evidence.</p>
    <p><strong className="verified">Verified</strong> — Roslyn resolved a method call or a direct type reference in the source.</p>
    <p><strong className="inferred">Inferred</strong> — A matching interface registration suggests a specific implementation. Runtime dispatch and execution order can differ.</p>
    <p>The analyzer reads source only. It skips unsupported or unresolved calls, external libraries and callbacks. It does not run source generators.</p>
    <h3>Analysis diagnostics ({diagnosticCount(graph)})</h3>
    {graph.diagnostics.map((message, i) => <p key={i}>{message}</p>)}
  </dialog>
}

function Workspace({ graph, sample, load }: { graph: Graph; sample: Graph; load: (graph: Graph) => void }) {
  const [filters, setFilters] = useState(allFilters)
  const visible = useMemo(() => scope(graph, filters), [graph, filters])
  const city = useMemo(() => layout(visible), [visible])
  const [pair, setPair] = useState<Pair>()
  const [history, setHistory] = useState(false)
  const [importing, setImporting] = useState(false)
  const [active, setActive] = useState<Endpoint | undefined>(() =>
    graph.endpoints.find(e => e.verb === 'GET' && e.route === '/api/orders/{id}') ??
    graph.endpoints.find(e => graph.calls.has(e.methodId)) ?? graph.endpoints[0])
  const [selected, setSelected] = useState<CodeClass>()
  const [method, setMethod] = useState<Method>()
  const [cursor, setCursor] = useState<number>()
  const [playing, setPlaying] = useState(false)
  const [branch, setBranch] = useState(0)
  const [help, setHelp] = useState(false)
  const [sidebar, setSidebar] = useState(() => window.innerWidth > 850)
  const [ask, setAsk] = useState(false)
  const [at, setAt] = useState<Reference>()
  const [focus, setFocus] = useState<{ id: string; method?: string }>()
  const { paths, truncated, outside } = useMemo(() => trace(graph, active, visible.classes), [graph, active, visible])
  const path = paths[branch]
  const resetJourney = () => { setPlaying(false); setCursor(undefined) }
  const selectClass = (item: CodeClass, focus?: Method) => {
    resetJourney()
    setAt(undefined)
    setFocus(undefined)
    if (!visible.classes.has(item.id)) setFilters(allFilters)
    setSelected(item)
    setMethod(focus)
    if (window.innerWidth <= 850) setSidebar(false)
  }
  const changeEndpoint = (endpoint?: Endpoint) => {
    resetJourney()
    setFocus(undefined)
    setAt(undefined)
    setActive(endpoint)
    setBranch(0)
    setSelected(undefined)
    if (window.innerWidth <= 850) setSidebar(false)
  }
  useEffect(() => {
    if (!playing || cursor === undefined || !path) return
    const timer = setTimeout(() => {
      if (cursor + 1 >= path.steps.length) setPlaying(false)
      else setCursor(cursor + 1)
    }, 1650)
    return () => clearTimeout(timer)
  }, [cursor, playing, path])
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape' && !document.querySelector('dialog[open]')) {
        setSelected(undefined)
        setFocus(undefined)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const dialog = history && <HistoryDialog graph={graph} previous={pair} close={() => setHistory(false)}
    review={next => { setPair(next); setHistory(false) }} />
  if (pair) return <>
    <Review key={pair.map(s => s.revision.sha).join(':')} pair={pair} choose={() => setHistory(true)}
      paused={history} exit={() => setPair(undefined)} />
    {dialog}
  </>

  return <main>
    {dialog}
    <header className="top">
      <h1><img src="/mark.svg" alt="" />CodeCity</h1><div className="separator" />
      <span className="project" title={graph.repository ? graph.project + ' · ' + graph.repository.branch + ' · ' + graph.repository.commit : graph.project}>
        <FolderClosed size={17} /><b>{graph.project.split('/').at(-1)}</b><span>{graph.repository?.commit.slice(0, 7) ?? 'C#'}</span></span>
      <Overview graph={graph} visible={visible} filters={filters} change={next => {
        setFilters(next); changeEndpoint()
      }} />
      <button className={'status' + (graph.diagnostics.length ? ' warning' : '')} onClick={() => setHelp(true)}>
        <i />{graph.diagnostics.length ? diagnosticCount(graph) + ' diagnostics' : 'Analysis complete'}</button>
      <AskButton open={ask} toggle={() => setAsk(!ask)} />
      <button className="time-button" aria-label="Git Time Machine" title="Git Time Machine"
        onClick={() => { setPlaying(false); setHistory(true) }}><History size={17} /><span>Time Machine</span></button>
      <button className="import-button" aria-label="Import repository" onClick={() => { setPlaying(false); setImporting(true) }}>
        <Github size={16} />Import<span> repository</span></button>
      <button className="guide" onClick={() => setHelp(true)} aria-label="City guide"><CircleHelp size={17} /><span>Guide</span></button>
    </header>
    <div className="workspace">
      <Assistant context={{ graph, endpoint: active, selected, method }} open={ask} close={() => setAsk(false)}
        jump={({ owner, method, ref }, read) => {
          selectClass(owner!, method)
          setFocus({ id: owner!.id, method: method?.name })
          if (read) setAt(ref)
          if (window.innerWidth <= 850) setAsk(false)
        }} walk={({ endpoint, branch, path }, index) => {
          setFilters(allFilters)
          changeEndpoint(endpoint)
          setBranch(branch)
          setCursor(index)
          const step = index === undefined ? undefined : path.steps[index]
          if (step) setFocus({ id: step.owner.id, method: step.method.name })
          if (window.innerWidth <= 850) setAsk(false)
        }} />
      {sidebar && !ask && <Explorer graph={graph} visible={visible} layout={city} active={active} selected={selected}
        onEndpoint={changeEndpoint} onSelect={selectClass} />}
      <div className="viewport">
        <button className="toggle icon floating" aria-label="Toggle explorer" aria-pressed={sidebar && !ask}
          title="Toggle explorer" onClick={() => { setAsk(false); setSidebar(ask || !sidebar) }}><PanelLeft /></button>
        <City layout={city} focus={focus} path={selected ? undefined : path} paused={importing || help || history} cursor={cursor} selected={selected}
          neighbors={selected && graph.neighbors.get(selected.id)} onSelect={selectClass} />
        {!visible.classes.size && <button className="empty-map floating" onClick={() => setFilters(allFilters)}>No matching classes · Reset filters</button>}
        {selected && <Inspector key={JSON.stringify([selected.id, method?.id, at])} graph={graph} item={selected} focus={method}
          openAt={at} close={() => { setSelected(undefined); setFocus(undefined) }} onSelect={selectClass} />}
        <RequestPath key={(active?.methodId ?? '') + branch} endpoint={active} paths={paths}
          branch={branch} truncated={truncated} outside={outside} cursor={cursor} playing={playing}
          play={() => {
            setFocus(undefined)
            setSelected(undefined)
            if (!playing && (cursor === undefined || cursor === path.steps.length - 1)) setCursor(0)
            setPlaying(!playing)
          }}
          onBranch={i => { resetJourney(); setSelected(undefined); setBranch(i); setFocus(undefined) }}
          onSelect={selectClass} clear={() => changeEndpoint()} />
      </div>
    </div>
    {help && <Guide graph={graph} close={() => setHelp(false)} />}
    {importing && <ImportDialog close={() => setImporting(false)} current={graph} sample={sample}
      onLoad={next => { setImporting(false); load(next) }} />}
  </main>
}

export function App() {
  const [graph, setGraph] = useState<Graph>()
  const [sample, setSample] = useState<Graph>()
  const [revision, setRevision] = useState(0)
  const [error, setError] = useState('')
  useEffect(() => {
    fetch('/analysis.json', { cache: 'no-store' })
      .then(response => {
        if (!response.ok || !response.headers.get('Content-Type')?.includes('application/json'))
          throw new Error('No analysis found.')
        return response.json()
      }).then(indexGraph).then(value => { setGraph(value); setSample(value) }).catch(err => setError(err.message))
  }, [])
  if (error) return <div className="empty" role="alert">{error} Run <code>npm run analyze</code> in web and reload.</div>
  if (!graph || !sample) return <div className="empty">Loading the city…</div>
  return <Workspace key={revision} graph={graph} sample={sample} load={next => { setGraph(next); setRevision(r => r + 1) }} />
}
