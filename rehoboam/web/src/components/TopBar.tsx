import { useEffect, useRef, useState } from 'react'
import { api } from '../api'
import { DASHBOARD_TABS, type Tab } from '../hooks/useDashboardTab'
import { usePolling } from '../hooks/usePolling'
import { withAlpha, type FloatingPoint } from '../lib/calendar'
import { formatClock, groupColor } from '../lib/format'
import type { CalendarTimer, LiveState } from '../types'
import { TimerPopover } from './calendar/TimerPopover'
import { TimerRing } from './calendar/TimerRing'

interface Props {
  tab: Tab
  onTabChange: (tab: Tab) => void
  startupTab: Tab
  onStartupTabChange: (tab: Tab) => void
  live: LiveState | null
  liveError: string | null
  liveFetchedAt: number | null
}

interface TimerEditorState {
  timer: CalendarTimer | null
  anchor: FloatingPoint
}

function errorText(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback
}

export function TopBar({
  tab,
  onTabChange,
  startupTab,
  onStartupTabChange,
  live,
  liveError,
  liveFetchedAt,
}: Props) {
  const meta = usePolling(api.calendarMeta, 20000)
  const refreshMeta = meta.refresh
  const timers = meta.data?.timers ?? []
  const [timerEditor, setTimerEditor] = useState<TimerEditorState | null>(null)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [now, setNow] = useState(() => Date.now())
  const [liveNow, setLiveNow] = useState(() => Date.now())
  const settingsRef = useRef<HTMLDivElement>(null)

  const connected = liveError === null
  const activeTask =
    connected && live?.tracking
      ? (live.tasks.find((item) => item.is_active) ?? null)
      : null
  const drift =
    liveFetchedAt !== null
      ? Math.max(0, Math.floor((liveNow - liveFetchedAt) / 1000))
      : 0
  const liveElapsed =
    activeTask && live?.tracking ? live.elapsed_seconds + drift : 0
  const pupilColor = activeTask ? groupColor(activeTask.group) : null
  const pupilTitle = activeTask
    ? `Tracking: ${activeTask.description} (${formatClock(liveElapsed)})`
    : 'No active task'

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30000)
    return () => clearInterval(timer)
  }, [])

  useEffect(() => {
    if (!activeTask) return
    const timer = setInterval(() => setLiveNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [activeTask])

  useEffect(() => {
    const refresh = () => refreshMeta()
    const onVisibility = () => {
      if (!document.hidden) refresh()
    }
    window.addEventListener('online', refresh)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      window.removeEventListener('online', refresh)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [refreshMeta])

  useEffect(() => {
    refreshMeta()
  }, [tab, refreshMeta])

  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(null), 4500)
    return () => clearTimeout(timer)
  }, [notice])

  useEffect(() => {
    if (!settingsOpen) return
    const onDown = (event: MouseEvent) => {
      if (
        settingsRef.current &&
        !settingsRef.current.contains(event.target as Node)
      ) {
        setSettingsOpen(false)
      }
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setSettingsOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [settingsOpen])

  const saveTimer = async (input: {
    title: string
    target_at: string
    color: string
  }) => {
    try {
      if (timerEditor?.timer) {
        await api.updateCalendarTimer(timerEditor.timer.id, input)
      } else {
        await api.createCalendarTimer(input)
      }
      setTimerEditor(null)
      refreshMeta()
    } catch (error) {
      setNotice(errorText(error, 'timer save failed'))
    }
  }

  const deleteTimer = async (timerId: string) => {
    try {
      await api.deleteCalendarTimer(timerId)
      refreshMeta()
    } catch (error) {
      setNotice(errorText(error, 'timer delete failed'))
    }
  }

  const quote = meta.data?.quote
  const quoteText = quote?.text.trim()
  const quoteLabel = quoteText
    ? `“${quoteText}”`
    : meta.data || meta.error
      ? 'Quote unavailable — retrying when online'
      : 'Fetching quote of the day…'

  return (
    <>
      <header className="sticky top-0 z-40 flex h-14 shrink-0 flex-nowrap items-center gap-2 border-b border-line/60 bg-bg/90 px-3 backdrop-blur">
        <div className="hidden min-w-0 flex-1 items-center md:flex">
          <p
            className="min-w-0 truncate text-xs text-fg/80"
            title={quoteText ? `${quoteText} — ${quote?.author}` : quoteLabel}
          >
            {quoteLabel}
            {quoteText && quote?.author && (
              <span className="text-dim"> — {quote.author}</span>
            )}
          </p>
        </div>

        <nav className="flex flex-1 items-center justify-start md:flex-none md:justify-center">
          <div className="flex shrink-0 items-center gap-0.5 rounded-lg border border-line bg-bg-deep/70 p-0.5">
            {DASHBOARD_TABS.map((item) => (
              <button
                key={item.key}
                type="button"
                onClick={() => onTabChange(item.key)}
                aria-current={tab === item.key ? 'page' : undefined}
                className={`rounded-md px-2.5 py-1 text-xs transition-colors ${
                  tab === item.key
                    ? 'bg-panel font-semibold text-blue'
                    : 'text-dim hover:text-fg'
                }`}
              >
                <span className="hidden sm:inline">{item.label}</span>
                <span className="sm:hidden">{item.short}</span>
              </button>
            ))}
          </div>
        </nav>

        <div className="flex min-w-0 flex-1 flex-nowrap items-center justify-end gap-2">
          <div
            role="group"
            aria-label="Countdown timers"
            className="no-scrollbar flex h-10 min-w-0 items-center gap-1 overflow-x-auto overflow-y-hidden rounded-full border border-line/80 bg-bg-deep/75 p-0.5"
          >
            <button
              type="button"
              title="Add countdown timer"
              aria-label="Add countdown timer"
              onClick={(event) => {
                const rect = event.currentTarget.getBoundingClientRect()
                setTimerEditor({
                  timer: null,
                  anchor: { x: rect.right, y: rect.bottom },
                })
              }}
              className="flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-full border border-line/70 bg-panel/70 text-base leading-none font-semibold text-dim transition-colors hover:border-blue/60 hover:text-blue"
            >
              +
            </button>
            {timers.map((timer) => (
              <TimerRing
                key={timer.id}
                timer={timer}
                now={now}
                onEdit={(value, anchor) =>
                  setTimerEditor({ timer: value, anchor })
                }
                onDelete={(timerId) => void deleteTimer(timerId)}
              />
            ))}
          </div>

          <button
            type="button"
            title={pupilTitle}
            aria-label={pupilTitle}
            aria-disabled={!activeTask}
            tabIndex={activeTask ? 0 : -1}
            onClick={() => {
              if (activeTask) onTabChange('overview')
            }}
            style={
              pupilColor
                ? {
                    borderColor: withAlpha(pupilColor, 0.45),
                    backgroundColor: withAlpha(pupilColor, 0.12),
                  }
                : undefined
            }
            className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full border transition-all ${
              activeTask
                ? 'cursor-pointer hover:scale-105'
                : 'cursor-default border-line/70 bg-bg-deep/50'
            }`}
          >
            <span
              style={
                pupilColor
                  ? {
                      backgroundColor: pupilColor,
                      boxShadow: `0 0 8px ${withAlpha(pupilColor, 0.75)}`,
                    }
                  : undefined
              }
              className={
                activeTask
                  ? 'h-2.5 w-2.5 rounded-full'
                  : 'h-2 w-2 rounded-full border-[1.5px] border-dim/60 bg-transparent'
              }
            />
          </button>

          <div ref={settingsRef} className="relative shrink-0">
            <button
              type="button"
              title="Dashboard settings"
              aria-label="Dashboard settings"
              aria-expanded={settingsOpen}
              onClick={() => setSettingsOpen((value) => !value)}
              className="flex h-9 w-9 items-center justify-center rounded-full border border-line bg-bg-deep/70 text-sm text-dim transition-colors hover:border-blue/60 hover:text-blue"
            >
              ⚙
            </button>

            {settingsOpen && (
              <div className="absolute top-full right-0 z-[75] mt-2 w-56 rounded-lg border border-line bg-panel p-3 shadow-2xl">
                <p className="mb-2 text-[10px] font-semibold tracking-widest text-dim uppercase">
                  Startup page
                </p>
                <div className="space-y-1">
                  {DASHBOARD_TABS.map((item) => (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => onStartupTabChange(item.key)}
                      className={`flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors ${
                        startupTab === item.key
                          ? 'bg-panel-hover font-semibold text-blue'
                          : 'text-fg/90 hover:bg-panel-hover'
                      }`}
                    >
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${
                          startupTab === item.key ? 'bg-blue' : 'bg-line'
                        }`}
                      />
                      {item.label}
                    </button>
                  ))}
                </div>
                <p className="mt-2 text-[10px] leading-relaxed text-dim">
                  Opens this dashboard when REHOBOAM boots up.
                </p>
              </div>
            )}
          </div>
        </div>
      </header>

      {timerEditor && (
        <TimerPopover
          key={timerEditor.timer?.id ?? 'new-timer'}
          initial={timerEditor.timer}
          anchor={timerEditor.anchor}
          onSave={saveTimer}
          onCancel={() => setTimerEditor(null)}
        />
      )}

      {notice && (
        <div className="fixed right-4 bottom-4 z-[80] max-w-sm rounded-lg border border-red/50 bg-panel px-4 py-3 text-sm text-red shadow-xl">
          {notice}
        </div>
      )}
    </>
  )
}
