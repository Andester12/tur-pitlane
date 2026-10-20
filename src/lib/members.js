import { useEffect, useState } from 'react'
import { collection, onSnapshot, orderBy, query } from 'firebase/firestore'
import { db } from '../firebase'

// Everyone on the team (readable by all members).
export function useMembers() {
  const [users, setUsers] = useState([])
  const [error, setError] = useState('')
  useEffect(() => onSnapshot(
    query(collection(db, 'users'), orderBy('name')),
    (snap) => setUsers(snap.docs.map((d) => ({ uid: d.id, ...d.data() }))),
    (err) => setError(err.message),
  ), [])
  return [users, error]
}
