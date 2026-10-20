import { useState } from 'react'
import { collection, getDocs, query, where } from 'firebase/firestore'
import { db } from '../firebase'
import { DOMAINS } from '../config'
import { fmtTime, todayStr } from '../lib/dates'
import { useActiveTasks } from '../lib/tasks'
import Icon from './Icon'
import { useWorkshopStatus } from './Workshop'

// Builds today's report and opens WhatsApp (app or web) with it ready to send.
export default function ShareReport({ users }) {
  const status = useWorkshopStatus()
  const [tasks] = useActiveTasks()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function share() {
    setBusy(true)
    setError('')
    try {
      const today = todayStr()
      const snap = await getDocs(query(collection(db, 'attendance'), where('date', '==', today)))
      const present = new Set(snap.docs.map((d) => d.data().uid))
      const list = tasks || []
      const doneToday = list.filter((t) => t.done && t.doneAt?.toDate && todayStr(t.doneAt.toDate()) === today)
      const open = list.filter((t) => !t.done)
      const critical = open.filter((t) => t.priority === 'critical')

      const lines = [
        '*TUR Pitlane: Workshop Report*',
        `📅 ${new Date().toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })}`,
        '',
        status
          ? `🔧 Workshop: *${status.open ? 'OPEN' : 'CLOSED'}* (${status.open ? 'unlocked' : 'locked'} by ${status.updatedByName}, ${fmtTime(status.updatedAt)})`
          : '🔧 Workshop: status unknown',
        `👥 Attendance: *${users.filter((u) => present.has(u.uid)).length}/${users.length}*`,
        ...DOMAINS.map((d) => {
          const inD = users.filter((u) => u.domain === d)
          return inD.length ? `   • ${d}: ${inD.filter((u) => present.has(u.uid)).length}/${inD.length}` : null
        }).filter(Boolean),
        '',
        `✅ Completed today: *${doneToday.length}*`,
        ...doneToday.slice(0, 8).map((t) => `   • ${t.title}`),
        ...(doneToday.length > 8 ? [`   • …and ${doneToday.length - 8} more`] : []),
        `📋 Open tasks: *${open.length}*`,
        ...(critical.length ? [`⚠️ Safety Critical open: *${critical.length}*`, ...critical.slice(0, 5).map((t) => `   • ${t.title}`)] : []),
      ]
      window.open(`https://wa.me/?text=${encodeURIComponent(lines.join('\n'))}`, '_blank', 'noopener')
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="card share-card">
      <div className="card-title"><span>Daily report</span></div>
      <p className="muted small">Workshop status, today's attendance by domain and completed tasks, ready to send on WhatsApp.</p>
      <button className="btn btn-wa" onClick={share} disabled={busy || users.length === 0}>
        <Icon name="share" size={18} /> {busy ? 'Preparing…' : 'Share report on WhatsApp'}
      </button>
      {error && <p className="error">{error}</p>}
    </section>
  )
}
