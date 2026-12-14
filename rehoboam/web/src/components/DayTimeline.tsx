import { useMemo, useState, useCallback } from 'react'
import { usePolling } from '../hooks/usePolling'
import { api } from '../api'
import { dayLabel, dateToKey, formatDuration, formatShortDuration, formatTime, groupColor, shiftDayKey } from '../lib/format'
import { Skeleton } from './Skeleton'
import type { DayDetail, DayTrackedTask } from '../types'
import { Card } from './TrackingCard'
import { MiniCalendar } from './MiniCalendar'

const SLOW_MS = 20000

interface Props {
  /** selected day key 'YYYY-MM-DD' (owned by the parent — driven by the heatmap) */
  selected: string
  onSelect: (key: string) => void
}

/** Parse a human duration string like "1h 30m", "45m", "2h", "90" into seconds */
function parseDuration(raw: string): number | null {
  const s = raw.trim()
  // "Xh Ym" or "Xh" or "Ym" or plain seconds/minutes
  const hm = s.match(/^(?:(\d+)h\s*)?(?:(\d+)m)?$/)
  if (hm && (hm[1] || hm[2])) {
    return (parseInt(hm[1] ?? '0', 10) * 3600) + (parseInt(hm[2] ?? '0', 10) * 60)
  }
  // plain number → treat as minutes
  const plain = s.match(/^(\d+)$/)
  if (plain) return parseInt(plain[1], 10) * 60
  return null
}

/** Small icon button */
function IconBtn({
  onClick,
  title,
  children,
  className = '',
}: {
  onClick: () => void
  title: string
  children: React.ReactNode
  className?: string
}) {
  return (
    <button
      type="button"
      title={title}
      onClick={(e) => { e.stopPropagation(); onClick() }}
      className={`shrink-0 rounded p-0.5 text-[11px] opacity-0 transition-opacity group-hover:opacity-70 hover:!opacity-100 ${className}`}
    >
      {children}
    </button>
  )
}

interface EditRowProps {
  initial: number
  onSave: (seconds: number) => Promise<void>
  onCancel: () => void
}

function EditRow({ initial, onSave, onCancel }: EditRowProps) {
  // Convert initial seconds to "Xh Ym" display
  const h = Math.floor(initial / 3600)
  const m = Math.floor((initial % 3600) / 60)
  const defaultVal = h > 0 ? `${h}h ${m}m` : `${m}m`
  const [val, setVal] = useState(defaultVal)
  const [saving, setSaving] = useState(false)
  const [err, setErr] = useState('')

  const handleSave = async () => {
    const secs = parseDuration(val)
    if (secs === null || secs < 0) { setErr('invalid duration'); return }
    setSaving(true)
    try { await onSave(secs) } catch { setErr('save failed') } finally { setSaving(false) }
  }

  return (
    <div className="mt-1 flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
      <input
        autoFocus
        value={val}
        onChange={(e) => { setVal(e.target.value); setErr('') }}
        onKeyDown={(e) => { if (e.key === 'Enter') handleSave(); if (e.key === 'Escape') onCancel() }}
        placeholder="e.g. 1h 30m"
        className="w-28 rounded border border-line bg-bg-deep px-2 py-0.5 font-mono text-xs text-fg outline-none focus:border-blue"
      />
      <button
        type="button"
        disabled={saving}
        onClick={handleSave}
        className="rounded border border-green/50 bg-green/10 px-2 py-0.5 text-xs text-green transition-colors hover:bg-green/20 disabled:opacity-50"
      >
        {saving ? '…' : 'Save'}
      </button>
      <button
        type="button"
        onClick={onCancel}
        className="rounded border border-line px-2 py-0.5 text-xs text-dim transition-colors hover:border-blue/60 hover:text-blue"
      >
        Cancel
      </button>
      {err && <span className="text-xs text-red">{err}</span>}
    </div>
  )
}

export function DayTimeline({ selected, onSelect }: Props) {
  const [calOpen, setCalOpen] = useState(false)
  // {taskId | 'unmatched'} → 'editing' | 'deleting'
  const [editingId, setEditingId] = useState<number | 'unmatched' | null>(null)
  const [deletingId, setDeletingId] = useState<number | 'unmatched' | null>(null)

  const isToday = selected === dateToKey(new Date())
  // fresh ticks matter for today; past days barely change
  const day = usePolling(() => api.day(selected), isToday ? SLOW_MS : 600000, [selected])

  const maxSeconds = useMemo(
    () => Math.max(0, ...(day.data?.tracked.map((t) => t.seconds) ?? [0])),
    [day],
  )

  const label = useMemo(() => {
    const [y, m, d] = selected.split('-').map(Number)
    return new Date(y, m - 1, d).toLocaleDateString(undefined, {
      weekday: 'long',
      month: 'long',
      day: 'numeric',
      year: 'numeric',
    })
  }, [selected])

  const detail: DayDetail | null = day.data

  const handleDeleteTracked = useCallback(async (taskId: number) => {
    setDeletingId(taskId)
    try {
      await api.deleteDayTracked(selected, taskId)
      day.refresh()
    } finally {
      setDeletingId(null)
    }
  }, [selected, day])

  const handleSaveTracked = useCallback(async (taskId: number, seconds: number) => {
    await api.patchDayTracked(selected, taskId, seconds)
    setEditingId(null)
    day.refresh()
  }, [selected, day])

  const handleDeleteUnmatched = useCallback(async () => {
    setDeletingId('unmatched')
    try {
      await api.deleteDayUnmatched(selected)
      day.refresh()
    } finally {
      setDeletingId(null)
    }
  }, [selected, day])

  const handleSaveUnmatched = useCallback(async (seconds: number) => {
    await api.patchDayUnmatched(selected, seconds)
    setEditingId(null)
    day.refresh()
  }, [selected, day])

  return (
    <Card className="min-h-[300px]">
      {/* ── navigation row ─────────────────────────────────────────── */}
      <div className="relative flex items-center justify-center gap-3">
        <button
          type="button"
          aria-label="previous day"
          onClick={() => onSelect(shiftDayKey(selected, -1))}
          className="rounded-md border border-line px-2.5 py-1 text-sm text-dim transition-colors hover:border-blue/60 hover:text-blue"
        >
          ◀
        </button>

        <button
          type="button"
          onClick={() => setCalOpen((v) => !v)}
          title="open calendar"
          className={`flex min-w-[280px] items-center justify-center gap-2 rounded-md border px-3 py-1.5 text-sm font-semibold transition-colors ${
            calOpen ? 'border-blue bg-blue/10 text-blue' : 'border-line hover:border-blue/60'
          }`}
        >
          {label}
          <span className="text-[10px] text-dim">▾</span>
        </button>

        <button
          type="button"
          aria-label="next day"
          disabled={isToday}
          onClick={() => onSelect(shiftDayKey(selected, 1))}
          className="rounded-md border border-line px-2.5 py-1 text-sm text-dim transition-colors enabled:hover:border-blue/60 enabled:hover:text-blue disabled:cursor-not-allowed disabled:opacity-40"
        >
          ▶
        </button>

        {!isToday && (
          <button
            type="button"
            onClick={() => onSelect(dateToKey(new Date()))}
            className="absolute right-0 rounded-full border border-green/40 bg-green/10 px-2.5 py-0.5 text-xs font-medium text-green transition-opacity hover:opacity-80"
          >
            Today
          </button>
        )}

        {calOpen && (
          <MiniCalendar
            value={selected}
            onPick={(key) => {
              onSelect(key)
              setCalOpen(false)
            }}
            onClose={() => setCalOpen(false)}
          />
        )}
      </div>

      {/* ── summary line ───────────────────────────────────────────── */}
      <p className="mt-4 text-center text-xs text-dim">
        {day.error ? (
          <span className="text-red">failed to load — {day.error}</span>
        ) : detail ? (
          <>
            tracked{' '}
            <span className="font-mono tabular-nums text-cyan">
              {formatDuration(detail.total_seconds)}
            </span>
            {' · '}
            completed{' '}
            <span className="font-mono tabular-nums text-fg">{detail.completed.length}</span>{' '}
            task{detail.completed.length === 1 ? '' : 's'}
            {!isToday && ' · past day'}
          </>
        ) : (
          'loading…'
        )}
      </p>

      {/* ── body (fixed floor height so day switches never jump) ───── */}
      <div className="min-h-[190px]">
        {!detail ? (
          <div className="mt-4 grid grid-cols-1 gap-x-8 gap-y-5 md:grid-cols-2">
            <div className="space-y-2">
              <Skeleton className="h-3 w-24 rounded" />
              <Skeleton className="h-4 w-full rounded" rows={4} gap="gap-2" />
            </div>
            <div className="space-y-2">
              <Skeleton className="h-3 w-24 rounded" />
              <Skeleton className="h-4 w-full rounded" rows={3} gap="gap-2" />
            </div>
          </div>
        ) : detail.total_seconds === 0 && detail.completed.length === 0 ? (
          <p className="flex h-full items-center justify-center text-sm text-dim">
            Nothing tracked or completed on {dayLabel(detail.date).toLowerCase()}.
          </p>
        ) : (
          <div className="mt-4 grid grid-cols-1 gap-x-8 gap-y-5 md:grid-cols-2">
          {/* tracked */}
          <section>
            <h3 className="mb-2 border-b border-line/60 pb-1 text-[11px] font-semibold tracking-wider text-dim uppercase">
              Tracked time
            </h3>
            {detail.tracked.length === 0 && detail.unmatched_seconds === 0 ? (
              <p className="py-3 text-center text-xs text-dim">no tracking this day</p>
            ) : (
              <ul className="space-y-1">
                {detail.tracked.map((t: DayTrackedTask) => (
                  <li key={t.task_id} className="group py-0.5">
                    <div className="flex items-baseline gap-2">
                      <span className="min-w-0 truncate text-sm" title={t.description}>
                        {t.description}
                      </span>
                      <span
                        className="shrink-0 rounded px-1 py-px text-[10px] font-medium text-bg-deep"
                        style={{ backgroundColor: groupColor(t.group_name) }}
                      >
                        {t.group_name}
                      </span>
                      <span className="ml-auto shrink-0 font-mono text-xs tabular-nums text-cyan">
                        {formatShortDuration(t.seconds)}
                      </span>
                      {/* action buttons — visible on group-hover */}
                      <IconBtn
                        title="Edit duration"
                        onClick={() => setEditingId(editingId === t.task_id ? null : t.task_id)}
                        className="text-blue hover:text-blue"
                      >
                        ✏
                      </IconBtn>
                      <IconBtn
                        title="Delete this entry"
                        onClick={() => handleDeleteTracked(t.task_id)}
                        className={`text-red hover:text-red ${deletingId === t.task_id ? 'opacity-100' : ''}`}
                      >
                        {deletingId === t.task_id ? '…' : '🗑'}
                      </IconBtn>
                    </div>
                    <div className="mt-1 h-1 overflow-hidden rounded-full bg-line/50">
                      <div
                        className="h-full rounded-full"
                        style={{
                          width: `${t.seconds > 0 ? Math.max(1, (t.seconds / Math.max(maxSeconds, 1)) * 100) : 0}%`,
                          backgroundColor: groupColor(t.group_name),
                        }}
                      />
                    </div>
                    {editingId === t.task_id && (
                      <EditRow
                        initial={t.seconds}
                        onSave={(secs) => handleSaveTracked(t.task_id, secs)}
                        onCancel={() => setEditingId(null)}
                      />
                    )}
                  </li>
                ))}
                {detail.unmatched_seconds > 0 && (
                  <li className="group flex flex-col gap-0 py-0.5 text-dim">
                    <div className="flex items-baseline gap-2">
                      <span className="text-sm italic">(unmatched intervals)</span>
                      <span className="ml-auto shrink-0 font-mono text-xs tabular-nums text-yellow/70">
                        {formatShortDuration(detail.unmatched_seconds)}
                      </span>
                      <IconBtn
                        title="Edit unmatched duration"
                        onClick={() => setEditingId(editingId === 'unmatched' ? null : 'unmatched')}
                        className="text-blue hover:text-blue"
                      >
                        ✏
                      </IconBtn>
                      <IconBtn
                        title="Delete all unmatched intervals"
                        onClick={handleDeleteUnmatched}
                        className={`text-red hover:text-red ${deletingId === 'unmatched' ? 'opacity-100' : ''}`}
                      >
                        {deletingId === 'unmatched' ? '…' : '🗑'}
                      </IconBtn>
                    </div>
                    {editingId === 'unmatched' && (
                      <EditRow
                        initial={detail.unmatched_seconds}
                        onSave={handleSaveUnmatched}
                        onCancel={() => setEditingId(null)}
                      />
                    )}
                  </li>
                )}
              </ul>
            )}
          </section>

          {/* completed */}
          <section>
            <h3 className="mb-2 border-b border-line/60 pb-1 text-[11px] font-semibold tracking-wider text-dim uppercase">
              Completed
            </h3>
            {detail.completed.length === 0 ? (
              <p className="py-3 text-center text-xs text-dim">nothing finished this day</p>
            ) : (
              <ul className="space-y-0.5">
                {detail.completed.map((t) => (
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
                      style={{ backgroundColor: groupColor(t.group_name) }}
                    >
                      {t.group_name}
                    </span>
                    <span className="ml-auto shrink-0 font-mono text-[11px] tabular-nums text-dim">
                      done {formatTime(t.updated_at)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
        )}
      </div>
    </Card>
  )
}
