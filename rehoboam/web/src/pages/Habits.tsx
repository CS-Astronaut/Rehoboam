import { useCallback, useEffect, useState } from 'react'
import { api } from '../api'
import { AddHabitModal } from '../components/habits/AddHabitModal'
import { HabitCard } from '../components/habits/HabitCard'
import { RhythmRibbon } from '../components/habits/RhythmRibbon'
import { Skeleton } from '../components/Skeleton'
import { Card } from '../components/TrackingCard'
import { usePolling } from '../hooks/usePolling'
import { useWeekArrowNavigation } from '../hooks/useWeekArrowNavigation'
import {
  MONTH_SHORT,
  WEEKDAY_SHORT,
  dateFromKey,
  jalaliDayLabel,
  weekStartOf,
} from '../lib/calendar'
import { shiftDayKey } from '../lib/format'
import { isHabitDoneOn, today, type Completions } from '../lib/habits'

export function Habits() {
  const { data: habits, refresh, error } = usePolling(api.habits, 60000)
  const [completions, setCompletions] = useState<Record<string, Completions>>({})
  const [addOpen, setAddOpen] = useState(false)

  const todayKey = today()
  const currentWeekStart = weekStartOf(dateFromKey(todayKey))
  const [selectedDate, setSelectedDate] = useState(todayKey)
  const [weekStart, setWeekStart] = useState(currentWeekStart)

  const stepPrevWeek = useCallback(() => setWeekStart((w) => shiftDayKey(w, -7)), [])
  const stepNextWeek = useCallback(
    () => setWeekStart((w) => (w >= currentWeekStart ? w : shiftDayKey(w, 7))),
    [currentWeekStart],
  )
  const isArrowNavBlocked = useCallback(() => addOpen, [addOpen])
  useWeekArrowNavigation({
    disabled: isArrowNavBlocked,
    onPrev: stepPrevWeek,
    onNext: stepNextWeek,
  })

  useEffect(() => {
    if (!habits) return
    let alive = true
    Promise.all(habits.map((h) => api.completions(h.id)))
      .then((results) => {
        if (!alive) return
        const map: Record<string, Completions> = {}
        habits.forEach((h, i) => {
          map[h.id] = results[i]
        })
        setCompletions(map)
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [habits])

  const refreshAll = useCallback(() => {
    refresh()
    if (habits) {
      Promise.all(habits.map((h) => api.completions(h.id)))
        .then((results) => {
          const map: Record<string, Completions> = {}
          habits.forEach((h, i) => {
            map[h.id] = results[i]
          })
          setCompletions(map)
        })
        .catch(() => {})
    }
  }, [refresh, habits])

  if (error) {
    return <div className="text-sm text-red">Failed to load habits: {error}</div>
  }

  if (!habits) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-8 w-full rounded-lg" />
        <Skeleton className="h-20 w-full rounded-xl" />
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <Card key={i} className="border-line/70 !p-4">
              <Skeleton className="mb-4 h-4 w-32 rounded" />
              <Skeleton className="h-[110px] w-full rounded" />
            </Card>
          ))}
        </div>
      </div>
    )
  }

  const selObj = dateFromKey(selectedDate)
  const dualSelectedLabel = `${WEEKDAY_SHORT[selObj.getDay()]}, ${MONTH_SHORT[selObj.getMonth()]} ${selObj.getDate()} · ${jalaliDayLabel(selObj)}`
  const doneCount = habits.filter((h) =>
    isHabitDoneOn(h, completions[h.id], selectedDate),
  ).length
  const isAtCurrentState =
    selectedDate === todayKey && weekStart === currentWeekStart

  function handleSelectDate(key: string) {
    if (key > todayKey) return
    setSelectedDate(key)
    setWeekStart(weekStartOf(dateFromKey(key)))
  }

  function resetToToday() {
    setSelectedDate(todayKey)
    setWeekStart(currentWeekStart)
  }

  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-baseline gap-2.5">
          <h1 className="text-sm font-semibold text-fg">{dualSelectedLabel}</h1>
          {habits.length > 0 && (
            <span className="font-mono text-xs tabular-nums text-dim">
              {doneCount} / {habits.length} done
            </span>
          )}
          {!isAtCurrentState && (
            <button
              type="button"
              onClick={resetToToday}
              className="rounded-md border border-cyan/40 bg-cyan/10 px-2 py-0.5 text-xs font-medium text-cyan transition-colors hover:bg-cyan/20"
            >
              Today
            </button>
          )}
        </div>

        <div className="flex items-center gap-2">
          <div
            role="group"
            aria-label="Week navigation"
            className="flex items-center rounded-lg border border-line bg-bg-deep/70 p-0.5"
          >
            <button
              type="button"
              aria-label="Previous week"
              aria-keyshortcuts="ArrowLeft"
              title="Previous week (←)"
              onClick={stepPrevWeek}
              className="rounded-md px-2 py-1 text-xs text-dim transition-colors hover:bg-panel hover:text-fg"
            >
              ←
            </button>
            <button
              type="button"
              aria-label="Next week"
              aria-keyshortcuts="ArrowRight"
              title="Next week (→)"
              disabled={weekStart >= currentWeekStart}
              onClick={stepNextWeek}
              className="rounded-md px-2 py-1 text-xs text-dim transition-colors enabled:hover:bg-panel enabled:hover:text-fg disabled:cursor-not-allowed disabled:opacity-35"
            >
              →
            </button>
          </div>

          <button
            type="button"
            onClick={() => setAddOpen(true)}
            className="rounded-lg border border-line bg-panel px-3 py-1.5 text-xs font-medium text-fg transition-colors hover:border-blue/60 hover:text-blue"
          >
            + Add habit
          </button>
        </div>
      </header>

      <RhythmRibbon
        weekStart={weekStart}
        todayKey={todayKey}
        selectedDate={selectedDate}
        habits={habits}
        completions={completions}
        onSelectDate={handleSelectDate}
      />

      {habits.length === 0 ? (
        <Card className="border-line/70 py-10 text-center">
          <p className="text-sm text-dim">No habits yet — start tracking your daily rhythm.</p>
          <button
            type="button"
            onClick={() => setAddOpen(true)}
            className="mt-3 rounded-lg border border-blue/40 bg-blue/15 px-4 py-1.5 text-xs font-medium text-blue transition-colors hover:bg-blue/25"
          >
            + Add habit
          </button>
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
          {habits.map((h) => (
            <HabitCard
              key={h.id}
              habit={h}
              completions={completions[h.id] ?? {}}
              selectedDate={selectedDate}
              todayKey={todayKey}
              onSelectDate={handleSelectDate}
              onRefresh={refreshAll}
            />
          ))}
        </div>
      )}

      {addOpen && (
        <AddHabitModal
          habits={habits}
          onClose={() => setAddOpen(false)}
          onAdded={refreshAll}
        />
      )}
    </div>
  )
}
