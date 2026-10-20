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
import Layout from './components/Layout'
import Dashboard from './components/Dashboard'
import TaskManager from './components/TaskManager'
import AttendancePage from './components/AttendancePage'
import Admin from './components/Admin'
import Profile from './components/Profile'
import Bom from './components/Bom'
import Vendors from './components/Vendors'
import TiChecklist from './components/TiChecklist'
import { useRoute } from './lib/route'

export default function App() {
  const [user, setUser] = useState(undefined) // undefined = loading, null = signed out
  const [profile, setProfile] = useState(undefined)
  const route = useRoute()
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
    if (profile) refreshNotifications(profile.domain)
  }, [profile?.id, profile?.domain])

  if (user === undefined || (user && profile === undefined)) {
    return <div className="splash"><Logo /></div>
  }
  if (!user) return <SignIn error={authError} />
  if (!profile) return <Onboarding user={user} />
  if (askPermissions) return <Permissions domain={profile.domain} onDone={() => setAskPermissions(false)} />

  const isAdmin = profile.isAdmin === true || user.email === OWNER_EMAIL
  const me = { ...profile, uid: user.uid, isAdmin }

  const pages = {
    tasks: () => <TaskManager me={me} />,
    attendance: () => <AttendancePage me={me} />,
    bom: () => <Bom me={me} />,
    vendors: () => <Vendors me={me} />,
    ti: () => <TiChecklist me={me} />,
    admin: isAdmin ? () => <Admin me={me} /> : null,
    profile: () => <Profile me={me} user={user} />,
  }
  const page = pages[route] ? route : 'dashboard'

  return (
    <Layout me={me} route={page}>
      {page === 'dashboard' ? <Dashboard me={me} /> : pages[page]()}
    </Layout>
  )
}
