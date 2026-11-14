import type {
  Board,
  CalendarBlock,
  CalendarBlockFromTaskInput,
  CalendarBlockFromTaskResult,
  CalendarBlockInput,
  CalendarBlockUpdateInput,
  CalendarData,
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

async function del<T>(path: string): Promise<T> {
  return request<T>(path, { method: 'DELETE' })
}

export const api = {
  live: () => get<LiveState>('/api/live'),
  board: () => get<Board>('/api/board'),
  history: (days: number) => get<History>(`/api/history?days=${days}`),
  day: (date: string) => get<DayDetail>(`/api/day?date=${date}`),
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
  setCalendarQuote: (text: string) =>
    put<{ quote: string }>('/api/calendar/quote', { text }),

  // Habits
  habits: () => get<any[]>('/api/habits'),
  addHabit: (habit: any) => post<{ status: string }>('/api/habits', habit),
  deleteHabit: (id: string) =>
    fetch(`/api/habits/${id}`, { method: 'DELETE' }).then((r) => r.json()),
  completions: (habitId: string) =>
    get<Record<string, number>>(`/api/habits/${habitId}/completions`),
  setCompletion: (habitId: string, date: string, value: number | null) =>
    post<{ status: string }>(`/api/habits/${habitId}/completions/${date}`, { value }),
}
