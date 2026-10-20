import { useEffect, useState } from 'react'
import { doc, onSnapshot, serverTimestamp, setDoc } from 'firebase/firestore'
import { db } from '../firebase'
import { todayStr, fmtTime } from '../lib/dates'
import { distanceMeters, getPosition } from '../lib/geo'
import { queueAttendanceSync } from '../lib/attendanceSheet'

// GPS readings worse than this (in metres) are treated as unreliable.
const MAX_ACCURACY = 150

export default function MarkPresent({ me }) {
  const [today, setToday] = useState(todayStr())
  const [record, setRecord] = useState(undefined)
  const [workshop, setWorkshop] = useState(undefined)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')

  // Roll over to the new day if the app stays open past midnight.
  useEffect(() => {
    const refresh = () => setToday(todayStr())
    document.addEventListener('visibilitychange', refresh)
    const t = setInterval(refresh, 60_000)
    return () => { document.removeEventListener('visibilitychange', refresh); clearInterval(t) }
  }, [])

  useEffect(() => onSnapshot(
    doc(db, 'attendance', `${today}_${me.uid}`),
    (snap) => setRecord(snap.exists() ? snap.data() : null),
    () => setRecord(null),
  ), [today, me.uid])

  useEffect(() => onSnapshot(
    doc(db, 'config', 'workshop'),
    (snap) => setWorkshop(snap.exists() ? snap.data() : null),
    () => setWorkshop(null),
  ), [])

  async function markPresent() {
    setBusy(true)
    setMessage('Checking your location…')
    try {
      const pos = await getPosition()
      const dist = Math.round(distanceMeters(pos, workshop))
      if (dist > workshop.radius) {
        setMessage(
          pos.accuracy > MAX_ACCURACY
            ? `GPS signal is weak (±${Math.round(pos.accuracy)} m). Step near a window or door and try again.`
            : `You're about ${dist} m from the workshop. You need to be within ${workshop.radius} m.`,
        )
        return
      }
      await setDoc(doc(db, 'attendance', `${today}_${me.uid}`), {
        uid: me.uid,
        name: me.name,
        domain: me.domain,
        date: today,
        at: serverTimestamp(),
        lat: pos.lat,
        lng: pos.lng,
        accuracy: pos.accuracy,
        manual: false,
        markedByName: null,
      })
      queueAttendanceSync(today)
      setMessage('')
    } catch (err) {
      setMessage(err.code === 'permission-denied'
        ? 'Check-in was rejected: you seem to be outside the workshop area.'
        : err.message)
    } finally {
      setBusy(false)
    }
  }

  if (record) {
    return (
      <section className="card present done">
        <span className="present-tick" aria-hidden>✓</span>
        <div>
          <b>You're present today</b>
          <div className="muted small">
            {record.manual ? `Marked by ${record.markedByName}` : `Checked in at ${fmtTime(record.at)}`}
          </div>
        </div>
      </section>
    )
  }

  return (
    <section className="card present">
      <div>
        <b>Attendance</b>
        <div className="muted small">
          {workshop === null
            ? 'An admin needs to set the workshop location first.'
            : 'Tap when you are at the workshop. Your location is checked once.'}
        </div>
      </div>
      <button className="btn btn-primary" onClick={markPresent} disabled={busy || !workshop || record === undefined}>
        {busy ? 'Checking…' : '📍 Mark Present'}
      </button>
      {message && <p className="note">{message}</p>}
    </section>
  )
}
