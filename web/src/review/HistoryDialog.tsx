import { useEffect, useRef, useState } from 'react'
import { ArrowLeftRight, Check, GitCompareArrows, History, LoaderCircle, X } from 'lucide-react'
import type { Graph } from '../graph'
import { staticDemo } from './pull'
import { fixture, history, resolveSnapshot, snapshots, type Revision, type Snapshot } from './revisions'

export type Pair = [Snapshot, Snapshot]
export const short = (sha: string) => sha.slice(0, 7)
const date = new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })

export function HistoryDialog({ graph, previous, close, review }: {
  graph: Graph; previous?: Pair; close: () => void; review: (pair: Pair) => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const task = useRef<AbortController | null>(null)
  const repo = graph.repository
  const name = repo?.name ?? fixture
  const [entries, setEntries] = useState<Revision[]>([])
  const [base, setBase] = useState(previous?.[0].revision.sha ?? '')
  const [head, setHead] = useState(previous?.[1].revision.sha ?? '')
  const [progress, setProgress] = useState('Loading history')
  const [error, setError] = useState('')
  const [page, setPage] = useState(1)
  const [more, setMore] = useState(false)
  const [query, setQuery] = useState('')
  const available = new Map(snapshots.list(name).map(s => [s.revision.sha, s]))
  for (const s of previous ?? []) available.set(s.revision.sha, s)
  if (repo && !available.has(repo.commit)) available.set(repo.commit,
    { graph, revision: { sha: repo.commit, author: '', date: '', message: 'Current snapshot' } })
  const saved = [...available.values()]
  const extra = saved.filter(s => !entries.some(r => r.sha === s.revision.sha))
  const display = [...extra.map(s => s.revision), ...entries]
  const fail = (e: unknown) => setError(e instanceof Error ? e.message : 'Could not load this revision.')

  async function load(n: number) {
    const abort = new AbortController()
    task.current = abort
    setError('')
    setProgress('Loading history')
    try {
      const result = await history(repo, n, abort.signal, setProgress)
      setEntries(current => n === 1 ? result.commits : [...current, ...result.commits])
      setMore(result.more)
      setPage(n)
      if (n === 1 && !previous) {
        setHead(result.commits[0]?.sha ?? '')
        setBase(result.commits[repo ? 1 : result.commits.length - 1]?.sha ?? '')
      }
    } catch (e) { if (!abort.signal.aborted) fail(e) }
    finally { setProgress('') }
  }

  useEffect(() => {
    ref.current?.showModal()
    void load(1)
    return () => task.current?.abort()
  }, [])

  async function submit() {
    const abort = new AbortController()
    task.current = abort
    setError('')
    const resolve = (sha: string, position: string) => {
      const revision = display.find(r => r.sha === sha) ?? { sha, message: '', author: '', date: '' }
      const active = previous?.find(s => s.revision.sha === sha)
      if (active) return { graph: active.graph, revision }
      const update = (label: string) => setProgress(position + ' · ' + short(sha) + ' · ' + label)
      update('Opening snapshot')
      return resolveSnapshot(graph, revision, abort.signal, update)
    }
    try {
      const before = await resolve(base, '1 / 2')
      if (abort.signal.aborted) return
      const after = await resolve(head, '2 / 2')
      for (const snapshot of [before, after])
        if ([...snapshot.graph.classes.values()].some(c => !c.declarations?.length || c.methods.some(m => !m.declarations?.length)))
          throw new Error('Run npm run analyze and reload CodeCity to get declaration source ranges.')
      if (!abort.signal.aborted) review([before, after])
    } catch (e) { if (!abort.signal.aborted) fail(e) }
    finally { setProgress('') }
  }

  const picker = (label: string, sha: string, set: (value: string) => void) =>
    <label>{label}<input aria-label={label + ' SHA'} readOnly={!repo} value={sha} spellCheck={false}
      onChange={e => set(e.target.value.trim().toLowerCase())} title={sha} /></label>
  return <dialog className="history-dialog" ref={ref} onClose={close} aria-label="Commit history">
    <button className="icon" aria-label="Close history" onClick={close}><X /></button>
    <h2><History size={21} />Git Time Machine</h2>
    <p>{repo ? repo.name + ' · ' + repo.branch + ' · history through ' + short(repo.commit)
      : 'StoreApi · Offline fixture with three Git commits. ' + (staticDemo ? 'GitHub imports require the local analyzer.' :
        'Import a public repository to explore its history.')}</p>
    <fieldset disabled={!!progress}>
      <div className="revision-pair">
        {picker('Before', base, setBase)}
        <button className="icon" aria-label="Swap revisions" onClick={() => { setBase(head); setHead(base) }}><ArrowLeftRight /></button>
        {picker('After', head, setHead)}
      </div>
      <input className="commit-query" placeholder="Filter loaded commits by message, author or SHA" value={query}
        onChange={e => setQuery(e.target.value)} />
      <div className="commit-list">
        {display.filter(c => [c.sha, c.message, c.author].join(' ').toLowerCase().includes(query.toLowerCase())).map(c =>
          <div className="commit-row" key={c.sha}>
            <div><strong title={c.message}>{c.message.split('\n')[0] || 'Previously analyzed revision'}</strong>
              <small><code title={c.sha}>{short(c.sha)}</code>
                {c.date && ' · ' + c.author + ' · ' + date.format(new Date(c.date))}
                {(saved.some(s => s.revision.sha === c.sha) || repo?.commit === c.sha) && ' · cached'}
              </small></div>
            {(['Before', 'After'] as const).map((label, i) => {
              const active = (i ? head : base) === c.sha
              return <button key={label} aria-pressed={active} onClick={() => i ? setHead(c.sha) : setBase(c.sha)}>
                {active && <Check size={12} />}{label}</button>
            })}
          </div>)}
        {more && <button className="example" onClick={() => load(page + 1)}>Load older commits</button>}
      </div>
    </fieldset>
    {error && <p role="alert">{error} <button className="example" onClick={() => load(1)}>Reload history</button></p>}
    {!progress && head === base && <p>Select two different revisions.</p>}
    {progress && <div className="progress" role="status"><LoaderCircle size={16} />{progress}…</div>}
    <footer>
      <button onClick={close}>Cancel</button>
      <button className="primary" disabled={!!progress || !head || !base || head === base} onClick={submit}>
        <GitCompareArrows size={16} />Compare revisions</button>
    </footer>
  </dialog>
}
