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

const DOW = ['Sat', 'Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri']

export function DowRhythm({ profile }: { profile: number[] }) {
  const best = profile.indexOf(Math.max(...profile))
  const data = profile.map((seconds, i) => ({
    day: DOW[i],
    seconds,
    isBest: i === best && seconds > 0,
  }))

  return (
    <div>
      <h3 className="text-xs font-semibold tracking-widest text-dim uppercase">
        Weekday rhythm
      </h3>
      <p className="mt-0.5 text-xs text-dim">
        heaviest: <span className="text-yellow">{DOW[best]}</span>
      </p>
      <div className="mt-2 h-[180px]">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} margin={{ top: 4, right: 4, bottom: 0, left: -22 }}>
            <CartesianGrid stroke="#2f334d" strokeDasharray="3 6" vertical={false} />
            <XAxis
              dataKey="day"
              tick={{ fill: '#565f89', fontSize: 11 }}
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
              contentStyle={{
                background: '#1f2335',
                border: '1px solid #2f334d',
                borderRadius: 8,
              }}
              itemStyle={{ color: '#e0af68' }}
            />
            <Bar dataKey="seconds" radius={[3, 3, 0, 0]} fill="#e0af68" />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  )
}
