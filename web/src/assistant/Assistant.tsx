import { useEffect, useRef, useState } from 'react'
import { ArrowDownRight, ArrowUp, ChevronLeft, ChevronRight, FileCode2, Focus, Route, Sparkles, Square, Trash2, X } from 'lucide-react'
import { githubSource, source, type Graph } from '../graph'
import { SourceView } from '../Inspector'
import { ask, status } from './client'
import { locate, resolveTour, type Context, type Evidence, type Jump, type Walk } from './evidence'
import { retrieve, suggestions } from './retrieve'
import { maxQuestion, type Choice } from './protocol'

interface Props {
  context: Context
  open: boolean
  close(): void
  jump(target: Jump, source: boolean): void
  walk(walk: Walk, index?: number): void
}
type Card = Evidence & { show: Choice['show'] }
type Turn = { question: string; cards: Card[]; error?: string }
const chats = new WeakMap<Graph, Map<string, Turn[]>>()

export function AskButton({ open, toggle }: { open: boolean; toggle(): void }) {
  return <button className="ask-toggle" aria-label="Ask CodeCity" title="Ask CodeCity" aria-pressed={open} onClick={toggle}>
    <Sparkles size={16} /><span>Ask</span></button>
}

function FileDialog({ target, close }: { target: Jump; close(): void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => { dialog.current?.showModal() }, [])
  const url = githubSource(target.graph, target.ref)
  return <dialog className="file-dialog" ref={dialog} onClose={close}>
    <button className="icon" aria-label="Close source" onClick={close}><X /></button>
    <h2><FileCode2 size={17} />{source(target.ref)}</h2>
    {url && <a href={url} target="_blank" rel="noreferrer">Open on GitHub</a>}
    <SourceView graph={target.graph} at={target.ref} />
  </dialog>
}

function Answer({ card, context, jump, walk }: Pick<Props, 'context' | 'jump' | 'walk'> & { card: Card }) {
  const [index, setIndex] = useState<number>()
  const target = card.ref && locate(context, card.ref)
  const tour = card.tour && resolveTour(context, card.tour)
  const step = index === undefined ? undefined : tour?.path.steps[index]
  const move = (i?: number) => {
    const actual = card.tour && resolveTour(context, card.tour)
    if (!actual || (i !== undefined && !actual.path.steps[i])) return
    setIndex(i)
    walk(actual, i)
  }
  const cite = (read: boolean) => {
    const actual = card.ref && locate(context, card.ref)
    if (actual) jump(actual, read)
  }
  return <div className="answer">
    <p>{card.fact.text}</p>
    {card.show === 'quote' && <pre>{card.fact.excerpt}</pre>}
    {target && <div className="cite">
      <button onClick={() => cite(true)} title={source(target.ref)}>
        <FileCode2 size={13} /><span>{target.ref.side !== 'current' && target.ref.side + ' · '}
          {target.method ? target.method.name + ' · ' : ''}{target.ref.file.split('/').at(-1)}:{target.ref.line}</span>
      </button>
      {target.owner && <button title={'Focus ' + target.owner.name} aria-label={'Focus ' + target.owner.name}
        onClick={() => cite(false)}><Focus size={14} /></button>}
    </div>}
    {tour && <div className="walk-controls">
      <button className="play" onClick={() => move()}><Route size={14} />Show path</button>
      <button className="icon" aria-label="Previous method" disabled={!index} onClick={() => move(index! - 1)}><ChevronLeft /></button>
      <span>{index === undefined ? tour.path.steps.length + ' steps' : index + 1 + ' / ' + tour.path.steps.length}</span>
      <button className="icon" aria-label="Next method" disabled={index === tour.path.steps.length - 1}
        onClick={() => move((index ?? -1) + 1)}><ChevronRight /></button>
      {step && <small className={step.incoming?.confidence}>{step.owner.name}.{step.method.name}()
        {step.incoming && ' · ' + step.incoming.confidence}</small>}
    </div>}
  </div>
}

export function Assistant({ context, open, close, jump, walk }: Props) {
  const { graph, revisions } = context
  const scope = revisions ?? graph.repository?.commit ?? 'local'
  const [turns, setTurns] = useState<Turn[]>(() => chats.get(graph)?.get(scope) ?? [])
  const [input, setInput] = useState('')
  const [provider, setProvider] = useState('')
  const [cloud, setCloud] = useState(false)
  const enabled = !!provider && (provider !== 'cloud' || cloud)
  const [message, setMessage] = useState('')
  const [file, setFile] = useState<Jump>()
  const [busy, setBusy] = useState(false)
  const controller = useRef<AbortController | null>(null)
  const scroll = useRef<HTMLDivElement>(null)
  const next = suggestions(context)
  useEffect(() => {
    if (!open) return
    setProvider('')
    setCloud(false)
    const task = new AbortController()
    setMessage('')
    status(task.signal).then(setProvider).catch(e => { if (!task.signal.aborted) setMessage(e.message) })
    return () => { task.abort(); controller.current?.abort() }
  }, [open])
  useEffect(() => {
    const conversations = chats.get(graph) ?? new Map<string, Turn[]>()
    conversations.set(scope, turns)
    if (conversations.size > 4) conversations.delete(conversations.keys().next().value!)
    chats.set(graph, conversations)
    if (scroll.current) scroll.current.scrollTop = scroll.current.scrollHeight
  }, [turns, graph, scope, open])

  async function submit(question: string) {
    question = question.trim()
    if (!question || controller.current || !enabled) return
    const task = new AbortController()
    controller.current = task
    setInput('')
    setBusy(true)
    const prior = turns.slice(-9)
    const cards: Card[] = []
    const update = (error?: string) => setTurns([...prior, { question, cards: [...cards], error }])
    update()
    try {
      const recent = prior.filter(t => !t.error).slice(-3).map(t => ({
        question: t.question, answer: t.cards.map(c => c.fact.text).join(' '),
      }))
      const { prompt, evidence } = retrieve(context, question, recent)
      await ask(prompt, task.signal, choice => {
        if (task.signal.aborted) return
        const item = evidence.find(e => e.fact.id === choice.id)!
        cards.push({ ...item, show: choice.show })
        update()
      }, provider === 'cloud' && cloud)
    } catch (e) {
      update(task.signal.aborted ? 'Stopped.' : e instanceof Error ? e.message : 'Request failed. Please retry.')
    } finally {
      setBusy(false)
      controller.current = null
    }
  }

  if (!open) return null
  const category = (kind: string) => kind === 'Source' && !revisions ? 'Evidence' : kind
  return <aside className="explorer assistant" aria-label="CodeCity assistant">
    <div className="assistant-title">
      <h2><Sparkles size={18} />Ask CodeCity</h2>
      <button className="icon" disabled={busy || !turns.length} aria-label="Clear conversation" title="Clear conversation"
        onClick={() => setTurns([])}><Trash2 /></button>
      <button className="icon" aria-label="Close assistant" onClick={close}><X /></button>
    </div>
    <div className="ai-scope"><span title={scope}>{graph.project} · {revisions?.split(' → ').map(sha => sha.slice(0, 7)).join(' → ') ??
      graph.repository?.commit.slice(0, 7) ?? 'local'}</span>
      <b>{provider === 'mock' ? 'Demo' : provider || 'Connecting'}</b></div>
    {provider === 'cloud' && <label className="ai-note">
      <input type="checkbox" checked={cloud} onChange={e => setCloud(e.target.checked)} disabled={busy} />
      Allow this chat to send questions, recent turns, file references and selected source excerpts to the configured cloud provider.
    </label>}
    <div className="conversation" ref={scroll} role="log" aria-label="Conversation">
      {!turns.length && <div className="welcome">
        <h3>{revisions ? 'Review the changes' : 'Explore this snapshot'}</h3>
        <p>{revisions ? 'Compare the source and follow potential impact to API routes.' :
          'Ask about a method, an API route, or how classes fit together.'}</p>
        {next.map(s => <button key={s} disabled={!enabled} onClick={() => submit(s)}>{s}<ArrowDownRight size={15} /></button>)}
      </div>}
      {turns.map((t, i) => <article key={i + ':' + t.question}>
        <div className="question">{t.question}</div>
        {t.cards.map((card, j) => <div key={card.fact.id}>
          {t.cards[j - 1]?.fact.kind !== card.fact.kind && <h3 className={card.fact.kind === 'Potential impact' ? 'potential' : ''}>
            {category(card.fact.kind)}</h3>}
          <Answer card={card} context={context} jump={(target, read) => {
            if (target.owner) jump(target, read)
            else setFile(target)
          }} walk={walk} />
        </div>)}
        {t.error && <p role="alert">{t.error} <button className="example" disabled={busy} onClick={() => submit(t.question)}>Retry</button></p>}
      </article>)}
      {busy && <div className="thinking" role="status">Checking evidence…</div>}
      {message && <p role="alert">{message}</p>}
    </div>
    <form className="composer" onSubmit={e => { e.preventDefault(); void submit(input) }}>
      <label><textarea rows={2} maxLength={maxQuestion} aria-label="Ask about code" value={input}
        onChange={e => setInput(e.target.value)} placeholder="Ask about code…"
        onKeyDown={e => {
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault()
            void submit(input)
          }
        }} />
        {busy ? <button type="button" className="icon" aria-label="Stop response" onClick={() => controller.current?.abort()}>
          <Square size={14} /></button> :
          <button className="icon" disabled={!enabled || !input.trim()} aria-label="Send question"><ArrowUp /></button>}
      </label>
      <small>Read-only · Static evidence, runtime behavior may differ.</small>
    </form>
    {file && <FileDialog target={file} close={() => setFile(undefined)} />}
  </aside>
}
