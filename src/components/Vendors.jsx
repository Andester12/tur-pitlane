import { useEffect, useMemo, useState } from 'react'
import { addDoc, collection, deleteDoc, doc, onSnapshot, orderBy, query, serverTimestamp, setDoc } from 'firebase/firestore'
import { db } from '../firebase'
import Icon from './Icon'

export function useVendors() {
  const [vendors, setVendors] = useState([])
  const [error, setError] = useState('')
  useEffect(() => onSnapshot(
    query(collection(db, 'vendors'), orderBy('name')),
    (snap) => setVendors(snap.docs.map((d) => ({ id: d.id, ...d.data() }))),
    (err) => setError(err.message),
  ), [])
  return [vendors, error]
}

const blank = { name: '', speciality: '', phone: '', email: '', website: '', notes: '' }

// Vendor cards: everyone can view and tap to call / email; admin-level roles edit.
export default function Vendors({ me }) {
  const [vendors, error] = useVendors()
  const [search, setSearch] = useState('')
  const [editing, setEditing] = useState(null) // null | 'new' | vendor

  const shown = useMemo(() => {
    const s = search.trim().toLowerCase()
    return s ? vendors.filter((v) => `${v.name} ${v.speciality} ${v.notes}`.toLowerCase().includes(s)) : vendors
  }, [vendors, search])

  return (
    <>
      <section className="card">
        <div className="tm-toolbar">
          <input className="tm-search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search vendors or speciality…" />
          {me.isAdmin && (
            <button className="btn btn-primary" onClick={() => setEditing('new')}><Icon name="plus" size={18} /> Add vendor</button>
          )}
        </div>
        {error && <p className="error">{error}</p>}
        {!me.isAdmin && <p className="muted tiny">Ask an admin, lead or the captain to add or update vendors.</p>}
      </section>

      {shown.length === 0 ? <p className="muted empty">No vendors yet.</p> : (
        <div className="vendor-grid">
          {shown.map((v) => (
            <article key={v.id} className="card vendor">
              <div className="vendor-head">
                <div>
                  <div className="vendor-name">{v.name}</div>
                  {v.speciality && <span className="tag">{v.speciality}</span>}
                </div>
                {me.isAdmin && (
                  <button className="icon-btn" onClick={() => setEditing(v)} aria-label={`Edit ${v.name}`}><Icon name="edit" size={18} /></button>
                )}
              </div>
              {v.notes && <p className="muted small vendor-notes">{v.notes}</p>}
              <div className="vendor-lines">
                {v.phone && <span><Icon name="phone" size={14} /> {v.phone}</span>}
                {v.email && <span><Icon name="mail" size={14} /> {v.email}</span>}
                {v.website && <a href={v.website} target="_blank" rel="noreferrer"><Icon name="link" size={14} /> Website</a>}
              </div>
              <div className="btn-row vendor-actions">
                {v.phone && <a className="btn btn-success" href={`tel:${v.phone.replace(/[^\d+]/g, '')}`}><Icon name="phone" size={16} /> Call</a>}
                {v.email && <a className="btn" href={`mailto:${v.email}`}><Icon name="mail" size={16} /> Email</a>}
              </div>
            </article>
          ))}
        </div>
      )}

      <VendorForm me={me} vendor={editing} onClose={() => setEditing(null)} />
    </>
  )
}

function VendorForm({ me, vendor, onClose }) {
  const open = vendor !== null
  const [form, setForm] = useState(blank)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!open) return
    setError('')
    setForm(vendor === 'new' ? blank : { ...blank, ...vendor })
  }, [vendor])

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }))

  async function save(e) {
    e.preventDefault()
    if (!form.name.trim()) return setError('Vendor name is required.')
    if (form.website && !/^https?:\/\//.test(form.website.trim())) return setError('Website must start with http:// or https://')
    setBusy(true)
    try {
      const data = {
        name: form.name.trim().slice(0, 120),
        speciality: form.speciality.trim().slice(0, 120),
        phone: form.phone.trim().slice(0, 40),
        email: form.email.trim().slice(0, 120),
        website: form.website.trim().slice(0, 300),
        notes: form.notes.trim().slice(0, 1000),
        updatedByName: me.name,
        updatedAt: serverTimestamp(),
      }
      if (vendor === 'new') await addDoc(collection(db, 'vendors'), data)
      else await setDoc(doc(db, 'vendors', vendor.id), data)
      onClose()
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  async function remove() {
    if (!confirm(`Delete ${vendor.name}?`)) return
    try { await deleteDoc(doc(db, 'vendors', vendor.id)); onClose() } catch (err) { setError(err.message) }
  }

  return (
    <>
      <div className={`scrim ${open ? 'show' : ''}`} onClick={onClose} />
      <aside className={`sheet ${open ? 'show' : ''}`} aria-hidden={!open}>
        <div className="sheet-head">
          <span className="eyebrow">{vendor === 'new' ? 'New vendor' : 'Edit vendor'}</span>
          <button className="icon-btn" onClick={onClose} aria-label="Close"><Icon name="close" /></button>
        </div>
        <form className="task-form" onSubmit={save}>
          <label className="field"><span>Name</span><input value={form.name} onChange={set('name')} maxLength={120} /></label>
          <label className="field"><span>Speciality</span><input value={form.speciality} onChange={set('speciality')} maxLength={120} placeholder="Laser cutting, fasteners…" /></label>
          <label className="field"><span>Phone</span><input type="tel" value={form.phone} onChange={set('phone')} maxLength={40} /></label>
          <label className="field"><span>Email</span><input type="email" value={form.email} onChange={set('email')} maxLength={120} /></label>
          <label className="field"><span>Website</span><input value={form.website} onChange={set('website')} maxLength={300} placeholder="https://" /></label>
          <label className="field"><span>Notes</span><textarea rows={3} value={form.notes} onChange={set('notes')} maxLength={1000} /></label>
          {error && <p className="error">{error}</p>}
          <button className="btn btn-primary btn-lg btn-block" disabled={busy}>{busy ? 'Saving…' : 'Save vendor'}</button>
          {vendor && vendor !== 'new' && <button type="button" className="btn btn-danger-ghost btn-block" onClick={remove}>Delete vendor</button>}
        </form>
      </aside>
    </>
  )
}
