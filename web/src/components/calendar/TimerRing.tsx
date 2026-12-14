import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import { createPortal } from 'react-dom'
import {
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

const RADIUS = 18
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
  const note = countdownNote(timer.title, timer.target_at, now)
  const offset = CIRCUMFERENCE * (1 - ratio)
  const target = new Date(timer.target_at)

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
        title={timer.title}
        aria-label={`${timer.title} countdown`}
        onClick={() => setPinned((value) => !value)}
        className="relative flex h-12 w-12 items-center justify-center rounded-full transition-transform hover:scale-105 focus:outline-none"
      >
        <svg width="48" height="48" viewBox="0 0 46 46" className="-rotate-90">
          <circle
            cx="23"
            cy="23"
            r={RADIUS}
            fill="none"
            stroke="#2f334d"
            strokeWidth="4"
          />
          <circle
            cx="23"
            cy="23"
            r={RADIUS}
            fill="none"
            stroke={timer.color}
            strokeWidth="4"
            strokeLinecap="round"
            strokeDasharray={CIRCUMFERENCE}
            strokeDashoffset={offset}
            className="transition-[stroke-dashoffset] duration-700"
          />
        </svg>
        <span
          className="absolute h-1.5 w-1.5 rounded-full"
          style={{ backgroundColor: timer.color }}
        />
      </button>

      {open &&
        createPortal(
          <div
            ref={noteRef}
            style={{
              left: notePosition?.left ?? 0,
              top: notePosition?.top ?? 0,
              width: 'min(15rem, calc(100vw - 1rem))',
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
              className={`font-semibold ${note.expired ? 'text-red' : 'text-fg'}`}
            >
              {note.primary}
            </p>
            <p className="mt-1 text-[10px] text-dim">
              {target.toLocaleString(undefined, {
                month: 'short',
                day: 'numeric',
                hour: '2-digit',
                minute: '2-digit',
              })}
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
