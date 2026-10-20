import { collection, getDocs, query, where } from 'firebase/firestore'
import { db } from '../firebase'
import { DOMAINS } from '../config'

// Builds a compact attendance sheet: one row per member, one column per workshop day
// (only days where at least one person was present), "P" for present.
export async function buildAttendanceCsv(users, from, to) {
  const snap = await getDocs(query(
    collection(db, 'attendance'),
    where('date', '>=', from),
    where('date', '<=', to),
  ))
  const present = new Set()
  const dates = new Set()
  snap.docs.forEach((d) => {
    const { uid, date } = d.data()
    present.add(`${date}_${uid}`)
    dates.add(date)
  })
  const days = [...dates].sort()

  const members = [...users].sort((a, b) =>
    DOMAINS.indexOf(a.domain) - DOMAINS.indexOf(b.domain) || a.name.localeCompare(b.name))

  const short = (date) => {
    const [y, m, d] = date.split('-').map(Number)
    return new Date(y, m - 1, d).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' })
  }

  const rows = [
    [`TUR Pitlane attendance ${from} to ${to}`, `${days.length} workshop days`],
    ['Name', 'Domain', 'Days present', '%', ...days.map(short)],
  ]
  for (const u of members) {
    const marks = days.map((d) => (present.has(`${d}_${u.uid}`) ? 'P' : ''))
    const count = marks.filter(Boolean).length
    const pct = days.length ? Math.round((count / days.length) * 100) : 0
    rows.push([u.name, u.domain, count, `${pct}%`, ...marks])
  }
  rows.push(['Present that day', '', '', '', ...days.map((d) =>
    members.filter((u) => present.has(`${d}_${u.uid}`)).length)])

  const csv = rows.map((r) => r.map(cell).join(',')).join('\r\n')
  // BOM so Excel reads names with accents / non-English letters correctly.
  return { csv: `﻿${csv}`, days: days.length, members: members.length }
}

function cell(v) {
  const s = String(v ?? '')
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

// Phones: open the share sheet (save to Files / Drive / WhatsApp). Laptops: normal download.
export async function saveFile(text, filename) {
  const file = new File([text], filename, { type: 'text/csv' })
  if (navigator.canShare?.({ files: [file] }) && /android|iphone|ipad/i.test(navigator.userAgent)) {
    try {
      await navigator.share({ files: [file], title: filename })
      return
    } catch (err) {
      if (err.name === 'AbortError') return
    }
  }
  const url = URL.createObjectURL(file)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}
