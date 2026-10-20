import { useEffect, useState } from 'react'
import { collection, getCountFromServer, query, where } from 'firebase/firestore'
import { db } from '../firebase'
import { DOMAINS } from '../config'

const CACHE_KEY = 'pitlane.buildProgress'

function readCache() {
  try { return JSON.parse(localStorage.getItem(CACHE_KEY)) } catch { return null }
}

// completed ÷ total tasks, overall and per domain. Uses server-side counts, so it stays
// cheap however many tasks pile up. `version` changes whenever the task list changes.
export function useBuildProgress(version) {
  const [progress, setProgress] = useState(readCache)
  useEffect(() => {
    const t = setTimeout(async () => {
      try {
        const tasks = collection(db, 'tasks')
        const count = async (q) => (await getCountFromServer(q)).data().count
        const [total, done, ...perDomain] = await Promise.all([
          count(query(tasks)),
          count(query(tasks, where('done', '==', true))),
          ...DOMAINS.flatMap((d) => [
            count(query(tasks, where('domains', 'array-contains', d))),
            count(query(tasks, where('domains', 'array-contains', d), where('done', '==', true))),
          ]),
        ])
        const domains = Object.fromEntries(DOMAINS.map((d, i) => [d, { total: perDomain[i * 2], done: perDomain[i * 2 + 1] }]))
        const next = { total, done, domains }
        setProgress(next)
        try { localStorage.setItem(CACHE_KEY, JSON.stringify(next)) } catch { /* ignore */ }
      } catch (err) {
        console.warn('Build progress unavailable', err)
      }
    }, 600)
    return () => clearTimeout(t)
  }, [version])
  return progress
}

const pct = (done, total) => (total ? Math.round((done / total) * 100) : 0)

export default function CarTracker({ version }) {
  const progress = useBuildProgress(version)
  const p = progress ? pct(progress.done, progress.total) : 0

  return (
    <section className="card tracker span-all">
      <div className="tracker-main">
        <div className="tracker-head">
          <div className="eyebrow">Build progress</div>
          <div className="tracker-pct">{progress ? `${p}%` : '—'}</div>
          <div className="muted small">
            {progress ? `${progress.done} of ${progress.total} tasks complete` : 'Calculating…'}
          </div>
        </div>
        <Car level={p} />
      </div>
      <div className="meters">
        {DOMAINS.map((d) => {
          const v = progress?.domains?.[d]
          return <Ring key={d} label={d} value={v ? pct(v.done, v.total) : 0} sub={v ? `${v.done}/${v.total}` : '–'} />
        })}
      </div>
    </section>
  )
}

// Side view of a Formula Student car that fills with red like a fluid gauge.
export function Car({ level }) {
  // Fills from the rear wing (x=28) to the front wing (x=632).
  const edge = level <= 0 ? 0 : 28 + (level / 100) * 604
  return (
    <svg className="car" viewBox="0 0 640 215" role="img" aria-label={`Car ${level}% built`}>
      <defs>
        <clipPath id="car-clip">
          <CarShape />
        </clipPath>
        <linearGradient id="car-fluid" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#9e0400" />
          <stop offset="1" stopColor="#ff3b30" />
        </linearGradient>
      </defs>

      <line x1="10" y1="203" x2="630" y2="203" className="car-ground" />
      <g className="car-base"><CarShape /></g>
      <g clipPath="url(#car-clip)">
        <g className="car-fluid" style={{ transform: `translateX(${edge}px)` }}>
          <path className="car-wave" d={WAVE} fill="url(#car-fluid)" />
        </g>
      </g>
      <g className="car-outline"><CarShape /></g>
      <g className="car-details">
        <circle cx="150" cy="163" r="16" /><circle cx="505" cy="165" r="15" />
        <path d="M300 92 L360 98" /><path d="M210 128 L440 132" />
      </g>
    </svg>
  )
}

// Liquid block whose right edge is a vertical wave; it scrolls down to look like it's sloshing.
const WAVE = (() => {
  let d = 'M -700 -80 L 0 -80 Q 9 -70 0 -60'
  for (let y = -40; y <= 300; y += 20) d += ` T 0 ${y}`
  return `${d} L -700 300 Z`
})()

function CarShape() {
  return (
    <>
      {/* rear wing: endplate + elements */}
      <path d="M28 46 L100 40 L100 52 L28 60 Z" />
      <path d="M36 66 L100 60 L100 68 L36 74 Z" />
      <path d="M58 74 L72 74 L84 118 L70 120 Z" />
      {/* chassis, sidepod, cockpit, nose */}
      <path d="M70 150 L80 124 L120 116 L205 110 L246 98 L266 58 L282 56 L296 90 L330 92 L380 98 L470 118 L560 134 L606 146 L608 154 L560 158 L470 160 L380 162 L200 160 L110 158 Z" />
      {/* helmet */}
      <circle cx="303" cy="80" r="13" />
      {/* front wing */}
      <path d="M548 176 L630 172 L632 182 L546 186 Z" />
      <path d="M560 166 L566 176 L556 176 Z" />
      {/* wheels */}
      <circle cx="150" cy="163" r="40" />
      <circle cx="505" cy="165" r="38" />
    </>
  )
}

function Ring({ label, value, sub }) {
  const r = 26
  const c = 2 * Math.PI * r
  return (
    <div className="ring">
      <svg viewBox="0 0 64 64" width="64" height="64" aria-hidden="true">
        <circle cx="32" cy="32" r={r} className="ring-track" />
        <circle cx="32" cy="32" r={r} className="ring-value"
          strokeDasharray={c} strokeDashoffset={c * (1 - value / 100)} transform="rotate(-90 32 32)" />
        <text x="32" y="36" textAnchor="middle" className="ring-text">{value}%</text>
      </svg>
      <div className="ring-text-wrap">
        <div className="ring-label">{label}</div>
        <div className="ring-sub">{sub}</div>
      </div>
    </div>
  )
}
