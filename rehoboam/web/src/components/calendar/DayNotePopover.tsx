import { useEffect, useState } from 'react'
import { useFloatingPosition } from '../../hooks/useFloatingPosition'
import {
  DAY_NOTE_COLORS,
  dateFromKey,
  formatDualDate,
  type FloatingPoint,
} from '../../lib/calendar'
import type { CalendarDayNote, CalendarDayNoteColor } from '../../types'

interface Props {
  mode: 'create' | 'edit'
  date: string
  initial: CalendarDayNote | null
  anchor: FloatingPoint
  onSave: (values: {
    text: string
    color: CalendarDayNoteColor
  }) => Promise<void> | void
  onDelete?: () => Promise<void> | void
  onCancel: () => void
}

export function DayNotePopover({
  mode,
  date,
  initial,
  anchor,
  onSave,
  onDelete,
  onCancel,
}: Props) {
  const { ref: rootRef, position } = useFloatingPosition(anchor, 6)
  const [text, setText] = useState(initial?.text ?? '')
  const [color, setColor] = useState<CalendarDayNoteColor>(
    initial?.color ?? 'blue',
  )
  const [saving, setSaving] = useState(false)
  const [deleting, setDeleting] = useState(false)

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

  const trimmed = text.trim()
  const busy = saving || deleting

  const submit = async () => {
    if (busy || !trimmed) return
    setSaving(true)
    try {
      await onSave({ text: trimmed, color })
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async () => {
    if (busy || !onDelete) return
    setDeleting(true)
    try {
      await onDelete()
    } finally {
      setDeleting(false)
    }
  }

  return (
    <div
      ref={rootRef}
      role="dialog"
      aria-label={mode === 'edit' ? 'Edit day note' : 'Add day note'}
      style={{
        left: position.left,
        top: position.top,
        width: 'min(320px, calc(100vw - 1rem))',
        maxHeight: 'calc(100dvh - 1rem)',
      }}
      className="fixed z-50 overflow-y-auto rounded-xl border border-line bg-panel p-3.5 shadow-2xl"
    >
      <form
        onSubmit={(event) => {
          event.preventDefault()
          void submit()
        }}
      >
        <div className="mb-2.5 flex items-center justify-between gap-2">
          <span className="truncate text-[11px] font-medium text-dim">
            {formatDualDate(dateFromKey(date))}
          </span>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Close day note popover"
            className="shrink-0 rounded-md px-1.5 text-sm text-dim transition-colors hover:text-fg"
          >
            ✕
          </button>
        </div>

        {mode === 'create' ? (
          <input
            autoFocus
            dir="auto"
            value={text}
            onChange={(event) => setText(event.target.value)}
            placeholder="Add day note..."
            aria-label="Day note text"
            className="mb-3 w-full rounded-lg border border-line bg-bg-deep/80 px-3 py-2 text-xs text-fg placeholder:text-dim/80 focus:border-blue focus:outline-none"
          />
        ) : (
          <textarea
            autoFocus
            dir="auto"
            rows={3}
            value={text}
            onChange={(event) => setText(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.shiftKey) {
                event.preventDefault()
                void submit()
              }
            }}
            placeholder="Day note..."
            aria-label="Day note text"
            className="mb-3 w-full resize-y rounded-lg border border-line bg-bg-deep/80 px-3 py-2 text-xs leading-relaxed text-fg placeholder:text-dim/80 focus:border-blue focus:outline-none"
          />
        )}

        <div className="mb-3 flex items-center gap-2">
          {DAY_NOTE_COLORS.map((option) => (
            <button
              key={option.key}
              type="button"
              title={option.label}
              aria-label={`Color ${option.label}`}
              aria-pressed={color === option.key}
              onClick={() => setColor(option.key)}
              className={`h-5 w-5 rounded-full border-2 transition-transform hover:scale-110 ${
                color === option.key
                  ? 'scale-110 border-fg'
                  : 'border-transparent opacity-75 hover:opacity-100'
              }`}
              style={{ backgroundColor: option.dot }}
            />
          ))}
        </div>

        <div className="flex items-center gap-2">
          {mode === 'edit' && onDelete && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleDelete()}
              className="rounded-md border border-red/40 px-2.5 py-1 text-xs text-red transition-colors hover:bg-red/10 disabled:opacity-50"
            >
              {deleting ? 'Deleting…' : 'Delete'}
            </button>
          )}
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="ml-auto rounded-md border border-line px-2.5 py-1 text-xs text-dim transition-colors hover:text-fg disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={busy || !trimmed}
            className="rounded-md bg-blue px-3 py-1 text-xs font-semibold text-bg-deep transition-opacity disabled:opacity-45"
          >
            {saving ? 'Saving…' : 'Save'}
          </button>
        </div>
      </form>
    </div>
  )
}
