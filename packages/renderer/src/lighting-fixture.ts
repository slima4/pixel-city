import { createDenseGrayboxFixture } from './dense-fixture.js';
import type { GrayboxChunk, GrayboxLightingState } from './graybox-contracts.js';

const lightColors = ['#ffb65c', '#79b8ff', '#ff6f91', '#8dffb3'] as const;

export interface LightingFixtureOptions {
  readonly stress?: boolean;
}

export type LightingFixtureTime = 'day' | 'sunset' | 'night';

const ambientByTime: Readonly<Record<LightingFixtureTime, GrayboxLightingState['ambient']>> = {
  day: { color: '#ffffff', intensity: 0.92 },
  sunset: { color: '#d98262', intensity: 0.62 },
  night: { color: '#263451', intensity: 0.22 },
};

export function createLightingGrayboxFixture(
  options: Readonly<LightingFixtureOptions> = {},
): readonly GrayboxChunk[] {
  const size = options.stress === true ? 16 : 8;
  return createDenseGrayboxFixture({ radius: 0, columns: size, rows: size, lighting: true });
}

export function createLightingFixtureState(
  phase = 0,
  lightCount = 8,
  time: LightingFixtureTime = 'night',
): GrayboxLightingState {
  if (!Number.isInteger(lightCount) || lightCount < 1 || lightCount > 32) {
    throw new RangeError('Lighting fixture count must be an integer from 1 through 32.');
  }
  const stress = lightCount > 8;
  const columns = stress ? 8 : 4;
  return {
    ambient: ambientByTime[time],
    quantizationBands: 6,
    lights: Array.from({ length: lightCount }, (_, index) => {
      const column = index % columns;
      const row = Math.floor(index / columns);
      const isSpot = index % 4 === 3;
      const animatedAngle = phase + index * 0.37;
      return {
        id: `lighting.fixture.${index.toString().padStart(2, '0')}`,
        kind: isSpot ? ('spot' as const) : ('point' as const),
        position: {
          x: (stress ? 2 + column * 4 : 1 + column * 4) + (index < 4 ? Math.cos(animatedAngle) : 0),
          y: (stress ? 3 + row * 8 : 2 + row * 8) + (index < 4 ? Math.sin(animatedAngle) : 0),
          z: isSpot ? 2 : 4,
        },
        color: lightColors[index % lightColors.length] ?? '#ffffff',
        intensity: 0.38 + (index % 3) * 0.08,
        radiusCells: (stress ? 4.5 : 3.5) + (index % 3) * 0.5,
        castsShadows: index < (stress ? 8 : 4),
        ...(isSpot
          ? {
              direction: { x: Math.cos(animatedAngle), y: Math.sin(animatedAngle) },
              coneAngleDegrees: 54,
            }
          : {}),
      };
    }),
  };
}
