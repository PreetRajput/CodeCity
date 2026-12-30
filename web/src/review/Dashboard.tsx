import { useState, type ReactNode } from 'react'
import { Box, FileCode2, GitPullRequest, Link2, Network, Route } from 'lucide-react'
import type { CodeClass } from '../graph'
import type { Comparison, Delta } from './compare'
import type { Reference } from '../assistant/evidence'
import type { Filter } from './map'
import { PullSummary } from './ReviewTools'
import type { Pull } from './pull'

interface Props {
  review: Comparison
  pull?: Pull
  filter: Filter
  selected?: string
  active?: string
  change(filter: Filter): void
  inspect(owner: CodeClass, at?: Reference): void
  inspectFile(file: Delta<string>): void
  trace(key: string): void
}

// Keep the number of DOM rows independent of the number of source declarations.
function Group<T>({ title, items, render, Icon }: {
  title: string; items: T[]; render(item: T): ReactNode; Icon: typeof Box
}) {
  const [page, setPage] = useState(0)
  const start = page * 12
  return <section className="review-group">
    <h3><Icon size={15} />{title}<small>{items.length}</small></h3>
    {items.slice(start, start + 12).map(render)}
    {items.length > 12 && <div className="source-nav">
      <button disabled={!page} onClick={() => setPage(page - 1)}>Previous</button>
      {page + 1} / {Math.ceil(items.length / 12)}
      <button disabled={start + 12 >= items.length} onClick={() => setPage(page + 1)}>Next</button>
    </div>}
  </section>
}

export function Dashboard({ review, pull, filter, selected, active, change, inspect, inspectFile, trace }: Props) {
  const [side, setSide] = useState<'before' | 'after'>('after')
  const graph = side === 'before' ? review.base : review.head
  const dependents = [...graph.classes].filter(id => review.classes.get(id)!.status === 'unchanged')
  const methods = [...graph.causes].filter(([, cause]) => cause.next || cause.reference)
  const diagnostics = [...review.before.diagnostics, ...review.after.diagnostics]
  return <aside className="explorer dashboard" aria-label="Review dashboard">
    {pull ? <PullSummary pull={pull} /> : <h2><GitPullRequest size={18} />Change review</h2>}
    <div className="change-counts">
      {(['added', 'removed', 'modified'] as const).map(status =>
        <button key={status} className={status} aria-pressed={filter === status}
          onClick={() => change(filter === status ? 'all' : status)}>
          <strong>{review.changed.filter(c => c.status === status).length}</strong>{status}
        </button>)}
    </div>
    <label>Show<select value={filter} aria-label="Show buildings" onChange={e => change(e.target.value as Filter)}>
      <option value="all">All buildings</option><option value="changed">Changed only</option>
      <option value="related">Changes and dependents</option>
      <option value="added">Added only</option><option value="removed">Removed only</option>
      <option value="modified">Modified only</option>
    </select></label>
    <div className="list">
      {!!diagnostics.length && <details><summary>{diagnostics.length} analysis diagnostics</summary>
        {diagnostics.map((text, i) => <p key={i}>{i < review.before.diagnostics.length ? 'Before' : 'After'} · {text}</p>)}</details>}
      <Group Icon={Box} title="Changed classes" items={review.changed} render={c =>
        <button className="row" key={c.id} title={c.id} aria-pressed={selected === c.id} onClick={() => inspect(c.owner)}>
          <span className={'dot ' + c.status} />{c.owner.name}<small className={c.status}>{c.status}</small>
        </button>} />
      <details><summary>Changed methods ({review.changed.reduce((count, c) => count + c.methods.length, 0)})</summary>
      <Group Icon={Network} title="Method changes" items={review.changed.flatMap(c =>
        c.methods.map(m => ({ change: c, method: (m.after ?? m.before)!, status: m.status })))} render={({ change, method, status }) =>
        <button className="row" key={method.id} aria-label={'Inspect method ' + change.owner.name + '.' + method.name}
          title={method.signature} onClick={() => inspect(change.owner, { ...method.location,
            side: status === 'removed' ? 'before' : 'after', ownerId: change.id, methodId: method.id })}>
          {change.owner.name}.{method.name}()<small className={status}>{status}</small>
        </button>} />
      </details>
      <Group Icon={Route} title="Potentially affected APIs" items={[...review.endpoints]} render={([key, e]) =>
        <button key={key} className="row endpoint" aria-pressed={key === active} title={e.methodId}
          onClick={() => trace(key)}><span className={'verb ' + e.verb}>{e.verb}</span>{e.route}
          {(!review.base.endpoints.has(key) || !review.head.endpoints.has(key)) &&
            <small>{review.base.endpoints.has(key) ? 'Before' : 'After'}</small>}
        </button>} />
      <Group Icon={Link2} title="Changed dependencies" items={review.dependencies} render={({ owner, link }) => {
        const target = link.after ?? link.before!
        return <button className="row" key={JSON.stringify([owner.id, target.owner.id])} onClick={() => inspect(owner)}>
          <span className={link.status}>{link.status === 'added' ? '+' : link.status === 'removed' ? '−' : '~'}</span>
          <span>{owner.name} → {target.owner.name}<small className={target.confidence}>{target.confidence}</small></span>
        </button>
      }} />
      <Group Icon={FileCode2} title="Changed C# files" items={review.files} render={file =>
        <button className="row" key={file.after ?? file.before} onClick={() => inspectFile(file)}>
          <span>{file.after ?? file.before}</span><small className={file.status}>{file.status}</small>
        </button>} />
      <details><summary>Dependent classes and methods</summary>
        <select aria-label="Dependents in revision" value={side} onChange={e => setSide(e.target.value as typeof side)}>
          <option value="before">Before</option><option value="after">After</option>
        </select>
        <p>Class dependencies include indirect type references. Only method evidence contributes to API impact.</p>
        <Group key={side} Icon={Box} title="Unchanged dependents" items={dependents} render={id =>
          <button className="row" key={id} title={id} onClick={() => inspect(graph.graph.classes.get(id)!)}>
            {graph.graph.classes.get(id)!.name}</button>} />
        <Group key={side + '-methods'} Icon={Network} title="Dependent methods" items={methods} render={([id, cause]) => {
          const { method, owner } = graph.graph.methods.get(id)!
          return <button className="row" key={id} title={method.signature} onClick={() => inspect(owner)}>
            {owner.name}.{method.name} <small>{cause.next?.confidence ?? 'type use'}</small></button>
        }} />
      </details>
    </div>
  </aside>
}
