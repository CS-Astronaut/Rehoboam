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

// Phase 2: floating spore particles for bloom state
function SporeParticles({ color }: { color: string }) {
  return (
    <div className="garden-spores" aria-hidden="true">
      <span style={{ color, animationDelay: '0s' }} />
      <span style={{ color, animationDelay: '0.9s' }} />
      <span style={{ color, animationDelay: '1.8s' }} />
    </div>
  )
}

export function GardenPlot({
  plant,
  onToggle,
  isHovered,
}: {
  plant: GardenPlant
  onToggle?: () => void
  isHovered?: boolean
}) {
  const { habit, complete, value, target, ratio, streak, growthState } = plant
  const cssColor = `var(${habit.color})`
  const amount =
    habit.type === 'quantity'
      ? `${value ?? 0}/${target}${habit.unit ? ` ${habit.unit}` : ''}`
      : complete
        ? 'done'
        : 'not done'
  const label = `${habit.name}: ${amount}${streak > 0 ? `, ${streak} day streak` : ''}`

  // Phase 2: growth state → CSS modifier + sprite stage clamping
  const gsClass = `garden-plot--gs-${growthState}`
  // bloom shows at user's earned stage; dormant/wilted dim it
  const spriteStage = growthState === 'wilted' ? Math.max(0, plant.stage - 1) : plant.stage

  return (
    <div
      className={`garden-plot garden-plot--${plant.mood} ${gsClass}${
        plant.streakTier >= 2 ? ' garden-plot--aura' : ''
      }${isHovered ? ' garden-plot--card-hover' : ''}`}
      style={{ color: cssColor }}
      role="listitem"
      aria-label={label}
      title={label}
    >
      <div
        className={`garden-plot__scene${onToggle ? ' garden-plot--clickable' : ''}`}
        onClick={onToggle}
        role={onToggle ? 'button' : undefined}
        tabIndex={onToggle ? 0 : undefined}
        onKeyDown={onToggle ? (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onToggle() } } : undefined}
      >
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
            <PixelSprite sprite={plantSprite(plant.species, spriteStage)} />
          </div>
        </div>
        <div className="garden-plot__soil" aria-hidden="true" />
        {complete && <span className="garden-plot__spark" aria-hidden="true" />}
        {/* Phase 2: spore particles at bloom (streak >= 14) */}
        {growthState === 'bloom' && <SporeParticles color={cssColor} />}
      </div>

      {/* Phase 1.2: pill label with habit accent border */}
      <span
        className={`garden-plot__name${isHovered ? ' garden-plot__name--bright' : ''}`}
        aria-hidden="true"
        title={habit.name}
        style={{ borderColor: `color-mix(in srgb, ${cssColor} 40%, transparent)` }}
      >
        {habit.name}
      </span>
      {habit.type === 'quantity' && <WaterPips ratio={ratio} />}
    </div>
  )
}
