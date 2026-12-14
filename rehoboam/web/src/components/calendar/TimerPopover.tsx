import { useEffect, useState } from 'react'
import {
  TIMER_COLORS,
  combineDateAndTime,
  localTimeKey,
  type FloatingPoint,
} from '../../lib/calendar'
import { useFloatingPosition } from '../../hooks/useFloatingPosition'
import { dateToKey } from '../../lib/format'
import type { CalendarTimer, CalendarTimerInput } from '../../types'
import { DualDatePicker } from './DualDatePicker'

interface Props {
  initial: CalendarTimer | null
  anchor: FloatingPoint
  onSave: (input: CalendarTimerInput) => Promise<void> | void
  onCancel: () => void
}

function defaultTarget(): Date {
  const date = new Date(Date.now() + 60 * 60 * 1000)
  date.setMinutes(Math.round(date.getMinutes() / 15) * 15, 0, 0)
  return date
}

export function TimerPopover({ initial, anchor, onSave, onCancel }: Props) {
  const { ref: rootRef, position } = useFloatingPosition(anchor, 12)
  const initialDate = initial ? new Date(initial.target_at) : defaultTarget()
  const [title, setTitle] = useState(initial?.title ?? '')
  const [dateKey, setDateKey] = useState(() => dateToKey(initialDate))
  const [time, setTime] = useState(() => localTimeKey(initialDate))
  const [color, setColor] = useState(initial?.color ?? TIMER_COLORS[0].value)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    const onDown = (event: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        onCancel()
      }
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onCancel()
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [onCancel, rootRef])

  const submit = async () => {
    if (saving) return
    const target = combineDateAndTime(dateKey, time)
    if (Number.isNaN(target.getTime())) return
    setSaving(true)
    try {
      await onSave({
        title: title.trim() || 'Untitled',
        target_at: target.toISOString(),
        color,
      })
    } finally {
      setSaving(false)
    }
  }

  return (
    <div
      ref={rootRef}
      style={{
        left: position.left,
        top: position.top,
        width: 'min(360px, calc(100vw - 1rem))',
        maxHeight: 'calc(100dvh - 1rem)',
      }}
      className="fixed z-50 overflow-y-auto rounded-xl border border-line bg-panel p-4 shadow-2xl"
    >
      <form
        onSubmit={(event) => {
          event.preventDefault()
          void submit()
        }}
      >
        <div className="mb-3 flex items-center justify-between gap-3">
          <h3 className="text-xs font-semibold tracking-widest text-dim uppercase">
            {initial ? 'Edit countdown' : 'Add countdown'}
          </h3>
          <button
            type="button"
            onClick={onCancel}
            className="rounded-md px-1.5 text-sm text-dim transition-colors hover:text-fg"
          >
            ✕
          </button>
        </div>

        <label className="mb-3 block">
          <span className="mb-1 block text-[10px] font-semibold tracking-widest text-dim uppercase">
            Title
          </span>
          <input
            autoFocus
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            placeholder="Project Defense"
            className="w-full rounded-lg border border-line bg-bg-deep/80 px-3 py-2 text-sm text-fg placeholder:text-dim/80 focus:border-blue focus:outline-none"
          />
        </label>

        <div className="mb-3">
          <DualDatePicker value={dateKey} onChange={setDateKey} />
        </div>

        <label className="mb-3 block">
          <span className="mb-1 block text-[10px] font-semibold tracking-widest text-dim uppercase">
            Time
          </span>
          <input
            type="time"
            step={900}
            value={time}
            onChange={(event) => setTime(event.target.value)}
            className="w-full rounded-lg border border-line bg-bg-deep/80 px-3 py-2 font-mono text-sm text-fg focus:border-blue focus:outline-none"
          />
        </label>

        <div className="mb-4">
          <span className="mb-1.5 block text-[10px] font-semibold tracking-widest text-dim uppercase">
            Ring color
          </span>
          <div className="flex items-center gap-2">
            {TIMER_COLORS.map((option) => (
              <button
                key={option.value}
                type="button"
                title={option.label}
                aria-label={option.label}
                onClick={() => setColor(option.value)}
                className={`h-7 w-7 rounded-full border-2 transition-transform hover:scale-110 ${
                  color === option.value
                    ? 'border-fg scale-110'
                    : 'border-transparent'
                }`}
                style={{ backgroundColor: option.value }}
              />
            ))}
          </div>
        </div>

        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="rounded-md border border-line px-3 py-1.5 text-xs text-dim transition-colors hover:text-fg"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="rounded-md bg-blue px-3 py-1.5 text-xs font-semibold text-bg-deep transition-opacity disabled:opacity-50"
          >
            {saving ? 'Saving…' : initial ? 'Save' : 'Add timer'}
          </button>
        </div>
      </form>
    </div>
  )
}
