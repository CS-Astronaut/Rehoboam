import { useEffect, useRef, useState } from 'react'
import {
  DAY_MINUTES,
  SNAP_MINUTES,
  buildMonthGrid,
  dateFromKey,
  formatDualDate,
  gregorianMonthYear,
  jalaliMonthYear,
  jalaliRangeForGregorianMonth,
  minutesFromTime,
  timeFromMinutes,
} from '../../lib/calendar'
import { dateToKey } from '../../lib/format'

const WEEK_HEADERS = ['Sat', 'Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri']

interface DualDatePickerProps {
  value: string
  onChange: (dateKey: string) => void
  className?: string
}

export function DualDatePicker({
  value,
  onChange,
  className = '',
}: DualDatePickerProps) {
  const [open, setOpen] = useState(false)
  const [month, setMonth] = useState(() => {
    const date = dateFromKey(value)
    return new Date(date.getFullYear(), date.getMonth(), 1)
  })
  const rootRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onDown = (event: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false)
      }
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  const toggle = () => {
    if (!open) {
      const date = dateFromKey(value)
      setMonth(new Date(date.getFullYear(), date.getMonth(), 1))
    }
    setOpen((current) => !current)
  }

  const selected = dateFromKey(value)
  const todayKey = new Date()
  const cells = buildMonthGrid(month)

  return (
    <div ref={rootRef} className={`relative ${className}`}>
      <button
        type="button"
        onClick={toggle}
        className={`flex w-full items-center justify-between gap-3 rounded-lg border px-3 py-2 text-left text-xs transition-colors ${
          open
            ? 'border-blue bg-blue/10 text-blue'
            : 'border-line bg-bg-deep/70 text-fg hover:border-blue/60'
        }`}
      >
        <span className="truncate font-medium">{formatDualDate(selected)}</span>
        <span className="shrink-0 text-[10px] text-dim">▾</span>
      </button>

      {open && (
        <div className="absolute top-full left-0 z-50 mt-2 w-80 max-w-[calc(100vw-2rem)] rounded-xl border border-line bg-panel p-3 shadow-2xl">
          <div className="mb-3 flex items-center gap-2">
            <button
              type="button"
              aria-label="previous month"
              onClick={() =>
                setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))
              }
              className="rounded-md border border-line px-2 py-0.5 text-sm text-dim transition-colors hover:border-blue/60 hover:text-blue"
            >
              ←
            </button>
            <div className="min-w-0 flex-1 text-center">
              <p className="truncate text-xs font-semibold text-fg">
                {gregorianMonthYear(month)}
              </p>
              <p className="truncate text-[10px] text-cyan">
                {jalaliRangeForGregorianMonth(month)}
              </p>
            </div>
            <button
              type="button"
              aria-label="next month"
              onClick={() =>
                setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))
              }
              className="rounded-md border border-line px-2 py-0.5 text-sm text-dim transition-colors hover:border-blue/60 hover:text-blue"
            >
              →
            </button>
          </div>

          <div className="grid grid-cols-7 gap-1">
            {WEEK_HEADERS.map((header) => (
              <span
                key={header}
                className="pb-1 text-center text-[10px] font-semibold text-dim"
              >
                {header}
              </span>
            ))}
            {cells.map((cell) => {
              const isSelected = cell.key === value
              const isToday = cell.key === dateToKey(todayKey)
              return (
                <button
                  key={cell.key}
                  type="button"
                  onClick={() => {
                    onChange(cell.key)
                    setOpen(false)
                  }}
                  className={`relative flex h-9 flex-col items-center justify-center rounded-md text-xs transition-colors ${
                    isSelected
                      ? 'bg-blue font-bold text-bg-deep'
                      : isToday
                        ? 'border border-cyan/60 text-cyan hover:bg-panel-hover'
                        : cell.inMonth
                          ? 'border border-line/50 text-fg/90 hover:border-dim/60 hover:bg-panel-hover'
                          : 'border border-line/35 bg-bg-deep/35 text-dim/85 hover:bg-panel-hover/60'
                  }`}
                >
                  <span className="leading-none tabular-nums">
                    {cell.gregorianDay}
                  </span>
                  <span
                    className={`mt-0.5 rounded-full px-1 text-[8px] leading-3 tabular-nums ${
                      isSelected
                        ? 'bg-bg-deep/20 text-bg-deep'
                        : 'bg-cyan/10 text-cyan/80'
                    }`}
                  >
                    {cell.jalali.day}
                  </span>
                </button>
              )
            })}
          </div>

          <div className="mt-2 flex items-center justify-between border-t border-line/60 pt-2 text-[10px] text-dim">
            <span>{gregorianMonthYear(month)}</span>
            <span>{jalaliMonthYear(month)}</span>
          </div>
        </div>
      )}
    </div>
  )
}

interface TimeRangePickerProps {
  start: string
  end: string
  onChange: (start: string, end: string) => void
}

const TIME_INPUT = /^(\d{1,2})(?::?(\d{2}))?$/

function parseTimeDraft(
  raw: string,
  allowEndOfDay: boolean,
): { value: string; complete: boolean } | null {
  const match = raw.trim().match(TIME_INPUT)
  if (!match) return null
  const hours = Number(match[1])
  const minutes = match[2] === undefined ? 0 : Number(match[2])
  if (hours === 24) {
    if (!allowEndOfDay || minutes !== 0) return null
  } else if (hours > 23) {
    return null
  }
  if (minutes > 59) return null
  return {
    value: timeFromMinutes(hours * 60 + minutes),
    complete: match[2] !== undefined,
  }
}

export function TimeRangePicker({ start, end, onChange }: TimeRangePickerProps) {
  const [startDraft, setStartDraft] = useState(start)
  const [endDraft, setEndDraft] = useState(end)
  const startFocused = useRef(false)
  const endFocused = useRef(false)

  useEffect(() => {
    if (!startFocused.current) setStartDraft(start)
  }, [start])

  useEffect(() => {
    if (!endFocused.current) setEndDraft(end)
  }, [end])

  const commitStart = (raw: string, normalizeDraft: boolean) => {
    const parsed = parseTimeDraft(raw, false)
    if (!parsed) {
      if (normalizeDraft) setStartDraft(start)
      return
    }
    const startMinute = Math.min(
      minutesFromTime(parsed.value),
      DAY_MINUTES - SNAP_MINUTES,
    )
    const nextStart = timeFromMinutes(startMinute)
    const endMinute = minutesFromTime(end)
    const nextEnd =
      endMinute <= startMinute
        ? timeFromMinutes(Math.min(DAY_MINUTES, startMinute + 60))
        : end
    onChange(nextStart, nextEnd)
    if (normalizeDraft) setStartDraft(nextStart)
  }

  const commitEnd = (raw: string, normalizeDraft: boolean) => {
    const parsed = parseTimeDraft(raw, true)
    if (!parsed) {
      if (normalizeDraft) setEndDraft(end)
      return
    }
    const startMinute = minutesFromTime(start)
    const minEnd = Math.min(DAY_MINUTES, startMinute + SNAP_MINUTES)
    const parsedEnd = minutesFromTime(parsed.value)
    if (parsedEnd < minEnd && !normalizeDraft) return
    const nextEnd = timeFromMinutes(Math.max(minEnd, parsedEnd))
    onChange(start, nextEnd)
    if (normalizeDraft) setEndDraft(nextEnd)
  }

  return (
    <div className="grid grid-cols-2 gap-2">
      <label className="block">
        <span className="mb-1 block text-[10px] font-semibold tracking-widest text-dim uppercase">
          Start
        </span>
        <input
          type="text"
          inputMode="numeric"
          autoComplete="off"
          spellCheck={false}
          value={startDraft}
          placeholder="HH:MM"
          title="Type a time, for example 09:30 or 930"
          onFocus={(event) => {
            startFocused.current = true
            event.currentTarget.select()
          }}
          onChange={(event) => {
            const raw = event.target.value
            setStartDraft(raw)
            const parsed = parseTimeDraft(raw, false)
            if (parsed?.complete) commitStart(parsed.value, false)
          }}
          onBlur={() => {
            startFocused.current = false
            commitStart(startDraft, true)
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault()
              event.currentTarget.blur()
            }
          }}
          className="w-full rounded-lg border border-line bg-bg-deep/80 px-2 py-1.5 font-mono text-xs text-fg placeholder:text-dim/75 focus:border-blue focus:outline-none"
        />
      </label>
      <label className="block">
        <span className="mb-1 block text-[10px] font-semibold tracking-widest text-dim uppercase">
          End
        </span>
        <input
          type="text"
          inputMode="numeric"
          autoComplete="off"
          spellCheck={false}
          value={endDraft}
          placeholder="HH:MM"
          title="Type a time, for example 10:30, 1030, or 24:00"
          onFocus={(event) => {
            endFocused.current = true
            event.currentTarget.select()
          }}
          onChange={(event) => {
            const raw = event.target.value
            setEndDraft(raw)
            const parsed = parseTimeDraft(raw, true)
            if (parsed?.complete) commitEnd(parsed.value, false)
          }}
          onBlur={() => {
            endFocused.current = false
            commitEnd(endDraft, true)
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault()
              event.currentTarget.blur()
            }
          }}
          className="w-full rounded-lg border border-line bg-bg-deep/80 px-2 py-1.5 font-mono text-xs text-fg placeholder:text-dim/75 focus:border-blue focus:outline-none"
        />
      </label>
    </div>
  )
}
