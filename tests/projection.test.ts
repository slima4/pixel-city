import { createIsometricProjection, WORLD_PROJECTION_CONFIG } from '@pixel-city/domain';
import { describe, expect, it } from 'vitest';

describe('isometric projection', () => {
  const projection = createIsometricProjection(WORLD_PROJECTION_CONFIG);

  it('projects each world axis according to the accepted contract', () => {
    expect(projection.project({ x: 1, y: 0, z: 0 })).toEqual({ x: 32, y: 16 });
    expect(projection.project({ x: 0, y: 1, z: 0 })).toEqual({ x: -32, y: 16 });
    expect(projection.project({ x: 0, y: 0, z: 1 })).toEqual({ x: 0, y: -16 });
  });

  it('round-trips fractional moving positions at a known elevation', () => {
    const worldPoint = { x: 12.25, y: -3.5, z: 4 };
    const restored = projection.unproject(projection.project(worldPoint), worldPoint.z);

    expect(restored.x).toBeCloseTo(worldPoint.x);
    expect(restored.y).toBeCloseTo(worldPoint.y);
    expect(restored.z).toBe(worldPoint.z);
  });

  it('rejects invalid projection dimensions at the boundary', () => {
    expect(() =>
      createIsometricProjection({
        tileWidthPixels: 0,
        tileHeightPixels: 32,
        elevationStepPixels: 16,
      }),
    ).toThrow(RangeError);
  });
});
