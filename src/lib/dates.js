// Local calendar date as YYYY-MM-DD.
export function todayStr(d = new Date()) {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

export function fmtTime(ts) {
  const d = ts?.toDate?.()
  if (!d) return 'just now'
  return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
}

export function fmtDateTime(ts) {
  const d = ts?.toDate?.()
  if (!d) return 'just now'
  const sameDay = todayStr(d) === todayStr()
  const time = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
  if (sameDay) return `Today, ${time}`
  return `${d.toLocaleDateString([], { day: 'numeric', month: 'short' })}, ${time}`
}
