import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { api } from '../api'
import { usePolling } from '../hooks/usePolling'
import { useWeekArrowNavigation } from '../hooks/useWeekArrowNavigation'
import {
  CALENDAR_GRID_COLS,
  CALENDAR_GUTTER_PX,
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
  CalendarDayNote,
  CalendarDayNoteColor,
  CalendarSchema,
} from '../types'
import { CalendarContextMenu } from '../components/calendar/CalendarContextMenu'
import { DayNotePopover } from '../components/calendar/DayNotePopover'
import {
  TaskPopover,
  type TaskDraft,
  type TaskSaveValues,
} from '../components/calendar/TaskPopover'
import { TaskSchemaModal } from '../components/calendar/TaskSchemaModal'
import {
  WeekDaysHeader,
  WeekHeader,
} from '../components/calendar/WeekHeader'

const CALENDAR_MS = 20000
const BOARD_MS = 20000
const GUTTER_PX = CALENDAR_GUTTER_PX

type EditorState =
  | { kind: 'create'; draft: TaskDraft; anchor: FloatingPoint }
  | { kind: 'edit'; block: CalendarBlock; anchor: FloatingPoint }

type NoteEditorState =
  | { kind: 'create'; date: string; anchor: FloatingPoint }
  | { kind: 'edit'; note: CalendarDayNote; anchor: FloatingPoint }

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
  const [dayNotes, setDayNotes] = useState<CalendarDayNote[]>([])
  const [schemas, setSchemas] = useState<CalendarSchema[]>([])

  const [editor, setEditor] = useState<EditorState | null>(null)
  const [noteEditor, setNoteEditor] = useState<NoteEditorState | null>(null)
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
    setDayNotes(calendar.data.day_notes ?? [])
    setSchemas(calendar.data.schemas)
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
    scroll.scrollTop = 8 * HOUR_HEIGHT - 12
  }, [])

  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(null), 4500)
    return () => clearTimeout(timer)
  }, [notice])

  const isArrowNavBlocked = useCallback(
    () =>
      editor !== null ||
      noteEditor !== null ||
      context !== null ||
      schemaModalOpen ||
      createDragRef.current !== null ||
      moveDragRef.current !== null ||
      resizeDragRef.current !== null,
    [editor, noteEditor, context, schemaModalOpen],
  )
  const stepPrevWeek = useCallback(() => setWeekStart((c) => shiftDayKey(c, -7)), [])
  const stepNextWeek = useCallback(() => setWeekStart((c) => shiftDayKey(c, 7)), [])
  useWeekArrowNavigation({
    disabled: isArrowNavBlocked,
    onPrev: stepPrevWeek,
    onNext: stepNextWeek,
  })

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

  const saveDayNote = async (values: {
    text: string
    color: CalendarDayNoteColor
  }) => {
    if (!noteEditor) return
    try {
      if (noteEditor.kind === 'edit') {
        const response = await api.updateCalendarNote(noteEditor.note.id, {
          text: values.text,
          color: values.color,
        })
        setDayNotes((current) =>
          current.map((item) =>
            item.id === response.note.id ? response.note : item,
          ),
        )
      } else {
        const response = await api.createCalendarNote({
          date: noteEditor.date,
          text: values.text,
          color: values.color,
        })
        if (weekDateList.includes(response.note.date)) {
          setDayNotes((current) => [...current, response.note])
        }
      }
      setNoteEditor(null)
      calendar.refresh()
    } catch (error) {
      setNotice(errorText(error, 'note save failed'))
    }
  }

  const deleteDayNote = async () => {
    if (noteEditor?.kind !== 'edit') return
    const id = noteEditor.note.id
    try {
      await api.deleteCalendarNote(id)
      setDayNotes((current) => current.filter((item) => item.id !== id))
      setNoteEditor(null)
      calendar.refresh()
    } catch (error) {
      setNotice(errorText(error, 'note delete failed'))
    }
  }

  const dayNotesByDate = useMemo(() => {
    const map = new Map<string, CalendarDayNote[]>()
    for (const note of dayNotes) {
      const existing = map.get(note.date)
      if (existing) existing.push(note)
      else map.set(note.date, [note])
    }
    return map
  }, [dayNotes])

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
      <div className="flex h-full w-full flex-col overflow-hidden bg-bg">
        <WeekHeader
          weekStart={weekStart}
          schemas={schemas}
          onPrev={() => setWeekStart((current) => shiftDayKey(current, -7))}
          onNext={() => setWeekStart((current) => shiftDayKey(current, 7))}
          onToday={() => setWeekStart(weekStartOf(new Date()))}
          onApplySchema={(schema) => void applySchema(schema)}
          onDeleteSchema={(schemaId) => void deleteSchema(schemaId)}
          onSaveSchema={() => setSchemaModalOpen(true)}
        />

        <div
          ref={scrollRef}
          className="scrollbar-stable min-h-0 flex-1 overflow-y-auto"
        >
          <WeekDaysHeader
            weekStart={weekStart}
            dayNotesByDate={dayNotesByDate}
            isPopoverOpen={noteEditor !== null}
            onAddNote={(date, anchor) =>
              setNoteEditor({ kind: 'create', date, anchor })
            }
            onEditNote={(note, anchor) =>
              setNoteEditor({ kind: 'edit', note, anchor })
            }
          />

          <div
            className="relative z-0"
            style={{ height: (DAY_MINUTES / 60) * HOUR_HEIGHT }}
          >
            <div
              ref={gridRef}
              onContextMenu={handleContextMenu}
              className={`absolute inset-0 grid ${CALENDAR_GRID_COLS}`}
            >
              <div className="relative border-r border-line/70">
                {Array.from({ length: 24 }, (_, hour) => (
                  <span
                    key={hour}
                    className={`absolute right-2 text-[10px] leading-none tabular-nums text-dim ${
                      hour === 0 ? 'top-0.5' : '-translate-y-1/2'
                    }`}
                    style={hour === 0 ? undefined : { top: hour * HOUR_HEIGHT }}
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
                    className={`relative border-x border-b border-line/70 ${
                      isToday ? 'bg-blue/[0.025]' : ''
                    }`}
                  >
                    {HALF_HOURS.filter((half) => half > 0).map((half) => (
                      <div
                        key={half}
                        className={`pointer-events-none absolute right-0 left-0 ${
                          half % 2 === 0
                            ? 'border-t border-line/70'
                            : 'border-t border-dashed border-line/40'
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
                      const done = block.is_done === true
                      return (
                        <div
                          key={block.id}
                          title={`${block.title}${block.notes ? `\n${block.notes}` : ''}${done ? '\n✓ done' : ''}`}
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
                              <span
                                className={`font-semibold ${
                                  done
                                    ? 'text-dim line-through decoration-dim/60'
                                    : ''
                                }`}
                              >
                                {block.title}
                              </span>
                            </p>
                            <p className="truncate font-mono text-[9px] tabular-nums text-fg/80">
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
                        <p
                          className={`truncate font-semibold ${
                            previewBlock.is_done
                              ? 'text-dim line-through decoration-dim/60'
                              : ''
                          }`}
                        >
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

      {noteEditor && (
        <DayNotePopover
          key={
            noteEditor.kind === 'edit'
              ? `edit-${noteEditor.note.id}`
              : `create-${noteEditor.date}`
          }
          mode={noteEditor.kind}
          date={noteEditor.kind === 'edit' ? noteEditor.note.date : noteEditor.date}
          initial={noteEditor.kind === 'edit' ? noteEditor.note : null}
          anchor={noteEditor.anchor}
          onSave={saveDayNote}
          onDelete={noteEditor.kind === 'edit' ? deleteDayNote : undefined}
          onCancel={() => setNoteEditor(null)}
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
