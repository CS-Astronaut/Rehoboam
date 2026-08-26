const PALETTE = [
  '#7aa2f7', // blue
  '#bb9af7', // purple
  '#7dcfff', // cyan
  '#9ece6a', // green
  '#e0af68', // yellow
  '#f7768e', // red
  '#ff9e64', // orange
  '#73daca', // teal
]

/** Deterministic color for a group name. */
export function groupColor(name: string): string {
  let hash = 0
  for (let i = 0; i < name.length; i++) {
    hash = (hash * 31 + name.charCodeAt(i)) | 0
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
