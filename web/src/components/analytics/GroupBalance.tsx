import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts'
import { formatDuration, groupColor } from '../../lib/format'
import type { GroupTotal } from '../../types'

function chipColor(name: string): string {
  return name === '(unmatched)' ? '#565f89' : groupColor(name)
}

export function GroupBalance({
  current,
  previous,
}: {
  current: GroupTotal[]
  previous: GroupTotal[]
}) {
  const prevByName = new Map(previous.map((p) => [p.group_name, p.seconds]))
  const totalCur = current.reduce((a, g) => a + g.seconds, 0)
  const chartData = current.filter((g) => g.seconds > 0)

  return (
    <div>
      <h3 className="text-xs font-semibold tracking-widest text-dim uppercase">
        Time allocation{' '}
        <span className="normal-case tracking-normal">vs previous period</span>
      </h3>
      {chartData.length === 0 ? (
        <p className="flex h-[180px] items-center justify-center text-sm text-dim">
          no tracked time in this range
        </p>
      ) : (
        <div className="mt-2 flex items-center gap-3">
          <div className="h-[180px] w-[180px] shrink-0">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={chartData}
                  dataKey="seconds"
                  nameKey="group_name"
                  innerRadius="60%"
                  outerRadius="92%"
                  paddingAngle={2}
                  strokeWidth={0}
                  isAnimationActive={false}
                >
                  {chartData.map((g) => (
                    <Cell key={g.group_name} fill={chipColor(g.group_name)} />
                  ))}
                </Pie>
                <Tooltip
                  formatter={(v: unknown) => [formatDuration(Number(v ?? 0)), 'tracked']}
                  contentStyle={{
                    background: '#1f2335',
                    border: '1px solid #2f334d',
                    borderRadius: 8,
                  }}
                  itemStyle={{ color: '#c0caf5' }}
                />
              </PieChart>
            </ResponsiveContainer>
          </div>
          <ul className="min-w-0 flex-1 space-y-1.5 overflow-hidden">
            {chartData.map((g) => {
              const prev = prevByName.get(g.group_name) ?? 0
              const share = totalCur ? Math.round((g.seconds / totalCur) * 100) : 0
              let delta: string | null = null
              let deltaClass = 'text-dim'
              if (prev === 0) {
                delta = 'new'
                deltaClass = 'text-cyan'
              } else {
                const pct = Math.round(((g.seconds - prev) / prev) * 100)
                delta = `${pct >= 0 ? '▲' : '▼'} ${Math.abs(pct)}%`
                deltaClass =
                  pct > 0 ? 'text-green' : pct < 0 ? 'text-red' : 'text-dim'
              }
              return (
                <li key={g.group_name} className="flex items-center gap-2 text-sm">
                  <span
                    className="h-2.5 w-2.5 shrink-0 rounded-full"
                    style={{ backgroundColor: chipColor(g.group_name) }}
                  />
                  <span className="truncate" title={g.group_name}>
                    {g.group_name}
                  </span>
                  <span className="shrink-0 text-xs tabular-nums text-dim">{share}%</span>
                  <span className="ml-auto shrink-0 font-mono text-xs tabular-nums">
                    <span className="text-fg/80">{formatDuration(g.seconds)}</span>{' '}
                    <span className={`text-[11px] ${deltaClass}`}>{delta}</span>
                  </span>
                </li>
              )
            })}
          </ul>
        </div>
      )}
    </div>
  )
}
