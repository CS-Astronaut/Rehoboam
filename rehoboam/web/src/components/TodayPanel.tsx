import { useEffect, useMemo, useState } from 'react'
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts'
import { formatClock, formatDuration, formatHoursMinutes, groupColor } from '../lib/format'
import type { LiveState } from '../types'
import { Card } from './TrackingCard'

interface Props {
  live: LiveState | null
  fetchedAt: number | null
}

export function TodayPanel({ live, fetchedAt }: Props) {
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    if (!live?.tracking) return
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [live?.tracking])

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
        .slice(0, 5),
    [live],
  )

  const chartData = byGroup.filter((g) => g.seconds > 0)
  const drift = live?.tracking && fetchedAt !== null ? Math.max(0, Math.floor((now - fetchedAt) / 1000)) : 0
  const todayTotalSeconds = Math.max(0, (live?.today_total_seconds ?? 0) + drift)

  const donutData =
    chartData.length > 0
      ? chartData.map((entry) => ({ ...entry, color: groupColor(entry.name) }))
      : todayTotalSeconds > 0
        ? [{ name: 'tracked', seconds: todayTotalSeconds, color: '#2f334d' }]
        : []

  return (
    <Card className="!px-4 !py-3.5">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)]">
        <div className="min-w-0">
          <h2 className="text-xs font-semibold tracking-widest text-dim uppercase">
            Today by group
          </h2>
          {donutData.length === 0 ? (
            <div className="flex h-[132px] items-center justify-center text-xs text-dim">
              No tracked time today yet
            </div>
          ) : (
            <div className="mt-2 flex items-center gap-2.5">
              <div
                className="relative h-[132px] w-[132px] shrink-0"
                title={`Today total: ${formatClock(todayTotalSeconds)}`}
              >
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={donutData}
                      dataKey="seconds"
                      nameKey="name"
                      innerRadius="64%"
                      outerRadius="92%"
                      paddingAngle={donutData.length > 1 ? 2 : 0}
                      strokeWidth={0}
                      isAnimationActive={false}
                    >
                      {donutData.map((entry) => (
                        <Cell key={entry.name} fill={entry.color} />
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
                <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
                  <span className="text-[8px] leading-none font-semibold tracking-wider text-dim uppercase">
                    Today total
                  </span>
                  <span className="mt-1 font-mono text-base leading-none font-bold tabular-nums text-cyan">
                    {formatHoursMinutes(todayTotalSeconds)}
                  </span>
                </div>
              </div>
              {chartData.length > 0 && (
                <ul className="no-scrollbar max-h-[132px] min-w-0 flex-1 space-y-1 overflow-y-auto">
                  {chartData.map((g) => (
                    <li key={g.name} className="flex items-center gap-1.5 text-xs">
                      <span
                        className="h-2 w-2 shrink-0 rounded-full"
                        style={{ backgroundColor: groupColor(g.name) }}
                      />
                      <span className="truncate" title={g.name}>
                        {g.name}
                      </span>
                      <span className="ml-auto shrink-0 font-mono text-[11px] tabular-nums text-dim">
                        {formatDuration(g.seconds)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>

        <div className="min-w-0 sm:border-l sm:border-line/60 sm:pl-4">
          <h3 className="text-xs font-semibold tracking-widest text-dim uppercase">
            Top tasks today
          </h3>
          {topTasks.length === 0 ? (
            <div className="flex h-[132px] items-center justify-center text-xs text-dim">
              No tasks logged today
            </div>
          ) : (
            <ul className="mt-2 space-y-1.5">
              {topTasks.map((t) => (
                <li key={t.id} className="flex items-baseline gap-1.5 text-xs">
                  <span
                    className="shrink-0 rounded px-1 py-px text-[9px] font-medium text-bg-deep"
                    style={{ backgroundColor: groupColor(t.group) }}
                  >
                    {t.group}
                  </span>
                  <span className="truncate text-fg/90" title={t.description}>
                    {t.description}
                  </span>
                  <span className="ml-auto shrink-0 font-mono text-[11px] tabular-nums text-dim">
                    {formatDuration(t.run_seconds)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </Card>
  )
}
