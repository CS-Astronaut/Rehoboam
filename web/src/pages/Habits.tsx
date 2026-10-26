import { useCallback, useEffect, useState } from 'react'
import { Card } from '../components/TrackingCard'
import { api } from '../api'
import { usePolling } from '../hooks/usePolling'
import {
  nextColor,
  streak,
  today,
  totalDone,
  type Completions,
  type Habit,
  type HabitType,
} from '../lib/habits'
import { Skeleton } from '../components/Skeleton'
import { GardenScene } from '../components/garden/GardenScene'

// ─── tiny re-render trigger ───────────────────────────────────────────────────

// ─── Heatmap ─────────────────────────────────────────────────────────────────
const DAY_LABELS = ['Sat', '', 'Mon', '', 'Wed', '', 'Fri']
const INTENSITY_ALPHA = ['0', '0.2', '0.4', '0.65', '1']

function intensity(value: boolean | number | undefined, type: HabitType, target: number): 0 | 1 | 2 | 3 | 4 {
  if (!value) return 0
  if (type === 'boolean') return value ? 4 : 0
  const pct = (value as number) / target
  if (pct >= 1) return 4
  if (pct >= 0.75) return 3
  if (pct >= 0.5) return 2
  return 1
}

function buildMonthCols(year: number, month: number): (string | '')[][] {
  const daysInMonth = new Date(year, month + 1, 0).getDate()
  const firstDow = new Date(year, month, 1).getDay()
  const satOffset = firstDow === 6 ? 0 : firstDow + 1

  const cells: (string | '')[] = [
    ...Array(satOffset).fill(''),
    ...Array.from({ length: daysInMonth }, (_, i) => {
      const d = i + 1
      return `${year}-${String(month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`
    }),
  ]
  while (cells.length % 7 !== 0) cells.push('')

  const cols: (string | '')[][] = []
  for (let i = 0; i < cells.length; i += 7) cols.push(cells.slice(i, i + 7))
  return cols
}

function Heatmap({ habit, completions }: { habit: Habit; completions: Completions }) {
  const target = habit.target ?? 1
  const cssColor = `var(${habit.color})`
  const now = new Date()
  const [offset, setOffset] = useState(0)

  const viewDate = new Date(now.getFullYear(), now.getMonth() + offset, 1)
  const year = viewDate.getFullYear()
  const month = viewDate.getMonth()
  const isCurrentMonth = offset === 0

  const cols = buildMonthCols(year, month)
  const t = today()
  const monthLabel = viewDate.toLocaleString('default', { month: 'long', year: 'numeric' })

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-1">
        <button
          type="button"
          onClick={() => setOffset((o) => o - 1)}
          className="rounded px-2.5 py-1 text-xs text-dim hover:text-fg transition-colors"
        >
          ‹
        </button>
        <button
          type="button"
          onClick={() => setOffset(0)}
          className={`rounded px-2.5 py-1 text-xs transition-colors ${
            isCurrentMonth ? 'bg-blue/20 font-semibold text-blue' : 'text-dim hover:text-fg'
          }`}
        >
          {monthLabel}
        </button>
        <button
          type="button"
          onClick={() => setOffset((o) => o + 1)}
          disabled={isCurrentMonth}
          className="rounded px-2.5 py-1 text-xs text-dim hover:text-fg transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
        >
          ›
        </button>
      </div>

      <div className="flex gap-[3px]">
        <div className="mr-1 flex flex-col gap-[3px]">
          {DAY_LABELS.map((l, i) => (
            <div key={i} className="h-[10px] text-[9px] leading-[10px] text-dim">
              {l}
            </div>
          ))}
        </div>
        {cols.map((week, ci) => (
          <div key={ci} className="flex flex-col gap-[3px]">
            {week.map((date, ri) => {
              if (!date) return <div key={ri} className="h-[10px] w-[10px]" />
              const val = completions[date]
              const lvl = intensity(val, habit.type, target)
              const isFuture = date > t
              return (
                <div
                  key={date}
                  title={`${date}${val !== undefined ? `: ${val}` : ''}`}
                  className="h-[10px] w-[10px] rounded-[2px]"
                  style={{
                    backgroundColor: isFuture
                      ? 'var(--color-line)'
                      : lvl === 0
                      ? 'var(--color-panel-hover)'
                      : cssColor,
                    opacity: isFuture ? 0.3 : lvl === 0 ? 1 : parseFloat(INTENSITY_ALPHA[lvl]),
                  }}
                />
              )
            })}
          </div>
        ))}
      </div>
    </div>
  )
}

function AddHabitForm({ habits, onAdd }: { habits: Habit[]; onAdd: () => void }) {
  const [open, setOpen] = useState(false)
  const [name, setName] = useState('')
  const [type, setType] = useState<HabitType>('boolean')
  const [unit, setUnit] = useState('')
  const [target, setTarget] = useState('1')

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!name.trim()) return
    const habit = {
      id: crypto.randomUUID(),
      name: name.trim(),
      type,
      unit: type === 'quantity' ? unit.trim() || undefined : undefined,
      target: type === 'quantity' ? Number(target) : undefined,
      color: nextColor(habits),
      createdAt: today(),
    }
    await api.addHabit(habit)
    setName(''); setUnit(''); setTarget('1'); setType('boolean'); setOpen(false)
    onAdd()
  }

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex items-center gap-2 rounded-lg border border-dashed border-line px-4 py-3 text-sm text-dim transition-colors hover:border-blue hover:text-blue"
      >
        <span className="text-lg leading-none">+</span> Add habit
      </button>
    )
  }

  return (
    <Card>
      <form onSubmit={submit} className="space-y-3">
        <p className="text-xs font-semibold uppercase tracking-widest text-dim">New habit</p>
        <input
          autoFocus
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Habit name"
          className="w-full rounded-md border border-line bg-bg px-3 py-2 text-sm text-fg placeholder:text-dim focus:border-blue focus:outline-none"
        />
        <div className="flex gap-2">
          {(['boolean', 'quantity'] as HabitType[]).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setType(t)}
              className={`rounded px-3 py-1.5 text-xs capitalize transition-colors ${
                type === t ? 'bg-blue/15 text-blue' : 'text-dim hover:text-fg'
              }`}
            >
              {t === 'boolean' ? 'Done / not done' : 'Quantity'}
            </button>
          ))}
        </div>
        {type === 'quantity' && (
          <div className="flex gap-2">
            <input
              value={target}
              onChange={(e) => setTarget(e.target.value)}
              type="number"
              min="1"
              placeholder="Daily target"
              className="w-24 rounded-md border border-line bg-bg px-3 py-2 text-sm text-fg placeholder:text-dim focus:border-blue focus:outline-none"
            />
            <input
              value={unit}
              onChange={(e) => setUnit(e.target.value)}
              placeholder="Unit (e.g. glasses)"
              className="flex-1 rounded-md border border-line bg-bg px-3 py-2 text-sm text-fg placeholder:text-dim focus:border-blue focus:outline-none"
            />
          </div>
        )}
        <div className="flex gap-2">
          <button
            type="submit"
            className="rounded-md bg-blue/15 px-4 py-1.5 text-sm font-medium text-blue hover:bg-blue/25 transition-colors"
          >
            Add
          </button>
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="rounded-md px-4 py-1.5 text-sm text-dim hover:text-fg transition-colors"
          >
            Cancel
          </button>
        </div>
      </form>
    </Card>
  )
}

function HabitCard({ habit, onDelete, allCompletions, refreshData }: { habit: Habit; onDelete: () => void; allCompletions: Record<string, Completions>; refreshData: () => void }) {
  const [qtyInput, setQtyInput] = useState('')
  const [showDelete, setShowDelete] = useState(false)
  const completions = allCompletions[habit.id] || {}

  const t = today()
  const todayVal = completions[t]
  const target = habit.target ?? 1
  const currentStreak = streak(completions, habit.type, target)
  const total = totalDone(completions, habit.type, target)
  const cssColor = `var(${habit.color})`

  async function toggleToday() {
    const next = habit.type === 'boolean' ? !todayVal : 0
    await api.setCompletion(habit.id, t, next ? 1 : null)
    refreshData()
  }

  async function submitQty(e: React.FormEvent) {
    e.preventDefault()
    const n = Number(qtyInput)
    if (isNaN(n) || n < 0) return
    await api.setCompletion(habit.id, t, n)
    setQtyInput('')
    refreshData()
  }

  const isDoneToday =
    habit.type === 'boolean' ? !!todayVal : (todayVal as number) >= target

  return (
    <Card className="!p-3 min-w-72 max-w-sm flex-1">
      <div className="space-y-2">
        <div className="flex items-center gap-2">
          <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: cssColor }} />
          <span className="text-xs font-medium text-fg">{habit.name}</span>
          {habit.type === 'quantity' && (
            <span className="text-[10px] text-dim">/ {habit.target} {habit.unit}</span>
          )}
          <div className="ml-auto flex items-center gap-2 text-[10px] text-dim">
            <span title="Current streak">🔥 {currentStreak}d</span>
            <span title="Total completions">✓ {total}</span>
            <button
              type="button"
              onClick={() => setShowDelete(!showDelete)}
              className="text-dim hover:text-red transition-colors"
              title="Delete habit"
            >
              ×
            </button>
          </div>
        </div>

        {showDelete && (
          <div className="flex items-center gap-2 rounded border border-red/30 bg-red/5 px-2 py-1.5">
            <span className="flex-1 text-[10px] text-red">Delete "{habit.name}"?</span>
            <button type="button" onClick={async () => { await api.deleteHabit(habit.id); onDelete() }} className="text-[10px] font-medium text-red hover:underline">Delete</button>
            <button type="button" onClick={() => setShowDelete(false)} className="text-[10px] text-dim hover:text-fg">Cancel</button>
          </div>
        )}

        <div className="flex items-start gap-3">
          {habit.type === 'boolean' ? (
            <button
              type="button"
              onClick={toggleToday}
              className={`mt-[1px] flex h-6 w-6 shrink-0 items-center justify-center rounded border text-[10px] transition-all ${
                isDoneToday ? 'border-transparent text-bg' : 'border-line text-dim hover:border-fg'
              }`}
              style={isDoneToday ? { backgroundColor: cssColor } : {}}
              title={isDoneToday ? 'Mark undone' : 'Mark done'}
            >
              {isDoneToday ? '✓' : ''}
            </button>
          ) : (
            <form onSubmit={submitQty} className="mt-[1px] flex shrink-0 items-center gap-1">
              <div
                className={`flex h-6 min-w-[1.5rem] items-center justify-center rounded px-1 text-[10px] font-mono font-semibold transition-all ${
                  isDoneToday ? 'text-bg' : 'border border-line text-dim'
                }`}
                style={isDoneToday ? { backgroundColor: cssColor } : {}}
              >
                {todayVal !== undefined ? String(todayVal) : '—'}
              </div>
              <input
                value={qtyInput}
                onChange={(e) => setQtyInput(e.target.value)}
                type="number"
                min="0"
                placeholder="log"
                className="w-10 rounded border border-line bg-bg px-1 py-0.5 text-center text-[10px] text-fg placeholder:text-dim focus:border-blue focus:outline-none"
              />
            </form>
          )}

          <div className="min-w-0">
            <Heatmap habit={habit} completions={completions} />
          </div>
        </div>
      </div>
    </Card>
  )
}

export function Habits() {
  const { data: habits, refresh, error } = usePolling(api.habits, 60000)
  const [completions, setCompletions] = useState<Record<string, Completions>>({})
  const [completionsReady, setCompletionsReady] = useState(false)

  useEffect(() => {
    if (!habits) return
    let alive = true
    Promise.all(habits.map(h => api.completions(h.id)))
      .then((results) => {
        if (!alive) return
        const map: Record<string, Completions> = {}
        habits.forEach((h, i) => { map[h.id] = results[i] })
        setCompletions(map)
        setCompletionsReady(true)
      })
      .catch(() => {
        if (alive) setCompletionsReady(true)
      })
    return () => { alive = false }
  }, [habits])

  const refreshAll = useCallback(() => {
    refresh()
    if (habits) {
        Promise.all(habits.map(h => api.completions(h.id))).then((results) => {
            const map: Record<string, Completions> = {}
            habits.forEach((h, i) => { map[h.id] = results[i] })
            setCompletions(map)
            setCompletionsReady(true)
        })
    }
  }, [refresh, habits])

  if (error) {
    return <div className="text-sm text-red">Failed to load habits: {error}</div>
  }

  if (!habits) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-4 w-32 rounded" />
        <div className="flex flex-wrap gap-3">
            {[0, 1].map((i) => (
                <Card key={i} className="!p-3 min-w-72 max-w-sm flex-1">
                    <Skeleton className="h-4 w-32 rounded mb-4" />
                    <Skeleton className="h-[100px] w-full rounded" />
                </Card>
            ))}
        </div>
      </div>
    )
  }

  const doneToday = habits.filter((h) => {
    const c = completions[h.id] || {}
    const t = today()
    const v = c[t]
    return h.type === 'boolean' ? !!v : (v as number) >= (h.target ?? 1)
  }).length

  return (
    <div className="space-y-4">
      {completionsReady && <GardenScene habits={habits} completions={completions} />}

      {habits.length > 0 && (
        <div className="flex gap-2 text-xs">
          <span className="rounded-full border border-line bg-panel px-2.5 py-1 text-dim">
            {habits.length} habit{habits.length !== 1 ? 's' : ''}
          </span>
          <span className="rounded-full border border-green/40 bg-green/10 px-2.5 py-1 font-medium text-green">
            {doneToday} done today
          </span>
        </div>
      )}

      {habits.length === 0 && (
        <Card>
          <p className="py-6 text-center text-sm text-dim">
            No habits yet — add one below to start tracking.
          </p>
        </Card>
      )}

      <div className="flex flex-wrap gap-3">
        {habits.map((h) => (
          <HabitCard
            key={h.id}
            habit={h}
            onDelete={refreshAll}
            allCompletions={completions}
            refreshData={refreshAll}
          />
        ))}
      </div>

      <AddHabitForm habits={habits} onAdd={refreshAll} />
    </div>
  )
}
