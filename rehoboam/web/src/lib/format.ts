const PALETTE = [
  '#7aa2f7', // blue
  '#e0af68', // amber
  '#f7768e', // rose
  '#73daca', // teal
  '#bb9af7', // violet
  '#9ece6a', // green
  '#ff9e64', // bright orange
  '#89ddff', // pale sky
]

// Stable, pairwise-distinct palette-slot assignment for groups. Permanent
// claims are made ONLY through syncGroupColors() seeded from the
// authoritative group list (order-independent, case-insensitive);
// groupColor() falls back to a temporary first-free slot for stragglers
// seen before any seeding landed.
const claimed = new Map<string, string>()
let claimCursor = 0

/** Groups are COLLATE NOCASE upstream — normalize keys accordingly. */
function normKey(name: string): string {
  return name.trim().toLowerCase()
}

/**
 * Seed canonical group→color claims from the full group list. Called with
 * /api/board's groups or the union surfaced by an analytics bundle, this
 * guarantees no two known groups share a swatch.
 */
export function syncGroupColors(names: readonly string[]): void {
  for (const raw of names) {
    const name = raw?.trim()
    if (!name || name === '(unmatched)') continue
    const key = normKey(name)
    if (!claimed.has(key)) {
      claimed.set(key, PALETTE[claimCursor++ % PALETTE.length])
    }
  }
}

export function groupColor(name: string): string {
  const owned = claimed.get(normKey(name))
  if (owned) return owned
  // straggler: deterministic temporary pick that avoids taken slots
  let hash = 0
  for (let i = 0; i < name.length; i++) {
    hash = (hash * 31 + name.charCodeAt(i)) | 0
  }
  const taken = new Set(claimed.values())
  for (let step = 0; step < PALETTE.length; step++) {
    const candidate = PALETTE[(Math.abs(hash) + step) % PALETTE.length]
    if (!taken.has(candidate)) return candidate
  }
  return PALETTE[Math.abs(hash) % PALETTE.length]
}

export function formatDuration(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  if (h === 0 && m === 0) return s > 0 ? `${s}s` : '0m'
  if (h === 0) return `${m}m`
  return `${h}h ${m}m`
}

/** Include minutes and seconds under 10m so narrow bars match their labels cleanly. */
export function formatShortDuration(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds))
  if (s === 0) return '0m'
  if (s < 600) {
    const m = Math.floor(s / 60)
    const sec = s % 60
    return `${m}m ${sec}s`
  }
  return formatDuration(s)
}

export function formatHoursMinutes(totalSeconds: number): string {
  const totalMinutes = Math.floor(Math.max(0, totalSeconds) / 60)
  const h = Math.floor(totalMinutes / 60)
  const m = totalMinutes % 60
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
}

export function formatClock(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = s % 60
  return [h, m, sec].map((v) => String(v).padStart(2, '0')).join(':')
}

export function formatDate(isoDate: string): string {
  const d = new Date(isoDate + 'T00:00:00')
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}

export function formatDateTime(sqliteTs: string): string {
  const d = new Date(sqliteTs.replace(' ', 'T') + (sqliteTs.endsWith('Z') ? '' : 'Z'))
  if (Number.isNaN(d.getTime())) return sqliteTs
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}

/** SQLite 'YYYY-MM-DD HH:MM:SS' (UTC) → local clock time 'HH:MM'. */
export function formatTime(sqliteTs: string): string {
  const d = new Date(sqliteTs.replace(' ', 'T') + 'Z')
  if (Number.isNaN(d.getTime())) return ''
  return d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })
}

/** Local calendar date key 'YYYY-MM-DD' for a SQLite timestamp. */
export function dayKeyOf(sqliteTs: string): string {
  const d = new Date(sqliteTs.replace(' ', 'T') + 'Z')
  if (Number.isNaN(d.getTime())) return sqliteTs.slice(0, 10)
  return dateToKey(d)
}

/** Local calendar date key 'YYYY-MM-DD' for a Date. */
export function dateToKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** Shift a local 'YYYY-MM-DD' key by n calendar days. */
export function shiftDayKey(key: string, days: number): string {
  const [y, m, d] = key.split('-').map(Number)
  return dateToKey(new Date(y, m - 1, d + days))
}

/** 'Today' / 'Yesterday' / locale date for a local 'YYYY-MM-DD' key. */
export function dayLabel(key: string): string {
  const today = new Date()
  const mk = (offsetDays: number) => {
    const d = new Date(today)
    d.setDate(d.getDate() - offsetDays)
    return dateToKey(d)
  }
  if (key === mk(0)) return 'Today'
  if (key === mk(1)) return 'Yesterday'
  const d = new Date(key + 'T00:00:00')
  if (Number.isNaN(d.getTime())) return key
  return d.toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  })
}
