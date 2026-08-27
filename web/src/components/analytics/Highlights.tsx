import type { Highlight } from '../../types'

const DOT: Record<Highlight['severity'], string> = {
  warn: 'bg-red',
  info: 'bg-cyan',
  good: 'bg-green',
}

/**
 * The "answer box": server-ranked narrative insights between the KPI strip
 * and the detail cards. Renders nothing when there's nothing worth saying.
 */
export function Highlights({ items }: { items: Highlight[] }) {
  if (items.length === 0) return null

  return (
    <div className="rounded-xl border border-line bg-panel/60">
      <ul className="divide-y divide-line/50">
        {items.map((h, i) => (
          <li key={i} className="flex items-center gap-2.5 px-3.5 py-2 text-sm">
            <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${DOT[h.severity]}`} />
            <span className="text-fg/85">{h.text}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}