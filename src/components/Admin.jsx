import { lazy, Suspense, useEffect, useMemo, useState } from 'react'
import {
  collection, deleteDoc, doc, onSnapshot, orderBy, query, serverTimestamp, setDoc, updateDoc, where, writeBatch,
} from 'firebase/firestore'
import { db } from '../firebase'
import { DOMAINS, OWNER_EMAIL } from '../config'
import { todayStr, fmtTime, fmtDateTime } from '../lib/dates'
import { getPosition, metersPerDegLng } from '../lib/geo'
import { queueAttendanceSync, syncAttendanceSheet } from '../lib/attendanceSheet'
import { ROLES, roleLabel, roleOf } from '../lib/roles'

export function useMembers() {
  const [users, setUsers] = useState([])
  const [error, setError] = useState('')
  useEffect(() => onSnapshot(
    query(collection(db, 'users'), orderBy('name')),
    (snap) => setUsers(snap.docs.map((d) => ({ uid: d.id, ...d.data() }))),
    (err) => setError(err.message),
  ), [])
  return [users, error]
}

export default function Admin({ me }) {
  const [users, error] = useMembers()
  return (
    <div className="grid grid-2">
      {error && <p className="error span-all">{error}</p>}
      <MembersPanel me={me} users={users} />
      <LocationPanel me={me} />
    </div>
  )
}

export function AttendancePanel({ me, users }) {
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

export function SheetPanel() {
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
  const [editing, setEditing] = useState(null)
  const [error, setError] = useState('')

  const shown = useMemo(() => {
    const s = search.trim().toLowerCase()
    return s ? users.filter((u) => `${u.name} ${u.email} ${u.domain}`.toLowerCase().includes(s)) : users
  }, [users, search])

  async function run(action) {
    setError('')
    try {
      await action()
    } catch (err) {
      setError(err.message)
    }
  }

  // Every role except Member has full admin powers.
  const setRole = (u, role) => {
    if (role === roleOf(u)) return
    const label = ROLES.find((r) => r.id === role).label
    const note = role === 'member' ? ' They will lose admin powers.' : ' This gives them admin powers.'
    if (!confirm(`Make ${u.name} ${label}?${note}`)) return
    run(() => updateDoc(doc(db, 'users', u.uid), { role, isAdmin: role !== 'member' }))
  }

  const setDomain = (u, domain) => {
    if (domain === u.domain || !confirm(`Move ${u.name} from ${u.domain} to ${domain}?`)) return
    run(() => updateDoc(doc(db, 'users', u.uid), { domain }))
  }

  const remove = (u) => {
    if (!confirm(`Remove ${u.name} from the team?\n\nThey lose access straight away and can't rejoin unless an admin restores them. Their past attendance is kept.`)) return
    run(async () => {
      const batch = writeBatch(db)
      batch.set(doc(db, 'blocked', u.uid), {
        name: u.name,
        email: u.email,
        domain: u.domain,
        removedByName: me.name,
        removedAt: serverTimestamp(),
      })
      batch.delete(doc(db, 'users', u.uid))
      await batch.commit()
      setEditing(null)
    })
  }

  return (
    <section className="card">
      <div className="card-title">
        <span>Members</span>
        <span className="muted small">{users.length}</span>
      </div>
      <input className="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name, email or domain" />
      {error && <p className="error">{error}</p>}
      <RemovedMembers />
      <ul className="rows">
        {shown.map((u) => {
          const owner = u.email === OWNER_EMAIL
          const role = roleOf(u)
          const open = editing === u.uid
          return (
            <li key={u.uid} className={open ? 'editing' : ''}>
              <div className="row-line">
                {u.photoURL ? <img className="avatar" src={u.photoURL} alt="" referrerPolicy="no-referrer" /> : <span className="avatar" />}
                <div className="row-main">
                  <div>
                    {u.name} {role !== 'member' && <span className={`badge badge-${role}`}>{roleLabel(u)}</span>}
                  </div>
                  <div className="muted tiny">{u.domain} · {u.email}</div>
                </div>
                <button className="btn btn-small" onClick={() => setEditing(open ? null : u.uid)}>
                  {open ? 'Done' : 'Edit'}
                </button>
              </div>

              {open && (
                <div className="member-edit">
                  <label className="field">
                    <span>Domain</span>
                    <select value={u.domain} onChange={(e) => setDomain(u, e.target.value)}>
                      {DOMAINS.map((d) => <option key={d}>{d}</option>)}
                    </select>
                  </label>
                  {owner ? (
                    <p className="muted tiny">The owner is always an admin and can't be removed.</p>
                  ) : (
                    <>
                      <label className="field">
                        <span>Role</span>
                        <select value={role} onChange={(e) => setRole(u, e.target.value)}>
                          {ROLES.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
                        </select>
                      </label>
                      <button className="btn btn-small btn-danger" onClick={() => remove(u)}>Remove from team</button>
                    </>
                  )}
                </div>
              )}
            </li>
          )
        })}
      </ul>
    </section>
  )
}

function RemovedMembers() {
  const [removed, setRemoved] = useState([])
  const [error, setError] = useState('')

  useEffect(() => onSnapshot(
    collection(db, 'blocked'),
    (snap) => setRemoved(snap.docs.map((d) => ({ uid: d.id, ...d.data() }))),
    (err) => setError(err.message),
  ), [])

  async function approve(u) {
    if (!confirm(`Let ${u.name} join the team again?`)) return
    try {
      await deleteDoc(doc(db, 'blocked', u.uid))
    } catch (err) {
      setError(err.message)
    }
  }

  async function deny(u) {
    if (!confirm(`Deny ${u.name}'s request to rejoin?`)) return
    try {
      await updateDoc(doc(db, 'blocked', u.uid), { rejoinRequestedAt: null })
    } catch (err) {
      setError(err.message)
    }
  }

  const requests = removed.filter((u) => u.rejoinRequestedAt)
  const others = removed.filter((u) => !u.rejoinRequestedAt)
  if (removed.length === 0 && !error) return null

  const row = (u, actions) => (
    <li key={u.uid}>
      <div className="row-line">
        <div className="row-main">
          <div>{u.name}</div>
          <div className="muted tiny">
            {u.email} · removed by {u.removedByName} · {fmtDateTime(u.removedAt)}
            {u.rejoinRequestedAt && <> · asked {fmtDateTime(u.rejoinRequestedAt)}</>}
          </div>
        </div>
        {actions}
      </div>
    </li>
  )

  return (
    <>
      {error && <p className="error">{error}</p>}
      {requests.length > 0 && (
        <div className="requests">
          <div className="requests-title">🙋 Rejoin requests ({requests.length})</div>
          <ul className="rows">
            {requests.map((u) => row(u, (
              <div className="btn-row">
                <button className="btn btn-small btn-success" onClick={() => approve(u)}>Approve</button>
                <button className="btn btn-small" onClick={() => deny(u)}>Deny</button>
              </div>
            )))}
          </ul>
        </div>
      )}
      {others.length > 0 && (
        <details className="settings">
          <summary>Removed members ({others.length})</summary>
          <ul className="rows">
            {others.map((u) => row(u, <button className="btn btn-small" onClick={() => approve(u)}>Restore</button>))}
          </ul>
        </details>
      )}
    </>
  )
}

const LocationMap = lazy(() => import('./LocationMap'))

export function LocationPanel({ me }) {
  const [config, setConfig] = useState(undefined)
  const [pin, setPin] = useState(null)
  const [radius, setRadius] = useState(100)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')

  useEffect(() => onSnapshot(doc(db, 'config', 'workshop'), (snap) => {
    const data = snap.exists() ? snap.data() : null
    setConfig(data)
    if (data) {
      setPin({ lat: data.lat, lng: data.lng })
      setRadius(data.radius)
    }
  }), [])

  const r = Math.min(1000, Math.max(20, Math.round(Number(radius) || 100)))
  const changed = pin && (!config || pin.lat !== config.lat || pin.lng !== config.lng || r !== config.radius)

  async function useMyLocation() {
    setBusy(true)
    setMessage('Getting your location…')
    try {
      const pos = await getPosition()
      setPin({ lat: pos.lat, lng: pos.lng })
      setMessage(pos.accuracy > 50
        ? `Pin placed, but GPS is only accurate to ±${Math.round(pos.accuracy)} m. Drag it onto the workshop, then Save.`
        : 'Pin placed at your location. Adjust it if needed, then Save.')
    } catch (err) {
      setMessage(err.message)
    } finally {
      setBusy(false)
    }
  }

  async function save() {
    setBusy(true)
    setMessage('Saving…')
    try {
      await setDoc(doc(db, 'config', 'workshop'), {
        lat: pin.lat,
        lng: pin.lng,
        radius: r,
        mPerDegLng: metersPerDegLng(pin.lat),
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
      <p className="muted small">
        {config
          ? <>Set by {config.updatedByName} · {fmtDateTime(config.updatedAt)}</>
          : 'Not set yet. Tap the map where the workshop is, or use your current location.'}
      </p>

      <Suspense fallback={<div className="map map-loading">Loading map…</div>}>
        <LocationMap pin={pin} radius={r} onPick={(p) => { setPin(p); setMessage('') }} />
      </Suspense>
      <p className="muted tiny">Tap the map or drag the pin. The circle is the check-in area.</p>

      <label className="field">
        <span>Check-in radius: {r} m</span>
        <input type="range" min={20} max={500} step={5} value={Math.min(r, 500)} onChange={(e) => setRadius(e.target.value)} />
      </label>

      <div className="btn-row">
        <button className="btn" onClick={useMyLocation} disabled={busy}>📍 Use my location</button>
        <button className="btn btn-primary" onClick={save} disabled={busy || !changed}>Save location</button>
      </div>
      <p className="muted tiny">Indoor GPS can be off by 20–50 m, so 75–150 m usually works well.</p>
      {message && <p className="note">{message}</p>}
    </section>
  )
}
