import { useState } from 'react'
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

export function TimerRing({ timer, now, onEdit, onDelete }: Props) {
  const [hovered, setHovered] = useState(false)
  const [pinned, setPinned] = useState(false)
  const open = hovered || pinned
  const ratio = countdownRatio(timer.created_at, timer.target_at, now)
  const note = countdownNote(timer.title, timer.target_at, now)
  const offset = CIRCUMFERENCE * (1 - ratio)
  const target = new Date(timer.target_at)

  return (
    <div
      className="relative shrink-0"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      <button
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

      {open && (
        <div
          className={`absolute top-full left-1/2 z-50 mt-2 w-60 -translate-x-1/2 rounded-xl border bg-panel p-3 text-xs shadow-2xl ${
            note.expired ? 'border-red/50' : 'border-line'
          }`}
          onMouseEnter={() => setHovered(true)}
        >
          <div
            className={`absolute -top-1.5 left-1/2 h-3 w-3 -translate-x-1/2 rotate-45 border-t border-l bg-panel ${
              note.expired ? 'border-red/50' : 'border-line'
            }`}
          />
          <p className={`font-semibold ${note.expired ? 'text-red' : 'text-fg'}`}>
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
                onDelete(timer.id)
              }}
              className="rounded-md border border-red/40 px-2 py-0.5 text-[10px] text-red transition-colors hover:bg-red/10"
            >
              Delete
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
