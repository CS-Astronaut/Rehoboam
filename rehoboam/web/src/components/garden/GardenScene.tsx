import { useMemo } from 'react'
import { deriveGarden } from '../../lib/garden'
import type { Completions, Habit } from '../../lib/habits'
import { MOON, SEEDLING } from '../../lib/gardenSprites'
import { Card } from '../TrackingCard'
import { GardenPlot } from './GardenPlot'
import { PixelSprite } from './PixelSprite'

// Sakura petal positions (static + animated)
const PETALS = [
  { left: 8,  top: 30, delay: 0,   duration: 8,   drift: 40, size: 5 },
  { left: 18, top: 15, delay: 1.2, duration: 9.5, drift: 55, size: 4 },
  { left: 30, top: 5,  delay: 2.4, duration: 7.8, drift: 35, size: 6 },
  { left: 42, top: 22, delay: 0.7, duration: 10,  drift: 48, size: 4 },
  { left: 55, top: 10, delay: 3.1, duration: 8.5, drift: 42, size: 5 },
  { left: 65, top: 35, delay: 1.8, duration: 9,   drift: 38, size: 3 },
  { left: 75, top: 18, delay: 4.2, duration: 7.5, drift: 50, size: 5 },
  { left: 85, top: 8,  delay: 2.9, duration: 8.8, drift: 44, size: 4 },
  { left: 92, top: 25, delay: 0.4, duration: 9.2, drift: 36, size: 6 },
  { left: 12, top: 50, delay: 5.1, duration: 8.1, drift: 52, size: 3 },
  { left: 48, top: 45, delay: 3.7, duration: 7.3, drift: 40, size: 5 },
  { left: 70, top: 55, delay: 1.5, duration: 9.8, drift: 46, size: 4 },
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

const LOTUS_PADS = [
  { right: 22, bottom: 8,  size: 18 },
  { right: 12, bottom: 3,  size: 14 },
  { right: 30, bottom: 1,  size: 12 },
]

// Sakura tree SVG (pixel-art style, CSS-animated branches + blossoms)
function SakuraTree({ allBloomed }: { allBloomed: boolean }) {
  return (
    <div className={`sakura-tree${allBloomed ? ' sakura-tree--full' : ''}`} aria-hidden="true">
      <svg viewBox="0 0 80 120" shapeRendering="crispEdges" className="sakura-tree__svg">
        {/* trunk */}
        <rect x="36" y="90" width="8"  height="30" fill="#5c3d2e" />
        <rect x="35" y="75" width="10" height="18" fill="#6b4a35" />
        <rect x="34" y="60" width="12" height="18" fill="#7a5240" />
        {/* main branches */}
        <rect x="20" y="62" width="16" height="4" fill="#6b4a35" />
        <rect x="16" y="58" width="6"  height="6" fill="#7a5240" />
        <rect x="44" y="62" width="16" height="4" fill="#6b4a35" />
        <rect x="58" y="56" width="6"  height="8" fill="#7a5240" />
        <rect x="30" y="48" width="4"  height="14" fill="#7a5240" />
        <rect x="46" y="48" width="4"  height="14" fill="#7a5240" />
        {/* blossom clusters — pink pixel clouds */}
        {/* left cluster */}
        <rect x="4"  y="38" width="28" height="28" rx="4" fill="#e8a0b0" opacity="0.85" />
        <rect x="2"  y="42" width="24" height="20" rx="3" fill="#f2b8c6" opacity="0.7" />
        <rect x="8"  y="36" width="20" height="16" rx="3" fill="#fcccd8" opacity="0.75" />
        {/* right cluster */}
        <rect x="48" y="34" width="30" height="28" rx="4" fill="#e8a0b0" opacity="0.85" />
        <rect x="52" y="38" width="26" height="22" rx="3" fill="#f2b8c6" opacity="0.7" />
        <rect x="50" y="32" width="22" height="18" rx="3" fill="#fcccd8" opacity="0.75" />
        {/* top center cluster */}
        <rect x="22" y="22" width="36" height="30" rx="5" fill="#e8a0b0" opacity="0.9" />
        <rect x="18" y="26" width="32" height="24" rx="4" fill="#f2b8c6" opacity="0.75" />
        <rect x="24" y="18" width="32" height="24" rx="4" fill="#fcccd8" opacity="0.8" />
        {/* highlight dots (blooms) */}
        <rect x="10" y="44" width="4" height="4" fill="#fde8f0" opacity="0.9" />
        <rect x="20" y="36" width="4" height="4" fill="#fde8f0" opacity="0.9" />
        <rect x="32" y="24" width="4" height="4" fill="#fde8f0" opacity="0.9" />
        <rect x="44" y="30" width="4" height="4" fill="#fde8f0" opacity="0.9" />
        <rect x="58" y="40" width="4" height="4" fill="#fde8f0" opacity="0.9" />
        <rect x="26" y="46" width="3" height="3" fill="#fde8f0" opacity="0.8" />
        <rect x="50" y="44" width="3" height="3" fill="#fde8f0" opacity="0.8" />
      </svg>
    </div>
  )
}

// Torii gate (iconic red gate in the background)
function ToriiGate() {
  return (
    <div className="torii-gate" aria-hidden="true">
      <svg viewBox="0 0 60 70" shapeRendering="crispEdges" className="torii-gate__svg">
        {/* pillars */}
        <rect x="5"  y="28" width="6" height="42" fill="#c0392b" />
        <rect x="49" y="28" width="6" height="42" fill="#c0392b" />
        {/* top beam (kasagi) */}
        <rect x="0"  y="10" width="60" height="6"  fill="#922b21" />
        <rect x="1"  y="7"  width="58" height="5"  fill="#c0392b" />
        {/* curve ends */}
        <rect x="0"  y="6"  width="8"  height="3"  fill="#c0392b" />
        <rect x="52" y="6"  width="8"  height="3"  fill="#c0392b" />
        {/* second beam (nuki) */}
        <rect x="7"  y="22" width="46" height="5"  fill="#c0392b" />
        {/* beam end caps */}
        <rect x="3"  y="21" width="6"  height="7"  fill="#922b21" />
        <rect x="51" y="21" width="6"  height="7"  fill="#922b21" />
      </svg>
    </div>
  )
}

// Bamboo stalks on the right edge
function BambooStalk({ left, height, delay }: { left: number; height: number; delay: number }) {
  const segments = Math.floor(height / 16)
  return (
    <div
      className="bamboo-stalk"
      style={{ left: `${left}%`, height: `${height}px`, animationDelay: `${delay}s` }}
      aria-hidden="true"
    >
      <svg viewBox={`0 0 10 ${height}`} shapeRendering="crispEdges" style={{ width: '10px', height: `${height}px` }}>
        {Array.from({ length: segments }, (_, i) => {
          const y = i * 16
          return (
            <g key={i}>
              <rect x="2" y={y}     width="6" height="14" fill="#4a7c3f" />
              <rect x="2" y={y + 13} width="6" height="3"  fill="#3a6130" />
              {/* leaf */}
              {i % 2 === 0 && <rect x="7" y={y + 4} width="8" height="3" fill="#5a9c4a" opacity="0.8" />}
              {i % 2 === 1 && <rect x="-5" y={y + 8} width="8" height="3" fill="#5a9c4a" opacity="0.8" />}
            </g>
          )
        })}
      </svg>
    </div>
  )
}

export function GardenScene({
  habits,
  completions,
  hoveredHabitId,
  onToggleHabit,
}: {
  habits: Habit[]
  completions: Record<string, Completions>
  hoveredHabitId?: string | null
  onToggleHabit?: (habitId: string) => void
}) {
  const garden = useMemo(
    () => deriveGarden(habits, completions),
    [habits, completions],
  )

  const fireflyCount = garden.total === 0
    ? 0
    : Math.round((garden.blooming / garden.total) * FIREFLIES.length)

  return (
    <Card
      className={`garden-card !p-0 overflow-hidden${
        garden.allBloomed ? ' garden-card--all' : ''
      }`}
    >
      <div className="garden-sky">
        {/* Night sky stars */}
        <div className="garden-stars" aria-hidden="true" />

        {/* Moon */}
        <div className="garden-moon" aria-hidden="true">
          <PixelSprite sprite={MOON} className="garden-moon__sprite" />
        </div>

        {/* Shooting star when all bloomed */}
        {garden.allBloomed && <div className="garden-shooting-star" aria-hidden="true" />}

        {/* Distant mountain silhouettes */}
        <div className="garden-mountains" aria-hidden="true" />

        {/* Torii gate — background landmark */}
        <ToriiGate />

        {/* Sakura tree — left side */}
        <SakuraTree allBloomed={garden.allBloomed} />

        {/* Bamboo grove — right side */}
        <BambooStalk left={83} height={96}  delay={0}   />
        <BambooStalk left={87} height={112} delay={0.4} />
        <BambooStalk left={91} height={88}  delay={0.8} />
        <BambooStalk left={95} height={104} delay={1.2} />

        {/* Ground */}
        <div className="garden-ground" aria-hidden="true" />

        {/* Pond */}
        <div className={`garden-pond${garden.allBloomed ? ' garden-pond--bloom' : ''}`} aria-hidden="true">
          <span />
          <span />
          {garden.allBloomed && LOTUS_PADS.map((lp, i) => (
            <span
              key={i}
              className="garden-lotus"
              style={{ right: `${lp.right}px`, bottom: `${lp.bottom}px`, width: `${lp.size}px`, height: `${lp.size * 0.4}px` }}
            />
          ))}
        </div>

        {/* Samurai sprite with alpha transparency */}
        <div className="garden-samurai" aria-hidden="true">
          <picture>
            <source srcSet="/samurai.webp" type="image/webp" />
            <img
              src="/samurai.png"
              alt=""
              className="garden-samurai__sprite"
            />
          </picture>
        </div>

        {/* Falling sakura petals */}
        <div className="garden-petals" aria-hidden="true">
          {PETALS.map((p, i) => (
            <span
              key={i}
              className="garden-petal"
              style={{
                left: `${p.left}%`,
                top: `${p.top}%`,
                width: `${p.size}px`,
                height: `${p.size * 0.7}px`,
                animationDuration: `${p.duration}s`,
                animationDelay: `${p.delay}s`,
                '--petal-drift': `${p.drift}px`,
              } as React.CSSProperties}
            />
          ))}
        </div>

        {/* Fireflies */}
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

        {/* Content overlay */}
        <div className="garden-content">
          <header className="garden-header">
            <div className="min-w-0">
              <p className="garden-eyebrow">月光の庭 · Moonlit Garden</p>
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
            <div className="garden-grid" role="list" aria-label="Habit garden">
              {garden.plants.map((plant) => (
                <GardenPlot
                  key={plant.habit.id}
                  plant={plant}
                  isHovered={hoveredHabitId === plant.habit.id}
                  onToggle={onToggleHabit ? () => onToggleHabit(plant.habit.id) : undefined}
                />
              ))}
            </div>
          ) : (
            <div className="garden-empty">
              <div className="garden-empty__sprite" aria-hidden="true">
                <PixelSprite sprite={SEEDLING} />
              </div>
              <p>Your garden awaits its first seed.</p>
            </div>
          )}
        </div>
      </div>
    </Card>
  )
}
