import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import { createPortal } from 'react-dom'
import {
  countdownCompact,
  countdownNote,
  countdownRatio,
  type FloatingPoint,
} from '../../lib/calendar'
import type { CalendarTimer } from '../../types'

interface Props {
  timer: CalendarTimer
  now: number
  onEdit: (timer: CalendarTimer, anchor: FloatingPoint) => void
  onDelete: (timerId: string) => void
}

const VIEW_SIZE = 34
const CENTER = VIEW_SIZE / 2
const RADIUS = 14
const STROKE_WIDTH = 2.6
const CIRCUMFERENCE = 2 * Math.PI * RADIUS
const NOTE_GAP = 8
const NOTE_MARGIN = 8

export function TimerRing({ timer, now, onEdit, onDelete }: Props) {
  const [hovered, setHovered] = useState(false)
  const [pinned, setPinned] = useState(false)
  const [notePosition, setNotePosition] = useState<{
    left: number
    top: number
  } | null>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const noteRef = useRef<HTMLDivElement>(null)
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const open = hovered || pinned
  const ratio = countdownRatio(timer.created_at, timer.target_at, now)
  const compact = countdownCompact(timer.target_at, now)
  const note = countdownNote(timer.title, timer.target_at, now)
  const offset = CIRCUMFERENCE * (1 - ratio)
  const target = new Date(timer.target_at)
  const formattedTarget = target.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })

  const cancelClose = useCallback(() => {
    if (closeTimer.current) {
      clearTimeout(closeTimer.current)
      closeTimer.current = null
    }
  }, [])

  const scheduleClose = useCallback(() => {
    cancelClose()
    closeTimer.current = setTimeout(() => setHovered(false), 140)
  }, [cancelClose])

  useEffect(
    () => () => {
      cancelClose()
    },
    [cancelClose],
  )

  useEffect(() => {
    if (!pinned) return
    const onDown = (event: MouseEvent) => {
      const targetNode = event.target as Node
      if (
        buttonRef.current?.contains(targetNode) ||
        noteRef.current?.contains(targetNode)
      ) {
        return
      }
      setPinned(false)
      setHovered(false)
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setPinned(false)
        setHovered(false)
      }
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [pinned])

  useLayoutEffect(() => {
    if (!open) return

    const update = () => {
      const ring = buttonRef.current
      const card = noteRef.current
      if (!ring || !card) return
      const ringRect = ring.getBoundingClientRect()
      const width = card.offsetWidth
      const height = card.offsetHeight

      let left = ringRect.left + ringRect.width / 2 - width / 2
      left = Math.max(
        NOTE_MARGIN,
        Math.min(left, window.innerWidth - width - NOTE_MARGIN),
      )

      let top = ringRect.bottom + NOTE_GAP
      if (top + height > window.innerHeight - NOTE_MARGIN) {
        top = ringRect.top - height - NOTE_GAP
      }
      top = Math.max(
        NOTE_MARGIN,
        Math.min(top, window.innerHeight - height - NOTE_MARGIN),
      )

      setNotePosition((current) =>
        current && current.left === left && current.top === top
          ? current
          : { left, top },
      )
    }

    update()
    window.addEventListener('resize', update)
    window.addEventListener('scroll', update, true)
    return () => {
      window.removeEventListener('resize', update)
      window.removeEventListener('scroll', update, true)
    }
  }, [open])

  return (
    <div
      className="relative shrink-0"
      onMouseEnter={() => {
        cancelClose()
        setHovered(true)
      }}
      onMouseLeave={scheduleClose}
    >
      <button
        ref={buttonRef}
        type="button"
        title={open ? undefined : timer.title}
        aria-label={`${timer.title} (${compact})`}
        onClick={() => setPinned((value) => !value)}
        className="relative flex h-[34px] w-[34px] items-center justify-center rounded-full transition-transform hover:scale-105 focus:outline-none"
      >
        <svg
          width={VIEW_SIZE}
          height={VIEW_SIZE}
          viewBox={`0 0 ${VIEW_SIZE} ${VIEW_SIZE}`}
          className="-rotate-90"
          aria-hidden="true"
        >
          <circle
            cx={CENTER}
            cy={CENTER}
            r={RADIUS}
            fill="none"
            stroke={note.expired ? '#f7768e' : timer.color}
            strokeOpacity={0.2}
            strokeWidth={STROKE_WIDTH}
          />
          {ratio > 0 && (
            <circle
              cx={CENTER}
              cy={CENTER}
              r={RADIUS}
              fill="none"
              stroke={timer.color}
              strokeWidth={STROKE_WIDTH}
              strokeLinecap="round"
              strokeDasharray={CIRCUMFERENCE}
              strokeDashoffset={offset}
              className="transition-[stroke-dashoffset] duration-700"
            />
          )}
        </svg>
        <span
          className={`pointer-events-none absolute font-mono text-[9.5px] leading-none font-semibold tracking-tight tabular-nums ${
            note.expired ? 'text-red' : 'text-fg'
          }`}
        >
          {compact}
        </span>
      </button>

      {open &&
        createPortal(
          <div
            ref={noteRef}
            style={{
              left: notePosition?.left ?? 0,
              top: notePosition?.top ?? 0,
              width: 'min(16rem, calc(100vw - 1rem))',
              visibility: notePosition ? 'visible' : 'hidden',
            }}
            onMouseEnter={() => {
              cancelClose()
              setHovered(true)
            }}
            onMouseLeave={scheduleClose}
            className={`fixed z-[75] rounded-xl border bg-panel p-3 text-xs shadow-2xl ${
              note.expired ? 'border-red/50' : 'border-line'
            }`}
          >
            <p
              className={`truncate font-semibold ${note.expired ? 'text-red' : 'text-fg'}`}
            >
              {timer.title}
            </p>
            <p className="mt-1 text-[11px] text-dim">
              <span className={note.expired ? 'text-red/90' : ''}>
                {note.primary}
              </span>
              {' · '}
              {formattedTarget}
            </p>
            <div className="mt-2 flex items-center gap-2 border-t border-line/70 pt-2">
              <button
                type="button"
                onClick={(event) => {
                  setPinned(false)
                  setHovered(false)
                  const rect = event.currentTarget.getBoundingClientRect()
                  onEdit(timer, { x: rect.right, y: rect.bottom })
                }}
                className="rounded-md border border-line px-2 py-0.5 text-[10px] text-dim transition-colors hover:border-blue/60 hover:text-blue"
              >
                Edit
              </button>
              <button
                type="button"
                onClick={() => {
                  setPinned(false)
                  setHovered(false)
                  onDelete(timer.id)
                }}
                className="rounded-md border border-red/40 px-2 py-0.5 text-[10px] text-red transition-colors hover:bg-red/10"
              >
                Delete
              </button>
            </div>
          </div>,
          document.body,
        )}
    </div>
  )
}
