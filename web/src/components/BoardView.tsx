import { useMemo, useState } from 'react'
import { formatDuration, groupColor } from '../lib/format'
import type { Board, Group } from '../types'
import { Card } from './TrackingCard'

interface Props {
  board: Board | null
}

export function BoardView({ board }: Props) {
  const [showDone, setShowDone] = useState(false)

  const columns = useMemo(() => {
    if (!board) return []
    return board.groups
      .filter((g) => g.name.toLowerCase() !== 'done')
      .map((g: Group) => ({
        group: g,
        tasks: board.tasks.filter((t) => t.group_id === g.id && !t.is_done),
      }))
      .filter((col) => col.tasks.length > 0)
  }, [board])

  const doneTasks = useMemo(() => {
    if (!board) return []
    return board.tasks.filter((t) => t.is_done)
  }, [board])

  if (!board) return <Card><div className="h-24 animate-pulse" /></Card>

  return (
    <Card>
      <h2 className="mb-3 text-xs font-semibold tracking-widest text-dim uppercase">
        Board
      </h2>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {columns.map(({ group, tasks }) => (
          <div key={group.id} className="rounded-lg border border-line bg-bg-deep/60 p-3">
            <div className="mb-2 flex items-center gap-2">
              <span
                className="h-2 w-2 rounded-full"
                style={{ backgroundColor: groupColor(group.name) }}
              />
              <span className="truncate text-sm font-semibold">{group.name}</span>
              <span className="ml-auto text-xs text-dim">{tasks.length}</span>
            </div>
            <ul className="max-h-72 space-y-1.5 overflow-y-auto pr-1">
              {tasks.map((t) => (
                <li
                  key={t.id}
                  title={t.description}
                  className="rounded-md border border-line/60 bg-panel px-2.5 py-1.5 transition-colors hover:border-dim/50"
                >
                  <p className="line-clamp-2 text-xs leading-snug text-fg/90">
                    {t.description}
                  </p>
                  {(t.today_seconds > 0 || t.total_seconds > 0) && (
                    <p className="mt-1 flex gap-2 font-mono text-[10px] tabular-nums">
                      {t.today_seconds > 0 && (
                        <span className="text-cyan">{formatDuration(t.today_seconds)} today</span>
                      )}
                      {t.total_seconds > 0 && (
                        <span className="text-dim">Σ {formatDuration(t.total_seconds)}</span>
                      )}
                    </p>
                  )}
                </li>
              ))}
            </ul>
          </div>
        ))}

        {/* done column */}
        <div className="rounded-lg border border-line bg-bg-deep/40 p-3">
          <button
            type="button"
            onClick={() => setShowDone((v) => !v)}
            className="flex w-full items-center gap-2 text-left"
          >
            <span className="text-sm font-semibold text-green">✓ done</span>
            <span className="ml-auto text-xs text-dim">{doneTasks.length}</span>
            <span className="text-xs text-dim">{showDone ? '▾' : '▸'}</span>
          </button>
          {showDone && (
            <ul className="mt-2 max-h-72 space-y-1 overflow-y-auto pr-1">
              {doneTasks.map((t) => (
                <li key={t.id} title={t.description} className="px-1 py-0.5">
                  <p className="line-clamp-1 text-xs text-dim line-through">
                    {t.description}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </Card>
  )
}
