import { useMemo, useState } from 'react'
import { formatDateTime, formatDuration, groupColor } from '../lib/format'
import type { Board, Summary } from '../types'
import { Card } from './TrackingCard'

interface Props {
  board: Board | null
  summary: Summary | null
}

type SortKey = 'total' | 'today' | 'updated'

export function TaskTable({ board, summary }: Props) {
  const [query, setQuery] = useState('')
  const [sortKey, setSortKey] = useState<SortKey>('total')

  const nameById = useMemo(() => {
    const m = new Map<number, string>()
    for (const g of board?.groups ?? []) m.set(g.id, g.name)
    return m
  }, [board])

  const rows = useMemo(() => {
    if (!board) return []
    const intervalsByTask = new Map<number, number>()
    for (const s of summary?.tasks ?? []) intervalsByTask.set(s.id, s.intervals)

    const q = query.trim().toLowerCase()
    return board.tasks
      .map((t) => ({ ...t, intervals: intervalsByTask.get(t.id) ?? 0 }))
      .filter((t) => !q || t.description.toLowerCase().includes(q))
      .sort((a, b) => {
        if (a.is_done !== b.is_done) return a.is_done - b.is_done
        if (sortKey === 'today') return b.today_seconds - a.today_seconds
        if (sortKey === 'updated') return b.updated_at.localeCompare(a.updated_at)
        return b.total_seconds - a.total_seconds
      })
      .slice(0, 100)
  }, [board, summary, query, sortKey])

  return (
    <Card>
      <div className="flex items-center justify-between gap-4">
        <h2 className="shrink-0 text-xs font-semibold tracking-widest text-dim uppercase">
          Tasks with tracked time
        </h2>
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Filter…"
          className="w-48 rounded-md border border-line bg-bg-deep px-2 py-1 text-sm outline-none placeholder:text-dim focus:border-blue"
        />
      </div>

      {!board ? (
        <div className="mt-3 h-24 animate-pulse" />
      ) : (
        <div className="mt-3 max-h-[420px] overflow-auto rounded-lg border border-line">
          <table className="w-full min-w-[640px] border-collapse text-sm">
            <thead className="sticky top-0 z-10 bg-panel">
              <tr className="text-left text-[11px] tracking-wider text-dim uppercase">
                <th className="px-3 py-2 font-semibold">Task</th>
                <th className="px-3 py-2 font-semibold">Group</th>
                <SortHeader label="Today" active={sortKey === 'today'} onClick={() => setSortKey('today')} />
                <SortHeader label="Total" active={sortKey === 'total'} onClick={() => setSortKey('total')} />
                <th className="px-3 py-2 text-right font-semibold">Int.</th>
                <SortHeader label="Updated" active={sortKey === 'updated'} onClick={() => setSortKey('updated')} align="right" />
              </tr>
            </thead>
            <tbody>
              {rows.map((t) => {
                const groupName = nameById.get(t.group_id) ?? '?'
                return (
                  <tr
                    key={t.id}
                    className={`border-t border-line/60 hover:bg-panel-hover/60 ${
                      t.is_done ? 'opacity-50' : ''
                    }`}
                  >
                    <td className="max-w-0 truncate px-3 py-1.5" title={t.description}>
                      <span className={t.is_done ? 'line-through' : ''}>{t.description}</span>
                      <span className="ml-2 text-[10px] text-dim">#{t.id}</span>
                    </td>
                    <td className="px-3 py-1.5">
                      <span
                        className="inline-block rounded px-1.5 py-px text-[10px] font-medium text-bg-deep"
                        style={{ backgroundColor: groupColor(groupName) }}
                      >
                        {groupName}
                      </span>
                    </td>
                    <td className="px-3 py-1.5 font-mono text-xs tabular-nums text-cyan">
                      {t.today_seconds > 0 ? formatDuration(t.today_seconds) : ''}
                    </td>
                    <td className="px-3 py-1.5 font-mono text-xs tabular-nums text-fg">
                      {t.total_seconds > 0 ? formatDuration(t.total_seconds) : ''}
                    </td>
                    <td className="px-3 py-1.5 text-right font-mono text-xs tabular-nums text-dim">
                      {t.intervals || ''}
                    </td>
                    <td className="px-3 py-1.5 text-right text-xs whitespace-nowrap text-dim">
                      {formatDateTime(t.updated_at)}
                    </td>
                  </tr>
                )
              })}
              {rows.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-3 py-6 text-center text-dim">
                    No matching tasks
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {summary && summary.unmatched_seconds > 0 && (
        <p className="mt-2 text-xs text-yellow/80">
          ⚠ {formatDuration(summary.unmatched_seconds)} of unmatched intervals in the
          selected range are not attributed to any task.
        </p>
      )}
    </Card>
  )
}

function SortHeader({
  label,
  active,
  onClick,
  align = 'left',
}: {
  label: string
  active: boolean
  onClick: () => void
  align?: 'left' | 'right'
}) {
  return (
    <th
      className={`cursor-pointer px-3 py-2 font-semibold select-none ${
        active ? 'text-blue' : ''
      } ${align === 'right' ? 'text-right' : ''}`}
      onClick={onClick}
    >
      {label}
      {active && ' ↓'}
    </th>
  )
}
