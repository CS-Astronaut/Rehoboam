import { useMemo } from 'react'
import { formatDuration } from '../lib/format'
import { Skeleton } from './Skeleton'
import type { HistoryPoint } from '../types'
import { Card } from './TrackingCard'

const WEEKS = 18

/** First weekday of a heatmap column — Saturday (JS getDay(): Sun=0 … Sat=6). */
const WEEK_START = 6

/** Tile size / gutter — keep in sync with the h-3 w-3 gap-1 utility classes. */
const CELL = 12
const GAP = 4
const PITCH = CELL + GAP

// Tokyo Night heat ramp; level 0 doubles as the GitHub-style "empty" tile
const LEVELS = ['#16161e', '#283457', '#3b4261', '#4159a8', '#7aa2f7']
const EMPTY = LEVELS[0]

/** Grid rows (Saturday-start columns) that get a left-margin day label. */
const DAY_LABELS: Record<number, string> = { 2: 'Mon', 4: 'Wed', 6: 'Fri' }

/** Width of the left day-label gutter (incl. its gap to the tile grid). */
const GUTTER = 30

function levelFor(seconds: number, max: number): number {
  if (seconds <= 0) return 0
  const ratio = seconds / Math.max(max, 1)
  if (ratio < 0.25) return 1
  if (ratio < 0.5) return 2
  if (ratio < 0.85) return 3
  return 4
}

export function Heatmap({ history }: { history: HistoryPoint[] | null }) {
  const grid = useMemo(() => {
    if (!history) return null
    // pad to whole weeks (columns start on Saturday), newest day last
    const cells = history.slice(-WEEKS * 7)
    const first = new Date(cells[0].date + 'T00:00:00')
    const leadPad = (first.getDay() - WEEK_START + 7) % 7
    const padded: (HistoryPoint | null)[] = [
      ...Array.from({ length: leadPad }, () => null),
      ...cells,
    ]
    const weeks: (HistoryPoint | null)[][] = []
    for (let i = 0; i < padded.length; i += 7) {
      weeks.push(padded.slice(i, i + 7))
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

  return (
    <Card>
      <h2 className="text-xs font-semibold tracking-widest text-dim uppercase">
        Activity heatmap
      </h2>

      {!grid ? (
        <div className="mt-4 space-y-2">
          <div className="flex gap-1">
            <Skeleton className="h-3 w-6 rounded" />
            {Array.from({ length: 18 }, (_, i) => (
              <Skeleton key={i} className="h-[88px] w-3 rounded-sm" />
            ))}
          </div>
        </div>
      ) : (
        <div className="mt-4 overflow-x-auto pb-1">
          <div className="w-max">
            {/* month labels along the top margin */}
            <div
              className="relative mb-1 h-3 text-[10px] leading-none text-dim"
              style={{ marginLeft: GUTTER }}
            >
              {monthLabels.map((l) => (
                <span
                  key={l.week}
                  className="absolute top-0 whitespace-nowrap"
                  style={{ left: l.week * PITCH }}
                >
                  {l.text}
                </span>
              ))}
            </div>

            <div className="flex" style={{ gap: GAP }}>
              {/* weekday labels down the left margin */}
              <div
                className="grid gap-1 text-right text-[10px] leading-none text-dim"
                style={{ width: GUTTER - GAP, gridTemplateRows: `repeat(7, ${CELL}px)` }}
              >
                {Array.from({ length: 7 }, (_, di) => (
                  <div key={di} className="flex items-center justify-end">
                    {DAY_LABELS[di] ?? ''}
                  </div>
                ))}
              </div>

              <div
                className="grid grid-flow-col gap-1"
                style={{ gridTemplateRows: `repeat(7, ${CELL}px)` }}
              >
                {grid.flatMap((week, wi) =>
                  week.map((day, di) => (
                    <div
                      key={`${wi}-${di}`}
                      title={
                        day
                          ? `${new Date(day.date + 'T00:00:00').toLocaleDateString(undefined, {
                              weekday: 'short',
                              month: 'short',
                              day: 'numeric',
                            })} — ${formatDuration(day.total_seconds)}`
                          : undefined
                      }
                      className="h-3 w-3 rounded-sm"
                      style={{
                        backgroundColor: day
                          ? LEVELS[levelFor(day.total_seconds, max)]
                          : EMPTY,
                      }}
                    />
                  )),
                )}
              </div>
            </div>

            {/* GitHub-style legend, bottom-right */}
            <div className="mt-1.5 flex items-center justify-end gap-1 text-[10px] text-dim">
              <span>less</span>
              {LEVELS.map((c) => (
                <span key={c} className="h-3 w-3 rounded-sm" style={{ backgroundColor: c }} />
              ))}
              <span>more</span>
            </div>
          </div>
        </div>
      )}
    </Card>
  )
}
