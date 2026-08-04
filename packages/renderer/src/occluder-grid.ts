import type { WorldPoint } from '@pixel-city/domain';

import type { GrayboxShadowHeightGrid } from './graybox-contracts.js';

/** Upper bound on grid resolution; the occluder field itself caps at 16 texels per cell. */
export const MAX_SHADOW_GRID_SAMPLES_PER_CELL = 8;

/** One axis-aligned patch of the occluder field, in world cells. */
export interface OccluderStamp {
  readonly x: number;
  readonly y: number;
  readonly widthCells: number;
  readonly heightCells: number;
  /** Top of the column at this patch, in elevation steps above the world origin. */
  readonly heightSteps: number;
}

/**
 * Expands a caster's authored height grid into occluder-field patches.
 *
 * A single `shadowHeightSteps` stamps one flat box over the whole footprint,
 * so a tower with a low storefront annex, a setback, or a slender mass in a
 * wide block casts its full height over cells it does not occupy. The grid
 * carries a height per sub-cell sample instead, which is what lets those
 * shapes cast what they actually are.
 *
 * Samples run row-major from the block's minimum corner, `x` fastest. A zero
 * sample casts nothing and is dropped. Patches come back sorted by height so
 * a painter stamping them in order leaves the tallest occluder standing,
 * which is what a heightfield means.
 */
export function occluderStamps(
  blockOrigin: Readonly<WorldPoint>,
  widthCells: number,
  heightCells: number,
  grid: Readonly<GrayboxShadowHeightGrid>,
): readonly OccluderStamp[] {
  const { samplesPerCell, heightSteps } = grid;
  if (
    !Number.isInteger(samplesPerCell) ||
    samplesPerCell < 1 ||
    samplesPerCell > MAX_SHADOW_GRID_SAMPLES_PER_CELL
  ) {
    throw new RangeError(
      `Shadow height grid resolution must be an integer from 1 through ${MAX_SHADOW_GRID_SAMPLES_PER_CELL}.`,
    );
  }
  const columns = widthCells * samplesPerCell;
  const rows = heightCells * samplesPerCell;
  if (heightSteps.length !== columns * rows) {
    throw new RangeError(
      `Shadow height grid for a ${widthCells}×${heightCells} block at ${samplesPerCell} samples per cell needs ${columns * rows} heights, got ${heightSteps.length}.`,
    );
  }

  const size = 1 / samplesPerCell;
  const stamps: OccluderStamp[] = [];
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      const sample = heightSteps[row * columns + column] ?? 0;
      if (!Number.isFinite(sample) || sample < 0) {
        throw new RangeError('Shadow height grid samples must be finite and non-negative.');
      }
      if (sample === 0) {
        continue;
      }
      stamps.push({
        x: blockOrigin.x + column * size,
        y: blockOrigin.y + row * size,
        widthCells: size,
        heightCells: size,
        heightSteps: blockOrigin.z + sample,
      });
    }
  }
  return stamps.sort((left, right) => left.heightSteps - right.heightSteps);
}
