import { useState } from 'react'
import { groupColor } from '../../lib/format'
import type { Group } from '../../types'

interface Props {
  groups: Group[]
  selectedGroup: string
  lockedGroup?: string
  onGroupChange: (groupName: string) => void
  onAdd: (groupName: string, description: string) => Promise<boolean>
}

export function QuickAddBar({
  groups,
  selectedGroup,
  lockedGroup,
  onGroupChange,
  onAdd,
}: Props) {
  const [text, setText] = useState('')
  const [submitting, setSubmitting] = useState(false)

  const targetGroup = lockedGroup ?? selectedGroup

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    const trimmed = text.trim()
    if (!trimmed || submitting) return
    setSubmitting(true)
    try {
      const ok = await onAdd(targetGroup, trimmed)
      if (ok) setText('')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <form
      onSubmit={(e) => void submit(e)}
      className="flex shrink-0 items-center gap-2 border-b border-line/50 bg-bg-deep/25 px-4 py-2"
    >
      <input
        type="text"
        dir="auto"
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder={
          lockedGroup
            ? `+ Add a task to ${lockedGroup}…`
            : '+ Add a task…'
        }
        aria-label="Quick add task"
        className="min-w-0 flex-1 rounded-md border border-line/70 bg-panel/80 px-2.5 py-1.5 text-xs text-fg placeholder:text-dim/80 focus:border-blue/70 focus:outline-none"
      />
      {lockedGroup === undefined && (
        <div className="relative shrink-0">
          <span
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 left-2.5 h-2 w-2 -translate-y-1/2 rounded-full"
            style={{ backgroundColor: groupColor(selectedGroup) }}
          />
          <select
            value={selectedGroup}
            onChange={(e) => onGroupChange(e.target.value)}
            aria-label="Target group for new task"
            className="cursor-pointer rounded-md border border-line/80 bg-panel py-1.5 pr-2.5 pl-6 text-xs text-fg transition-colors hover:border-blue/50 focus:border-blue/70 focus:outline-none"
          >
            {groups.length === 0 ? (
              <option value={selectedGroup}>{selectedGroup}</option>
            ) : (
              groups.map((g) => (
                <option key={g.id} value={g.name}>
                  {g.name}
                </option>
              ))
            )}
          </select>
        </div>
      )}
      <button
        type="submit"
        disabled={!text.trim() || submitting}
        className="shrink-0 rounded-md border border-blue/45 bg-blue/15 px-2.5 py-1.5 text-xs font-medium text-blue transition-colors hover:bg-blue/25 disabled:cursor-default disabled:opacity-40"
      >
        Add
      </button>
    </form>
  )
}
