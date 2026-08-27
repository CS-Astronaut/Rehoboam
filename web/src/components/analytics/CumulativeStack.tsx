import { useMemo } from 'react'
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { formatDate, formatDuration, groupColor } from '../../lib/format'
import type { AnalyticsBundle } from '../../types'

export function CumulativeStack({ cumulative }: { cumulative: AnalyticsBundle['cumulative'] }) {
  const { data, groups } = useMemo(() => {
    const set = new Set<string>()
    const rows = [...cumulative]
      .sort((a, b) => a.date.localeCompare(b.date))
      .map((row) => {
        const out = { date: row.date } as Record<string, number> & { date: string }
        for (const [k, v] of Object.entries(row)) {
          if (k === 'date') continue
          out[k] = Number(v)
        }
        return out
      })
    for (const row of rows) for (const k of Object.keys(row)) if (k !== 'date') set.add(k)
    // fill gaps with 0 so stacking stays stable
    for (const row of rows) for (const g of set) row[g] ??= 0
    return { data: rows, groups: [...set] }
  }, [cumulative])

  return (
    <div>
      <h3 className="text-xs font-semibold tracking-widest text-dim uppercase">
        Cumulative hours by group
      </h3>
      <div className="mt-2 h-[180px]">
        {data.length < 2 ? (
          <p className="flex h-full items-center justify-center text-sm text-dim">
            not enough data in range
          </p>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={data} margin={{ top: 4, right: 4, bottom: 0, left: -22 }}>
              <CartesianGrid stroke="#2f334d" strokeDasharray="3 6" vertical={false} />
              <XAxis
                dataKey="date"
                tickFormatter={(v: string) => formatDate(v)}
                tick={{ fill: '#565f89', fontSize: 10 }}
                axisLine={{ stroke: '#2f334d' }}
                tickLine={false}
                minTickGap={28}
              />
              <YAxis
                tickFormatter={(v: number) => formatDuration(v)}
                tick={{ fill: '#565f89', fontSize: 10 }}
                axisLine={false}
                tickLine={false}
                width={58}
              />
              <Tooltip
                formatter={(v: unknown, name) => [
                  formatDuration(Number(v ?? 0)),
                  String(name),
                ]}
                labelFormatter={(l) =>
                  typeof l === 'string'
                    ? new Date(l + 'T00:00:00').toLocaleDateString(undefined, {
                        month: 'short',
                        day: 'numeric',
                      })
                    : String(l)
                }
                contentStyle={{
                  background: '#1f2335',
                  border: '1px solid #2f334d',
                  borderRadius: 8,
                }}
              />
              {groups.map((g) => (
                <Area
                  key={g}
                  type="monotone"
                  dataKey={g}
                  stackId="1"
                  isAnimationActive={false}
                  stroke={g === '(unmatched)' ? '#565f89' : groupColor(g)}
                  fill={g === '(unmatched)' ? '#565f89' : groupColor(g)}
                  fillOpacity={0.35}
                  strokeWidth={1.5}
                />
              ))}
            </AreaChart>
          </ResponsiveContainer>
        )}
      </div>
    </div>
  )
}
