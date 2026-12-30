import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowRight, Compass, LoaderCircle, X } from 'lucide-react'
import type { Path } from './graph'
import { restore, type Session } from './review/share'
import './walkthrough.css'

const key = 'codecity.store.tour.v1'
export function TourInvite({ start }: { start(): void }) {
  const [show, setShow] = useState(() => {
    try { return !localStorage.getItem(key) } catch { return true }
  })
  function dismiss() {
    setShow(false)
    try { localStorage.setItem(key, 'seen') } catch { /* The tour also works with storage disabled. */ }
  }
  if (!show) return null
  return <div className="tour-invite floating">
    <button onClick={() => { dismiss(); start() }}><Compass size={16} />Take a 2-minute tour</button>
    <button aria-label="Dismiss tour invitation" onClick={dismiss}><X size={14} /></button>
  </div>
}

export function TourCard({ step, title, close, children }: {
  step: number; title: string; close(): void; children: ReactNode
}) {
  return <aside className="tour" aria-label="StoreApi walkthrough">
    <header><Compass size={17} />StoreApi tour · {step} / 5
      <button aria-label="End tour" onClick={close}><X size={16} /></button></header>
    <div className="tour-track">{[1, 2, 3, 4, 5].map(i => <i key={i} className={i <= step ? 'seen' : ''} />)}</div>
    <h2 aria-live="polite">{title}</h2>
    {children}
  </aside>
}

const titles = ['Find the controller', 'Follow the service call', 'Check the inferred hop', 'Reach the database']
const notes = [
  'GET /api/orders/{id} starts here. Each numbered building is a class. The path below lists the methods.',
  'The solid line marks a call Roslyn resolved in the source. Click any connector below to inspect its evidence.',
  'The service uses an interface. A registration suggests this repository, so the dashed hop is inferred.',
  'The last call sends a query to the database layer. Compare two fixture commits to see why this endpoint deserves a retest.',
]

// The tour always uses the known fixture pair, independent of cached or reordered history.
const lesson = '#review=1&repo=store&from=62b395e0e8900886932aa4c40da7858fc725c2b3' +
  '&to=c2937fc540baec93a5d3d1427fc2382ffdca700e&view=changes&filter=related'

export function Walkthrough({ path, index, move, close, review }: {
  path: Path; index: number; move(index: number): void; close(): void; review(session: Session): void
}) {
  const task = useRef<AbortController | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => () => task.current?.abort(), [])
  async function compare() {
    const controller = new AbortController()
    task.current = controller
    setBusy(true)
    setError('')
    try {
      const session = await restore(lesson, controller.signal, () => {})
      if (!controller.signal.aborted) review(session)
    } catch {
      if (!controller.signal.aborted) {
        setError('The fixture comparison could not load. Check the demo files and retry.')
        setBusy(false)
      }
    }
  }
  return <TourCard step={index + 1} title={titles[index]} close={close}>
    <p>{notes[index]}</p>
    <nav aria-label="Order request steps">{path.steps.map(({ owner, method, incoming }, i) =>
      <button key={method.id} disabled={busy} aria-current={i === index ? 'step' : undefined} onClick={() => move(i)}>
        <b>{i + 1}</b><span>{owner.name}<code>{method.name}()</code></span>
        {incoming && <small className={incoming.confidence}>{incoming.confidence}</small>}
      </button>)}</nav>
    {error && <p role="alert">{error}</p>}
    <button className="primary" disabled={busy} onClick={() => index === 3 ? void compare() : move(index + 1)}>
      {busy ? <><LoaderCircle size={15} />Opening comparison…</> :
        <>{index === 3 ? 'Review the change' : 'Next call'}<ArrowRight size={15} /></>}</button>
  </TourCard>
}
