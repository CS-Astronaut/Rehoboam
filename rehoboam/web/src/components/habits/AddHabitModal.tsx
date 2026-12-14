import { useEffect, useState } from 'react'
import { api } from '../../api'
import { nextColor, today, type Habit, type HabitType } from '../../lib/habits'

const ACCENT_COLORS: { label: string; value: string }[] = [
  { label: 'Neon Cyan', value: '--color-cyan' },
  { label: 'Bio Green', value: '--color-green' },
  { label: 'Violet', value: '--color-purple' },
  { label: 'Amber Gold', value: '--color-yellow' },
  { label: 'Coral Pink', value: '--color-red' },
  { label: 'Blue', value: '--color-blue' },
  { label: 'Orange', value: '--color-orange' },
]

interface Props {
  habits: Habit[]
  onClose: () => void
  onAdded: () => void
}

export function AddHabitModal({ habits, onClose, onAdded }: Props) {
  const [name, setName] = useState('')
  const [type, setType] = useState<HabitType>('boolean')
  const [unit, setUnit] = useState('')
  const [target, setTarget] = useState('1')
  const [color, setColor] = useState(() => nextColor(habits))
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!name.trim() || submitting) return
    const parsedTarget =
      type === 'quantity' ? Math.max(1, Number(target) || 1) : undefined
    setSubmitting(true)
    setError(null)
    try {
      const habit: Habit = {
        id: crypto.randomUUID(),
        name: name.trim(),
        type,
        unit: type === 'quantity' ? unit.trim() || undefined : undefined,
        target: parsedTarget,
        color,
        createdAt: today(),
      }
      await api.addHabit(habit)
      onAdded()
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create habit')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-bg-deep/75 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="New habit"
        className="w-full max-w-md rounded-xl border border-line bg-panel p-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-xs font-semibold tracking-widest text-dim uppercase">
            New habit
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="rounded px-1.5 py-0.5 text-xs text-dim transition-colors hover:text-fg"
          >
            ✕
          </button>
        </div>

        <form onSubmit={submit} className="space-y-4">
          <input
            autoFocus
            dir="auto"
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
                className={`rounded-md border px-3 py-1.5 text-xs transition-colors ${
                  type === t
                    ? 'border-blue/40 bg-blue/15 font-medium text-blue'
                    : 'border-line/70 text-dim hover:text-fg'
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
                step="any"
                placeholder="Target"
                className="no-spinner w-24 rounded-md border border-line bg-bg px-3 py-2 font-mono text-sm text-fg placeholder:text-dim focus:border-blue focus:outline-none"
              />
              <input
                dir="auto"
                value={unit}
                onChange={(e) => setUnit(e.target.value)}
                placeholder="Unit (e.g. glasses, pages)"
                className="flex-1 rounded-md border border-line bg-bg px-3 py-2 text-sm text-fg placeholder:text-dim focus:border-blue focus:outline-none"
              />
            </div>
          )}

          <div className="space-y-1.5">
            <p className="text-[10px] font-semibold tracking-widest text-dim uppercase">
              Accent color
            </p>
            <div className="flex flex-wrap gap-2">
              {ACCENT_COLORS.map((c) => (
                <button
                  key={c.value}
                  type="button"
                  onClick={() => setColor(c.value)}
                  title={c.label}
                  aria-label={c.label}
                  className={`h-6 w-6 rounded-full border-2 transition-all ${
                    color === c.value
                      ? 'scale-110 border-fg'
                      : 'border-transparent opacity-70 hover:opacity-100'
                  }`}
                  style={{ backgroundColor: `var(${c.value})` }}
                />
              ))}
            </div>
          </div>

          {error && <p className="text-xs text-red">{error}</p>}

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="rounded-md px-3.5 py-1.5 text-xs text-dim transition-colors hover:text-fg"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!name.trim() || submitting}
              className="rounded-md border border-blue/40 bg-blue/15 px-4 py-1.5 text-xs font-medium text-blue transition-colors hover:bg-blue/25 disabled:opacity-45"
            >
              {submitting ? 'Adding…' : 'Add habit'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
