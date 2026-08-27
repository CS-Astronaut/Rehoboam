import { useState } from 'react'
import { formatDate, formatDuration, groupColor } from '../../lib/format'
import type { AnalyticsBundle } from '../../types'

type Mode = 'window' | 'alltime'

export function Leaderboard({
  rows,
  days,
}: {
  rows: AnalyticsBundle['leaderboard']
  days: number
}) {
  const [mode, setMode] = useState<Mode>('window')
  const [showAll, setShowAll] = useState(false)

  const metricOf = (r: AnalyticsBundle['leaderboard'][number]) =>
    mode === 'window' ? r.window_seconds : r.alltime_seconds

  const sorted = rows.filter((r) => metricOf(r) > 0).sort((a, b) => metricOf(b) - metricOf(a))
  const max = Math.max(1, ...sorted.map(metricOf))
  const visible = showAll ? sorted : sorted.slice(0, 8)

  return (
    <div>
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-xs font-semibold uppercase tracking-widest text-dim">
          Top tasks · {mode === 'window' ? `last ${days}d` : 'all-time'}
        </h3>
        <div className="flex gap-1">
          {(['window', 'alltime'] as Mode[]).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setMode(m)}
              className={`rounded px-2 py-0.5 text-[11px] transition-colors ${
                mode === m
                  ? 'bg-blue/20 font-semibold text-blue'
                  : 'text-dim hover:text-fg'
              }`}
            >
              {m === 'window' ? `${days}d` : 'all-time'}
            </button>
          ))}
        </div>
      </div>

      {sorted.length === 0 ? (
        <p className="mt-4 text-sm text-dim">
          nothing tracked in this view yet
        </p>
      ) : (
        <>
          <ol className="mt-2 space-y-1">
            {visible.map((r, i) => (
              <li key={r.id} className="flex items-center gap-3 text-sm">
                <span
                  className={`w-5 shrink-0 text-right font-mono text-xs tabular-nums ${
                    i < 3 ? 'text-yellow' : 'text-dim'
                  }`}
                >
                  {i + 1}
                </span>
                <div className="relative h-6 min-w-0 flex-1 overflow-hidden rounded-md bg-bg-deep">
                  <div
                    className="absolute inset-y-0 left-0 rounded-md opacity-25"
                    style={{
                      width: `${Math.max(6, (metricOf(r) / max) * 100)}%`,
                      backgroundColor: groupColor(r.group_name),
                    }}
                  />
                  <div className="relative flex h-full items-center gap-2 px-2.5">
                    <span className="truncate" title={r.description}>
                      {r.description}
                      <span className="ml-2 text-[10px] text-dim">#{r.id}</span>
                    </span>
                    <span
                      className="ml-auto shrink-0 rounded px-1 py-px text-[10px] font-medium text-bg-deep"
                      style={{ backgroundColor: groupColor(r.group_name) }}
                    >
                      {r.group_name}
                    </span>
                  </div>
                </div>
                <span className="w-20 shrink-0 text-right font-mono text-xs tabular-nums text-cyan">
                  {formatDuration(metricOf(r))}
                </span>
                <span className="w-16 shrink-0 text-right font-mono text-[10px] tabular-nums text-dim">
                  {r.last_tracked ? formatDate(r.last_tracked) : '—'}
                </span>
              </li>
            ))}
          </ol>
          {sorted.length > 8 && (
            <button
              type="button"
              onClick={() => setShowAll((v) => !v)}
              className="mt-2 text-[11px] text-cyan hover:underline"
            >
              {showAll ? 'show less' : `show all (${sorted.length})`}
            </button>
          )}
          <p className="mt-1.5 text-[10px] text-dim">
            last-tracked column is all-time — stale front-runners stand out here
          </p>
        </>
      )}
    </div>
  )
}
