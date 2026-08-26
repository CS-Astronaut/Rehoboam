import { useMemo, useState } from 'react'
import { dayKeyOf, dayLabel, formatDuration, formatTime, groupColor } from '../lib/format'
import type { Board, BoardTask } from '../types'
import { Card } from './TrackingCard'

const RANGES = [7, 30, 0] as const // 0 = all time
const PAGE = 100

interface Props {
  board: Board | null
}

interface Bucket {
  key: string
  items: BoardTask[]
}

export function CompletedTimeline({ board }: Props) {
  const [query, setQuery] = useState('')
  const [groupFilter, setGroupFilter] = useState<number | null>(null)
  const [days, setDays] = useState<(typeof RANGES)[number]>(30)
  const [limit, setLimit] = useState(PAGE)

  const nameById = useMemo(() => {
    const m = new Map<number, string>()
    for (const g of board?.groups ?? []) m.set(g.id, g.name)
    return m
  }, [board])

  /** groups that actually have completed tasks (for filter chips) */
  const doneGroupIds = useMemo(() => {
    if (!board) return []
    return [...new Set(board.tasks.filter((t) => t.is_done).map((t) => t.group_id))]
  }, [board])

  const filtered = useMemo(() => {
    if (!board) return []
    const q = query.trim().toLowerCase()
    const minDate =
      days > 0
        ? (() => {
            const d = new Date()
            d.setDate(d.getDate() - (days - 1))
            d.setHours(0, 0, 0, 0)
            return d.getTime()
          })()
        : 0

    return board.tasks
      .filter((t) => t.is_done)
      .filter((t) => groupFilter === null || t.group_id === groupFilter)
      .filter((t) => !q || t.description.toLowerCase().includes(q))
      .filter((t) => {
        const ts = new Date(t.updated_at.replace(' ', 'T') + 'Z').getTime()
        return ts >= minDate
      })
      .sort((a, b) => b.updated_at.localeCompare(a.updated_at) || b.id - a.id)
  }, [board, query, groupFilter, days])

  const visible = useMemo(() => filtered.slice(0, limit), [filtered, limit])

  const buckets = useMemo(() => {
    const map = new Map<string, Bucket>()
    for (const t of visible) {
      const key = dayKeyOf(t.updated_at)
      const bucket = map.get(key) ?? { key, items: [] }
      bucket.items.push(t)
      map.set(key, bucket)
    }
    return [...map.values()]
  }, [visible])

  return (
    <Card>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <h2 className="shrink-0 text-xs font-semibold tracking-widest text-dim uppercase">
          Completed
          <span className="ml-2 font-mono text-[10px] normal-case tracking-normal">
            {filtered.length}
          </span>
        </h2>

        <div className="flex gap-1">
          {RANGES.map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => setDays(r)}
              className={`rounded px-2 py-0.5 text-xs transition-colors ${
                days === r
                  ? 'bg-green/15 font-semibold text-green'
                  : 'text-dim hover:text-fg'
              }`}
            >
              {r === 0 ? 'all' : `${r}d`}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-1">
          <FilterChip
            label="All"
            active={groupFilter === null}
            onClick={() => setGroupFilter(null)}
          />
          {doneGroupIds.map((gid) => (
            <FilterChip
              key={gid}
              label={nameById.get(gid) ?? '?'}
              color={groupColor(nameById.get(gid) ?? '')}
              active={groupFilter === gid}
              onClick={() => setGroupFilter((cur) => (cur === gid ? null : gid))}
            />
          ))}
        </div>

        <input
          value={query}
          onChange={(e) => {
            setQuery(e.target.value)
            setLimit(PAGE)
          }}
          placeholder="Search completed…"
          className="ml-auto w-48 rounded-md border border-line bg-bg-deep px-2 py-1 text-sm outline-none placeholder:text-dim focus:border-blue"
        />
      </div>

      {!board ? (
        <div className="mt-3 h-24 animate-pulse" />
      ) : buckets.length === 0 ? (
        <p className="mt-6 mb-2 text-center text-sm text-dim">
          {board.tasks.some((t) => t.is_done)
            ? 'No completed tasks match your filters'
            : 'Nothing completed yet'}
        </p>
      ) : (
        <div className="mt-3 space-y-4">
          {buckets.map((bucket) => (
            <section key={bucket.key}>
              <h3 className="mb-1.5 border-b border-line/60 pb-1 text-[11px] font-semibold tracking-wider text-dim uppercase">
                {dayLabel(bucket.key)}
                <span className="ml-2 font-mono text-[10px] normal-case tracking-normal opacity-70">
                  {bucket.items.length}
                </span>
              </h3>
              <ul>
                {bucket.items.map((t) => {
                  const groupName = nameById.get(t.group_id) ?? '?'
                  return (
                    <li
                      key={t.id}
                      title={`${t.description}\n#id ${t.id}`}
                      className="flex items-baseline gap-2 rounded-md px-2 py-1.5 hover:bg-panel-hover/50"
                    >
                      <span className="shrink-0 text-xs font-bold text-green">✓</span>
                      <span className="min-w-0 truncate text-sm text-fg/90 line-through decoration-dim/50">
                        {t.description}
                      </span>
                      <span
                        className="shrink-0 rounded px-1 py-px text-[10px] font-medium text-bg-deep"
                        style={{ backgroundColor: groupColor(groupName) }}
                      >
                        {groupName}
                      </span>
                      {t.total_seconds > 0 && (
                        <span className="shrink-0 font-mono text-xs tabular-nums text-cyan">
                          Σ {formatDuration(t.total_seconds)}
                        </span>
                      )}
                      <span className="ml-auto shrink-0 font-mono text-[11px] tabular-nums text-dim">
                        {formatTime(t.updated_at)}
                      </span>
                    </li>
                  )
                })}
              </ul>
            </section>
          ))}

          {filtered.length > limit && (
            <button
              type="button"
              onClick={() => setLimit((n) => n + PAGE)}
              className="w-full rounded-md border border-line py-1.5 text-xs text-dim transition-colors hover:border-blue/60 hover:text-blue"
            >
              load more ({filtered.length - limit} remaining)
            </button>
          )}
        </div>
      )}
    </Card>
  )
}

function FilterChip({
  label,
  color,
  active,
  onClick,
}: {
  label: string
  color?: string
  active: boolean
  onClick: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs transition-all ${
        active
          ? 'border-line bg-panel-hover/60 text-fg'
          : 'border-line/50 bg-transparent text-dim opacity-60 hover:opacity-90'
      }`}
    >
      {color && (
        <span
          className="h-2 w-2 rounded-full"
          style={{ backgroundColor: color, opacity: active ? 1 : 0.35 }}
        />
      )}
      {label}
    </button>
  )
}
