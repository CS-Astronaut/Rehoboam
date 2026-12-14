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
  /** immediate refetch of live tracking state */
  refreshLive: () => void
  /** task currently tracking (from /api/live) — protected from deletion */
  activeTaskId: number | null
  /** whether Timewarrior is actively tracking */
  liveTracking: boolean
}

const DONE = 'done'
const POSTPONED = 'postponed'
const MIME = 'text/plain'
/** drag payload: JSON array of task ids (text/plain stays as single-id fallback) */
const DND_MIME = 'application/x-rehoboam-tasks'
const DEFAULT_BACKLOG_LIMIT = 5

export function BoardView({
  board,
  refreshBoard,
  refreshLive,
  activeTaskId,
  liveTracking,
}: Props) {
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
  const [busyTaskId, setBusyTaskId] = useState<number | null>(null)
  const [postponedFilter, setPostponedFilter] = useState('')
  const [postponedExpanded, setPostponedExpanded] = useState(false)
  const [doneFilter, setDoneFilter] = useState('')
  const [doneExpanded, setDoneExpanded] = useState(false)
  const [edgeFade, setEdgeFade] = useState({ left: false, right: false })
  const stripRef = useRef<HTMLDivElement>(null)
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

  const { visiblePostponedTasks, visibleDoneTasks } = useMemo(() => {
    const filterBacklog = <T extends { description: string }>(
      tasks: T[],
      query: string,
      expanded: boolean,
    ): T[] => {
      const q = query.trim().toLowerCase()
      const filtered = q ? tasks.filter((t) => t.description.toLowerCase().includes(q)) : tasks
      return q || expanded ? filtered : filtered.slice(0, DEFAULT_BACKLOG_LIMIT)
    }
    return {
      visiblePostponedTasks: filterBacklog(postponedTasks, postponedFilter, postponedExpanded),
      visibleDoneTasks: filterBacklog(doneTasks, doneFilter, doneExpanded),
    }
  }, [postponedTasks, postponedFilter, postponedExpanded, doneTasks, doneFilter, doneExpanded])

  // ordered task ids per column key — powers shift-click ranges
  const orderByKey = useMemo(() => {
    const m = new Map<string, number[]>()
    for (const { group, tasks } of columns)
      m.set(String(group.id), tasks.map((t) => t.id))
    m.set(DONE, visibleDoneTasks.map((t) => t.id))
    m.set(POSTPONED, visiblePostponedTasks.map((t) => t.id))
    return m
  }, [columns, visibleDoneTasks, visiblePostponedTasks])

  const updateEdgeFade = useCallback(() => {
    const el = stripRef.current
    if (!el) return
    const left = el.scrollLeft > 4
    const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 4
    setEdgeFade((prev) =>
      prev.left === left && prev.right === right ? prev : { left, right },
    )
  }, [])

  useEffect(() => {
    updateEdgeFade()
    const el = stripRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(updateEdgeFade)
    observer.observe(el)
    return () => observer.disconnect()
  }, [updateEdgeFade, columns.length, doneGroupId, board])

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

  const trackTask = useCallback(
    async (groupName: string, task: BoardTask) => {
      if (busyTaskId !== null) return
      setBusyTaskId(task.id)
      try {
        if (liveTracking) {
          await api.switchTimew(groupName, task.description)
        } else {
          await api.startTimew(groupName, task.description)
        }
        refreshLive()
        setNotice({
          text: `${liveTracking ? 'Switched to' : 'Tracking'} "${task.description}"`,
          tone: 'success',
        })
      } catch (err) {
        setNotice({
          text: err instanceof Error ? err.message : 'tracking start failed',
          tone: 'error',
        })
      } finally {
        setBusyTaskId(null)
      }
    },
    [busyTaskId, liveTracking, refreshLive],
  )

  const completeTask = useCallback(
    async (task: BoardTask) => {
      if (busyTaskId !== null) return
      setBusyTaskId(task.id)
      if (doneGroupId !== null) {
        setOverrides((m) => {
          const next = new Map(m)
          next.set(task.id, doneGroupId)
          return next
        })
      }
      setSelection((prev) => {
        if (!prev.has(task.id)) return prev
        const next = new Set(prev)
        next.delete(task.id)
        return next
      })
      try {
        if (task.id === activeTaskId) {
          await api.stopTimew()
        }
        await api.widgetTaskDone(task.id)
        refreshBoard()
        refreshLive()
      } catch (err) {
        if (doneGroupId !== null) {
          setOverrides((m) => {
            const next = new Map(m)
            next.delete(task.id)
            return next
          })
        }
        setNotice({
          text: `${err instanceof Error ? err.message : 'complete failed'} — change reverted`,
          tone: 'error',
        })
      } finally {
        setBusyTaskId(null)
      }
    },
    [busyTaskId, doneGroupId, activeTaskId, refreshBoard, refreshLive],
  )

  if (!board) {
    return (
      <Card className="!p-4">
        <h2 className="mb-3 text-xs font-semibold tracking-widest text-dim uppercase">Board</h2>
      <div className="mb-3 grid h-[24rem] grid-cols-1 items-stretch gap-3 overflow-hidden sm:grid-cols-2 lg:grid-cols-4">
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
    <Card className="!p-4">
      <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-2">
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
                  ? 'border-blue/40 bg-panel-hover text-fg'
                  : 'border-line bg-bg-deep/50 text-dim hover:border-dim/70 hover:text-fg'
              }`}
            >
              <span
                className="h-2 w-2 rounded-full"
                style={{
                  backgroundColor: groupColor(g.name),
                  opacity: isVisible(g.id) ? 1 : 0.65,
                }}
              />
              {g.name}
            </button>
          ))}
        </div>
        <span className="ml-auto text-[11px] text-dim">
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

      <div className="relative">
        <div
          ref={stripRef}
          onScroll={updateEdgeFade}
          className="board-strip flex h-[24rem] items-stretch gap-3 overflow-x-auto pb-2"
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
                  isActive={t.id === activeTaskId}
                  liveTracking={liveTracking}
                  busy={busyTaskId === t.id}
                  onTrack={() => void trackTask(group.name, t)}
                  onComplete={() => void completeTask(t)}
                  onClick={(e) => handleCardClick(String(group.id), t.id, e)}
                  onContextMenu={(e) => openTaskMenu(t, e)}
                  onDragStart={(e) => handleDragStart(t.id, e)}
                />
              ))}
            </Column>
          ))}

          {/* postponed column — virtual: fed by is_postponed && !is_done;
              dropping here postpones, dragging out rescues (move_task clears
              the flag). Capped at 5 visible items by default with search + toggle. */}
          <Column
            group={{ id: -1, name: POSTPONED, position: -1 } as Group}
            tasks={postponedTasks}
            muted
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
            {postponedTasks.length > 0 && (
              <BacklogFilter
                value={postponedFilter}
                onChange={setPostponedFilter}
                placeholder="filter postponed…"
              />
            )}
            <ul className="scrollbar-stable min-h-0 flex-1 space-y-1.5 overflow-y-auto pr-1">
              {postponedTasks.length === 0 ? (
                <p className="rounded-md border border-dashed border-line/80 px-2 py-3 text-center text-[11px] text-dim">
                  idle tasks land here — drag out to rescue
                </p>
              ) : visiblePostponedTasks.length === 0 ? (
                <p className="px-2 py-3 text-center text-[11px] text-dim">
                  no matches
                </p>
              ) : (
                visiblePostponedTasks.map((t) => (
                  <TaskCard
                    key={t.id}
                    task={t}
                    selected={selection.has(t.id)}
                    isActive={t.id === activeTaskId}
                    onClick={(e) => handleCardClick(POSTPONED, t.id, e)}
                    onContextMenu={(e) => openTaskMenu(t, e)}
                    onDragStart={(e) => handleDragStart(t.id, e)}
                  />
                ))
              )}
            </ul>
            {!postponedFilter.trim() && postponedTasks.length > DEFAULT_BACKLOG_LIMIT && (
              <BacklogToggle
                expanded={postponedExpanded}
                total={postponedTasks.length}
                onToggle={() => setPostponedExpanded((v) => !v)}
              />
            )}
          </Column>

          {/* done column — completes on drop; its cards don't drag; capped at 5 by default */}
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
              header={
                <div className="mb-2 flex items-center gap-2">
                  <span className="text-sm font-semibold text-green">✓</span>
                  <span className="truncate text-sm font-semibold text-dim">done</span>
                  <span className="ml-auto text-xs text-dim">{doneTasks.length}</span>
                </div>
              }
            >
              {doneTasks.length > 0 && (
                <BacklogFilter
                  value={doneFilter}
                  onChange={setDoneFilter}
                  placeholder="filter done…"
                />
              )}
              <ul className="scrollbar-stable min-h-0 flex-1 space-y-1 overflow-y-auto pr-1">
                {doneTasks.length === 0 ? (
                  <p className="rounded-md border border-dashed border-line/80 px-2 py-3 text-center text-[11px] text-dim">
                    drop completed tasks here
                  </p>
                ) : visibleDoneTasks.length === 0 ? (
                  <p className="px-2 py-3 text-center text-[11px] text-dim">
                    no matches
                  </p>
                ) : (
                  visibleDoneTasks.map((t) => (
                    <li key={t.id} title={t.description} className="px-1 py-0.5">
                      <p className="line-clamp-1 text-xs text-dim line-through">
                        {t.description}
                      </p>
                    </li>
                  ))
                )}
              </ul>
              {!doneFilter.trim() && doneTasks.length > DEFAULT_BACKLOG_LIMIT && (
                <BacklogToggle
                  expanded={doneExpanded}
                  total={doneTasks.length}
                  onToggle={() => setDoneExpanded((v) => !v)}
                />
              )}
            </Column>
          )}
        </div>

        {edgeFade.left && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 left-0 z-10 w-8 rounded-l-lg bg-gradient-to-r from-panel via-panel/75 to-transparent"
          />
        )}
        {edgeFade.right && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 right-0 z-10 w-8 rounded-r-lg bg-gradient-to-l from-panel via-panel/75 to-transparent"
          />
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

function BacklogFilter({
  value,
  onChange,
  placeholder,
}: {
  value: string
  onChange: (next: string) => void
  placeholder: string
}) {
  return (
    <div
      className="relative mb-2 shrink-0"
      onClick={(e) => e.stopPropagation()}
    >
      <input
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && value) {
            e.stopPropagation()
            onChange('')
          }
        }}
        placeholder={placeholder}
        className="w-full rounded border border-line/70 bg-panel px-2 py-1 pr-6 text-[11px] text-fg placeholder:text-dim/80 focus:border-blue/70 focus:outline-none"
      />
      {value && (
        <button
          type="button"
          onClick={() => onChange('')}
          aria-label="Clear filter"
          className="absolute top-1/2 right-1.5 -translate-y-1/2 text-[10px] text-dim hover:text-fg"
        >
          ✕
        </button>
      )}
    </div>
  )
}

function BacklogToggle({
  expanded,
  total,
  onToggle,
}: {
  expanded: boolean
  total: number
  onToggle: () => void
}) {
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation()
        onToggle()
      }}
      className="mt-2 shrink-0 rounded border border-line/70 bg-panel/60 px-2 py-1 text-[11px] font-medium text-dim transition-colors hover:border-blue/50 hover:text-fg"
    >
      {expanded ? 'Show less' : `Show all (${total})`}
    </button>
  )
}

function TaskCard({
  task,
  selected,
  isActive = false,
  liveTracking = false,
  busy = false,
  onTrack,
  onComplete,
  onClick,
  onContextMenu,
  onDragStart,
}: {
  task: BoardTask
  selected: boolean
  isActive?: boolean
  liveTracking?: boolean
  busy?: boolean
  onTrack?: () => void
  onComplete?: () => void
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
      className={`group relative cursor-grab rounded-md border px-2.5 py-1.5 transition-colors select-none active:cursor-grabbing ${
        isActive
          ? 'border-green/60 bg-green/[0.08]'
          : selected
            ? 'border-blue bg-blue/15'
            : 'border-line/60 bg-panel hover:border-dim/50 hover:bg-panel-hover/60'
      }`}
    >
      {(onTrack || onComplete) && (
        <div
          className="absolute top-1 right-1 z-10 flex items-center gap-0.5 rounded border border-line/70 bg-panel/95 p-0.5 opacity-0 shadow-sm transition-opacity group-hover:opacity-100 focus-within:opacity-100"
          onClick={(e) => e.stopPropagation()}
          onMouseDown={(e) => e.stopPropagation()}
          onPointerDown={(e) => e.stopPropagation()}
        >
          {onTrack && !isActive && (
            <button
              type="button"
              draggable={false}
              disabled={busy}
              onDragStart={(e) => {
                e.preventDefault()
                e.stopPropagation()
              }}
              onClick={(e) => {
                e.stopPropagation()
                onTrack()
              }}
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
              className="flex h-5 w-5 items-center justify-center rounded text-[10px] text-cyan transition-colors hover:bg-cyan/15 disabled:opacity-50"
            >
              ▶
            </button>
          )}
          {onComplete && (
            <button
              type="button"
              draggable={false}
              disabled={busy}
              onDragStart={(e) => {
                e.preventDefault()
                e.stopPropagation()
              }}
              onClick={(e) => {
                e.stopPropagation()
                onComplete()
              }}
              title="Mark task done"
              aria-label={`Mark ${task.description} done`}
              className="flex h-5 w-5 items-center justify-center rounded text-[11px] font-semibold text-green transition-colors hover:bg-green/15 disabled:opacity-50"
            >
              ✓
            </button>
          )}
        </div>
      )}
      <p className="flex items-start gap-1.5 text-xs leading-snug text-fg/90">
        {isActive && (
          <span
            className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-green shadow-[0_0_6px_rgba(158,206,106,0.75)]"
            title="Currently tracking"
          />
        )}
        <span className="line-clamp-2 min-w-0 flex-1">{task.description}</span>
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
