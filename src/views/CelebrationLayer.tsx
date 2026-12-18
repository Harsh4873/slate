import type { CSSProperties } from 'react';

export interface CelebrationBurst {
  id: string;
  x: number;
  y: number;
  label: string;
  tier: 'normal' | 'combo' | 'section' | 'perfect';
}

const PARTICLE_COUNT = 12;
const BIG_PARTICLE_COUNT = 22;
const PARTICLE_COLORS = ['#3b82f6', '#10b981', '#f59e0b', '#f97316', '#ec4899', '#8b5cf6'];

function particleStyle(index: number, total: number, spread: number): CSSProperties {
  const angle = (Math.PI * 2 * index) / total + (index % 2 === 0 ? -0.14 : 0.14);
  const distance = spread * (0.72 + ((index * 37) % 10) / 18);
  const dx = Math.round(Math.cos(angle) * distance);
  const dy = Math.round(Math.sin(angle) * distance - 18);
  const color = PARTICLE_COLORS[index % PARTICLE_COLORS.length];
  const rotate = ((index * 67) % 240) - 120;
  return {
    '--dx': `${dx}px`,
    '--dy': `${dy}px`,
    '--rot': `${rotate}deg`,
    '--pcolor': color,
  } as CSSProperties;
}

export function CelebrationLayer({ bursts }: { bursts: CelebrationBurst[] }) {
  if (!bursts.length) return null;
  return (
    <div className="celebration-layer" aria-hidden="true">
      {bursts.map((burst) => {
        const isBig = burst.tier === 'section' || burst.tier === 'perfect';
        const count = isBig ? BIG_PARTICLE_COUNT : PARTICLE_COUNT;
        const spread = burst.tier === 'perfect' ? 115 : burst.tier === 'section' ? 88 : 54;
        const clampedX = Math.max(72, Math.min(window.innerWidth - 72, burst.x));
        const clampedY = Math.max(48, Math.min(window.innerHeight - 48, burst.y));
        return (
          <div
            key={burst.id}
            className={`celebration-burst is-${burst.tier}`}
            style={{ left: `${clampedX}px`, top: `${clampedY}px` }}
          >
            {Array.from({ length: count }, (_, index) => (
              <span
                key={index}
                className={`confetti-piece${index % 3 === 0 ? ' is-dot' : ''}`}
                style={particleStyle(index, count, spread)}
              />
            ))}
            <span className={`xp-pop is-${burst.tier}`}>{burst.label}</span>
          </div>
        );
      })}
    </div>
  );
}
