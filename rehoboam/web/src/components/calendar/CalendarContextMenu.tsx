import { useEffect, useRef, useState } from 'react'
import { floatingPlacement } from '../../lib/calendar'
import type { CalendarSchema } from '../../types'

interface Props {
  x: number
  y: number
  onNewTask: () => void
  schemas: CalendarSchema[]
  onApplySchema: (schema: CalendarSchema) => void
  onDeleteSchema: (schemaId: string) => void
  onSaveWeek: () => void
  onClose: () => void
}

export function CalendarContextMenu({
  x,
  y,
  onNewTask,
  schemas,
  onApplySchema,
  onDeleteSchema,
  onSaveWeek,
  onClose,
}: Props) {
  const rootRef = useRef<HTMLDivElement>(null)
  const [schemasOpen, setSchemasOpen] = useState(false)
  const placement = floatingPlacement({ x, y }, 240, 220, 4)
  const openLeft = x > window.innerWidth / 2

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
      <button
        type="button"
        onClick={onNewTask}
        className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-fg/90 transition-colors hover:bg-panel-hover"
      >
        <span className="text-blue">+</span>
        New Task Block Here
      </button>

      <div className="relative">
        <button
          type="button"
          onClick={() => setSchemasOpen((value) => !value)}
          className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-fg/90 transition-colors hover:bg-panel-hover"
        >
          <span className="text-cyan">▸</span>
          Add Task Schema
          <span className="ml-auto text-[10px] text-dim">
            {schemas.length}
          </span>
        </button>

        {schemasOpen && (
          <div
            className={`no-scrollbar absolute top-0 z-10 max-h-60 w-56 overflow-y-auto rounded-lg border border-line bg-panel py-1 shadow-2xl ${
              openLeft ? 'right-full mr-1' : 'left-full ml-1'
            }`}
          >
            {schemas.length === 0 && (
              <p className="px-3 py-2 text-[10px] text-dim">
                No schemas saved yet.
              </p>
            )}
            {schemas.map((schema) => (
              <div
                key={schema.id}
                className="flex items-center gap-1 px-1 transition-colors hover:bg-panel-hover"
              >
                <button
                  type="button"
                  onClick={() => onApplySchema(schema)}
                  className="min-w-0 flex-1 truncate px-2 py-1.5 text-left text-fg/90"
                  title={`Apply ${schema.name}`}
                >
                  {schema.name}
                  <span className="ml-1 text-[9px] text-dim">
                    {schema.items.length}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => onDeleteSchema(schema.id)}
                  title="delete schema"
                  className="shrink-0 rounded px-1.5 py-0.5 text-[11px] text-dim transition-colors hover:bg-red/10 hover:text-red"
                >
                  ×
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      <button
        type="button"
        onClick={onSaveWeek}
        className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-fg/90 transition-colors hover:bg-panel-hover"
      >
        <span className="text-yellow">⌘</span>
        Save Week as Task Schema…
      </button>
    </div>
  )
}
