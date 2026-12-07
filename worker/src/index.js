// TUR Pitlane Cloudflare Worker (free plan)
//
//  POST /subscribe { token }          register this device: workshop + its domain + personal notifications
//  POST /notify                       tell everyone the current workshop status
//  POST /notify-task { taskId }       notify the right people about a new / changed task
//  POST /unsubscribe-user { uid }     (admins) stop all notifications to a removed member's devices
//  POST /sync-attendance { month? }   rebuild that month's tab in the attendance Google Sheet
//  daily cron                         trim workshop log + notification feed, re-sync the attendance sheet
//
// Secrets / vars (see wrangler.toml):
//  SERVICE_ACCOUNT   Firebase service-account JSON (secret, set with `wrangler secret put`)
//  PROJECT_ID        Firebase project id
//  ALLOWED_ORIGINS   comma-separated origins allowed to call this worker
//  APP_URL           link opened when a notification is tapped
//  OWNER_EMAIL       the app owner, always an admin (secret)
//  SHEET_ID          Google Sheet id for attendance (secret); the sheet is shared with the service account

// FCM topics: "workshop" (everyone), "domain-<Domain>", "user-<uid>".
const TOPIC = 'workshop'
const DOMAIN_TOPICS = ['Powertrain', 'Suspension', 'Steering', 'Frames', 'Brakes'].map((d) => `domain-${d}`)
const LOG_RETENTION_DAYS = 30
const FEED_RETENTION_DAYS = 30
const NOTIFY_WINDOW_MS = 2 * 60 * 1000
const MAX_ASSIGNEE_PUSHES = 10

export default {
  async fetch(request, env) {
    const cors = corsHeaders(request, env)
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors })

    try {
      const url = new URL(request.url)
      if (request.method !== 'POST') return json({ error: 'not found' }, 404, cors)

      const user = await verifyIdToken(request, env)
      const routes = {
        '/subscribe': subscribe,
        '/notify': (_req, e, u) => notify(e, u),
        '/notify-task': notifyTask,
        '/unsubscribe-user': unsubscribeUser,
        '/sync-attendance': syncAttendance,
      }
      const handler = routes[url.pathname]
      if (!handler) return json({ error: 'not found' }, 404, cors)
      return json(await handler(request, env, user), 200, cors)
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

async function memberProfile(env, user) {
  const profile = await firestoreGet(env, `users/${user.uid}`)
  if (!profile) throw httpError(403, 'not a member')
  return { ...profile, isAdmin: profile.isAdmin === true || user.email === env.OWNER_EMAIL }
}

async function subscribe(request, env, user) {
  const { token } = await request.json().catch(() => ({}))
  if (typeof token !== 'string' || token.length < 20 || token.length > 4096) throw httpError(400, 'bad token')

  const profile = await memberProfile(env, user)
  const deviceId = await sha256Hex(token)
  const previous = await firestoreGet(env, `devices/${deviceId}`)

  // Moved domain (or the device changed hands): drop the old domain / personal topics.
  if (previous && previous.domain && previous.domain !== profile.domain) {
    await topicMembership(env, 'batchRemove', `domain-${previous.domain}`, [token])
  }
  if (previous && previous.uid && previous.uid !== user.uid) {
    await topicMembership(env, 'batchRemove', `user-${previous.uid}`, [token])
  }
  for (const topic of [TOPIC, `domain-${profile.domain}`, `user-${user.uid}`]) {
    await topicMembership(env, 'batchAdd', topic, [token])
  }
  await firestorePatch(env, `devices/${deviceId}`, {
    uid: { stringValue: user.uid },
    domain: { stringValue: profile.domain },
    token: { stringValue: token },
    updatedAt: { timestampValue: new Date().toISOString() },
  })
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
  const body = `${status.open ? 'Unlocked' : 'Locked'} by ${status.updatedByName}`

  await sendPush(env, { topic: TOPIC }, { title, body, tag: 'workshop', url: env.APP_URL || '/' })
  await addFeed(env, { type: 'workshop', title, body, all: true, byName: status.updatedByName })

  // Remember which change we announced so retries don't double-notify.
  await firestorePatch(env, 'workshop/status', { notifiedFor: { stringValue: status.updatedAt } })
  return { ok: true }
}

// Who hears about a task:
//  - Interdomain, High or Safety Critical → everyone in the tagged domains
//  - assignees (except whoever made the change) → always
async function notifyTask(request, env, user) {
  const { taskId } = await request.json().catch(() => ({}))
  if (typeof taskId !== 'string' || !/^[A-Za-z0-9]{1,40}$/.test(taskId)) throw httpError(400, 'bad task id')

  const profile = await memberProfile(env, user)
  const task = await firestoreGet(env, `tasks/${taskId}`)
  if (!task) throw httpError(404, 'no task')
  if (task.createdByUid !== user.uid && !profile.isAdmin) throw httpError(403, 'not allowed')
  if (task.done) return { ok: true, skipped: 'done' }

  const domains = Array.isArray(task.domains) ? task.domains : []
  const assignees = (Array.isArray(task.assigneeIds) ? task.assigneeIds : []).filter((id) => id !== user.uid)
  const urgent = task.priority === 'critical' || task.priority === 'high'
  const toDomains = task.interdomain || urgent ? domains.filter((d) => DOMAIN_TOPICS.includes(`domain-${d}`)) : []

  // Only notify again if who-should-know changed (edits to the text alone stay quiet).
  const signature = [task.priority, domains.join('+'), assignees.join('+')].join('|')
  if (task.notifiedSig === signature) return { ok: true, skipped: 'already sent' }

  const title = task.priority === 'critical' ? '⚠️ Safety Critical task'
    : task.interdomain ? '🔗 Interdomain task: please acknowledge'
      : task.priority === 'high' ? '❗ High priority task'
        : '📋 Task assigned to you'
  const body = `${task.title}${domains.length ? ` · ${domains.join(', ')}` : ''}`
  const data = { title, body, tag: `task-${taskId}`, url: `${env.APP_URL || '/'}#/tasks` }

  if (toDomains.length) {
    await sendPush(env, { condition: toDomains.map((d) => `'domain-${d}' in topics`).join(' || ') }, data)
  }
  const targets = assignees.slice(0, MAX_ASSIGNEE_PUSHES)
  for (let i = 0; i < targets.length; i += 5) {
    const chunk = targets.slice(i, i + 5)
    await sendPush(env, { condition: chunk.map((id) => `'user-${id}' in topics`).join(' || ') }, data)
  }
  if (toDomains.length || targets.length) {
    await addFeed(env, { type: 'task', title, body, domains: toDomains, userIds: targets, taskId, byName: profile.name })
  }

  await firestorePatch(env, `tasks/${taskId}`, { notifiedSig: { stringValue: signature } })
  return { ok: true }
}

async function unsubscribeUser(request, env, user) {
  const { uid } = await request.json().catch(() => ({}))
  if (typeof uid !== 'string' || !/^[A-Za-z0-9]{1,128}$/.test(uid)) throw httpError(400, 'bad uid')
  const profile = await memberProfile(env, user)
  if (!profile.isAdmin) throw httpError(403, 'admins only')

  const devices = await firestoreQueryEq(env, 'devices', 'uid', uid)
  const tokens = devices.map((d) => d.token).filter(Boolean)
  if (tokens.length) {
    for (const topic of [TOPIC, ...DOMAIN_TOPICS, `user-${uid}`]) {
      await topicMembership(env, 'batchRemove', topic, tokens)
    }
  }
  await firestoreDeleteAll(env, devices.map((d) => d.__name))
  return { ok: true, devices: devices.length }
}

// ---------------------------------------------------------------- push helpers

async function topicMembership(env, action, topic, tokens) {
  const res = await fetch(`https://iid.googleapis.com/iid/v1:${action}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${await accessToken(env)}`,
      'Content-Type': 'application/json',
      access_token_auth: 'true',
    },
    body: JSON.stringify({ to: `/topics/${topic}`, registration_tokens: tokens }),
  })
  if (!res.ok) throw new Error(`topic ${action} ${topic} failed: ${res.status} ${await res.text()}`)
}

async function sendPush(env, target, data) {
  const res = await fetch(`https://fcm.googleapis.com/v1/projects/${env.PROJECT_ID}/messages:send`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${await accessToken(env)}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      message: { ...target, webpush: { headers: { Urgency: 'high', TTL: '3600' }, data } },
    }),
  })
  if (!res.ok) throw new Error(`FCM send failed: ${res.status} ${await res.text()}`)
}

// In-app notification list (the bell). Readable by members, written only here.
async function addFeed(env, { type, title, body, all = false, domains = [], userIds = [], taskId = '', byName = '' }) {
  const strs = (list) => ({ arrayValue: { values: list.map((v) => ({ stringValue: v })) } })
  const res = await fetch(`${docsBase(env)}/feed`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${await accessToken(env)}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      fields: {
        type: { stringValue: type },
        title: { stringValue: title },
        body: { stringValue: body },
        all: { booleanValue: all },
        domains: strs(domains),
        userIds: strs(userIds),
        taskId: { stringValue: taskId },
        byName: { stringValue: byName || '' },
        at: { timestampValue: new Date().toISOString() },
      },
    }),
  })
  if (!res.ok) throw new Error(`feed write failed: ${res.status} ${await res.text()}`)
}

async function sha256Hex(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('')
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
  // Completed tasks are kept (the build tracker counts them); only the workshop log and feed are trimmed.
  const day = 24 * 60 * 60 * 1000
  const logCutoff = new Date(Date.now() - LOG_RETENTION_DAYS * day).toISOString()
  const feedCutoff = new Date(Date.now() - FEED_RETENTION_DAYS * day).toISOString()
  const oldLogs = await firestoreQueryNames(env, 'workshopLog', 'at', logCutoff)
  const oldFeed = await firestoreQueryNames(env, 'feed', 'at', feedCutoff)
  await firestoreDeleteAll(env, [...oldLogs, ...oldFeed])
  console.log(`cleanup: removed ${oldLogs.length} log entries, ${oldFeed.length} feed items`)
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

// Docs where field == value (string), with their full resource name in __name.
async function firestoreQueryEq(env, collection, field, value) {
  const res = await fetch(`${docsBase(env)}:runQuery`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${await accessToken(env)}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      structuredQuery: {
        from: [{ collectionId: collection }],
        where: { fieldFilter: { field: { fieldPath: field }, op: 'EQUAL', value: { stringValue: value } } },
        limit: 100,
      },
    }),
  })
  if (!res.ok) throw new Error(`firestore query ${collection}: ${res.status} ${await res.text()}`)
  return (await res.json()).filter((r) => r.document)
    .map((r) => ({ __name: r.document.name, ...fromFields(r.document.fields || {}) }))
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

function fromValue(v) {
  if ('stringValue' in v) return v.stringValue
  if ('booleanValue' in v) return v.booleanValue
  if ('timestampValue' in v) return v.timestampValue
  if ('integerValue' in v) return Number(v.integerValue)
  if ('doubleValue' in v) return v.doubleValue
  if ('nullValue' in v) return null
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(fromValue)
  if ('mapValue' in v) return fromFields(v.mapValue.fields || {})
  return undefined
}

function fromFields(fields) {
  const out = {}
  for (const [k, v] of Object.entries(fields)) out[k] = fromValue(v)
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
