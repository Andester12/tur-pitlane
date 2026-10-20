import { useEffect, useMemo, useRef, useState } from 'react'
import {
  addDoc, collection, deleteDoc, doc, onSnapshot, orderBy, query, serverTimestamp, updateDoc,
} from 'firebase/firestore'
import { db } from '../firebase'
import { ALL_DOMAINS, DOMAINS } from '../config'
import { fmtDateTime } from '../lib/dates'

export default function Checklist({ me }) {
  const [tasks, setTasks] = useState([])
  const [filter, setFilter] = useState('All')
  const [title, setTitle] = useState('')
  const [domain, setDomain] = useState(me.domain)
  const [error, setError] = useState('')
  const input = useRef(null)

  // The top bar's "New Task" button jumps here and focuses the add field.
  useEffect(() => {
    const focus = () => { input.current?.focus(); input.current?.scrollIntoView({ block: 'center', behavior: 'smooth' }) }
    window.addEventListener('pitlane:new-task', focus)
    return () => window.removeEventListener('pitlane:new-task', focus)
  }, [])

  useEffect(() => onSnapshot(
    query(collection(db, 'tasks'), orderBy('createdAt', 'desc')),
    (snap) => setTasks(snap.docs.map((d) => ({ id: d.id, ...d.data() }))),
    (err) => setError(err.message),
  ), [])

  // A domain's view also includes tasks meant for all domains.
  const inFilter = (t, f) => f === 'All' || t.domain === f || t.domain === ALL_DOMAINS

  const visible = useMemo(() => {
    const list = tasks.filter((t) => inFilter(t, filter))
    return [...list.filter((t) => !t.done), ...list.filter((t) => t.done)]
  }, [tasks, filter])

  const openCount = (f) => tasks.filter((t) => !t.done && inFilter(t, f)).length

  async function add(e) {
    e.preventDefault()
    const text = title.trim()
    if (!text) return
    setError('')
    setTitle('')
    try {
      await addDoc(collection(db, 'tasks'), {
        title: text.slice(0, 200),
        domain,
        createdByUid: me.uid,
        createdByName: me.name,
        createdAt: serverTimestamp(),
        done: false,
        doneByUid: null,
        doneByName: null,
        doneAt: null,
      })
    } catch (err) {
      setError(err.message)
      setTitle(text)
    }
  }

  async function toggle(t) {
    setError('')
    try {
      await updateDoc(doc(db, 'tasks', t.id), t.done
        ? { done: false, doneByUid: null, doneByName: null, doneAt: null }
        : { done: true, doneByUid: me.uid, doneByName: me.name, doneAt: serverTimestamp() })
    } catch (err) {
      setError(err.message)
    }
  }

  async function remove(t) {
    if (!confirm(`Delete "${t.title}"?`)) return
    try {
      await deleteDoc(doc(db, 'tasks', t.id))
    } catch (err) {
      setError(err.message)
    }
  }

  return (
    <section className="card checklist">
      <div className="card-title">
        <span>Checklist</span>
        <span className="muted small">{openCount('All')} to do</span>
      </div>

      <form className="add-task" onSubmit={add}>
        <input
          ref={input}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Add a task…"
          maxLength={200}
        />
        <select value={domain} onChange={(e) => setDomain(e.target.value)} aria-label="Domain">
          {[...DOMAINS, ALL_DOMAINS].map((d) => <option key={d}>{d}</option>)}
        </select>
        <button className="btn btn-primary" disabled={!title.trim()}>Add</button>
      </form>

      <div className="chips">
        {['All', ...DOMAINS].map((d) => (
          <button key={d} className={`chip ${filter === d ? 'selected' : ''}`} onClick={() => setFilter(d)}>
            {d}{openCount(d) > 0 && <span className="chip-count">{openCount(d)}</span>}
          </button>
        ))}
      </div>

      {error && <p className="error">{error}</p>}

      {visible.length === 0 ? (
        <p className="muted empty">Nothing here yet.</p>
      ) : (
        <ul className="tasks">
          {visible.map((t) => (
            <li key={t.id} className={t.done ? 'done' : ''}>
              <button className="check" onClick={() => toggle(t)} aria-label={t.done ? 'Mark not done' : 'Mark done'}>
                {t.done ? '✓' : ''}
              </button>
              <div className="task-body">
                <div className="task-title">{t.title}</div>
                <div className="task-meta">
                  <span className={`tag ${t.domain === ALL_DOMAINS ? 'tag-all' : ''}`}>{t.domain}</span>
                  {t.done
                    ? <>Done by {t.doneByName} · {fmtDateTime(t.doneAt)}</>
                    : <>Added by {t.createdByName} · {fmtDateTime(t.createdAt)}</>}
                </div>
              </div>
              {(t.done || me.isAdmin) && (
                <button className="icon-btn" onClick={() => remove(t)} aria-label="Delete task">✕</button>
              )}
            </li>
          ))}
        </ul>
      )}
      <p className="muted tiny">Completed tasks clear automatically after 7 days.</p>
    </section>
  )
}
