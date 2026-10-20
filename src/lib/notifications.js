import { getMessaging, getToken, isSupported } from 'firebase/messaging'
import { app, auth } from '../firebase'
import { VAPID_KEY, WORKER_URL } from '../config'

const SUBSCRIBED_KEY = 'pitlane.subscribedToken'

export function isIOS() {
  return /iphone|ipad|ipod/i.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
}

export function isStandalone() {
  return window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true
}

// 'unsupported' | 'needs-install' | 'default' | 'granted' | 'denied'
export async function notificationState() {
  if (!('Notification' in window) || !('serviceWorker' in navigator)) {
    return isIOS() && !isStandalone() ? 'needs-install' : 'unsupported'
  }
  if (!(await isSupported())) return 'unsupported'
  return Notification.permission
}

export async function callWorker(path, body) {
  if (!WORKER_URL) throw new Error('The app server is not set up yet (missing worker URL).')
  const idToken = await auth.currentUser.getIdToken()
  const res = await fetch(`${WORKER_URL}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
    body: JSON.stringify(body || {}),
  })
  if (!res.ok) throw new Error(`Worker ${path} failed: ${res.status} ${await res.text()}`)
  return res.json().catch(() => ({}))
}

// Gets this device's push token and registers it with the worker, which subscribes it to
// the workshop, its domain and personal topics. Re-registers when the token or domain changes.
async function registerDevice(domain = '') {
  const registration = await navigator.serviceWorker.ready
  const messaging = getMessaging(app)
  const token = await getToken(messaging, { vapidKey: VAPID_KEY, serviceWorkerRegistration: registration })
  if (!token) throw new Error('Could not get a notification token.')
  const key = `${token}|${auth.currentUser?.uid}|${domain}`
  if (localStorageGet(SUBSCRIBED_KEY) !== key) {
    await callWorker('/subscribe', { token })
    localStorageSet(SUBSCRIBED_KEY, key)
  }
}

// Must be called from a button tap (iOS requires a user gesture).
export async function enableNotifications(domain) {
  const permission = await Notification.requestPermission()
  if (permission !== 'granted') return permission
  await registerDevice(domain)
  return 'granted'
}

// On app start (and after a domain change): refresh silently if permission was already given.
export async function refreshNotifications(domain) {
  try {
    if ((await notificationState()) === 'granted') await registerDevice(domain)
  } catch (err) {
    console.warn('Notification refresh failed', err)
  }
}

// Fire-and-forget calls to the worker; they never block the UI.
const quietly = (path, body) => {
  if (!WORKER_URL) return
  callWorker(path, body).catch((err) => console.warn(`${path} failed`, err))
}

// Tell everyone the new workshop status.
export const announceWorkshopChange = () => quietly('/notify')
// Notify the tagged domains / assignees about a new or changed task.
export const announceTask = (taskId) => quietly('/notify-task', { taskId })
// Stop notifications to a removed member's devices (admins only).
export const unsubscribeMember = (uid) => quietly('/unsubscribe-user', { uid })

function localStorageGet(k) {
  try { return localStorage.getItem(k) } catch { return null }
}
function localStorageSet(k, v) {
  try { localStorage.setItem(k, v) } catch { /* ignore */ }
}
