import { useCallback, useEffect, useRef, useState } from 'react'
import { api } from './api'
import { BoardView } from './components/BoardView'
import { DayTimeline } from './components/DayTimeline'
import { Heatmap } from './components/Heatmap'
import { HistoryChart } from './components/HistoryChart'
import { TodayPanel } from './components/TodayPanel'
import { TrackingCard } from './components/TrackingCard'
import { usePolling } from './hooks/usePolling'
import { dateToKey, formatClock, syncGroupColors } from './lib/format'
import { Calendar } from './pages/Calendar'
import { Habits } from './pages/Habits'

const LIVE_MS = 1000
const SLOW_MS = 20000

type Tab = 'overview' | 'calendar' | 'habits'

export default function App() {
  const [tab, setTab] = useState<Tab>('overview')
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

  const connected = live.error === null
  const activeTask = live.data?.tasks.find((t) => t.is_active)

  // canonical group→swatch claims from the authoritative board listing
  useEffect(() => {
    if (board.data) syncGroupColors(board.data.groups.map((g) => g.name))
  }, [board.data])

  return (
    <div className="mx-auto max-w-7xl px-4 pb-10">
      <header className="sticky top-0 z-20 -mx-4 mb-5 flex items-center gap-4 border-b border-line bg-bg/90 px-4 py-3 backdrop-blur">
        <h1 className="font-mono text-sm font-bold tracking-[0.3em] text-blue">
          REHOBOAM
        </h1>
        <div className="ml-6 flex items-center gap-0.5 rounded-lg border border-line bg-bg-deep/60 p-0.5">
          {(['overview', 'calendar', 'habits'] as Tab[]).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTab(t)}
              className={`rounded-md px-3 py-1 text-xs capitalize transition-colors ${
                tab === t
                  ? 'bg-panel font-semibold text-blue'
                  : 'text-dim hover:text-fg'
              }`}
            >
              {t}
            </button>
          ))}
        </div>
        <span className="hidden truncate text-xs text-dim sm:block">
          {activeTask ? `▸ ${activeTask.description}` : ''}
        </span>
        <div className="ml-auto flex items-center gap-3 text-xs">
          {live.data?.tracking && (
            <span className="flex items-center gap-1.5 rounded-full border border-green/40 bg-green/10 px-2.5 py-1 font-medium text-green">
              <span className="h-2 w-2 rounded-full bg-green" />
              <span className="max-w-48 truncate">{activeTask?.description}</span>
              <LiveElapsed base={live.data.elapsed_seconds} fetchedAt={live.fetchedAt} />
            </span>
          )}
          <span
            title={live.error ?? 'connected'}
            className={`h-2 w-2 rounded-full ${connected ? 'bg-cyan' : 'bg-red'}`}
          />
        </div>
      </header>

      {tab === 'habits' ? (
        <Habits />
      ) : tab === 'calendar' ? (
        <Calendar />
      ) : (
        <main className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <TrackingCard
            live={live.data}
            error={live.error}
            fetchedAt={live.fetchedAt}
          />
          <TodayPanel live={live.data} />
          <HistoryChart history={history.data?.history ?? null} />
          <Heatmap
            history={history.data?.history ?? null}
            onDayClick={handleDayClick}
          />
          {/* day detail — sits above the board; heatmap days scroll it up */}
          <div ref={dayCardRef} className="scroll-mt-24 lg:col-span-2">
            <DayTimeline selected={dayKey} onSelect={setDayKey} />
          </div>
          <div className="lg:col-span-2">
            <BoardView
              board={board.data}
              refreshBoard={board.refresh}
              activeTaskId={live.data?.active_task_id ?? null}
            />
          </div>
        </main>
      )}
    </div>
  )
}

function LiveElapsed({ base, fetchedAt }: { base: number; fetchedAt: number | null }) {
  // re-renders with the parent's 1 s polling cadence is enough here
  const drift = fetchedAt !== null ? Math.floor((Date.now() - fetchedAt) / 1000) : 0
  return (
    <span className="font-mono tabular-nums">
      {formatClock(base + Math.max(drift, 0))}
    </span>
  )
}
