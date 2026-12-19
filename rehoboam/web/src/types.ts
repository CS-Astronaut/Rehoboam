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
  is_hidden: boolean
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

export interface CalendarBlock {
  id: string
  /** local calendar start date, 'YYYY-MM-DD' */
  date: string
  /** local calendar end date, 'YYYY-MM-DD' (missing = same as date) */
  end_date?: string
  /** 'HH:MM' — 24:00 is allowed for the end of day */
  start_time: string
  end_time: string
  title: string
  notes: string
  group_name: string
  /** null = temporary calendar-only task */
  board_task_id: number | null
  /** transient server annotation: linked Kanban task is completed */
  is_done?: boolean
  created_at: string
  updated_at: string
}

export interface CalendarSchemaItem {
  /** 0..6 = Saturday..Friday, relative to the applied week */
  day_offset: number
  /** end date offset; defaults to day_offset for older schemas */
  end_day_offset?: number
  start_time: string
  end_time: string
  title: string
  notes: string
  group_name: string
}

export interface CalendarSchema {
  id: string
  name: string
  created_at: string
  items: CalendarSchemaItem[]
}

export interface CalendarTimer {
  id: string
  title: string
  /** ISO-8601 target instant */
  target_at: string
  /** ISO-8601 creation instant used to compute ring depletion */
  created_at: string
  color: string
}

export type CalendarDayNoteColor =
  | 'blue'
  | 'amber'
  | 'emerald'
  | 'purple'
  | 'rose'

export interface CalendarDayNote {
  id: string
  /** local calendar date, 'YYYY-MM-DD' */
  date: string
  text: string
  color: CalendarDayNoteColor
  created_at: string
}

export interface CalendarDayNoteInput {
  date: string
  text: string
  color: CalendarDayNoteColor
}

export interface CalendarDayNoteUpdateInput {
  date?: string
  text?: string
  color?: CalendarDayNoteColor
}

export interface CalendarData {
  blocks: CalendarBlock[]
  day_notes?: CalendarDayNote[]
  schemas: CalendarSchema[]
  timers: CalendarTimer[]
  quote: string
  quote_author?: string
  quote_source?: string
  quote_fetched_at?: string
}

export interface QuoteOfTheDay {
  text: string
  author: string
  source: string
  fetched_at: string | null
}

export interface CalendarMeta {
  timers: CalendarTimer[]
  quote: QuoteOfTheDay
}

export interface CalendarBlockInput {
  date: string
  start_time: string
  end_date?: string
  end_time: string
  title: string
  notes: string
  group_name: string
  push_to_kanban: boolean
}

export interface CalendarBlockFromTaskInput {
  task_id: number
  date: string
  start_time: string
  end_date?: string
  end_time: string
}

export interface CalendarBlockFromTaskResult {
  block: CalendarBlock
  created: boolean
}

export interface CalendarBlockUpdateInput {
  date?: string
  start_time?: string
  end_date?: string
  end_time?: string
  title?: string
  notes?: string
  group_name?: string
  push_to_kanban?: boolean
}

export interface CalendarSchemaSaveInput {
  name: string
  week_start: string
  block_ids: string[]
}

export interface CalendarTimerInput {
  title: string
  target_at: string
  color: string
}

export interface CalendarTimerUpdateInput {
  title?: string
  target_at?: string
  color?: string
}
