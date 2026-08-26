import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { formatDuration } from '../../lib/format'

export function HourProfile({ profile }: { profile: number[] }) {
  const data = profile.map((seconds, hour) => ({
    hour: String(hour).padStart(2, '0'),
    seconds,
    label: `${String(hour).padStart(2, '0')}:00`,
  }))
  const peak = Math.max(...profile)

  return (
    <div>
      <h3 className="text-xs font-semibold tracking-widest text-dim uppercase">
        When you track — hour of day
      </h3>
      <p className="mt-0.5 text-xs text-dim">
        peak at{' '}
        <span className="font-mono text-cyan">{String(profile.indexOf(peak)).padStart(2, '0')}:00</span>
      </p>
      <div className="mt-2 h-[180px]">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} margin={{ top: 4, right: 4, bottom: 0, left: -22 }}>
            <CartesianGrid stroke="#2f334d" strokeDasharray="3 6" vertical={false} />
            <XAxis
              dataKey="hour"
              tick={{ fill: '#565f89', fontSize: 10 }}
              interval={1}
              axisLine={{ stroke: '#2f334d' }}
              tickLine={false}
            />
            <YAxis
              tickFormatter={(v: number) => formatDuration(v)}
              tick={{ fill: '#565f89', fontSize: 10 }}
              axisLine={false}
              tickLine={false}
              width={58}
            />
            <Tooltip
              cursor={{ fill: '#24283b55' }}
              formatter={(v: unknown) => [formatDuration(Number(v ?? 0)), 'tracked']}
              labelFormatter={(label) => `${String(label).padStart(2, '0')}:00 – ${String(label).padStart(2, '0')}:59`}
              contentStyle={{
                background: '#1f2335',
                border: '1px solid #2f334d',
                borderRadius: 8,
              }}
              itemStyle={{ color: '#7aa2f7' }}
            />
            <Bar dataKey="seconds" fill="#bb9af7" radius={[3, 3, 0, 0]} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  )
}
