import { useEffect, useMemo, useRef, useState } from 'react'
import { DOMAINS } from '../config'
import { fmtDateTime } from '../lib/dates'
import { useMembers } from '../lib/members'
import {
  acknowledge, blockers, deleteTask, needsMyAck, PRIORITIES, priorityLabel, setDone, setFlag, upgradeLegacyTasks, useActiveTasks,
} from '../lib/tasks'
import Icon from './Icon'
import TaskForm from './TaskForm'

export default function TaskManager({ me }) {
  const [tasks, error] = useActiveTasks()
  const [members] = useMembers()
  const [domain, setDomain] = useState('All')
  const [priority, setPriority] = useState('any')
  const [who, setWho] = useState('anyone')
  const [status, setStatus] = useState('open')
  const [search, setSearch] = useState('')
  const [form, setForm] = useState({ open: false, task: null })
  const [detailId, setDetailId] = useState(null)
  const [actionError, setActionError] = useState('')

  const list = tasks || []
  const byId = useMemo(() => new Map(list.map((t) => [t.id, t])), [list])

  // The top bar's "New Task" button opens the form here.
  useEffect(() => {
    const open = () => setForm({ open: true, task: null })
    window.addEventListener('pitlane:new-task', open)
    return () => window.removeEventListener('pitlane:new-task', open)
  }, [])

  // Notifications in the bell open a specific task here.
  useEffect(() => {
    const show = (e) => setDetailId(e.detail)
    window.addEventListener('pitlane:open-task', show)
    return () => window.removeEventListener('pitlane:open-task', show)
  }, [])

  // Quietly upgrade old single-domain tasks the first time an admin opens this page.
  useEffect(() => {
    if (me.isAdmin && tasks?.some((t) => t.legacy)) upgradeLegacyTasks(tasks).catch((e) => console.warn(e))
  }, [me.isAdmin, tasks])

  const visible = useMemo(() => {
    const s = search.trim().toLowerCase()
    return list.filter((t) =>
      (domain === 'All' || t.domains.includes(domain))
      && (priority === 'any' || t.priority === priority)
      && (who === 'anyone' || (who === 'me' ? t.assigneeIds.includes(me.uid) : t.assigneeIds.length === 0))
      && (status === 'all' || (status === 'open' ? !t.done : status === 'flagged' ? t.flagged : t.done))
      && (!s || `${t.title} ${t.description} ${t.assigneeNames.join(' ')}`.toLowerCase().includes(s)))
  }, [list, domain, priority, who, status, search, me.uid])

  const openCount = (d) => list.filter((t) => !t.done && (d === 'All' || t.domains.includes(d))).length
  const ackCount = list.filter((t) => needsMyAck(t, me)).length
  const detail = detailId ? byId.get(detailId) : null

  async function run(fn) {
    setActionError('')
    try { await fn() } catch (err) { setActionError(err.message) }
  }

  return (
    <>
      <section className="card">
        <div className="tm-toolbar">
          <input className="tm-search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search tasks…" />
          <select value={priority} onChange={(e) => setPriority(e.target.value)} aria-label="Priority">
            <option value="any">Any priority</option>
            {PRIORITIES.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
          </select>
          <select value={who} onChange={(e) => setWho(e.target.value)} aria-label="Assignee">
            <option value="anyone">Anyone</option>
            <option value="me">Assigned to me</option>
            <option value="none">Unassigned</option>
          </select>
          <select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status">
            <option value="open">Open</option>
            <option value="done">Done (last 7 days)</option>
            <option value="flagged">Flagged for review</option>
            <option value="all">All</option>
          </select>
          <button className="btn btn-primary" onClick={() => setForm({ open: true, task: null })}>
            <Icon name="plus" size={18} /> New task
          </button>
        </div>

        <div className="chips">
          {['All', ...DOMAINS].map((d) => (
            <button key={d} className={`chip ${domain === d ? 'selected' : ''}`} onClick={() => setDomain(d)}>
              {d}{openCount(d) > 0 && <span className="chip-count">{openCount(d)}</span>}
            </button>
          ))}
        </div>

        {ackCount > 0 && (
          <button className="ack-banner" onClick={() => { setStatus('open'); setDomain(me.domain) }}>
            <Icon name="bell" size={18} /> {ackCount} interdomain task{ackCount > 1 ? 's need' : ' needs'} your acknowledgement
          </button>
        )}
        {(error || actionError) && <p className="error">{error || actionError}</p>}

        {tasks === null ? <p className="muted small">Loading…</p> : visible.length === 0 ? (
          <p className="muted empty">No tasks match.</p>
        ) : (
          <ul className="tasks">
            {visible.map((t) => (
              <TaskRow key={t.id} t={t} me={me} byId={byId}
                onOpen={() => setDetailId(t.id)}
                onToggle={() => run(() => setDone(t, me, !t.done))}
                onFlag={() => run(() => setFlag(t, me, !t.flagged))}
                onAck={() => run(() => acknowledge(t, me))} />
            ))}
          </ul>
        )}
        <p className="muted tiny">
          <span className="only-touch">Swipe a task right to complete it, left to flag it for review. </span>
          Completed tasks leave this list after 7 days but still count towards the build tracker.
        </p>
      </section>

      <TaskDetail task={detail} me={me} byId={byId} members={members}
        onClose={() => setDetailId(null)}
        onEdit={() => setForm({ open: true, task: detail })}
        onToggle={() => run(() => setDone(detail, me, !detail.done))}
        onFlag={() => run(() => setFlag(detail, me, !detail.flagged))}
        onAck={() => run(() => acknowledge(detail, me))}
        onDelete={() => {
          if (!confirm(`Delete "${detail.title}"?`)) return
          run(async () => { await deleteTask(detail); setDetailId(null) })
        }}
        onOpenTask={setDetailId}
        error={actionError} />

      <TaskForm me={me} open={form.open} task={form.task} members={members} tasks={list}
        onClose={() => setForm({ open: false, task: null })} />
    </>
  )
}

export function PriorityBadge({ p }) {
  if (p === 'medium') return null
  return <span className={`prio prio-${p}`}>{priorityLabel(p)}</span>
}

const SWIPE_AT = 80

// Swipe right = complete, swipe left = flag / unflag for review (touch only; taps still open the task).
export function TaskRow({ t, me, byId, onOpen, onToggle, onFlag, onAck }) {
  const blocked = !t.done && blockers(t, byId).length > 0
  const [dx, setDx] = useState(0)
  const touch = useRef(null)
  const swiped = useRef(false)

  const start = (e) => {
    const p = e.touches[0]
    touch.current = { x: p.clientX, y: p.clientY, dir: null }
    swiped.current = false
  }
  const move = (e) => {
    const s = touch.current
    if (!s) return
    const p = e.touches[0]
    const x = p.clientX - s.x
    const y = p.clientY - s.y
    if (!s.dir && (Math.abs(x) > 10 || Math.abs(y) > 10)) s.dir = Math.abs(x) > Math.abs(y) ? 'h' : 'v'
    if (s.dir === 'h') setDx(Math.max(-130, Math.min(130, x)))
  }
  const end = () => {
    if (touch.current?.dir === 'h') {
      swiped.current = true
      if (dx >= SWIPE_AT && !t.done && !blocked) { navigator.vibrate?.(15); onToggle() }
      if (dx <= -SWIPE_AT) { navigator.vibrate?.(15); onFlag() }
    }
    touch.current = null
    setDx(0)
  }
  const open = () => { if (!swiped.current) onOpen() }
  const rightLabel = t.done ? 'Already done' : blocked ? 'Blocked' : '✓ Complete'

  return (
    <li className={`task ${t.done ? 'done' : ''} ${t.priority === 'critical' && !t.done ? 'critical' : ''} ${t.flagged ? 'flagged' : ''}`}>
      {dx !== 0 && (
        <div className={`swipe-bg ${dx > 0 ? 'right' : 'left'} ${Math.abs(dx) >= SWIPE_AT ? 'armed' : ''} ${dx > 0 && (t.done || blocked) ? 'nope' : ''}`}>
          <span>{dx > 0 ? rightLabel : t.flagged ? 'Clear flag' : '⚑ Flag for review'}</span>
        </div>
      )}
      <div className={`task-row ${dx !== 0 ? 'swiping' : ''}`} style={dx ? { transform: `translateX(${dx}px)` } : undefined}
        onTouchStart={start} onTouchMove={move} onTouchEnd={end} onTouchCancel={end}>
        <button className={`check ${blocked ? 'blocked' : ''}`} onClick={onToggle} disabled={blocked}
          aria-label={t.done ? 'Mark not done' : 'Mark done'} title={blocked ? 'Blocked by other tasks' : ''}>
          {t.done ? '✓' : blocked ? <Icon name="lock" size={13} /> : ''}
        </button>
        <button className="task-body" onClick={open}>
          <div className="task-title">{t.title}</div>
          <div className="task-meta">
            {t.flagged && <span className="flag-badge">⚑ Flagged</span>}
            <PriorityBadge p={t.priority} />
            {t.interdomain && <span className="badge badge-inter">Interdomain</span>}
            {t.domains.map((d) => <span key={d} className="tag">{d}</span>)}
            {t.assigneeNames.length > 0 && <span>→ {t.assigneeNames.join(', ')}</span>}
            {blocked && <span className="blocked-note">Blocked</span>}
            {t.description && <span className="faint">· notes</span>}
          </div>
          <div className="task-meta faint">
            {t.done ? <>Done by {t.doneByName} · {fmtDateTime(t.doneAt)}</> : <>Added by {t.createdByName} · {fmtDateTime(t.createdAt)}</>}
          </div>
        </button>
        {needsMyAck(t, me) && <button className="btn btn-small btn-ack" onClick={onAck}>Acknowledge</button>}
      </div>
    </li>
  )
}

export function TaskDetail({ task, me, byId, members, onClose, onEdit, onToggle, onFlag, onAck, onDelete, onOpenTask, error }) {
  const open = !!task
  const t = task
  const blocking = t ? blockers(t, byId) : []
  const dependents = t ? [...byId.values()].filter((x) => x.dependsOn.includes(t.id)) : []
  const needAck = t?.interdomain ? members.filter((m) => t.domains.includes(m.domain) && m.uid !== t.createdByUid) : []
  const acked = t ? Object.entries(t.acks) : []
  const canEdit = t && (me.isAdmin || t.createdByUid === me.uid)
  const canDelete = t && (me.isAdmin || t.done)

  return (
    <>
      <div className={`scrim ${open ? 'show' : ''}`} onClick={onClose} />
      <aside className={`sheet sheet-wide ${open ? 'show' : ''}`} aria-hidden={!open}>
        {t && (
          <>
            <div className="sheet-head">
              <span className="eyebrow">Task</span>
              <button className="icon-btn" onClick={onClose} aria-label="Close"><Icon name="close" /></button>
            </div>

            <div className={`detail-head ${t.priority === 'critical' ? 'critical' : ''}`}>
              <h2 className="detail-title">{t.title}</h2>
              <div className="task-meta">
                <span className={`prio prio-${t.priority}`}>{priorityLabel(t.priority)}</span>
                {t.interdomain && <span className="badge badge-inter">Interdomain</span>}
                {t.domains.map((d) => <span key={d} className="tag">{d}</span>)}
                {t.done && <span className="tag tag-done">Done</span>}
              </div>
            </div>

            {t.flagged && (
              <div className="flag-note">⚑ Flagged for review by {t.flaggedByName} · {fmtDateTime(t.flaggedAt)}</div>
            )}
            {t.description && <p className="detail-desc">{t.description}</p>}

            <dl className="detail-grid">
              <dt>Assignees</dt><dd>{t.assigneeNames.length ? t.assigneeNames.join(', ') : <span className="faint">Unassigned</span>}</dd>
              <dt>Created</dt><dd>{t.createdByName} · {fmtDateTime(t.createdAt)}</dd>
              {t.done && <><dt>Completed</dt><dd>{t.doneByName} · {fmtDateTime(t.doneAt)}</dd></>}
            </dl>

            {t.dependsOn.length > 0 && (
              <div>
                <div className="section-label">Depends on</div>
                <ul className="dep-list">
                  {t.dependsOn.map((id) => {
                    const d = byId.get(id)
                    return (
                      <li key={id}>
                        <span className={`dot ${!d || d.done ? 'green' : 'red'}`} />
                        {d ? <button className="link-btn" onClick={() => onOpenTask(id)}>{d.title}</button> : <span className="faint">Completed earlier</span>}
                      </li>
                    )
                  })}
                </ul>
              </div>
            )}
            {dependents.length > 0 && (
              <div>
                <div className="section-label">Blocks</div>
                <ul className="dep-list">
                  {dependents.map((d) => (
                    <li key={d.id}><span className="dot grey" /><button className="link-btn" onClick={() => onOpenTask(d.id)}>{d.title}</button></li>
                  ))}
                </ul>
              </div>
            )}

            {t.interdomain && (
              <div>
                <div className="section-label">Acknowledged · {acked.length}/{needAck.length}</div>
                <div className="chips wrap">
                  {needAck.map((m) => (
                    <span key={m.uid} className={`chip ${t.acks[m.uid] ? 'chip-ok' : ''}`}>{t.acks[m.uid] ? '✓ ' : ''}{m.name}</span>
                  ))}
                </div>
              </div>
            )}

            {error && <p className="error">{error}</p>}
            <div className="detail-actions">
              {needsMyAck(t, me) && <button className="btn btn-ack btn-block" onClick={onAck}>Acknowledge</button>}
              <button className={`btn btn-block ${t.done || blocking.length ? '' : 'btn-success'}`} onClick={onToggle} disabled={!t.done && blocking.length > 0}>
                {t.done ? 'Mark as not done' : blocking.length ? `Blocked by ${blocking.length} task${blocking.length > 1 ? 's' : ''}` : 'Mark as done'}
              </button>
              <div className="btn-row">
                {canEdit && <button className="btn" onClick={onEdit}>Edit</button>}
                <button className="btn btn-flag" onClick={onFlag}>{t.flagged ? 'Clear flag' : '⚑ Flag for review'}</button>
                {canDelete && <button className="btn btn-danger-ghost" onClick={onDelete}>Delete</button>}
              </div>
            </div>
          </>
        )}
      </aside>
    </>
  )
}
