import { useEffect, useMemo, useState } from 'react'
import {
  WEEKDAYS,
  dayOffset,
  minutesFromTime,
} from '../../lib/calendar'
import { groupColor } from '../../lib/format'
import type { CalendarBlock, Group } from '../../types'

interface Props {
  weekStart: string
  blocks: CalendarBlock[]
  groups: Group[]
  onSave: (name: string, blockIds: string[]) => Promise<void> | void
  onClose: () => void
}

export function TaskSchemaModal({
  weekStart,
  blocks,
  groups,
  onSave,
  onClose,
}: Props) {
  const [name, setName] = useState('')
  const [selected, setSelected] = useState<Set<string>>(
    () => new Set(blocks.map((block) => block.id)),
  )
  const [groupFilter, setGroupFilter] = useState<string>('all')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])

  const sorted = useMemo(
    () =>
      [...blocks].sort((a, b) => {
        const dayDiff = dayOffset(a.date, weekStart) - dayOffset(b.date, weekStart)
        if (dayDiff !== 0) return dayDiff
        return minutesFromTime(a.start_time) - minutesFromTime(b.start_time)
      }),
    [blocks, weekStart],
  )

  const groupNames = useMemo(() => {
    const names = new Set<string>()
    for (const group of groups) names.add(group.name)
    for (const block of blocks) names.add(block.group_name)
    names.delete('done')
    return [...names]
  }, [blocks, groups])

  const visible =
    groupFilter === 'all'
      ? sorted
      : sorted.filter((block) => block.group_name === groupFilter)

  const allVisibleSelected =
    visible.length > 0 && visible.every((block) => selected.has(block.id))

  const toggle = (id: string) => {
    setSelected((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const selectAllVisible = () => {
    setSelected((current) => {
      const next = new Set(current)
      if (allVisibleSelected) {
        for (const block of visible) next.delete(block.id)
      } else {
        for (const block of visible) next.add(block.id)
      }
      return next
    })
  }

  const submit = async () => {
    if (saving || !name.trim() || selected.size === 0) return
    setSaving(true)
    try {
      await onSave(name.trim(), [...selected])
    } finally {
      setSaving(false)
    }
  }

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div className="flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-line bg-panel shadow-2xl">
        <div className="flex items-center gap-3 border-b border-line px-5 py-3">
          <h2 className="text-sm font-semibold text-fg">Save as Task Schema</h2>
          <span className="text-[10px] text-dim">
            week of {weekStart} ({WEEKDAYS[0]}–{WEEKDAYS[6]})
          </span>
          <button
            type="button"
            onClick={onClose}
            className="ml-auto rounded-md px-1.5 text-sm text-dim transition-colors hover:text-fg"
          >
            ✕
          </button>
        </div>

        <div className="scrollbar-stable min-h-0 flex-1 overflow-y-auto px-5 py-4">
          <label className="mb-4 block">
            <span className="mb-1 block text-[10px] font-semibold tracking-widest text-dim uppercase">
              Schema name
            </span>
            <input
              autoFocus
              value={name}
              onChange={(event) => setName(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault()
                  void submit()
                }
              }}
              placeholder="Standard Week"
              className="w-full rounded-lg border border-line bg-bg-deep/80 px-3 py-2 text-sm text-fg placeholder:text-dim/80 focus:border-blue focus:outline-none"
            />
          </label>

          <div className="mb-2 flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setGroupFilter('all')}
              className={`rounded-full border px-2 py-0.5 text-[10px] transition-colors ${
                groupFilter === 'all'
                  ? 'border-blue bg-blue/15 text-blue'
                  : 'border-line text-dim hover:text-fg'
              }`}
            >
              All groups
            </button>
            {groupNames.map((group) => (
              <button
                key={group}
                type="button"
                onClick={() => setGroupFilter(group)}
                className={`flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10px] transition-colors ${
                  groupFilter === group
                    ? 'border-blue bg-blue/15 text-blue'
                    : 'border-line text-dim hover:text-fg'
                }`}
              >
                <span
                  className="h-2 w-2 rounded-full"
                  style={{ backgroundColor: groupColor(group) }}
                />
                {group}
              </button>
            ))}
            <button
              type="button"
              onClick={selectAllVisible}
              className="ml-auto rounded-md border border-line px-2 py-0.5 text-[10px] text-dim transition-colors hover:text-fg"
            >
              {allVisibleSelected ? 'Deselect all' : 'Select all'}
            </button>
          </div>

          <div className="space-y-1">
            {visible.length === 0 && (
              <p className="rounded-lg border border-dashed border-line/70 px-3 py-6 text-center text-xs text-dim">
                No tasks in this week yet.
              </p>
            )}
            {visible.map((block) => {
              const offset = dayOffset(block.date, weekStart)
              const checked = selected.has(block.id)
              return (
                <label
                  key={block.id}
                  className={`flex cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-2 text-xs transition-colors ${
                    checked
                      ? 'border-blue/30 bg-blue/5'
                      : 'border-line/60 bg-bg-deep/40 opacity-85'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggle(block.id)}
                    className="accent-blue"
                  />
                  <span
                    className="h-2.5 w-2.5 shrink-0 rounded-full"
                    style={{ backgroundColor: groupColor(block.group_name) }}
                  />
                  <span className="min-w-0 flex-1 truncate">
                    <span className="text-dim">[{block.group_name}]</span>{' '}
                    <span className="font-medium text-fg/90">{block.title}</span>
                  </span>
                  <span className="shrink-0 text-[10px] text-cyan">
                    {WEEKDAYS[offset] ?? '?'}
                  </span>
                  <span className="shrink-0 font-mono text-[10px] tabular-nums text-dim">
                    {block.start_time} - {block.end_time}
                  </span>
                </label>
              )
            })}
          </div>
        </div>

        <div className="flex items-center gap-2 border-t border-line px-5 py-3">
          <span className="text-[10px] text-dim">
            {selected.size} task{selected.size === 1 ? '' : 's'} selected
          </span>
          <button
            type="button"
            onClick={onClose}
            className="ml-auto rounded-md border border-line px-3 py-1.5 text-xs text-dim transition-colors hover:text-fg"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => void submit()}
            disabled={saving || !name.trim() || selected.size === 0}
            className="rounded-md bg-blue px-3 py-1.5 text-xs font-semibold text-bg-deep transition-opacity disabled:opacity-50"
          >
            {saving ? 'Saving…' : 'Save schema'}
          </button>
        </div>
      </div>
    </div>
  )
}
