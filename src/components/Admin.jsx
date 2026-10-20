import { useEffect, useMemo, useState } from 'react'
import {
  collection, deleteDoc, doc, onSnapshot, orderBy, query, serverTimestamp, setDoc, updateDoc, where,
} from 'firebase/firestore'
import { db } from '../firebase'
import { DOMAINS, OWNER_EMAIL } from '../config'
import { todayStr, fmtTime, fmtDateTime } from '../lib/dates'
import { getPosition, metersPerDegLng } from '../lib/geo'
import { queueAttendanceSync, syncAttendanceSheet } from '../lib/attendanceSheet'

export default function Admin({ me }) {
  const [users, setUsers] = useState([])
  const [error, setError] = useState('')

  useEffect(() => onSnapshot(
    query(collection(db, 'users'), orderBy('name')),
    (snap) => setUsers(snap.docs.map((d) => ({ uid: d.id, ...d.data() }))),
    (err) => setError(err.message),
  ), [])

  return (
    <>
      {error && <p className="error">{error}</p>}
      <AttendancePanel me={me} users={users} />
      <SheetPanel />
      <MembersPanel me={me} users={users} />
      <LocationPanel me={me} />
    </>
  )
}

function AttendancePanel({ me, users }) {
  const [date, setDate] = useState(todayStr())
  const [records, setRecords] = useState({})
  const [error, setError] = useState('')

  useEffect(() => onSnapshot(
    query(collection(db, 'attendance'), where('date', '==', date)),
    (snap) => {
      const byUid = {}
      snap.docs.forEach((d) => { byUid[d.data().uid] = { id: d.id, ...d.data() } })
      setRecords(byUid)
    },
    (err) => setError(err.message),
  ), [date])

  // Only count people who had joined by the end of that day.
  const endOfDay = new Date(`${date}T23:59:59`)
  const members = users.filter((u) => !u.createdAt || u.createdAt.toDate() <= endOfDay)
  const presentTotal = members.filter((u) => records[u.uid]).length

  async function markPresent(u) {
    setError('')
    try {
      await setDoc(doc(db, 'attendance', `${date}_${u.uid}`), {
        uid: u.uid,
        name: u.name,
        domain: u.domain,
        date,
        at: serverTimestamp(),
        lat: null,
        lng: null,
        accuracy: null,
        manual: true,
        markedByName: me.name,
      })
      queueAttendanceSync(date)
    } catch (err) {
      setError(err.message)
    }
  }

  async function markAbsent(u) {
    if (!confirm(`Remove ${u.name}'s attendance for ${date}?`)) return
    try {
      await deleteDoc(doc(db, 'attendance', `${date}_${u.uid}`))
      queueAttendanceSync(date)
    } catch (err) {
      setError(err.message)
    }
  }

  return (
    <section className="card">
      <div className="card-title">
        <span>Attendance</span>
        <input type="date" value={date} max={todayStr()} onChange={(e) => e.target.value && setDate(e.target.value)} />
      </div>
      <p className="muted small">{presentTotal} of {members.length} present</p>
      {error && <p className="error">{error}</p>}

      {DOMAINS.map((d) => {
        const inDomain = members.filter((u) => u.domain === d)
        if (inDomain.length === 0) return null
        const present = inDomain.filter((u) => records[u.uid]).length
        return (
          <div key={d} className="att-domain">
            <div className="att-domain-head">
              <b>{d}</b>
              <span className="muted small">{present}/{inDomain.length}</span>
            </div>
            <ul className="rows">
              {inDomain.map((u) => {
                const r = records[u.uid]
                return (
                  <li key={u.uid}>
                    <span className={`dot ${r ? 'green' : 'grey'}`} />
                    <div className="row-main">
                      <div>{u.name}</div>
                      <div className="muted tiny">
                        {r ? (r.manual ? `Marked by ${r.markedByName}` : `Checked in ${fmtTime(r.at)}`) : 'Absent'}
                      </div>
                    </div>
                    {r
                      ? <button className="btn btn-small" onClick={() => markAbsent(u)}>Mark absent</button>
                      : <button className="btn btn-small" onClick={() => markPresent(u)}>Mark present</button>}
                  </li>
                )
              })}
            </ul>
          </div>
        )
      })}
    </section>
  )
}

function SheetPanel() {
  const [sheet, setSheet] = useState(undefined)
  const [month, setMonth] = useState(todayStr().slice(0, 7))
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')

  useEffect(() => onSnapshot(
    doc(db, 'config', 'attendanceSheet'),
    (snap) => setSheet(snap.exists() ? snap.data() : null),
    () => setSheet(null),
  ), [])

  async function sync() {
    setBusy(true)
    setMessage('')
    try {
      const r = await syncAttendanceSheet(month)
      setMessage(`Updated tab "${r.tab}": ${r.members} members, ${r.days} workshop days.`)
    } catch (err) {
      setMessage(/501/.test(err.message)
        ? 'The Google Sheet is not connected yet (SHEET_ID missing on the worker).'
        : err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="card">
      <div className="card-title"><span>Attendance sheet</span></div>
      {sheet ? (
        <p className="muted small">
          Updates automatically on every check-in. Last update {fmtDateTime(sheet.syncedAt)}.
        </p>
      ) : (
        <p className="muted small">Not synced yet. Tap Sync now once the sheet is connected.</p>
      )}
      {sheet?.url && (
        <a className="btn btn-primary" href={sheet.url} target="_blank" rel="noreferrer">📊 Open Google Sheet</a>
      )}
      <div className="sync-row">
        <input type="month" value={month} max={todayStr().slice(0, 7)} onChange={(e) => e.target.value && setMonth(e.target.value)} aria-label="Month" />
        <button className="btn" onClick={sync} disabled={busy}>{busy ? 'Syncing…' : '↻ Sync now'}</button>
      </div>
      <p className="muted tiny">One tab per month: a row per member, a column per workshop day, P = present.</p>
      {message && <p className="note">{message}</p>}
    </section>
  )
}

function MembersPanel({ me, users }) {
  const [search, setSearch] = useState('')
  const [error, setError] = useState('')

  const shown = useMemo(() => {
    const s = search.trim().toLowerCase()
    return s ? users.filter((u) => `${u.name} ${u.email} ${u.domain}`.toLowerCase().includes(s)) : users
  }, [users, search])

  async function setAdmin(u, value) {
    const msg = value ? `Make ${u.name} an admin?` : `Remove admin rights from ${u.name}?`
    if (!confirm(msg)) return
    setError('')
    try {
      await updateDoc(doc(db, 'users', u.uid), { isAdmin: value })
    } catch (err) {
      setError(err.message)
    }
  }

  return (
    <section className="card">
      <div className="card-title">
        <span>Members</span>
        <span className="muted small">{users.length}</span>
      </div>
      <input className="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name, email or domain" />
      {error && <p className="error">{error}</p>}
      <ul className="rows">
        {shown.map((u) => {
          const owner = u.email === OWNER_EMAIL
          const admin = owner || u.isAdmin
          return (
            <li key={u.uid}>
              {u.photoURL ? <img className="avatar" src={u.photoURL} alt="" referrerPolicy="no-referrer" /> : <span className="avatar" />}
              <div className="row-main">
                <div>
                  {u.name} {admin && <span className="badge">{owner ? 'Owner' : 'Admin'}</span>}
                </div>
                <div className="muted tiny">{u.domain} · {u.email}</div>
              </div>
              {!owner && (
                admin
                  ? <button className="btn btn-small" onClick={() => setAdmin(u, false)}>Remove admin</button>
                  : <button className="btn btn-small" onClick={() => setAdmin(u, true)}>Make admin</button>
              )}
            </li>
          )
        })}
      </ul>
    </section>
  )
}

function LocationPanel({ me }) {
  const [config, setConfig] = useState(undefined)
  const [radius, setRadius] = useState(100)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')

  useEffect(() => onSnapshot(doc(db, 'config', 'workshop'), (snap) => {
    const data = snap.exists() ? snap.data() : null
    setConfig(data)
    if (data) setRadius(data.radius)
  }), [])

  async function save(useCurrentLocation) {
    setBusy(true)
    setMessage(useCurrentLocation ? 'Getting your location…' : 'Saving…')
    try {
      let { lat, lng } = config || {}
      if (useCurrentLocation) {
        const pos = await getPosition()
        if (pos.accuracy > 50 && !confirm(`GPS accuracy is only ±${Math.round(pos.accuracy)} m. Save anyway?`)) {
          setMessage('')
          return
        }
        ;({ lat, lng } = pos)
      }
      const r = Math.min(1000, Math.max(20, Math.round(Number(radius) || 100)))
      await setDoc(doc(db, 'config', 'workshop'), {
        lat,
        lng,
        radius: r,
        mPerDegLng: metersPerDegLng(lat),
        updatedAt: serverTimestamp(),
        updatedByName: me.name,
      })
      setRadius(r)
      setMessage('Saved.')
    } catch (err) {
      setMessage(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="card">
      <div className="card-title"><span>Workshop location</span></div>
      {config ? (
        <p className="muted small">
          Set by {config.updatedByName} · {fmtDateTime(config.updatedAt)}<br />
          <a href={`https://maps.google.com/?q=${config.lat},${config.lng}`} target="_blank" rel="noreferrer">View on map</a>
        </p>
      ) : (
        <p className="muted small">Not set yet. Stand inside the workshop and tap the button below.</p>
      )}
      <label className="field">
        <span>Check-in radius (metres)</span>
        <input type="number" min={20} max={1000} value={radius} onChange={(e) => setRadius(e.target.value)} />
      </label>
      <div className="btn-row">
        <button className="btn btn-primary" onClick={() => save(true)} disabled={busy}>📍 Use my current location</button>
        {config && <button className="btn" onClick={() => save(false)} disabled={busy}>Save radius only</button>}
      </div>
      <p className="muted tiny">
        Indoor GPS can be off by 20–50 m, so 75–150 m usually works well.
      </p>
      {message && <p className="note">{message}</p>}
    </section>
  )
}
