import { formatDuration } from '../../lib/format'
import type { KpiSummary } from '../../types'

function Delta({ cur, prev }: { cur: number; prev: number }) {
  if (prev <= 0) return <span className="text-[11px] text-dim">first period</span>
  const pct = Math.round(((cur - prev) / prev) * 100)
  if (pct === 0) return <span className="text-[11px] text-dim">flat vs prev</span>
  return (
    <span className={`text-[11px] tabular-nums ${pct > 0 ? 'text-green' : 'text-red'}`}>
      {pct > 0 ? '▲' : '▼'} {Math.abs(pct)}% vs prev
    </span>
  )
}

interface TileProps {
  label: string
  value: string
  sub: React.ReactNode
}

function Tile({ label, value, sub }: TileProps) {
  return (
    <div className="rounded-lg border border-line bg-panel px-3 py-2.5">
      <p className="text-[10px] font-semibold uppercase tracking-widest text-dim">
        {label}
      </p>
      <p className="mt-1 font-mono text-xl font-semibold tabular-nums text-fg">
        {value}
      </p>
      <div className="mt-0.5 min-h-4">{sub}</div>
    </div>
  )
}

export function KpiStrip({ kpi, days }: { kpi: KpiSummary; days: number }) {
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
      <Tile
        label={`Tracked · ${days}d`}
        value={formatDuration(kpi.total_seconds)}
        sub={<Delta cur={kpi.total_seconds} prev={kpi.prev_total_seconds} />}
      />
      <Tile
        label="Daily average"
        value={formatDuration(kpi.daily_avg_seconds)}
        sub={
          <span className="text-[11px] text-dim">
            {kpi.active_days}/{days} days active
          </span>
        }
      />
      <Tile
        label="Sessions"
        value={String(kpi.sessions)}
        sub={
          kpi.avg_session_seconds > 0 ? (
            <span className="text-[11px] text-dim">
              {formatDuration(kpi.avg_session_seconds)} avg
            </span>
          ) : (
            <span className="text-[11px] text-dim">—</span>
          )
        }
      />
      <Tile
        label="Streak"
        value={`${kpi.streak}d`}
        sub={
          <span className="text-[11px] text-dim">
            {kpi.streak > 0 ? 'consecutive active days' : 'quiet at the moment'}
          </span>
        }
      />
      <Tile
        label="Completed"
        value={String(kpi.completed_in_window)}
        sub={
          <Delta
            cur={kpi.completed_in_window}
            prev={kpi.prev_completed_in_window}
          />
        }
      />
    </div>
  )
}