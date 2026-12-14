import { useMemo, useState } from 'react'
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { formatDate, formatDuration } from '../lib/format'
import { Skeleton } from './Skeleton'
import type { HistoryPoint } from '../types'
import { Card } from './TrackingCard'

const RANGES = [7, 14, 30] as const

interface Props {
  history: HistoryPoint[] | null
}

export function HistoryChart({ history }: Props) {
  const [days, setDays] = useState<(typeof RANGES)[number]>(14)

  const data = useMemo(() => history?.slice(-days) ?? [], [history, days])
  const total = useMemo(
    () => data.reduce((acc, d) => acc + d.total_seconds, 0),
    [data],
  )
  const activeDays = useMemo(
    () => data.filter((d) => d.total_seconds > 0).length,
    [data],
  )

  return (
    <Card>
      <div className="flex items-center justify-between">
        <h2 className="text-xs font-semibold tracking-widest text-dim uppercase">
          Daily tracked time
        </h2>
        <div className="flex gap-1">
          {RANGES.map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => setDays(r)}
              className={`rounded px-2 py-0.5 text-xs transition-colors ${
                days === r
                  ? 'bg-blue/20 font-semibold text-blue'
                  : 'text-dim hover:text-fg'
              }`}
            >
              {r}d
            </button>
          ))}
        </div>
      </div>

      <p className="mt-1 text-sm text-dim">
        <span className="font-mono tabular-nums text-fg">{formatDuration(total)}</span>{' '}
        over {activeDays}/{data.length || days} active days
      </p>

      <div className="mt-3 h-[200px]">
        {history === null ? (
          <Skeleton className="h-full w-full rounded-lg" />
        ) : data.length === 0 ? (
          <div className="flex h-full items-center justify-center text-sm text-dim">
            No history
          </div>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={data} margin={{ top: 4, right: 4, bottom: 0, left: -18 }}>
              <defs>
                <linearGradient id="timeGradient" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#7aa2f7" stopOpacity={0.5} />
                  <stop offset="100%" stopColor="#7aa2f7" stopOpacity={0.04} />
                </linearGradient>
              </defs>
              <CartesianGrid stroke="#2f334d" strokeDasharray="3 6" vertical={false} />
              <XAxis
                dataKey="date"
                tickFormatter={(v: string) => formatDate(v)}
                tick={{ fill: '#8690bd', fontSize: 11 }}
                axisLine={{ stroke: '#2f334d' }}
                tickLine={false}
                minTickGap={24}
              />
              <YAxis
                tickFormatter={(v: number) => formatDuration(v)}
                tick={{ fill: '#8690bd', fontSize: 11 }}
                axisLine={false}
                tickLine={false}
                width={64}
              />
              <Tooltip
                formatter={(value: unknown) => [
                  formatDuration(Number(value ?? 0)),
                  'tracked',
                ]}
                labelFormatter={(label) =>
                  typeof label === 'string'
                    ? new Date(label + 'T00:00:00').toLocaleDateString(undefined, {
                        weekday: 'short',
                        month: 'short',
                        day: 'numeric',
                      })
                    : String(label)
                }
                contentStyle={{
                  background: '#1f2335',
                  border: '1px solid #2f334d',
                  borderRadius: 8,
                }}
                labelStyle={{ color: '#c0caf5' }}
                itemStyle={{ color: '#7aa2f7' }}
                cursor={{ stroke: '#8690bd', strokeDasharray: '3 3' }}
              />
              <Area
                type="monotone"
                dataKey="total_seconds"
                stroke="#7aa2f7"
                strokeWidth={2}
                fill="url(#timeGradient)"
                isAnimationActive={false}
              />
            </AreaChart>
          </ResponsiveContainer>
        )}
      </div>
    </Card>
  )
}
