import { useRef, useState } from 'react'
import { formatDuration, groupColor } from '../../lib/format'
import type { BoardTask } from '../../types'

interface TaskRowProps {
  task: BoardTask
  groupName: string
  showGroupDot?: boolean
  selected: boolean
  dragging?: boolean
  editing: boolean
  isActive?: boolean
  liveTracking?: boolean
  busy?: boolean
  mode: 'open' | 'postponed'
  onStartEdit: () => void
  onCommitEdit: (nextTitle: string) => Promise<void> | void
  onCancelEdit: () => void
  onTrack?: () => void
  onComplete: () => void
  onPostpone?: () => void
  onRestore?: () => void
  onClick: (e: React.MouseEvent) => void
  onContextMenu: (e: React.MouseEvent) => void
  onDragStart: (e: React.DragEvent) => void
  onDragEnd: () => void
}

export function BoardTaskRow({
  task,
  groupName,
  showGroupDot = false,
  selected,
  dragging = false,
  editing,
  isActive = false,
  liveTracking = false,
  busy = false,
  mode,
  onStartEdit,
  onCommitEdit,
  onCancelEdit,
  onTrack,
  onComplete,
  onPostpone,
  onRestore,
  onClick,
  onContextMenu,
  onDragStart,
  onDragEnd,
}: TaskRowProps) {
  const hasDuration = task.today_seconds > 0 || task.total_seconds > 0

  return (
    <div
      draggable={!editing}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      onClick={onClick}
      onContextMenu={onContextMenu}
      title={`${task.description}\n#${task.id} · ${groupName} — click to select · double-click to rename · drag to sidebar · right-click for calendar`}
      className={`group flex items-center gap-2.5 rounded-lg border px-3 py-2 transition-colors select-none ${
        editing
          ? 'border-blue/70 bg-panel'
          : isActive
            ? 'cursor-grab border-green/60 bg-green/[0.08] active:cursor-grabbing'
            : selected
              ? 'cursor-grab border-blue bg-blue/15 active:cursor-grabbing'
              : 'cursor-grab border-line/50 bg-bg-deep/35 hover:border-line hover:bg-panel-hover/50 active:cursor-grabbing'
      } ${dragging ? 'opacity-45' : ''}`}
    >
      {showGroupDot && (
        <span
          className="h-2 w-2 shrink-0 rounded-full"
          style={{ backgroundColor: groupColor(groupName) }}
          title={groupName}
        />
      )}

      {isActive && !editing && (
        <span
          className="h-2 w-2 shrink-0 rounded-full bg-green shadow-[0_0_6px_rgba(158,206,106,0.75)]"
          title="Currently tracking"
        />
      )}

      <div className="min-w-0 flex-1">
        {editing ? (
          <InlineTitleEditor
            initialValue={task.description}
            onCommit={onCommitEdit}
            onCancel={onCancelEdit}
          />
        ) : (
          <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
            <p
              dir="auto"
              onDoubleClick={(e) => {
                e.stopPropagation()
                onStartEdit()
              }}
              className="min-w-0 flex-1 truncate text-xs leading-snug text-fg/95"
            >
              {task.description}
            </p>
            {hasDuration && (
              <span className="shrink-0 font-mono text-[10px] tabular-nums text-dim">
                {task.today_seconds > 0 && (
                  <span className="text-cyan">
                    {formatDuration(task.today_seconds)} today
                  </span>
                )}
                {task.today_seconds > 0 && task.total_seconds > 0 && ' · '}
                {task.total_seconds > 0 && formatDuration(task.total_seconds)}
              </span>
            )}
          </div>
        )}
      </div>

      {!editing && (
        <div
          className={`flex shrink-0 items-center gap-1 ${
            isActive
              ? ''
              : 'pointer-events-none opacity-0 transition-opacity group-hover:pointer-events-auto group-hover:opacity-100 group-focus-within:pointer-events-auto group-focus-within:opacity-100'
          }`}
          onClick={(e) => e.stopPropagation()}
          onMouseDown={(e) => e.stopPropagation()}
          onPointerDown={(e) => e.stopPropagation()}
        >
          {mode === 'open' && isActive && (
            <span className="rounded border border-green/40 bg-green/10 px-1.5 py-0.5 text-[10px] font-medium text-green">
              Tracking
            </span>
          )}
          {mode === 'open' && !isActive && onTrack && (
            <button
              type="button"
              draggable={false}
              disabled={busy}
              onClick={onTrack}
              title={
                liveTracking
                  ? 'Switch tracking to this task'
                  : 'Start tracking this task'
              }
              aria-label={
                liveTracking
                  ? `Switch tracking to ${task.description}`
                  : `Start tracking ${task.description}`
              }
              className="flex h-6 w-6 items-center justify-center rounded border border-transparent text-[11px] text-cyan transition-colors hover:border-cyan/35 hover:bg-cyan/15 disabled:opacity-50"
            >
              ▶
            </button>
          )}
          <button
            type="button"
            draggable={false}
            disabled={busy}
            onClick={onStartEdit}
            title="Rename task"
            aria-label={`Rename ${task.description}`}
            className="flex h-6 w-6 items-center justify-center rounded border border-transparent text-[11px] text-dim transition-colors hover:border-line hover:bg-panel hover:text-fg disabled:opacity-50"
          >
            ✎
          </button>
          {mode === 'postponed' && onRestore && (
            <button
              type="button"
              draggable={false}
              disabled={busy}
              onClick={onRestore}
              title={`Restore back to ${groupName}`}
              aria-label={`Restore ${task.description}`}
              className="flex h-6 w-6 items-center justify-center rounded border border-transparent text-xs text-cyan transition-colors hover:border-cyan/35 hover:bg-cyan/15 disabled:opacity-50"
            >
              ↩
            </button>
          )}
          <button
            type="button"
            draggable={false}
            disabled={busy}
            onClick={onComplete}
            title="Mark task done"
            aria-label={`Mark ${task.description} done`}
            className="flex h-6 w-6 items-center justify-center rounded border border-transparent text-xs font-semibold text-green transition-colors hover:border-green/35 hover:bg-green/15 disabled:opacity-50"
          >
            ✓
          </button>
          {mode === 'open' && onPostpone && (
            <button
              type="button"
              draggable={false}
              disabled={busy}
              onClick={onPostpone}
              title="Move to Postponed"
              aria-label={`Postpone ${task.description}`}
              className="flex h-6 w-6 items-center justify-center rounded border border-transparent text-[11px] text-yellow transition-colors hover:border-yellow/35 hover:bg-yellow/15 disabled:opacity-50"
            >
              ⏳
            </button>
          )}
        </div>
      )}
    </div>
  )
}

function InlineTitleEditor({
  initialValue,
  onCommit,
  onCancel,
}: {
  initialValue: string
  onCommit: (nextTitle: string) => Promise<void> | void
  onCancel: () => void
}) {
  const [value, setValue] = useState(initialValue)
  const doneRef = useRef(false)

  const commit = () => {
    if (doneRef.current) return
    doneRef.current = true
    const trimmed = value.trim()
    if (!trimmed || trimmed === initialValue) {
      onCancel()
      return
    }
    void onCommit(trimmed)
  }

  const cancel = () => {
    if (doneRef.current) return
    doneRef.current = true
    onCancel()
  }

  return (
    <input
      autoFocus
      dir="auto"
      value={value}
      onChange={(e) => setValue(e.target.value)}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault()
          e.stopPropagation()
          commit()
        } else if (e.key === 'Escape') {
          e.preventDefault()
          e.stopPropagation()
          cancel()
        }
      }}
      onBlur={commit}
      aria-label="Edit task title"
      className="h-6 w-full rounded border border-blue/60 bg-bg-deep px-2 text-xs text-fg focus:outline-none"
    />
  )
}

export function DoneTaskRow({
  task,
  groupName,
  showGroupDot = true,
}: {
  task: BoardTask
  groupName: string
  showGroupDot?: boolean
}) {
  return (
    <div
      title={`${task.description}\n#${task.id} · ${groupName}`}
      className="flex items-center gap-2.5 rounded-lg border border-line/40 bg-bg-deep/25 px-3 py-2"
    >
      {showGroupDot && (
        <span
          className="h-2 w-2 shrink-0 rounded-full opacity-60"
          style={{ backgroundColor: groupColor(groupName) }}
          title={groupName}
        />
      )}
      <p
        dir="auto"
        className="min-w-0 flex-1 truncate text-xs text-dim line-through"
      >
        {task.description}
      </p>
      {task.total_seconds > 0 && (
        <span className="shrink-0 font-mono text-[10px] tabular-nums text-dim/75">
          {formatDuration(task.total_seconds)}
        </span>
      )}
    </div>
  )
}
