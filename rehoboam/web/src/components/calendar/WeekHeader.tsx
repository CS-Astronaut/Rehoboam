import { useEffect, useRef, useState } from 'react'
import {
  CALENDAR_GRID_COLS,
  MONTH_SHORT,
  WEEKDAYS,
  dateFromKey,
  jalaliParts,
  weekDates,
} from '../../lib/calendar'
import { dateToKey, shiftDayKey } from '../../lib/format'
import type { CalendarSchema } from '../../types'

interface Props {
  weekStart: string
  schemas: CalendarSchema[]
  onPrev: () => void
  onNext: () => void
  onToday: () => void
  onApplySchema: (schema: CalendarSchema) => void
  onDeleteSchema: (schemaId: string) => void
  onSaveSchema: () => void
}

export function WeekHeader({
  weekStart,
  schemas,
  onPrev,
  onNext,
  onToday,
  onApplySchema,
  onDeleteSchema,
  onSaveSchema,
}: Props) {
  const [schemasOpen, setSchemasOpen] = useState(false)
  const schemasRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!schemasOpen) return
    const onDown = (event: MouseEvent) => {
      if (
        schemasRef.current &&
        !schemasRef.current.contains(event.target as Node)
      ) {
        setSchemasOpen(false)
      }
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setSchemasOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [schemasOpen])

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
    <div className="relative z-30 shrink-0 border-b border-line/70 bg-bg">
      <div className="flex items-center justify-between gap-3 px-3 py-2">
        <div className="flex min-w-0 items-center gap-3">
          <div
            role="group"
            aria-label="Week navigation"
            className="flex shrink-0 items-center rounded-lg border border-line bg-bg-deep/70 p-0.5"
          >
            <button
              type="button"
              aria-label="previous week"
              aria-keyshortcuts="ArrowLeft"
              title="Previous week (←)"
              onClick={onPrev}
              className="rounded-md px-2 py-1 text-xs text-dim transition-colors hover:bg-panel hover:text-fg"
            >
              ←
            </button>
            <button
              type="button"
              onClick={onToday}
              className="rounded-md px-2.5 py-1 text-xs font-medium text-cyan transition-colors hover:bg-cyan/15"
            >
              Today
            </button>
            <button
              type="button"
              aria-label="next week"
              aria-keyshortcuts="ArrowRight"
              title="Next week (→)"
              onClick={onNext}
              className="rounded-md px-2 py-1 text-xs text-dim transition-colors hover:bg-panel hover:text-fg"
            >
              →
            </button>
          </div>

          <span className="hidden truncate text-xs font-medium text-fg/90 sm:block">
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
            <span className="text-dim"> · </span>
            <span className="text-cyan/90">{jalaliRange}</span>
          </span>
        </div>

        <div ref={schemasRef} className="relative shrink-0">
          <button
            type="button"
            onClick={() => setSchemasOpen((value) => !value)}
            aria-expanded={schemasOpen}
            aria-haspopup="menu"
            className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs transition-colors ${
              schemasOpen
                ? 'border-blue/70 bg-blue/10 text-blue'
                : 'border-line bg-bg-deep/70 text-fg/90 hover:border-blue/60 hover:text-blue'
            }`}
          >
            <span>Schemas</span>
            {schemas.length > 0 && (
              <span className="rounded-full bg-panel px-1.5 py-px font-mono text-[10px] text-dim tabular-nums">
                {schemas.length}
              </span>
            )}
            <span className="text-[10px] text-dim">▾</span>
          </button>

          {schemasOpen && (
            <div
              role="menu"
              className="absolute top-full right-0 z-30 mt-1.5 w-60 rounded-xl border border-line bg-panel py-1 text-xs shadow-2xl"
            >
              {schemas.length === 0 ? (
                <p className="px-3 py-2 text-[11px] text-dim">
                  No saved schemas yet.
                </p>
              ) : (
                <div className="no-scrollbar max-h-52 overflow-y-auto">
                  {schemas.map((schema) => (
                    <div
                      key={schema.id}
                      className="flex items-center gap-1 px-1 transition-colors hover:bg-panel-hover"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          onApplySchema(schema)
                          setSchemasOpen(false)
                        }}
                        className="min-w-0 flex-1 truncate px-2 py-1.5 text-left text-fg/90"
                        title={`Apply ${schema.name}`}
                      >
                        {schema.name}
                        <span className="ml-1.5 text-[10px] text-dim">
                          {schema.items.length}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteSchema(schema.id)}
                        title="Delete schema"
                        aria-label={`Delete schema ${schema.name}`}
                        className="shrink-0 rounded px-1.5 py-0.5 text-xs text-dim transition-colors hover:bg-red/10 hover:text-red"
                      >
                        ×
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <div className="mt-1 border-t border-line/60 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setSchemasOpen(false)
                    onSaveSchema()
                  }}
                  className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-fg/90 transition-colors hover:bg-panel-hover hover:text-blue"
                >
                  <span className="text-yellow">⌘</span>
                  Save Week as Schema…
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

export function WeekDaysHeader({ weekStart }: { weekStart: string }) {
  const dates = weekDates(weekStart)
  const todayKey = dateToKey(new Date())

  return (
    <div
      className={`sticky top-0 z-20 grid ${CALENDAR_GRID_COLS} border-b border-line/70 bg-bg`}
    >
      <div className="border-r border-line/70" aria-hidden="true" />
      {dates.map((key, index) => {
        const date = dateFromKey(key)
        const jalali = jalaliParts(date)
        const isToday = key === todayKey
        const monthShort = MONTH_SHORT[date.getMonth()]
        return (
          <div
            key={key}
            title={`${date.getDate()} ${monthShort} · ${jalali.day} ${jalali.month}`}
            className={`flex flex-col items-center gap-1 border-x border-line/70 px-1 py-2 ${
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
            <div className="flex h-7 items-center justify-center gap-1">
              <span
                className={
                  isToday
                    ? 'flex h-7 w-7 items-center justify-center rounded-full bg-blue text-xs font-bold tabular-nums text-bg-deep'
                    : 'text-sm font-semibold tabular-nums text-fg'
                }
              >
                {date.getDate()}
              </span>
              <span
                className={`text-[10px] ${
                  isToday ? 'font-semibold text-blue' : 'text-dim'
                }`}
              >
                {monthShort}
              </span>
            </div>
            <span
              className={`text-[10px] leading-none tabular-nums ${
                isToday ? 'font-medium text-cyan' : 'text-dim'
              }`}
            >
              {jalali.day} {jalali.month}
            </span>
          </div>
        )
      })}
    </div>
  )
}
