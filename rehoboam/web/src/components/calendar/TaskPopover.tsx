import { useEffect, useState } from 'react'
import { type FloatingPoint } from '../../lib/calendar'
import { useFloatingPosition } from '../../hooks/useFloatingPosition'
import { groupColor } from '../../lib/format'
import type { CalendarBlock, Group } from '../../types'
import { DualDatePicker, TimeRangePicker } from './DualDatePicker'

export interface TaskDraft {
  date: string
  start_time: string
  end_date?: string
  end_time: string
  title: string
  notes: string
  group_name: string
}

export interface TaskSaveValues {
  date: string
  start_time: string
  end_date?: string
  end_time: string
  title: string
  notes: string
  group_name: string
  push_to_kanban: boolean
}

interface Props {
  initial: CalendarBlock | null
  draft: TaskDraft
  groups: Group[]
  anchor: FloatingPoint
  onSave: (values: TaskSaveValues) => Promise<void> | void
  onDelete?: () => void
  onCancel: () => void
}

export function TaskPopover({
  initial,
  draft,
  groups,
  anchor,
  onSave,
  onDelete,
  onCancel,
}: Props) {
  const { ref: rootRef, position } = useFloatingPosition(anchor, 12)
  const [dateKey, setDateKey] = useState(initial?.date ?? draft.date)
  const [start, setStart] = useState(initial?.start_time ?? draft.start_time)
  const [end, setEnd] = useState(initial?.end_time ?? draft.end_time)
  const [title, setTitle] = useState(initial?.title ?? draft.title)
  const [notes, setNotes] = useState(initial?.notes ?? draft.notes)
  const [groupName, setGroupName] = useState(
    initial?.group_name ?? draft.group_name,
  )
  const [pushToKanban, setPushToKanban] = useState(false)
  const [saving, setSaving] = useState(false)
  const [groupOpen, setGroupOpen] = useState(false)

  const linked = initial?.board_task_id !== null && initial?.board_task_id !== undefined
  const done = initial?.is_done === true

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

  const options: Group[] = groups.filter(
    (group) => group.name.toLowerCase() !== 'done',
  )
  if (groupName && !options.some((group) => group.name === groupName)) {
    options.unshift({ id: -1, name: groupName, position: -1, is_hidden: false })
  }

  const submit = async () => {
    if (saving) return
    setSaving(true)
    try {
      await onSave({
        date: dateKey,
        start_time: start,
        end_time: end,
        title: title.trim() || '(No title)',
        notes,
        group_name: groupName,
        push_to_kanban: pushToKanban,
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
        width: 'min(388px, calc(100vw - 1rem))',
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
        <div className="mb-3 flex items-center justify-between gap-2">
          <h3 className="text-xs font-semibold tracking-widest text-dim uppercase">
            {initial ? 'Edit task' : 'New task'}
          </h3>
          {initial && (
            <span
              className={`rounded-full border px-2 py-0.5 text-[10px] ${
                done ? 'border-green/40 text-green' : 'border-line text-dim'
              }`}
            >
              {done ? '✓ Done' : linked ? 'Kanban linked' : 'Temporary'}
            </span>
          )}
          <button
            type="button"
            onClick={onCancel}
            className="ml-auto rounded-md px-1.5 text-sm text-dim transition-colors hover:text-fg"
          >
            ✕
          </button>
        </div>

        <label className="mb-2 block">
          <input
            autoFocus
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            onFocus={(event) => {
              if (event.currentTarget.value === '(No title)') {
                event.currentTarget.select()
              }
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault()
                void submit()
              }
            }}
            placeholder="Add title"
            className="w-full rounded-lg border border-line bg-bg-deep/80 px-3 py-2 text-sm font-semibold text-fg placeholder:text-dim/80 focus:border-blue focus:outline-none"
          />
        </label>

        <label className="mb-3 block">
          <span className="mb-1 block text-[10px] font-semibold tracking-widest text-dim uppercase">
            Notes
          </span>
          <textarea
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            rows={2}
            placeholder="Description"
            className="w-full resize-none rounded-lg border border-line bg-bg-deep/80 px-3 py-2 text-xs text-fg placeholder:text-dim/80 focus:border-blue focus:outline-none"
          />
        </label>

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

        <div className="relative mb-3">
          <span className="mb-1 block text-[10px] font-semibold tracking-widest text-dim uppercase">
            Rehoboam group
          </span>
          <button
            type="button"
            onClick={() => setGroupOpen((value) => !value)}
            className="flex w-full items-center gap-2 rounded-lg border border-line bg-bg-deep/80 px-3 py-2 text-left text-xs text-fg focus:border-blue focus:outline-none"
          >
            <span
              className="h-2.5 w-2.5 shrink-0 rounded-full"
              style={{ backgroundColor: groupColor(groupName) }}
            />
            <span className="truncate">{groupName || 'Calendar'}</span>
            <span className="ml-auto text-[10px] text-dim">▾</span>
          </button>
          {groupOpen && (
            <div className="no-scrollbar absolute top-full right-0 left-0 z-20 mt-1 max-h-40 overflow-y-auto rounded-lg border border-line bg-panel py-1 shadow-xl">
              {options.map((group) => (
                <button
                  key={`${group.id}-${group.name}`}
                  type="button"
                  onClick={() => {
                    setGroupName(group.name)
                    setGroupOpen(false)
                  }}
                  className={`flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs transition-colors hover:bg-panel-hover ${
                    group.name === groupName ? 'text-blue' : 'text-fg/90'
                  }`}
                >
                  <span
                    className="h-2.5 w-2.5 shrink-0 rounded-full"
                    style={{ backgroundColor: groupColor(group.name) }}
                  />
                  <span className="truncate">{group.name}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        {linked ? (
          <p className="mb-3 rounded-lg border border-line/70 bg-bg-deep/50 px-3 py-2 text-[10px] leading-relaxed text-dim">
            This block is linked to Kanban task #{initial?.board_task_id}. Title
            and group edits stay in sync with the board. Deleting this block
            leaves the Kanban task intact.
          </p>
        ) : (
          <label className="mb-3 flex cursor-pointer items-center gap-2 rounded-lg border border-line/70 bg-bg-deep/50 px-3 py-2 text-xs text-fg/90">
            <input
              type="checkbox"
              checked={pushToKanban}
              onChange={(event) => setPushToKanban(event.target.checked)}
              className="accent-blue"
            />
            <span className="flex-1">Add to Kanban Board</span>
            <span className="text-[10px] text-dim">creates a real task</span>
          </label>
        )}

        <div className="flex items-center gap-2">
          {initial && onDelete && (
            <button
              type="button"
              onClick={onDelete}
              className="rounded-md border border-red/40 px-3 py-1.5 text-xs text-red transition-colors hover:bg-red/10"
            >
              Delete
            </button>
          )}
          <button
            type="button"
            onClick={onCancel}
            className="ml-auto rounded-md border border-line px-3 py-1.5 text-xs text-dim transition-colors hover:text-fg"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="rounded-md bg-blue px-3 py-1.5 text-xs font-semibold text-bg-deep transition-opacity disabled:opacity-50"
          >
            {saving ? 'Saving…' : initial ? 'Save' : 'Create'}
          </button>
        </div>
      </form>
    </div>
  )
}
