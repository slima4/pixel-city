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

import {
  assetPlanOrientation,
  footprintBlock,
  orientFootprint,
  orientRectangleInBlock,
} from '../../packages/domain/src/orientation.ts';

export const ELEVATION_STEP_PIXELS = 16;
export const MAX_HEIGHT_STEPS = 64;
export const TILE_WIDTH = 64;
export const TILE_HEIGHT = 32;

const manifestRoot = resolve(import.meta.dirname, '../../worlds/prototype/assets/manifests');

/** The authored sprites that carry baked lighting maps, and the atlas each lives in. */
export const BAKED_ASSETS = [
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
  { assetId: 'prototype.person.v1', atlasId: 'prototype.pixelart.person.v1', label: 'person' },
  {
    assetId: 'prototype.shophouse.v1',
    atlasId: 'prototype.pixelart.shophouse.v1',
    label: 'deterministic shophouse',
  },
];

/**
 * Assets whose receiver map is produced somewhere other than this baker — a
 * Blender export, or explicit screen-space height rules.
 *
 * They are audited but never generated: putting them in `BAKED_ASSETS` would
 * make `generate-lighting-maps` overwrite the very maps under review. Keeping
 * them out of the audit is what let a shophouse ship with its walls encoded
 * 2.2 steps low and three more ship with their wall normals inverted.
 */
export const AUTHORED_RECEIVER_ASSETS = [
  {
    assetId: 'prototype.shophouse-ne.v4',
    atlasId: 'prototype.pixelart.shophouse-ne.v4',
    label: 'shophouse NE v4',
  },
  {
    assetId: 'prototype.shophouse-se.v4',
    atlasId: 'prototype.pixelart.shophouse-se.v4',
    label: 'shophouse SE v4',
  },
  {
    assetId: 'prototype.shophouse-sw.v4',
    atlasId: 'prototype.pixelart.shophouse-sw.v4',
    label: 'shophouse SW v4',
  },
  {
    assetId: 'prototype.shophouse-nw.v5',
    atlasId: 'prototype.pixelart.shophouse-nw.v5',
    label: 'shophouse NW v5',
  },
];

/** Everything the lighting audit measures, however its maps were made. */
export const AUDITED_ASSETS = [...BAKED_ASSETS, ...AUTHORED_RECEIVER_ASSETS];

export async function loadBakedManifest(assetId) {
  const manifest = JSON.parse(
    await readFile(resolve(manifestRoot, `${assetId}.asset.json`), 'utf8'),
  );
  const masses = manifest.lighting?.shadowMasses;
  if (masses === undefined || masses.length === 0) {
    throw new Error(`Asset ${assetId} declares no shadow masses to bake.`);
  }
  const orientation = assetPlanOrientation(manifest.orientations);
  const block = footprintBlock(manifest.footprint);
  const footprint = orientFootprint(manifest.footprint, orientation);
  const orientedBlock = footprintBlock(footprint);
  return {
    regionId: manifest.frame.regionId,
    anchor: manifest.anchor,
    blockCells: {
      width: orientedBlock.width,
      height: orientedBlock.height,
    },
    masses: masses.map((mass) => orientRectangleInBlock(mass, block, orientation)),
    heightFrame: manifest.heightFrame,
    emissiveFrame: manifest.emissiveFrame,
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
        // Where the box's near corner sits relative to its centre column. A
        // square box puts it dead centre and an oblong one does not: the plan
        // shape is a parallelogram, and its lowest point slides sideways by
        // half the difference between the box's two plan dimensions.
        skew: ((box.widthCells - box.heightCells) * TILE_WIDTH) / 4,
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
    const offsetX = x - mass.centerX;
    if (Math.abs(offsetX) > mass.halfWidth) {
      continue;
    }
    sawColumn = true;
    // Depth is measured from the near corner, which the skew locates. Measuring
    // it from the centre column instead treats every box as square in plan and
    // slides its ground line by half the difference between its plan
    // dimensions — 16 px for an 8 x 6 building, in opposite directions on the
    // two walls.
    const halfDepth = mass.halfHeight - Math.abs(offsetX - mass.skew) * (TILE_HEIGHT / TILE_WIDTH);
    const groundY = mass.centerY + halfDepth;
    const rooflineY = groundY - mass.box.heightSteps * ELEVATION_STEP_PIXELS;
    // How tall the box's plan shape stands at this column. Twice the near depth
    // only for a square box: the near and far corners sit on opposite sides of
    // the centre, so an oblong box reaches further at columns between them than
    // doubling one side would allow. Understating it clips the far edge of
    // every top face — 32 px into an 8 x 6 roof.
    const planSpan =
      2 * mass.halfHeight -
      (Math.abs(offsetX - mass.skew) + Math.abs(offsetX + mass.skew)) * (TILE_HEIGHT / TILE_WIDTH);
    if (y <= groundY) {
      belowEveryGroundLine = false;
    }
    if (y > groundY || y < rooflineY - planSpan) {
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
        // The two walls part at the near corner, not at the centre column.
        face: steps <= 0 ? 0x00 : x >= mass.centerX + mass.skew ? 0x80 : 0xff,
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
