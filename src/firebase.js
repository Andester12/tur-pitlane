import { initializeApp } from 'firebase/app'
import { getAuth, GoogleAuthProvider } from 'firebase/auth'
import {
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
} from 'firebase/firestore'
import { firebaseConfig } from './config'

// On our own Firebase Hosting domain, sign in through that same domain.
// This keeps Google sign-in working in Safari / iOS home-screen apps.
const host = typeof location !== 'undefined' ? location.hostname : ''
const authDomain = /(\.web\.app|\.firebaseapp\.com)$/.test(host) ? host : firebaseConfig.authDomain

export const app = initializeApp({ ...firebaseConfig, authDomain })
export const auth = getAuth(app)
export const googleProvider = new GoogleAuthProvider()
googleProvider.setCustomParameters({ prompt: 'select_account' })

// Offline cache so the app opens instantly and works on patchy workshop signal.
export const db = initializeFirestore(app, {
  localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
})
