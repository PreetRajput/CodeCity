import { useEffect, useRef, useState } from 'react'
import { ArrowRight, Github, GitBranch, GitCommitHorizontal, LoaderCircle, X } from 'lucide-react'
import { indexGraph, type Analysis, type Graph } from './graph'

type Branch = { name: string; sha: string }
type Choices = { branches: Branch[]; more: boolean; defaultBranch: string }

async function request<T>(body: object, signal: AbortSignal, progress: (label: string) => void): Promise<T> {
  const response = await fetch('/__codecity/import', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal,
  })
  if (!response.body || !response.headers.get('Content-Type')?.includes('application/x-ndjson'))
    throw new Error('Start CodeCity with npm run dev or npm run preview to enable repository imports.')
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
  let buffer = ''
  while (true) {
    const { done, value } = await reader.read()
    if (done) throw new Error('The analyzer stopped before finishing. Try a smaller repository.')
    buffer += value
    let end
    while ((end = buffer.indexOf('\n')) >= 0) {
      const event = JSON.parse(buffer.slice(0, end))
      buffer = buffer.slice(end + 1)
      if (event.error) throw new Error(event.error)
      if (event.progress) progress(event.progress)
      if (event.result) return event.result
    }
  }
}

export function ImportDialog({ close, onLoad, current, sample }: {
  close: () => void; onLoad: (graph: Graph) => void; current: Graph; sample: Graph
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
      if (!choices || nextPage) {
        const data = await request<Choices>({ action: 'branches', url, page: nextPage ?? 1 }, controller.signal, setProgress)
        if (!choices) choose(data.branches.find(b => b.name === data.defaultBranch) ?? data.branches[0])
        setChoices({ ...data, branches: [...(choices?.branches ?? []), ...data.branches] })
        setPage(nextPage ?? 1)
      } else {
        const data = await request<Analysis>({ action: 'analyze', url, branch, commit: commit.trim() },
          controller.signal, setProgress)
        onLoad(indexGraph(data))
      }
    } catch (e) {
      if (!controller.signal.aborted) setError(e instanceof Error ? e.message : 'Import failed. Please try again.')
    } finally {
      setProgress('')
    }
  }
  return <dialog className="import-dialog" ref={ref} onClose={close} aria-label="Import repository">
    <button className="icon" aria-label="Close import" onClick={close}><X /></button>
    <h2><Github size={22} />Import repository</h2>
    <p>Explore a public GitHub snapshot. CodeCity reads C# source locally without running the project or installing its packages.</p>
    <form onSubmit={e => { e.preventDefault(); if (!progress) void submit() }}>
      <fieldset disabled={!!progress}>
        <label>GitHub repository URL<input autoFocus required type="url" value={url}
          placeholder="https://github.com/owner/repository" onChange={e => {
            setUrl(e.target.value); setChoices(undefined); setError('')
          }} /></label>
        {!choices && <button type="button" className="example" onClick={() => {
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
          : <button className="primary" type="submit">{choices ? 'Analyze snapshot' : 'Load branches'}<ArrowRight size={16} /></button>}
      </footer>
    </form>
  </dialog>
}
