import {
  footprintBlock,
  orientedBlockSize,
  orientFootprint,
  orientPointInBlock,
  orientRectangleInBlock,
  orientVector,
} from '@pixel-city/domain';
import { describe, expect, it } from 'vitest';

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
});
