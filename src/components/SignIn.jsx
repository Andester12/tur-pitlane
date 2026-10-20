import { useState } from 'react'
import { signInWithPopup, signInWithRedirect } from 'firebase/auth'
import { auth, googleProvider } from '../firebase'
import { isIOS, isStandalone } from '../lib/notifications'
import Logo from './Logo'
import InstallHint from './InstallHint'

export default function SignIn({ error: initialError }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(initialError || '')

  async function signIn() {
    setBusy(true)
    setError('')
    try {
      // Popups don't work inside an installed iPhone app, so use a full-page redirect there.
      if (isIOS() && isStandalone()) {
        await signInWithRedirect(auth, googleProvider)
        return
      }
      await signInWithPopup(auth, googleProvider)
    } catch (err) {
      if (['auth/popup-blocked', 'auth/operation-not-supported-in-this-environment'].includes(err.code)) {
        await signInWithRedirect(auth, googleProvider)
        return
      }
      if (err.code !== 'auth/popup-closed-by-user' && err.code !== 'auth/cancelled-popup-request') {
        setError(err.message)
      }
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="center-screen">
      <Logo />
      <p className="muted">Workshop status, checklist and attendance for Team TUR.</p>
      <button className="btn btn-primary btn-lg" onClick={signIn} disabled={busy}>
        {busy ? 'Signing in…' : 'Sign in with Google'}
      </button>
      {error && <p className="error">{error}</p>}
      <InstallHint />
    </div>
  )
}
