import { useEffect, useMemo, useState } from 'react'
import { collection, doc, onSnapshot, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore'
import { db } from '../firebase'
import { TI_ITEM_COUNT, TI_SECTIONS } from '../data/tiChecklist'
import { fmtDateTime } from '../lib/dates'
import Icon from './Icon'

const STATES = [
  { id: 'pass', label: 'Pass' },
  { id: 'adjust', label: 'Needs adjustment' },
  { id: 'fail', label: 'Fail' },
]

function useTiResults() {
  const [results, setResults] = useState({})
  const [error, setError] = useState('')
  useEffect(() => onSnapshot(
    collection(db, 'ti'),
    (snap) => setResults(Object.fromEntries(snap.docs.map((d) => [d.id, d.data()]))),
    (err) => setError(err.message),
  ), [])
  return [results, error]
}

// SUPRA SAEINDIA 2026 TI handbook (ICV) as an accordion. Anyone can mark items;
// admin-level roles (Admin, Captain, Lead) can lock them.
export default function TiChecklist({ me }) {
  const [results, error] = useTiResults()
  const [filter, setFilter] = useState('all')
  const [openSections, setOpenSections] = useState(() => new Set())
  const [actionError, setActionError] = useState('')

  const status = (id) => results[id]?.status || ''
  const totals = useMemo(() => {
    const t = { pass: 0, adjust: 0, fail: 0, todo: 0, locked: 0 }
    TI_SECTIONS.forEach((sec) => sec.items.forEach((it) => {
      const st = status(it.id)
      t[st || 'todo'] += 1
      if (results[it.id]?.locked) t.locked += 1
    }))
    return t
  }, [results])

  const matches = (it) => filter === 'all' || (filter === 'todo' ? !status(it.id) : status(it.id) === filter)
  const toggleSection = (id) => setOpenSections((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n })

  async function mark(item, st, note) {
    setActionError('')
    const prev = results[item.id]
    try {
      const data = { status: st, note: (note ?? prev?.note ?? '').slice(0, 300), byUid: me.uid, byName: me.name, at: serverTimestamp() }
      if (prev) await updateDoc(doc(db, 'ti', item.id), data)
      else await setDoc(doc(db, 'ti', item.id), { ...data, locked: false, lockedByName: null, lockedAt: null })
    } catch (err) {
      setActionError(err.code === 'permission-denied' ? 'This item is locked.' : err.message)
    }
  }

  async function setLock(item, locked) {
    setActionError('')
    try {
      await updateDoc(doc(db, 'ti', item.id), locked
        ? { locked: true, lockedByName: me.name, lockedAt: serverTimestamp() }
        : { locked: false, lockedByName: null, lockedAt: null })
    } catch (err) { setActionError(err.message) }
  }

  const pct = Math.round((totals.pass / TI_ITEM_COUNT) * 100)

  return (
    <>
      <section className="card ti-summary">
        <div className="ti-progress">
          <div>
            <div className="eyebrow">SUPRA SAEINDIA 2026 · ICV</div>
            <div className="tracker-pct">{pct}%</div>
            <div className="muted small">{totals.pass} of {TI_ITEM_COUNT} checks passed · {totals.locked} locked</div>
          </div>
          <div className="ti-bar" aria-hidden="true">
            <span className="seg-pass" style={{ flex: totals.pass }} />
            <span className="seg-adjust" style={{ flex: totals.adjust }} />
            <span className="seg-fail" style={{ flex: totals.fail }} />
            <span className="seg-todo" style={{ flex: totals.todo }} />
          </div>
        </div>
        <div className="chips">
          {[['all', 'All'], ['todo', `Not checked · ${totals.todo}`], ['fail', `Fail · ${totals.fail}`], ['adjust', `Needs adjustment · ${totals.adjust}`], ['pass', `Pass · ${totals.pass}`]].map(([id, label]) => (
            <button key={id} className={`chip ${filter === id ? 'selected' : ''}`} onClick={() => setFilter(id)}>{label}</button>
          ))}
        </div>
        <div className="btn-row">
          <button className="btn btn-small" onClick={() => setOpenSections(new Set(TI_SECTIONS.map((s) => s.id)))}>Expand all</button>
          <button className="btn btn-small" onClick={() => setOpenSections(new Set())}>Collapse all</button>
        </div>
        {(error || actionError) && <p className="error">{error || actionError}</p>}
      </section>

      <div className="ti-sections">
        {TI_SECTIONS.map((sec) => {
          const items = sec.items.filter(matches)
          if (items.length === 0) return null
          const done = sec.items.filter((it) => status(it.id) === 'pass').length
          const bad = sec.items.filter((it) => status(it.id) === 'fail').length
          const isOpen = openSections.has(sec.id) || filter !== 'all'
          return (
            <section key={sec.id} className={`card ti-section ${isOpen ? 'open' : ''}`}>
              <button className="ti-section-head" onClick={() => toggleSection(sec.id)} aria-expanded={isOpen}>
                <Icon name="chevron" size={18} className="ti-chevron" />
                <span className="ti-section-title">{sec.title}</span>
                {bad > 0 && <span className="status st-fail">{bad} fail</span>}
                <span className="ti-count">{done}/{sec.items.length}</span>
              </button>
              {isOpen && (
                <ul className="ti-items">
                  {items.map((it) => (
                    <TiItem key={it.id} item={it} result={results[it.id]} me={me}
                      onMark={(st) => mark(it, status(it.id) === st ? '' : st)}
                      onNote={(note) => mark(it, status(it.id), note)}
                      onLock={(l) => setLock(it, l)} />
                  ))}
                </ul>
              )}
            </section>
          )
        })}
      </div>
    </>
  )
}

function TiItem({ item, result, me, onMark, onNote, onLock }) {
  const st = result?.status || ''
  const locked = result?.locked === true
  const disabled = locked && !me.isAdmin
  const [note, setNote] = useState(result?.note || '')
  useEffect(() => { setNote(result?.note || '') }, [result?.note])

  return (
    <li className={`ti-item ${st ? `is-${st}` : ''} ${locked ? 'locked' : ''}`}>
      <div className="ti-rule">{item.rule}</div>
      <div className="ti-text">{item.text}</div>
      {item.tip && <div className="ti-tip">Scrutineer tip: {item.tip}</div>}
      <div className="ti-controls">
        <div className="ti-toggle" role="group" aria-label="Result">
          {STATES.map((s) => (
            <button key={s.id} className={`ti-btn ti-${s.id} ${st === s.id ? 'selected' : ''}`} disabled={disabled}
              onClick={() => onMark(s.id)} aria-pressed={st === s.id}>{s.label}</button>
          ))}
        </div>
        {me.isAdmin && result && (
          <button className={`btn btn-small ${locked ? 'btn-locked' : ''}`} onClick={() => onLock(!locked)}>
            <Icon name="lock" size={14} /> {locked ? 'Unlock' : 'Lock'}
          </button>
        )}
      </div>
      <input className="ti-note" value={note} disabled={disabled} maxLength={300} placeholder="Remarks…"
        onChange={(e) => setNote(e.target.value)}
        onBlur={() => { if (note !== (result?.note || '')) onNote(note) }} />
      {result && (
        <div className="ti-meta">
          {result.byName && <>Marked by {result.byName} · {fmtDateTime(result.at)}</>}
          {locked && <span className="ti-locked"><Icon name="lock" size={12} /> Locked by {result.lockedByName}</span>}
        </div>
      )}
    </li>
  )
}
