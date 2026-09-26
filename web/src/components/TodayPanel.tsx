import { useMemo } from 'react'
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts'
import { formatDuration, groupColor } from '../lib/format'
import type { LiveState } from '../types'
import { Card } from './TrackingCard'

interface Props {
  live: LiveState | null
}

export function TodayPanel({ live }: Props) {
  const byGroup = useMemo(() => {
    const map = new Map<string, number>()
    for (const t of live?.tasks ?? []) {
      map.set(t.group, (map.get(t.group) ?? 0) + t.run_seconds)
    }
    return [...map.entries()]
      .map(([name, seconds]) => ({ name, seconds }))
      .sort((a, b) => b.seconds - a.seconds)
  }, [live])

  const topTasks = useMemo(
    () =>
      (live?.tasks ?? [])
        .filter((t) => t.run_seconds > 0)
        .sort((a, b) => b.run_seconds - a.run_seconds)
        .slice(0, 6),
    [live],
  )

  const chartData = byGroup.filter((g) => g.seconds > 0)

  return (
    <Card>
      <h2 className="text-xs font-semibold tracking-widest text-dim uppercase">
        Today by group
      </h2>
      {live && live.today_total_seconds > 0 && (
        <p className="mt-0.5 font-mono text-xs tabular-nums text-cyan">
          {formatDuration(live.today_total_seconds)} total
        </p>
      )}
      {chartData.length === 0 ? (
        <div className="flex h-[180px] items-center justify-center text-sm text-dim">
          No tracked time today yet
        </div>
      ) : (
        <div className="mt-2 flex items-center gap-2">
          <div className="h-[180px] w-[180px] shrink-0">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={chartData}
                  dataKey="seconds"
                  nameKey="name"
                  innerRadius="62%"
                  outerRadius="92%"
                  paddingAngle={2}
                  strokeWidth={0}
                  isAnimationActive={false}
                >
                  {chartData.map((entry) => (
                    <Cell key={entry.name} fill={groupColor(entry.name)} />
                  ))}
                </Pie>
                <Tooltip
                  formatter={(value: unknown) => [
                    formatDuration(Number(value ?? 0)),
                    'tracked',
                  ]}
                  contentStyle={{
                    background: '#1f2335',
                    border: '1px solid #2f334d',
                    borderRadius: 8,
                    color: '#c0caf5',
                  }}
                  itemStyle={{ color: '#c0caf5' }}
                />
              </PieChart>
            </ResponsiveContainer>
          </div>
          <ul className="min-w-0 flex-1 space-y-1.5 overflow-hidden">
            {chartData.map((g) => (
              <li key={g.name} className="flex items-center gap-2 text-sm">
                <span
                  className="h-2.5 w-2.5 shrink-0 rounded-full"
                  style={{ backgroundColor: groupColor(g.name) }}
                />
                <span className="truncate" title={g.name}>
                  {g.name}
                </span>
                <span className="ml-auto shrink-0 font-mono text-xs tabular-nums text-dim">
                  {formatDuration(g.seconds)}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {topTasks.length > 0 && (
        <>
          <h3 className="mt-4 mb-2 text-xs font-semibold tracking-widest text-dim uppercase">
            Top tasks today
          </h3>
          <ul className="space-y-1.5">
            {topTasks.map((t) => (
              <li key={t.id} className="flex items-baseline gap-2 text-sm">
                <span
                  className="shrink-0 rounded px-1 py-px text-[10px] font-medium text-bg-deep"
                  style={{ backgroundColor: groupColor(t.group) }}
                >
                  {t.group}
                </span>
                <span className="truncate text-fg/90" title={t.description}>
                  {t.description}
                </span>
                <span className="ml-auto shrink-0 font-mono text-xs tabular-nums text-dim">
                  {formatDuration(t.run_seconds)}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </Card>
  )
}
