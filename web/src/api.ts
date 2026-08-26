import type { Board, DayDetail, History, LiveState, Summary } from './types'

async function get<T>(path: string): Promise<T> {
  const res = await fetch(path)
  if (!res.ok) throw new Error(`${res.status} ${res.statusText}`)
  return (await res.json()) as T
}

export const api = {
  live: () => get<LiveState>('/api/live'),
  board: () => get<Board>('/api/board'),
  history: (days: number) => get<History>(`/api/history?days=${days}`),
  day: (date: string) => get<DayDetail>(`/api/day?date=${date}`),
  summary: (from?: string, to?: string) => {
    const params = new URLSearchParams()
    if (from) params.set('from', from)
    if (to) params.set('to', to)
    const q = params.toString()
    return get<Summary>(`/api/summary${q ? `?${q}` : ''}`)
  },
  moveTask: async (id: number, groupName: string): Promise<void> => {
    const res = await fetch(`/api/tasks/${id}/group`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ group_name: groupName }),
    })
    if (!res.ok) throw new Error(`move failed: ${res.status} ${res.statusText}`)
  },
  taskDone: async (id: number): Promise<void> => {
    const res = await fetch(`/api/tasks/${id}/done`, { method: 'POST' })
    if (!res.ok) throw new Error(`complete failed: ${res.status} ${res.statusText}`)
  },
}
