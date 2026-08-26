import type { Board, History, LiveState, Summary } from './types'

async function get<T>(path: string): Promise<T> {
  const res = await fetch(path)
  if (!res.ok) throw new Error(`${res.status} ${res.statusText}`)
  return (await res.json()) as T
}

export const api = {
  live: () => get<LiveState>('/api/live'),
  board: () => get<Board>('/api/board'),
  history: (days: number) => get<History>(`/api/history?days=${days}`),
  summary: (from?: string, to?: string) => {
    const params = new URLSearchParams()
    if (from) params.set('from', from)
    if (to) params.set('to', to)
    const q = params.toString()
    return get<Summary>(`/api/summary${q ? `?${q}` : ''}`)
  },
}
