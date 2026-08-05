import type { WorldPoint } from '@pixel-city/domain';

import type { ViewBounds } from './culling.js';
import { footprintBounds } from './footprint.js';
import type { GrayboxPlacement, GrayboxShadowMass } from './graybox-contracts.js';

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
 * Places a caster's masses in the world, as patches of the occluder field.
 *
 * A single `shadowHeightSteps` stamps one flat box over the whole footprint, so
 * a tower with a low storefront podium, a setback, or a slender mass in a wide
 * block casts its full height over ground it does not stand on. Masses describe
 * the parts instead, each a box with its own plan position and the height it
 * stands at, which is also exactly what the height-map baker reads.
 *
 * Patches come back sorted by their top, so a painter stamping them in order
 * leaves the tallest standing, which is what a heightfield means.
 */
export function occluderStamps(
  blockOrigin: Readonly<WorldPoint>,
  masses: readonly Readonly<GrayboxShadowMass>[],
): readonly OccluderStamp[] {
  const stamps: OccluderStamp[] = [];
  for (const mass of masses) {
    if (mass.occludes === false) {
      continue;
    }
    const { minX, minY, widthCells, heightCells, baseSteps, heightSteps } = mass;
    if (
      ![minX, minY, widthCells, heightCells, baseSteps, heightSteps].every((value) =>
        Number.isFinite(value),
      )
    ) {
      throw new RangeError('Shadow mass bounds must be finite.');
    }
    if (widthCells <= 0 || heightCells <= 0) {
      throw new RangeError('Shadow mass width and height must be greater than zero cells.');
    }
    if (baseSteps < 0 || heightSteps < 0) {
      throw new RangeError('Shadow mass heights must be non-negative.');
    }
    if (heightSteps === 0) {
      continue;
    }
    stamps.push({
      x: blockOrigin.x + minX,
      y: blockOrigin.y + minY,
      widthCells,
      heightCells,
      heightSteps: blockOrigin.z + baseSteps + heightSteps,
    });
  }
  return stamps.sort((left, right) => left.heightSteps - right.heightSteps);
}

/**
 * The occluder patches one placement stamps into the field: its authored
 * masses when it has them, one flat box per footprint cell otherwise. Empty
 * for a placement that casts nothing.
 */
export function placementOccluderStamps(
  placement: Readonly<GrayboxPlacement>,
): readonly OccluderStamp[] {
  const lighting = placement.lighting;
  if (lighting?.castsShadow !== true) {
    return [];
  }
  if (lighting.shadowMasses !== undefined) {
    const bounds = footprintBounds(placement.footprint);
    return occluderStamps(
      {
        x: placement.position.x + bounds.minX,
        y: placement.position.y + bounds.minY,
        z: placement.position.z,
      },
      lighting.shadowMasses,
    );
  }
  if (lighting.shadowHeightSteps === undefined) {
    return [];
  }
  const heightSteps = placement.position.z + lighting.shadowHeightSteps;
  return placement.footprint.map((cell) => ({
    x: placement.position.x + cell.x,
    y: placement.position.y + cell.y,
    widthCells: 1,
    heightCells: 1,
    heightSteps,
  }));
}

/** Whether a stamp overlaps an axis-aligned rect of world cells. */
export function stampIntersectsBounds(
  stamp: Readonly<OccluderStamp>,
  bounds: Readonly<ViewBounds>,
): boolean {
  return (
    stamp.x < bounds.maxX &&
    stamp.x + stamp.widthCells > bounds.minX &&
    stamp.y < bounds.maxY &&
    stamp.y + stamp.heightCells > bounds.minY
  );
}

/** Where a stamp lands in the occluder field, in texels. */
export interface OccluderTexelRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/**
 * Places a stamp in the field, never thinner than one texel.
 *
 * Drawn at its true size a sub-texel occluder covers no pixel centre and
 * disappears, so a lamp post or a railing silently stops casting; and a partly
 * covered texel is worse than either, because coverage scales the fill and the
 * occluder reads shorter than it stands. Widening to a whole texel keeps the
 * height honest and puts the shadow where the object is, at the only resolution
 * the field has to say it with.
 */
export function occluderTexelRect(
  stamp: Readonly<OccluderStamp>,
  originX: number,
  originY: number,
  texelsPerCell: number,
): OccluderTexelRect {
  const width = stamp.widthCells * texelsPerCell;
  const height = stamp.heightCells * texelsPerCell;
  const drawnWidth = Math.max(1, width);
  const drawnHeight = Math.max(1, height);
  return {
    x: (stamp.x - originX) * texelsPerCell - (drawnWidth - width) / 2,
    y: (stamp.y - originY) * texelsPerCell - (drawnHeight - height) / 2,
    width: drawnWidth,
    height: drawnHeight,
  };
}
