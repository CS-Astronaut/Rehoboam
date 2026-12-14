import { useEffect, useState } from 'react'
import { api } from '../api'
import { formatClock, formatTime, groupColor } from '../lib/format'
import { Skeleton } from './Skeleton'
import type { LiveState } from '../types'

interface Props {
  live: LiveState | null
  error: string | null
  fetchedAt: number | null
  refreshLive: () => void
  refreshBoard: () => void
}

export function TrackingCard({
  live,
  error,
  fetchedAt,
  refreshLive,
  refreshBoard,
}: Props) {
  const [now, setNow] = useState(() => Date.now())
  const [busy, setBusy] = useState<'stop' | 'finish' | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])

  useEffect(() => {
    if (!actionError) return
    const timer = setTimeout(() => setActionError(null), 4500)
    return () => clearTimeout(timer)
  }, [actionError])

  if (error && !live) {
    return (
      <Card className="!p-4">
        <div className="flex h-full min-h-[140px] items-center justify-center text-dim">
          API unreachable — {error}
        </div>
      </Card>
    )
  }
  if (!live) {
    return (
      <Card className="!p-4">
        <div className="flex h-full flex-col justify-between gap-3">
          <div className="space-y-2">
            <Skeleton className="h-3 w-28 rounded" />
            <Skeleton className="h-5 w-3/4 rounded" />
          </div>
          <div className="flex items-end justify-between gap-4">
            <Skeleton className="h-9 w-32 rounded" />
            <div className="space-y-1 text-right">
              <Skeleton className="h-3 w-20 rounded" />
              <Skeleton className="h-5 w-24 rounded" />
            </div>
          </div>
        </div>
      </Card>
    )
  }

  const active = live.tasks.find((t) => t.is_active) ?? null
  // tick locally from the fetch moment so the timer stays smooth between polls
  const drift = fetchedAt !== null ? Math.max(0, Math.floor((now - fetchedAt) / 1000)) : 0
  const elapsed = live.tracking ? live.elapsed_seconds + drift : 0

  const handleStop = async () => {
    if (busy) return
    setBusy('stop')
    setActionError(null)
    try {
      await api.stopTimew()
      refreshLive()
      refreshBoard()
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'failed to stop tracking')
    } finally {
      setBusy(null)
    }
  }

  const handleFinish = async () => {
    if (!active || busy) return
    setBusy('finish')
    setActionError(null)
    try {
      await api.stopTimew()
      await api.widgetTaskDone(active.id)
      refreshLive()
      refreshBoard()
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'failed to finish task')
    } finally {
      setBusy(null)
    }
  }

  return (
    <Card className="!p-4">
      <div className="flex h-full flex-col justify-between gap-3">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <p className="text-xs font-semibold tracking-widest text-dim uppercase">
                {live.tracking ? 'Now tracking' : 'Idle — nothing tracked'}
              </p>
              {active && (
                <span
                  className="shrink-0 rounded px-1.5 py-px text-[10px] font-medium text-bg-deep"
                  style={{ backgroundColor: groupColor(active.group) }}
                >
                  {active.group}
                </span>
              )}
            </div>
            {active ? (
              <p
                className="mt-1.5 truncate text-base font-semibold"
                title={active.description}
              >
                {active.description}
              </p>
            ) : (
              <p className="mt-1.5 text-sm text-dim">
                Hover a Kanban task card and click ▶ to start tracking
              </p>
            )}
          </div>
          <div
            className={`mt-1 h-2.5 w-2.5 shrink-0 rounded-full ${
              live.tracking
                ? 'bg-green shadow-[0_0_8px_rgba(158,206,106,0.6)]'
                : 'bg-line'
            }`}
          />
        </div>

        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex items-baseline gap-3">
            <p className="font-mono text-3xl font-bold tabular-nums text-fg">
              {formatClock(elapsed)}
            </p>
            {active && live.started_at && (
              <p className="text-xs text-dim">
                started {formatTime(live.started_at)}
              </p>
            )}
          </div>

          <div className="flex items-center gap-2">
            {live.tracking && (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={() => void handleStop()}
                  title="Stop active Timewarrior session"
                  className="rounded-md border border-red/45 bg-red/10 px-2.5 py-1 text-xs font-medium text-red transition-colors hover:bg-red/20 disabled:opacity-50"
                >
                  {busy === 'stop' ? 'Stopping…' : 'Stop'}
                </button>
                {active && (
                  <button
                    type="button"
                    disabled={busy !== null}
                    onClick={() => void handleFinish()}
                    title="Stop tracking and mark this task done"
                    className="rounded-md border border-green/45 bg-green/10 px-2.5 py-1 text-xs font-medium text-green transition-colors hover:bg-green/20 disabled:opacity-50"
                  >
                    {busy === 'finish' ? 'Finishing…' : 'Finish Task'}
                  </button>
                )}
              </div>
            )}
            <div className="pl-2 text-right">
              <p className="text-[10px] font-semibold tracking-widest text-dim uppercase">
                Today total
              </p>
              <p className="font-mono text-lg leading-tight tabular-nums text-cyan">
                {formatClock(Math.max(0, live.today_total_seconds + (live.tracking ? drift : 0)))}
              </p>
            </div>
          </div>
        </div>

        {actionError && (
          <p className="text-xs text-red">{actionError}</p>
        )}
      </div>
    </Card>
  )
}

export function Card({
  children,
  className = '',
  onMouseEnter,
  onMouseLeave,
}: {
  children: React.ReactNode
  className?: string
  onMouseEnter?: () => void
  onMouseLeave?: () => void
}) {
  return (
    <section
      className={`rounded-xl border border-line bg-panel p-5 shadow-lg ${className}`}
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
    >
      {children}
    </section>
  )
}
