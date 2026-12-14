import type { CSSProperties } from 'react'
import { PLANT_PALETTE, type Sprite } from '../../lib/gardenSprites'

export function PixelSprite({
  sprite,
  className = '',
  style,
  palette = PLANT_PALETTE,
}: {
  sprite: Sprite
  className?: string
  style?: CSSProperties
  palette?: Record<string, string>
}) {
  return (
    <svg
      viewBox={`0 0 ${sprite.width} ${sprite.height}`}
      className={className}
      style={style}
      shapeRendering="crispEdges"
      aria-hidden="true"
    >
      {sprite.rows.flatMap((row, y) =>
        Array.from(row).map((char, x) => {
          const fill = palette[char]
          if (!fill) return null
          return (
            <rect
              key={`${x}:${y}`}
              x={x}
              y={y}
              width={1}
              height={1}
              fill={fill}
            />
          )
        }),
      )}
    </svg>
  )
}
