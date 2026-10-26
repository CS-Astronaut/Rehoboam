import type { GardenPlant } from '../../lib/garden'
import { plantSprite } from '../../lib/gardenSprites'
import { PixelSprite } from './PixelSprite'

function WaterPips({ ratio }: { ratio: number }) {
  const filled = ratio <= 0 ? 0 : Math.ceil(ratio * 4)
  return (
    <div className="garden-pips" aria-hidden="true">
      {Array.from({ length: 4 }, (_, index) => (
        <span key={index} className={index < filled ? 'is-full' : ''} />
      ))}
    </div>
  )
}

export function GardenPlot({ plant }: { plant: GardenPlant }) {
  const { habit, complete, value, target, ratio, streak } = plant
  const amount =
    habit.type === 'quantity'
      ? `${value ?? 0}/${target}${habit.unit ? ` ${habit.unit}` : ''}`
      : complete
        ? 'done'
        : 'not done'
  const label = `${habit.name}: ${amount}${streak > 0 ? `, ${streak} day streak` : ''}`

  return (
    <div
      className={`garden-plot garden-plot--${plant.mood}${
        plant.streakTier >= 2 ? ' garden-plot--aura' : ''
      }`}
      style={{ color: `var(${habit.color})` }}
      role="listitem"
      aria-label={label}
      title={label}
    >
      <div className="garden-plot__scene">
        <div
          className="garden-plot__plant"
          style={{ animationDelay: `${plant.swayDelay}s` }}
        >
          <div
            className="garden-plot__sprite"
            style={{
              transform: `scale(${plant.mirror ? -plant.scale : plant.scale}, ${plant.scale})`,
            }}
          >
            <PixelSprite sprite={plantSprite(plant.species, plant.stage)} />
          </div>
        </div>
        <div className="garden-plot__soil" aria-hidden="true" />
        {complete && <span className="garden-plot__spark" aria-hidden="true" />}
      </div>
      <span className="garden-plot__name" aria-hidden="true">
        {habit.name}
      </span>
      {habit.type === 'quantity' && <WaterPips ratio={ratio} />}
    </div>
  )
}
