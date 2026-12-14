import { useMemo, useState } from 'react'
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { formatDate, formatDuration, formatShortDuration } from '../lib/format'
import { Skeleton } from './Skeleton'
import type { HistoryPoint } from '../types'
import { Card } from './TrackingCard'

const RANGES = [7, 14, 30] as const

const NICE_Y_STEPS = [
  60, 120, 300, 600, 900, 1800, 3600, 7200, 10800, 14400, 21600, 28800, 43200,
] as const

/** Snap Y-axis ceiling and ticks to clean intervals (e.g. 30m, 1h, 2h, 4h, 6h). */
function computeYAxisScale(maxSeconds: number): { domainMax: number; ticks: number[] } {
  if (maxSeconds <= 0) {
    return { domainMax: 3600, ticks: [0, 1800, 3600] }
  }
  if (maxSeconds <= 60) {
    return { domainMax: 60, ticks: [0, 30, 60] }
  }
  const maxIntervals = 4
  const step =
    NICE_Y_STEPS.find((s) => Math.ceil(maxSeconds / s) <= maxIntervals) ??
    Math.ceil(maxSeconds / (3600 * maxIntervals)) * 3600
  const count = Math.max(2, Math.ceil(maxSeconds / step))
  const ticks: number[] = []
  for (let i = 0; i <= count; i++) {
    ticks.push(i * step)
  }
  return { domainMax: count * step, ticks }
}

function formatAxisTick(seconds: number): string {
  if (seconds <= 0) return '0m'
  if (seconds < 60) return `${seconds}s`
  if (seconds < 3600) return `${Math.round(seconds / 60)}m`
  const h = Math.floor(seconds / 3600)
  const m = Math.floor((seconds % 3600) / 60)
  return m === 0 ? `${h}h` : `${h}h ${m}m`
}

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
  const yScale = useMemo(() => {
    const maxSeconds = Math.max(0, ...data.map((d) => d.total_seconds))
    return computeYAxisScale(maxSeconds)
  }, [data])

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
            <BarChart
              data={data}
              margin={{ top: 8, right: 6, bottom: 0, left: -22 }}
              barCategoryGap="22%"
            >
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
                domain={[0, yScale.domainMax]}
                ticks={yScale.ticks}
                tickFormatter={formatAxisTick}
                tick={{ fill: '#8690bd', fontSize: 11 }}
                axisLine={false}
                tickLine={false}
                width={72}
              />
              <Tooltip
                formatter={(value: unknown) => [
                  formatShortDuration(Number(value ?? 0)),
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
                cursor={{ fill: 'rgba(122, 162, 247, 0.09)' }}
              />
              <Bar
                dataKey="total_seconds"
                fill="#7aa2f7"
                activeBar={{ fill: '#7dcfff' }}
                radius={[4, 4, 0, 0]}
                maxBarSize={28}
                isAnimationActive={false}
              />
            </BarChart>
          </ResponsiveContainer>
        )}
      </div>
    </Card>
  )
}
