import { useEffect, useState } from 'react'
import { collection, onSnapshot, orderBy, query } from 'firebase/firestore'
import { db } from '../firebase'
import { ALL_DOMAINS } from '../config'
import { fmtDateTime } from '../lib/dates'
import { roleLabel } from '../lib/roles'
import Icon from './Icon'
import MarkPresent from './MarkPresent'
import { newTask, openWorkshop } from './Layout'
import { useWorkshopStatus, WorkshopLogCard } from './Workshop'

function useTasks() {
  const [tasks, setTasks] = useState([])
  const [error, setError] = useState('')
  useEffect(() => onSnapshot(
    query(collection(db, 'tasks'), orderBy('createdAt', 'desc')),
    (snap) => setTasks(snap.docs.map((d) => ({ id: d.id, ...d.data() }))),
    (err) => setError(err.message),
  ), [])
  return [tasks, error]
}

function greeting() {
  const h = new Date().getHours()
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'
}

export default function Dashboard({ me }) {
  const [tasks, error] = useTasks()
  const status = useWorkshopStatus()
  const open = tasks.filter((t) => !t.done)
  const mine = open.filter((t) => t.domain === me.domain || t.domain === ALL_DOMAINS)

  return (
    <div className="grid grid-dash">
      <section className="hero card span-all">
        <div className="hero-text">
          <div className="eyebrow">{new Date().toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' })}</div>
          <h2 className="hero-title">{greeting()}, {me.name.split(' ')[0]}</h2>
          <div className="muted small">{roleLabel(me)} · {me.domain}</div>
        </div>
        <div className="stats">
          <button className={`stat ${status?.open ? 'stat-green' : 'stat-red'}`} onClick={openWorkshop}>
            <span className="stat-label">Workshop</span>
            <span className="stat-value">{status === undefined ? '…' : status?.open ? 'OPEN' : 'CLOSED'}</span>
          </button>
          <a className="stat" href="#/tasks">
            <span className="stat-label">Open tasks</span>
            <span className="stat-value">{open.length}</span>
          </a>
          <a className="stat" href="#/tasks">
            <span className="stat-label">{me.domain}</span>
            <span className="stat-value">{mine.length}</span>
          </a>
        </div>
      </section>

      <MarkPresent me={me} />
      <TasksGlimpse tasks={mine} error={error} me={me} />
      <WorkshopLogCard onOpen={openWorkshop} />
    </div>
  )
}

// A peek at the open tasks for my domain; the full list lives in Task Manager.
function TasksGlimpse({ tasks, error, me }) {
  const shown = tasks.slice(0, 5)
  return (
    <section className="card">
      <div className="card-title">
        <span>Your tasks <span className="muted small">· {me.domain}</span></span>
        <a className="link-btn" href="#/tasks">Task Manager <Icon name="chevron" size={14} /></a>
      </div>
      {error && <p className="error">{error}</p>}
      {shown.length === 0 ? (
        <div className="empty-state">
          <p className="muted small">Nothing open for {me.domain}.</p>
          <button className="btn btn-small" onClick={newTask}><Icon name="plus" size={16} /> Add a task</button>
        </div>
      ) : (
        <ul className="glimpse">
          {shown.map((t) => (
            <li key={t.id}>
              <span className="glimpse-box" />
              <div className="task-body">
                <div className="task-title">{t.title}</div>
                <div className="task-meta">
                  <span className={`tag ${t.domain === ALL_DOMAINS ? 'tag-all' : ''}`}>{t.domain}</span>
                  {t.createdByName} · {fmtDateTime(t.createdAt)}
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
      {tasks.length > shown.length && (
        <a className="link-btn" href="#/tasks">+{tasks.length - shown.length} more</a>
      )}
    </section>
  )
}
