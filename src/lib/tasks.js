import { useEffect, useMemo, useState } from 'react'
import {
  addDoc, collection, deleteDoc, doc, onSnapshot, query, serverTimestamp, Timestamp, updateDoc, where, writeBatch,
} from 'firebase/firestore'
import { db } from '../firebase'
import { ALL_DOMAINS, DOMAINS } from '../config'
import { announceTask } from './notifications'

export const PRIORITIES = [
  { id: 'critical', label: 'Safety Critical', rank: 0 },
  { id: 'high', label: 'High', rank: 1 },
  { id: 'medium', label: 'Medium', rank: 2 },
  { id: 'low', label: 'Low', rank: 3 },
]
export const priorityLabel = (id) => PRIORITIES.find((p) => p.id === id)?.label || 'Medium'
const rank = (id) => PRIORITIES.find((p) => p.id === id)?.rank ?? 2

export const DONE_VISIBLE_DAYS = 7
export const MAX_DEPENDENCIES = 5

// Older tasks had one `domain` (or "All domains"); give every task the same shape.
export function normalize(t) {
  const domains = Array.isArray(t.domains) ? t.domains
    : t.domain === ALL_DOMAINS ? [...DOMAINS]
      : t.domain ? [t.domain] : []
  return {
    ...t,
    domains,
    interdomain: domains.length >= 2,
    description: t.description || '',
    assigneeIds: t.assigneeIds || [],
    assigneeNames: t.assigneeNames || [],
    priority: t.priority || 'medium',
    dependsOn: t.dependsOn || [],
    acks: t.acks || {},
    flagged: t.flagged === true,
    legacy: !Array.isArray(t.domains),
  }
}

export function sortTasks(list) {
  return [...list].sort((a, b) =>
    Number(a.done) - Number(b.done)
    || rank(a.priority) - rank(b.priority)
    || (b.createdAt?.toMillis?.() ?? Infinity) - (a.createdAt?.toMillis?.() ?? Infinity))
}

// Open tasks + tasks completed in the last 7 days. Older completed tasks stay in the
// database (the build tracker counts them) but aren't downloaded.
export function useActiveTasks() {
  const [open, setOpen] = useState(null)
  const [recent, setRecent] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => onSnapshot(
    query(collection(db, 'tasks'), where('done', '==', false)),
    (snap) => setOpen(snap.docs.map((d) => normalize({ id: d.id, ...d.data() }))),
    (err) => setError(err.message),
  ), [])

  useEffect(() => {
    const cutoff = Timestamp.fromMillis(Date.now() - DONE_VISIBLE_DAYS * 86400000)
    return onSnapshot(
      query(collection(db, 'tasks'), where('doneAt', '>=', cutoff)),
      (snap) => setRecent(snap.docs.map((d) => normalize({ id: d.id, ...d.data() }))),
      (err) => setError(err.message),
    )
  }, [])

  const tasks = useMemo(() => {
    if (!open || !recent) return null
    const byId = new Map()
    for (const t of [...open, ...recent]) byId.set(t.id, t)
    return sortTasks([...byId.values()])
  }, [open, recent])

  return [tasks, error]
}

// Dependencies that are still open. Ones we can't see were completed long ago or deleted.
export function blockers(task, byId) {
  return task.dependsOn.map((id) => byId.get(id)).filter((t) => t && !t.done)
}

export function isMine(task, me) {
  return task.assigneeIds.includes(me.uid) || task.domains.includes(me.domain)
}

export function needsMyAck(task, me) {
  return task.interdomain && !task.done && task.domains.includes(me.domain)
    && task.createdByUid !== me.uid && !task.acks[me.uid]
}

function fields(form) {
  const domains = DOMAINS.filter((d) => form.domains.includes(d))
  return {
    title: form.title.trim().slice(0, 200),
    description: form.description.trim().slice(0, 4000),
    domains,
    interdomain: domains.length >= 2,
    assigneeIds: form.assignees.map((a) => a.uid),
    assigneeNames: form.assignees.map((a) => a.name),
    priority: form.priority,
    dependsOn: form.dependsOn.slice(0, MAX_DEPENDENCIES),
  }
}

export async function createTask(form, me) {
  const ref = await addDoc(collection(db, 'tasks'), {
    ...fields(form),
    acks: {},
    createdByUid: me.uid,
    createdByName: me.name,
    createdAt: serverTimestamp(),
    done: false,
    doneByUid: null,
    doneByName: null,
    doneAt: null,
  })
  announceTask(ref.id)
  return ref
}

export async function updateTask(task, form) {
  const next = fields(form)
  // Changing the domains restarts acknowledgements.
  const sameDomains = next.domains.join() === task.domains.join()
  await updateDoc(doc(db, 'tasks', task.id), { ...next, acks: sameDomains ? task.acks : {} })
  // The worker only re-notifies if priority, domains or assignees changed.
  announceTask(task.id)
}

export function setDone(task, me, done) {
  return updateDoc(doc(db, 'tasks', task.id), done
    ? { done: true, doneByUid: me.uid, doneByName: me.name, doneAt: serverTimestamp() }
    : { done: false, doneByUid: null, doneByName: null, doneAt: null })
}

// "Flag for review": anyone can flag or clear it.
export function setFlag(task, me, flagged) {
  return updateDoc(doc(db, 'tasks', task.id), flagged
    ? { flagged: true, flaggedByUid: me.uid, flaggedByName: me.name, flaggedAt: serverTimestamp() }
    : { flagged: false, flaggedByUid: null, flaggedByName: null, flaggedAt: null })
}

export function acknowledge(task, me) {
  return updateDoc(doc(db, 'tasks', task.id), { [`acks.${me.uid}`]: me.name })
}

export function deleteTask(task) {
  return deleteDoc(doc(db, 'tasks', task.id))
}

// One-time upgrade of old single-domain tasks, run quietly from an admin's app.
export async function upgradeLegacyTasks(tasks) {
  const legacy = tasks.filter((t) => t.legacy)
  if (legacy.length === 0) return
  const batch = writeBatch(db)
  for (const t of legacy.slice(0, 400)) {
    batch.update(doc(db, 'tasks', t.id), {
      domains: t.domains.length ? t.domains : [DOMAINS[0]],
      interdomain: t.domains.length >= 2,
      description: '',
      assigneeIds: [],
      assigneeNames: [],
      priority: 'medium',
      dependsOn: [],
      acks: {},
    })
  }
  await batch.commit()
}
