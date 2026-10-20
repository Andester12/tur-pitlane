import { useEffect, useMemo, useState } from 'react'
import { DOMAINS } from '../config'
import { createTask, MAX_DEPENDENCIES, PRIORITIES, updateTask } from '../lib/tasks'
import Icon from './Icon'

const empty = (me) => ({
  title: '', description: '', domains: [me.domain], assignees: [], priority: 'medium', dependsOn: [],
})

// Slide-in panel to create or edit a task. `task` = null for a new one.
export default function TaskForm({ me, open, task, members, tasks, onClose }) {
  const [form, setForm] = useState(empty(me))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!open) return
    setError('')
    setForm(task ? {
      title: task.title,
      description: task.description,
      domains: task.domains,
      assignees: task.assigneeIds.map((uid, i) => ({ uid, name: task.assigneeNames[i] })),
      priority: task.priority,
      dependsOn: task.dependsOn,
    } : empty(me))
  }, [open, task?.id])

  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }))
  const allHands = form.domains.length === DOMAINS.length
  const toggleDomain = (d) => set('domains', form.domains.includes(d)
    ? form.domains.filter((x) => x !== d) : [...form.domains, d])

  async function save(e) {
    e.preventDefault()
    if (!form.title.trim()) return setError('Give the task a name.')
    if (form.domains.length === 0) return setError('Pick at least one domain.')
    setBusy(true)
    setError('')
    try {
      if (task) await updateTask(task, form)
      else await createTask(form, me)
      onClose()
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <div className={`scrim ${open ? 'show' : ''}`} onClick={onClose} />
      <aside className={`sheet sheet-wide ${open ? 'show' : ''}`} aria-hidden={!open}>
        <div className="sheet-head">
          <span className="eyebrow">{task ? 'Edit task' : 'New task'}</span>
          <button className="icon-btn" onClick={onClose} aria-label="Close"><Icon name="close" /></button>
        </div>

        <form className="task-form" onSubmit={save}>
          <label className="field">
            <span>Task</span>
            <input value={form.title} onChange={(e) => set('title', e.target.value)} maxLength={200}
              placeholder="e.g. Torque upright bolts" />
          </label>

          <label className="field">
            <span>Details <span className="faint">(specs, torque values, tolerances…)</span></span>
            <textarea rows={4} value={form.description} onChange={(e) => set('description', e.target.value)}
              maxLength={4000} placeholder="M10 bolts → 45 N·m, Loctite 243" />
          </label>

          <div className="field">
            <span>Domains {form.domains.length >= 2 && <span className="badge badge-inter">Interdomain</span>}</span>
            <div className="chips wrap">
              {DOMAINS.map((d) => (
                <button type="button" key={d} className={`chip ${form.domains.includes(d) ? 'selected' : ''}`}
                  onClick={() => toggleDomain(d)}>{d}</button>
              ))}
              <button type="button" className={`chip chip-allhands ${allHands ? 'selected' : ''}`}
                onClick={() => set('domains', allHands ? [me.domain] : [...DOMAINS])}>All Hands</button>
            </div>
            {form.domains.length >= 2 && (
              <span className="hint">Members of these domains will be asked to acknowledge this task.</span>
            )}
          </div>

          <div className="field">
            <span>Priority</span>
            <div className="segmented">
              {[...PRIORITIES].reverse().map((p) => (
                <button type="button" key={p.id} className={`seg seg-${p.id} ${form.priority === p.id ? 'selected' : ''}`}
                  onClick={() => set('priority', p.id)}>{p.label}</button>
              ))}
            </div>
          </div>

          <Picker
            label="Assignees"
            placeholder="Search members…"
            selected={form.assignees}
            options={members.map((m) => ({ id: m.uid, name: m.name, sub: m.domain }))}
            onAdd={(o) => set('assignees', [...form.assignees, { uid: o.id, name: o.name }])}
            onRemove={(id) => set('assignees', form.assignees.filter((a) => a.uid !== id))}
            getId={(a) => a.uid}
            max={20}
          />

          <Picker
            label="Depends on"
            hint={`Can't be completed until these are done (max ${MAX_DEPENDENCIES}).`}
            placeholder="Search open tasks…"
            selected={form.dependsOn.map((id) => ({ id, name: tasks.find((t) => t.id === id)?.title || 'Completed task' }))}
            options={tasks.filter((t) => !t.done && t.id !== task?.id).map((t) => ({ id: t.id, name: t.title, sub: t.domains.join(', ') }))}
            onAdd={(o) => set('dependsOn', [...form.dependsOn, o.id])}
            onRemove={(id) => set('dependsOn', form.dependsOn.filter((x) => x !== id))}
            getId={(x) => x.id}
            max={MAX_DEPENDENCIES}
          />

          {error && <p className="error">{error}</p>}
          <button className="btn btn-primary btn-lg btn-block" disabled={busy}>
            {busy ? 'Saving…' : task ? 'Save changes' : 'Create task'}
          </button>
        </form>
      </aside>
    </>
  )
}

// Searchable multi-select with removable chips.
function Picker({ label, hint, placeholder, selected, options, onAdd, onRemove, getId, max }) {
  const [q, setQ] = useState('')
  const chosen = new Set(selected.map(getId))
  const results = useMemo(() => {
    const s = q.trim().toLowerCase()
    if (!s) return []
    return options.filter((o) => !chosen.has(o.id) && `${o.name} ${o.sub || ''}`.toLowerCase().includes(s)).slice(0, 6)
  }, [q, options, selected])

  return (
    <div className="field">
      <span>{label}</span>
      {selected.length > 0 && (
        <div className="chips wrap">
          {selected.map((s) => (
            <span key={getId(s)} className="chip selected chip-removable">
              {s.name}
              <button type="button" onClick={() => onRemove(getId(s))} aria-label={`Remove ${s.name}`}>×</button>
            </span>
          ))}
        </div>
      )}
      {selected.length < max && (
        <div className="picker">
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={placeholder} />
          {results.length > 0 && (
            <ul className="picker-results">
              {results.map((o) => (
                <li key={o.id}>
                  <button type="button" onClick={() => { onAdd(o); setQ('') }}>
                    <span>{o.name}</span>{o.sub && <span className="faint small">{o.sub}</span>}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {hint && <span className="hint">{hint}</span>}
    </div>
  )
}
