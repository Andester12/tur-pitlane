import { useEffect, useMemo, useState } from 'react'
import { collection, doc, limit, onSnapshot, orderBy, query, serverTimestamp, Timestamp, updateDoc, where } from 'firebase/firestore'
import { db } from '../firebase'
import { fmtDateTime } from '../lib/dates'
import { go } from '../lib/route'
import Icon from './Icon'

// Recent notifications that concern me: everyone-messages, my domain, or me personally.
function useFeed(me) {
  const [items, setItems] = useState([])
  useEffect(() => onSnapshot(
    query(collection(db, 'feed'), where('at', '>=', Timestamp.fromMillis(Date.now() - 30 * 86400000)),
      orderBy('at', 'desc'), limit(80)),
    (snap) => setItems(snap.docs.map((d) => ({ id: d.id, ...d.data() }))),
    (err) => console.warn('Feed unavailable', err),
  ), [])
  return useMemo(() => items.filter((n) =>
    n.all || (n.domains || []).includes(me.domain) || (n.userIds || []).includes(me.uid)), [items, me.domain, me.uid])
}

export function openTask(id) {
  go('tasks')
  setTimeout(() => window.dispatchEvent(new CustomEvent('pitlane:open-task', { detail: id })), 150)
}

export default function Bell({ me }) {
  const items = useFeed(me)
  const [open, setOpen] = useState(false)
  const seen = me.feedSeenAt?.toMillis?.() || 0
  const unread = items.filter((n) => (n.at?.toMillis?.() || 0) > seen).length

  function show() {
    setOpen(true)
    if (unread) updateDoc(doc(db, 'users', me.uid), { feedSeenAt: serverTimestamp() }).catch(() => {})
  }

  return (
    <>
      <button className="icon-btn bell" onClick={show} aria-label={`Notifications${unread ? `, ${unread} unread` : ''}`}>
        <Icon name="bell" />
        {unread > 0 && <span className="bell-count">{unread > 9 ? '9+' : unread}</span>}
      </button>

      <div className={`scrim ${open ? 'show' : ''}`} onClick={() => setOpen(false)} />
      <aside className={`sheet ${open ? 'show' : ''}`} aria-hidden={!open}>
        <div className="sheet-head">
          <span className="eyebrow">Notifications</span>
          <button className="icon-btn" onClick={() => setOpen(false)} aria-label="Close"><Icon name="close" /></button>
        </div>
        {items.length === 0 ? <p className="muted small">Nothing in the last 30 days.</p> : (
          <ul className="feed">
            {items.map((n) => {
              const isNew = (n.at?.toMillis?.() || 0) > seen
              const clickable = n.type === 'task' && n.taskId
              return (
                <li key={n.id}>
                  <button className={`feed-item ${isNew ? 'new' : ''}`} disabled={!clickable}
                    onClick={() => { setOpen(false); openTask(n.taskId) }}>
                    {isNew && <span className="feed-dot" />}
                    <span className="feed-title">{n.title}</span>
                    <span className="feed-body">{n.body}</span>
                    <span className="feed-time">{fmtDateTime(n.at)}</span>
                  </button>
                </li>
              )
            })}
          </ul>
        )}
      </aside>
    </>
  )
}
