import { useEffect, useRef, useState } from 'react'
import {
  DAY_MINUTES,
  SNAP_MINUTES,
  floatingPlacement,
  timeFromMinutes,
  type FloatingPoint,
} from '../../lib/calendar'
import { dateToKey, groupColor } from '../../lib/format'
import type { BoardTask } from '../../types'
import { DualDatePicker, TimeRangePicker } from './DualDatePicker'

interface Props {
  task: BoardTask
  groupName: string
  anchor: FloatingPoint
  onSave: (values: {
    date: string
    start_time: string
    end_time: string
  }) => Promise<void> | void
  onCancel: () => void
}

function defaultRange() {
  const now = new Date()
  const minute = Math.ceil(
    (now.getHours() * 60 +
      now.getMinutes() +
      now.getSeconds() / 60) /
      SNAP_MINUTES,
  ) * SNAP_MINUTES
  const startMinute = Math.max(0, Math.min(DAY_MINUTES - SNAP_MINUTES, minute))
  return {
    date: dateToKey(now),
    start: timeFromMinutes(startMinute),
    end: timeFromMinutes(Math.min(DAY_MINUTES, startMinute + 60)),
  }
}

export function AddToCalendarPopover({
  task,
  groupName,
  anchor,
  onSave,
  onCancel,
}: Props) {
  const rootRef = useRef<HTMLDivElement>(null)
  const [initial] = useState(defaultRange)
  const [dateKey, setDateKey] = useState(initial.date)
  const [start, setStart] = useState(initial.start)
  const [end, setEnd] = useState(initial.end)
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
  }, [onCancel])

  const placement = floatingPlacement(anchor, 360, 430)

  const submit = async () => {
    if (saving) return
    setSaving(true)
    try {
      await onSave({ date: dateKey, start_time: start, end_time: end })
    } finally {
      setSaving(false)
    }
  }

  return (
    <div
      ref={rootRef}
      style={{ left: placement.left, top: placement.top }}
      className="fixed z-50 w-[360px] rounded-xl border border-line bg-panel p-4 shadow-2xl"
    >
      <form
        onSubmit={(event) => {
          event.preventDefault()
          void submit()
        }}
      >
        <div className="mb-3 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="text-xs font-semibold tracking-widest text-dim uppercase">
              Add to calendar
            </h3>
            <p className="mt-1 line-clamp-2 text-sm font-semibold text-fg">
              {task.description}
            </p>
            <p className="mt-1 flex items-center gap-1.5 text-[10px] text-dim">
              <span
                className="h-2 w-2 shrink-0 rounded-full"
                style={{ backgroundColor: groupColor(groupName) }}
              />
              <span className="truncate">{groupName}</span>
              <span>· task #{task.id}</span>
            </p>
          </div>
          <button
            type="button"
            onClick={onCancel}
            className="rounded-md px-1.5 text-sm text-dim transition-colors hover:text-fg"
          >
            ✕
          </button>
        </div>

        <div className="mb-3">
          <DualDatePicker value={dateKey} onChange={setDateKey} />
        </div>

        <div className="mb-3">
          <TimeRangePicker
            start={start}
            end={end}
            onChange={(nextStart, nextEnd) => {
              setStart(nextStart)
              setEnd(nextEnd)
            }}
          />
        </div>

        <p className="mb-3 rounded-lg border border-line/70 bg-bg-deep/50 px-3 py-2 text-[10px] leading-relaxed text-dim">
          Creates a linked calendar block, or moves this task’s existing calendar
          occurrence to the selected time.
        </p>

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
            className="rounded-md bg-cyan px-3 py-1.5 text-xs font-semibold text-bg-deep transition-opacity disabled:opacity-50"
          >
            {saving ? 'Saving…' : 'Add to Calendar'}
          </button>
        </div>
      </form>
    </div>
  )
}
