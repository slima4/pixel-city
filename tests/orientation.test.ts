import type { CardinalOrientation } from '@pixel-city/domain';
import {
  assetPlanOrientation,
  footprintBlock,
  inverseOrientation,
  orientedBlockSize,
  orientFootprint,
  orientPointInBlock,
  orientRectangleInBlock,
  orientVector,
} from '@pixel-city/domain';
import { describe, expect, it } from 'vitest';

const ORIENTATIONS: readonly CardinalOrientation[] = ['ne', 'se', 'sw', 'nw'];

const footprint = Array.from({ length: 6 }, (_, y) =>
  Array.from({ length: 8 }, (_, x) => ({ x, y, occupancy: 'solid' as const })),
).flat();
const block = footprintBlock(footprint);

describe('orientation geometry', () => {
  it.each([
    ['ne', 8, 6],
    ['se', 6, 8],
    ['sw', 8, 6],
    ['nw', 6, 8],
  ] as const)('turns an 8 x 6 lot to %s as %d x %d', (orientation, width, height) => {
    const result = footprintBlock(orientFootprint(footprint, orientation));
    expect(result).toEqual({ minX: 0, minY: 0, width, height });
    expect(orientedBlockSize(block, orientation)).toEqual({ width, height });
  });

  it('turns an off-centre rooftop mass into each world orientation', () => {
    const tank = { minX: 0.85, minY: 0.65, widthCells: 1.5, heightCells: 1.5 };
    expect(orientRectangleInBlock(tank, block, 'ne')).toMatchObject({ minX: 0.85, minY: 0.65 });
    const se = orientRectangleInBlock(tank, block, 'se');
    const sw = orientRectangleInBlock(tank, block, 'sw');
    const nw = orientRectangleInBlock(tank, block, 'nw');
    expect(se.minX).toBeCloseTo(3.85);
    expect(se.minY).toBeCloseTo(0.85);
    expect(sw.minX).toBeCloseTo(5.65);
    expect(sw.minY).toBeCloseTo(3.85);
    expect(nw.minX).toBeCloseTo(0.65);
    expect(nw.minY).toBeCloseTo(5.65);
  });

  it('turns points around block edges and vectors around the origin', () => {
    expect(orientPointInBlock({ x: 0.5, y: 0.25 }, block, 'se')).toEqual({ x: 5.75, y: 0.5 });
    expect(orientVector({ x: 1, y: 0 }, 'se')).toEqual({ x: 0, y: 1 });
    expect(orientVector({ x: 1, y: 0 }, 'nw')).toEqual({ x: 0, y: -1 });
  });

  it('turns a single-view plan to its own direction and leaves a multi-view one alone', () => {
    expect(assetPlanOrientation(['nw'])).toBe('nw');
    expect(assetPlanOrientation(['se'])).toBe('se');
    expect(assetPlanOrientation(['ne', 'se', 'sw', 'nw'])).toBe('ne');
    expect(assetPlanOrientation([])).toBe('ne');
  });

  it.each(ORIENTATIONS)('undoes the %s turn so a baked plan survives the round trip', (turn) => {
    // What the packaging tools rely on: bake the inverse, let the runtime turn
    // it back, and the masses land exactly where they were measured.
    const tank = { minX: 0.85, minY: 0.65, widthCells: 1.5, heightCells: 0.75 };
    const baked = orientRectangleInBlock(tank, block, inverseOrientation(turn));
    const restored = orientRectangleInBlock(
      baked,
      footprintBlock(orientFootprint(footprint, turn)),
      turn,
    );

    expect(restored.minX).toBeCloseTo(tank.minX);
    expect(restored.minY).toBeCloseTo(tank.minY);
    expect(restored.widthCells).toBeCloseTo(tank.widthCells);
    expect(restored.heightCells).toBeCloseTo(tank.heightCells);
  });

  it('refuses an orientation it cannot turn instead of returning undefined', () => {
    const bogus = 'up' as CardinalOrientation;

    expect(() => orientVector({ x: 1, y: 0 }, bogus)).toThrow(RangeError);
    expect(() => orientPointInBlock({ x: 1, y: 0 }, block, bogus)).toThrow(RangeError);
    expect(() => orientedBlockSize(block, bogus)).toThrow(RangeError);
    expect(() =>
      orientRectangleInBlock({ minX: 0, minY: 0, widthCells: 1, heightCells: 1 }, block, bogus),
    ).toThrow(RangeError);
    expect(() => orientFootprint(footprint, bogus)).toThrow(RangeError);
  });
});
