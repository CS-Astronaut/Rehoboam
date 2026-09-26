import { useMemo, useState } from 'react'
import { usePolling } from '../hooks/usePolling'
import { api } from '../api'
import { dayLabel, formatDuration, formatTime, groupColor } from '../lib/format'
import { Skeleton } from './Skeleton'
import type { DayDetail } from '../types'
import { Card } from './TrackingCard'
import { MiniCalendar } from './MiniCalendar'

const SLOW_MS = 20000

function toKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

function shiftKey(key: string, days: number): string {
  const [y, m, d] = key.split('-').map(Number)
  const dt = new Date(y, m - 1, d + days)
  return toKey(dt)
}

export function DayTimeline() {
  const [selected, setSelected] = useState(() => toKey(new Date()))
  const [calOpen, setCalOpen] = useState(false)

  const isToday = selected === toKey(new Date())
  // fresh ticks matter for today; past days barely change
  const day = usePolling(() => api.day(selected), isToday ? SLOW_MS : 600000, [selected])

  const maxSeconds = useMemo(
    () => Math.max(0, ...(day.data?.tracked.map((t) => t.seconds) ?? [0])),
    [day],
  )

  const label = useMemo(() => {
    const [y, m, d] = selected.split('-').map(Number)
    return new Date(y, m - 1, d).toLocaleDateString(undefined, {
      weekday: 'long',
      month: 'long',
      day: 'numeric',
      year: 'numeric',
    })
  }, [selected])

  const detail: DayDetail | null = day.data

  return (
    <Card className="min-h-[300px]">
      {/* ── navigation row ─────────────────────────────────────────── */}
      <div className="relative flex items-center justify-center gap-3">
        <button
          type="button"
          aria-label="previous day"
          onClick={() => setSelected(shiftKey(selected, -1))}
          className="rounded-md border border-line px-2.5 py-1 text-sm text-dim transition-colors hover:border-blue/60 hover:text-blue"
        >
          ◀
        </button>

        <button
          type="button"
          onClick={() => setCalOpen((v) => !v)}
          title="open calendar"
          className={`flex min-w-[280px] items-center justify-center gap-2 rounded-md border px-3 py-1.5 text-sm font-semibold transition-colors ${
            calOpen ? 'border-blue bg-blue/10 text-blue' : 'border-line hover:border-blue/60'
          }`}
        >
          {label}
          <span className="text-[10px] opacity-60">▾</span>
        </button>

        <button
          type="button"
          aria-label="next day"
          disabled={isToday}
          onClick={() => setSelected(shiftKey(selected, 1))}
          className="rounded-md border border-line px-2.5 py-1 text-sm text-dim transition-colors enabled:hover:border-blue/60 enabled:hover:text-blue disabled:cursor-not-allowed disabled:opacity-30"
        >
          ▶
        </button>

        {!isToday && (
          <button
            type="button"
            onClick={() => setSelected(toKey(new Date()))}
            className="absolute right-0 rounded-full border border-green/40 bg-green/10 px-2.5 py-0.5 text-xs font-medium text-green transition-opacity hover:opacity-80"
          >
            Today
          </button>
        )}

        {calOpen && (
          <MiniCalendar
            value={selected}
            onPick={(key) => {
              setSelected(key)
              setCalOpen(false)
            }}
            onClose={() => setCalOpen(false)}
          />
        )}
      </div>

      {/* ── summary line ───────────────────────────────────────────── */}
      <p className="mt-4 text-center text-xs text-dim">
        {day.error ? (
          <span className="text-red">failed to load — {day.error}</span>
        ) : detail ? (
          <>
            tracked{' '}
            <span className="font-mono tabular-nums text-cyan">
              {formatDuration(detail.total_seconds)}
            </span>
            {' · '}
            completed{' '}
            <span className="font-mono tabular-nums text-fg">{detail.completed.length}</span>{' '}
            task{detail.completed.length === 1 ? '' : 's'}
            {!isToday && ' · past day'}
          </>
        ) : (
          'loading…'
        )}
      </p>

      {/* ── body (fixed floor height so day switches never jump) ───── */}
      <div className="min-h-[190px]">
        {!detail ? (
          <div className="mt-4 grid grid-cols-1 gap-x-8 gap-y-5 md:grid-cols-2">
            <div className="space-y-2">
              <Skeleton className="h-3 w-24 rounded" />
              <Skeleton className="h-4 w-full rounded" rows={4} gap="gap-2" />
            </div>
            <div className="space-y-2">
              <Skeleton className="h-3 w-24 rounded" />
              <Skeleton className="h-4 w-full rounded" rows={3} gap="gap-2" />
            </div>
          </div>
        ) : detail.total_seconds === 0 && detail.completed.length === 0 ? (
          <p className="flex h-full items-center justify-center text-sm text-dim">
            Nothing tracked or completed on {dayLabel(detail.date).toLowerCase()}.
          </p>
        ) : (
          <div className="mt-4 grid grid-cols-1 gap-x-8 gap-y-5 md:grid-cols-2">
          {/* tracked */}
          <section>
            <h3 className="mb-2 border-b border-line/60 pb-1 text-[11px] font-semibold tracking-wider text-dim uppercase">
              Tracked time
            </h3>
            {detail.tracked.length === 0 && detail.unmatched_seconds === 0 ? (
              <p className="py-3 text-center text-xs text-dim">no tracking this day</p>
            ) : (
              <ul className="space-y-1">
                {detail.tracked.map((t) => (
                  <li key={t.task_id} className="py-0.5">
                    <div className="flex items-baseline gap-2">
                      <span className="min-w-0 truncate text-sm" title={t.description}>
                        {t.description}
                      </span>
                      <span
                        className="shrink-0 rounded px-1 py-px text-[10px] font-medium text-bg-deep"
                        style={{ backgroundColor: groupColor(t.group_name) }}
                      >
                        {t.group_name}
                      </span>
                      <span className="ml-auto shrink-0 font-mono text-xs tabular-nums text-cyan">
                        {formatDuration(t.seconds)}
                      </span>
                    </div>
                    <div className="mt-1 h-1 overflow-hidden rounded-full bg-line/50">
                      <div
                        className="h-full rounded-full"
                        style={{
                          width: `${Math.max(4, (t.seconds / Math.max(maxSeconds, 1)) * 100)}%`,
                          backgroundColor: groupColor(t.group_name),
                        }}
                      />
                    </div>
                  </li>
                ))}
                {detail.unmatched_seconds > 0 && (
                  <li className="flex items-baseline gap-2 py-0.5 text-dim">
                    <span className="text-sm italic">(unmatched intervals)</span>
                    <span className="ml-auto shrink-0 font-mono text-xs tabular-nums text-yellow/70">
                      {formatDuration(detail.unmatched_seconds)}
                    </span>
                  </li>
                )}
              </ul>
            )}
          </section>

          {/* completed */}
          <section>
            <h3 className="mb-2 border-b border-line/60 pb-1 text-[11px] font-semibold tracking-wider text-dim uppercase">
              Completed
            </h3>
            {detail.completed.length === 0 ? (
              <p className="py-3 text-center text-xs text-dim">nothing finished this day</p>
            ) : (
              <ul className="space-y-0.5">
                {detail.completed.map((t) => (
                  <li
                    key={t.id}
                    title={`${t.description}\n#id ${t.id}`}
                    className="flex items-baseline gap-2 rounded-md px-2 py-1.5 hover:bg-panel-hover/50"
                  >
                    <span className="shrink-0 text-xs font-bold text-green">✓</span>
                    <span className="min-w-0 truncate text-sm text-fg/90 line-through decoration-dim/50">
                      {t.description}
                    </span>
                    <span
                      className="shrink-0 rounded px-1 py-px text-[10px] font-medium text-bg-deep"
                      style={{ backgroundColor: groupColor(t.group_name) }}
                    >
                      {t.group_name}
                    </span>
                    <span className="ml-auto shrink-0 font-mono text-[11px] tabular-nums text-dim">
                      done {formatTime(t.updated_at)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
        )}
      </div>
    </Card>
  )
}
