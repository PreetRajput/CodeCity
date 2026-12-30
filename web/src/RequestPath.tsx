import { ChevronLeft, ChevronRight, GitBranch, Pause, Play, Route, X } from 'lucide-react'
import { Fragment, useEffect, useRef, useState } from 'react'
import { source, type Call, type CodeClass, type Endpoint, type Method, type Path } from './graph'
import { Verb } from './Explorer'

function Connector({ edge, onShow }: { edge: Call; onShow: () => void }) {
  return <button className={'connector ' + edge.confidence} data-confidence={edge.confidence}
    aria-label={edge.confidence + ' call details'} title={edge.evidence + ' · ' + source(edge.location)} onClick={onShow}>
    <span /><ChevronRight size={15} />
  </button>
}

export function RequestPath({ endpoint, paths, branch, truncated, outside, cursor, playing, play, onBranch, onSelect, clear }: {
  endpoint?: Endpoint; paths: Path[]; branch: number; truncated: boolean
  outside: boolean; cursor?: number; playing: boolean; play: () => void
  onBranch: (index: number) => void; onSelect: (item: CodeClass, method: Method) => void; clear: () => void
}) {
  const [edge, setEdge] = useState<Call>()
  const flow = useRef<HTMLDivElement>(null)
  useEffect(() => {
    flow.current?.querySelector('[aria-current="step"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [cursor])
  const path = paths[branch]
  if (!endpoint || !path) return <div className="path none"><Route />Select an endpoint to trace its static calls.</div>
  return <section className="path" aria-label="Request path">
    <header>
      <h2><Route size={17} />Request path</h2>
      <div className="route-name"><Verb verb={endpoint.verb} />{endpoint.route}</div>
      {path.steps.length > 1 && <button className="play" onClick={play}>
        {playing ? <Pause size={13} /> : <Play size={13} />}
        {playing ? 'Pause' : cursor === undefined ? 'Play journey' : cursor === path.steps.length - 1 ? 'Replay' : 'Resume'}
      </button>}
      {outside && <span>Filtered path</span>}
      {paths.length > 1 && <div className="branch">
        <button className="icon" aria-label="Previous branch" onClick={() => onBranch((branch + paths.length - 1) % paths.length)}>
          <ChevronLeft /></button><GitBranch size={14} />{branch + 1} / {paths.length}
        <button className="icon" aria-label="Next branch" onClick={() => onBranch((branch + 1) % paths.length)}>
          <ChevronRight /></button>
      </div>}
      {path.cycle && <span>Cycle</span>}{truncated && <span>Truncated</span>}
      <div className="legend"><span className="verified">Verified</span><span className="inferred">Inferred</span></div>
      <button className="icon" aria-label="Clear request path" title="Clear request path" onClick={clear}><X /></button>
    </header>
    <div ref={flow} className="flow" data-testid="request-path">
      {path.steps.map(({ owner, method, incoming }, index) => <Fragment key={index}>
        {incoming && <Connector edge={incoming} onShow={() => setEdge(edge === incoming ? undefined : incoming)} />}
        <button className="step" aria-current={cursor === index ? 'step' : undefined}
          onClick={() => onSelect(owner, method)} title={method.signature + ' · ' + source(method.location)}>
          <b>{index + 1}</b><span>{owner.name}<code>{method.name}()</code></span>
        </button>
      </Fragment>)}
    </div>
    {edge && <CallEvidence edge={edge} close={() => setEdge(undefined)} />}
  </section>
}

export function CallEvidence({ edge, close }: { edge: Call; close(): void }) {
  return <div className="evidence floating">
    <button className="icon" aria-label="Close evidence" onClick={close}><X /></button>
    <strong className={edge.confidence}>{edge.confidence} call</strong>
    <p>{edge.evidence}</p><code>{source(edge.location)}</code>
  </div>
}
