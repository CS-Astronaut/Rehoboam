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

export function isHabitHit(
  value: boolean | number | undefined,
  type: HabitType,
  target = 1,
): boolean {
  if (!value) return false
  return type === 'boolean' ? Boolean(value) : Number(value) >= target
}

export function isHabitDoneOn(
  habit: Habit,
  completions: Completions | undefined,
  dateKey: string,
): boolean {
  return isHabitHit(completions?.[dateKey], habit.type, habit.target ?? 1)
}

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
  if (!isHabitHit(completions[t], type, target)) d.setDate(d.getDate() - 1)
  
  while (true) {
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    if (!isHabitHit(completions[key], type, target)) break
    count++
    d.setDate(d.getDate() - 1)
  }
  return count
}

/** Best streak ever (longest run of consecutive calendar days completed) */
export function bestStreak(completions: Completions, type: HabitType, target = 1): number {
  const hitDays = Array.from(
    new Set(
      Object.entries(completions)
        .filter(([, val]) => isHabitHit(val, type, target))
        .map(([dateStr]) => {
          const [y, m, d] = dateStr.split('-').map(Number)
          return Math.round(Date.UTC(y, m - 1, d) / 86400000)
        }),
    ),
  ).sort((a, b) => a - b)

  if (hitDays.length === 0) return 0

  let maxStreak = 0
  let currentRun = 0
  let prevDay: number | null = null

  for (const day of hitDays) {
    if (prevDay !== null && day === prevDay + 1) {
      currentRun++
    } else {
      currentRun = 1
    }
    if (currentRun > maxStreak) {
      maxStreak = currentRun
    }
    prevDay = day
  }

  return maxStreak
}

/** Total completions ever */
export function totalDone(completions: Completions, type: HabitType, target = 1): number {
  return Object.values(completions).filter((v) => isHabitHit(v, type, target)).length
}
