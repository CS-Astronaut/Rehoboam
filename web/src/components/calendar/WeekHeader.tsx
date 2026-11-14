import {
  MONTH_SHORT,
  WEEKDAYS,
  dateFromKey,
  jalaliParts,
  weekDates,
} from '../../lib/calendar'
import { dateToKey, shiftDayKey } from '../../lib/format'

interface Props {
  weekStart: string
  onPrev: () => void
  onNext: () => void
  onToday: () => void
}

export function WeekHeader({
  weekStart,
  onPrev,
  onNext,
  onToday,
}: Props) {
  const dates = weekDates(weekStart)
  const todayKey = dateToKey(new Date())
  const rangeStart = dateFromKey(weekStart)
  const rangeEnd = dateFromKey(shiftDayKey(weekStart, 6))
  const jalaliStart = jalaliParts(rangeStart)
  const jalaliEnd = jalaliParts(rangeEnd)
  const jalaliRange =
    jalaliStart.month === jalaliEnd.month && jalaliStart.year === jalaliEnd.year
      ? `${jalaliStart.month} ${jalaliStart.year}`
      : jalaliStart.year === jalaliEnd.year
        ? `${jalaliStart.month}–${jalaliEnd.month} ${jalaliStart.year}`
        : `${jalaliStart.month} ${jalaliStart.year}–${jalaliEnd.month} ${jalaliEnd.year}`

  return (
    <div className="shrink-0 rounded-xl border border-line bg-panel/95">
      <div className="flex items-center justify-between gap-2 px-3 py-2">
        <button
          type="button"
          aria-label="previous week"
          onClick={onPrev}
          className="rounded-md border border-line px-2.5 py-1 text-sm text-dim transition-colors hover:border-blue/60 hover:text-blue"
        >
          ←
        </button>
        <div className="flex min-w-0 items-center gap-2">
          <span className="hidden truncate text-[10px] text-dim sm:block">
            {rangeStart.toLocaleDateString(undefined, {
              month: 'short',
              day: 'numeric',
            })}
            {' – '}
            {rangeEnd.toLocaleDateString(undefined, {
              month: 'short',
              day: 'numeric',
              year: 'numeric',
            })}
            {' · '}
            <span className="text-cyan/80">{jalaliRange}</span>
          </span>
          <button
            type="button"
            onClick={onToday}
            className="rounded-md border border-cyan/50 bg-cyan/10 px-2.5 py-1 text-xs font-medium text-cyan transition-colors hover:bg-cyan/20"
          >
            Today
          </button>
        </div>
        <button
          type="button"
          aria-label="next week"
          onClick={onNext}
          className="rounded-md border border-line px-2.5 py-1 text-sm text-dim transition-colors hover:border-blue/60 hover:text-blue"
        >
          →
        </button>
      </div>

      <div className="grid grid-cols-[3.5rem_repeat(7,minmax(0,1fr))] border-t border-line/60">
        <div className="flex items-end justify-center pb-2 text-[9px] font-semibold tracking-widest text-dim">
          24h
        </div>
        {dates.map((key, index) => {
          const date = dateFromKey(key)
          const jalali = jalaliParts(date)
          const isToday = key === todayKey
          return (
            <div
              key={key}
              className={`flex flex-col items-center gap-1.5 border-x border-line/60 px-1 pt-2 pb-2 ${
                isToday ? 'bg-blue/5' : ''
              }`}
            >
              <span
                className={`text-[10px] font-semibold tracking-widest ${
                  isToday ? 'text-blue' : 'text-dim'
                }`}
              >
                {WEEKDAYS[index]}
              </span>
              <div className="flex items-center gap-1.5">
                <span
                  className={`flex h-9 w-9 flex-col items-center justify-center rounded-full border text-[9px] leading-tight ${
                    isToday
                      ? 'border-blue bg-blue font-bold text-bg-deep'
                      : 'border-line bg-bg-deep/60 text-fg/90'
                  }`}
                  title={`${date.getDate()} ${MONTH_SHORT[date.getMonth()]}`}
                >
                  <span className="tabular-nums">{date.getDate()}</span>
                  <span className="text-[8px] opacity-80">
                    {MONTH_SHORT[date.getMonth()]}
                  </span>
                </span>
                <span
                  className={`flex h-9 w-9 flex-col items-center justify-center rounded-full border text-[9px] leading-tight ${
                    isToday
                      ? 'border-cyan bg-cyan font-bold text-bg-deep'
                      : 'border-cyan/30 bg-cyan/5 text-cyan'
                  }`}
                  title={`${jalali.day} ${jalali.month}`}
                >
                  <span className="tabular-nums">{jalali.day}</span>
                  <span className="truncate px-0.5 text-[7px] opacity-90">
                    {jalali.month}
                  </span>
                </span>
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}
