import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { api } from '../api'
import { useVisibleGroups } from '../hooks/useVisibleGroups'
import { formatDuration, groupColor } from '../lib/format'
import { AddToCalendarPopover } from './calendar/AddToCalendarPopover'
import { BoardTaskContextMenu } from './calendar/BoardTaskContextMenu'
import { Skeleton } from './Skeleton'
import type { Board, BoardTask, Group } from '../types'
import { Card } from './TrackingCard'

interface Props {
  board: Board | null
  /** immediate refetch of board data (called after a successful mutation) */
  refreshBoard: () => void
  /** task currently tracking (from /api/live) — protected from deletion */
  activeTaskId: number | null
}

const DONE = 'done'
const POSTPONED = 'postponed'
const MIME = 'text/plain'
/** drag payload: JSON array of task ids (text/plain stays as single-id fallback) */
const DND_MIME = 'application/x-rehoboam-tasks'

export function BoardView({ board, refreshBoard, activeTaskId }: Props) {
  // optimistic moves: taskId -> target group id (wins until a poll confirms)
  const [overrides, setOverrides] = useState<Map<number, number>>(new Map())
  // optimistic deletes: hidden from the UI until a poll confirms removal
  const [hidden, setHidden] = useState<Set<number>>(new Set())
  // optimistic postpone / rescue flags: win until a poll confirms
  const [postponing, setPostponing] = useState<Set<number>>(new Set())
  const [unpostponing, setUnpostponing] = useState<Set<number>>(new Set())
  const [selection, setSelection] = useState<Set<number>>(new Set())
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [addingTo, setAddingTo] = useState<number | null>(null)
  const [dragOverKey, setDragOverKey] = useState<string | null>(null)
  const [notice, setNotice] = useState<{
    text: string
    tone: 'error' | 'success'
  } | null>(null)
  const [taskMenu, setTaskMenu] = useState<{
    task: BoardTask
    x: number
    y: number
  } | null>(null)
  const [calendarTask, setCalendarTask] = useState<{
    task: BoardTask
    anchor: { x: number; y: number }
  } | null>(null)
  const lastClicked = useRef<{ id: number; colKey: string } | null>(null)

  const allGroups = useMemo(() => board?.groups ?? [], [board])
  const { isVisible, toggle } = useVisibleGroups(
    useMemo(() => allGroups.map((g) => g.id), [allGroups]),
  )

  const doneGroupId = useMemo(
    () => allGroups.find((g) => g.name.toLowerCase() === DONE)?.id ?? null,
    [allGroups],
  )

  // drop optimistic state once polled data confirms the change landed
  useEffect(() => {
    if (!board) return
    setOverrides((prev) => {
      if (prev.size === 0) return prev
      const next = new Map(prev)
      let changed = false
      for (const [taskId, groupId] of prev) {
        const real = board.tasks.find((t) => t.id === taskId)
        // completions keep their original group_id, so a done-targeting
        // override clears on is_done instead
        if (
          real &&
          (real.group_id === groupId ||
            (groupId === doneGroupId && real.is_done === 1))
        ) {
          next.delete(taskId)
          changed = true
        }
      }
      return changed ? next : prev
    })
    setHidden((prev) => {
      if (prev.size === 0) return prev
      const present = new Set(board.tasks.map((t) => t.id))
      const next = new Set([...prev].filter((id) => present.has(id)))
      return next.size === prev.size ? prev : next
    })
    setPostponing((prev) => {
      if (prev.size === 0) return prev
      const next = new Set(
        [...prev].filter(
          (id) => !board.tasks.find((t) => t.id === id)?.is_postponed,
        ),
      )
      return next.size === prev.size ? prev : next
    })
    setUnpostponing((prev) => {
      if (prev.size === 0) return prev
      const next = new Set(
        [...prev].filter(
          (id) => board.tasks.find((t) => t.id === id)?.is_postponed === 1,
        ),
      )
      return next.size === prev.size ? prev : next
    })
  }, [board, doneGroupId])

  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(null), 4000)
    return () => clearTimeout(timer)
  }, [notice])

  // two-step delete confirmation resets when left unconfirmed
  useEffect(() => {
    if (!confirmDelete) return
    const timer = setTimeout(() => setConfirmDelete(false), 4000)
    return () => clearTimeout(timer)
  }, [confirmDelete])

  // esc clears selection / pending confirmation / open add-input
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      if (taskMenu || calendarTask) return
      setSelection(new Set())
      setConfirmDelete(false)
      setAddingTo(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [taskMenu, calendarTask])

  const isPostponed = useCallback(
    (t: BoardTask) =>
      (t.is_postponed === 1 && !unpostponing.has(t.id)) || postponing.has(t.id),
    [postponing, unpostponing],
  )

  const effectiveGroup = useCallback(
    (t: { id: number; group_id: number }): number => overrides.get(t.id) ?? t.group_id,
    [overrides],
  )

  // prune selection when polled data changes (deleted / completed tasks)
  useEffect(() => {
    if (!board) return
    setSelection((prev) => {
      if (prev.size === 0) return prev
      const valid = new Set(
        board.tasks.filter((t) => !t.is_done && !hidden.has(t.id)).map((t) => t.id),
      )
      const next = new Set([...prev].filter((id) => valid.has(id)))
      return next.size === prev.size ? prev : next
    })
  }, [board, hidden])

  const columns = useMemo(() => {
    if (!board) return []
    const open = board.tasks.filter(
      (t) =>
        !t.is_done &&
        !hidden.has(t.id) &&
        // a move override wins over the postponed flag (rescue in flight)
        (overrides.has(t.id) || !isPostponed(t)),
    )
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
  }, [board, allGroups, isVisible, effectiveGroup, hidden, isPostponed, overrides])

  const doneTasks = useMemo(() => {
    if (!board) return []
    return board.tasks
      .filter((t) => t.is_done && !hidden.has(t.id) && !overrides.has(t.id))
      // completion time = updated_at (mark_task_done bumps it), newest first
      .sort(
        (a, b) =>
          b.updated_at.localeCompare(a.updated_at) || b.id - a.id,
      )
  }, [board, hidden, overrides])

  const postponedTasks = useMemo(() => {
    if (!board) return []
    return board.tasks
      .filter(
        (t) =>
          !t.is_done &&
          !hidden.has(t.id) &&
          isPostponed(t) &&
          !overrides.has(t.id),
      )
      // stack order: top = most recently postponed. postponed_at is the
      // server-recorded postpone time — immune to later task edits that
      // would reshuffle a naive updated_at sort
      .sort(
        (a, b) =>
          b.postponed_at.localeCompare(a.postponed_at) || b.id - a.id,
      )
  }, [board, hidden, isPostponed, overrides])

  // ordered task ids per column key — powers shift-click ranges
  const orderByKey = useMemo(() => {
    const m = new Map<string, number[]>()
    for (const { group, tasks } of columns)
      m.set(String(group.id), tasks.map((t) => t.id))
    m.set(DONE, doneTasks.map((t) => t.id))
    m.set(POSTPONED, postponedTasks.map((t) => t.id))
    return m
  }, [columns, doneTasks, postponedTasks])

  const clearSelection = useCallback(() => {
    setSelection(new Set())
    setConfirmDelete(false)
  }, [])

  const handleCardClick = useCallback(
    (colKey: string, id: number, e: React.MouseEvent) => {
      e.stopPropagation()
      const order = orderByKey.get(colKey) ?? [id]
      if (e.shiftKey && lastClicked.current?.colKey === colKey) {
        const a = order.indexOf(lastClicked.current.id)
        const b = order.indexOf(id)
        if (a !== -1 && b !== -1) {
          const [lo, hi] = a < b ? [a, b] : [b, a]
          setSelection(new Set(order.slice(lo, hi + 1)))
          lastClicked.current = { id, colKey }
          return
        }
      }
      if (e.ctrlKey || e.metaKey) {
        setSelection((prev) => {
          const next = new Set(prev)
          if (next.has(id)) next.delete(id)
          else next.add(id)
          return next
        })
      } else {
        setSelection(new Set([id]))
      }
      lastClicked.current = { id, colKey }
    },
    [orderByKey],
  )

  const handleDragStart = useCallback(
    (id: number, e: React.DragEvent) => {
      // dragging a card drags the whole selection; a lone unselected card
      // selects itself first (standard kanban behavior)
      const ids = selection.has(id) ? [...selection] : [id]
      if (!selection.has(id)) setSelection(new Set([id]))
      e.dataTransfer.setData(DND_MIME, JSON.stringify(ids))
      e.dataTransfer.setData(MIME, String(ids[0]))
      e.dataTransfer.effectAllowed = 'move'
    },
    [selection],
  )

  const handleDrop = useCallback(
    async (targetKey: string, e: React.DragEvent) => {
      e.preventDefault()
      setDragOverKey(null)
      if (!board) return
      let ids: number[] = []
      try {
        const raw = e.dataTransfer.getData(DND_MIME)
        ids = raw
          ? (JSON.parse(raw) as number[])
          : [Number(e.dataTransfer.getData(MIME))]
      } catch {
        ids = []
      }
      ids = [...new Set(ids)].filter((n) => Number.isInteger(n) && n > 0)
      const tasks = ids
        .map((id) => board.tasks.find((t) => t.id === id))
        .filter((t): t is BoardTask => !!t && !t.is_done && !hidden.has(t.id))
      if (tasks.length === 0) return
      const errText = (err: unknown, fallback: string) =>
        `${err instanceof Error ? err.message : fallback} — change reverted`

      if (targetKey === POSTPONED) {
        const eligible = tasks.filter((t) => !isPostponed(t))
        if (eligible.length === 0) return
        const eligibleIds = eligible.map((t) => t.id)
        clearSelection()
        setPostponing((prev) => new Set([...prev, ...eligibleIds]))
        try {
          await api.postponeTasks(eligibleIds)
          refreshBoard()
        } catch (err) {
          setPostponing((prev) => new Set([...prev].filter((id) => !eligibleIds.includes(id))))
          setNotice({ text: errText(err, 'postpone failed'), tone: 'error' })
        }
        return
      }

      if (targetKey === DONE) {
        if (doneGroupId === null) return
        const movedIds = tasks.map((t) => t.id)
        clearSelection()
        setOverrides((m) => {
          const next = new Map(m)
          for (const id of movedIds) next.set(id, doneGroupId)
          return next
        })
        try {
          await api.tasksDone(movedIds)
          refreshBoard()
        } catch (err) {
          setOverrides((m) => {
            const next = new Map(m)
            for (const id of movedIds) next.delete(id)
            return next
          })
          setNotice({ text: errText(err, 'complete failed'), tone: 'error' })
        }
        return
      }

      const targetGroupId = Number(targetKey)
      const group = allGroups.find((g) => g.id === targetGroupId)
      if (group === undefined) return
      const eligible = tasks.filter((t) => effectiveGroup(t) !== targetGroupId)
      if (eligible.length === 0) return
      const eligibleIds = eligible.map((t) => t.id)
      const previous = new Map(eligible.map((t) => [t.id, overrides.get(t.id)] as const))
      clearSelection()
      setOverrides((m) => {
        const next = new Map(m)
        for (const id of eligibleIds) next.set(id, targetGroupId)
        return next
      })
      try {
        // move_task also clears is_postponed → dropping a postponed card on
        // a group column doubles as a rescue
        await api.moveTasks(eligibleIds, group.name)
        refreshBoard()
      } catch (err) {
        setOverrides((m) => {
          const next = new Map(m)
          for (const [id, prev] of previous) {
            if (prev === undefined) next.delete(id)
            else next.set(id, prev)
          }
          return next
        })
        setNotice({ text: errText(err, 'move failed'), tone: 'error' })
      }
    },
    [
      board,
      allGroups,
      hidden,
      isPostponed,
      effectiveGroup,
      doneGroupId,
      overrides,
      clearSelection,
      refreshBoard,
    ],
  )

  const deleteSelected = useCallback(async () => {
    const ids = [...selection].filter((id) => id !== activeTaskId)
    setConfirmDelete(false)
    if (ids.length === 0) {
      setNotice({
        text: "the task being tracked can't be deleted — stop tracking first",
        tone: 'error',
      })
      return
    }
    setSelection(new Set())
    setHidden((prev) => new Set([...prev, ...ids]))
    try {
      await api.deleteTasks(ids)
      refreshBoard()
    } catch (err) {
      setHidden((prev) => new Set([...prev].filter((id) => !ids.includes(id))))
      setNotice({
        text: `${err instanceof Error ? err.message : 'delete failed'} — change reverted`,
        tone: 'error',
      })
    }
  }, [selection, activeTaskId, refreshBoard])

  const postponeSelected = useCallback(async () => {
    if (!board || selection.size === 0) return
    const eligible = [...selection].filter((id) => {
      const t = board.tasks.find((x) => x.id === id)
      return t !== undefined && !t.is_done && !isPostponed(t)
    })
    if (eligible.length === 0) return
    setSelection(new Set())
    setPostponing((prev) => new Set([...prev, ...eligible]))
    try {
      await api.postponeTasks(eligible)
      refreshBoard()
    } catch (err) {
      setPostponing((prev) => new Set([...prev].filter((id) => !eligible.includes(id))))
      setNotice({
        text: `${err instanceof Error ? err.message : 'postpone failed'} — change reverted`,
        tone: 'error',
      })
    }
  }, [board, selection, isPostponed, refreshBoard])

  const unpostponeSelected = useCallback(async () => {
    if (!board || selection.size === 0) return
    const eligible = [...selection].filter((id) => {
      const t = board.tasks.find((x) => x.id === id)
      return (
        t !== undefined &&
        !t.is_done &&
        !overrides.has(id) &&
        (t.is_postponed === 1 || postponing.has(id))
      )
    })
    if (eligible.length === 0) return
    setSelection(new Set())
    setUnpostponing((prev) => new Set([...prev, ...eligible]))
    try {
      await api.unpostponeTasks(eligible)
      refreshBoard()
    } catch (err) {
      setUnpostponing((prev) => new Set([...prev].filter((id) => !eligible.includes(id))))
      setNotice({
        text: `${err instanceof Error ? err.message : 'rescue failed'} — change reverted`,
        tone: 'error',
      })
    }
  }, [board, selection, overrides, postponing, refreshBoard])

  const submitAdd = useCallback(
    async (groupName: string, text: string) => {
      const desc = text.trim()
      if (!desc) return
      try {
        await api.addTask(groupName, desc)
        setAddingTo(null)
        refreshBoard()
      } catch (err) {
        setNotice({
          text: err instanceof Error ? err.message : 'add failed',
          tone: 'error',
        })
      }
    },
    [refreshBoard],
  )

  const openTaskMenu = useCallback(
    (task: BoardTask, event: React.MouseEvent) => {
      event.preventDefault()
      event.stopPropagation()
      setTaskMenu({ task, x: event.clientX, y: event.clientY })
    },
    [],
  )

  const saveTaskToCalendar = useCallback(
    async (values: {
      date: string
      start_time: string
      end_time: string
    }) => {
      if (!calendarTask) return
      const task = calendarTask.task
      try {
        const result = await api.addTaskToCalendar({
          task_id: task.id,
          ...values,
        })
        setCalendarTask(null)
        setNotice({
          text: result.created
            ? `Added "${task.description}" to the calendar`
            : `Moved "${task.description}" on the calendar`,
          tone: 'success',
        })
      } catch (err) {
        setNotice({
          text:
            err instanceof Error ? err.message : 'calendar save failed',
          tone: 'error',
        })
      }
    },
    [calendarTask],
  )

  if (!board) {
    return (
      <Card>
        <h2 className="mb-3 text-xs font-semibold tracking-widest text-dim uppercase">Board</h2>
      <div className="mb-3 grid h-[26rem] grid-cols-1 items-stretch gap-3 overflow-hidden sm:grid-cols-2 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="h-full rounded-lg border border-line bg-bg-deep/40 p-3">
            <div className="mb-3 flex items-center gap-2">
              <Skeleton className="h-2 w-2 rounded-full" />
              <Skeleton className="h-3 w-20 rounded" />
            </div>
            <Skeleton className="h-4 w-full rounded" rows={3} gap="gap-2" />
          </div>
        ))}
      </div>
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
                  : 'border-line/80 bg-bg-deep/35 text-dim hover:border-dim/60 hover:text-fg/90'
              }`}
            >
              <span
                className="h-2 w-2 rounded-full"
                style={{
                  backgroundColor: groupColor(g.name),
                  opacity: isVisible(g.id) ? 1 : 0.6,
                }}
              />
              {g.name}
            </button>
          ))}
        </div>
        <span className="ml-auto shrink-0 text-[10px] text-dim">
          click to select · ctrl/cmd-click to multi-select · shift-click for range · drag to move · right-click for calendar
        </span>
      </div>

      {selection.size > 0 && (
        <div className="mb-3 flex flex-wrap items-center gap-2 rounded-lg border border-blue/40 bg-blue/10 px-3 py-1.5 text-xs">
          <span className="font-semibold text-blue">{selection.size} selected</span>
          <button
            type="button"
            onClick={postponeSelected}
            title="move to the postponed column"
            className="rounded-md border border-yellow/40 px-2 py-0.5 text-yellow transition-colors hover:bg-yellow/10"
          >
            ⏳ postpone
          </button>
          {[...selection].some((id) => postponedTasks.some((t) => t.id === id)) && (
            <button
              type="button"
              onClick={unpostponeSelected}
              title="rescue back into their original groups"
              className="rounded-md border border-cyan/40 px-2 py-0.5 text-cyan transition-colors hover:bg-cyan/10"
            >
              ♻ rescue
            </button>
          )}
          <button
            type="button"
            onClick={() => (confirmDelete ? deleteSelected() : setConfirmDelete(true))}
            title={confirmDelete ? 'click again to confirm' : 'delete selected tasks'}
            className={`rounded-md px-2 py-0.5 transition-colors ${
              confirmDelete
                ? 'bg-red font-semibold text-bg'
                : 'border border-red/40 text-red hover:bg-red/10'
            }`}
          >
            🗑 {confirmDelete ? `delete ${selection.size}? click again` : 'delete'}
          </button>
          <button
            type="button"
            onClick={clearSelection}
            title="clear selection (esc)"
            className="ml-auto text-dim transition-colors hover:text-fg"
          >
            ✕
          </button>
        </div>
      )}

      <div
        className="board-strip flex h-[26rem] items-stretch gap-3 overflow-x-auto pb-2"
        onClick={clearSelection}
      >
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
            onDrop={(e) => handleDrop(String(group.id), e)}
            onAddClick={() => setAddingTo(group.id)}
            adding={addingTo === group.id}
          >
            {addingTo === group.id && (
              <AddTaskInput
                onSubmit={(text) => submitAdd(group.name, text)}
                onCancel={() => setAddingTo(null)}
              />
            )}
            {tasks.length === 0 && addingTo !== group.id && (
              <p className="rounded-md border border-dashed border-line/80 px-2 py-3 text-center text-[11px] text-dim">
                drop cards here
              </p>
            )}
            {tasks.map((t) => (
              <TaskCard
                key={t.id}
                task={t}
                selected={selection.has(t.id)}
                onClick={(e) => handleCardClick(String(group.id), t.id, e)}
                onContextMenu={(e) => openTaskMenu(t, e)}
                onDragStart={(e) => handleDragStart(t.id, e)}
              />
            ))}
          </Column>
        ))}

        {/* postponed column — virtual: fed by is_postponed && !is_done;
            dropping here postpones, dragging out rescues (move_task clears
            the flag) */}
        <Column
          group={{ id: -1, name: POSTPONED, position: -1 } as Group}
          tasks={postponedTasks}
          highlight={dragOverKey === POSTPONED}
          onDragOver={(e) => {
            e.preventDefault()
            e.dataTransfer.dropEffect = 'move'
            setDragOverKey(POSTPONED)
          }}
          onDragLeave={() => setDragOverKey((k) => (k === POSTPONED ? null : k))}
          onDrop={(e) => handleDrop(POSTPONED, e)}
          header={
            <div className="mb-2 flex items-center gap-2">
              <span className="text-sm text-yellow">⏳</span>
              <span className="truncate text-sm font-semibold">postponed</span>
              <span className="ml-auto text-xs text-dim">{postponedTasks.length}</span>
            </div>
          }
        >
          {postponedTasks.length === 0 && (
            <p className="rounded-md border border-dashed border-line/80 px-2 py-3 text-center text-[11px] text-dim">
              idle tasks land here — drag out to rescue
            </p>
          )}
          {postponedTasks.map((t) => (
            <TaskCard
              key={t.id}
              task={t}
              selected={selection.has(t.id)}
              onClick={(e) => handleCardClick(POSTPONED, t.id, e)}
              onContextMenu={(e) => openTaskMenu(t, e)}
              onDragStart={(e) => handleDragStart(t.id, e)}
            />
          ))}
        </Column>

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
            onDrop={(e) => handleDrop(DONE, e)}
          >
            <div className="mb-2 flex items-center gap-2">
              <span className="text-sm font-semibold text-green">✓</span>
              <span className="ml-auto text-xs text-dim">{doneTasks.length}</span>
            </div>
            <ul className="scrollbar-stable min-h-0 flex-1 space-y-1 overflow-y-auto pr-1">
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

      {taskMenu && (
        <BoardTaskContextMenu
          task={taskMenu.task}
          x={taskMenu.x}
          y={taskMenu.y}
          onAddToCalendar={() =>
            setCalendarTask({
              task: taskMenu.task,
              anchor: { x: taskMenu.x, y: taskMenu.y },
            })
          }
          onClose={() => setTaskMenu(null)}
        />
      )}

      {calendarTask && (
        <AddToCalendarPopover
          key={calendarTask.task.id}
          task={calendarTask.task}
          groupName={
            allGroups.find((group) => group.id === calendarTask.task.group_id)
              ?.name ?? 'Calendar'
          }
          anchor={calendarTask.anchor}
          onSave={saveTaskToCalendar}
          onCancel={() => setCalendarTask(null)}
        />
      )}

      {notice && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed right-4 bottom-4 z-50 max-w-sm rounded-lg border bg-panel px-4 py-3 text-sm shadow-xl ${
            notice.tone === 'success'
              ? 'border-green/40 text-green'
              : 'border-red/50 text-red'
          }`}
        >
          {notice.tone === 'success' ? '✓' : '⚠'} {notice.text}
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
  header,
  onAddClick,
  adding = false,
}: {
  group: Group
  tasks: unknown[]
  children?: React.ReactNode
  muted?: boolean
  highlight: boolean
  onDragOver: (e: React.DragEvent) => void
  onDragLeave: () => void
  onDrop: (e: React.DragEvent) => void
  /** replaces the default group header (used by the virtual postponed column) */
  header?: React.ReactNode
  /** show a + button in the header to add a task to this group */
  onAddClick?: () => void
  /** an add-input is currently open in this column */
  adding?: boolean
}) {
  return (
    <div
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
      className={`flex w-60 shrink-0 flex-col self-stretch rounded-lg border p-3 transition-colors ${
        highlight
          ? 'border-blue bg-blue/10'
          : muted
            ? 'border-line bg-bg-deep/40'
            : 'border-line bg-bg-deep/60'
      }`}
    >
      {header !== undefined ? (
        header
      ) : (
        !muted && (
          <div className="mb-2 flex items-center gap-2">
            <span
              className="h-2 w-2 rounded-full"
              style={{ backgroundColor: groupColor(group.name) }}
            />
            <span className="truncate text-sm font-semibold">{group.name}</span>
            {onAddClick !== undefined && !adding && (
              <button
                type="button"
                onClick={onAddClick}
                title="add a task to this group"
                className="rounded border border-line/70 px-1.5 text-xs leading-5 text-dim transition-colors hover:border-blue/60 hover:text-blue"
              >
                +
              </button>
            )}
            <span className="ml-auto text-xs text-dim">{tasks.length}</span>
          </div>
        )
      )}
      {muted ? (
        <div className="flex min-h-0 flex-1 flex-col">{children}</div>
      ) : (
        <ul className="scrollbar-stable min-h-0 flex-1 space-y-1.5 overflow-y-auto pr-1">{children}</ul>
      )}
    </div>
  )
}

function TaskCard({
  task,
  selected,
  onClick,
  onContextMenu,
  onDragStart,
}: {
  task: BoardTask
  selected: boolean
  onClick: (e: React.MouseEvent) => void
  onContextMenu: (e: React.MouseEvent) => void
  onDragStart: (e: React.DragEvent) => void
}) {
  return (
    <div
      draggable
      onDragStart={onDragStart}
      onClick={onClick}
      onContextMenu={onContextMenu}
      title={`${task.description}\n#id ${task.id} — click to select · ctrl/cmd-click to multi-select · drag to move · right-click for calendar`}
      className={`cursor-grab rounded-md border px-2.5 py-1.5 transition-colors select-none active:cursor-grabbing ${
        selected
          ? 'border-blue bg-blue/15'
          : 'border-line/60 bg-panel hover:border-dim/50 hover:bg-panel-hover/60'
      }`}
    >
      <p className="line-clamp-2 text-xs leading-snug text-fg/90">
        {task.description}
      </p>
      {(task.today_seconds > 0 || task.total_seconds > 0) && (
        <p className="mt-1 flex gap-2 font-mono text-[10px] tabular-nums">
          {task.today_seconds > 0 && (
            <span className="text-cyan">{formatDuration(task.today_seconds)} today</span>
          )}
          {task.total_seconds > 0 && (
            <span className="text-dim">Σ {formatDuration(task.total_seconds)}</span>
          )}
        </p>
      )}
    </div>
  )
}

function AddTaskInput({
  onSubmit,
  onCancel,
}: {
  onSubmit: (text: string) => void
  onCancel: () => void
}) {
  const [text, setText] = useState('')
  return (
    <li>
      <input
        autoFocus
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && text.trim()) onSubmit(text)
          if (e.key === 'Escape') onCancel()
        }}
        onBlur={onCancel}
        onClick={(e) => e.stopPropagation()}
        placeholder="new task — enter to add"
        className="w-full rounded-md border border-blue/50 bg-panel px-2.5 py-1.5 text-xs text-fg placeholder:text-dim/80 focus:outline-none"
      />
    </li>
  )
}
