import { fmtDateTime } from '../lib/dates'
import { roleLabel } from '../lib/roles'
import { isMine, needsMyAck, useActiveTasks } from '../lib/tasks'
import CarTracker from './CarTracker'
import { openTask } from './Bell'
import Icon from './Icon'
import MarkPresent from './MarkPresent'
import { newTask, openWorkshop } from './Layout'
import { PriorityBadge } from './TaskManager'
import { useWorkshopStatus, WorkshopLogCard } from './Workshop'

function greeting() {
  const h = new Date().getHours()
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'
}

export default function Dashboard({ me }) {
  const [tasks, error] = useActiveTasks()
  const status = useWorkshopStatus()
  const list = tasks || []
  const open = list.filter((t) => !t.done)
  const mine = open.filter((t) => isMine(t, me))
  const acks = open.filter((t) => needsMyAck(t, me))
  const flagged = open.filter((t) => t.flagged)
  // Changes whenever a task is added, completed or removed, so the tracker re-counts.
  const version = list.map((t) => `${t.id}${t.done ? 1 : 0}`).join()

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
            <span className="stat-value">{tasks ? open.length : '…'}</span>
          </a>
          <a className="stat" href="#/tasks">
            <span className="stat-label">Yours</span>
            <span className="stat-value">{tasks ? mine.length : '…'}</span>
          </a>
        </div>
      </section>

      {acks.length > 0 && (
        <a className="ack-banner span-all" href="#/tasks">
          <Icon name="bell" size={18} /> {acks.length} interdomain task{acks.length > 1 ? 's need' : ' needs'} your acknowledgement
          <Icon name="chevron" size={16} />
        </a>
      )}

      {me.isAdmin && flagged.length > 0 && (
        <a className="ack-banner flag-banner span-all" href="#/tasks">
          ⚑ {flagged.length} task{flagged.length > 1 ? 's' : ''} flagged for review
          <Icon name="chevron" size={16} />
        </a>
      )}

      <CarTracker version={version} />

      <MarkPresent me={me} />
      <TasksGlimpse tasks={mine} loading={!tasks} error={error} me={me} />
      <WorkshopLogCard onOpen={openWorkshop} />
      <RecentlyCompleted tasks={list} />
    </div>
  )
}

// Who finished what in the last 7 days, newest first. Tapping one opens it in Task Manager.
function RecentlyCompleted({ tasks }) {
  const done = tasks.filter((t) => t.done)
    .sort((a, b) => (b.doneAt?.toMillis?.() ?? 0) - (a.doneAt?.toMillis?.() ?? 0))
  const shown = done.slice(0, 8)
  return (
    <section className="card span-all">
      <div className="card-title">
        <span>Recently completed <span className="muted small">· last 7 days</span></span>
        <span className="muted small">{done.length} done</span>
      </div>
      {shown.length === 0 ? <p className="muted small">Nothing completed yet this week.</p> : (
        <ul className="completed">
          {shown.map((t) => (
            <li key={t.id}>
              <button className="completed-item" onClick={() => openTask(t.id)}>
                <span className="completed-tick">✓</span>
                <span className="completed-main">
                  <span className="completed-title">{t.title}</span>
                  <span className="completed-meta">
                    <b>{t.doneByName}</b> · {fmtDateTime(t.doneAt)} · {t.domains.join(', ')}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {done.length > shown.length && <a className="link-btn" href="#/tasks">+{done.length - shown.length} more in Task Manager</a>}
    </section>
  )
}

// A peek at my open tasks (my domain or assigned to me); the full list is in Task Manager.
function TasksGlimpse({ tasks, loading, error, me }) {
  const shown = tasks.slice(0, 5)
  return (
    <section className="card">
      <div className="card-title">
        <span>Your tasks <span className="muted small">· {me.domain}</span></span>
        <a className="link-btn" href="#/tasks">Task Manager <Icon name="chevron" size={14} /></a>
      </div>
      {error && <p className="error">{error}</p>}
      {loading ? <p className="muted small">Loading…</p> : shown.length === 0 ? (
        <div className="empty-state">
          <p className="muted small">Nothing open for you.</p>
          <button className="btn btn-small" onClick={newTask}><Icon name="plus" size={16} /> Add a task</button>
        </div>
      ) : (
        <ul className="glimpse">
          {shown.map((t) => (
            <li key={t.id} className={t.priority === 'critical' ? 'critical' : ''}>
              <span className={`glimpse-box prio-box-${t.priority}`} />
              <div className="task-body">
                <div className="task-title">{t.title}</div>
                <div className="task-meta">
                  {t.flagged && <span className="flag-badge">⚑ Flagged</span>}
                  <PriorityBadge p={t.priority} />
                  {t.interdomain && <span className="badge badge-inter">Interdomain</span>}
                  {t.assigneeIds.includes(me.uid) ? <span>Assigned to you</span> : <span>{t.domains.join(', ')}</span>}
                  <span className="faint">· {fmtDateTime(t.createdAt)}</span>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
      {tasks.length > shown.length && <a className="link-btn" href="#/tasks">+{tasks.length - shown.length} more</a>}
    </section>
  )
}
