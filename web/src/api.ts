import type {
  AnalyticsBundle,
  Board,
  DayDetail,
  History,
  LiveState,
} from './types'

async function get<T>(path: string): Promise<T> {
  const res = await fetch(path)
  if (!res.ok) throw new Error(`${res.status} ${res.statusText}`)
  return (await res.json()) as T
}

async function post<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (!res.ok) throw new Error(`${res.status} ${res.statusText}`)
  return (await res.json()) as T
}

export const api = {
  live: () => get<LiveState>('/api/live'),
  board: () => get<Board>('/api/board'),
  history: (days: number) => get<History>(`/api/history?days=${days}`),
  day: (date: string) => get<DayDetail>(`/api/day?date=${date}`),
  analytics: (days: number) => get<AnalyticsBundle>(`/api/analytics?days=${days}`),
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
