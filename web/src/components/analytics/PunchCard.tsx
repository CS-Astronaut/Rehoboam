import { useMemo } from 'react'
import { formatDuration } from '../../lib/format'
import type { PunchCell } from '../../types'

const HOURS = Array.from({ length: 24 }, (_, i) => i)
const DOW = ['Sa', 'Su', 'Mo', 'Tu', 'We', 'Th', 'Fr']

// same Tokyo Night ramp as the activity heatmap
const LEVELS = ['#1f2335', '#3b2f6b', '#5d4a9c', '#8f7bd8', '#bb9af7']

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

  return (
    <div>
      <div className="flex items-baseline justify-between">
        <h3 className="text-xs font-semibold tracking-widest text-dim uppercase">
          Punch card — weekday × hour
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

      <div className="mt-3 overflow-x-auto pb-1">
        <div className="w-max">
          <div className="mb-1 flex gap-[3px] pl-7">
            {HOURS.map((h) => (
              <span key={h} className="w-4 text-center text-[9px] text-dim">
                {h % 3 === 0 ? h : ''}
              </span>
            ))}
          </div>
          {DOW.map((label, dow) => (
            <div key={dow} className="flex items-center gap-[3px]">
              <span className="w-7 text-right text-[10px] text-dim">{label}</span>
              {HOURS.map((hour) => {
                const secs = grid.get(`${dow}-${hour}`) ?? 0
                return (
                  <span
                    key={hour}
                    title={
                      secs > 0
                        ? `${label} ${String(hour).padStart(2, '0')}:00 — ${formatDuration(secs)}`
                        : undefined
                    }
                    className="h-4 w-4 rounded-sm"
                    style={{
                      backgroundColor: LEVELS[levelFor(secs, Math.max(1, ...grid.values()))],
                    }}
                  />
                )
              })}
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
