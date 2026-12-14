import { useCallback, useEffect, useRef, useState } from 'react'
import { api } from './api'
import { BoardView } from './components/BoardView'
import { DayTimeline } from './components/DayTimeline'
import { Heatmap } from './components/Heatmap'
import { HistoryChart } from './components/HistoryChart'
import { TopBar } from './components/TopBar'
import { TodayPanel } from './components/TodayPanel'
import { TrackingCard } from './components/TrackingCard'
import { useDashboardTab } from './hooks/useDashboardTab'
import { usePolling } from './hooks/usePolling'
import { dateToKey, syncGroupColors } from './lib/format'
import { Calendar } from './pages/Calendar'
import { Habits } from './pages/Habits'

const LIVE_MS = 1000
const SLOW_MS = 20000

export default function App() {
  const { tab, setTab, startupTab, setStartupTab } = useDashboardTab()
  const live = usePolling(api.live, LIVE_MS)
  const board = usePolling(api.board, SLOW_MS)
  const history = usePolling(() => api.history(180), 60000)

  // selected day for the day-detail card; heatmap clicks drive it
  const [dayKey, setDayKey] = useState(() => dateToKey(new Date()))
  const dayCardRef = useRef<HTMLDivElement>(null)
  const handleDayClick = useCallback((key: string) => {
    setDayKey(key)
    dayCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
  }, [])

  // canonical group→swatch claims from the authoritative board listing
  useEffect(() => {
    if (board.data) syncGroupColors(board.data.groups.map((g) => g.name))
  }, [board.data])

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-bg">
      <TopBar
        tab={tab}
        onTabChange={setTab}
        startupTab={startupTab}
        onStartupTabChange={setStartupTab}
        live={live.data}
        liveError={live.error}
        liveFetchedAt={live.fetchedAt}
      />

      {tab === 'habits' ? (
        <div className="scrollbar-stable min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto w-full max-w-7xl px-4 pt-4 pb-10">
            <Habits />
          </div>
        </div>
      ) : tab === 'calendar' ? (
        <div className="min-h-0 flex-1">
          <Calendar />
        </div>
      ) : (
        <div className="scrollbar-stable min-h-0 flex-1 overflow-y-auto">
          <main className="mx-auto grid w-full max-w-7xl grid-cols-1 gap-4 px-4 pt-4 pb-10 lg:grid-cols-2">
            <TrackingCard
              live={live.data}
              error={live.error}
              fetchedAt={live.fetchedAt}
              refreshLive={live.refresh}
              refreshBoard={board.refresh}
            />
            <TodayPanel live={live.data} fetchedAt={live.fetchedAt} />
            <div className="lg:col-span-2">
              <BoardView
                board={board.data}
                refreshBoard={board.refresh}
                refreshLive={live.refresh}
                activeTaskId={live.data?.active_task_id ?? null}
                liveTracking={live.data?.tracking ?? false}
              />
            </div>
            <HistoryChart history={history.data?.history ?? null} />
            <Heatmap
              history={history.data?.history ?? null}
              onDayClick={handleDayClick}
            />
            {/* day detail — sits below the board; heatmap days scroll it up */}
            <div ref={dayCardRef} className="scroll-mt-24 lg:col-span-2">
              <DayTimeline selected={dayKey} onSelect={setDayKey} />
            </div>
          </main>
        </div>
      )}
    </div>
  )
}
