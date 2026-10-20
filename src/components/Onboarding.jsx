import { useEffect, useState } from 'react'
import { doc, onSnapshot, setDoc, serverTimestamp, updateDoc } from 'firebase/firestore'
import { signOut } from 'firebase/auth'
import { auth, db } from '../firebase'
import { DOMAINS, OWNER_EMAIL } from '../config'
import Logo from './Logo'

export default function Onboarding({ user }) {
  const [domain, setDomain] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [blocked, setBlocked] = useState(undefined)

  // Removed members see a "request to rejoin" screen until an admin approves them.
  useEffect(() => onSnapshot(
    doc(db, 'blocked', user.uid),
    (snap) => setBlocked(snap.exists() ? snap.data() : null),
    () => setBlocked(null),
  ), [user.uid])

  async function requestRejoin() {
    setError('')
    try {
      await updateDoc(doc(db, 'blocked', user.uid), { rejoinRequestedAt: serverTimestamp() })
    } catch (err) {
      setError(err.message)
    }
  }

  if (blocked === undefined) return <div className="splash"><Logo /></div>

  if (blocked) {
    return (
      <div className="center-screen">
        <Logo />
        <h2>You were removed from the team</h2>
        <p className="muted">Removed by {blocked.removedByName}. An admin needs to approve you before you can join again.</p>
        {blocked.rejoinRequestedAt ? (
          <p className="note">⏳ Request sent. You'll get in as soon as an admin approves it.</p>
        ) : (
          <button className="btn btn-primary btn-lg" onClick={requestRejoin}>Request to rejoin</button>
        )}
        {error && <p className="error">{error}</p>}
        <button className="btn btn-link" onClick={() => signOut(auth)}>Use a different account</button>
      </div>
    )
  }

  async function join() {
    setBusy(true)
    setError('')
    try {
      await setDoc(doc(db, 'users', user.uid), {
        name: (user.displayName || user.email.split('@')[0]).slice(0, 80),
        email: user.email,
        photoURL: user.photoURL || null,
        domain,
        isAdmin: user.email === OWNER_EMAIL,
        createdAt: serverTimestamp(),
      })
    } catch (err) {
      setError(err.message)
      setBusy(false)
    }
  }

  return (
    <div className="center-screen">
      <Logo />
      <h2>Welcome, {user.displayName?.split(' ')[0] || 'racer'}!</h2>
      <p className="muted">Which domain are you in?</p>
      <div className="domain-grid">
        {DOMAINS.map((d) => (
          <button key={d} className={`chip chip-lg ${domain === d ? 'selected' : ''}`} onClick={() => setDomain(d)}>
            {d}
          </button>
        ))}
      </div>
      <button className="btn btn-primary btn-lg" disabled={!domain || busy} onClick={join}>
        {busy ? 'Joining…' : 'Join the team'}
      </button>
      {error && <p className="error">{error}</p>}
      <button className="btn btn-link" onClick={() => signOut(auth)}>Use a different account</button>
    </div>
  )
}
