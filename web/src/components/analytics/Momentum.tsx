import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { formatDate, groupColor } from '../../lib/format'
import type { AnalyticsBundle } from '../../types'

function oneDecimal(n: number): string {
  return String(Math.round(n * 10) / 10)
}

export function Momentum({
  velocity,
  leadTimes,
  agingOpen,
}: {
  velocity: AnalyticsBundle['velocity']
  leadTimes: AnalyticsBundle['lead_times']
  agingOpen: AnalyticsBundle['aging_open']
}) {
  // completion-age summary instead of a second chart telling the same story
  const leads = [...leadTimes].map((t) => t.lead_days).sort((a, b) => a - b)
  const median =
    leads.length === 0
      ? null
      : leads.length % 2 === 1
        ? leads[(leads.length - 1) / 2]
        : (leads[leads.length / 2 - 1] + leads[leads.length / 2]) / 2

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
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
              <Bar
                dataKey="completed"
                fill="#9ece6a"
                radius={[3, 3, 0, 0]}
                isAnimationActive={false}
              />
            </BarChart>
          </ResponsiveContainer>
        </div>
        {median !== null && (
          <p className="mt-1.5 text-[11px] leading-relaxed text-dim">
            median age at completion{' '}
            <span className="font-mono tabular-nums text-cyan">{oneDecimal(median)}d</span>
            {leads.length > 1 && (
              <>
                {' '}· fastest{' '}
                <span className="font-mono tabular-nums text-green">
                  {oneDecimal(leads[0])}d
                </span>
                {' '}· slowest{' '}
                <span className="font-mono tabular-nums text-yellow">
                  {oneDecimal(leads[leads.length - 1])}d
                </span>
              </>
            )}
            {` (${leads.length} done in range)`}
          </p>
        )}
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
