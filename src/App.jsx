import { useEffect, useState } from 'react'
import { onAuthStateChanged, getRedirectResult } from 'firebase/auth'
import { doc, onSnapshot } from 'firebase/firestore'
import { auth, db } from './firebase'
import { OWNER_EMAIL } from './config'
import { refreshNotifications } from './lib/notifications'
import Logo from './components/Logo'
import SignIn from './components/SignIn'
import Onboarding from './components/Onboarding'
import Permissions, { permissionsAsked } from './components/Permissions'
import Home from './components/Home'
import Admin from './components/Admin'
import Profile from './components/Profile'

export default function App() {
  const [user, setUser] = useState(undefined) // undefined = loading, null = signed out
  const [profile, setProfile] = useState(undefined)
  const [tab, setTab] = useState('home')
  const [authError, setAuthError] = useState('')
  const [askPermissions, setAskPermissions] = useState(() => !permissionsAsked())

  useEffect(() => {
    getRedirectResult(auth).catch((err) => setAuthError(err.message))
    return onAuthStateChanged(auth, setUser)
  }, [])

  useEffect(() => {
    if (!user) {
      setProfile(user === null ? null : undefined)
      return
    }
    return onSnapshot(
      doc(db, 'users', user.uid),
      { includeMetadataChanges: true },
      (snap) => {
        const data = snap.exists() ? { id: snap.id, ...snap.data() } : null
        // A brand-new profile that the server hasn't confirmed yet: stay on the join screen,
        // otherwise the main page's reads are refused by the rules (no profile on the server yet).
        setProfile((prev) => (data && snap.metadata.hasPendingWrites && !prev ? prev : data))
      },
      (err) => { console.error(err); setProfile(null) },
    )
  }, [user])

  useEffect(() => {
    if (profile) refreshNotifications()
  }, [profile?.id])

  if (user === undefined || (user && profile === undefined)) {
    return <div className="splash"><Logo /></div>
  }
  if (!user) return <SignIn error={authError} />
  if (!profile) return <Onboarding user={user} />
  if (askPermissions) return <Permissions onDone={() => setAskPermissions(false)} />

  const isAdmin = profile.isAdmin === true || user.email === OWNER_EMAIL
  const me = { ...profile, uid: user.uid, isAdmin }

  return (
    <div className="app">
      <header className="topbar">
        <Logo small />
        <span className="topbar-domain">{me.domain}</span>
      </header>

      <main className="content">
        {tab === 'home' && <Home me={me} />}
        {tab === 'admin' && isAdmin && <Admin me={me} />}
        {tab === 'profile' && <Profile me={me} user={user} />}
      </main>

      <nav className="tabbar">
        <TabButton id="home" tab={tab} setTab={setTab} icon="🏁" label="Pitlane" />
        {isAdmin && <TabButton id="admin" tab={tab} setTab={setTab} icon="🛠️" label="Admin" />}
        <TabButton id="profile" tab={tab} setTab={setTab} icon="👤" label="Profile" />
      </nav>
    </div>
  )
}

function TabButton({ id, tab, setTab, icon, label }) {
  return (
    <button className={`tab ${tab === id ? 'active' : ''}`} onClick={() => setTab(id)}>
      <span className="tab-icon" aria-hidden>{icon}</span>
      <span>{label}</span>
    </button>
  )
}
