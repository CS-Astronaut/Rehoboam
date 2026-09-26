// Habit tracker — localStorage storage layer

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

const HABITS_KEY = 'rh:habits'
const COMP_PREFIX = 'rh:comp:'

const COLORS = [
  '--color-blue',
  '--color-green',
  '--color-purple',
  '--color-cyan',
  '--color-yellow',
  '--color-orange',
  '--color-red',
]

function nextColor(habits: Habit[]): string {
  return COLORS[habits.length % COLORS.length]
}

export function loadHabits(): Habit[] {
  try {
    return JSON.parse(localStorage.getItem(HABITS_KEY) ?? '[]')
  } catch {
    return []
  }
}

export function saveHabits(habits: Habit[]): void {
  localStorage.setItem(HABITS_KEY, JSON.stringify(habits))
}

export function addHabit(
  name: string,
  type: HabitType,
  unit?: string,
  target?: number,
): Habit {
  const habits = loadHabits()
  const habit: Habit = {
    id: crypto.randomUUID(),
    name,
    type,
    unit: type === 'quantity' ? unit : undefined,
    target: type === 'quantity' ? target : undefined,
    color: nextColor(habits),
    createdAt: today(),
  }
  saveHabits([...habits, habit])
  return habit
}

export function deleteHabit(id: string): void {
  saveHabits(loadHabits().filter((h) => h.id !== id))
  localStorage.removeItem(COMP_PREFIX + id)
}

export function loadCompletions(habitId: string): Completions {
  try {
    return JSON.parse(localStorage.getItem(COMP_PREFIX + habitId) ?? '{}')
  } catch {
    return {}
  }
}

export function setCompletion(
  habitId: string,
  date: string,
  value: boolean | number,
): void {
  const c = loadCompletions(habitId)
  if (value === false || value === 0) {
    delete c[date]
  } else {
    c[date] = value
  }
  localStorage.setItem(COMP_PREFIX + habitId, JSON.stringify(c))
}

export function today(): string {
  return new Date().toISOString().slice(0, 10)
}

/** Current streak (consecutive days ending today or yesterday) */
export function streak(completions: Completions, type: HabitType, target = 1): number {
  const t = today()
  let count = 0
  let d = new Date(t)
  // allow yesterday as the "current" day boundary
  const val = completions[t]
  const hitToday = type === 'boolean' ? !!val : (val as number) >= target
  if (!hitToday) d.setDate(d.getDate() - 1)
  while (true) {
    const key = d.toISOString().slice(0, 10)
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

/**
 * Build heatmap grid: today is the LAST tile, weeks run Sat→Fri.
 * 52 full weeks back + the partial current week (GitHub-style growing grid).
 * Returns dates oldest→newest.
 */
export function buildHeatmapDates(): string[] {
  const t = new Date(today())
  // JS getDay(): 0=Sun,1=Mon,…,6=Sat
  // days since last Saturday: Sat=0, Sun=1, Mon=2, …, Fri=6
  const dow = t.getDay()
  const daysSinceSat = dow === 6 ? 0 : dow + 1
  const currentColLen = daysSinceSat + 1  // cells in the rightmost (current) column

  const total = 52 * 7 + currentColLen

  const start = new Date(t)
  start.setDate(start.getDate() - (total - 1))

  const dates: string[] = []
  for (let i = 0; i < total; i++) {
    dates.push(start.toISOString().slice(0, 10))
    start.setDate(start.getDate() + 1)
  }
  return dates
}
