import { useEffect, useState } from 'react'
import { formatClock, groupColor } from '../lib/format'
import type { LiveState } from '../types'

interface Props {
  live: LiveState | null
  error: string | null
  fetchedAt: number | null
}

export function TrackingCard({ live, error, fetchedAt }: Props) {
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])

  if (error && !live) {
    return (
      <Card>
        <div className="flex h-full items-center justify-center text-dim">
          API unreachable — {error}
        </div>
      </Card>
    )
  }
  if (!live) {
    return (
      <Card>
        <div className="h-full animate-pulse" />
      </Card>
    )
  }

  const active = live.tasks.find((t) => t.is_active) ?? null
  // tick locally from the fetch moment so the timer stays smooth between polls
  const drift = fetchedAt !== null ? Math.max(0, Math.floor((now - fetchedAt) / 1000)) : 0
  const elapsed = live.tracking ? live.elapsed_seconds + drift : 0

  return (
    <Card>
      <div className="flex h-full flex-col justify-between gap-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-semibold tracking-widest text-dim uppercase">
              {live.tracking ? 'Now tracking' : 'Idle — nothing tracked'}
            </p>
            {active ? (
              <p
                className="mt-2 truncate text-lg font-semibold"
                title={active.description}
              >
                {active.description}
              </p>
            ) : (
              <p className="mt-2 text-lg text-dim">Pick a task in the TUI or widget</p>
            )}
            {active && (
              <span
                className="mt-2 inline-block rounded px-1.5 py-0.5 text-xs font-medium text-bg-deep"
                style={{ backgroundColor: groupColor(active.group) }}
              >
                {active.group}
              </span>
            )}
          </div>
          <div
            className={`mt-1 h-3 w-3 shrink-0 rounded-full ${
              live.tracking ? 'animate-pulse bg-green' : 'bg-line'
            }`}
          />
        </div>

        <div className="flex items-end justify-between gap-4">
          <div>
            <p className="font-mono text-4xl font-bold tabular-nums text-fg">
              {formatClock(elapsed)}
            </p>
            {active && live.started_at && (
              <p className="mt-1 text-xs text-dim">
                started {new Date(live.started_at.replace(' ', 'T')).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
              </p>
            )}
          </div>
          <div className="text-right">
            <p className="text-xs font-semibold tracking-widest text-dim uppercase">
              Today total
            </p>
            <p className="font-mono text-xl tabular-nums text-cyan">
              {formatClock(Math.max(0, live.today_total_seconds + (live.tracking ? drift : 0)))}
            </p>
          </div>
        </div>
      </div>
    </Card>
  )
}

export function Card({
  children,
  className = '',
}: {
  children: React.ReactNode
  className?: string
}) {
  return (
    <section
      className={`rounded-xl border border-line bg-panel p-5 shadow-lg ${className}`}
    >
      {children}
    </section>
  )
}
