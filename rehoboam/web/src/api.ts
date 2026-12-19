import type { Habit } from './lib/habits'
import type {
  Board,
  CalendarBlock,
  CalendarBlockFromTaskInput,
  CalendarBlockFromTaskResult,
  CalendarBlockInput,
  CalendarBlockUpdateInput,
  CalendarData,
  CalendarDayNote,
  CalendarDayNoteInput,
  CalendarDayNoteUpdateInput,
  CalendarMeta,
  CalendarSchema,
  CalendarSchemaSaveInput,
  CalendarTimer,
  CalendarTimerInput,
  CalendarTimerUpdateInput,
  DayDetail,
  History,
  LiveState,
} from './types'

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, init)
  if (!res.ok) throw new Error(`${res.status} ${res.statusText}`)
  return (await res.json()) as T
}

async function get<T>(path: string): Promise<T> {
  return request<T>(path)
}

async function post<T>(path: string, body: unknown): Promise<T> {
  return request<T>(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}

async function put<T>(path: string, body: unknown): Promise<T> {
  return request<T>(path, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}

async function patch<T>(path: string, body: unknown): Promise<T> {
  return request<T>(path, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}

async function del<T>(path: string): Promise<T> {
  return request<T>(path, { method: 'DELETE' })
}

export const api = {
  live: () => get<LiveState>('/api/live'),
  startTimew: (group: string, task: string) => {
    const qs = new URLSearchParams({ group, task }).toString()
    return request<{ ok: boolean }>(`/api/widget/timew/start?${qs}`, {
      method: 'POST',
    })
  },
  switchTimew: (group: string, task: string) => {
    const qs = new URLSearchParams({ group, task }).toString()
    return request<{ ok: boolean }>(`/api/widget/timew/switch?${qs}`, {
      method: 'POST',
    })
  },
  stopTimew: () =>
    request<{ ok: boolean }>('/api/widget/timew/stop', { method: 'POST' }),
  widgetTaskDone: (taskId: number) =>
    request<{ ok: boolean }>(`/api/widget/tasks/${taskId}/done`, {
      method: 'POST',
    }),
  renameTask: (taskId: number, title: string) => {
    const qs = new URLSearchParams({ title }).toString()
    return request<{ ok: boolean }>(`/api/widget/tasks/${taskId}/title?${qs}`, {
      method: 'POST',
    })
  },
  board: () => get<Board>('/api/board'),
  setGroupVisibility: (groupId: number, isHidden: boolean) =>
    patch<{ ok: boolean; group_id: number; is_hidden: boolean }>(
      `/api/groups/${groupId}/visibility`,
      { is_hidden: isHidden },
    ),
  history: (days: number) => get<History>(`/api/history?days=${days}`),
  day: (date: string) => get<DayDetail>(`/api/day?date=${date}`),
  deleteDayTracked: (date: string, taskId: number) =>
    del<{ ok: boolean; deleted_rows: number }>(`/api/day/tracked/${taskId}?date=${date}`),
  patchDayTracked: (date: string, taskId: number, seconds: number) =>
    patch<{ ok: boolean }>(`/api/day/tracked/${taskId}?date=${date}`, { seconds }),
  deleteDayUnmatched: (date: string) =>
    del<{ ok: boolean; deleted_rows: number }>(`/api/day/unmatched?date=${date}`),
  patchDayUnmatched: (date: string, seconds: number) =>
    patch<{ ok: boolean }>(`/api/day/unmatched?date=${date}`, { seconds }),
  addTask: (groupName: string, description: string) =>
    post<{ ok: boolean; task_id: number }>('/api/tasks', {
      group_name: groupName,
      description,
    }),
  moveTasks: (ids: number[], groupName: string) =>
    post<{ ok: boolean }>('/api/tasks/move', { ids, group_name: groupName }),
  tasksDone: (ids: number[]) =>
    post<{ ok: boolean }>('/api/tasks/done', { ids }),
  deleteTasks: (ids: number[]) =>
    post<{ ok: boolean }>('/api/tasks/delete', { ids }),
  postponeTasks: (ids: number[]) =>
    post<{ ok: boolean }>('/api/tasks/postpone', { ids }),
  unpostponeTasks: (ids: number[]) =>
    post<{ ok: boolean }>('/api/tasks/unpostpone', { ids }),

  // Calendar
  calendar: (from: string, to: string) =>
    get<CalendarData>(`/api/calendar?from=${from}&to=${to}`),
  calendarMeta: () => get<CalendarMeta>('/api/calendar/meta'),
  createCalendarBlock: (block: CalendarBlockInput) =>
    post<{ block: CalendarBlock }>('/api/calendar/blocks', block),
  addTaskToCalendar: (block: CalendarBlockFromTaskInput) =>
    post<CalendarBlockFromTaskResult>('/api/calendar/blocks/from-task', block),
  updateCalendarBlock: (id: string, block: CalendarBlockUpdateInput) =>
    put<{ block: CalendarBlock }>(`/api/calendar/blocks/${id}`, block),
  deleteCalendarBlock: (id: string) =>
    del<{ ok: boolean }>(`/api/calendar/blocks/${id}`),
  saveCalendarSchema: (schema: CalendarSchemaSaveInput) =>
    post<{ schema: CalendarSchema }>('/api/calendar/schemas', schema),
  deleteCalendarSchema: (id: string) =>
    del<{ ok: boolean }>(`/api/calendar/schemas/${id}`),
  applyCalendarSchema: (id: string, week_start: string) =>
    post<{ blocks: CalendarBlock[] }>(`/api/calendar/schemas/${id}/apply`, {
      week_start,
    }),
  createCalendarTimer: (timer: CalendarTimerInput) =>
    post<{ timer: CalendarTimer }>('/api/calendar/timers', timer),
  updateCalendarTimer: (id: string, timer: CalendarTimerUpdateInput) =>
    put<{ timer: CalendarTimer }>(`/api/calendar/timers/${id}`, timer),
  deleteCalendarTimer: (id: string) =>
    del<{ ok: boolean }>(`/api/calendar/timers/${id}`),
  createCalendarNote: (note: CalendarDayNoteInput) =>
    post<{ note: CalendarDayNote }>('/api/calendar/notes', note),
  updateCalendarNote: (id: string, note: CalendarDayNoteUpdateInput) =>
    patch<{ note: CalendarDayNote }>(`/api/calendar/notes/${id}`, note),
  deleteCalendarNote: (id: string) =>
    del<{ ok: boolean; deleted: string }>(`/api/calendar/notes/${id}`),

  // Habits
  habits: () => get<Habit[]>('/api/habits'),
  addHabit: (habit: Habit) => post<{ status: string }>('/api/habits', habit),
  deleteHabit: (id: string) =>
    del<{ status: string }>(`/api/habits/${id}`),
  completions: (habitId: string) =>
    get<Record<string, number>>(`/api/habits/${habitId}/completions`),
  setCompletion: (habitId: string, date: string, value: number | null) =>
    post<{ status: string }>(`/api/habits/${habitId}/completions/${date}`, { value }),
}
