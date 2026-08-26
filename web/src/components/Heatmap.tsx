import { useMemo } from 'react'
import { formatDate, formatDuration } from '../lib/format'
import type { HistoryPoint } from '../types'
import { Card } from './TrackingCard'

const WEEKS = 18

/** First weekday of a heatmap column — Saturday (JS getDay(): Sun=0 … Sat=6). */
const WEEK_START = 6

// Tokyo Night heat ramp
const LEVELS = ['#1f2335', '#283457', '#3b4261', '#4159a8', '#7aa2f7']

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

  return (
    <Card>
      <div className="flex items-center justify-between">
        <h2 className="text-xs font-semibold tracking-widest text-dim uppercase">
          Activity heatmap
        </h2>
        <div className="flex items-center gap-1 text-xs text-dim">
          less
          {LEVELS.map((c) => (
            <span key={c} className="h-3 w-3 rounded-sm" style={{ backgroundColor: c }} />
          ))}
          more
        </div>
      </div>

      {!grid ? (
        <div className="mt-4 flex h-[150px] items-center justify-center text-sm text-dim">
          Loading…
        </div>
      ) : (
        <div className="mt-4 overflow-x-auto pb-1">
          <div className="grid w-max grid-flow-col gap-1" style={{ gridTemplateRows: 'repeat(7, 12px)' }}>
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
                  className={`h-3 w-3 rounded-sm ${
                    !day ? 'opacity-30 outline outline-line/40' : ''
                  }`}
                  style={{
                    backgroundColor: day ? LEVELS[levelFor(day.total_seconds, max)] : 'transparent',
                  }}
                />
              )),
            )}
          </div>
          <div className="mt-1 flex w-max justify-between text-[10px] text-dim">
            <span>
              {grid[0]?.find(Boolean)?.date &&
                formatDate(grid[0].find(Boolean)!.date)}
            </span>
            <span>today</span>
          </div>
        </div>
      )}
    </Card>
  )
}
