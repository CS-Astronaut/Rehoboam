import { dateToKey, shiftDayKey } from './format'
import type { CalendarBlock, CalendarDayNoteColor } from '../types'

export const HOUR_HEIGHT = 64
export const CALENDAR_GUTTER_PX = 56
export const CALENDAR_GRID_COLS = 'grid-cols-[56px_repeat(7,minmax(0,1fr))]'
export const SNAP_MINUTES = 15
export const SNAP_PX = (HOUR_HEIGHT / 60) * SNAP_MINUTES
export const DAY_MINUTES = 24 * 60
export const WEEKDAYS = ['sat', 'sun', 'mon', 'tue', 'wed', 'thu', 'fri'] as const
export const WEEKDAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
export const MONTH_SHORT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
]
export const JALALI_MONTHS = [
  'Farvardin',
  'Ordibehesht',
  'Khordad',
  'Tir',
  'Mordad',
  'Shahrivar',
  'Mehr',
  'Aban',
  'Azar',
  'Dey',
  'Bahman',
  'Esfand',
]

export const TIMER_COLORS = [
  { label: 'Blue', value: '#7aa2f7' },
  { label: 'Orange', value: '#ff9e64' },
  { label: 'Emerald', value: '#9ece6a' },
  { label: 'Rose', value: '#f7768e' },
  { label: 'Violet', value: '#bb9af7' },
  { label: 'Amber', value: '#e0af68' },
] as const

export const DAY_NOTE_COLORS: ReadonlyArray<{
  key: CalendarDayNoteColor
  label: string
  dot: string
  pillClass: string
}> = [
  {
    key: 'blue',
    label: 'Blue',
    dot: '#7aa2f7',
    pillClass: 'border-blue/35 bg-blue/15 text-blue hover:bg-blue/25',
  },
  {
    key: 'amber',
    label: 'Amber',
    dot: '#e0af68',
    pillClass: 'border-yellow/35 bg-yellow/15 text-yellow hover:bg-yellow/25',
  },
  {
    key: 'emerald',
    label: 'Emerald',
    dot: '#9ece6a',
    pillClass: 'border-green/35 bg-green/15 text-green hover:bg-green/25',
  },
  {
    key: 'purple',
    label: 'Purple',
    dot: '#bb9af7',
    pillClass: 'border-purple/35 bg-purple/15 text-purple hover:bg-purple/25',
  },
  {
    key: 'rose',
    label: 'Rose',
    dot: '#f7768e',
    pillClass: 'border-red/35 bg-red/15 text-red hover:bg-red/25',
  },
]

export function dayNoteColorStyle(color: string) {
  return (
    DAY_NOTE_COLORS.find((item) => item.key === color) ?? DAY_NOTE_COLORS[0]
  )
}

// ---------------------------------------------------------------------------
// dates & weeks
// ---------------------------------------------------------------------------

export function dateFromKey(key: string): Date {
  const [year, month, day] = key.split('-').map(Number)
  return new Date(year, month - 1, day)
}

function utcDay(key: string): number {
  const [year, month, day] = key.split('-').map(Number)
  return Date.UTC(year, month - 1, day)
}

export function dayOffset(dateKey: string, fromKey: string): number {
  return Math.round((utcDay(dateKey) - utcDay(fromKey)) / 86_400_000)
}

/** Saturday start of the week containing `input`. */
export function weekStartOf(input: Date): string {
  const day = new Date(input.getFullYear(), input.getMonth(), input.getDate())
  const sinceSaturday = (day.getDay() + 1) % 7
  day.setDate(day.getDate() - sinceSaturday)
  return dateToKey(day)
}

export function weekDates(weekStart: string): string[] {
  return Array.from({ length: 7 }, (_, index) => shiftDayKey(weekStart, index))
}

// ---------------------------------------------------------------------------
// time helpers
// ---------------------------------------------------------------------------

export function minutesFromTime(value: string): number {
  const [hours, minutes] = value.split(':').map(Number)
  return (hours || 0) * 60 + (minutes || 0)
}

export function timeFromMinutes(total: number): string {
  const clamped = Math.max(0, Math.min(DAY_MINUTES, total))
  if (clamped >= DAY_MINUTES) return '24:00'
  const hours = Math.floor(clamped / 60)
  const minutes = clamped % 60
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`
}

export function snapMinutes(total: number): number {
  return Math.max(
    0,
    Math.min(DAY_MINUTES, Math.round(total / SNAP_MINUTES) * SNAP_MINUTES),
  )
}

export function snapDownMinutes(total: number): number {
  return Math.max(
    0,
    Math.min(DAY_MINUTES, Math.floor(total / SNAP_MINUTES) * SNAP_MINUTES),
  )
}

export function formatDurationMinutes(total: number): string {
  const safe = Math.max(0, total)
  const hours = Math.floor(safe / 60)
  const minutes = safe % 60
  if (hours === 0) return `${minutes}m`
  if (minutes === 0) return `${hours}h`
  return `${hours}h ${minutes}m`
}

export function formatRangeWithDuration(start: string, end: string): string {
  const duration = minutesFromTime(end) - minutesFromTime(start)
  return `${start} - ${end} (${formatDurationMinutes(duration)})`
}

export function combineDateAndTime(dateKey: string, time: string): Date {
  const date = dateFromKey(dateKey)
  date.setHours(0, minutesFromTime(time), 0, 0)
  return date
}

export function localTimeKey(date: Date): string {
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
}

// ---------------------------------------------------------------------------
// Gregorian + Jalali labels
// ---------------------------------------------------------------------------

const persianFormatter = new Intl.DateTimeFormat('en-US-u-ca-persian', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
})

export interface JalaliParts {
  day: number
  month: string
  year: number
}

export function jalaliParts(date: Date): JalaliParts {
  const parts = persianFormatter.formatToParts(date)
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? ''
  const rawMonth = get('month')
  const month =
    JALALI_MONTHS.find((name) => name.toLowerCase() === rawMonth.toLowerCase()) ??
    rawMonth
  return {
    day: Number(get('day')) || 1,
    month,
    year: Number(get('year')) || 0,
  }
}

export function jalaliDayLabel(date: Date): string {
  const parts = jalaliParts(date)
  return `${parts.day} ${parts.month}`
}

export function jalaliFullLabel(date: Date): string {
  const parts = jalaliParts(date)
  return `${parts.day} ${parts.month} ${parts.year}`
}

export function gregorianMonthYear(date: Date): string {
  return date.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })
}

export function jalaliMonthYear(date: Date): string {
  const parts = jalaliParts(date)
  return `${parts.month} ${parts.year}`
}

export function jalaliRangeForGregorianMonth(date: Date): string {
  const first = new Date(date.getFullYear(), date.getMonth(), 1)
  const last = new Date(date.getFullYear(), date.getMonth() + 1, 0)
  const begin = jalaliParts(first)
  const end = jalaliParts(last)
  if (begin.month === end.month && begin.year === end.year) {
    return `${begin.month} ${begin.year}`
  }
  if (begin.year === end.year) {
    return `${begin.month}–${end.month} ${begin.year}`
  }
  return `${begin.month} ${begin.year}–${end.month} ${end.year}`
}

export function formatGregorianBadge(date: Date): string {
  return `${date.getDate()} ${MONTH_SHORT[date.getMonth()]}`
}

export function formatGregorianLong(date: Date): string {
  return `${WEEKDAY_SHORT[date.getDay()]}, ${date.getDate()} ${MONTH_SHORT[date.getMonth()]} ${date.getFullYear()}`
}

export function formatDualDate(date: Date): string {
  return `${formatGregorianLong(date)}  •  ${jalaliFullLabel(date)}`
}

export interface MonthGridCell {
  key: string
  date: Date
  inMonth: boolean
  gregorianDay: number
  jalali: JalaliParts
}

export function buildMonthGrid(month: Date): MonthGridCell[] {
  const first = new Date(month.getFullYear(), month.getMonth(), 1)
  const lead = (first.getDay() + 1) % 7
  const cells: MonthGridCell[] = []
  for (let index = -lead; index < 42 - lead; index++) {
    const date = new Date(
      month.getFullYear(),
      month.getMonth(),
      1 + index,
    )
    cells.push({
      key: dateToKey(date),
      date,
      inMonth: date.getMonth() === month.getMonth(),
      gregorianDay: date.getDate(),
      jalali: jalaliParts(date),
    })
  }
  return cells
}

// ---------------------------------------------------------------------------
// overlap layout
// ---------------------------------------------------------------------------

export interface DaySegment {
  block: CalendarBlock
  startMinute: number
  endMinute: number
  continuesBefore: boolean
  continuesAfter: boolean
}

export interface PositionedSegment extends DaySegment {
  column: number
  columns: number
}

export function blockEndDate(block: CalendarBlock): string {
  return block.end_date ?? block.date
}

export function blockStartMinutes(
  block: CalendarBlock,
  fromKey: string,
): number {
  return dayOffset(block.date, fromKey) * DAY_MINUTES + minutesFromTime(block.start_time)
}

export function blockEndMinutes(
  block: CalendarBlock,
  fromKey: string,
): number {
  return (
    dayOffset(blockEndDate(block), fromKey) * DAY_MINUTES +
    minutesFromTime(block.end_time)
  )
}

export function dateTimeFromWeekMinutes(
  total: number,
  weekStart: string,
): { date: string; time: string } {
  const dayIndex = Math.floor(total / DAY_MINUTES)
  const minute = total - dayIndex * DAY_MINUTES
  return {
    date: shiftDayKey(weekStart, dayIndex),
    time: timeFromMinutes(minute),
  }
}

export function segmentForDay(
  block: CalendarBlock,
  dayKey: string,
): DaySegment | null {
  const start = blockStartMinutes(block, dayKey)
  const end = blockEndMinutes(block, dayKey)
  const clippedStart = Math.max(0, start)
  const clippedEnd = Math.min(DAY_MINUTES, end)
  if (clippedEnd <= clippedStart) return null
  return {
    block,
    startMinute: clippedStart,
    endMinute: clippedEnd,
    continuesBefore: start < 0,
    continuesAfter: end > DAY_MINUTES,
  }
}

export function layoutDaySegments(segments: DaySegment[]): PositionedSegment[] {
  const sorted = [...segments].sort((a, b) => {
    const startDiff = a.startMinute - b.startMinute
    if (startDiff !== 0) return startDiff
    return b.endMinute - a.endMinute
  })

  const clusters: DaySegment[][] = []
  let cluster: DaySegment[] = []
  let clusterEnd = -1

  for (const segment of sorted) {
    const end = Math.max(segment.startMinute + SNAP_MINUTES, segment.endMinute)
    if (cluster.length === 0) {
      cluster = [segment]
      clusterEnd = end
      continue
    }
    if (segment.startMinute < clusterEnd) {
      cluster.push(segment)
      clusterEnd = Math.max(clusterEnd, end)
    } else {
      clusters.push(cluster)
      cluster = [segment]
      clusterEnd = end
    }
  }
  if (cluster.length > 0) clusters.push(cluster)

  const positioned: PositionedSegment[] = []
  for (const group of clusters) {
    const columnEnds: number[] = []
    const assigned = new Map<string, number>()
    for (const segment of group) {
      const end = Math.max(segment.startMinute + SNAP_MINUTES, segment.endMinute)
      let column = columnEnds.findIndex((columnEnd) => columnEnd <= segment.startMinute)
      if (column === -1) {
        column = columnEnds.length
        columnEnds.push(end)
      } else {
        columnEnds[column] = end
      }
      assigned.set(segment.block.id, column)
    }
    for (const segment of group) {
      positioned.push({
        ...segment,
        column: assigned.get(segment.block.id) ?? 0,
        columns: columnEnds.length,
      })
    }
  }
  return positioned
}

// ---------------------------------------------------------------------------
// visuals & countdowns
// ---------------------------------------------------------------------------

export function withAlpha(hex: string, alpha: number): string {
  const clean = hex.replace('#', '')
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((char) => char + char)
          .join('')
      : clean
  const red = Number.parseInt(full.slice(0, 2), 16) || 0
  const green = Number.parseInt(full.slice(2, 4), 16) || 0
  const blue = Number.parseInt(full.slice(4, 6), 16) || 0
  return `rgba(${red}, ${green}, ${blue}, ${alpha})`
}

export interface CountdownNote {
  primary: string
  expired: boolean
  remainingMs: number
}

export function countdownCompact(targetAt: string, nowMs: number): string {
  const target = new Date(targetAt).getTime()
  if (!Number.isFinite(target)) return '0d'
  const remaining = target - nowMs
  if (remaining <= 0) return '0d'
  if (remaining >= 86_400_000) {
    return `${Math.ceil(remaining / 86_400_000)}d`
  }
  const totalMinutes = Math.ceil(remaining / 60_000)
  if (totalMinutes >= 1440) return '1d'
  if (totalMinutes >= 60) return `${Math.floor(totalMinutes / 60)}h`
  return `${Math.max(1, totalMinutes)}m`
}

export function countdownNote(
  title: string,
  targetAt: string,
  nowMs: number,
): CountdownNote {
  const target = new Date(targetAt).getTime()
  if (!Number.isFinite(target)) {
    return { primary: `No deadline for ${title}`, expired: false, remainingMs: 0 }
  }
  const remaining = target - nowMs
  if (remaining <= 0) {
    return { primary: 'Overdue', expired: true, remainingMs: 0 }
  }
  if (remaining < 86_400_000) {
    const totalMinutes = Math.ceil(remaining / 60_000)
    if (totalMinutes >= 1440) {
      return {
        primary: '1 day remaining',
        expired: false,
        remainingMs: remaining,
      }
    }
    const hours = Math.floor(totalMinutes / 60)
    const minutes = totalMinutes % 60
    if (hours === 0) {
      return {
        primary: `${minutes} min remaining`,
        expired: false,
        remainingMs: remaining,
      }
    }
    if (minutes === 0) {
      return {
        primary: `${hours} ${hours === 1 ? 'hr' : 'hrs'} remaining`,
        expired: false,
        remainingMs: remaining,
      }
    }
    return {
      primary: `${hours} ${hours === 1 ? 'hr' : 'hrs'} ${minutes} min remaining`,
      expired: false,
      remainingMs: remaining,
    }
  }
  const days = Math.ceil(remaining / 86_400_000)
  return {
    primary: `${days} ${days === 1 ? 'day' : 'days'} remaining`,
    expired: false,
    remainingMs: remaining,
  }
}

export function countdownRatio(
  createdAt: string,
  targetAt: string,
  nowMs: number,
): number {
  const created = new Date(createdAt).getTime()
  const target = new Date(targetAt).getTime()
  if (!Number.isFinite(created) || !Number.isFinite(target) || target <= created) {
    return target > nowMs ? 1 : 0
  }
  return Math.max(0, Math.min(1, (target - nowMs) / (target - created)))
}

export interface FloatingPoint {
  x: number
  y: number
}

export function floatingPlacement(
  anchor: FloatingPoint,
  width: number,
  height: number,
  gap = 12,
): { left: number; top: number } {
  const margin = 8
  const viewportWidth = window.innerWidth
  const viewportHeight = window.innerHeight
  const safeWidth = Math.min(width, viewportWidth - margin * 2)
  const safeHeight = Math.min(height, viewportHeight - margin * 2)

  let left = anchor.x + gap
  if (left + safeWidth > viewportWidth - margin) {
    left = anchor.x - safeWidth - gap
  }
  left = Math.max(margin, Math.min(left, viewportWidth - safeWidth - margin))

  let top = anchor.y + gap
  if (top + safeHeight > viewportHeight - margin) {
    top = anchor.y - safeHeight - gap
  }
  top = Math.max(margin, Math.min(top, viewportHeight - safeHeight - margin))

  return { left, top }
}
