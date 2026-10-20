import { useEffect, useState } from 'react'
import { signOut } from 'firebase/auth'
import { doc, updateDoc } from 'firebase/firestore'
import { auth, db } from '../firebase'
import { DOMAINS } from '../config'
import { enableNotifications, notificationState } from '../lib/notifications'
import InstallHint from './InstallHint'
import { roleLabel } from '../lib/roles'

export default function Profile({ me, user }) {
  return (
    <div className="grid grid-2">
      <section className="card profile">
        {user.photoURL && <img className="avatar avatar-lg" src={user.photoURL} alt="" referrerPolicy="no-referrer" />}
        <div>
          <div className="profile-name">{me.name}</div>
          <div className="muted small">{me.email}</div>
          <div className="muted small">
            {me.domain} <span className="badge">{roleLabel(me)}</span>
          </div>
        </div>
      </section>

      <Notifications domain={me.domain} />

      <section className="card">
        <InstallHint />
        <button className="btn btn-block" onClick={() => signOut(auth)}>Sign out</button>
      </section>

      <Settings me={me} />
    </div>
  )
}

function Notifications({ domain }) {
  const [state, setState] = useState('loading')
  const [error, setError] = useState('')

  useEffect(() => { notificationState().then(setState) }, [])

  async function enable() {
    setError('')
    try {
      setState(await enableNotifications(domain))
    } catch (err) {
      setError(err.message)
    }
  }

  const text = {
    loading: '…',
    granted: 'On. You will be notified when the workshop opens or closes.',
    denied: 'Blocked. Turn notifications on for TUR Pitlane in your phone or browser settings.',
    'needs-install': 'Install the app to your Home Screen first (iPhone only allows notifications from installed apps).',
    unsupported: 'This browser does not support notifications.',
    default: 'Get a notification when the workshop opens or closes.',
  }[state]

  return (
    <section className="card">
      <div className="card-title"><span>Notifications</span></div>
      <p className="muted small">{text}</p>
      {state === 'default' && <button className="btn btn-primary" onClick={enable}>🔔 Turn on notifications</button>}
      {error && <p className="error">{error}</p>}
    </section>
  )
}

// Rarely needed, so tucked away at the bottom behind a collapsed section.
function Settings({ me }) {
  const [domain, setDomain] = useState(me.domain)
  const [message, setMessage] = useState('')

  async function save() {
    if (!confirm(`Change your domain from ${me.domain} to ${domain}?`)) return
    try {
      await updateDoc(doc(db, 'users', me.uid), { domain })
      setMessage('Domain updated.')
    } catch (err) {
      setMessage(err.message)
    }
  }

  return (
    <details className="settings">
      <summary>Settings</summary>
      <label className="field">
        <span>Change domain</span>
        <select value={domain} onChange={(e) => setDomain(e.target.value)}>
          {DOMAINS.map((d) => <option key={d}>{d}</option>)}
        </select>
      </label>
      <button className="btn btn-small" disabled={domain === me.domain} onClick={save}>Save</button>
      {message && <p className="note">{message}</p>}
    </details>
  )
}
