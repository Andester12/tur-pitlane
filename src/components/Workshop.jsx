import { useEffect, useState } from 'react'
import {
  collection, doc, limit, onSnapshot, orderBy, query, serverTimestamp, writeBatch,
} from 'firebase/firestore'
import { db } from '../firebase'
import { announceWorkshopChange } from '../lib/notifications'
import { fmtDateTime, fmtTime } from '../lib/dates'
import Icon from './Icon'

export function useWorkshopStatus() {
  const [status, setStatus] = useState(undefined)
  useEffect(() => onSnapshot(
    doc(db, 'workshop', 'status'),
    (snap) => setStatus(snap.exists() ? snap.data() : null),
    () => setStatus(null),
  ), [])
  return status
}

export function useWorkshopLog(max = 100) {
  const [log, setLog] = useState([])
  const [error, setError] = useState('')
  useEffect(() => onSnapshot(
    query(collection(db, 'workshopLog'), orderBy('at', 'desc'), limit(max)),
    (snap) => setLog(snap.docs.map((d) => ({ id: d.id, ...d.data() }))),
    (err) => setError(err.message),
  ), [max])
  return [log, error]
}

// Anyone on the team can open / close the workshop. Status + log are written together.
async function setWorkshopOpen(me, open) {
  const batch = writeBatch(db)
  batch.set(doc(db, 'workshop', 'status'), {
    open,
    updatedByUid: me.uid,
    updatedByName: me.name,
    updatedAt: serverTimestamp(),
  })
  batch.set(doc(collection(db, 'workshopLog')), {
    open,
    byUid: me.uid,
    byName: me.name,
    at: serverTimestamp(),
  })
  await batch.commit()
  announceWorkshopChange()
}

// Glowing status pill for the top bar. Tapping it opens the workshop panel.
export function WorkshopPill({ onClick }) {
  const status = useWorkshopStatus()
  const state = status === undefined ? 'loading' : status?.open ? 'open' : 'closed'
  return (
    <button className={`ws-pill ${state}`} onClick={onClick} aria-label="Workshop status">
      <span className="ws-dot" />
      <span className="ws-label">{state === 'loading' ? 'Workshop' : state === 'open' ? 'OPEN' : 'CLOSED'}</span>
      {status && (
        <span className="ws-meta">
          {status.open ? 'Unlocked' : 'Locked'} by {status.updatedByName.split(' ')[0]} · {fmtTime(status.updatedAt)}
        </span>
      )}
    </button>
  )
}

// Slide-over panel: big status, the toggle and the 30-day log.
export function WorkshopSheet({ me, open, onClose }) {
  const status = useWorkshopStatus()
  const [log] = useWorkshopLog()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const isOpen = status?.open === true

  async function toggle() {
    const next = !isOpen
    if (!confirm(`Mark the workshop as ${next ? 'OPEN' : 'CLOSED'}? Everyone will be notified.`)) return
    setBusy(true)
    setError('')
    try {
      await setWorkshopOpen(me, next)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <div className={`scrim ${open ? 'show' : ''}`} onClick={onClose} />
      <aside className={`sheet ${open ? 'show' : ''}`} aria-hidden={!open}>
        <div className="sheet-head">
          <span className="eyebrow">Workshop</span>
          <button className="icon-btn" onClick={onClose} aria-label="Close"><Icon name="close" /></button>
        </div>

        <div className={`ws-hero ${status === undefined ? '' : isOpen ? 'open' : 'closed'}`}>
          <div className="ws-hero-state">{status === undefined ? '…' : isOpen ? 'OPEN' : 'CLOSED'}</div>
          {status && (
            <div className="muted small">
              {isOpen ? 'Unlocked' : 'Locked'} by {status.updatedByName} · {fmtDateTime(status.updatedAt)}
            </div>
          )}
        </div>

        <button className={`btn btn-lg btn-block ${isOpen ? 'btn-danger' : 'btn-success'}`} onClick={toggle}
          disabled={busy || status === undefined}>
          {busy ? 'Updating…' : isOpen ? 'Lock workshop' : 'Unlock workshop'}
        </button>
        {error && <p className="error">{error}</p>}

        <div className="section-label">History · last 30 days</div>
        <LogList entries={log} />
      </aside>
    </>
  )
}

// Compact recent-activity card for the dashboard.
export function WorkshopLogCard({ onOpen }) {
  const [log, error] = useWorkshopLog(5)
  return (
    <section className="card">
      <div className="card-title">
        <span>Workshop log</span>
        <button className="link-btn" onClick={onOpen}>View all <Icon name="chevron" size={14} /></button>
      </div>
      {error && <p className="error">{error}</p>}
      {log.length === 0 ? <p className="muted small">No activity yet.</p> : <LogList entries={log} />}
    </section>
  )
}

function LogList({ entries }) {
  return (
    <ul className="log">
      {entries.map((e) => (
        <li key={e.id}>
          <span className={`dot ${e.open ? 'green' : 'red'}`} />
          <span className="log-text"><b>{e.open ? 'Unlocked' : 'Locked'}</b> by {e.byName}</span>
          <span className="log-time">{fmtDateTime(e.at)}</span>
        </li>
      ))}
    </ul>
  )
}
