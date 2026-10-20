import { useEffect, useState } from 'react'
import {
  collection, doc, limit, onSnapshot, orderBy, query, serverTimestamp, writeBatch,
} from 'firebase/firestore'
import { db } from '../firebase'
import { announceWorkshopChange } from '../lib/notifications'
import { fmtDateTime } from '../lib/dates'

const LOG_PREVIEW = 4

export default function Workshop({ me }) {
  const [status, setStatus] = useState(undefined)
  const [log, setLog] = useState([])
  const [showAll, setShowAll] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => onSnapshot(
    doc(db, 'workshop', 'status'),
    (snap) => setStatus(snap.exists() ? snap.data() : null),
    (err) => setError(err.message),
  ), [])

  useEffect(() => onSnapshot(
    query(collection(db, 'workshopLog'), orderBy('at', 'desc'), limit(100)),
    (snap) => setLog(snap.docs.map((d) => ({ id: d.id, ...d.data() }))),
    (err) => setError(err.message),
  ), [])

  const open = status?.open === true

  async function toggle() {
    const next = !open
    const verb = next ? 'OPEN' : 'CLOSED'
    if (!confirm(`Mark the workshop as ${verb}? Everyone will be notified.`)) return
    setBusy(true)
    setError('')
    try {
      const batch = writeBatch(db)
      batch.set(doc(db, 'workshop', 'status'), {
        open: next,
        updatedByUid: me.uid,
        updatedByName: me.name,
        updatedAt: serverTimestamp(),
      })
      batch.set(doc(collection(db, 'workshopLog')), {
        open: next,
        byUid: me.uid,
        byName: me.name,
        at: serverTimestamp(),
      })
      await batch.commit()
      announceWorkshopChange()
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  const shown = showAll ? log : log.slice(0, LOG_PREVIEW)

  return (
    <section className={`card workshop ${status === undefined ? '' : open ? 'is-open' : 'is-closed'}`}>
      <div className="workshop-head">
        <div>
          <div className="eyebrow">Workshop</div>
          <div className="workshop-state">
            {status === undefined ? '…' : open ? 'OPEN' : 'CLOSED'}
          </div>
          {status && (
            <div className="workshop-by">
              {open ? 'Opened' : 'Closed'} by {status.updatedByName} · {fmtDateTime(status.updatedAt)}
            </div>
          )}
        </div>
        <span className="workshop-light" aria-hidden />
      </div>

      <button className={`btn btn-lg ${open ? 'btn-danger' : 'btn-success'}`} onClick={toggle} disabled={busy || status === undefined}>
        {busy ? 'Updating…' : open ? 'Mark as CLOSED' : 'Mark as OPEN'}
      </button>
      {error && <p className="error">{error}</p>}

      {log.length > 0 && (
        <div className="log">
          <div className="log-title">History · last 30 days</div>
          <ul>
            {shown.map((e) => (
              <li key={e.id}>
                <span className={`dot ${e.open ? 'green' : 'red'}`} />
                <span className="log-text"><b>{e.open ? 'Opened' : 'Closed'}</b> by {e.byName}</span>
                <span className="log-time">{fmtDateTime(e.at)}</span>
              </li>
            ))}
          </ul>
          {log.length > LOG_PREVIEW && (
            <button className="btn btn-link" onClick={() => setShowAll(!showAll)}>
              {showAll ? 'Show less' : `Show all (${log.length})`}
            </button>
          )}
        </div>
      )}
    </section>
  )
}
