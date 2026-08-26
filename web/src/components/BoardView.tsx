import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { api } from '../api'
import { useVisibleGroups } from '../hooks/useVisibleGroups'
import { formatDuration, groupColor } from '../lib/format'
import type { Board, Group } from '../types'
import { Card } from './TrackingCard'

interface Props {
  board: Board | null
  /** immediate refetch of board data (called after a successful move) */
  refreshBoard: () => void
}

const DONE = 'done'
const MIME = 'text/plain'

export function BoardView({ board, refreshBoard }: Props) {
  // optimistic moves: taskId -> target group id (wins until a poll confirms)
  const [overrides, setOverrides] = useState<Map<number, number>>(new Map())
  const [dragOverKey, setDragOverKey] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const draggingId = useRef<number | null>(null)

  const allGroups = useMemo(() => board?.groups ?? [], [board])
  const { isVisible, toggle } = useVisibleGroups(
    useMemo(() => allGroups.map((g) => g.id), [allGroups]),
  )

  // clear an override once polled data confirms the move landed
  useEffect(() => {
    if (!board || overrides.size === 0) return
    setOverrides((prev) => {
      const next = new Map(prev)
      let changed = false
      for (const [taskId, groupId] of prev) {
        const real = board.tasks.find((t) => t.id === taskId)
        if (real && real.group_id === groupId) {
          next.delete(taskId)
          changed = true
        }
      }
      return changed ? next : prev
    })
  }, [board, overrides])

  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(null), 4000)
    return () => clearTimeout(timer)
  }, [notice])

  const doneGroupId = useMemo(
    () =>
      allGroups.find((g) => g.name.toLowerCase() === DONE)?.id ?? null,
    [allGroups],
  )

  const effectiveGroup = useCallback(
    (t: { id: number; group_id: number }): number => overrides.get(t.id) ?? t.group_id,
    [overrides],
  )

  const columns = useMemo(() => {
    if (!board) return []
    const open = board.tasks.filter((t) => !t.is_done)
    return allGroups
      .filter((g) => g.name.toLowerCase() !== DONE && isVisible(g.id))
      .map((g: Group) => ({
        group: g,
        tasks: open
          .filter((t) => effectiveGroup(t) === g.id)
          .sort(
            (a, b) =>
              b.created_at.localeCompare(a.created_at) || b.id - a.id,
          ),
      }))
  }, [board, allGroups, isVisible, effectiveGroup])

  const doneTasks = useMemo(() => {
    if (!board) return []
    return board.tasks
      .filter((t) => t.is_done && !overrides.has(t.id))
      // completion time = updated_at (mark_task_done bumps it), newest first
      .sort(
        (a, b) =>
          b.updated_at.localeCompare(a.updated_at) || b.id - a.id,
      )
  }, [board, overrides])

  const handleDrop = useCallback(
    async (targetGroupId: number, groupName: string, e: React.DragEvent) => {
      e.preventDefault()
      setDragOverKey(null)
      const id = Number(e.dataTransfer.getData(MIME))
      const task = board?.tasks.find((t) => t.id === id)
      if (!task || task.is_done || overrides.get(id) === targetGroupId) return
      if (task.group_id === targetGroupId && !overrides.has(id)) return

      const previous = overrides.get(id)
      setOverrides((m) => new Map(m).set(id, targetGroupId))
      try {
        if (groupName.toLowerCase() === DONE) {
          await api.taskDone(id)
        } else {
          await api.moveTask(id, groupName)
        }
        refreshBoard()
      } catch (err) {
        setOverrides((m) => {
          const next = new Map(m)
          if (previous === undefined) next.delete(id)
          else next.set(id, previous)
          return next
        })
        setNotice(
          `${err instanceof Error ? err.message : 'move failed'} — "${task.description.slice(0, 40)}…" reverted`,
        )
      }
    },
    [board, overrides, refreshBoard],
  )

  if (!board) {
    return (
      <Card>
        <h2 className="mb-3 text-xs font-semibold tracking-widest text-dim uppercase">Board</h2>
        <div className="h-24 animate-pulse" />
      </Card>
    )
  }

  return (
    <Card>
      <div className="mb-3 flex items-center gap-3">
        <h2 className="shrink-0 text-xs font-semibold tracking-widest text-dim uppercase">
          Board
        </h2>
        <div className="flex flex-wrap items-center gap-1.5">
          {allGroups.map((g) => (
            <button
              key={g.id}
              type="button"
              onClick={() => toggle(g.id)}
              title={isVisible(g.id) ? 'hide group' : 'show group'}
              className={`flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs transition-all ${
                isVisible(g.id)
                  ? 'border-line bg-panel-hover/60 text-fg'
                  : 'border-line/50 bg-transparent text-dim opacity-60'
              }`}
            >
              <span
                className="h-2 w-2 rounded-full"
                style={{
                  backgroundColor: groupColor(g.name),
                  opacity: isVisible(g.id) ? 1 : 0.35,
                }}
              />
              {g.name}
            </button>
          ))}
        </div>
        <span className="ml-auto shrink-0 text-[10px] text-dim">
          drag cards between columns · click pills to filter
        </span>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {columns.map(({ group, tasks }) => (
          <Column
            key={group.id}
            group={group}
            tasks={tasks}
            highlight={dragOverKey === String(group.id)}
            onDragOver={(e) => {
              e.preventDefault()
              e.dataTransfer.dropEffect = 'move'
              setDragOverKey(String(group.id))
            }}
            onDragLeave={() =>
              setDragOverKey((k) => (k === String(group.id) ? null : k))
            }
            onDrop={(e) => handleDrop(group.id, group.name, e)}
          >
            {tasks.length === 0 && (
              <p className="rounded-md border border-dashed border-line/70 px-2 py-3 text-center text-[11px] text-dim">
                drop cards here
              </p>
            )}
            {tasks.map((t) => (
              <div
                key={t.id}
                draggable
                onDragStart={(e) => {
                  draggingId.current = t.id
                  e.dataTransfer.setData(MIME, String(t.id))
                  e.dataTransfer.effectAllowed = 'move'
                }}
                onDragEnd={() => (draggingId.current = null)}
                title={`${t.description}\n#id ${t.id} — drag to another group`}
                className="cursor-grab rounded-md border border-line/60 bg-panel px-2.5 py-1.5 transition-colors hover:border-dim/50 active:cursor-grabbing"
              >
                <p className="line-clamp-2 text-xs leading-snug text-fg/90">
                  {t.description}
                </p>
                {(t.today_seconds > 0 || t.total_seconds > 0) && (
                  <p className="mt-1 flex gap-2 font-mono text-[10px] tabular-nums">
                    {t.today_seconds > 0 && (
                      <span className="text-cyan">{formatDuration(t.today_seconds)} today</span>
                    )}
                    {t.total_seconds > 0 && (
                      <span className="text-dim">Σ {formatDuration(t.total_seconds)}</span>
                    )}
                  </p>
                )}
              </div>
            ))}
          </Column>
        ))}

        {/* done column — completes on drop; its cards don't drag */}
        {doneGroupId !== null && isVisible(doneGroupId) && (
          <Column
            group={allGroups.find((g) => g.id === doneGroupId)!}
            tasks={doneTasks}
            muted
            highlight={dragOverKey === DONE}
            onDragOver={(e) => {
              e.preventDefault()
              e.dataTransfer.dropEffect = 'move'
              setDragOverKey(DONE)
            }}
            onDragLeave={() => setDragOverKey((k) => (k === DONE ? null : k))}
            onDrop={(e) =>
              handleDrop(
                doneGroupId,
                allGroups.find((g) => g.id === doneGroupId)?.name ?? DONE,
                e,
              )
            }
          >
            <div className="mb-2 flex items-center gap-2">
              <span className="text-sm font-semibold text-green">✓</span>
              <span className="ml-auto text-xs text-dim">{doneTasks.length}</span>
            </div>
            <ul className="max-h-72 space-y-1 overflow-y-auto pr-1">
              {doneTasks.map((t) => (
                <li key={t.id} title={t.description} className="px-1 py-0.5">
                  <p className="line-clamp-1 text-xs text-dim line-through">
                    {t.description}
                  </p>
                </li>
              ))}
            </ul>
          </Column>
        )}
      </div>

      {notice && (
        <div className="fixed right-4 bottom-4 z-50 max-w-sm rounded-lg border border-red/50 bg-panel px-4 py-3 text-sm text-red shadow-xl">
          ⚠ {notice}
        </div>
      )}
    </Card>
  )
}

function Column({
  group,
  tasks,
  children,
  muted = false,
  highlight,
  onDragOver,
  onDragLeave,
  onDrop,
}: {
  group: Group
  tasks: unknown[]
  children?: React.ReactNode
  muted?: boolean
  highlight: boolean
  onDragOver: (e: React.DragEvent) => void
  onDragLeave: () => void
  onDrop: (e: React.DragEvent) => void
}) {
  return (
    <div
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
      className={`rounded-lg border p-3 transition-colors ${
        highlight
          ? 'border-blue bg-blue/10'
          : muted
            ? 'border-line bg-bg-deep/40'
            : 'border-line bg-bg-deep/60'
      }`}
    >
      {!muted && (
        <div className="mb-2 flex items-center gap-2">
          <span
            className="h-2 w-2 rounded-full"
            style={{ backgroundColor: groupColor(group.name) }}
          />
          <span className="truncate text-sm font-semibold">{group.name}</span>
          <span className="ml-auto text-xs text-dim">{tasks.length}</span>
        </div>
      )}
      {muted ? (
        children
      ) : (
        <ul className="max-h-72 space-y-1.5 overflow-y-auto pr-1">{children}</ul>
      )}
    </div>
  )
}
