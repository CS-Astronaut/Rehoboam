import { formatDate, formatDuration, groupColor } from '../../lib/format'
import type { AnalyticsBundle } from '../../types'

export function Leaderboard({ rows }: { rows: AnalyticsBundle['leaderboard'] }) {
  const max = Math.max(1, ...rows.map((r) => r.total_seconds))

  return (
    <div>
      <h3 className="text-xs font-semibold tracking-widest text-dim uppercase">
        All-time leaderboard
      </h3>
      {rows.length === 0 ? (
        <p className="mt-4 text-sm text-dim">nothing tracked yet</p>
      ) : (
        <ol className="mt-2 space-y-1">
          {rows.map((r, i) => (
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
                    width: `${Math.max(6, (r.total_seconds / max) * 100)}%`,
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
                {formatDuration(r.total_seconds)}
              </span>
              <span className="w-16 shrink-0 text-right font-mono text-[10px] tabular-nums text-dim">
                {r.last_tracked ? formatDate(r.last_tracked) : '—'}
              </span>
            </li>
          ))}
        </ol>
      )}
    </div>
  )
}
