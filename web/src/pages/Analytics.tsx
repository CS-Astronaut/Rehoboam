import { useState } from 'react'
import { api } from '../api'
import { usePolling } from '../hooks/usePolling'
import { Card } from '../components/TrackingCard'
import { CumulativeStack } from '../components/analytics/CumulativeStack'
import { DowRhythm } from '../components/analytics/DowRhythm'
import { GroupBalance } from '../components/analytics/GroupBalance'
import { HourProfile } from '../components/analytics/HourProfile'
import { Leaderboard } from '../components/analytics/Leaderboard'
import { Momentum } from '../components/analytics/Momentum'
import { PunchCard } from '../components/analytics/PunchCard'

const RANGES = [7, 30, 90] as const

export function Analytics() {
  const [days, setDays] = useState<(typeof RANGES)[number]>(30)
  const { data, error } = usePolling(() => api.analytics(days), 60000, [days])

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
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {[0, 1, 2].map((i) => (
            <Card key={i}>
              <div className="h-[200px] animate-pulse rounded-lg bg-panel-hover/40" />
            </Card>
          ))}
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <Card>
              <HourProfile profile={data.hour_profile} />
            </Card>
            <Card>
              <DowRhythm profile={data.dow_profile} />
            </Card>
          </div>

          <Card>
            <PunchCard cells={data.punchcard} />
          </Card>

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

          <Card>
            <Momentum
              velocity={data.velocity}
              leadTimes={data.lead_times}
              agingOpen={data.aging_open}
            />
          </Card>

          <Card>
            <Leaderboard rows={data.leaderboard} />
          </Card>
        </>
      )}
    </div>
  )
}
