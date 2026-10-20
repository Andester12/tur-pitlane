// TUR Pitlane Cloudflare Worker (free plan)
//
//  POST /subscribe  { token }   subscribe a device to workshop notifications
//  POST /notify                  tell everyone the current workshop status
//  POST /sync-attendance { month? }  rebuild that month's tab in the attendance Google Sheet
//  daily cron                    delete old workshop log entries + completed tasks, re-sync the sheet
//
// Secrets / vars (see wrangler.toml):
//  SERVICE_ACCOUNT   Firebase service-account JSON (secret, set with `wrangler secret put`)
//  PROJECT_ID        Firebase project id
//  ALLOWED_ORIGINS   comma-separated origins allowed to call this worker
//  APP_URL           link opened when a notification is tapped
//  OWNER_EMAIL       the app owner (always an admin)
//  SHEET_ID          Google Sheet id for attendance (secret); the sheet is shared with the service account

const TOPIC = 'workshop'
const LOG_RETENTION_DAYS = 30
const DONE_TASK_RETENTION_DAYS = 7
const NOTIFY_WINDOW_MS = 2 * 60 * 1000

export default {
  async fetch(request, env) {
    const cors = corsHeaders(request, env)
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors })

    try {
      const url = new URL(request.url)
      if (request.method !== 'POST') return json({ error: 'not found' }, 404, cors)

      const user = await verifyIdToken(request, env)
      if (url.pathname === '/subscribe') return json(await subscribe(request, env, user), 200, cors)
      if (url.pathname === '/notify') return json(await notify(env, user), 200, cors)
      if (url.pathname === '/sync-attendance') return json(await syncAttendance(request, env, user), 200, cors)
      return json({ error: 'not found' }, 404, cors)
    } catch (err) {
      const status = err.status || 500
      if (status === 500) console.error(err)
      return json({ error: err.message }, status, cors)
    }
  },

  async scheduled(_event, env, ctx) {
    ctx.waitUntil(cleanup(env))
    if (env.SHEET_ID) {
      const now = new Date()
      const months = [monthOf(now)]
      // Early in the month, also finalise last month's tab.
      if (now.getUTCDate() <= 2) months.push(monthOf(new Date(now.getTime() - 3 * 86400000)))
      ctx.waitUntil((async () => {
        for (const m of months) await writeAttendanceTab(env, m)
      })().catch((err) => console.error('sheet sync failed', err)))
    }
  },
}

// ---------------------------------------------------------------- handlers

async function subscribe(request, env, user) {
  const { token } = await request.json().catch(() => ({}))
  if (typeof token !== 'string' || token.length < 20 || token.length > 4096) throw httpError(400, 'bad token')

  // Only team members (people with a profile) can subscribe.
  const profile = await firestoreGet(env, `users/${user.uid}`)
  if (!profile) throw httpError(403, 'not a member')

  const access = await accessToken(env)
  const res = await fetch('https://iid.googleapis.com/iid/v1:batchAdd', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${access}`,
      'Content-Type': 'application/json',
      access_token_auth: 'true',
    },
    body: JSON.stringify({ to: `/topics/${TOPIC}`, registration_tokens: [token] }),
  })
  if (!res.ok) throw new Error(`topic subscribe failed: ${res.status} ${await res.text()}`)
  return { ok: true }
}

async function notify(env, user) {
  const status = await firestoreGet(env, 'workshop/status')
  if (!status) throw httpError(409, 'no status')

  // The message is built from the database, never from the request,
  // and only the person who just changed the status can trigger it.
  const updatedAt = Date.parse(status.updatedAt)
  if (status.updatedByUid !== user.uid) throw httpError(403, 'not the latest editor')
  if (Date.now() - updatedAt > NOTIFY_WINDOW_MS) throw httpError(409, 'status change too old')
  if (status.notifiedFor === status.updatedAt) return { ok: true, skipped: 'already sent' }

  const title = status.open ? '🟢 Workshop is OPEN' : '🔴 Workshop is CLOSED'
  const body = `${status.open ? 'Opened' : 'Closed'} by ${status.updatedByName}`

  const access = await accessToken(env)
  const res = await fetch(`https://fcm.googleapis.com/v1/projects/${env.PROJECT_ID}/messages:send`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${access}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      message: {
        topic: TOPIC,
        webpush: {
          headers: { Urgency: 'high', TTL: '3600' },
          data: { title, body, tag: 'workshop', url: env.APP_URL || '/' },
        },
      },
    }),
  })
  if (!res.ok) throw new Error(`FCM send failed: ${res.status} ${await res.text()}`)

  // Remember which change we announced so retries don't double-notify.
  await firestorePatch(env, 'workshop/status', { notifiedFor: { stringValue: status.updatedAt } })
  return { ok: true }
}

async function syncAttendance(request, env, user) {
  if (!env.SHEET_ID) throw httpError(501, 'attendance sheet not configured')
  const profile = await firestoreGet(env, `users/${user.uid}`)
  if (!profile) throw httpError(403, 'not a member')

  const body = await request.json().catch(() => ({}))
  const month = typeof body.month === 'string' && /^\d{4}-\d{2}$/.test(body.month) ? body.month : monthOf(new Date())
  const result = await writeAttendanceTab(env, month)

  const isAdmin = profile.isAdmin === true || user.email === env.OWNER_EMAIL
  return isAdmin ? result : { ok: true }
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const DOMAIN_ORDER = ['Powertrain', 'Suspension', 'Steering', 'Frames', 'Brakes']

function monthOf(d) {
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`
}

// Rewrites one month's tab: a row per member, a column per workshop day, "P" = present.
async function writeAttendanceTab(env, month) {
  const [y, m] = month.split('-').map(Number)
  const tab = `${MONTHS[m - 1]} ${y}`
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate()

  const users = (await firestoreList(env, 'users'))
    .sort((a, b) => DOMAIN_ORDER.indexOf(a.domain) - DOMAIN_ORDER.indexOf(b.domain)
      || String(a.name).localeCompare(String(b.name)))
  const records = await firestoreQueryFields(env, 'attendance', 'date', `${month}-01`, `${month}-${lastDay}`, ['uid', 'date'])

  const present = new Set(records.map((r) => `${r.date}_${r.uid}`))
  const days = [...new Set(records.map((r) => r.date))].sort()

  const rows = [
    [`TUR Pitlane attendance: ${tab}`, `${days.length} workshop days`, `Updated ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC`],
    ['Name', 'Domain', 'Days present', '%', ...days.map((d) => `${d.slice(8)} ${MONTHS[m - 1]}`)],
  ]
  for (const u of users) {
    const marks = days.map((d) => (present.has(`${d}_${u.id}`) ? 'P' : ''))
    const count = marks.filter(Boolean).length
    rows.push([u.name, u.domain, count, days.length ? `${Math.round((count / days.length) * 100)}%` : '0%', ...marks])
  }
  rows.push(['Present that day', '', '', '', ...days.map((d) => users.filter((u) => present.has(`${d}_${u.id}`)).length)])

  // Pad with blanks so leftovers from a previous, larger write are wiped in the same request.
  const width = 4 + 31
  const height = rows.length + 25
  const grid = Array.from({ length: height }, (_, i) =>
    Array.from({ length: width }, (_, j) => (rows[i] && rows[i][j] !== undefined ? rows[i][j] : '')))

  await sheetsWrite(env, tab, grid)
  await firestorePatch(env, 'config/attendanceSheet', {
    url: { stringValue: `https://docs.google.com/spreadsheets/d/${env.SHEET_ID}/edit` },
    syncedAt: { timestampValue: new Date().toISOString() },
    month: { stringValue: month },
  })
  return { ok: true, tab, days: days.length, members: users.length }
}

// ---------------------------------------------------------------- Google Sheets

async function sheetsWrite(env, tab, values) {
  const base = `https://sheets.googleapis.com/v4/spreadsheets/${env.SHEET_ID}`
  const range = encodeURIComponent(`'${tab}'!A1`)
  const token = await accessToken(env)
  const put = () => fetch(`${base}/values/${range}?valueInputOption=RAW`, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ values }),
  })
  let res = await put()
  if (res.status === 400 && /parse range/i.test(await res.clone().text())) {
    // First write for this month: create the tab with the header rows and name column frozen.
    const add = await fetch(`${base}:batchUpdate`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        requests: [{ addSheet: { properties: { title: tab, index: 0, gridProperties: { frozenRowCount: 2, frozenColumnCount: 1 } } } }],
      }),
    })
    if (!add.ok) throw new Error(`sheet add tab failed: ${add.status} ${await add.text()}`)
    res = await put()
  }
  if (!res.ok) throw new Error(`sheet write failed: ${res.status} ${await res.text()}`)
}

async function cleanup(env) {
  const day = 24 * 60 * 60 * 1000
  const logCutoff = new Date(Date.now() - LOG_RETENTION_DAYS * day).toISOString()
  const taskCutoff = new Date(Date.now() - DONE_TASK_RETENTION_DAYS * day).toISOString()

  const oldLogs = await firestoreQueryNames(env, 'workshopLog', 'at', logCutoff)
  // doneAt is only a timestamp on completed tasks (null otherwise), so this only matches finished tasks.
  const oldTasks = await firestoreQueryNames(env, 'tasks', 'doneAt', taskCutoff)
  await firestoreDeleteAll(env, [...oldLogs, ...oldTasks])
  console.log(`cleanup: removed ${oldLogs.length} log entries, ${oldTasks.length} completed tasks`)
}

// ---------------------------------------------------------------- Firebase ID token check

let jwksCache = { keys: null, expires: 0 }

async function verifyIdToken(request, env) {
  const auth = request.headers.get('Authorization') || ''
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : ''
  const parts = token.split('.')
  if (parts.length !== 3) throw httpError(401, 'missing token')

  const header = JSON.parse(b64urlDecodeText(parts[0]))
  const payload = JSON.parse(b64urlDecodeText(parts[1]))
  if (header.alg !== 'RS256') throw httpError(401, 'bad token')

  const now = Math.floor(Date.now() / 1000)
  if (payload.aud !== env.PROJECT_ID
      || payload.iss !== `https://securetoken.google.com/${env.PROJECT_ID}`
      || !payload.sub
      || payload.exp < now
      || payload.iat > now + 300) {
    throw httpError(401, 'invalid token')
  }

  if (!jwksCache.keys || Date.now() > jwksCache.expires) {
    const res = await fetch('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com')
    const maxAge = Number((res.headers.get('Cache-Control') || '').match(/max-age=(\d+)/)?.[1] || 3600)
    jwksCache = { keys: (await res.json()).keys, expires: Date.now() + maxAge * 1000 }
  }
  const jwk = jwksCache.keys.find((k) => k.kid === header.kid)
  if (!jwk) throw httpError(401, 'unknown key')

  const key = await crypto.subtle.importKey(
    'jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify'],
  )
  const ok = await crypto.subtle.verify(
    'RSASSA-PKCS1-v1_5', key, b64urlDecode(parts[2]), new TextEncoder().encode(`${parts[0]}.${parts[1]}`),
  )
  if (!ok) throw httpError(401, 'bad signature')
  return { uid: payload.sub, email: payload.email }
}

// ---------------------------------------------------------------- Google service-account auth

let accessCache = { token: null, expires: 0 }

async function accessToken(env) {
  if (accessCache.token && Date.now() < accessCache.expires) return accessCache.token

  const sa = JSON.parse(env.SERVICE_ACCOUNT)
  const now = Math.floor(Date.now() / 1000)
  const header = b64urlEncodeText(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))
  const claims = b64urlEncodeText(JSON.stringify({
    iss: sa.client_email,
    scope: [
      'https://www.googleapis.com/auth/datastore',
      'https://www.googleapis.com/auth/firebase.messaging',
      'https://www.googleapis.com/auth/cloud-platform',
      'https://www.googleapis.com/auth/spreadsheets',
    ].join(' '),
    aud: 'https://oauth2.googleapis.com/token',
    iat: now,
    exp: now + 3600,
  }))

  const pem = sa.private_key.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '')
  const key = await crypto.subtle.importKey(
    'pkcs8', b64Decode(pem), { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign'],
  )
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(`${header}.${claims}`))
  const assertion = `${header}.${claims}.${b64urlEncode(new Uint8Array(sig))}`

  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }),
  })
  if (!res.ok) throw new Error(`token exchange failed: ${res.status} ${await res.text()}`)
  const data = await res.json()
  accessCache = { token: data.access_token, expires: Date.now() + (data.expires_in - 120) * 1000 }
  return accessCache.token
}

// ---------------------------------------------------------------- Firestore REST helpers

const docsBase = (env) => `https://firestore.googleapis.com/v1/projects/${env.PROJECT_ID}/databases/(default)/documents`

async function firestoreGet(env, path) {
  const res = await fetch(`${docsBase(env)}/${path}`, {
    headers: { Authorization: `Bearer ${await accessToken(env)}` },
  })
  if (res.status === 404) return null
  if (!res.ok) throw new Error(`firestore get ${path}: ${res.status} ${await res.text()}`)
  return fromFields((await res.json()).fields || {})
}

async function firestorePatch(env, path, fields) {
  const mask = Object.keys(fields).map((f) => `updateMask.fieldPaths=${encodeURIComponent(f)}`).join('&')
  const res = await fetch(`${docsBase(env)}/${path}?${mask}`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${await accessToken(env)}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ fields }),
  })
  if (!res.ok) throw new Error(`firestore patch ${path}: ${res.status} ${await res.text()}`)
}

// Names of docs in `collection` whose timestamp `field` is before `beforeIso`.
async function firestoreQueryNames(env, collection, field, beforeIso) {
  const res = await fetch(`${docsBase(env)}:runQuery`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${await accessToken(env)}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      structuredQuery: {
        from: [{ collectionId: collection }],
        where: { fieldFilter: { field: { fieldPath: field }, op: 'LESS_THAN', value: { timestampValue: beforeIso } } },
        select: { fields: [{ fieldPath: '__name__' }] },
        limit: 450,
      },
    }),
  })
  if (!res.ok) throw new Error(`firestore query ${collection}: ${res.status} ${await res.text()}`)
  return (await res.json()).filter((r) => r.document).map((r) => r.document.name)
}

// All docs in a collection, as plain objects with an `id`.
async function firestoreList(env, collection) {
  const out = []
  let pageToken = ''
  do {
    const res = await fetch(`${docsBase(env)}/${collection}?pageSize=300${pageToken ? `&pageToken=${pageToken}` : ''}`, {
      headers: { Authorization: `Bearer ${await accessToken(env)}` },
    })
    if (!res.ok) throw new Error(`firestore list ${collection}: ${res.status} ${await res.text()}`)
    const data = await res.json()
    for (const d of data.documents || []) out.push({ id: d.name.split('/').pop(), ...fromFields(d.fields || {}) })
    pageToken = data.nextPageToken ? encodeURIComponent(data.nextPageToken) : ''
  } while (pageToken)
  return out
}

// Docs where from <= field <= to (string field), returning only the given fields.
async function firestoreQueryFields(env, collection, field, from, to, fields) {
  const range = (op, v) => ({ fieldFilter: { field: { fieldPath: field }, op, value: { stringValue: v } } })
  const res = await fetch(`${docsBase(env)}:runQuery`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${await accessToken(env)}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      structuredQuery: {
        from: [{ collectionId: collection }],
        where: { compositeFilter: { op: 'AND', filters: [range('GREATER_THAN_OR_EQUAL', from), range('LESS_THAN_OR_EQUAL', to)] } },
        select: { fields: fields.map((f) => ({ fieldPath: f })) },
      },
    }),
  })
  if (!res.ok) throw new Error(`firestore query ${collection}: ${res.status} ${await res.text()}`)
  return (await res.json()).filter((r) => r.document).map((r) => fromFields(r.document.fields || {}))
}

async function firestoreDeleteAll(env, names) {
  for (let i = 0; i < names.length; i += 450) {
    const res = await fetch(`${docsBase(env)}:commit`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${await accessToken(env)}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ writes: names.slice(i, i + 450).map((name) => ({ delete: name })) }),
    })
    if (!res.ok) throw new Error(`firestore delete: ${res.status} ${await res.text()}`)
  }
}

function fromFields(fields) {
  const out = {}
  for (const [k, v] of Object.entries(fields)) {
    if ('stringValue' in v) out[k] = v.stringValue
    else if ('booleanValue' in v) out[k] = v.booleanValue
    else if ('timestampValue' in v) out[k] = v.timestampValue
    else if ('integerValue' in v) out[k] = Number(v.integerValue)
    else if ('doubleValue' in v) out[k] = v.doubleValue
    else if ('nullValue' in v) out[k] = null
  }
  return out
}

// ---------------------------------------------------------------- utils

function corsHeaders(request, env) {
  const origin = request.headers.get('Origin') || ''
  const allowed = (env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim())
  return {
    'Access-Control-Allow-Origin': allowed.includes(origin) ? origin : allowed[0] || '',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  }
}

function json(data, status, headers) {
  return new Response(JSON.stringify(data), { status, headers: { ...headers, 'Content-Type': 'application/json' } })
}

function httpError(status, message) {
  return Object.assign(new Error(message), { status })
}

function b64Decode(s) {
  return Uint8Array.from(atob(s), (c) => c.charCodeAt(0))
}
function b64urlDecode(s) {
  s = s.replace(/-/g, '+').replace(/_/g, '/')
  return b64Decode(s + '='.repeat((4 - (s.length % 4)) % 4))
}
function b64urlDecodeText(s) {
  return new TextDecoder().decode(b64urlDecode(s))
}
function b64urlEncode(bytes) {
  let bin = ''
  for (const b of bytes) bin += String.fromCharCode(b)
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}
function b64urlEncodeText(s) {
  return b64urlEncode(new TextEncoder().encode(s))
}
