// Habit tracker — utilities (data now lives in the backend DB)

export type HabitType = 'boolean' | 'quantity'

export interface Habit {
  id: string
  name: string
  type: HabitType
  unit?: string       // e.g. "glasses", "pages" — only for quantity
  target?: number     // target quantity per day
  color: string       // tailwind CSS var token, e.g. '--color-blue'
  createdAt: string   // ISO date string YYYY-MM-DD
}

// key: "YYYY-MM-DD", value: true | number
export type Completions = Record<string, boolean | number>

const COLORS = [
  '--color-blue',
  '--color-green',
  '--color-purple',
  '--color-cyan',
  '--color-yellow',
  '--color-orange',
  '--color-red',
]

export function nextColor(habits: Habit[]): string {
  return COLORS[habits.length % COLORS.length]
}

export function today(): string {
  const d = new Date()
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

/** Current streak (consecutive days ending today or yesterday) */
export function streak(completions: Completions, type: HabitType, target = 1): number {
  const t = today()
  let count = 0
  // build date from parts to avoid timezone shift on parse
  const [y, m, day] = t.split('-').map(Number)
  const d = new Date(y, m - 1, day)
  
  // allow yesterday as the "current" day boundary
  const val = completions[t]
  const hitToday = type === 'boolean' ? !!val : (val as number) >= target
  if (!hitToday) d.setDate(d.getDate() - 1)
  
  while (true) {
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    const v = completions[key]
    const hit = type === 'boolean' ? !!v : (v as number) >= target
    if (!hit) break
    count++
    d.setDate(d.getDate() - 1)
  }
  return count
}

/** Total completions ever */
export function totalDone(completions: Completions, type: HabitType, target = 1): number {
  return Object.values(completions).filter((v) =>
    type === 'boolean' ? !!v : (v as number) >= target,
  ).length
}
