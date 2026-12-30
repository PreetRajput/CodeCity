import { useEffect, useRef, useState } from 'react'
import { ArrowRight, Github, GitBranch, GitCommitHorizontal, LoaderCircle, X } from 'lucide-react'
import type { Graph } from './graph'
import { analyze, request } from './review/revisions'
import { openPull } from './review/pull'
import type { Session } from './review/share'

type Branch = { name: string; sha: string }
type Choices = { branches: Branch[]; more: boolean; defaultBranch: string }

export function ImportDialog({ close, onLoad, onReview, current, sample }: {
  close: () => void; onLoad: (graph: Graph) => void; onReview: (review: Session) => void; current: Graph; sample: Graph
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const abort = useRef<AbortController | null>(null)
  const [url, setUrl] = useState(current.repository ? 'https://github.com/' + current.repository.name : '')
  const [choices, setChoices] = useState<Choices>()
  const [page, setPage] = useState(1)
  const [branch, setBranch] = useState('')
  const [commit, setCommit] = useState('')
  const [progress, setProgress] = useState('')
  const [error, setError] = useState('')
  const pull = /\/pull(?:\/|$)/i.test(url.trim())
  useEffect(() => {
    ref.current?.showModal()
    return () => abort.current?.abort()
  }, [])

  function choose(b: Branch) { setBranch(b.name); setCommit(b.sha); setError('') }

  async function submit(nextPage?: number) {
    const controller = new AbortController()
    abort.current = controller
    setError('')
    setProgress('Connecting to GitHub')
    try {
      if (pull) {
        const review = await openPull(url, controller.signal, setProgress)
        if (!controller.signal.aborted) onReview(review)
      } else if (!choices || nextPage) {
        const data = await request<Choices>({ action: 'branches', url, page: nextPage ?? 1 }, controller.signal, setProgress)
        if (!choices) choose(data.branches.find(b => b.name === data.defaultBranch) ?? data.branches[0])
        setChoices({ ...data, branches: [...(choices?.branches ?? []), ...data.branches] })
        setPage(nextPage ?? 1)
      } else {
        const snapshot = await analyze(url, branch, { sha: commit.trim().toLowerCase(), message: '', author: '', date: '' },
          controller.signal, setProgress)
        onLoad(snapshot.graph)
      }
    } catch (e) {
      if (!controller.signal.aborted) setError(e instanceof Error ? e.message : 'Import failed. Please try again.')
    } finally {
      setProgress('')
    }
  }
  return <dialog className="import-dialog" ref={ref} onClose={close} aria-label="Import repository">
    <button className="icon" aria-label="Close import" onClick={close}><X /></button>
    <h2><Github size={22} />Import from GitHub</h2>
    <p>Paste a public repository or pull request URL. CodeCity reads source locally without running the project or installing its packages.</p>
    <form onSubmit={e => { e.preventDefault(); if (!progress) void submit() }}>
      <fieldset disabled={!!progress}>
        <label>GitHub repository URL or pull request<input autoFocus required type="url" value={url}
          placeholder="https://github.com/owner/repo/pull/123" onChange={e => {
            setUrl(e.target.value); setChoices(undefined); setError('')
          }} /></label>
        {pull && <small>Compare the common ancestor with the PR head, pinned by commit SHA.</small>}
        {!choices && !pull && <button type="button" className="example" onClick={() => {
          setUrl('https://github.com/dotnet-architecture/eShopOnWeb'); setError('')
        }}>Try dotnet-architecture/eShopOnWeb</button>}
        {choices && <>
          <label><span><GitBranch size={15} />Branch</span>
            <select value={branch} onChange={e => choose(choices.branches.find(b => b.name === e.target.value)!)}>
              {choices.branches.map(b => <option key={b.name}>{b.name}</option>)}
            </select></label>
          {choices.more && <button type="button" className="example" onClick={() => submit(page + 1)}>Load more branches</button>}
          <label><span><GitCommitHorizontal size={15} />Commit SHA</span>
            <input value={commit} required spellCheck={false} onChange={e => setCommit(e.target.value)} /></label>
          <small>Use the branch tip or enter a full commit SHA from this branch.</small>
        </>}
      </fieldset>
      {error && <p role="alert">{error}</p>}
      {progress && <div className="progress" role="status"><LoaderCircle size={17} />{progress}…</div>}
      <footer>
        {current !== sample && !progress && <button type="button" onClick={() => onLoad(sample)}>Open sample</button>}
        {progress ? <button type="button" className="primary" onClick={close}>Cancel import</button>
          : <button className="primary" type="submit">{pull ? 'Review pull request' : choices ? 'Analyze snapshot' : 'Load branches'}<ArrowRight size={16} /></button>}
      </footer>
    </form>
  </dialog>
}
