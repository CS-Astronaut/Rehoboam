import { useMemo } from 'react'
import { dayLabel, formatDuration } from '../../lib/format'
import type { WeekDayRow } from '../../types'

const HOURS = Array.from({ length: 24 }, (_, i) => i)

// GitHub-style Tokyo Night ramp — level 0 stays visible on the panel bg
// (#1f2335 would vanish against it)
const LEVELS = ['#24283b', '#3b2f6b', '#5d4a9c', '#8f7bd8', '#bb9af7']

function levelFor(seconds: number, max: number): number {
  if (seconds <= 0) return 0
  const ratio = seconds / Math.max(max, 1)
  if (ratio < 0.25) return 1
  if (ratio < 0.5) return 2
  if (ratio < 0.85) return 3
  return 4
}

/** Fixed last-7-local-days heatmap — rows are dates (today bottom-most),
 *  columns are hours of day; independent of the tab's range selector. */
export function PunchCard({ days }: { days: WeekDayRow[] }) {
  const levelMax = useMemo(
    () => Math.max(1, ...days.flatMap((d) => d.hours)),
    [days],
  )

  const busiest = useMemo(() => {
    // plain loops keep TS narrowing happy (assignments in forEach callbacks
    // make the result read as `never`)
    let best: { date: string; hour: number; seconds: number } | null = null
    for (const row of days) {
      for (let hour = 0; hour < 24; hour++) {
        const secs = row.hours[hour] ?? 0
        if (secs <= 0) continue
        if (!best || secs > best.seconds) {
          best = { date: row.date, hour, seconds: secs }
        }
      }
    }
    return best
  }, [days])

  const busiestLabel = busiest
    ? new Date(busiest.date + 'T00:00:00').toLocaleDateString(undefined, {
        weekday: 'short',
        day: 'numeric',
      })
    : ''

  return (
    <div>
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="text-xs font-semibold uppercase tracking-widest text-dim">
          When do you work
        </h3>
        <p className="flex items-center gap-2 text-xs text-dim">
          <span className="rounded bg-blue/10 px-1.5 py-px text-[10px] text-blue">
            last 7 days
          </span>
          {busiest && (
            <>
              busiest:{' '}
              <span className="text-purple">
                {busiestLabel} · {String(busiest.hour).padStart(2, '0')}:00
              </span>
            </>
          )}
        </p>
      </div>

      {/* rows = calendar days (today bottom-most), columns = hours; the right
          gutter reports total time spent across each day */}
      <div className="mx-auto mt-4 w-full max-w-4xl">
        <div
          className="grid gap-[3px]"
          style={{ gridTemplateColumns: '6.75rem repeat(24, minmax(0, 1fr)) auto' }}
        >
          <span />
          {HOURS.map((h) => (
            <span key={`h-${h}`} className="text-center text-[9px] leading-none text-dim">
              {h % 3 === 0 ? h : ''}
            </span>
          ))}
          <span />
          {days.map((row) => {
            const label = dayLabel(row.date)
            return [
              <span
                key={`${row.date}-lbl`}
                className={`flex items-center self-stretch truncate pr-1.5 text-[11px] leading-none ${
                  label === 'Today' ? 'font-semibold text-fg/90' : 'text-dim'
                }`}
              >
                {label}
              </span>,
              ...HOURS.map((hour) => {
                const secs = row.hours[hour] ?? 0
                return (
                  <span
                    key={`t-${row.date}-${hour}`}
                    title={`${label} ${String(hour).padStart(2, '0')}:00 — ${
                      secs > 0 ? formatDuration(secs) : 'no tracking'
                    }`}
                    className="aspect-square w-full rounded-[3px]"
                    style={{ backgroundColor: LEVELS[levelFor(secs, levelMax)] }}
                  />
                )
              }),
              <span
                key={`${row.date}-sum`}
                className="flex items-center justify-end self-stretch pl-2 font-mono text-[11px] tabular-nums"
              >
                {row.total_seconds > 0 ? (
                  <span className="text-cyan">{formatDuration(row.total_seconds)}</span>
                ) : (
                  <span className="text-dim">—</span>
                )}
              </span>,
            ]
          })}
        </div>

        <div className="mt-3 flex items-center justify-end gap-1.5 text-[10px] text-dim">
          <span>less</span>
          {LEVELS.map((c) => (
            <span key={c} className="h-3 w-3 rounded-[3px]" style={{ backgroundColor: c }} />
          ))}
          <span>more</span>
        </div>
      </div>
    </div>
  )
}
