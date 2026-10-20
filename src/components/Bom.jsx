import { useEffect, useMemo, useState } from 'react'
import { addDoc, collection, deleteDoc, doc, onSnapshot, orderBy, query, serverTimestamp, updateDoc } from 'firebase/firestore'
import { db } from '../firebase'
import { DOMAINS } from '../config'
import { fmtDateTime } from '../lib/dates'
import Icon from './Icon'
import { useVendors } from './Vendors'

export const PART_STATUS = [
  { id: 'pending', label: 'Pending' },
  { id: 'ordered', label: 'Ordered' },
  { id: 'transit', label: 'In Transit' },
  { id: 'delivered', label: 'Delivered' },
]
const statusLabel = (id) => PART_STATUS.find((s) => s.id === id)?.label || id
const inr = (n) => (n == null ? '—' : `₹${Number(n).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`)

function useParts() {
  const [parts, setParts] = useState(null)
  const [error, setError] = useState('')
  useEffect(() => onSnapshot(
    query(collection(db, 'parts'), orderBy('createdAt', 'desc')),
    (snap) => setParts(snap.docs.map((d) => ({ id: d.id, ...d.data() }))),
    (err) => setError(err.message),
  ), [])
  return [parts, error]
}

export default function Bom({ me }) {
  const [parts, error] = useParts()
  const [vendors] = useVendors()
  const [domain, setDomain] = useState('All')
  const [status, setStatus] = useState('all')
  const [search, setSearch] = useState('')
  const [openId, setOpenId] = useState(null)
  const [form, setForm] = useState(null) // null | 'new' | part

  const list = parts || []
  const shown = useMemo(() => {
    const s = search.trim().toLowerCase()
    return list.filter((p) => (domain === 'All' || p.domain === domain)
      && (status === 'all' || p.status === status)
      && (!s || `${p.name} ${p.spec} ${p.vendorName}`.toLowerCase().includes(s)))
  }, [list, domain, status, search])

  const total = shown.reduce((sum, p) => sum + (Number(p.cost) || 0), 0)
  const count = (st) => list.filter((p) => (domain === 'All' || p.domain === domain) && p.status === st).length
  const open = openId ? list.find((p) => p.id === openId) : null

  return (
    <>
      <section className="card">
        <div className="tm-toolbar">
          <input className="tm-search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search parts, specs, vendors…" />
          <select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status">
            <option value="all">All statuses</option>
            {PART_STATUS.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
          </select>
          <button className="btn btn-primary" onClick={() => setForm('new')}><Icon name="plus" size={18} /> Add part</button>
        </div>
        <div className="chips">
          {['All', ...DOMAINS].map((d) => (
            <button key={d} className={`chip ${domain === d ? 'selected' : ''}`} onClick={() => setDomain(d)}>{d}</button>
          ))}
        </div>
        <div className="bom-summary">
          {PART_STATUS.map((s) => (
            <button key={s.id} className={`bom-stat st-${s.id} ${status === s.id ? 'selected' : ''}`}
              onClick={() => setStatus(status === s.id ? 'all' : s.id)}>
              <span className="stat-label">{s.label}</span><span className="bom-stat-value">{count(s.id)}</span>
            </button>
          ))}
          <div className="bom-stat bom-total"><span className="stat-label">Cost (shown)</span><span className="bom-stat-value">{inr(total)}</span></div>
        </div>
        {error && <p className="error">{error}</p>}

        {parts === null ? <p className="muted small">Loading…</p> : shown.length === 0 ? (
          <p className="muted empty">No parts yet.</p>
        ) : (
          <div className="table-wrap">
            <table className="bom">
              <thead>
                <tr><th>Part</th><th>Spec / material</th><th>Domain</th><th>Vendor</th><th>Status</th><th className="num">Cost</th></tr>
              </thead>
              <tbody>
                {shown.map((p) => (
                  <tr key={p.id} onClick={() => setOpenId(p.id)} tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && setOpenId(p.id)}>
                    <td className="bom-name">{p.name}</td>
                    <td className="muted">{p.spec || '—'}</td>
                    <td><span className="tag">{p.domain}</span></td>
                    <td>{p.vendorName || <span className="faint">—</span>}</td>
                    <td><span className={`status st-${p.status}`}>{statusLabel(p.status)}</span></td>
                    <td className="num">{inr(p.cost)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <PartSheet part={open} me={me} vendors={vendors} onClose={() => setOpenId(null)} onEdit={() => setForm(open)} />
      <PartForm me={me} part={form} vendors={vendors} onClose={() => setForm(null)} />
    </>
  )
}

function PartSheet({ part, me, vendors, onClose, onEdit }) {
  const open = !!part
  const [error, setError] = useState('')
  const vendor = part?.vendorId ? vendors.find((v) => v.id === part.vendorId) : null

  async function setStatus(st) {
    setError('')
    try {
      await updateDoc(doc(db, 'parts', part.id), { status: st, updatedByName: me.name, updatedAt: serverTimestamp() })
    } catch (err) { setError(err.message) }
  }
  async function remove() {
    if (!confirm(`Delete ${part.name}?`)) return
    try { await deleteDoc(doc(db, 'parts', part.id)); onClose() } catch (err) { setError(err.message) }
  }

  return (
    <>
      <div className={`scrim ${open ? 'show' : ''}`} onClick={onClose} />
      <aside className={`sheet ${open ? 'show' : ''}`} aria-hidden={!open}>
        {part && (
          <>
            <div className="sheet-head">
              <span className="eyebrow">Part</span>
              <button className="icon-btn" onClick={onClose} aria-label="Close"><Icon name="close" /></button>
            </div>
            <h2 className="detail-title">{part.name}</h2>
            <div className="task-meta"><span className="tag">{part.domain}</span>{part.spec && <span>{part.spec}</span>}</div>

            <div className="field">
              <span>Status</span>
              <div className="segmented">
                {PART_STATUS.map((s) => (
                  <button key={s.id} type="button" className={`seg ${part.status === s.id ? `selected st-${s.id}` : ''}`}
                    onClick={() => setStatus(s.id)}>{s.label}</button>
                ))}
              </div>
            </div>

            <dl className="detail-grid">
              <dt>Cost</dt><dd>{inr(part.cost)}</dd>
              <dt>Added</dt><dd>{part.createdByName} · {fmtDateTime(part.createdAt)}</dd>
              <dt>Updated</dt><dd>{part.updatedByName} · {fmtDateTime(part.updatedAt)}</dd>
            </dl>
            {part.notes && <p className="detail-desc">{part.notes}</p>}
            {part.invoiceUrl && (
              <a className="btn" href={part.invoiceUrl} target="_blank" rel="noreferrer"><Icon name="link" size={16} /> Open invoice</a>
            )}

            <div className="section-label">Vendor</div>
            {vendor ? (
              <div className="vendor-mini">
                <div className="vendor-name">{vendor.name}</div>
                {vendor.speciality && <span className="tag">{vendor.speciality}</span>}
                <div className="vendor-lines">
                  {vendor.phone && <a href={`tel:${vendor.phone.replace(/[^\d+]/g, '')}`}><Icon name="phone" size={14} /> {vendor.phone}</a>}
                  {vendor.email && <a href={`mailto:${vendor.email}`}><Icon name="mail" size={14} /> {vendor.email}</a>}
                </div>
              </div>
            ) : <p className="muted small">{part.vendorName || 'No vendor set.'}</p>}

            {error && <p className="error">{error}</p>}
            <div className="detail-actions">
              <div className="btn-row">
                <button className="btn" onClick={onEdit}><Icon name="edit" size={16} /> Edit</button>
                {me.isAdmin && <button className="btn btn-danger-ghost" onClick={remove}>Delete</button>}
              </div>
            </div>
          </>
        )}
      </aside>
    </>
  )
}

const blank = (me) => ({ name: '', spec: '', domain: me.domain, vendorId: '', vendorName: '', status: 'pending', cost: '', invoiceUrl: '', notes: '' })

function PartForm({ me, part, vendors, onClose }) {
  const open = part !== null
  const [form, setForm] = useState(blank(me))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!open) return
    setError('')
    setForm(part === 'new' ? blank(me) : { ...blank(me), ...part, cost: part.cost ?? '' })
  }, [part])

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }))

  async function save(e) {
    e.preventDefault()
    if (!form.name.trim()) return setError('Part name is required.')
    const url = form.invoiceUrl.trim()
    if (url && !/^https?:\/\//.test(url)) return setError('Invoice link must start with http:// or https://')
    const cost = form.cost === '' ? null : Number(form.cost)
    if (cost != null && (!Number.isFinite(cost) || cost < 0)) return setError('Cost must be a positive number.')
    const vendor = vendors.find((v) => v.id === form.vendorId)
    setBusy(true)
    setError('')
    try {
      const data = {
        name: form.name.trim().slice(0, 120),
        spec: form.spec.trim().slice(0, 200),
        domain: form.domain,
        vendorId: vendor ? vendor.id : '',
        vendorName: vendor ? vendor.name : form.vendorName.trim().slice(0, 120),
        status: form.status,
        cost,
        invoiceUrl: url.slice(0, 500),
        notes: form.notes.trim().slice(0, 1000),
        updatedByName: me.name,
        updatedAt: serverTimestamp(),
      }
      if (part === 'new') {
        await addDoc(collection(db, 'parts'), { ...data, createdByUid: me.uid, createdByName: me.name, createdAt: serverTimestamp() })
      } else {
        await updateDoc(doc(db, 'parts', part.id), data)
      }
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
      <aside className={`sheet ${open ? 'show' : ''}`} aria-hidden={!open}>
        <div className="sheet-head">
          <span className="eyebrow">{part === 'new' ? 'New part' : 'Edit part'}</span>
          <button className="icon-btn" onClick={onClose} aria-label="Close"><Icon name="close" /></button>
        </div>
        <form className="task-form" onSubmit={save}>
          <label className="field"><span>Part name</span><input value={form.name} onChange={set('name')} maxLength={120} placeholder="Front upright" /></label>
          <label className="field"><span>Spec / material</span><input value={form.spec} onChange={set('spec')} maxLength={200} placeholder="Al 7075-T6, 25 mm plate" /></label>
          <div className="form-row">
            <label className="field"><span>Domain</span>
              <select value={form.domain} onChange={set('domain')}>{DOMAINS.map((d) => <option key={d}>{d}</option>)}</select>
            </label>
            <label className="field"><span>Status</span>
              <select value={form.status} onChange={set('status')}>{PART_STATUS.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</select>
            </label>
          </div>
          <label className="field"><span>Vendor</span>
            <select value={form.vendorId} onChange={set('vendorId')}>
              <option value="">— Not in vendor list —</option>
              {vendors.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
            </select>
          </label>
          {!form.vendorId && (
            <label className="field"><span>Vendor name (optional)</span><input value={form.vendorName} onChange={set('vendorName')} maxLength={120} /></label>
          )}
          <label className="field"><span>Cost (₹)</span><input type="number" inputMode="decimal" min="0" step="0.01" value={form.cost} onChange={set('cost')} /></label>
          <label className="field"><span>Invoice link</span><input value={form.invoiceUrl} onChange={set('invoiceUrl')} maxLength={500} placeholder="https://drive.google.com/…" /></label>
          <label className="field"><span>Notes</span><textarea rows={3} value={form.notes} onChange={set('notes')} maxLength={1000} /></label>
          {error && <p className="error">{error}</p>}
          <button className="btn btn-primary btn-lg btn-block" disabled={busy}>{busy ? 'Saving…' : 'Save part'}</button>
        </form>
      </aside>
    </>
  )
}
