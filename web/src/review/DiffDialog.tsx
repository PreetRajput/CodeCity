import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import { FileDiff, X } from 'lucide-react'
import { githubSource, source, type Graph } from '../graph'
import type { Change, Delta } from './compare'
import { lineDiff, type Line } from './diff'
import { short, type Pair } from './HistoryDialog'
import type { Reference } from '../assistant/evidence'

function describe<T>(items: Delta<T>[], label: (item: T) => string) {
  return items.map(({ before, after, status }, i) => <span key={i} className={status}>
    {status} · {before && after && label(before) !== label(after) && label(before) + ' → '}{label(after ?? before!)}
  </span>)
}

function Cell({ graph, line }: { graph: Graph; line?: Line }) {
  if (!line) return <div />
  const at = { file: line.file, line: line.number }
  const href = githubSource(graph, at)
  return <div title={source(at)}>
    {href ? <a href={href} target="_blank" rel="noreferrer">{line.number}</a> : <i>{line.number}</i>}
    <code>{line.text.length > 4000 ? line.text.slice(0, 4000) + '…' : line.text}</code>
  </div>
}

export function DiffDialog({ pair, change, at, close }: {
  pair: Pair; change: Change | Delta<string>; at?: Reference; close(): void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    dialog.current?.showModal()
    dialog.current?.querySelector('.cited')?.scrollIntoView({ block: 'center' })
  }, [])
  const [before, after] = pair
  const item = 'owner' in change ? change : undefined
  const result = useMemo(() => lineDiff(before.graph, after.graph, change.before, change.after), [before, after, change])
  const pageSize = 150
  const cited = at ? result.rows.findIndex(row => {
    const line = at.side === 'before' ? row.left : row.right
    return line?.file === at.file && line.number === at.line
  }) : -1
  const [page, setPage] = useState(Math.floor((cited >= 0 ? cited : Math.max(0, result.rows.findIndex(r => !r.same))) / pageSize))
  const start = page * pageSize
  return <dialog className="diff-dialog" ref={dialog} aria-label="Source comparison" onClose={close}>
    <button className="icon" aria-label="Close diff" onClick={close}><X /></button>
    <h2><FileDiff size={20} />{'owner' in change ? change.owner.name : change.after ?? change.before}
      <small className={change.status}>{change.status}</small></h2>
    {item && <p>{item.owner.namespace} · {item.owner.project ?? after.graph.project}</p>}
    {item && <div className="deltas">
      {!!item.methods.length && <div>Methods {describe(item.methods, m => m.signature)}</div>}
      {!!item.endpoints.length && <div>Endpoints {describe(item.endpoints, e => e.verb + ' ' + e.route)}</div>}
      {!!item.dependencies.length && <div>Dependencies {describe(item.dependencies, l => l.owner.name + ' (' + l.confidence + ')')}</div>}
    </div>}
    <div className="diff-head">{pair.map(({ graph, revision }, i) => {
      const source = i ? change.after : change.before
      const target = typeof source === 'string' ? { file: source, line: 1 } : source?.location
      const href = target && githubSource(graph, target)
      return <div key={i}>
        {i ? 'After' : 'Before'}<code>{short(revision.sha)}</code>
        {target && (href ? <a href={href} target="_blank" rel="noreferrer">{target.file}</a> :
          <span>{target.file}</span>)}
        {!result.limited && <b className={i ? 'added' : 'removed'}>{i ? '+' + result.added : '−' + result.removed}</b>}
      </div>
    })}</div>
    {result.limited ? <p>This diff exceeds the line, edit or time limit. Open the files to compare the full source.</p> :
      <div className="diff-scroll" key={page}>
        {result.rows.slice(start, start + pageSize).map(({ left, right, same }, i) => {
          const previous = result.rows[start + i - 1]
          const fileChange = (left && left.file !== previous?.left?.file && (item?.before?.declarations?.length ?? 0) > 1) ||
            (right && right.file !== previous?.right?.file && (item?.after?.declarations?.length ?? 0) > 1)
          return <Fragment key={i}>
            {fileChange && <div className="diff-files"><span>{left?.file}</span><span>{right?.file}</span></div>}
            <div className={'diff-row' + (same ? '' : ' edited') + (start + i === cited ? ' cited' : '')}>
              <Cell graph={before.graph} line={left} /><Cell graph={after.graph} line={right} />
            </div>
          </Fragment>
        })}
      </div>}
    {result.rows.length > pageSize && <div className="source-nav">
      <button disabled={!page} onClick={() => setPage(page - 1)}>Previous lines</button>
      {page + 1} / {Math.ceil(result.rows.length / pageSize)}
      <button disabled={start + pageSize >= result.rows.length} onClick={() => setPage(page + 1)}>Next lines</button>
    </div>}
  </dialog>
}
