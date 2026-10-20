import { useState } from 'react'
import { doc, setDoc, serverTimestamp } from 'firebase/firestore'
import { signOut } from 'firebase/auth'
import { auth, db } from '../firebase'
import { DOMAINS, OWNER_EMAIL } from '../config'
import Logo from './Logo'

export default function Onboarding({ user }) {
  const [domain, setDomain] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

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
