import { streak, today, totalDone, type Completions, type Habit } from './habits'
import { SPECIES_IDS, type SpeciesId } from './gardenSprites'

export type PlantMood = 'resting' | 'growing' | 'blooming'

// Phase 2: streak-driven growth state
export type GrowthState = 'dormant' | 'wilted' | 'sprout' | 'growing' | 'bloom'

export interface GardenPlant {
  habit: Habit
  species: SpeciesId
  stage: number
  ratio: number
  mood: PlantMood
  growthState: GrowthState
  complete: boolean
  value: number | null
  target: number
  streak: number
  streakTier: number
  swayDelay: number
  scale: number
  mirror: boolean
}

export interface GardenState {
  plants: GardenPlant[]
  total: number
  blooming: number
  growing: number
  allBloomed: boolean
  summary: string
}

export function hashString(value: string): number {
  let hash = 2166136261
  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  return hash >>> 0
}

export function growthStage(total: number): number {
  if (total >= 15) return 3
  if (total >= 5) return 2
  if (total >= 1) return 1
  return 0
}

export function streakTier(currentStreak: number): number {
  if (currentStreak >= 14) return 3
  if (currentStreak >= 7) return 2
  if (currentStreak >= 3) return 1
  return 0
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

function readValue(completions: Completions, day: string): number | null {
  const raw = completions[day]
  if (typeof raw === 'number') return raw
  if (raw) return 1
  return null
}

/** Phase 2: Determine the detailed growth state for rendering */
function deriveGrowthState(
  complete: boolean,
  currentStreak: number,
  completions: Completions,
  type: Habit['type'],
  target: number,
  day: string,
): GrowthState {
  if (complete) {
    if (currentStreak >= 14) return 'bloom'
    if (currentStreak >= 4) return 'growing'
    return 'sprout'
  }
  // not completed today
  if (currentStreak > 0) return 'dormant' // streak is alive, just not done yet today
  // streak is 0 — check if yesterday was the last completion (grace)
  const [y, m, d] = day.split('-').map(Number)
  const yesterday = new Date(y, m - 1, d - 1)
  const yKey = `${yesterday.getFullYear()}-${String(yesterday.getMonth() + 1).padStart(2, '0')}-${String(yesterday.getDate()).padStart(2, '0')}`
  const val = completions[yKey]
  const hadYesterday = type === 'boolean' ? !!val : (val as number) >= target
  if (hadYesterday) return 'wilted' // grace period: missed today, had yesterday
  return 'dormant'
}

export function deriveGarden(
  habits: Habit[],
  completions: Record<string, Completions>,
  day = today(),
): GardenState {
  const plants = habits.map((habit) => {
    const habitCompletions = completions[habit.id] ?? {}
    const value = readValue(habitCompletions, day)
    const target = habit.target && habit.target > 0 ? habit.target : 1
    const ratio =
      habit.type === 'boolean'
        ? value !== null && value > 0
          ? 1
          : 0
        : clamp((value ?? 0) / target, 0, 1)
    const complete = ratio >= 1
    const mood: PlantMood = complete ? 'blooming' : ratio > 0 ? 'growing' : 'resting'
    const currentStreak = streak(habitCompletions, habit.type, target)
    const hash = hashString(habit.id)
    const growthState = deriveGrowthState(complete, currentStreak, habitCompletions, habit.type, target, day)

    // Use user-chosen species or fall back to hash-based selection
    const speciesId = (habit.plantSpecies as SpeciesId | undefined) ?? SPECIES_IDS[hash % SPECIES_IDS.length]

    return {
      habit,
      species: speciesId,
      stage: growthStage(totalDone(habitCompletions, habit.type, target)),
      ratio,
      mood,
      growthState,
      complete,
      value,
      target,
      streak: currentStreak,
      streakTier: streakTier(currentStreak),
      swayDelay: -((hash % 70) / 10),
      scale: 0.92 + ((hash >>> 8) % 3) * 0.05,
      mirror: ((hash >>> 16) & 1) === 1,
    }
  })

  const blooming = plants.filter((plant) => plant.complete).length
  const growing = plants.filter((plant) => !plant.complete && plant.ratio > 0).length
  const total = plants.length
  const allBloomed = total > 0 && blooming === total
  const summary =
    total === 0
      ? 'Add a habit to plant your first seed'
      : allBloomed
        ? 'Every plant is blooming today'
        : `${blooming} of ${total} blooming today`

  return { plants, total, blooming, growing, allBloomed, summary }
}
