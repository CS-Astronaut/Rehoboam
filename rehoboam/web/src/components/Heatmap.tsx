import { useMemo } from 'react'
import { dateToKey, formatDuration, shiftDayKey } from '../lib/format'
import { Skeleton } from './Skeleton'
import type { HistoryPoint } from '../types'
import { Card } from './TrackingCard'

const WEEKS = 18

/** First weekday of a heatmap column — Saturday (JS getDay(): Sun=0 … Sat=6). */
const WEEK_START = 6

// Tokyo Night heat ramp; level 0 doubles as the GitHub-style "empty" tile
const LEVELS = ['#20253a', '#283457', '#3b4261', '#4159a8', '#7aa2f7']
const EMPTY = LEVELS[0]

/** Grid rows (Saturday-start columns) that get a left-margin day label. */
const DAY_LABELS: Record<number, string> = { 2: 'Mon', 4: 'Wed', 6: 'Fri' }

/**
 * Canvas sizing, decided UX-side: the whole block dead-fits its card
 * (aspect-square CSS tiles — no JS measuring, no internal scroll) until
 * tiles would grow past ~22px, then the ~500px block centers instead.
 */
const MAX_BLOCK = 500
const GUTTER = 26

function levelFor(seconds: number, max: number): number {
  if (seconds <= 0) return 0
  const ratio = seconds / Math.max(max, 1)
  if (ratio < 0.25) return 1
  if (ratio < 0.5) return 2
  if (ratio < 0.85) return 3
  return 4
}

/** shared tooltip text for a heatmap cell */
function cellTitle(day: HistoryPoint): string {
  const d = new Date(day.date + 'T00:00:00').toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  })
  return `${d} — ${formatDuration(day.total_seconds)}`
}

interface Props {
  history: HistoryPoint[] | null
  /** present → real day cells are clickable, e.g. to open that day's detail */
  onDayClick?: (dateKey: string) => void
}

export function Heatmap({ history, onDayClick }: Props) {
  const grid = useMemo(() => {
    if (!history) return null
    const byDate = new Map(history.map((d) => [d.date, d]))
    // GitHub-style range: the WEEKS columns end on the current week, and the
    // grid stops at today — no future days, no collapsed trailing column.
    const todayKey = dateToKey(new Date())
    const todayDow = new Date(todayKey + 'T00:00:00').getDay()
    const daysIntoWeek = (todayDow - WEEK_START + 7) % 7
    const weekStartKey = shiftDayKey(todayKey, -daysIntoWeek)
    const gridStartKey = shiftDayKey(weekStartKey, -(WEEKS - 1) * 7)
    const dayCount = (WEEKS - 1) * 7 + daysIntoWeek + 1
    const cells: (HistoryPoint | null)[] = Array.from({ length: dayCount }, (_, i) =>
      byDate.get(shiftDayKey(gridStartKey, i)) ?? null,
    )
    const weeks: (HistoryPoint | null)[][] = []
    for (let i = 0; i < cells.length; i += 7) {
      weeks.push(cells.slice(i, i + 7))
    }
    return weeks
  }, [history])

  const max = useMemo(
    () => Math.max(0, ...(history?.map((d) => d.total_seconds) ?? [0])),
    [history],
  )

  // one abbreviated month label per week column, skipped when it would
  // crowd the previous one (GitHub hides labels without room)
  const monthLabels = useMemo(() => {
    if (!grid) return []
    const labels: { week: number; text: string }[] = []
    let lastMonth = -1
    let lastShown = -Infinity
    grid.forEach((week, wi) => {
      const first = week.find(Boolean)
      if (!first) return
      const m = new Date(first.date + 'T00:00:00').getMonth()
      if (m !== lastMonth && wi - lastShown >= 2) {
        labels.push({
          week: wi,
          text: new Date(first.date + 'T00:00:00').toLocaleDateString(undefined, {
            month: 'short',
          }),
        })
        lastShown = wi
      }
      lastMonth = m
    })
    return labels
  }, [grid])
  const monthByWeek = useMemo(() => {
    const m = new Map<number, string>()
    for (const l of monthLabels) m.set(l.week, l.text)
    return m
  }, [monthLabels])

  return (
    <Card>
      <h2 className="text-xs font-semibold tracking-widest text-dim uppercase">
        Activity heatmap
      </h2>
      {onDayClick && (
        <p className="mt-0.5 text-[10px] text-dim">click a day to open its detail</p>
      )}

      <div className="mx-auto mt-4 w-full" style={{ maxWidth: MAX_BLOCK }}>
        {/* month labels — shares the tile grid's column template, so each
            label sits column-exact under any canvas width */}
        <div
          className="mb-1 grid gap-1 text-[10px] leading-none text-dim"
          style={{
            paddingLeft: GUTTER,
            gridTemplateColumns: `repeat(${WEEKS}, minmax(0, 1fr))`,
          }}
        >
          {Array.from({ length: WEEKS }, (_, wi) => (
            <span key={wi} className="whitespace-nowrap overflow-visible">
              {monthByWeek.get(wi) ?? ''}
            </span>
          ))}
        </div>

        {/* tiles + weekday labels live in ONE grid so centers never drift */}
        {!grid ? (
          <div>
            <Skeleton className="h-[150px] w-full rounded" />
          </div>
        ) : (
          <div
            className="grid gap-1"
            style={{
              gridTemplateColumns: `${GUTTER}px repeat(${WEEKS}, minmax(0, 1fr))`,
              gridTemplateRows: 'repeat(7, auto)',
            }}
          >
            {Array.from({ length: 7 }, (_, di) => (
              <span
                key={di}
                className="self-center text-right text-[10px] leading-none text-dim"
                style={{ gridArea: `${di + 1} / 1` }}
              >
                {DAY_LABELS[di] ?? ''}
              </span>
            ))}
            {grid.flatMap((week, wi) =>
              week.map((day, di) => {
                const area = `${di + 1} / ${wi + 2}`
                if (day && onDayClick) {
                  const level = levelFor(day.total_seconds, max)
                  return (
                    <button
                      key={`${wi}-${di}`}
                      type="button"
                      title={cellTitle(day)}
                      aria-label={`${cellTitle(day)} — open day detail`}
                      onClick={() => onDayClick(day.date)}
                      className={`aspect-square cursor-pointer rounded-sm transition hover:z-10 hover:scale-125 hover:ring-1 hover:ring-fg ${
                        level === 0 ? 'border border-[#383f5e]/75' : ''
                      }`}
                      style={{ gridArea: area, backgroundColor: LEVELS[level] }}
                    />
                  )
                }
                const level = day ? levelFor(day.total_seconds, max) : 0
                return (
                  <div
                    key={`${wi}-${di}`}
                    title={day ? cellTitle(day) : undefined}
                    className={`aspect-square rounded-sm ${
                      level === 0 ? 'border border-[#383f5e]/75' : ''
                    }`}
                    style={{
                      gridArea: area,
                      backgroundColor: day ? LEVELS[level] : EMPTY,
                    }}
                  />
                )
              }),
            )}
          </div>
        )}

        {/* GitHub-style legend, bottom-right */}
        <div className="mt-1.5 flex items-center justify-end gap-1 text-[10px] text-dim">
          <span>less</span>
          {LEVELS.map((c, index) => (
            <span
              key={c}
              className={`h-3 w-3 rounded-sm ${
                index === 0 ? 'border border-[#383f5e]/75' : ''
              }`}
              style={{ backgroundColor: c }}
            />
          ))}
          <span>more</span>
        </div>
      </div>
    </Card>
  )
}
