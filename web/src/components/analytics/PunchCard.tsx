import { useMemo } from 'react'
import { formatDuration } from '../../lib/format'
import type { PunchCell } from '../../types'

const HOURS = Array.from({ length: 24 }, (_, i) => i)
const DOW = ['Sa', 'Su', 'Mo', 'Tu', 'We', 'Th', 'Fr']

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

export function PunchCard({ cells }: { cells: PunchCell[] }) {
  const grid = useMemo(() => {
    const m = new Map<string, number>()
    let max = 0
    for (const c of cells) {
      m.set(`${c.dow}-${c.hour}`, c.seconds)
      max = Math.max(max, c.seconds)
    }
    return m
  }, [cells])

  const busiest = useMemo(() => {
    let best: PunchCell | null = null
    for (const c of cells) if (!best || c.seconds > best.seconds) best = c
    return best
  }, [cells])

  const levelMax = Math.max(1, ...grid.values())

  return (
    <div>
      <div className="flex items-baseline justify-between">
        <h3 className="text-xs font-semibold uppercase tracking-widest text-dim">
          When do you work
        </h3>
        {busiest && busiest.seconds > 0 && (
          <p className="text-xs text-dim">
            busiest:{' '}
            <span className="text-purple">
              {DOW[busiest.dow]} {String(busiest.hour).padStart(2, '0')}:00
            </span>
          </p>
        )}
      </div>

      {/* GitHub-style weekday × hour grid — every tile rendered, squares that
          scale with the card width, empty cells explicitly visible */}
      <div className="mx-auto mt-4 w-full max-w-3xl">
        <div
          className="grid gap-[3px]"
          style={{ gridTemplateColumns: '1.75rem repeat(24, minmax(0, 1fr))' }}
        >
          <span />
          {HOURS.map((h) => (
            <span key={`h-${h}`} className="text-center text-[9px] leading-none text-dim">
              {h % 3 === 0 ? h : ''}
            </span>
          ))}
          {DOW.map((label, dow) => [
            <span
              key={`${label}-lbl`}
              className="flex items-center justify-end self-stretch pr-1.5 text-[10px] leading-none text-dim"
            >
              {label}
            </span>,
            ...HOURS.map((hour) => {
              const secs = grid.get(`${dow}-${hour}`) ?? 0
              return (
                <span
                  key={`t-${dow}-${hour}`}
                  title={`${label} ${String(hour).padStart(2, '0')}:00 — ${
                    secs > 0 ? formatDuration(secs) : 'no tracking'
                  }`}
                  className="aspect-square w-full rounded-[3px]"
                  style={{ backgroundColor: LEVELS[levelFor(secs, levelMax)] }}
                />
              )
            }),
          ])}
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
