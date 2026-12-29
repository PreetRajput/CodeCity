import { Braces, ChevronRight, FileCode2, X } from 'lucide-react'
import { source, type CodeClass, type Graph } from './graph'

export function Inspector({ graph, item, close, onSelect }: {
  graph: Graph; item: CodeClass; close: () => void; onSelect: (item: CodeClass) => void
}) {
  const dependencies = item.dependencies.map(id => ({ target: graph.classes.get(id)!, confidence: 'verified' }))
  const inferred = new Set<CodeClass>()
  for (const method of item.methods)
    for (const edge of graph.calls.get(method.id) ?? [])
      if (edge.confidence === 'inferred') inferred.add(graph.methods.get(edge.to)!.owner)
  for (const target of inferred) dependencies.push({ target, confidence: 'inferred' })

  return <aside className="inspector floating" aria-label="Class details">
    <div className="inspector-title">
      <button className="icon" aria-label="Close inspector" onClick={close}><X /></button>
      <span><Braces size={15} />{item.namespace}</span>
      <h2>{item.name}</h2>
      <code><FileCode2 size={14} />{source(item.location)}</code>
    </div>
    <div className="inspector-body">
      <h3>Methods <small>{item.methods.length}</small></h3>
      {item.methods.map(method => <div className="method" key={method.id}>
        <code>{method.signature}</code>
        <small>{source(method.location)}</small>
        {graph.calls.get(method.id)?.map((edge, i) => {
          const step = graph.methods.get(edge.to)!
          return <details key={i}>
            <summary><strong className={edge.confidence}>{edge.confidence}</strong> · {step.owner.name}.{step.method.name}()</summary>
            {source(edge.location)}
            <p>{edge.evidence}</p>
          </details>
        })}
      </div>)}
      {!item.methods.length && <p>No declared methods.</p>}
      <h3>Dependencies <small>{dependencies.length}</small></h3>
      {dependencies.map(({ target, confidence }) =>
        <button className="dependency" key={target.id + confidence} title={target.id}
          onClick={() => onSelect(target)}>{target.name}
          <span className={confidence}>{confidence}</span><ChevronRight size={14} />
        </button>)}
      {!dependencies.length && <p>No identified project dependencies.</p>}
    </div>
  </aside>
}
