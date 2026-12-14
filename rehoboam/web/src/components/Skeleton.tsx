/**
 * Shimmer skeleton blocks. Use <Skeleton /> for a single bar or
 * <Skeleton rows={n} /> for a stacked list pattern.
 * className controls height/width/rounding; defaults to h-4 w-full rounded.
 */
export function Skeleton({
  className = 'h-4 w-full rounded',
  rows = 1,
  gap = 'gap-2',
}: {
  className?: string
  rows?: number
  gap?: string
}) {
  if (rows === 1) return <div className={`animate-pulse bg-panel-hover/70 ${className}`} />
  return (
    <div className={`flex flex-col ${gap}`}>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className={`animate-pulse bg-panel-hover/70 ${className}`} />
      ))}
    </div>
  )
}
