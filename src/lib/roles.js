import { OWNER_EMAIL } from '../config'

// Everyone except plain members has full admin powers. Must match firestore.rules.
export const ROLES = [
  { id: 'member', label: 'Member' },
  { id: 'lead', label: 'Domain Lead' },
  { id: 'captain', label: 'Team Captain' },
  { id: 'admin', label: 'Admin' },
]

export function roleOf(u) {
  if (u.email === OWNER_EMAIL) return 'owner'
  if (u.role && ROLES.some((r) => r.id === u.role)) return u.role
  return u.isAdmin ? 'admin' : 'member'
}

export function roleLabel(u) {
  const r = roleOf(u)
  if (r === 'owner') return 'Owner'
  return ROLES.find((x) => x.id === r).label
}
