export interface LiveTask {
  id: number
  description: string
  group: string
  run_seconds: number
  is_active: boolean
}

export interface LiveState {
  source: 'snapshot' | 'timew'
  tracking: boolean
  active_task_id: number | null
  started_at: string | null
  elapsed_seconds: number
  tasks: LiveTask[]
  today_total_seconds: number
}

export interface Group {
  id: number
  name: string
  position: number
}

export interface BoardTask {
  id: number
  group_id: number
  description: string
  is_done: number
  position: number
  created_at: string
  updated_at: string
  total_seconds: number
  today_seconds: number
}

export interface Board {
  groups: Group[]
  tasks: BoardTask[]
}

export interface HistoryPoint {
  date: string
  total_seconds: number
}

export interface History {
  days: number
  history: HistoryPoint[]
}

export interface SummaryTask {
  id: number
  description: string
  group_name: string
  total_seconds: number
  intervals: number
  first_entry: string | null
  last_entry: string | null
}

export interface Summary {
  from: string
  to: string
  unmatched_seconds: number
  tasks: SummaryTask[]
}

export interface DayTrackedTask {
  task_id: number
  description: string
  group_name: string
  seconds: number
}

export interface DayCompletedTask {
  id: number
  description: string
  group_name: string
  updated_at: string
  total_seconds: number
}

export interface DayDetail {
  date: string
  total_seconds: number
  tracked: DayTrackedTask[]
  completed: DayCompletedTask[]
  unmatched_seconds: number
}

export interface GroupTotal {
  group_name: string
  seconds: number
}

export interface PunchCell {
  dow: number // 0 = Saturday … 6 = Friday
  hour: number
  seconds: number
}

export interface VelocityWeek {
  week_start: string
  completed: number
}

export interface LeadTimeEntry {
  id: number
  description: string
  completed: string
  lead_days: number
}

export interface AgingTask {
  id: number
  description: string
  group_name: string
  age_days: number
}

export interface LeaderboardRow {
  id: number
  description: string
  group_name: string
  total_seconds: number
  last_tracked: string | null
}

export interface AnalyticsBundle {
  from: string
  to: string
  hour_profile: number[]
  dow_profile: number[]
  punchcard: PunchCell[]
  group_balance: {
    current: GroupTotal[]
    previous: GroupTotal[]
  }
  /** one row per day; keys are group names, plus `date` */
  cumulative: (Record<string, number> & { date: string })[]
  velocity: VelocityWeek[]
  lead_times: LeadTimeEntry[]
  aging_open: AgingTask[]
  leaderboard: LeaderboardRow[]
}
