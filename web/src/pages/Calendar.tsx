import { useEffect, useMemo, useRef, useState } from 'react'
import { api } from '../api'
import { usePolling } from '../hooks/usePolling'
import {
  DAY_MINUTES,
  HOUR_HEIGHT,
  SNAP_MINUTES,
  SNAP_PX,
  blockEndMinutes,
  blockStartMinutes,
  dateTimeFromWeekMinutes,
  formatRangeWithDuration,
  layoutDaySegments,
  minutesFromTime,
  segmentForDay,
  snapDownMinutes,
  snapMinutes,
  timeFromMinutes,
  weekDates,
  weekStartOf,
  withAlpha,
  type FloatingPoint,
  type PositionedSegment,
} from '../lib/calendar'
import { dateToKey, groupColor, shiftDayKey } from '../lib/format'
import type {
  CalendarBlock,
  CalendarSchema,
  CalendarTimer,
} from '../types'
import { CalendarContextMenu } from '../components/calendar/CalendarContextMenu'
import {
  TaskPopover,
  type TaskDraft,
  type TaskSaveValues,
} from '../components/calendar/TaskPopover'
import { TaskSchemaModal } from '../components/calendar/TaskSchemaModal'
import { TimerPopover } from '../components/calendar/TimerPopover'
import { TimerRing } from '../components/calendar/TimerRing'
import { WeekHeader } from '../components/calendar/WeekHeader'

const CALENDAR_MS = 20000
const BOARD_MS = 20000
const GUTTER_PX = 56

type EditorState =
  | { kind: 'create'; draft: TaskDraft; anchor: FloatingPoint }
  | { kind: 'edit'; block: CalendarBlock; anchor: FloatingPoint }

interface TimerEditorState {
  timer: CalendarTimer | null
  anchor: FloatingPoint
}

interface ContextState {
  x: number
  y: number
  date: string
  startTime: string
}

interface PreviewState {
  id: string
  date: string
  start_time: string
  end_date: string
  end_time: string
}

interface CreateDrag {
  pointerId: number
  startAbsolute: number
  moved: boolean
}

interface MoveDrag {
  pointerId: number
  id: string
  originDay: number
  originStart: number
  duration: number
  originY: number
  moved: boolean
}

interface ResizeDrag {
  pointerId: number
  id: string
  edge: 'start' | 'end'
  originStart: number
  originEnd: number
  originY: number
  moved: boolean
}

const HALF_HOURS = Array.from({ length: 48 }, (_, index) => index)

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value))
}

function errorText(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback
}

function layoutDayBlocks(dayBlocks: CalendarBlock[]): PositionedSegment[] {
  const segments = dayBlocks
    .map((block) => segmentForDay(block, block.date))
    .filter((segment): segment is NonNullable<typeof segment> => segment !== null)
  return layoutDaySegments(segments)
}

export function Calendar() {
  const [weekStart, setWeekStart] = useState(() => weekStartOf(new Date()))
  const weekEnd = shiftDayKey(weekStart, 6)
  const weekDateList = useMemo(() => weekDates(weekStart), [weekStart])
  const calendar = usePolling(
    () => api.calendar(weekStart, weekEnd),
    CALENDAR_MS,
    [weekStart],
  )
  const board = usePolling(api.board, BOARD_MS)

  const [blocks, setBlocks] = useState<CalendarBlock[]>([])
  const [timers, setTimers] = useState<CalendarTimer[]>([])
  const [schemas, setSchemas] = useState<CalendarSchema[]>([])
  const [quote, setQuote] = useState('')
  const [quoteDraft, setQuoteDraft] = useState('')
  const [quoteEditing, setQuoteEditing] = useState(false)

  const [editor, setEditor] = useState<EditorState | null>(null)
  const [timerEditor, setTimerEditor] = useState<TimerEditorState | null>(null)
  const [context, setContext] = useState<ContextState | null>(null)
  const [schemaModalOpen, setSchemaModalOpen] = useState(false)
  const [draft, setDraft] = useState<TaskDraft | null>(null)
  const [preview, setPreview] = useState<PreviewState | null>(null)
  const [now, setNow] = useState(() => Date.now())
  const [notice, setNotice] = useState<string | null>(null)

  const scrollRef = useRef<HTMLDivElement>(null)
  const gridRef = useRef<HTMLDivElement>(null)
  const createDragRef = useRef<CreateDrag | null>(null)
  const moveDragRef = useRef<MoveDrag | null>(null)
  const resizeDragRef = useRef<ResizeDrag | null>(null)
  const draftRef = useRef<TaskDraft | null>(null)
  const previewRef = useRef<PreviewState | null>(null)
  const quoteSavingRef = useRef(false)
  const quoteCancelRef = useRef(false)

  const groups = useMemo(() => board.data?.groups ?? [], [board.data])

  const defaultGroupName = useMemo(() => {
    const available = groups.filter(
      (group) => group.name.toLowerCase() !== 'done',
    )
    return available[0]?.name ?? 'Calendar'
  }, [groups])

  useEffect(() => {
    if (!calendar.data) return
    setBlocks(calendar.data.blocks)
    setTimers(calendar.data.timers)
    setSchemas(calendar.data.schemas)
    setQuote(calendar.data.quote)
  }, [calendar.data])

  useEffect(() => {
    if (board.data) calendar.refresh()
    // calendar.refresh identity is stable in usePolling
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [board.data])

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30000)
    return () => clearInterval(timer)
  }, [])

  useEffect(() => {
    const scroll = scrollRef.current
    if (!scroll) return
    scroll.scrollTop = 8 * HOUR_HEIGHT
  }, [])

  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(null), 4500)
    return () => clearTimeout(timer)
  }, [notice])

  const updateDraft = (next: TaskDraft | null) => {
    draftRef.current = next
    setDraft(next)
  }

  const updatePreview = (next: PreviewState | null) => {
    previewRef.current = next
    setPreview(next)
  }

  const closeEditor = () => {
    setEditor(null)
    updateDraft(null)
  }

  const makeDraft = (
    date: string,
    startMinute: number,
  ): TaskDraft => {
    const start = clamp(
      snapDownMinutes(startMinute),
      0,
      DAY_MINUTES - SNAP_MINUTES,
    )
    return {
      date,
      start_time: timeFromMinutes(start),
      end_date: date,
      end_time: timeFromMinutes(Math.min(DAY_MINUTES, start + 60)),
      title: '(No title)',
      notes: '',
      group_name: defaultGroupName,
    }
  }

  const openCreateAt = (
    date: string,
    startMinute: number,
    anchor: FloatingPoint,
  ) => {
    const next = makeDraft(date, startMinute)
    updateDraft(next)
    setEditor({ kind: 'create', draft: next, anchor })
  }

  const dayIndexFromClientX = (clientX: number): number | null => {
    const grid = gridRef.current
    if (!grid) return null
    const rect = grid.getBoundingClientRect()
    if (clientX < rect.left || clientX > rect.right) return null
    const width = rect.width - GUTTER_PX
    if (width <= 0) return null
    const index = Math.floor((clientX - rect.left - GUTTER_PX) / (width / 7))
    if (index < 0 || index > 6) return null
    return index
  }

  const minuteFromClientY = (clientY: number): number => {
    const grid = gridRef.current
    if (!grid) return 0
    const rect = grid.getBoundingClientRect()
    return ((clientY - rect.top) / HOUR_HEIGHT) * 60
  }

  const startCreate = (
    event: React.PointerEvent<HTMLDivElement>,
    dayIndex: number,
  ) => {
    if (event.button !== 0) return
    const date = weekDateList[dayIndex]
    if (!date) return
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    const start = clamp(
      snapDownMinutes(minuteFromClientY(event.clientY)),
      0,
      DAY_MINUTES - SNAP_MINUTES,
    )
    createDragRef.current = {
      pointerId: event.pointerId,
      startAbsolute: dayIndex * DAY_MINUTES + start,
      moved: false,
    }
    updateDraft(makeDraft(date, start))
  }

  const moveCreate = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = createDragRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    const startDay = Math.floor(drag.startAbsolute / DAY_MINUTES)
    const targetDay =
      dayIndexFromClientX(event.clientX) ?? clamp(startDay, 0, 6)
    const targetMinute = snapMinutes(minuteFromClientY(event.clientY))
    const endAbsolute = Math.max(
      drag.startAbsolute + SNAP_MINUTES,
      targetDay * DAY_MINUTES + targetMinute,
    )
    if (
      !drag.moved &&
      Math.abs(endAbsolute - drag.startAbsolute) < SNAP_MINUTES
    ) {
      return
    }
    drag.moved = true
    const start = dateTimeFromWeekMinutes(drag.startAbsolute, weekStart)
    const end = dateTimeFromWeekMinutes(endAbsolute, weekStart)
    updateDraft({
      date: start.date,
      start_time: start.time,
      end_date: end.date,
      end_time: end.time,
      title: '(No title)',
      notes: '',
      group_name: defaultGroupName,
    })
  }

  const finishCreate = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = createDragRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    createDragRef.current = null
    const current = draftRef.current
    if (!current) return
    setEditor({
      kind: 'create',
      draft: current,
      anchor: { x: event.clientX, y: event.clientY },
    })
  }

  const cancelCreate = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = createDragRef.current
    if (drag && drag.pointerId === event.pointerId) {
      createDragRef.current = null
      updateDraft(null)
    }
  }

  const startMove = (
    event: React.PointerEvent<HTMLDivElement>,
    block: CalendarBlock,
    dayIndex: number,
  ) => {
    if (event.button !== 0) return
    event.stopPropagation()
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    const start = blockStartMinutes(block, weekStart)
    const end = blockEndMinutes(block, weekStart)
    moveDragRef.current = {
      pointerId: event.pointerId,
      id: block.id,
      originDay: dayIndex,
      originStart: start,
      duration: Math.max(SNAP_MINUTES, end - start),
      originY: event.clientY,
      moved: false,
    }
  }

  const moveBlock = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = moveDragRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    event.stopPropagation()
    const deltaSlots = Math.round((event.clientY - drag.originY) / SNAP_PX)
    const targetDay = dayIndexFromClientX(event.clientX) ?? drag.originDay
    const moved = deltaSlots !== 0 || targetDay !== drag.originDay
    if (!moved && !drag.moved) return
    drag.moved = true
    const startAbsolute =
      drag.originStart +
      deltaSlots * SNAP_MINUTES +
      (targetDay - drag.originDay) * DAY_MINUTES
    const start = dateTimeFromWeekMinutes(startAbsolute, weekStart)
    const end = dateTimeFromWeekMinutes(
      startAbsolute + drag.duration,
      weekStart,
    )
    updatePreview({
      id: drag.id,
      date: start.date,
      start_time: start.time,
      end_date: end.date,
      end_time: end.time,
    })
  }

  const commitPreview = async (next: PreviewState) => {
    setBlocks((current) =>
      current.map((block) =>
        block.id === next.id
          ? {
              ...block,
              date: next.date,
              start_time: next.start_time,
              end_date: next.end_date,
              end_time: next.end_time,
            }
          : block,
      ),
    )
    try {
      await api.updateCalendarBlock(next.id, {
        date: next.date,
        start_time: next.start_time,
        end_date: next.end_date,
        end_time: next.end_time,
      })
    } catch (error) {
      setNotice(`${errorText(error, 'move failed')} — change reverted`)
    } finally {
      calendar.refresh()
    }
  }

  const finishMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = moveDragRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    event.stopPropagation()
    moveDragRef.current = null
    const next = previewRef.current
    updatePreview(null)
    if (drag.moved && next) {
      void commitPreview(next)
      return
    }
    const block = blocks.find((item) => item.id === drag.id)
    if (block) {
      setEditor({
        kind: 'edit',
        block,
        anchor: { x: event.clientX, y: event.clientY },
      })
    }
  }

  const cancelMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = moveDragRef.current
    if (drag && drag.pointerId === event.pointerId) {
      moveDragRef.current = null
      updatePreview(null)
    }
  }

  const startResize = (
    event: React.PointerEvent<HTMLDivElement>,
    block: CalendarBlock,
    edge: 'start' | 'end',
  ) => {
    if (event.button !== 0) return
    event.stopPropagation()
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    resizeDragRef.current = {
      pointerId: event.pointerId,
      id: block.id,
      edge,
      originStart: blockStartMinutes(block, weekStart),
      originEnd: blockEndMinutes(block, weekStart),
      originY: event.clientY,
      moved: false,
    }
  }

  const moveResize = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = resizeDragRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    event.stopPropagation()
    const deltaSlots = Math.round((event.clientY - drag.originY) / SNAP_PX)
    if (deltaSlots !== 0) drag.moved = true
    const delta = deltaSlots * SNAP_MINUTES
    const startAbsolute =
      drag.edge === 'start'
        ? Math.min(
            drag.originStart + delta,
            drag.originEnd - SNAP_MINUTES,
          )
        : drag.originStart
    const endAbsolute =
      drag.edge === 'end'
        ? Math.max(
            drag.originEnd + delta,
            drag.originStart + SNAP_MINUTES,
          )
        : drag.originEnd
    const start = dateTimeFromWeekMinutes(startAbsolute, weekStart)
    const end = dateTimeFromWeekMinutes(endAbsolute, weekStart)
    updatePreview({
      id: drag.id,
      date: start.date,
      start_time: start.time,
      end_date: end.date,
      end_time: end.time,
    })
  }

  const finishResize = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = resizeDragRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    event.stopPropagation()
    resizeDragRef.current = null
    const next = previewRef.current
    updatePreview(null)
    if (drag.moved && next) void commitPreview(next)
  }

  const cancelResize = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = resizeDragRef.current
    if (drag && drag.pointerId === event.pointerId) {
      resizeDragRef.current = null
      updatePreview(null)
    }
  }

  const handleContextMenu = (event: React.MouseEvent<HTMLDivElement>) => {
    event.preventDefault()
    const grid = gridRef.current
    if (!grid) return
    const rect = grid.getBoundingClientRect()
    const contentWidth = rect.width - GUTTER_PX
    const index = clamp(
      Math.floor((event.clientX - rect.left - GUTTER_PX) / (contentWidth / 7)),
      0,
      6,
    )
    const minutes = clamp(
      snapDownMinutes(minuteFromClientY(event.clientY)),
      0,
      DAY_MINUTES - SNAP_MINUTES,
    )
    setContext({
      x: event.clientX,
      y: event.clientY,
      date: weekDateList[index],
      startTime: timeFromMinutes(minutes),
    })
  }

  const saveTask = async (values: TaskSaveValues) => {
    try {
      if (editor?.kind === 'edit') {
        const response = await api.updateCalendarBlock(editor.block.id, values)
        setBlocks((current) =>
          current.map((block) =>
            block.id === response.block.id ? response.block : block,
          ),
        )
      } else {
        const response = await api.createCalendarBlock({
          date: values.date,
          start_time: values.start_time,
          end_date: values.end_date,
          end_time: values.end_time,
          title: values.title,
          notes: values.notes,
          group_name: values.group_name,
          push_to_kanban: values.push_to_kanban,
        })
        if (weekDateList.includes(response.block.date)) {
          setBlocks((current) => [...current, response.block])
        }
      }
      closeEditor()
      calendar.refresh()
      board.refresh()
    } catch (error) {
      setNotice(errorText(error, 'save failed'))
    }
  }

  const deleteTask = async () => {
    if (editor?.kind !== 'edit') return
    const id = editor.block.id
    try {
      await api.deleteCalendarBlock(id)
      setBlocks((current) => current.filter((block) => block.id !== id))
      closeEditor()
      calendar.refresh()
      board.refresh()
    } catch (error) {
      setNotice(errorText(error, 'delete failed'))
    }
  }

  const saveTimer = async (input: {
    title: string
    target_at: string
    color: string
  }) => {
    try {
      if (timerEditor?.timer) {
        const response = await api.updateCalendarTimer(
          timerEditor.timer.id,
          input,
        )
        setTimers((current) =>
          current.map((timer) =>
            timer.id === response.timer.id ? response.timer : timer,
          ),
        )
      } else {
        const response = await api.createCalendarTimer(input)
        setTimers((current) => [...current, response.timer])
      }
      setTimerEditor(null)
      calendar.refresh()
    } catch (error) {
      setNotice(errorText(error, 'timer save failed'))
    }
  }

  const deleteTimer = async (timerId: string) => {
    try {
      await api.deleteCalendarTimer(timerId)
      setTimers((current) => current.filter((timer) => timer.id !== timerId))
      calendar.refresh()
    } catch (error) {
      setNotice(errorText(error, 'timer delete failed'))
    }
  }

  const saveQuote = async () => {
    if (quoteSavingRef.current) return
    quoteSavingRef.current = true
    const text = quoteDraft
    setQuoteEditing(false)
    try {
      const response = await api.setCalendarQuote(text)
      setQuote(response.quote)
    } catch (error) {
      setNotice(errorText(error, 'quote save failed'))
    } finally {
      quoteSavingRef.current = false
    }
  }

  const saveSchema = async (name: string, blockIds: string[]) => {
    try {
      const response = await api.saveCalendarSchema({
        name,
        week_start: weekStart,
        block_ids: blockIds,
      })
      setSchemas((current) => [...current, response.schema])
      setSchemaModalOpen(false)
      calendar.refresh()
    } catch (error) {
      setNotice(errorText(error, 'schema save failed'))
    }
  }

  const applySchema = async (schema: CalendarSchema) => {
    try {
      const response = await api.applyCalendarSchema(schema.id, weekStart)
      setBlocks(response.blocks)
      setContext(null)
      calendar.refresh()
    } catch (error) {
      setNotice(errorText(error, 'schema apply failed'))
    }
  }

  const deleteSchema = async (schemaId: string) => {
    try {
      await api.deleteCalendarSchema(schemaId)
      setSchemas((current) =>
        current.filter((schema) => schema.id !== schemaId),
      )
      calendar.refresh()
    } catch (error) {
      setNotice(errorText(error, 'schema delete failed'))
    }
  }

  const nowDate = new Date(now)
  const nowKey = dateToKey(nowDate)
  const todayIndex = weekDateList.indexOf(nowKey)
  const nowTop =
    ((nowDate.getHours() * 60 + nowDate.getMinutes()) / 60) * HOUR_HEIGHT
  const previewBlock = useMemo(() => {
    if (!preview) return null
    const base = blocks.find((block) => block.id === preview.id)
    if (!base) return null
    return {
      ...base,
      date: preview.date,
      start_time: preview.start_time,
      end_time: preview.end_time,
    }
  }, [preview, blocks])

  const editorKey =
    editor?.kind === 'edit'
      ? `edit-${editor.block.id}`
      : editor?.kind === 'create'
        ? `create-${editor.draft.date}-${editor.draft.start_time}`
        : 'none'

  return (
    <>
      <div className="flex h-[calc(100vh-4rem)] flex-col gap-2 overflow-hidden rounded-xl border border-line bg-panel p-3">
        <div className="flex shrink-0 flex-wrap items-center gap-2 rounded-xl border border-line/70 bg-bg-deep/40 px-2.5 py-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              title="Add countdown timer"
              aria-label="Add countdown timer"
              onClick={(event) => {
                const rect = event.currentTarget.getBoundingClientRect()
                setTimerEditor({
                  timer: null,
                  anchor: { x: rect.right, y: rect.bottom },
                })
              }}
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-line bg-bg-deep/70 text-lg font-semibold text-dim transition-colors hover:border-blue/60 hover:text-blue"
            >
              +
            </button>
            {timers.map((timer) => (
              <TimerRing
                key={timer.id}
                timer={timer}
                now={now}
                onEdit={(value, anchor) =>
                  setTimerEditor({ timer: value, anchor })
                }
                onDelete={(timerId) => void deleteTimer(timerId)}
              />
            ))}
          </div>

          <div className="ml-auto flex min-w-0 flex-1 items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setSchemaModalOpen(true)}
              className="shrink-0 rounded-md border border-line px-2.5 py-1.5 text-[10px] text-dim transition-colors hover:border-blue/60 hover:text-blue"
            >
              Save as Task Schema
            </button>
            <div className="min-w-0 max-w-2xl flex-1">
              <p className="text-[9px] font-semibold tracking-widest text-dim uppercase">
                Quote of the day
              </p>
              {quoteEditing ? (
                <input
                  autoFocus
                  value={quoteDraft}
                  onChange={(event) => setQuoteDraft(event.target.value)}
                  onBlur={() => {
                    if (quoteCancelRef.current) {
                      quoteCancelRef.current = false
                      return
                    }
                    void saveQuote()
                  }}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') {
                      event.preventDefault()
                      event.currentTarget.blur()
                    }
                    if (event.key === 'Escape') {
                      event.preventDefault()
                      quoteCancelRef.current = true
                      setQuoteEditing(false)
                    }
                  }}
                  className="w-full rounded-md border border-blue/50 bg-bg-deep/80 px-2 py-1 text-xs text-fg placeholder:text-dim/70 focus:outline-none"
                  placeholder="Write today's quote…"
                />
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setQuoteDraft(quote)
                    quoteCancelRef.current = false
                    setQuoteEditing(true)
                  }}
                  className="w-full truncate rounded-md border border-transparent px-2 py-1 text-left text-xs text-fg/85 transition-colors hover:border-line hover:bg-panel-hover/40"
                  title={quote || 'Click to add the quote of the day'}
                >
                  {quote || 'Click to add the quote of the day'}
                </button>
              )}
            </div>
          </div>
        </div>

        <WeekHeader
          weekStart={weekStart}
          onPrev={() => setWeekStart((current) => shiftDayKey(current, -7))}
          onNext={() => setWeekStart((current) => shiftDayKey(current, 7))}
          onToday={() => setWeekStart(weekStartOf(new Date()))}
        />

        <div
          ref={scrollRef}
          className="min-h-0 flex-1 overflow-y-auto rounded-xl border border-line bg-bg-deep/30"
        >
          <div
            className="relative"
            style={{ height: (DAY_MINUTES / 60) * HOUR_HEIGHT }}
          >
            <div
              ref={gridRef}
              onContextMenu={handleContextMenu}
              className="absolute inset-0 grid grid-cols-[3.5rem_repeat(7,minmax(0,1fr))]"
            >
              <div className="relative border-r border-line/60">
                {Array.from({ length: 24 }, (_, hour) => (
                  <span
                    key={hour}
                    className="absolute right-2 text-[10px] tabular-nums text-dim"
                    style={{ top: hour * HOUR_HEIGHT + 2 }}
                  >
                    {String(hour).padStart(2, '0')}:00
                  </span>
                ))}
              </div>

              {weekDateList.map((date, dayIndex) => {
                const isToday = date === nowKey
                const dayBlocks = blocks.filter((block) => block.date === date)
                const positioned = layoutDayBlocks(dayBlocks)
                return (
                  <div
                    key={date}
                    onPointerDown={(event) => startCreate(event, dayIndex)}
                    onPointerMove={moveCreate}
                    onPointerUp={finishCreate}
                    onPointerCancel={cancelCreate}
                    className={`relative border-x border-b border-line/60 ${
                      isToday ? 'bg-blue/[0.025]' : ''
                    } ${dayIndex === 0 ? 'rounded-bl-xl' : ''} ${
                      dayIndex === 6 ? 'rounded-br-xl' : ''
                    }`}
                  >
                    {HALF_HOURS.map((half) => (
                      <div
                        key={half}
                        className={`pointer-events-none absolute right-0 left-0 ${
                          half % 2 === 0
                            ? 'border-t border-line/60'
                            : 'border-t border-dashed border-line/25'
                        }`}
                        style={{ top: half * (HOUR_HEIGHT / 2) }}
                      />
                    ))}

                    {todayIndex >= 0 && (
                      <div
                        className="pointer-events-none absolute right-0 left-0 z-20 h-px bg-red"
                        style={{ top: nowTop }}
                      />
                    )}
                    {isToday && todayIndex >= 0 && (
                      <span
                        className="pointer-events-none absolute -left-1 z-20 h-2 w-2 -translate-y-1/2 rounded-full bg-red"
                        style={{ top: nowTop }}
                      />
                    )}

                    {positioned.map(({ block, column, columns }: PositionedSegment) => {
                      const start = minutesFromTime(block.start_time)
                      const end = minutesFromTime(block.end_time)
                      const top = (start / 60) * HOUR_HEIGHT
                      const height = Math.max(
                        SNAP_PX,
                        ((end - start) / 60) * HOUR_HEIGHT,
                      )
                      const width = 100 / columns
                      const color = groupColor(block.group_name)
                      const isSource = preview?.id === block.id
                      return (
                        <div
                          key={block.id}
                          title={`${block.title}${block.notes ? `\n${block.notes}` : ''}`}
                          onPointerDown={(event) => startMove(event, block, dayIndex)}
                          onPointerMove={moveBlock}
                          onPointerUp={finishMove}
                          onPointerCancel={cancelMove}
                          style={{
                            top: top + 1,
                            height: Math.max(height - 2, 14),
                            left: `calc(${column * width}% + 2px)`,
                            width: `calc(${width}% - 4px)`,
                            backgroundColor: withAlpha(color, 0.16),
                            borderColor: withAlpha(color, 0.45),
                          }}
                          className={`group absolute z-10 overflow-hidden rounded-md border px-1.5 py-1 text-[10px] text-fg/90 shadow-sm transition-opacity select-none hover:z-40 hover:shadow-lg cursor-grab active:cursor-grabbing ${
                            isSource ? 'opacity-25' : ''
                          }`}
                        >
                          <span
                            className="absolute inset-y-0 left-0 w-1"
                            style={{ backgroundColor: color }}
                          />
                          <div className="min-w-0 pl-1">
                            <p className="truncate leading-tight">
                              <span
                                className="mr-1 rounded px-1 py-px text-[8px] font-semibold text-bg-deep"
                                style={{ backgroundColor: color }}
                              >
                                {block.group_name}
                              </span>
                              <span className="font-semibold">{block.title}</span>
                            </p>
                            <p className="truncate font-mono text-[9px] tabular-nums text-fg/60">
                              {isSource
                                ? formatRangeWithDuration(
                                    block.start_time,
                                    block.end_time,
                                  )
                                : `${block.start_time} - ${block.end_time}`}
                            </p>
                          </div>
                          <div
                            onPointerDown={(event) => startResize(event, block, 'end')}
                            onPointerMove={moveResize}
                            onPointerUp={finishResize}
                            onPointerCancel={cancelResize}
                            title="resize"
                            className="absolute right-0 bottom-0 left-0 z-20 h-2 cursor-ns-resize"
                          >
                            <span className="mx-auto mt-[3px] block h-0.5 w-6 rounded-full bg-fg/50 opacity-0 transition-opacity group-hover:opacity-100" />
                          </div>
                        </div>
                      )
                    })}

                    {previewBlock && previewBlock.date === date && (
                      <div
                        className="pointer-events-none absolute inset-x-1 z-40 overflow-hidden rounded-md border px-1.5 py-1 text-[10px] text-fg/95 shadow-xl"
                        style={{
                          top:
                            (minutesFromTime(previewBlock.start_time) / 60) *
                              HOUR_HEIGHT +
                            1,
                          height: Math.max(
                            SNAP_PX - 2,
                            ((minutesFromTime(previewBlock.end_time) -
                              minutesFromTime(previewBlock.start_time)) /
                              60) *
                              HOUR_HEIGHT -
                              2,
                          ),
                          backgroundColor: withAlpha(
                            groupColor(previewBlock.group_name),
                            0.3,
                          ),
                          borderColor: groupColor(previewBlock.group_name),
                        }}
                      >
                        <p className="truncate font-semibold">
                          {previewBlock.title}
                        </p>
                        <p className="truncate font-mono text-[9px] tabular-nums text-fg/80">
                          {formatRangeWithDuration(
                            previewBlock.start_time,
                            previewBlock.end_time,
                          )}
                        </p>
                      </div>
                    )}

                    {draft && draft.date === date && (
                      <div
                        className="pointer-events-none absolute inset-x-1 z-40 overflow-hidden rounded-md border border-dashed border-blue/80 bg-blue/20 px-1.5 py-1 text-[10px] text-blue shadow-lg"
                        style={{
                          top:
                            (minutesFromTime(draft.start_time) / 60) *
                              HOUR_HEIGHT +
                            1,
                          height: Math.max(
                            SNAP_PX - 2,
                            ((minutesFromTime(draft.end_time) -
                              minutesFromTime(draft.start_time)) /
                              60) *
                              HOUR_HEIGHT -
                              2,
                          ),
                        }}
                      >
                        <p className="truncate font-semibold">{draft.title}</p>
                        <p className="truncate font-mono text-[9px] tabular-nums">
                          {draft.start_time} - {draft.end_time}
                        </p>
                      </div>
                    )}

                  </div>
                )
              })}
            </div>
          </div>
        </div>
      </div>

      {editor && (
        <TaskPopover
          key={editorKey}
          initial={editor.kind === 'edit' ? editor.block : null}
          draft={editor.kind === 'create' ? editor.draft : editor.block}
          groups={groups}
          anchor={editor.anchor}
          onSave={saveTask}
          onDelete={editor.kind === 'edit' ? deleteTask : undefined}
          onCancel={closeEditor}
        />
      )}

      {timerEditor && (
        <TimerPopover
          key={timerEditor.timer?.id ?? 'new-timer'}
          initial={timerEditor.timer}
          anchor={timerEditor.anchor}
          onSave={saveTimer}
          onCancel={() => setTimerEditor(null)}
        />
      )}

      {context && (
        <CalendarContextMenu
          x={context.x}
          y={context.y}
          schemas={schemas}
          onNewTask={() => {
            openCreateAt(
              context.date,
              minutesFromTime(context.startTime),
              { x: context.x, y: context.y },
            )
            setContext(null)
          }}
          onApplySchema={(schema) => void applySchema(schema)}
          onDeleteSchema={(schemaId) => void deleteSchema(schemaId)}
          onSaveWeek={() => {
            setContext(null)
            setSchemaModalOpen(true)
          }}
          onClose={() => setContext(null)}
        />
      )}

      {schemaModalOpen && (
        <TaskSchemaModal
          weekStart={weekStart}
          blocks={blocks}
          groups={groups}
          onSave={saveSchema}
          onClose={() => setSchemaModalOpen(false)}
        />
      )}

      {notice && (
        <div className="fixed right-4 bottom-4 z-[80] max-w-sm rounded-lg border border-red/50 bg-panel px-4 py-3 text-sm text-red shadow-xl">
          {notice}
        </div>
      )}
    </>
  )
}
