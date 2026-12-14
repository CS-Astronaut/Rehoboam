import { useCallback, useEffect, useRef, useState } from 'react'
import { Card } from '../components/TrackingCard'
import { api } from '../api'
import { usePolling } from '../hooks/usePolling'
import {
  bestStreak,
  nextColor,
  streak,
  today,
  totalDone,
  type Completions,
  type Habit,
  type HabitType,
} from '../lib/habits'
import { type SpeciesId } from '../lib/gardenSprites'
import { Skeleton } from '../components/Skeleton'
import { GardenScene } from '../components/garden/GardenScene'

// ─── Heatmap ─────────────────────────────────────────────────────────────────
const DAY_LABELS = ['Sat', '', 'Mon', '', 'Wed', '', 'Fri']
const INTENSITY_ALPHA = ['0', '0.2', '0.4', '0.65', '1']

const ACCENT_COLORS: { label: string; value: string }[] = [
  { label: 'Neon Cyan', value: '--color-cyan' },
  { label: 'Bio Green', value: '--color-green' },
  { label: 'Violet', value: '--color-purple' },
  { label: 'Amber Gold', value: '--color-yellow' },
  { label: 'Coral Pink', value: '--color-red' },
  { label: 'Blue', value: '--color-blue' },
  { label: 'Orange', value: '--color-orange' },
]

const SPECIES_OPTIONS: { label: string; value: SpeciesId }[] = [
  { label: 'Crystal Fern', value: 'fern' },
  { label: 'Bellflower', value: 'bellflower' },
  { label: 'Glowing Mushroom', value: 'mushroom' },
  { label: 'Starlight Vine', value: 'vine' },
  { label: 'Starlight Sprout', value: 'succulent' },
]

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

// Phase 3: check if a full week column is complete (for heatmap glow)
function isWeekComplete(col: (string | '')[], completions: Completions, type: HabitType, target: number): boolean {
  const dateCells = col.filter(Boolean) as string[]
  if (dateCells.length < 7) return false
  return dateCells.every((date) => intensity(completions[date], type, target) === 4)
}

// Phase 1.1: 7-day sparkline
function SevenDayBar({ habit, completions }: { habit: Habit; completions: Completions }) {
  const target = habit.target ?? 1
  const cssColor = `var(${habit.color})`
  const days: { date: string; lvl: number }[] = []
  const now = new Date()
  for (let i = 6; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i)
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    days.push({ date: key, lvl: intensity(completions[key], habit.type, target) })
  }
  return (
    <div className="flex items-end gap-[2px] h-4" title="Last 7 days">
      {days.map(({ date, lvl }) => {
        const isInactive = lvl === 0
        return (
          <div
            key={date}
            title={`${date}${lvl > 0 ? ': completed' : ': not done'}`}
            className="w-[5px] rounded-[1px] transition-all"
            style={{
              height: `${isInactive ? 3 : Math.max(4, (lvl / 4) * 16)}px`,
              backgroundColor: isInactive ? 'rgba(134, 144, 189, 0.30)' : cssColor,
              opacity: isInactive ? 1 : parseFloat(INTENSITY_ALPHA[lvl]),
            }}
          />
        )
      })}
    </div>
  )
}

// Phase 1.1: stats panel
function HabitStatsPanel({
  habit,
  completions,
  monthOffset = 0,
}: {
  habit: Habit
  completions: Completions
  currentStreak?: number
  monthOffset?: number
}) {
  const target = habit.target ?? 1
  const cssColor = `var(${habit.color})`

  // best streak: longest run of consecutive calendar days completed all time
  const best = bestStreak(completions, habit.type, target)

  // monthly completion %
  const now = new Date()
  const viewDate = new Date(now.getFullYear(), now.getMonth() + monthOffset, 1)
  const y = viewDate.getFullYear(), m = viewDate.getMonth()
  const daysInMonth = new Date(y, m + 1, 0).getDate()
  const isCurrentMonth = monthOffset === 0
  const monthName = viewDate.toLocaleString('default', { month: 'short' })

  let monthDone = 0
  const t = today()
  for (let d = 1; d <= daysInMonth; d++) {
    const key = `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`
    if (isCurrentMonth && key > t) break
    const val = completions[key]
    const hit = habit.type === 'boolean' ? !!val : (val as number) >= target
    if (hit) monthDone++
  }

  // Denominator: for current month, count days elapsed up to today; for past months, all days in month
  const elapsedDays = isCurrentMonth ? now.getDate() : daysInMonth
  const monthPct = elapsedDays > 0 ? Math.round((monthDone / elapsedDays) * 100) : 0

  return (
    <div className="flex flex-col gap-1.5 min-w-[72px] shrink-0 pl-2 border-l border-line">
      <div className="flex flex-col gap-0.5" title={`All-time best streak: ${best} days`}>
        <span className="text-[8px] uppercase tracking-widest text-dim font-semibold">Best</span>
        <span className="text-[11px] font-mono font-bold" style={{ color: cssColor }}>
          🔥 {best}d
        </span>
      </div>
      <div
        className="flex flex-col gap-0.5"
        title={`${monthDone} of ${elapsedDays} days logged in ${monthName} (${monthPct}%)`}
      >
        <span className="text-[8px] uppercase tracking-widest text-dim font-semibold">
          {isCurrentMonth ? 'Month' : monthName}
        </span>
        <span className="text-[11px] font-mono font-bold" style={{ color: cssColor }}>
          {monthPct}%
        </span>
      </div>
      <div className="flex flex-col gap-0.5">
        <span className="text-[8px] uppercase tracking-widest text-dim font-semibold">7d</span>
        <SevenDayBar habit={habit} completions={completions} />
      </div>
    </div>
  )
}

function Heatmap({
  habit,
  completions,
  offset,
  onOffsetChange,
}: {
  habit: Habit
  completions: Completions
  offset: number
  onOffsetChange: (updater: (prev: number) => number) => void
}) {
  const target = habit.target ?? 1
  const cssColor = `var(${habit.color})`
  const now = new Date()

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
          onClick={() => onOffsetChange((o) => o - 1)}
          className="rounded px-2.5 py-1 text-xs text-dim hover:text-fg transition-colors"
        >
          ‹
        </button>
        <button
          type="button"
          onClick={() => onOffsetChange(() => 0)}
          className={`rounded px-2.5 py-1 text-xs transition-colors ${
            isCurrentMonth ? 'bg-blue/20 font-semibold text-blue' : 'text-dim hover:text-fg'
          }`}
        >
          {monthLabel}
        </button>
        <button
          type="button"
          onClick={() => onOffsetChange((o) => o + 1)}
          disabled={isCurrentMonth}
          className="rounded px-2.5 py-1 text-xs text-dim hover:text-fg transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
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
        {cols.map((week, ci) => {
          // Phase 3: detect full week for glow
          const weekFull = isCurrentMonth && isWeekComplete(week, completions, habit.type, target)
          return (
            <div
              key={ci}
              className={`flex flex-col gap-[3px] rounded-[2px] transition-all${weekFull ? ' heatmap-week-glow' : ''}`}
              style={weekFull ? { boxShadow: `0 0 6px 1px color-mix(in srgb, ${cssColor} 35%, transparent)` } : {}}
            >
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
                    style={
                      isFuture
                        ? {
                            backgroundColor: 'rgba(47, 51, 77, 0.42)',
                            border: '1px solid rgba(134, 144, 189, 0.16)',
                          }
                        : lvl === 0
                          ? {
                              backgroundColor: '#252a40',
                              border: '1px solid rgba(134, 144, 189, 0.26)',
                            }
                          : {
                              backgroundColor: cssColor,
                              opacity: parseFloat(INTENSITY_ALPHA[lvl]),
                            }
                    }
                  />
                )
              })}
            </div>
          )
        })}
      </div>
    </div>
  )
}

// Phase 1.3: ⋯ more-options menu
function MoreMenu({
  habitName,
  onEdit,
  onDelete,
}: {
  habitName: string
  onEdit?: () => void
  onDelete: () => void
}) {
  const [open, setOpen] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) { setConfirmDelete(false); return }
    function handler(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [open])

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="text-dim hover:text-fg transition-colors px-1 leading-none text-base"
        title="More options"
      >
        ⋯
      </button>
      {open && (
        <div className="absolute right-0 top-5 z-20 min-w-[140px] rounded-lg border border-line bg-panel shadow-xl">
          {onEdit && (
            <button
              type="button"
              onClick={() => { setOpen(false); onEdit() }}
              className="flex w-full items-center gap-2 px-3 py-2 text-xs text-fg hover:bg-panel-hover transition-colors rounded-t-lg"
            >
              ✏️ Edit Habit
            </button>
          )}
          {!confirmDelete ? (
            <button
              type="button"
              onClick={() => setConfirmDelete(true)}
              className="flex w-full items-center gap-2 px-3 py-2 text-xs text-red hover:bg-red/10 transition-colors rounded-b-lg"
            >
              🗑 Delete Habit
            </button>
          ) : (
            <div className="px-3 py-2 space-y-1.5">
              <p className="text-[10px] text-red">Delete "{habitName}"?</p>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={onDelete}
                  className="text-[10px] font-medium text-red hover:underline"
                >
                  Delete
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDelete(false)}
                  className="text-[10px] text-dim hover:text-fg"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

// Phase 3: firefly trail particle
function FireflyTrail({
  from,
  to,
  color,
  onDone,
}: {
  from: { x: number; y: number }
  to: { x: number; y: number }
  color: string
  onDone: () => void
}) {
  useEffect(() => {
    const t = setTimeout(onDone, 700)
    return () => clearTimeout(t)
  }, [onDone])

  const dx = to.x - from.x
  const dy = to.y - from.y

  return (
    <div
      className="garden-firefly-trail"
      style={{
        left: from.x,
        top: from.y,
        '--trail-dx': `${dx}px`,
        '--trail-dy': `${dy}px`,
        '--trail-color': color,
      } as React.CSSProperties}
    />
  )
}

function AddHabitForm({ habits, onAdd }: { habits: Habit[]; onAdd: () => void }) {
  const [open, setOpen] = useState(false)
  const [name, setName] = useState('')
  const [type, setType] = useState<HabitType>('boolean')
  const [unit, setUnit] = useState('')
  const [target, setTarget] = useState('1')
  const [color, setColor] = useState(() => nextColor(habits))
  const [species, setSpecies] = useState<SpeciesId>('fern')

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!name.trim()) return
    const habit = {
      id: crypto.randomUUID(),
      name: name.trim(),
      type,
      unit: type === 'quantity' ? unit.trim() || undefined : undefined,
      target: type === 'quantity' ? Number(target) : undefined,
      color,
      createdAt: today(),
      plantSpecies: species,
    }
    await api.addHabit(habit)
    setName(''); setUnit(''); setTarget('1'); setType('boolean')
    setColor(nextColor([...habits, habit as Habit]))
    setSpecies('fern')
    setOpen(false)
    onAdd()
  }

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => { setColor(nextColor(habits)); setOpen(true) }}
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

        {/* Phase 3: accent color picker */}
        <div className="space-y-1">
          <p className="text-[10px] uppercase tracking-widest text-dim font-semibold">Accent Color</p>
          <div className="flex flex-wrap gap-1.5">
            {ACCENT_COLORS.map((c) => (
              <button
                key={c.value}
                type="button"
                onClick={() => setColor(c.value)}
                title={c.label}
                className={`h-6 w-6 rounded-full border-2 transition-all ${
                  color === c.value ? 'scale-110 border-fg' : 'border-transparent opacity-70 hover:opacity-100'
                }`}
                style={{ backgroundColor: `var(${c.value})` }}
              />
            ))}
          </div>
        </div>

        {/* Phase 3: plant species picker */}
        <div className="space-y-1">
          <p className="text-[10px] uppercase tracking-widest text-dim font-semibold">Plant Species</p>
          <div className="flex flex-wrap gap-1.5">
            {SPECIES_OPTIONS.map((s) => (
              <button
                key={s.value}
                type="button"
                onClick={() => setSpecies(s.value)}
                className={`rounded px-2.5 py-1 text-xs transition-colors ${
                  species === s.value ? 'text-fg border border-line bg-panel-hover' : 'text-dim hover:text-fg'
                }`}
              >
                {s.label}
              </button>
            ))}
          </div>
        </div>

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

function HabitCard({
  habit,
  onDelete,
  allCompletions,
  refreshData,
  onHoverChange,
  checkboxRef,
  onToggled,
}: {
  habit: Habit
  onDelete: () => void
  allCompletions: Record<string, Completions>
  refreshData: () => void
  onHoverChange?: (id: string | null) => void
  checkboxRef?: (el: HTMLElement | null) => void
  onToggled?: () => void
}) {
  const [qtyInput, setQtyInput] = useState('')
  const [monthOffset, setMonthOffset] = useState(0)
  const completions = allCompletions[habit.id] || {}
  const cbRef = useRef<HTMLButtonElement | HTMLDivElement | null>(null)

  const t = today()
  const todayVal = completions[t]
  const target = habit.target ?? 1
  const currentStreak = streak(completions, habit.type, target)
  const total = totalDone(completions, habit.type, target)
  const cssColor = `var(${habit.color})`

  async function toggleToday() {
    const next = habit.type === 'boolean' ? !todayVal : 0
    await api.setCompletion(habit.id, t, next ? 1 : null)
    onToggled?.()
    refreshData()
  }

  async function submitQty(e: React.FormEvent) {
    e.preventDefault()
    const n = Number(qtyInput)
    if (isNaN(n) || n < 0) return
    await api.setCompletion(habit.id, t, n)
    setQtyInput('')
    onToggled?.()
    refreshData()
  }

  const isDoneToday =
    habit.type === 'boolean' ? !!todayVal : (todayVal as number) >= target

  return (
    <Card
      className="!p-3 min-w-72 max-w-sm flex-1"
      onMouseEnter={() => onHoverChange?.(habit.id)}
      onMouseLeave={() => onHoverChange?.(null)}
    >
      <div className="space-y-2">
        <div className="flex items-center gap-2">
          <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: cssColor }} />
          <span className="text-xs font-medium text-fg">{habit.name}</span>
          {habit.type === 'quantity' && (
            <span className="text-[10px] text-dim">/ {habit.target} {habit.unit}</span>
          )}
          <div className="ml-auto flex items-center gap-2 text-[10px] text-dim">
            <span title="Current streak">🔥 {currentStreak}d</span>
            <span title={`All-time completions: ${total}`}>✓ {total}</span>
            {/* Phase 1.3: ⋯ menu replaces inline × button */}
            <MoreMenu
              habitName={habit.name}
              onDelete={async () => { await api.deleteHabit(habit.id); onDelete() }}
            />
          </div>
        </div>

        <div className="flex items-start gap-3">
          {habit.type === 'boolean' ? (
            <button
              ref={(el) => {
                cbRef.current = el
                checkboxRef?.(el)
              }}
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
                ref={(el) => {
                  cbRef.current = el
                  checkboxRef?.(el)
                }}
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

          <div className="min-w-0 flex-1 flex gap-2">
            <div className="min-w-0 flex-1">
              <Heatmap
                habit={habit}
                completions={completions}
                offset={monthOffset}
                onOffsetChange={setMonthOffset}
              />
            </div>
            {/* Phase 1.1: stats panel in the space to the right */}
            <HabitStatsPanel
              habit={habit}
              completions={completions}
              currentStreak={currentStreak}
              monthOffset={monthOffset}
            />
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
  const [hoveredHabitId, setHoveredHabitId] = useState<string | null>(null)

  // Phase 3: firefly trail state
  const [trails, setTrails] = useState<{ id: number; from: { x: number; y: number }; to: { x: number; y: number }; color: string }[]>([])
  const trailIdRef = useRef(0)
  const checkboxRefs = useRef<Record<string, HTMLElement | null>>({})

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

  // Phase 1.4 + Phase 3: toggling from garden also fires trail
  function handleGardenToggle(habitId: string) {
    if (!habits) return
    const habit = habits.find(h => h.id === habitId)
    if (!habit) return
    const t = today()
    const c = completions[habitId] || {}
    const todayVal = c[t]
    const next = habit.type === 'boolean' ? !todayVal : 0
    api.setCompletion(habitId, t, next ? 1 : null).then(refreshAll)
  }

  // Phase 3: spawn a firefly trail from checkbox to plant
  function handleCardToggled(habitId: string) {
    const cbEl = checkboxRefs.current[habitId]
    const habit = habits?.find(h => h.id === habitId)
    if (!cbEl || !habit) return

    const cbRect = cbEl.getBoundingClientRect()
    const from = { x: cbRect.left + cbRect.width / 2, y: cbRect.top + cbRect.height / 2 }

    // approximate plant position: garden is above, center of viewport
    // We use a rough estimate — garden is at top of scroll area
    const gardenEl = document.querySelector('.garden-grid')
    if (!gardenEl) return
    const gardenRect = gardenEl.getBoundingClientRect()
    // find the plot index
    const idx = (habits ?? []).findIndex(h => h.id === habitId)
    const plotWidth = gardenRect.width / Math.max(1, (habits ?? []).length)
    const to = {
      x: gardenRect.left + plotWidth * idx + plotWidth / 2,
      y: gardenRect.top + gardenRect.height / 2,
    }

    const id = ++trailIdRef.current
    const cssColor = `var(${habit.color})`
    setTrails((prev) => [...prev, { id, from, to, color: cssColor }])
  }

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
      {/* Phase 3: portal-layer for firefly trails — fixed position overlay */}
      {trails.map((trail) => (
        <FireflyTrail
          key={trail.id}
          from={trail.from}
          to={trail.to}
          color={trail.color}
          onDone={() => setTrails((prev) => prev.filter((t) => t.id !== trail.id))}
        />
      ))}

      {completionsReady && (
        <GardenScene
          habits={habits}
          completions={completions}
          hoveredHabitId={hoveredHabitId}
          onToggleHabit={handleGardenToggle}
        />
      )}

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
            onHoverChange={setHoveredHabitId}
            checkboxRef={(el) => { checkboxRefs.current[h.id] = el }}
            onToggled={() => handleCardToggled(h.id)}
          />
        ))}
      </div>

      <AddHabitForm habits={habits} onAdd={refreshAll} />
    </div>
  )
}
