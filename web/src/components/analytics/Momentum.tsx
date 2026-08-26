import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
  ZAxis,
} from 'recharts'
import { formatDate, groupColor } from '../../lib/format'
import type { AnalyticsBundle } from '../../types'

export function Momentum({
  velocity,
  leadTimes,
  agingOpen,
}: {
  velocity: AnalyticsBundle['velocity']
  leadTimes: AnalyticsBundle['lead_times']
  agingOpen: AnalyticsBundle['aging_open']
}) {
  const scatterData = leadTimes.map((t) => ({
    x: new Date(t.completed + 'T00:00:00').getTime(),
    y: t.lead_days,
    z: t.id,
    description: t.description,
  }))

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
      {/* velocity */}
      <section>
        <h3 className="text-xs font-semibold tracking-widest text-dim uppercase">
          Completed per week
        </h3>
        <div className="mt-2 h-[170px]">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={velocity}
              margin={{ top: 4, right: 4, bottom: 0, left: -34 }}
            >
              <CartesianGrid stroke="#2f334d" strokeDasharray="3 6" vertical={false} />
              <XAxis
                dataKey="week_start"
                tickFormatter={(v: string) => formatDate(v)}
                tick={{ fill: '#565f89', fontSize: 9 }}
                axisLine={{ stroke: '#2f334d' }}
                tickLine={false}
                interval={1}
              />
              <YAxis
                allowDecimals={false}
                tick={{ fill: '#565f89', fontSize: 10 }}
                axisLine={false}
                tickLine={false}
                width={30}
              />
              <Tooltip
                cursor={{ fill: '#24283b55' }}
                labelFormatter={(l) =>
                  typeof l === 'string' ? `week of ${formatDate(l)}` : ''
                }
                contentStyle={{
                  background: '#1f2335',
                  border: '1px solid #2f334d',
                  borderRadius: 8,
                }}
                itemStyle={{ color: '#9ece6a' }}
              />
              <Bar dataKey="completed" fill="#9ece6a" radius={[3, 3, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </section>

      {/* lead time scatter */}
      <section>
        <h3 className="text-xs font-semibold tracking-widest text-dim uppercase">
          Task age at completion
        </h3>
        <div className="mt-2 h-[170px]">
          <ResponsiveContainer width="100%" height="100%">
            <ScatterChart margin={{ top: 8, right: 8, bottom: 0, left: -20 }}>
              <CartesianGrid stroke="#2f334d" strokeDasharray="3 6" />
              <XAxis
                dataKey="x"
                type="number"
                domain={['dataMin', 'dataMax']}
                tickFormatter={(v: number) => formatDate(new Date(v).toISOString().slice(0, 10))}
                tick={{ fill: '#565f89', fontSize: 9 }}
                axisLine={{ stroke: '#2f334d' }}
                tickLine={false}
              />
              <YAxis
                dataKey="y"
                name="days"
                tick={{ fill: '#565f89', fontSize: 10 }}
                axisLine={false}
                tickLine={false}
                width={40}
                unit="d"
              />
              <ZAxis dataKey="z" range={[40, 40]} />
              <Tooltip
                cursor={{ strokeDasharray: '3 3' }}
                formatter={(v: unknown, name) =>
                  name === 'days' ? [`${v} d`, 'age'] : [String(v), String(name)]
                }
                labelFormatter={() => ''}
                content={({ payload }) => {
                  const p = payload?.[0]?.payload as
                    | { description?: string; y?: number; x?: number }
                    | undefined
                  if (!p?.description) return null
                  return (
                    <div className="max-w-56 rounded-lg border border-line bg-panel px-3 py-2 text-xs shadow-xl">
                      <p className="line-clamp-2 text-fg/90">{p.description}</p>
                      <p className="mt-1 font-mono tabular-nums text-dim">
                        {p.y ?? '?'} days · done{' '}
                        {formatDate(new Date((p.x ?? Date.now())).toISOString().slice(0, 10))}
                      </p>
                    </div>
                  )
                }}
              />
              <Scatter data={scatterData} fill="#7aa2f7" fillOpacity={0.75} />
            </ScatterChart>
          </ResponsiveContainer>
        </div>
      </section>

      {/* aging open tasks */}
      <section>
        <h3 className="text-xs font-semibold tracking-widest text-dim uppercase">
          Oldest open tasks
        </h3>
        {agingOpen.length === 0 ? (
          <p className="mt-4 text-sm text-dim">board is clear 🎉</p>
        ) : (
          <ul className="mt-2 max-h-[170px] space-y-1 overflow-y-auto pr-1">
            {agingOpen.map((t) => (
              <li key={t.id} className="flex items-baseline gap-2 text-xs">
                <span className="min-w-0 truncate" title={t.description}>
                  {t.description}
                </span>
                <span
                  className="shrink-0 rounded px-1 text-[10px] text-bg-deep"
                  style={{ backgroundColor: groupColor(t.group_name) }}
                >
                  {t.group_name}
                </span>
                <span
                  className={`ml-auto shrink-0 font-mono tabular-nums ${
                    t.age_days > 14 ? 'text-red' : t.age_days > 7 ? 'text-yellow' : 'text-dim'
                  }`}
                >
                  {t.age_days}d
                </span>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-1.5 text-[10px] text-dim">
          created → now; red = over two weeks old
        </p>
      </section>
    </div>
  )
}
