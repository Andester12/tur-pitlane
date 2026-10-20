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

// Gets this device's push token and subscribes it to the "workshop" topic.
async function registerDevice() {
  const registration = await navigator.serviceWorker.ready
  const messaging = getMessaging(app)
  const token = await getToken(messaging, { vapidKey: VAPID_KEY, serviceWorkerRegistration: registration })
  if (!token) throw new Error('Could not get a notification token.')
  if (localStorageGet(SUBSCRIBED_KEY) !== token) {
    await callWorker('/subscribe', { token })
    localStorageSet(SUBSCRIBED_KEY, token)
  }
}

// Must be called from a button tap (iOS requires a user gesture).
export async function enableNotifications() {
  const permission = await Notification.requestPermission()
  if (permission !== 'granted') return permission
  await registerDevice()
  return 'granted'
}

// On app start: refresh the token silently if permission was already given.
export async function refreshNotifications() {
  try {
    if ((await notificationState()) === 'granted') await registerDevice()
  } catch (err) {
    console.warn('Notification refresh failed', err)
  }
}

// Ask the worker to tell everyone the new workshop status. Never blocks the UI.
export function announceWorkshopChange() {
  if (!WORKER_URL) return
  callWorker('/notify').catch((err) => console.warn('Notify failed', err))
}

function localStorageGet(k) {
  try { return localStorage.getItem(k) } catch { return null }
}
function localStorageSet(k, v) {
  try { localStorage.setItem(k, v) } catch { /* ignore */ }
}
