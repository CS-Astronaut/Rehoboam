import type { Group } from '../../types'

export type RailView = 'all' | 'postponed' | 'done' | `group:${string}`

export const RAIL_ALL: RailView = 'all'
export const RAIL_POSTPONED: RailView = 'postponed'
export const RAIL_DONE: RailView = 'done'

export function groupViewKey(groupName: string): RailView {
  return `group:${groupName}`
}

export interface RailGroupItem {
  group: Group
  openCount: number
}
