// Public Firebase web config — safe to ship in the app.
export const firebaseConfig = {
  apiKey: 'AIzaSyAQnOzM9AsCh9usFVNDTwEf-pu611g5CO4',
  authDomain: 'tur-pitlane.firebaseapp.com',
  projectId: 'tur-pitlane',
  storageBucket: 'tur-pitlane.firebasestorage.app',
  messagingSenderId: '83631604596',
  appId: '1:83631604596:web:576fa3fcee1195248b6221',
}

// Public Web Push (VAPID) key from Firebase → Cloud Messaging.
export const VAPID_KEY =
  'BJwU5BGhaXMqS7Fb0OnZ1p814eTASWX2ch9yUTMnY1SlfVvCP9rMcm1oSZIS2wXL9myduIJCqAPNPUHg0_M8tdE'

// Cloudflare Worker that sends notifications. Set in .env.local after deploying the worker.
export const WORKER_URL = (import.meta.env.VITE_WORKER_URL || '').replace(/\/$/, '')

// The owner account (always admin). Set VITE_OWNER_EMAIL in .env.local; it also fills in firestore.rules.
export const OWNER_EMAIL = (import.meta.env.VITE_OWNER_EMAIL || '').trim()

export const DOMAINS = ['Powertrain', 'Suspension', 'Steering', 'Frames', 'Brakes']

// Checklist tasks can also be for every domain. Must match tasks rules in firestore.rules.
export const ALL_DOMAINS = 'All domains'
