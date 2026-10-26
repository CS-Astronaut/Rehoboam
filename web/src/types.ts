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
