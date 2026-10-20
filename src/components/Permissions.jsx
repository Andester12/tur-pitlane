import { useState } from 'react'
import { enableNotifications, isIOS, isStandalone } from '../lib/notifications'
import { getPosition } from '../lib/geo'
import Logo from './Logo'

const DONE_KEY = 'pitlane.permissionsAsked'

export function permissionsAsked() {
  try { return localStorage.getItem(DONE_KEY) === '1' } catch { return true }
}

function markAsked() {
  try { localStorage.setItem(DONE_KEY, '1') } catch { /* ignore */ }
}

// Shown once per device, right after signing in: asks for notifications and location in one tap.
export default function Permissions({ domain, onDone }) {
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState(null)

  const notifSupported = 'Notification' in window && 'serviceWorker' in navigator
  const iosNeedsInstall = isIOS() && !isStandalone()

  async function allow() {
    setBusy(true)
    const out = { notifications: '', location: '' }

    // Notifications first: browsers only allow this prompt straight after a tap.
    if (!notifSupported) {
      out.notifications = iosNeedsInstall ? 'install' : 'unsupported'
    } else if (Notification.permission === 'default') {
      try {
        out.notifications = await enableNotifications(domain)
      } catch (err) {
        console.warn(err)
        out.notifications = Notification.permission === 'granted' ? 'granted' : 'error'
      }
    } else {
      out.notifications = Notification.permission
    }

    try {
      await getPosition()
      out.location = 'granted'
    } catch (err) {
      out.location = /permission/i.test(err.message) ? 'denied' : 'error'
    }

    markAsked()
    setResult(out)
    setBusy(false)
  }

  function skip() {
    markAsked()
    onDone()
  }

  const label = {
    granted: ['✓', 'Allowed'],
    denied: ['✕', 'Blocked. You can allow it later in your phone settings.'],
    install: ['!', 'Add the app to your Home Screen first, then turn it on in Profile.'],
    unsupported: ['!', 'Not supported on this browser.'],
    error: ['!', 'Something went wrong. You can try again from Profile.'],
    default: ['!', 'Not answered. You can turn it on later in Profile.'],
  }

  return (
    <div className="center-screen">
      <Logo />
      <h2>Two quick permissions</h2>

      <ul className="perm-list">
        <li>
          <span className="perm-icon" aria-hidden>🔔</span>
          <div>
            <b>Notifications</b>
            <div className="muted small">Know when the workshop opens or closes.</div>
            {result && <div className="perm-result">{label[result.notifications].join(' ')}</div>}
          </div>
        </li>
        <li>
          <span className="perm-icon" aria-hidden>📍</span>
          <div>
            <b>Location</b>
            <div className="muted small">Used only when you tap Mark Present, to check you're at the workshop.</div>
            {result && <div className="perm-result">{label[result.location].join(' ')}</div>}
          </div>
        </li>
      </ul>

      {result ? (
        <button className="btn btn-primary btn-lg" onClick={onDone}>Continue</button>
      ) : (
        <>
          <button className="btn btn-primary btn-lg" onClick={allow} disabled={busy}>
            {busy ? 'Waiting for your answer…' : 'Allow both'}
          </button>
          <button className="btn btn-link" onClick={skip} disabled={busy}>Skip for now</button>
        </>
      )}
    </div>
  )
}
