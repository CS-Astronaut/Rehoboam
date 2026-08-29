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
  /** naive UTC 'YYYY-MM-DD HH:MM:SS' (DB convention) — format with formatTime() */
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
  /** dead-man-switch / manual flag — original group_id is preserved */
  is_postponed: number
  /** when the task was postponed (server sidecar; falls back to updated_at) */
  postponed_at: string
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

/** One calendar-day row of the fixed last-7-days "when" heatmap. */
export interface WeekDayRow {
  /** local ISO date of this row */
  date: string
  /** tracked seconds across the whole day (finished intervals only) */
  total_seconds: number
  /** seconds per hour-of-day, indexes 0..23 */
  hours: number[]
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

/** One row merges range-top and all-time-top rankings (server-side union). */
export interface LeaderboardRow {
  id: number
  description: string
  group_name: string
  /** seconds tracked within the selected analytics window */
  window_seconds: number
  /** seconds tracked since forever */
  alltime_seconds: number
  last_tracked: string | null
}

/** Headline numbers shown in the KPI strip, all scoped to `from..to`. */
export interface KpiSummary {
  total_seconds: number
  /** sum over the equal-length window preceding this one */
  prev_total_seconds: number
  daily_avg_seconds: number
  active_days: number
  sessions: number
  avg_session_seconds: number
  /** consecutive active days ending today */
  streak: number
  completed_in_window: number
  prev_completed_in_window: number
}

export interface Highlight {
  severity: 'warn' | 'info' | 'good'
  text: string
}

export interface AnalyticsBundle {
  from: string
  to: string
  hour_profile: number[]
  dow_profile: number[]
  punchcard: PunchCell[]
  /** fixed last-7-local-days grid; does NOT depend on the selected range */
  week_days: WeekDayRow[]
  kpi: KpiSummary
  highlights: Highlight[]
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
