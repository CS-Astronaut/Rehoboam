import {
  WEEKDAYS,
  dateFromKey,
  formatGregorianBadge,
  jalaliDayLabel,
  weekDates,
} from '../../lib/calendar'
import { isHabitDoneOn, type Completions, type Habit } from '../../lib/habits'

interface Props {
  weekStart: string
  todayKey: string
  selectedDate: string
  habits: Habit[]
  completions: Record<string, Completions>
  onSelectDate: (dateKey: string) => void
}

export function RhythmRibbon({
  weekStart,
  todayKey,
  selectedDate,
  habits,
  completions,
  onSelectDate,
}: Props) {
  const dates = weekDates(weekStart)
  const total = habits.length

  return (
    <section
      aria-label="7-day rhythm ribbon"
      className="grid grid-cols-2 gap-1.5 sm:grid-cols-4 md:grid-cols-7 sm:gap-2"
    >
      {dates.map((key, index) => {
        const date = dateFromKey(key)
        const isFuture = key > todayKey
        const isToday = key === todayKey
        const isSelected = key === selectedDate
        const done =
          isFuture || total === 0
            ? 0
            : habits.filter((h) => isHabitDoneOn(h, completions[h.id], key)).length
        const ratio = total > 0 && !isFuture ? done / total : 0
        const allDone = !isFuture && total > 0 && done === total
        const pct = Math.round(ratio * 100)

        const gregorian = formatGregorianBadge(date)
        const jalali = jalaliDayLabel(date)

        return (
          <button
            key={key}
            type="button"
            disabled={isFuture}
            onClick={() => onSelectDate(key)}
            aria-pressed={isSelected}
            title={
              isFuture
                ? `${gregorian} · ${jalali} (upcoming)`
                : `${gregorian} · ${jalali} — ${done}/${total} done`
            }
            className={`relative flex flex-col justify-between overflow-hidden rounded-lg border px-2.5 pt-2 pb-2.5 text-left transition-colors ${
              isFuture
                ? 'cursor-not-allowed border-line/40 bg-bg-deep/30 opacity-45'
                : isSelected
                  ? 'border-blue bg-blue/10 ring-1 ring-blue/40'
                  : isToday
                    ? 'border-line bg-panel hover:border-blue/60 hover:bg-panel-hover/70'
                    : 'border-line/70 bg-panel/70 hover:border-dim/60 hover:bg-panel-hover/70'
            }`}
          >
            <div className="flex items-center justify-between gap-1">
              <div className="flex items-center gap-1.5">
                <span
                  className={`text-[10px] font-semibold tracking-widest uppercase ${
                    isSelected
                      ? 'text-blue'
                      : isToday
                        ? 'text-cyan'
                        : 'text-dim'
                  }`}
                >
                  {WEEKDAYS[index]}
                </span>
                {isToday && (
                  <span
                    className="h-1.5 w-1.5 rounded-full bg-cyan"
                    aria-label="Today"
                  />
                )}
              </div>
              <span
                className={`font-mono text-[10px] tabular-nums ${
                  isFuture
                    ? 'text-dim/60'
                    : allDone
                      ? 'font-semibold text-green'
                      : done > 0
                        ? 'text-fg'
                        : 'text-dim'
                }`}
              >
                {isFuture || total === 0 ? '—' : `${done}/${total}`}
              </span>
            </div>

            <div className="mt-1.5 leading-tight">
              <span className="block truncate text-xs font-semibold tabular-nums text-fg">
                {gregorian}
              </span>
              <span
                className={`block truncate text-[10px] tabular-nums ${
                  isSelected || isToday ? 'text-cyan/90' : 'text-dim'
                }`}
              >
                {jalali}
              </span>
            </div>

            <div
              className="absolute inset-x-0 bottom-0 h-[3px] bg-line/40"
              aria-hidden="true"
            >
              {pct > 0 && (
                <div
                  className={`h-full transition-all ${
                    allDone ? 'bg-green' : 'bg-blue'
                  }`}
                  style={{ width: `${pct}%` }}
                />
              )}
            </div>
          </button>
        )
      })}
    </section>
  )
}
