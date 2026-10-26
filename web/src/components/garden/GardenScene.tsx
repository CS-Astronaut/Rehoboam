import { useMemo } from 'react'
import { deriveGarden } from '../../lib/garden'
import type { Completions, Habit } from '../../lib/habits'
import { GRASS, MOON, SEEDLING } from '../../lib/gardenSprites'
import { Card } from '../TrackingCard'
import { GardenPlot } from './GardenPlot'
import { PixelSprite } from './PixelSprite'

const DECOR = [
  { left: 6, bottom: 4, scale: 0.85 },
  { left: 12, bottom: 1, scale: 0.65 },
  { left: 20, bottom: 5, scale: 0.75 },
  { left: 76, bottom: 5, scale: 0.8 },
  { left: 90, bottom: 2, scale: 0.65 },
  { left: 96, bottom: 6, scale: 0.85 },
]

const FIREFLIES = [
  { left: 18, top: 62, duration: 6.4, delay: 0.2 },
  { left: 31, top: 52, duration: 7.1, delay: 1.4 },
  { left: 44, top: 66, duration: 5.8, delay: 2.6 },
  { left: 57, top: 48, duration: 6.8, delay: 0.9 },
  { left: 68, top: 59, duration: 7.6, delay: 3.2 },
  { left: 79, top: 44, duration: 6.1, delay: 1.9 },
  { left: 88, top: 63, duration: 7.3, delay: 4.1 },
  { left: 24, top: 74, duration: 6.6, delay: 3.7 },
  { left: 51, top: 78, duration: 5.9, delay: 2.2 },
  { left: 72, top: 72, duration: 6.9, delay: 0.5 },
]

export function GardenScene({
  habits,
  completions,
}: {
  habits: Habit[]
  completions: Record<string, Completions>
}) {
  const garden = useMemo(
    () => deriveGarden(habits, completions),
    [habits, completions],
  )
  const fireflyCount = garden.allBloomed
    ? FIREFLIES.length
    : Math.min(FIREFLIES.length, garden.blooming * 2)

  return (
    <Card
      className={`garden-card !p-0 overflow-hidden${
        garden.allBloomed ? ' garden-card--all' : ''
      }`}
    >
      <div className="garden-sky">
        <div className="garden-stars" aria-hidden="true" />
        <div className="garden-moon" aria-hidden="true">
          <PixelSprite sprite={MOON} className="garden-moon__sprite" />
        </div>
        <div className="garden-hills" aria-hidden="true" />
        <div className="garden-ground" aria-hidden="true" />
        <div className="garden-pond" aria-hidden="true">
          <span />
          <span />
        </div>
        <div className="garden-decor" aria-hidden="true">
          {DECOR.map((tuft, index) => (
            <div
              key={index}
              style={{
                left: `${tuft.left}%`,
                bottom: `${tuft.bottom}px`,
                width: `${28 * tuft.scale}px`,
                height: `${21 * tuft.scale}px`,
              }}
            >
              <PixelSprite sprite={GRASS} />
            </div>
          ))}
        </div>
        <div className="garden-fireflies" aria-hidden="true">
          {FIREFLIES.slice(0, fireflyCount).map((firefly, index) => (
            <span
              key={index}
              style={{
                left: `${firefly.left}%`,
                top: `${firefly.top}%`,
                animationDuration: `${firefly.duration}s`,
                animationDelay: `${firefly.delay}s`,
              }}
            />
          ))}
        </div>

        <div className="garden-content">
          <header className="garden-header">
            <div className="min-w-0">
              <p className="garden-eyebrow">Moonlit Garden</p>
              <p className="garden-summary" aria-live="polite">
                {garden.summary}
              </p>
            </div>
            {garden.total > 0 && (
              <div
                className="garden-count"
                title={`${garden.blooming} blooming, ${garden.growing} growing`}
              >
                <span className="garden-count__value">{garden.blooming}</span>
                <span className="garden-count__total">/ {garden.total}</span>
                <span className="garden-count__label">in bloom</span>
              </div>
            )}
          </header>

          {garden.total > 0 ? (
            <div
              className="garden-grid"
              role="list"
              aria-label="Habit garden"
            >
              {garden.plants.map((plant) => (
                <GardenPlot key={plant.habit.id} plant={plant} />
              ))}
            </div>
          ) : (
            <div className="garden-empty">
              <div className="garden-empty__sprite" aria-hidden="true">
                <PixelSprite sprite={SEEDLING} />
              </div>
              <p>Your garden is waiting for its first seed.</p>
            </div>
          )}
        </div>
      </div>
    </Card>
  )
}
