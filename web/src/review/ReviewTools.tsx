import { useEffect, useRef, useState } from 'react'
import { Check, Copy, ExternalLink, GitPullRequest, Share2, X } from 'lucide-react'
import { pullUrl, type Pull } from './pull'
import { shareUrl, type Selection, type Session } from './share'

export function PullSummary({ pull }: { pull: Pull }) {
  return <div className="pull-summary">
    <a href={pullUrl(pull)} target="_blank" rel="noreferrer"><GitPullRequest size={15} />
      {pull.repository} #{pull.number}<ExternalLink size={12} /></a>
    <h2>{pull.title}</h2>
    <small>Opened by @{pull.author}</small>
    <details><summary>PR description</summary>
      <p>{pull.description || 'No description provided.'}</p>
      <code>Merge base · {pull.mergeBase}</code>
      <code>Head · {pull.headRepository} · {pull.head}</code>
    </details>
  </div>
}

export function Share({ session, selection }: { session: Session; selection: Selection }) {
  const ref = useRef<HTMLDialogElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const [url, setUrl] = useState('')
  const [error, setError] = useState('')
  const [copied, setCopied] = useState(false)
  function show() {
    setError('')
    setUrl('')
    setCopied(false)
    try { setUrl(shareUrl(session, selection, window.location)) }
    catch (e) { setError((e as Error).message) }
    ref.current?.showModal()
  }
  useEffect(() => { if (url) input.current?.select() }, [url])
  async function copy() {
    try {
      await navigator.clipboard.writeText(url)
      setCopied(true)
      setError('')
    } catch {
      input.current?.select()
      setError('Clipboard access is unavailable. Copy the selected link manually.')
    }
  }
  return <>
    <button className="share" onClick={show} aria-label="Share Review" title="Share Review">
      <Share2 size={15} /><span>Share Review</span>
    </button>
    <dialog ref={ref} aria-label="Share this review" className="share-dialog">
      <button className="icon" aria-label="Close sharing" onClick={() => ref.current?.close()}><X /></button>
      <h2><Share2 size={18} />Share this review</h2>
      {url && <>
        <p>Opens the pinned revisions, comparison view, filter and current selection.
          The link excludes code and chat messages.</p>
        <input ref={input} readOnly aria-label="Review link" value={url} onFocus={e => e.target.select()} />
        <p>{session.pair[0].graph.repository ? 'The recipient needs CodeCity with the local analyzer and public GitHub access.' :
          'This comparison uses the bundled StoreApi fixture.'}
          {location.hostname === '127.0.0.1' || location.hostname === 'localhost' ?
            ' This address opens on the recipient’s own machine. Use the same local port or move the fragment to another CodeCity instance.' : ''}</p>
        <button className="primary" onClick={copy}>{copied ? <Check size={16} /> : <Copy size={16} />}
          {copied ? 'Copied' : 'Copy link'}</button>
      </>}
      {error && <p role="alert">{error}</p>}
    </dialog>
  </>
}
