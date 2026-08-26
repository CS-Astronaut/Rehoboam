import { useEffect, useMemo, useRef, useState } from 'react'

/** First weekday of a column — Saturday (JS getDay(): Sun=0 … Sat=6). */
const WEEK_START = 6

const WD_LABELS = ['Sa', 'Su', 'Mo', 'Tu', 'We', 'Th', 'Fr']

function toKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

interface Props {
  /** selected date key 'YYYY-MM-DD' */
  value: string
  onPick: (key: string) => void
  onClose: () => void
}

export function MiniCalendar({ value, onPick, onClose }: Props) {
  const initial = useMemo(() => {
    const [y, m] = value.split('-').map(Number)
    return new Date(y, m - 1, 1)
  }, [value])
  const [month, setMonth] = useState(initial)

  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose()
    }
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [onClose])

  const cells = useMemo(() => {
    const first = new Date(month.getFullYear(), month.getMonth(), 1)
    const lead = (first.getDay() - WEEK_START + 7) % 7
    const out: { key: string; day: number; inMonth: boolean }[] = []
    for (let i = lead; i > 0; i--) {
      const d = new Date(first)
      d.setDate(d.getDate() - i)
      out.push({ key: toKey(d), day: d.getDate(), inMonth: false })
    }
    const last = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate()
    for (let d = 1; d <= last; d++) {
      out.push({
        key: toKey(new Date(month.getFullYear(), month.getMonth(), d)),
        day: d,
        inMonth: true,
      })
    }
    while (out.length % 7 !== 0) {
      out.push({ key: '', day: 0, inMonth: false })
    }
    return out
  }, [month])

  const todayKey = toKey(new Date())

  return (
    <div
      ref={ref}
      className="absolute top-full left-1/2 z-40 mt-2 -translate-x-1/2 rounded-xl border border-line bg-panel p-3 shadow-2xl"
    >
      <div className="mb-2 flex items-center justify-between gap-3">
        <button
          type="button"
          aria-label="previous month"
          onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))}
          className="rounded px-1.5 text-dim hover:text-fg"
        >
          ‹
        </button>
        <span className="text-xs font-semibold">
          {month.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}
        </span>
        <button
          type="button"
          aria-label="next month"
          onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))}
          className="rounded px-1.5 text-dim hover:text-fg"
        >
          ›
        </button>
      </div>

      <div className="grid grid-cols-7 gap-1">
        {WD_LABELS.map((w) => (
          <span key={w} className="pb-1 text-center text-[10px] font-semibold text-dim">
            {w}
          </span>
        ))}
        {cells.map((c, i) => (
          <button
            key={i}
            type="button"
            disabled={!c.inMonth}
            onClick={() => c.inMonth && onPick(c.key)}
            className={`h-7 w-8 rounded-md text-xs tabular-nums transition-colors ${
              c.key === value
                ? 'bg-blue font-bold text-bg-deep'
                : c.key === todayKey
                  ? 'border border-cyan/60 text-cyan hover:bg-panel-hover'
                  : c.inMonth
                    ? 'text-fg/90 hover:bg-panel-hover'
                    : 'cursor-default text-transparent'
            }`}
          >
            {c.day || ''}
          </button>
        ))}
      </div>
    </div>
  )
}
