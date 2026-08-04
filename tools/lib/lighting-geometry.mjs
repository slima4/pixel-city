/**
 * Where a building's authored shadow masses land in its art, and what surface
 * each art pixel therefore sits on.
 *
 * Shared by the baker that writes the height maps and the audit that checks
 * them, so a change to the projection cannot make the two disagree about what
 * the same asset means.
 */
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

export const ELEVATION_STEP_PIXELS = 16;
export const MAX_HEIGHT_STEPS = 64;
export const TILE_WIDTH = 64;
export const TILE_HEIGHT = 32;

const manifestRoot = resolve(import.meta.dirname, '../../worlds/prototype/assets/manifests');

/** The buildings that carry baked lighting maps, and the atlas each lives in. */
export const BAKED_BUILDINGS = [
  { assetId: 'prototype.corner-store.v1', atlasId: 'prototype.pixelart.v1', label: 'corner store' },
  {
    assetId: 'prototype.apartment-tower.v1',
    atlasId: 'prototype.pixelart.tower.v1',
    label: 'apartment tower',
  },
  {
    assetId: 'prototype.setback-block.v1',
    atlasId: 'prototype.pixelart.setback.v1',
    label: 'setback block',
  },
  {
    assetId: 'prototype.awning-shop.v1',
    atlasId: 'prototype.pixelart.awning.v1',
    label: 'awning shop',
  },
  {
    assetId: 'prototype.streetlamp.v1',
    atlasId: 'prototype.pixelart.streetlamp.v1',
    label: 'streetlamp',
  },
];

export async function loadBakedManifest(assetId) {
  const manifest = JSON.parse(
    await readFile(resolve(manifestRoot, `${assetId}.asset.json`), 'utf8'),
  );
  const masses = manifest.lighting?.shadowMasses;
  if (masses === undefined || masses.length === 0) {
    throw new Error(`Asset ${assetId} declares no shadow masses to bake.`);
  }
  return {
    regionId: manifest.frame.regionId,
    anchor: manifest.anchor,
    blockCells: {
      width: Math.max(...manifest.footprint.map(({ x }) => x)) + 1,
      height: Math.max(...manifest.footprint.map(({ y }) => y)) + 1,
    },
    masses,
  };
}

/**
 * Projects the masses into art pixels and puts them in painter's order:
 * whatever stands on top wins over what it stands on, then the nearer of two
 * boxes on the ground wins over the farther, exactly as the artist drew them.
 */
export function projectMasses(masses, anchor, blockCells) {
  return masses
    .map((box) => {
      const offsetCellsX = box.minX + box.widthCells / 2 - blockCells.width / 2;
      const offsetCellsY = box.minY + box.heightCells / 2 - blockCells.height / 2;
      const spanCells = box.widthCells + box.heightCells;
      return {
        box,
        centerX: anchor.x + (offsetCellsX - offsetCellsY) * (TILE_WIDTH / 2),
        centerY:
          anchor.y +
          (offsetCellsX + offsetCellsY) * (TILE_HEIGHT / 2) -
          box.baseSteps * ELEVATION_STEP_PIXELS,
        halfWidth: (spanCells * TILE_WIDTH) / 4,
        halfHeight: (spanCells * TILE_HEIGHT) / 4,
      };
    })
    .sort((left, right) => {
      if (left.box.baseSteps !== right.box.baseSteps) {
        return right.box.baseSteps - left.box.baseSteps;
      }
      const leftDepth = left.box.minX + left.box.widthCells + left.box.minY + left.box.heightCells;
      const rightDepth =
        right.box.minX + right.box.widthCells + right.box.minY + right.box.heightCells;
      return rightDepth - leftDepth;
    });
}

/**
 * The surface an art pixel sits on.
 *
 * A box's silhouette is its top face plus its two visible walls. Below the
 * roofline a pixel climbs with its art column; across the top face it sits at
 * the box's own height, because going up the screen there moves away from the
 * camera rather than upward.
 *
 * Returns `claim: 'wall' | 'top' | 'ground'`, and for an unclaimed pixel
 * whether it fell below every box's ground line (drawn pavement, expected) or
 * above one's silhouette (geometry no box describes, a defect).
 */
export function sampleMasses(masses, x, y) {
  let sawColumn = false;
  let belowEveryGroundLine = true;
  for (const mass of masses) {
    const offsetX = Math.abs(x - mass.centerX);
    if (offsetX > mass.halfWidth) {
      continue;
    }
    sawColumn = true;
    const halfDepth = mass.halfHeight - offsetX * (TILE_HEIGHT / TILE_WIDTH);
    const groundY = mass.centerY + halfDepth;
    const rooflineY = groundY - mass.box.heightSteps * ELEVATION_STEP_PIXELS;
    if (y <= groundY) {
      belowEveryGroundLine = false;
    }
    if (y > groundY || y < rooflineY - 2 * halfDepth) {
      continue;
    }
    if (y >= rooflineY) {
      const steps = mass.box.baseSteps + (groundY - y) / ELEVATION_STEP_PIXELS;
      // Anything at or below its own ground line is drawn pavement, not a wall:
      // tagging it as one would shade it by the light's angle and start its
      // shadow ray a quarter cell out along a normal it lacks.
      return {
        claim: steps <= 0 ? 'ground' : 'wall',
        steps,
        face: steps <= 0 ? 0x00 : x >= mass.centerX ? 0x80 : 0xff,
      };
    }
    return { claim: 'top', steps: mass.box.baseSteps + mass.box.heightSteps, face: 0x00 };
  }
  return {
    claim: 'ground',
    steps: 0,
    face: 0x00,
    unclaimed: sawColumn && !belowEveryGroundLine ? 'above-silhouette' : 'below-ground-line',
  };
}
