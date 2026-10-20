import { useEffect, useState } from 'react'
import { signOut } from 'firebase/auth'
import { auth } from '../firebase'
import { go } from '../lib/route'
import { roleLabel } from '../lib/roles'
import Icon from './Icon'
import Logo from './Logo'
import { WorkshopPill, WorkshopSheet } from './Workshop'
import Bell from './Bell'

export const NAV = [
  { id: 'dashboard', label: 'Dashboard', icon: 'dashboard' },
  { id: 'tasks', label: 'Task Manager', icon: 'tasks' },
  { id: 'attendance', label: 'Attendance & Reports', icon: 'attendance' },
  { id: 'bom', label: 'BOM & Procurement', icon: 'box' },
  { id: 'vendors', label: 'Vendor Contacts', icon: 'phone' },
  { id: 'ti', label: 'TI Checklist', icon: 'shield' },
  { id: 'admin', label: 'Admin', icon: 'admin', adminOnly: true },
  { id: 'profile', label: 'Profile', icon: 'profile' },
]

export function newTask() {
  go('tasks')
  setTimeout(() => window.dispatchEvent(new Event('pitlane:new-task')), 120)
}

export function openWorkshop() {
  window.dispatchEvent(new Event('pitlane:workshop'))
}

export default function Layout({ me, route, children }) {
  const [drawer, setDrawer] = useState(false)
  const [workshop, setWorkshop] = useState(false)
  const items = NAV.filter((n) => !n.adminOnly || me.isAdmin)
  const current = items.find((n) => n.id === route) || items[0]

  useEffect(() => { setDrawer(false) }, [route])
  useEffect(() => {
    const open = () => setWorkshop(true)
    window.addEventListener('pitlane:workshop', open)
    return () => window.removeEventListener('pitlane:workshop', open)
  }, [])

  return (
    <div className="shell">
      <div className={`scrim scrim-nav ${drawer ? 'show' : ''}`} onClick={() => setDrawer(false)} />
      <nav className={`sidebar ${drawer ? 'show' : ''}`}>
        <div className="sidebar-head">
          <Logo small />
          <button className="icon-btn only-mobile" onClick={() => setDrawer(false)} aria-label="Close menu">
            <Icon name="close" />
          </button>
        </div>

        <div className="nav">
          {items.map((n) => (
            <a key={n.id} href={`#/${n.id}`} className={`nav-item ${current.id === n.id ? 'active' : ''}`}>
              <Icon name={n.icon} />
              <span>{n.label}</span>
            </a>
          ))}
        </div>

        <div className="sidebar-foot">
          <a href="#/profile" className="me-card">
            {me.photoURL ? <img className="avatar" src={me.photoURL} alt="" referrerPolicy="no-referrer" /> : <span className="avatar" />}
            <div className="me-text">
              <div className="me-name">{me.name}</div>
              <div className="me-role">{roleLabel(me)} · {me.domain}</div>
            </div>
          </a>
          <button className="icon-btn" onClick={() => signOut(auth)} aria-label="Sign out" title="Sign out">
            <Icon name="logout" size={18} />
          </button>
        </div>
      </nav>

      <div className="main">
        <header className="topbar">
          <button className="icon-btn only-mobile" onClick={() => setDrawer(true)} aria-label="Open menu">
            <Icon name="menu" />
          </button>
          <h1 className="page-title">{current.label}</h1>
          <div className="topbar-actions">
            <WorkshopPill onClick={() => setWorkshop(true)} />
            <Bell me={me} />
            <button className="btn btn-primary hide-mobile" onClick={newTask} title="New task">
              <Icon name="plus" size={18} /><span>New Task</span>
            </button>
          </div>
        </header>
        <main className="content">{children}</main>
      </div>

      {/* Phones: the most common action sits under the thumb. */}
      <button className="fab only-mobile" onClick={newTask} aria-label="Add task"><Icon name="plus" size={26} /></button>

      <WorkshopSheet me={me} open={workshop} onClose={() => setWorkshop(false)} />
    </div>
  )
}
