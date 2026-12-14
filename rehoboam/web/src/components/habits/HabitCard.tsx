import { useEffect, useRef, useState } from 'react'
import { api } from '../../api'
import { MONTH_SHORT, dateFromKey, jalaliDayLabel } from '../../lib/calendar'
import { dateToKey } from '../../lib/format'
import {
  bestStreak,
  isHabitHit,
  streak,
  type Completions,
  type Habit,
  type HabitType,
} from '../../lib/habits'
import { Card } from '../TrackingCard'

const DAY_LABELS = ['Sat', '', 'Mon', '', 'Wed', '', 'Fri']
const INTENSITY_ALPHA = ['0', '0.28', '0.5', '0.75', '1']

function intensity(
  value: boolean | number | undefined,
  type: HabitType,
  target: number,
): 0 | 1 | 2 | 3 | 4 {
  if (!value) return 0
  if (type === 'boolean') return value ? 4 : 0
  const pct = Number(value) / Math.max(target, 1)
  if (pct >= 1) return 4
  if (pct >= 0.75) return 3
  if (pct >= 0.5) return 2
  return 1
}

function buildMonthCols(year: number, month: number): (string | '')[][] {
  const daysInMonth = new Date(year, month + 1, 0).getDate()
  const firstDow = new Date(year, month, 1).getDay()
  const satOffset = firstDow === 6 ? 0 : firstDow + 1

  const cells: (string | '')[] = [
    ...Array(satOffset).fill(''),
    ...Array.from({ length: daysInMonth }, (_, i) => {
      const d = i + 1
      return `${year}-${String(month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`
    }),
  ]
  while (cells.length % 7 !== 0) cells.push('')

  const cols: (string | '')[][] = []
  for (let i = 0; i < cells.length; i += 7) cols.push(cells.slice(i, i + 7))
  return cols
}

function NumericStepper({
  value,
  target,
  habitName,
  cssColor,
  disabled,
  onCommit,
}: {
  value: number
  target: number
  habitName: string
  cssColor: string
  disabled: boolean
  onCommit: (nextValue: number | null) => Promise<void>
}) {
  const [draft, setDraft] = useState(String(value))
  const isDone = value >= target

  async function step(delta: number) {
    if (disabled) return
    const next = Math.max(0, Number((value + delta).toFixed(2)))
    setDraft(String(next))
    await onCommit(next === 0 ? null : next)
  }

  async function commitDraft(explicitValue?: string) {
    const raw = explicitValue ?? draft
    const trimmed = raw.trim()
    if (trimmed === '') {
      setDraft(String(value))
      return
    }
    const n = Number(trimmed)
    if (!Number.isFinite(n) || n < 0) {
      setDraft(String(value))
      return
    }
    if (n === value) return
    await onCommit(n === 0 ? null : n)
  }

  return (
    <div className="flex items-center gap-1.5">
      <div
        className={`flex items-center rounded-md border transition-colors ${
          isDone
            ? 'bg-panel-hover/60'
            : 'border-line bg-bg-deep/70 focus-within:border-blue/70'
        }`}
        style={
          isDone
            ? {
                borderColor: `color-mix(in srgb, ${cssColor} 65%, transparent)`,
                backgroundColor: `color-mix(in srgb, ${cssColor} 12%, transparent)`,
              }
            : undefined
        }
      >
        <button
          type="button"
          disabled={disabled || value <= 0}
          onClick={() => void step(-1)}
          aria-label={`Decrease ${habitName}`}
          className="px-2 py-1 font-mono text-xs leading-none text-dim transition-colors hover:text-fg disabled:cursor-not-allowed disabled:opacity-35"
        >
          −
        </button>
        <form
          onSubmit={(e) => {
            e.preventDefault()
            const inputEl = e.currentTarget.querySelector('input')
            void commitDraft(inputEl?.value)
          }}
        >
          <input
            type="number"
            min="0"
            step="any"
            disabled={disabled}
            value={draft}
            aria-label={`${habitName} value`}
            onChange={(e) => setDraft(e.target.value)}
            onFocus={(e) => e.currentTarget.select()}
            onBlur={() => void commitDraft()}
            className="no-spinner w-9 bg-transparent py-1 text-center font-mono text-xs font-semibold tabular-nums text-fg focus:outline-none"
          />
        </form>
        <button
          type="button"
          disabled={disabled}
          onClick={() => void step(1)}
          aria-label={`Increase ${habitName}`}
          className="px-2 py-1 font-mono text-xs leading-none text-dim transition-colors hover:text-fg disabled:cursor-not-allowed disabled:opacity-35"
        >
          +
        </button>
      </div>
      <span
        className={`font-mono text-xs tabular-nums ${
          isDone ? 'font-semibold' : 'text-dim'
        }`}
        style={isDone ? { color: cssColor } : undefined}
      >
        / {target}
      </span>
    </div>
  )
}

function SevenDayBar({
  habit,
  completions,
  endKey,
}: {
  habit: Habit
  completions: Completions
  endKey: string
}) {
  const target = habit.target ?? 1
  const cssColor = `var(${habit.color})`
  const end = dateFromKey(endKey)
  const days: { date: string; val: number; lvl: number }[] = []

  for (let i = 6; i >= 0; i--) {
    const d = new Date(end.getFullYear(), end.getMonth(), end.getDate() - i)
    const key = dateToKey(d)
    const raw = completions[key]
    const numVal = typeof raw === 'number' ? raw : 0
    days.push({ date: key, val: numVal, lvl: intensity(raw, habit.type, target) })
  }

  return (
    <div className="flex h-4 items-end gap-[2px]" title="7-day numeric trend">
      {days.map(({ date, val, lvl }) => {
        const isInactive = lvl === 0
        return (
          <div
            key={date}
            title={`${date}: ${val} / ${target}${habit.unit ? ` ${habit.unit}` : ''}`}
            className="w-[5px] rounded-[1px] transition-all"
            style={{
              height: `${isInactive ? 3 : Math.max(4, (lvl / 4) * 16)}px`,
              backgroundColor: isInactive ? 'rgba(134, 144, 189, 0.30)' : cssColor,
              opacity: isInactive ? 1 : parseFloat(INTENSITY_ALPHA[lvl]),
            }}
          />
        )
      })}
    </div>
  )
}

function HabitStatsPanel({
  habit,
  completions,
  viewDate,
  todayKey,
  selectedDate,
}: {
  habit: Habit
  completions: Completions
  viewDate: Date
  todayKey: string
  selectedDate: string
}) {
  const target = habit.target ?? 1
  const cssColor = `var(${habit.color})`
  const currentStreak = streak(completions, habit.type, target)
  const best = bestStreak(completions, habit.type, target)

  const y = viewDate.getFullYear()
  const m = viewDate.getMonth()
  const now = dateFromKey(todayKey)
  const isCurrentMonth = y === now.getFullYear() && m === now.getMonth()
  const isFutureMonth =
    y > now.getFullYear() || (y === now.getFullYear() && m > now.getMonth())
  const daysInMonth = new Date(y, m + 1, 0).getDate()
  const monthName = MONTH_SHORT[m]

  let monthDone = 0
  if (!isFutureMonth) {
    for (let d = 1; d <= daysInMonth; d++) {
      const key = `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`
      if (isCurrentMonth && key > todayKey) break
      if (isHabitHit(completions[key], habit.type, target)) monthDone++
    }
  }

  const elapsedDays = isFutureMonth ? 0 : isCurrentMonth ? now.getDate() : daysInMonth
  const monthPct = elapsedDays > 0 ? Math.round((monthDone / elapsedDays) * 100) : 0

  return (
    <div className="flex min-w-[74px] shrink-0 flex-col justify-between gap-2 border-l border-line/60 pl-3">
      <div className="flex flex-col gap-0.5" title={`Current streak: ${currentStreak} days`}>
        <span className="text-[9px] font-semibold tracking-widest text-dim uppercase">
          Streak
        </span>
        <span
          className="font-mono text-xs font-bold tabular-nums"
          style={{ color: cssColor }}
        >
          {currentStreak}d
        </span>
      </div>
      <div className="flex flex-col gap-0.5" title={`All-time best streak: ${best} days`}>
        <span className="text-[9px] font-semibold tracking-widest text-dim uppercase">
          Best
        </span>
        <span className="font-mono text-xs font-bold tabular-nums text-fg/90">
          {best}d
        </span>
      </div>
      <div
        className="flex flex-col gap-0.5"
        title={`${monthDone} of ${elapsedDays} days completed in ${monthName} (${monthPct}%)`}
      >
        <span className="text-[9px] font-semibold tracking-widest text-dim uppercase">
          {isCurrentMonth ? 'Month' : monthName}
        </span>
        <span
          className="font-mono text-xs font-bold tabular-nums"
          style={{ color: cssColor }}
        >
          {monthPct}%
        </span>
      </div>
      {habit.type === 'quantity' && (
        <div className="flex flex-col gap-1">
          <span className="text-[9px] font-semibold tracking-widest text-dim uppercase">
            7d
          </span>
          <SevenDayBar
            habit={habit}
            completions={completions}
            endKey={selectedDate}
          />
        </div>
      )}
    </div>
  )
}

function MoreMenu({
  habitName,
  onDelete,
}: {
  habitName: string
  onDelete: () => Promise<void>
}) {
  const [open, setOpen] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    function handler(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false)
        setConfirmDelete(false)
      }
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setOpen(false)
        setConfirmDelete(false)
      }
    }
    document.addEventListener('mousedown', handler)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', handler)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => {
          setOpen((o) => !o)
          setConfirmDelete(false)
        }}
        className="rounded px-1.5 py-0.5 text-base leading-none text-dim transition-colors hover:bg-panel-hover hover:text-fg"
        title="More options"
        aria-label={`Options for ${habitName}`}
      >
        ⋯
      </button>
      {open && (
        <div
          role="menu"
          className="absolute top-7 right-0 z-20 min-w-[144px] rounded-lg border border-line bg-panel shadow-xl"
        >
          {!confirmDelete ? (
            <button
              type="button"
              onClick={() => setConfirmDelete(true)}
              className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-xs text-red transition-colors hover:bg-red/10"
            >
              Delete habit
            </button>
          ) : (
            <div className="space-y-2 px-3 py-2">
              <p className="truncate text-[11px] text-red">Delete "{habitName}"?</p>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => void onDelete()}
                  className="text-[11px] font-semibold text-red hover:underline"
                >
                  Delete
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDelete(false)}
                  className="text-[11px] text-dim hover:text-fg"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

interface HabitCardProps {
  habit: Habit
  completions: Completions
  selectedDate: string
  todayKey: string
  onSelectDate: (dateKey: string) => void
  onRefresh: () => void
}

export function HabitCard({
  habit,
  completions,
  selectedDate,
  todayKey,
  onSelectDate,
  onRefresh,
}: HabitCardProps) {
  const [busy, setBusy] = useState(false)
  const selMonthKey = selectedDate.slice(0, 7)
  const [monthBrowse, setMonthBrowse] = useState<{ anchor: string; offset: number }>({
    anchor: selMonthKey,
    offset: 0,
  })
  const effectiveOffset = monthBrowse.anchor === selMonthKey ? monthBrowse.offset : 0

  const [sy, sm] = selMonthKey.split('-').map(Number)
  const viewDate = new Date(sy, sm - 1 + effectiveOffset, 1)
  const year = viewDate.getFullYear()
  const month = viewDate.getMonth()

  const now = dateFromKey(todayKey)
  const isCurrentMonth = year === now.getFullYear() && month === now.getMonth()
  const isFutureMonth =
    year > now.getFullYear() || (year === now.getFullYear() && month > now.getMonth())

  const target = habit.target ?? 1
  const cssColor = `var(${habit.color})`
  const cols = buildMonthCols(year, month)
  const monthLabel = viewDate.toLocaleDateString('en-US', {
    month: 'long',
    year: 'numeric',
  })

  const selectedVal = completions[selectedDate]
  const numericVal = typeof selectedVal === 'number' ? selectedVal : 0
  const isDoneSelected = isHabitHit(selectedVal, habit.type, target)
  const isBackfill = selectedDate !== todayKey
  const selDateObj = dateFromKey(selectedDate)
  const shortSelDate = `${MONTH_SHORT[selDateObj.getMonth()]} ${selDateObj.getDate()}`

  async function setValueForDate(dateKey: string, nextValue: number | null) {
    if (busy) return
    setBusy(true)
    try {
      await api.setCompletion(habit.id, dateKey, nextValue)
      onRefresh()
    } finally {
      setBusy(false)
    }
  }

  async function toggleBooleanOnDate(dateKey: string) {
    const done = isHabitHit(completions[dateKey], 'boolean', 1)
    await setValueForDate(dateKey, done ? null : 1)
  }

  function handleCellClick(dateKey: string) {
    if (dateKey > todayKey) return
    if (habit.type === 'boolean') {
      void toggleBooleanOnDate(dateKey)
    } else {
      onSelectDate(dateKey)
    }
  }

  function shiftMonth(delta: number) {
    setMonthBrowse({ anchor: selMonthKey, offset: effectiveOffset + delta })
  }

  function resetMonthToToday() {
    const todayMonthOffset =
      (now.getFullYear() - sy) * 12 + (now.getMonth() - (sm - 1))
    setMonthBrowse({ anchor: selMonthKey, offset: todayMonthOffset })
  }

  return (
    <Card className="flex flex-col gap-3 border-line/70 !p-4">
      <div className="flex min-h-[38px] items-start justify-between gap-2.5">
        <div className="flex min-w-0 flex-1 items-start gap-2 pt-0.5">
          <span
            className="mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full"
            style={{ backgroundColor: cssColor }}
          />
          <div className="min-w-0 flex-1">
            <h3
              dir="auto"
              title={habit.name}
              className="truncate text-sm font-medium text-fg"
            >
              {habit.name}
            </h3>
            {habit.type === 'quantity' && (
              <p className="text-[11px] text-dim">
                Target: {target}
                {habit.unit ? ` ${habit.unit}` : ' / day'}
              </p>
            )}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {habit.type === 'boolean' ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => void toggleBooleanOnDate(selectedDate)}
              title={
                isDoneSelected
                  ? `Completed on ${shortSelDate} — click to undo`
                  : `Mark ${habit.name} done for ${shortSelDate}`
              }
              style={
                isDoneSelected
                  ? {
                      borderColor: `color-mix(in srgb, ${cssColor} 75%, transparent)`,
                      backgroundColor: `color-mix(in srgb, ${cssColor} 16%, transparent)`,
                      color: cssColor,
                    }
                  : undefined
              }
              className={`rounded-md border px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors disabled:opacity-50 ${
                isDoneSelected
                  ? ''
                  : 'border-line bg-bg-deep/65 text-fg/85 hover:border-blue/60 hover:text-fg'
              }`}
            >
              {isDoneSelected
                ? isBackfill
                  ? `✓ Done · ${shortSelDate}`
                  : '✓ Done'
                : isBackfill
                  ? `○ Log ${shortSelDate}`
                  : '○ Mark done'}
            </button>
          ) : (
            <div className="flex items-center gap-1.5">
              {isBackfill && (
                <span
                  className="rounded bg-yellow/10 px-1.5 py-0.5 font-mono text-[10px] text-yellow"
                  title={`Editing ${shortSelDate}`}
                >
                  {shortSelDate}
                </span>
              )}
              <NumericStepper
                key={`${selectedDate}:${numericVal}`}
                value={numericVal}
                target={target}
                habitName={habit.name}
                cssColor={cssColor}
                disabled={busy}
                onCommit={(nextVal) => setValueForDate(selectedDate, nextVal)}
              />
            </div>
          )}

          <MoreMenu
            habitName={habit.name}
            onDelete={async () => {
              await api.deleteHabit(habit.id)
              onRefresh()
            }}
          />
        </div>
      </div>

      <div className="flex items-stretch gap-3">
        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex items-center gap-1">
            <button
              type="button"
              aria-label="Previous month"
              onClick={() => shiftMonth(-1)}
              className="rounded px-2 py-0.5 text-xs text-dim transition-colors hover:bg-panel-hover hover:text-fg"
            >
              ‹
            </button>
            <button
              type="button"
              onClick={resetMonthToToday}
              className={`rounded px-2 py-0.5 text-xs transition-colors ${
                isCurrentMonth
                  ? 'bg-blue/15 font-semibold text-blue'
                  : 'text-dim hover:text-fg'
              }`}
            >
              {monthLabel}
            </button>
            <button
              type="button"
              aria-label="Next month"
              onClick={() => shiftMonth(1)}
              disabled={isCurrentMonth || isFutureMonth}
              className="rounded px-2 py-0.5 text-xs text-dim transition-colors enabled:hover:bg-panel-hover enabled:hover:text-fg disabled:cursor-not-allowed disabled:opacity-40"
            >
              ›
            </button>
          </div>

          <div className="flex gap-[3px]">
            <div className="mr-1 flex flex-col gap-[3px]">
              {DAY_LABELS.map((l, i) => (
                <div
                  key={i}
                  className="h-3 text-[9px] leading-3 text-dim select-none"
                >
                  {l}
                </div>
              ))}
            </div>
            {cols.map((week, ci) => (
              <div key={ci} className="flex flex-col gap-[3px]">
                {week.map((date, ri) => {
                  if (!date) return <div key={ri} className="h-3 w-3" />
                  const val = completions[date]
                  const lvl = intensity(val, habit.type, target)
                  const isFuture = date > todayKey
                  const isToday = date === todayKey
                  const isSelectedCell = date === selectedDate
                  const dateObj = dateFromKey(date)
                  const tip = `${date} (${jalaliDayLabel(dateObj)})${
                    val !== undefined
                      ? `: ${val}${habit.type === 'quantity' && habit.unit ? ` ${habit.unit}` : ''}`
                      : ''
                  }`

                  if (isFuture) {
                    return (
                      <div
                        key={date}
                        title={tip}
                        className="h-3 w-3 rounded-[2px]"
                        style={{
                          backgroundColor: 'rgba(47, 51, 77, 0.36)',
                          border: '1px solid rgba(134, 144, 189, 0.16)',
                        }}
                      />
                    )
                  }

                  const ringClass = isSelectedCell
                    ? isToday
                      ? 'ring-2 ring-blue ring-offset-1 ring-offset-panel'
                      : 'ring-2 ring-cyan ring-offset-1 ring-offset-panel'
                    : isToday
                      ? 'ring-1 ring-fg/80 ring-offset-1 ring-offset-panel'
                      : ''

                  return (
                    <button
                      key={date}
                      type="button"
                      onClick={() => handleCellClick(date)}
                      title={
                        habit.type === 'boolean'
                          ? `${tip} — click to toggle`
                          : `${tip} — click to select date`
                      }
                      aria-label={tip}
                      className={`h-3 w-3 cursor-pointer rounded-[2px] transition-transform hover:scale-110 ${ringClass}`}
                      style={
                        lvl === 0
                          ? {
                              backgroundColor: '#252a40',
                              border: '1px solid rgba(134, 144, 189, 0.28)',
                            }
                          : {
                              backgroundColor: cssColor,
                              opacity: parseFloat(INTENSITY_ALPHA[lvl]),
                            }
                      }
                    />
                  )
                })}
              </div>
            ))}
          </div>
        </div>

        <HabitStatsPanel
          habit={habit}
          completions={completions}
          viewDate={viewDate}
          todayKey={todayKey}
          selectedDate={selectedDate}
        />
      </div>
    </Card>
  )
}
