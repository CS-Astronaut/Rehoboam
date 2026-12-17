import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { api } from '../api'
import { groupColor, syncGroupColors } from '../lib/format'
import type { Board, BoardTask } from '../types'
import { BoardSidebarRail } from './board/BoardSidebarRail'
import {
  groupViewKey,
  RAIL_ALL,
  RAIL_DONE,
  RAIL_POSTPONED,
  type RailGroupItem,
  type RailView,
} from './board/rail'
import { BoardTaskRow, DoneTaskRow } from './board/BoardTaskRow'
import { QuickAddBar } from './board/QuickAddBar'
import { AddToCalendarPopover } from './calendar/AddToCalendarPopover'
import { BoardTaskContextMenu } from './calendar/BoardTaskContextMenu'
import { Skeleton } from './Skeleton'
import { Card } from './TrackingCard'

interface Props {
  board: Board | null
  /** immediate refetch of board data (called after a successful mutation) */
  refreshBoard: () => Promise<boolean> | void
  /** immediate refetch of live tracking state */
  refreshLive: () => void
  /** task currently tracking (from /api/live) — protected from deletion */
  activeTaskId: number | null
  /** whether Timewarrior is actively tracking */
  liveTracking: boolean
}

const DONE = 'done'
const MIME = 'text/plain'
/** drag payload: JSON array of task ids (text/plain stays as single-id fallback) */
const DND_MIME = 'application/x-rehoboam-tasks'
const DEFAULT_BACKLOG_LIMIT = 20
const RAIL_VIEW_KEY = 'rehoboam.board.rail-view'
const QUICK_ADD_GROUP_KEY = 'rehoboam.board.quick-add-group'

function readStoredRailView(): RailView {
  try {
    const raw = localStorage.getItem(RAIL_VIEW_KEY)
    if (
      raw === RAIL_ALL ||
      raw === RAIL_POSTPONED ||
      raw === RAIL_DONE ||
      (raw !== null && raw.startsWith('group:') && raw.length > 'group:'.length)
    ) {
      return raw as RailView
    }
  } catch {
    /* ignore storage errors */
  }
  return RAIL_ALL
}

function writeStoredRailView(view: RailView): void {
  try {
    localStorage.setItem(RAIL_VIEW_KEY, view)
  } catch {
    /* private mode etc. */
  }
}

function readStoredQuickAddGroup(): string {
  try {
    const raw = localStorage.getItem(QUICK_ADD_GROUP_KEY)
    if (raw && raw.trim()) return raw.trim()
  } catch {
    /* ignore storage errors */
  }
  return 'todo'
}

function writeStoredQuickAddGroup(groupName: string): void {
  try {
    localStorage.setItem(QUICK_ADD_GROUP_KEY, groupName)
  } catch {
    /* private mode etc. */
  }
}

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
  // optimistic completions: avoids depending on a legacy `done` group row
  const [completing, setCompleting] = useState<Set<number>>(new Set())
  // optimistic postpone / rescue flags: win until a poll confirms
  const [postponing, setPostponing] = useState<Set<number>>(new Set())
  const [unpostponing, setUnpostponing] = useState<Set<number>>(new Set())
  // optimistic renames: taskId -> updated title until poll confirms
  const [titleOverrides, setTitleOverrides] = useState<Map<number, string>>(
    new Map(),
  )

  const [railView, setRailView] = useState<RailView>(readStoredRailView)
  const [quickAddGroup, setQuickAddGroup] = useState<string>(
    readStoredQuickAddGroup,
  )
  const [filterQuery, setFilterQuery] = useState('')
  const [collapsedGroups, setCollapsedGroups] = useState<Set<number>>(new Set())
  const [inlineAddGroupId, setInlineAddGroupId] = useState<number | null>(null)
  const [postponedExpanded, setPostponedExpanded] = useState(false)
  const [doneExpanded, setDoneExpanded] = useState(false)

  const [selection, setSelection] = useState<Set<number>>(new Set())
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [editingTaskId, setEditingTaskId] = useState<number | null>(null)
  const [draggingIds, setDraggingIds] = useState<number[]>([])
  const [dragOverKey, setDragOverKey] = useState<string | null>(null)
  const [busyTaskId, setBusyTaskId] = useState<number | null>(null)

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
  const lastClickedId = useRef<number | null>(null)

  const allGroups = useMemo(() => {
    const groups = board?.groups ?? []
    if (groups.length > 0) syncGroupColors(groups.map((g) => g.name))
    return groups
  }, [board])

  // drop optimistic state once polled data confirms the change landed
  useEffect(() => {
    if (!board) return
    setOverrides((prev) => {
      if (prev.size === 0) return prev
      const next = new Map(prev)
      let changed = false
      for (const [taskId, groupId] of prev) {
        const real = board.tasks.find((t) => t.id === taskId)
        if (!real || (real.group_id === groupId && real.is_postponed === 0)) {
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
    setCompleting((prev) => {
      if (prev.size === 0) return prev
      const next = new Set(
        [...prev].filter((id) => {
          const real = board.tasks.find((t) => t.id === id)
          return real !== undefined && !real.is_done
        }),
      )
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
    setTitleOverrides((prev) => {
      if (prev.size === 0) return prev
      const next = new Map(prev)
      let changed = false
      for (const [taskId, updatedTitle] of prev) {
        const real = board.tasks.find((t) => t.id === taskId)
        if (!real || real.description === updatedTitle) {
          next.delete(taskId)
          changed = true
        }
      }
      return changed ? next : prev
    })
  }, [board])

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

  // esc clears selection / pending confirmation / inline add
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      if (taskMenu || calendarTask || editingTaskId !== null) return
      setSelection(new Set())
      setConfirmDelete(false)
      setInlineAddGroupId(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [taskMenu, calendarTask, editingTaskId])

  const isPostponed = useCallback(
    (t: BoardTask) =>
      (t.is_postponed === 1 && !unpostponing.has(t.id)) || postponing.has(t.id),
    [postponing, unpostponing],
  )

  const effectiveGroup = useCallback(
    (t: { id: number; group_id: number }): number =>
      overrides.get(t.id) ?? t.group_id,
    [overrides],
  )

  // prune selection when polled data changes (deleted / completed tasks)
  useEffect(() => {
    if (!board) return
    setSelection((prev) => {
      if (prev.size === 0) return prev
      const valid = new Set(
        board.tasks
          .filter(
            (t) => !t.is_done && !hidden.has(t.id) && !completing.has(t.id),
          )
          .map((t) => t.id),
      )
      const next = new Set([...prev].filter((id) => valid.has(id)))
      return next.size === prev.size ? prev : next
    })
  }, [board, hidden, completing])

  const displayTasks = useMemo(() => {
    if (!board) return []
    if (titleOverrides.size === 0) return board.tasks
    return board.tasks.map((t) => {
      const nextTitle = titleOverrides.get(t.id)
      return nextTitle !== undefined ? { ...t, description: nextTitle } : t
    })
  }, [board, titleOverrides])

  const groupNameById = useMemo(() => {
    const m = new Map<number, string>()
    for (const g of allGroups) m.set(g.id, g.name)
    return m
  }, [allGroups])

  const openTasks = useMemo(
    () =>
      displayTasks.filter(
        (t) =>
          !t.is_done &&
          !hidden.has(t.id) &&
          !completing.has(t.id) &&
          // a move override wins over the postponed flag (rescue in flight)
          (overrides.has(t.id) || !isPostponed(t)),
      ),
    [displayTasks, hidden, completing, overrides, isPostponed],
  )

  const postponedTasks = useMemo(
    () =>
      displayTasks
        .filter(
          (t) =>
            !t.is_done &&
            !hidden.has(t.id) &&
            !completing.has(t.id) &&
            isPostponed(t) &&
            !overrides.has(t.id),
        )
        .sort(
          (a, b) =>
            b.postponed_at.localeCompare(a.postponed_at) || b.id - a.id,
        ),
    [displayTasks, hidden, completing, isPostponed, overrides],
  )

  const doneTasks = useMemo(
    () =>
      displayTasks
        .filter(
          (t) =>
            (t.is_done === 1 || completing.has(t.id)) && !hidden.has(t.id),
        )
        .sort(
          (a, b) => b.updated_at.localeCompare(a.updated_at) || b.id - a.id,
        ),
    [displayTasks, completing, hidden],
  )

  const tasksByGroupId = useMemo(() => {
    const map = new Map<number, BoardTask[]>()
    for (const t of openTasks) {
      const gid = effectiveGroup(t)
      const list = map.get(gid)
      if (list) list.push(t)
      else map.set(gid, [t])
    }
    for (const list of map.values()) {
      list.sort(
        (a, b) => b.created_at.localeCompare(a.created_at) || b.id - a.id,
      )
    }
    return map
  }, [openTasks, effectiveGroup])

  // Deduplicate legacy `done` group from pre-v2 DBs unless it still has open tasks
  const railGroups: (RailGroupItem & { tasks: BoardTask[] })[] = useMemo(() => {
    const items: (RailGroupItem & { tasks: BoardTask[] })[] = []
    for (const g of allGroups) {
      const tasks = tasksByGroupId.get(g.id) ?? []
      if (g.name.toLowerCase() === DONE && tasks.length === 0) continue
      items.push({ group: g, openCount: tasks.length, tasks })
    }
    return items
  }, [allGroups, tasksByGroupId])

  const allOpenCount = useMemo(
    () => railGroups.reduce((sum, item) => sum + item.openCount, 0),
    [railGroups],
  )

  const activeRailView: RailView = useMemo(() => {
    if (
      railView === RAIL_ALL ||
      railView === RAIL_POSTPONED ||
      railView === RAIL_DONE
    ) {
      return railView
    }
    if (!board) return RAIL_ALL
    const targetName = railView.slice('group:'.length).toLowerCase()
    const match = railGroups.find(
      (item) => item.group.name.toLowerCase() === targetName,
    )
    return match ? groupViewKey(match.group.name) : RAIL_ALL
  }, [railView, board, railGroups])

  const selectedGroupItem = useMemo(() => {
    if (!activeRailView.startsWith('group:')) return null
    const targetName = activeRailView.slice('group:'.length).toLowerCase()
    return (
      railGroups.find(
        (item) => item.group.name.toLowerCase() === targetName,
      ) ?? null
    )
  }, [activeRailView, railGroups])

  const effectiveQuickAddGroup = useMemo(() => {
    if (selectedGroupItem) return selectedGroupItem.group.name
    const wanted = quickAddGroup.trim().toLowerCase()
    const match = railGroups.find(
      (item) => item.group.name.toLowerCase() === wanted,
    )
    if (match) return match.group.name
    const todo = railGroups.find(
      (item) => item.group.name.toLowerCase() === 'todo',
    )
    return todo?.group.name ?? railGroups[0]?.group.name ?? 'todo'
  }, [selectedGroupItem, quickAddGroup, railGroups])

  const selectRailView = useCallback((next: RailView) => {
    setRailView(next)
    writeStoredRailView(next)
    setSelection(new Set())
    setConfirmDelete(false)
    setInlineAddGroupId(null)
    setEditingTaskId(null)
    lastClickedId.current = null
  }, [])

  const handleQuickAddGroupChange = useCallback((groupName: string) => {
    setQuickAddGroup(groupName)
    writeStoredQuickAddGroup(groupName)
  }, [])

  const normalizedQuery = filterQuery.trim().toLowerCase()

  const allOpenSections = useMemo(() => {
    if (activeRailView !== RAIL_ALL) return []
    return railGroups
      .filter((item) => item.openCount > 0)
      .map((item) => ({
        group: item.group,
        tasks: normalizedQuery
          ? item.tasks.filter((t) =>
              t.description.toLowerCase().includes(normalizedQuery),
            )
          : item.tasks,
      }))
      .filter((section) => section.tasks.length > 0)
  }, [activeRailView, railGroups, normalizedQuery])

  const singleGroupTasks = useMemo(() => {
    if (!selectedGroupItem) return []
    return normalizedQuery
      ? selectedGroupItem.tasks.filter((t) =>
          t.description.toLowerCase().includes(normalizedQuery),
        )
      : selectedGroupItem.tasks
  }, [selectedGroupItem, normalizedQuery])

  const { filteredPostponedTotal, visiblePostponedTasks } = useMemo(() => {
    const filtered = normalizedQuery
      ? postponedTasks.filter((t) =>
          t.description.toLowerCase().includes(normalizedQuery),
        )
      : postponedTasks
    return {
      filteredPostponedTotal: filtered.length,
      visiblePostponedTasks:
        normalizedQuery || postponedExpanded
          ? filtered
          : filtered.slice(0, DEFAULT_BACKLOG_LIMIT),
    }
  }, [postponedTasks, normalizedQuery, postponedExpanded])

  const { filteredDoneTotal, visibleDoneTasks } = useMemo(() => {
    const filtered = normalizedQuery
      ? doneTasks.filter((t) =>
          t.description.toLowerCase().includes(normalizedQuery),
        )
      : doneTasks
    return {
      filteredDoneTotal: filtered.length,
      visibleDoneTasks:
        normalizedQuery || doneExpanded
          ? filtered
          : filtered.slice(0, DEFAULT_BACKLOG_LIMIT),
    }
  }, [doneTasks, normalizedQuery, doneExpanded])

  // Flat ordered task IDs currently visible for Shift-click range selection
  const visibleSelectableIds = useMemo(() => {
    if (activeRailView === RAIL_ALL) {
      const ids: number[] = []
      for (const section of allOpenSections) {
        if (collapsedGroups.has(section.group.id)) continue
        for (const t of section.tasks) ids.push(t.id)
      }
      return ids
    }
    if (selectedGroupItem) return singleGroupTasks.map((t) => t.id)
    if (activeRailView === RAIL_POSTPONED) {
      return visiblePostponedTasks.map((t) => t.id)
    }
    return []
  }, [
    activeRailView,
    allOpenSections,
    collapsedGroups,
    selectedGroupItem,
    singleGroupTasks,
    visiblePostponedTasks,
  ])

  const clearSelection = useCallback(() => {
    setSelection(new Set())
    setConfirmDelete(false)
    lastClickedId.current = null
  }, [])

  const handleRowClick = useCallback(
    (id: number, e: React.MouseEvent) => {
      e.stopPropagation()
      if (e.shiftKey && lastClickedId.current !== null) {
        const a = visibleSelectableIds.indexOf(lastClickedId.current)
        const b = visibleSelectableIds.indexOf(id)
        if (a !== -1 && b !== -1) {
          const [lo, hi] = a < b ? [a, b] : [b, a]
          setSelection(new Set(visibleSelectableIds.slice(lo, hi + 1)))
          lastClickedId.current = id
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
      lastClickedId.current = id
    },
    [visibleSelectableIds],
  )

  const handleDragStart = useCallback(
    (id: number, e: React.DragEvent) => {
      const ids = selection.has(id) ? [...selection] : [id]
      if (!selection.has(id)) setSelection(new Set([id]))
      setDraggingIds(ids)
      e.dataTransfer.setData(DND_MIME, JSON.stringify(ids))
      e.dataTransfer.setData(MIME, String(ids[0]))
      e.dataTransfer.effectAllowed = 'move'

      if (ids.length > 1) {
        const badge = document.createElement('div')
        badge.className =
          'fixed -top-[9999px] -left-[9999px] z-[9999] rounded-md border border-blue/60 bg-panel px-2.5 py-1 text-xs font-semibold text-fg shadow-xl'
        badge.textContent = `Moving ${ids.length} tasks`
        document.body.appendChild(badge)
        e.dataTransfer.setDragImage(badge, 12, 12)
        requestAnimationFrame(() => badge.remove())
      }
    },
    [selection],
  )

  const handleDragEnd = useCallback(() => {
    setDraggingIds([])
    setDragOverKey(null)
  }, [])

  const handleDragOverTarget = useCallback(
    (targetKey: string, e: React.DragEvent) => {
      e.preventDefault()
      e.dataTransfer.dropEffect = 'move'
      setDragOverKey((prev) => (prev === targetKey ? prev : targetKey))
    },
    [],
  )

  const handleDragLeaveTarget = useCallback((targetKey: string) => {
    setDragOverKey((prev) => (prev === targetKey ? null : prev))
  }, [])

  const handleDrop = useCallback(
    async (targetKey: string, e: React.DragEvent) => {
      e.preventDefault()
      setDragOverKey(null)
      setDraggingIds([])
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
        .filter(
          (t): t is BoardTask =>
            !!t && !t.is_done && !hidden.has(t.id) && !completing.has(t.id),
        )
      if (tasks.length === 0) return
      const errText = (err: unknown, fallback: string) =>
        `${err instanceof Error ? err.message : fallback} — change reverted`

      if (targetKey === RAIL_POSTPONED) {
        const eligible = tasks.filter((t) => !isPostponed(t))
        if (eligible.length === 0) return
        const eligibleIds = eligible.map((t) => t.id)
        clearSelection()
        setPostponing((prev) => new Set([...prev, ...eligibleIds]))
        try {
          await api.postponeTasks(eligibleIds)
          void refreshBoard()
        } catch (err) {
          setPostponing(
            (prev) => new Set([...prev].filter((id) => !eligibleIds.includes(id))),
          )
          setNotice({ text: errText(err, 'postpone failed'), tone: 'error' })
        }
        return
      }

      if (targetKey === RAIL_DONE) {
        const movedIds = tasks.map((t) => t.id)
        const includesActive =
          activeTaskId !== null && movedIds.includes(activeTaskId)
        clearSelection()
        setCompleting((prev) => new Set([...prev, ...movedIds]))
        try {
          if (includesActive) await api.stopTimew()
          await api.tasksDone(movedIds)
          void refreshBoard()
          if (includesActive) refreshLive()
        } catch (err) {
          setCompleting(
            (prev) => new Set([...prev].filter((id) => !movedIds.includes(id))),
          )
          setNotice({ text: errText(err, 'complete failed'), tone: 'error' })
        }
        return
      }

      const targetGroupId = Number(targetKey)
      const group = allGroups.find((g) => g.id === targetGroupId)
      if (group === undefined) return
      // Postponed tasks are eligible even when dropped back onto their original group
      const eligible = tasks.filter(
        (t) => effectiveGroup(t) !== targetGroupId || isPostponed(t),
      )
      if (eligible.length === 0) return
      const eligibleIds = eligible.map((t) => t.id)
      const rescuedIds = eligible.filter((t) => isPostponed(t)).map((t) => t.id)
      const previous = new Map(
        eligible.map((t) => [t.id, overrides.get(t.id)] as const),
      )
      clearSelection()
      setOverrides((m) => {
        const next = new Map(m)
        for (const id of eligibleIds) next.set(id, targetGroupId)
        return next
      })
      if (rescuedIds.length > 0) {
        setUnpostponing((prev) => new Set([...prev, ...rescuedIds]))
      }
      try {
        await api.moveTasks(eligibleIds, group.name)
        void refreshBoard()
      } catch (err) {
        setOverrides((m) => {
          const next = new Map(m)
          for (const [id, prev] of previous) {
            if (prev === undefined) next.delete(id)
            else next.set(id, prev)
          }
          return next
        })
        if (rescuedIds.length > 0) {
          setUnpostponing(
            (prev) => new Set([...prev].filter((id) => !rescuedIds.includes(id))),
          )
        }
        setNotice({ text: errText(err, 'move failed'), tone: 'error' })
      }
    },
    [
      board,
      allGroups,
      hidden,
      completing,
      isPostponed,
      effectiveGroup,
      overrides,
      activeTaskId,
      clearSelection,
      refreshBoard,
      refreshLive,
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
      void refreshBoard()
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
      void refreshBoard()
    } catch (err) {
      setPostponing(
        (prev) => new Set([...prev].filter((id) => !eligible.includes(id))),
      )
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
      void refreshBoard()
    } catch (err) {
      setUnpostponing(
        (prev) => new Set([...prev].filter((id) => !eligible.includes(id))),
      )
      setNotice({
        text: `${err instanceof Error ? err.message : 'rescue failed'} — change reverted`,
        tone: 'error',
      })
    }
  }, [board, selection, overrides, postponing, refreshBoard])

  const submitAdd = useCallback(
    async (groupName: string, text: string): Promise<boolean> => {
      const desc = text.trim()
      if (!desc) return false
      try {
        await api.addTask(groupName, desc)
        setInlineAddGroupId(null)
        void refreshBoard()
        return true
      } catch (err) {
        setNotice({
          text: err instanceof Error ? err.message : 'add failed',
          tone: 'error',
        })
        return false
      }
    },
    [refreshBoard],
  )

  const commitTaskRename = useCallback(
    async (task: BoardTask, nextTitle: string) => {
      const trimmed = nextTitle.trim()
      setEditingTaskId(null)
      if (!trimmed || trimmed === task.description) return
      const previous = titleOverrides.get(task.id)
      setTitleOverrides((prev) => {
        const next = new Map(prev)
        next.set(task.id, trimmed)
        return next
      })
      try {
        await api.renameTask(task.id, trimmed)
        void refreshBoard()
      } catch (err) {
        setTitleOverrides((prev) => {
          const next = new Map(prev)
          if (previous === undefined) next.delete(task.id)
          else next.set(task.id, previous)
          return next
        })
        setNotice({
          text: `${err instanceof Error ? err.message : 'rename failed'} — change reverted`,
          tone: 'error',
        })
      }
    },
    [titleOverrides, refreshBoard],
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
          text: err instanceof Error ? err.message : 'calendar save failed',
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
      const wasPostponed = isPostponed(task)
      setCompleting((prev) => new Set([...prev, task.id]))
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
        if (wasPostponed) {
          await api.tasksDone([task.id])
        } else {
          await api.widgetTaskDone(task.id)
        }
        void refreshBoard()
        refreshLive()
      } catch (err) {
        setCompleting(
          (prev) => new Set([...prev].filter((id) => id !== task.id)),
        )
        setNotice({
          text: `${err instanceof Error ? err.message : 'complete failed'} — change reverted`,
          tone: 'error',
        })
      } finally {
        setBusyTaskId(null)
      }
    },
    [busyTaskId, isPostponed, activeTaskId, refreshBoard, refreshLive],
  )

  const postponeSingleTask = useCallback(
    async (task: BoardTask) => {
      if (busyTaskId !== null) return
      setBusyTaskId(task.id)
      setPostponing((prev) => new Set([...prev, task.id]))
      setSelection((prev) => {
        if (!prev.has(task.id)) return prev
        const next = new Set(prev)
        next.delete(task.id)
        return next
      })
      try {
        await api.postponeTasks([task.id])
        void refreshBoard()
      } catch (err) {
        setPostponing(
          (prev) => new Set([...prev].filter((id) => id !== task.id)),
        )
        setNotice({
          text: `${err instanceof Error ? err.message : 'postpone failed'} — change reverted`,
          tone: 'error',
        })
      } finally {
        setBusyTaskId(null)
      }
    },
    [busyTaskId, refreshBoard],
  )

  const restoreSingleTask = useCallback(
    async (task: BoardTask) => {
      if (busyTaskId !== null) return
      setBusyTaskId(task.id)
      setUnpostponing((prev) => new Set([...prev, task.id]))
      setSelection((prev) => {
        if (!prev.has(task.id)) return prev
        const next = new Set(prev)
        next.delete(task.id)
        return next
      })
      try {
        await api.unpostponeTasks([task.id])
        void refreshBoard()
      } catch (err) {
        setUnpostponing(
          (prev) => new Set([...prev].filter((id) => id !== task.id)),
        )
        setNotice({
          text: `${err instanceof Error ? err.message : 'restore failed'} — change reverted`,
          tone: 'error',
        })
      } finally {
        setBusyTaskId(null)
      }
    },
    [busyTaskId, refreshBoard],
  )

  const toggleSectionCollapsed = useCallback((groupId: number) => {
    setCollapsedGroups((prev) => {
      const next = new Set(prev)
      if (next.has(groupId)) next.delete(groupId)
      else next.add(groupId)
      return next
    })
  }, [])

  if (!board) {
    return (
      <Card className="!p-0 overflow-hidden">
        <div className="flex min-h-[420px] max-h-[68vh] flex-col overflow-hidden md:flex-row">
          <div className="w-full shrink-0 border-b border-line/70 bg-bg-deep/40 p-3 md:w-52 md:border-r md:border-b-0">
            <Skeleton className="mb-3 h-3 w-16 rounded" />
            <Skeleton className="h-6 w-full rounded" rows={5} gap="gap-2" />
          </div>
          <div className="flex-1 p-4">
            <Skeleton className="mb-4 h-7 w-1/2 rounded" />
            <Skeleton className="h-9 w-full rounded-lg" rows={5} gap="gap-2" />
          </div>
        </div>
      </Card>
    )
  }

  const showQuickAdd =
    activeRailView === RAIL_ALL || selectedGroupItem !== null
  const railGroupModels = railGroups.map((item) => item.group)
  const selectedIds = [...selection]
  const hasSelectedOpen = selectedIds.some((id) =>
    openTasks.some((t) => t.id === id),
  )
  const hasSelectedPostponed = selectedIds.some((id) =>
    postponedTasks.some((t) => t.id === id),
  )

  const headerCount =
    activeRailView === RAIL_ALL
      ? allOpenCount
      : selectedGroupItem
        ? selectedGroupItem.openCount
        : activeRailView === RAIL_POSTPONED
          ? postponedTasks.length
          : doneTasks.length

  return (
    <Card className="!p-0 overflow-hidden">
      <div className="flex min-h-[420px] max-h-[78vh] flex-col overflow-hidden md:max-h-[68vh] md:flex-row">
        <BoardSidebarRail
          activeView={activeRailView}
          onSelectView={selectRailView}
          railGroups={railGroups}
          allOpenCount={allOpenCount}
          postponedCount={postponedTasks.length}
          doneCount={doneTasks.length}
          dragOverKey={dragOverKey}
          isDragging={draggingIds.length > 0}
          onDragOverTarget={handleDragOverTarget}
          onDragLeaveTarget={handleDragLeaveTarget}
          onDropTarget={(key, e) => void handleDrop(key, e)}
        />

        <div
          className="flex min-h-0 min-w-0 flex-1 flex-col"
          onClick={clearSelection}
        >
          {/* Sticky Workspace Header */}
          <div
            className="shrink-0 border-b border-line/60 bg-panel px-4 py-2.5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                {activeRailView === RAIL_ALL && (
                  <h2 className="text-sm font-semibold text-fg">All Open</h2>
                )}
                {selectedGroupItem && (
                  <h2 className="flex min-w-0 items-center gap-2 text-sm font-semibold text-fg">
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-full"
                      style={{
                        backgroundColor: groupColor(
                          selectedGroupItem.group.name,
                        ),
                      }}
                    />
                    <span className="truncate">
                      {selectedGroupItem.group.name}
                    </span>
                  </h2>
                )}
                {activeRailView === RAIL_POSTPONED && (
                  <h2 className="flex items-center gap-1.5 text-sm font-semibold text-fg">
                    <span className="text-yellow">⏳</span>
                    Postponed
                  </h2>
                )}
                {activeRailView === RAIL_DONE && (
                  <h2 className="flex items-center gap-1.5 text-sm font-semibold text-fg">
                    <span className="text-green">✓</span>
                    Done
                  </h2>
                )}

                <span className="rounded-full border border-line/70 bg-bg-deep/50 px-2 py-0.5 font-mono text-[11px] tabular-nums text-dim">
                  {headerCount}
                </span>

                {selection.size > 1 && (
                  <button
                    type="button"
                    onClick={clearSelection}
                    className="rounded-full border border-blue/40 bg-blue/10 px-2 py-0.5 text-[11px] font-medium text-blue transition-colors hover:bg-blue/20"
                  >
                    {selection.size} selected · Clear
                  </button>
                )}
              </div>

              <div className="relative w-full sm:w-56">
                <input
                  type="text"
                  dir="auto"
                  value={filterQuery}
                  onChange={(e) => setFilterQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape' && filterQuery) {
                      e.stopPropagation()
                      setFilterQuery('')
                    }
                  }}
                  placeholder="Filter tasks…"
                  aria-label="Filter tasks"
                  className="w-full rounded-md border border-line/70 bg-bg-deep/60 px-2.5 py-1 pr-6 text-xs text-fg placeholder:text-dim/80 focus:border-blue/70 focus:outline-none"
                />
                {filterQuery && (
                  <button
                    type="button"
                    onClick={() => setFilterQuery('')}
                    aria-label="Clear filter"
                    className="absolute top-1/2 right-2 -translate-y-1/2 text-[11px] text-dim hover:text-fg"
                  >
                    ×
                  </button>
                )}
              </div>
            </div>

            {selection.size > 0 && (
              <div className="mt-2 flex flex-wrap items-center gap-2 rounded-md border border-blue/35 bg-blue/10 px-2.5 py-1 text-xs">
                <span className="font-semibold text-blue">
                  {selection.size} selected
                </span>
                {hasSelectedOpen && (
                  <button
                    type="button"
                    onClick={() => void postponeSelected()}
                    title="Move selected open tasks to Postponed"
                    className="rounded border border-yellow/40 px-2 py-0.5 text-[11px] text-yellow transition-colors hover:bg-yellow/10"
                  >
                    ⏳ Postpone
                  </button>
                )}
                {hasSelectedPostponed && (
                  <button
                    type="button"
                    onClick={() => void unpostponeSelected()}
                    title="Restore selected tasks back to their groups"
                    className="rounded border border-cyan/40 px-2 py-0.5 text-[11px] text-cyan transition-colors hover:bg-cyan/10"
                  >
                    ↩ Restore
                  </button>
                )}
                <button
                  type="button"
                  onClick={() =>
                    confirmDelete
                      ? void deleteSelected()
                      : setConfirmDelete(true)
                  }
                  title={
                    confirmDelete
                      ? 'Click again to confirm deletion'
                      : 'Delete selected tasks'
                  }
                  className={`rounded px-2 py-0.5 text-[11px] transition-colors ${
                    confirmDelete
                      ? 'bg-red font-semibold text-bg'
                      : 'border border-red/40 text-red hover:bg-red/10'
                  }`}
                >
                  🗑{' '}
                  {confirmDelete
                    ? `Delete ${selection.size}? click again`
                    : 'Delete'}
                </button>
                <button
                  type="button"
                  onClick={clearSelection}
                  title="Clear selection (Esc)"
                  className="ml-auto text-dim transition-colors hover:text-fg"
                >
                  ✕
                </button>
              </div>
            )}
          </div>

          {/* Inline Quick-Add Bar */}
          {showQuickAdd && (
            <div onClick={(e) => e.stopPropagation()}>
              <QuickAddBar
                groups={railGroupModels}
                selectedGroup={effectiveQuickAddGroup}
                lockedGroup={selectedGroupItem?.group.name}
                onGroupChange={handleQuickAddGroupChange}
                onAdd={submitAdd}
              />
            </div>
          )}

          {/* Workspace Body */}
          <div className="scrollbar-stable min-h-0 flex-1 overflow-y-auto px-4 py-3">
            {activeRailView === RAIL_ALL && (
              <>
                {allOpenCount === 0 ? (
                  <div className="flex h-full min-h-[180px] flex-col items-center justify-center text-center">
                    <p className="text-xs text-dim">
                      No open tasks yet — add one in the quick-add bar above.
                    </p>
                  </div>
                ) : allOpenSections.length === 0 ? (
                  <p className="py-8 text-center text-xs text-dim">
                    No tasks match “{filterQuery.trim()}”.
                  </p>
                ) : (
                  <div className="space-y-4">
                    {allOpenSections.map(({ group, tasks }) => {
                      const isCollapsed = collapsedGroups.has(group.id)
                      return (
                        <section key={group.id}>
                          <div className="mb-1.5 flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation()
                                toggleSectionCollapsed(group.id)
                              }}
                              aria-expanded={!isCollapsed}
                              className="flex min-w-0 items-center gap-1.5 rounded px-1 py-0.5 text-xs font-semibold text-fg/90 transition-colors hover:bg-panel-hover"
                            >
                              <span className="text-[10px] text-dim">
                                {isCollapsed ? '▸' : '▾'}
                              </span>
                              <span
                                className="h-2 w-2 shrink-0 rounded-full"
                                style={{
                                  backgroundColor: groupColor(group.name),
                                }}
                              />
                              <span className="truncate">{group.name}</span>
                              <span className="font-mono text-[11px] font-normal tabular-nums text-dim">
                                · {tasks.length}
                              </span>
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation()
                                setCollapsedGroups((prev) => {
                                  if (!prev.has(group.id)) return prev
                                  const next = new Set(prev)
                                  next.delete(group.id)
                                  return next
                                })
                                setInlineAddGroupId(group.id)
                              }}
                              title={`Add a task to ${group.name}`}
                              aria-label={`Add a task to ${group.name}`}
                              className="rounded border border-line/70 px-1.5 text-xs leading-4 text-dim transition-colors hover:border-blue/60 hover:text-blue"
                            >
                              +
                            </button>
                          </div>

                          {!isCollapsed && (
                            <div className="space-y-1.5">
                              {inlineAddGroupId === group.id && (
                                <SectionQuickAddInput
                                  groupName={group.name}
                                  onSubmit={(text) =>
                                    submitAdd(group.name, text)
                                  }
                                  onCancel={() => setInlineAddGroupId(null)}
                                />
                              )}
                              {tasks.map((t) => (
                                <BoardTaskRow
                                  key={t.id}
                                  task={t}
                                  groupName={group.name}
                                  showGroupDot
                                  mode="open"
                                  selected={selection.has(t.id)}
                                  dragging={draggingIds.includes(t.id)}
                                  editing={editingTaskId === t.id}
                                  isActive={t.id === activeTaskId}
                                  liveTracking={liveTracking}
                                  busy={busyTaskId === t.id}
                                  onStartEdit={() => setEditingTaskId(t.id)}
                                  onCommitEdit={(title) =>
                                    commitTaskRename(t, title)
                                  }
                                  onCancelEdit={() => setEditingTaskId(null)}
                                  onTrack={() => void trackTask(group.name, t)}
                                  onComplete={() => void completeTask(t)}
                                  onPostpone={() =>
                                    void postponeSingleTask(t)
                                  }
                                  onClick={(e) => handleRowClick(t.id, e)}
                                  onContextMenu={(e) => openTaskMenu(t, e)}
                                  onDragStart={(e) => handleDragStart(t.id, e)}
                                  onDragEnd={handleDragEnd}
                                />
                              ))}
                            </div>
                          )}
                        </section>
                      )
                    })}
                  </div>
                )}
              </>
            )}

            {selectedGroupItem && (
              <>
                {selectedGroupItem.openCount === 0 ? (
                  <div className="flex h-full min-h-[180px] flex-col items-center justify-center text-center">
                    <p className="text-xs text-dim">
                      No open tasks in {selectedGroupItem.group.name} — add one
                      above or drag a task here
                    </p>
                  </div>
                ) : singleGroupTasks.length === 0 ? (
                  <p className="py-8 text-center text-xs text-dim">
                    No tasks match “{filterQuery.trim()}”.
                  </p>
                ) : (
                  <div className="space-y-1.5">
                    {singleGroupTasks.map((t) => (
                      <BoardTaskRow
                        key={t.id}
                        task={t}
                        groupName={selectedGroupItem.group.name}
                        showGroupDot={Boolean(normalizedQuery)}
                        mode="open"
                        selected={selection.has(t.id)}
                        dragging={draggingIds.includes(t.id)}
                        editing={editingTaskId === t.id}
                        isActive={t.id === activeTaskId}
                        liveTracking={liveTracking}
                        busy={busyTaskId === t.id}
                        onStartEdit={() => setEditingTaskId(t.id)}
                        onCommitEdit={(title) => commitTaskRename(t, title)}
                        onCancelEdit={() => setEditingTaskId(null)}
                        onTrack={() =>
                          void trackTask(selectedGroupItem.group.name, t)
                        }
                        onComplete={() => void completeTask(t)}
                        onPostpone={() => void postponeSingleTask(t)}
                        onClick={(e) => handleRowClick(t.id, e)}
                        onContextMenu={(e) => openTaskMenu(t, e)}
                        onDragStart={(e) => handleDragStart(t.id, e)}
                        onDragEnd={handleDragEnd}
                      />
                    ))}
                  </div>
                )}
              </>
            )}

            {activeRailView === RAIL_POSTPONED && (
              <>
                {postponedTasks.length === 0 ? (
                  <div className="flex h-full min-h-[180px] flex-col items-center justify-center text-center">
                    <p className="text-xs text-dim">
                      No postponed tasks — idle or shelved tasks appear here.
                    </p>
                  </div>
                ) : visiblePostponedTasks.length === 0 ? (
                  <p className="py-8 text-center text-xs text-dim">
                    No postponed tasks match “{filterQuery.trim()}”.
                  </p>
                ) : (
                  <div className="space-y-1.5">
                    {visiblePostponedTasks.map((t) => {
                      const gName = groupNameById.get(t.group_id) ?? 'todo'
                      return (
                        <BoardTaskRow
                          key={t.id}
                          task={t}
                          groupName={gName}
                          showGroupDot
                          mode="postponed"
                          selected={selection.has(t.id)}
                          dragging={draggingIds.includes(t.id)}
                          editing={editingTaskId === t.id}
                          isActive={t.id === activeTaskId}
                          busy={busyTaskId === t.id}
                          onStartEdit={() => setEditingTaskId(t.id)}
                          onCommitEdit={(title) => commitTaskRename(t, title)}
                          onCancelEdit={() => setEditingTaskId(null)}
                          onRestore={() => void restoreSingleTask(t)}
                          onComplete={() => void completeTask(t)}
                          onClick={(e) => handleRowClick(t.id, e)}
                          onContextMenu={(e) => openTaskMenu(t, e)}
                          onDragStart={(e) => handleDragStart(t.id, e)}
                          onDragEnd={handleDragEnd}
                        />
                      )
                    })}
                    {!normalizedQuery &&
                      filteredPostponedTotal > DEFAULT_BACKLOG_LIMIT && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation()
                            setPostponedExpanded((v) => !v)
                          }}
                          className="mt-2 w-full rounded-md border border-line/70 bg-panel/60 px-3 py-1.5 text-xs font-medium text-dim transition-colors hover:border-blue/50 hover:text-fg"
                        >
                          {postponedExpanded
                            ? 'Show less'
                            : `Show all (${filteredPostponedTotal})`}
                        </button>
                      )}
                  </div>
                )}
              </>
            )}

            {activeRailView === RAIL_DONE && (
              <>
                {doneTasks.length === 0 ? (
                  <div className="flex h-full min-h-[180px] flex-col items-center justify-center text-center">
                    <p className="text-xs text-dim">No completed tasks yet.</p>
                  </div>
                ) : visibleDoneTasks.length === 0 ? (
                  <p className="py-8 text-center text-xs text-dim">
                    No completed tasks match “{filterQuery.trim()}”.
                  </p>
                ) : (
                  <div className="space-y-1.5">
                    {visibleDoneTasks.map((t) => (
                      <DoneTaskRow
                        key={t.id}
                        task={t}
                        groupName={groupNameById.get(t.group_id) ?? 'done'}
                        showGroupDot
                      />
                    ))}
                    {!normalizedQuery &&
                      filteredDoneTotal > DEFAULT_BACKLOG_LIMIT && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation()
                            setDoneExpanded((v) => !v)
                          }}
                          className="mt-2 w-full rounded-md border border-line/70 bg-panel/60 px-3 py-1.5 text-xs font-medium text-dim transition-colors hover:border-blue/50 hover:text-fg"
                        >
                          {doneExpanded
                            ? 'Show less'
                            : `Show all (${filteredDoneTotal})`}
                        </button>
                      )}
                  </div>
                )}
              </>
            )}
          </div>

          <div className="shrink-0 border-t border-line/40 bg-bg-deep/20 px-4 py-1.5 text-[11px] text-dim/85">
            drag to sidebar to move · double-click to rename · right-click for
            calendar · ctrl/shift-click multi-select
          </div>
        </div>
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
            groupNameById.get(calendarTask.task.group_id) ?? 'Calendar'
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

function SectionQuickAddInput({
  groupName,
  onSubmit,
  onCancel,
}: {
  groupName: string
  onSubmit: (text: string) => Promise<boolean>
  onCancel: () => void
}) {
  const [text, setText] = useState('')
  const [saving, setSaving] = useState(false)

  const submit = async () => {
    const trimmed = text.trim()
    if (!trimmed || saving) return
    setSaving(true)
    try {
      const ok = await onSubmit(trimmed)
      if (ok) setText('')
    } finally {
      setSaving(false)
    }
  }

  return (
    <input
      autoFocus
      dir="auto"
      disabled={saving}
      value={text}
      onChange={(e) => setText(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && text.trim()) {
          e.preventDefault()
          void submit()
        }
        if (e.key === 'Escape') {
          e.stopPropagation()
          onCancel()
        }
      }}
      onBlur={() => {
        if (!text.trim()) onCancel()
      }}
      onClick={(e) => e.stopPropagation()}
      placeholder={`Add a task to ${groupName} — Enter to add`}
      className="w-full rounded-lg border border-blue/55 bg-panel px-3 py-2 text-xs text-fg placeholder:text-dim/80 focus:outline-none"
    />
  )
}
