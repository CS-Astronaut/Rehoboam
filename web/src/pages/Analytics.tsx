import { useMemo, useState } from 'react'
import { api } from '../api'
import { usePolling } from '../hooks/usePolling'
import { Card } from '../components/TrackingCard'
import { Skeleton } from '../components/Skeleton'
import { syncGroupColors } from '../lib/format'
import { CumulativeStack } from '../components/analytics/CumulativeStack'
import { GroupBalance } from '../components/analytics/GroupBalance'
import { Highlights } from '../components/analytics/Highlights'
import { KpiStrip } from '../components/analytics/KpiStrip'
import { Leaderboard } from '../components/analytics/Leaderboard'
import { Momentum } from '../components/analytics/Momentum'
import { PunchCard } from '../components/analytics/PunchCard'

const RANGES = [7, 30, 90] as const

function SectionTitle({ children }: { children: React.ReactNode }) {
  return (
    <h2 className="flex items-center gap-3 pt-2 text-[11px] font-semibold uppercase tracking-[0.25em] text-dim">
      {children}
      <span className="flex-1 border-t border-line/50" />
    </h2>
  )
}

export function Analytics() {
  const [days, setDays] = useState<(typeof RANGES)[number]>(30)
  const { data, error } = usePolling(() => api.analytics(days), 60000, [days])

  // canonical group→swatch claims from everything the bundle names,
  // applied before any child renders
  useMemo(() => {
    if (!data) return
    const names = [...data.group_balance.current, ...data.group_balance.previous].map(
      (g) => g.group_name,
    )
    data.leaderboard.forEach((r) => names.push(r.group_name))
    data.aging_open.forEach((t) => names.push(t.group_name))
    syncGroupColors(names)
  }, [data])

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        <p className="text-xs text-dim">
          {data
            ? `${data.from} → ${data.to}`
            : 'crunching your history…'}
        </p>
        <div className="ml-auto flex gap-1">
          {RANGES.map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => setDays(r)}
              className={`rounded px-2.5 py-1 text-xs transition-colors ${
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

      {error && !data && (
        <Card>
          <p className="text-sm text-red">failed to load analytics — {error}</p>
        </Card>
      )}

      {!data ? (
        <div className="space-y-4">
          {/* KPI strip skeleton */}
          <Card>
            <div className="flex gap-4">
              {[0, 1, 2, 3, 4].map((i) => (
                <div key={i} className="flex-1 space-y-1.5">
                  <Skeleton className="h-3 w-16 rounded" />
                  <Skeleton className="h-7 w-full rounded" />
                </div>
              ))}
            </div>
          </Card>
          {/* charts skeleton */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {[0, 1].map((i) => (
              <Card key={i}>
                <Skeleton className="h-3 w-32 rounded" />
                <Skeleton className="mt-3 h-[200px] w-full rounded-lg" />
              </Card>
            ))}
          </div>
          <Card>
            <Skeleton className="h-3 w-32 rounded" />
            <Skeleton className="mt-3 h-[160px] w-full rounded-lg" />
          </Card>
        </div>
      ) : (
        <>
          {/* how am i doing? */}
          <KpiStrip kpi={data.kpi} days={days} />
          <Highlights items={data.highlights} />

          {/* where does my time go? */}
          <SectionTitle>where does my time go</SectionTitle>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <Card>
              <GroupBalance
                current={data.group_balance.current}
                previous={data.group_balance.previous}
              />
            </Card>
            <Card>
              <CumulativeStack cumulative={data.cumulative} />
            </Card>
          </div>

          {/* when do you work? — fixed last-7-day heatmap, range-independent */}
          <SectionTitle>when do you work</SectionTitle>
          <Card>
            <PunchCard days={data.week_days} />
          </Card>

          {/* what needs attention? */}
          <SectionTitle>progress &amp; loose ends</SectionTitle>
          <Card>
            <Momentum
              velocity={data.velocity}
              leadTimes={data.lead_times}
              agingOpen={data.aging_open}
            />
          </Card>
          <Card>
            <Leaderboard rows={data.leaderboard} days={days} />
          </Card>
        </>
      )}
    </div>
  )
}
