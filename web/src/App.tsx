import { useEffect, useMemo, useRef, useState } from 'react'
import { CircleHelp, FolderClosed, PanelLeft, X } from 'lucide-react'
import { indexGraph, trace, type CodeClass, type Endpoint, type Graph } from './graph'
import { layout } from './city/layout'
import { City } from './city/City'
import { Explorer } from './Explorer'
import { Inspector } from './Inspector'
import { RequestPath } from './RequestPath'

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
    <p>Select an endpoint to see possible static calls. Use the branch arrows for alternate paths. Numbers show call depth along one path. Click a connector for its source evidence.</p>
    <p><strong className="verified">Verified</strong> — Roslyn resolved a method call or a direct type reference in the source.</p>
    <p><strong className="inferred">Inferred</strong> — A matching interface registration suggests a specific implementation. Runtime dispatch and execution order can differ.</p>
    <p>The analyzer reads source only. It skips unsupported or unresolved calls, external libraries and callbacks. It does not run source generators.</p>
    <h3>Analysis diagnostics ({graph.diagnostics.length})</h3>
    {graph.diagnostics.map((message, i) => <p key={i}>{message}</p>)}
  </dialog>
}

function Workspace({ graph }: { graph: Graph }) {
  const city = useMemo(() => layout(graph), [graph])
  const [active, setActive] = useState<Endpoint | undefined>(() =>
    graph.endpoints.find(e => e.verb === 'GET' && e.route === '/api/orders/{id}') ?? graph.endpoints[0])
  const [selected, setSelected] = useState<CodeClass>()
  const [branch, setBranch] = useState(0)
  const [help, setHelp] = useState(false)
  const [sidebar, setSidebar] = useState(() => window.innerWidth > 850)
  const { paths, truncated } = useMemo(() => trace(graph, active), [graph, active])
  const selectClass = (item: CodeClass) => {
    setSelected(item)
    if (window.innerWidth <= 850) setSidebar(false)
  }
  const changeEndpoint = (endpoint?: Endpoint) => {
    setActive(endpoint)
    setBranch(0)
    setSelected(undefined)
    if (window.innerWidth <= 850) setSidebar(false)
  }
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape' && !help) setSelected(undefined)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [help])

  return <main>
    <header className="top">
      <h1><img src="/mark.svg" alt="" />CodeCity</h1><div className="separator" />
      <span className="project"><FolderClosed size={17} />{graph.project}<span>C#</span></span>
      <button className={'status' + (graph.diagnostics.length ? ' warning' : '')} onClick={() => setHelp(true)}>
        <i />{graph.diagnostics.length ? graph.diagnostics.length + ' diagnostics' : 'Analysis complete'}</button>
      <div className="separator" />
      <button className="guide" onClick={() => setHelp(true)} aria-label="City guide"><CircleHelp size={17} /><span>Guide</span></button>
    </header>
    <div className="workspace">
      {sidebar && <Explorer graph={graph} layout={city} active={active} selected={selected}
        onEndpoint={changeEndpoint} onSelect={selectClass} />}
      <div className="viewport">
        <button className="toggle icon floating" aria-label="Toggle explorer" aria-pressed={sidebar}
          title="Toggle explorer" onClick={() => setSidebar(!sidebar)}><PanelLeft /></button>
        <City layout={city} path={paths[branch]} selected={selected} onSelect={selectClass} />
        {selected && <Inspector key={selected.id} graph={graph} item={selected}
          close={() => setSelected(undefined)} onSelect={selectClass} />}
        <RequestPath key={(active?.methodId ?? '') + branch} endpoint={active} paths={paths}
          branch={branch} truncated={truncated} onBranch={setBranch} onSelect={selectClass} clear={() => changeEndpoint()} />
      </div>
    </div>
    {help && <Guide graph={graph} close={() => setHelp(false)} />}
  </main>
}

export function App() {
  const [graph, setGraph] = useState<Graph>()
  const [error, setError] = useState('')
  useEffect(() => {
    fetch('/analysis.json', { cache: 'no-store' })
      .then(response => {
        if (!response.ok || !response.headers.get('Content-Type')?.includes('application/json'))
          throw new Error('No analysis found.')
        return response.json()
      }).then(indexGraph).then(setGraph).catch(err => setError(err.message))
  }, [])
  if (error) return <div className="empty" role="alert">{error} Run <code>npm run analyze</code> in web and reload.</div>
  if (!graph) return <div className="empty">Loading the city…</div>
  return <Workspace graph={graph} />
}
