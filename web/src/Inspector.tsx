import { Braces, ChevronRight, ExternalLink, FileCode2, X } from 'lucide-react'
import { useLayoutEffect, useRef, useState } from 'react'
import { githubSource, source, type CodeClass, type Graph, type Link, type Location, type Method } from './graph'

export function SourceView({ graph, at }: { graph: Graph; at: Location }) {
  const ref = useRef<HTMLDivElement>(null)
  const lines = graph.sources?.[at.file]?.split(/\r\n?|\n/) ?? []
  const [start, setStart] = useState(Math.max(0, at.line - 50))
  const end = Math.min(start + 250, lines.length)
  useLayoutEffect(() => {
    const focus = ref.current?.querySelector('mark')
    if (focus && ref.current) ref.current.scrollTop = focus.offsetTop - 55
  }, [start])
  return <>
    <div className="source-scroll" ref={ref}>
      <pre>{lines.slice(start, end).map((line, i) => {
        const number = start + i + 1
        const Row = number === at.line ? 'mark' : 'span'
        return <Row key={number}><i>{number}</i>{line || ' '}</Row>
      })}</pre>
      {!lines.length && <p>Source unavailable. Regenerate the snapshot.</p>}
    </div>
    {lines.length > 250 && <div className="source-nav">
      <button disabled={!start} onClick={() => setStart(Math.max(0, start - 250))}>Earlier</button>
      {start + 1}–{end} of {lines.length}
      <button disabled={end >= lines.length} onClick={() => setStart(end)}>Later</button>
    </div>}
  </>
}

export function Inspector({ graph, item, focus, openAt, close, onSelect }: {
  graph: Graph; item: CodeClass; focus?: Method; close: () => void; onSelect: (item: CodeClass) => void
  openAt?: Location
}) {
  const [at, setAt] = useState<Location | undefined>(openAt)
  const location = at ?? focus?.location ?? item.location
  const github = githubSource(graph, location)
  const { incoming, outgoing } = graph.neighbors.get(item.id)!
  const methods = focus ? [focus, ...item.methods.filter(m => m !== focus)] : item.methods
  function links(title: string, values: Link[]) {
    return <>
      <h3 className={title.toLowerCase()}>{title} dependencies <small>{values.length}</small></h3>
      {values.map(({ owner, confidence }) =>
        <button className="dependency" key={owner.id} title={owner.project + ' · ' + owner.namespace}
          onClick={() => onSelect(owner)}>{owner.name}
          <span className={confidence}>{confidence}</span><ChevronRight size={14} />
        </button>)}
      {!values.length && <p>None identified.</p>}
    </>
  }
  return <aside className={'inspector floating' + (at ? ' reading' : '')} aria-label="Class details">
    <div className="inspector-title">
      <button className="icon" aria-label="Close inspector" onClick={close}><X /></button>
      <span><Braces size={15} />{item.namespace}</span>
      <h2>{item.name}</h2>
      {graph.repository && <small>{item.project}</small>}
      <code><FileCode2 size={14} />{source(location)}</code>
      <div className="source-actions">
        <button onClick={() => setAt(at ? undefined : location)}>{at ? 'Back to details' : 'View source'}</button>
        {github && <a href={github} target="_blank" rel="noreferrer">GitHub <ExternalLink size={13} /></a>}
      </div>
    </div>
    {at ? <SourceView graph={graph} at={at} /> : <div className="inspector-body">
      <h3>Methods <small>{item.methods.length}</small></h3>
      {methods.map(method => <div className={'method' + (method === focus ? ' focused' : '')} key={method.id}>
        <code>{method.signature}</code>
        <button title="View method source" onClick={() => setAt(method.location)}><small>{source(method.location)}</small></button>
        {graph.calls.get(method.id)?.map((edge, i) => {
          const step = graph.methods.get(edge.to)!
          return <details key={i}>
            <summary><strong className={edge.confidence}>{edge.confidence}</strong> · {step.owner.name}.{step.method.name}()</summary>
            <button onClick={() => setAt(edge.location)}>{source(edge.location)}</button>
            <p>{edge.evidence}</p>
          </details>
        })}
      </div>)}
      {!methods.length && <p>No declared methods.</p>}
      {links('Outgoing', outgoing)}
      {links('Incoming', incoming)}
    </div>}
  </aside>
}
