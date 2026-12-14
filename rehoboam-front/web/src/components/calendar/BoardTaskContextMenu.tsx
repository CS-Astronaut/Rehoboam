import { useEffect, useRef } from 'react'
import { floatingPlacement } from '../../lib/calendar'
import type { BoardTask } from '../../types'

interface Props {
  task: BoardTask
  x: number
  y: number
  onAddToCalendar: () => void
  onClose: () => void
}

export function BoardTaskContextMenu({
  task,
  x,
  y,
  onAddToCalendar,
  onClose,
}: Props) {
  const rootRef = useRef<HTMLDivElement>(null)
  const placement = floatingPlacement({ x, y }, 240, 92, 4)

  useEffect(() => {
    const onDown = (event: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        onClose()
      }
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [onClose])

  return (
    <div
      ref={rootRef}
      style={{ left: placement.left, top: placement.top }}
      className="fixed z-[65] w-60 rounded-lg border border-line bg-panel py-1 text-xs shadow-2xl"
    >
      <p className="truncate border-b border-line/60 px-3 py-1.5 text-[10px] text-dim">
        #{task.id} · {task.description}
      </p>
      <button
        type="button"
        onClick={() => {
          onAddToCalendar()
          onClose()
        }}
        className="flex w-full items-center gap-2 px-3 py-2 text-left text-fg/90 transition-colors hover:bg-panel-hover"
      >
        <span className="text-cyan">▦</span>
        Add to Calendar…
      </button>
    </div>
  )
}
