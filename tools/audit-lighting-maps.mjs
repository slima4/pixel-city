/**
 * Reports how much of each authored sprite its shadow masses fail to describe.
 *
 * The height map is the shadow receiver's only idea of where a pixel sits in
 * space, and a pixel no box claims bakes as zero — street level. That has
 * already produced two visible defects: a storefront podium lit as if it were
 * pavement, and roof clutter shadowing itself. Both were found by eye, months
 * apart. This finds them by counting.
 *
 * Unclaimed pixels split two ways, and only one is a defect:
 *
 *   below-ground-line   drawn pavement under and around the building. Correct
 *                       at zero, and every sprite has some.
 *   above-silhouette    art standing above a box that should have contained it
 *                       — a cornice that overhangs its wall, a sloped roof, a
 *                       railing. Reads as street level to every light.
 *
 * This undercounts, deliberately. A pixel is only called a defect when some
 * box's own column proves it: the box covers that column, and the pixel sits
 * above the silhouette it draws there. Art outside every box's column — a wing
 * nobody described, a sprite drawn wider than its masses — is left as pavement,
 * because at z = 0 the ground plane fills the screen and no geometry here can
 * tell an unmodelled wall from the sidewalk beside it. Tightening the rule to
 * flag it instead was tried and reported each building's own drawn pavement as
 * a defect, which is worse than missing one. Treat the number as a floor.
 *
 * Run: pnpm audit:lighting-maps [-- --map]
 *   --map  print an ASCII silhouette per building, X marking unclaimed art
 */
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

import {
  AUDITED_ASSETS,
  loadBakedManifest,
  MAX_HEIGHT_STEPS,
  projectMasses,
  sampleMasses,
} from './lib/lighting-geometry.mjs';
import { decodePng } from './lib/png.mjs';

const atlasRoot = resolve(import.meta.dirname, '../worlds/prototype/assets/atlases');
const printMap = process.argv.includes('--map');

/** Above this share of a sprite's art standing unmodelled, the bake is wrong. */
const aboveSilhouetteBudget = 0.01;

/**
 * Elevation steps a receiver map may disagree with its own masses by, averaged
 * over the wall pixels the masses claim.
 *
 * A mass-baked map lands at 0.063, which is the eight-bit height channel's own
 * quantization and nothing else. The authored maps run to 0.331. The shophouse
 * that shipped with its roofline traced on the parapet cap read 2.175, so this
 * separates a real error from encoding noise several times over.
 */
const receiverToleranceSteps = 0.5;

/** Share of wall pixels that may carry the wrong surface normal. */
const faceMismatchBudget = 0.05;

/**
 * Defects already found, measured, and consciously carried.
 *
 * An entry is a debt, not a pass. The audit fails on anything worse than the
 * number recorded here and reports anything better, so an exception cannot
 * quietly widen and cannot outlive its fix. Every one of these needs an owner.
 *
 * Both fields are pixel counts rather than shares. A generated map is
 * deterministic, so an integer either matches or something changed, where a
 * float share reports itself stale on its own rounding.
 */
const ACCEPTED = {
  'prototype.corner-store.v1': {
    unmodelled: 197,
    reason:
      'Roof parapet no mass describes. Modelling it was attempted and reverted; ROADMAP Phase 2B known-open.',
  },
  'prototype.apartment-tower.v1': {
    unmodelled: 260,
    reason: 'Same parapet defect as the corner store; ROADMAP Phase 2B known-open.',
  },
  'prototype.setback-block.v1': {
    unmodelled: 6913,
    reason:
      'Tier cornices are drawn wider than the seven masses that model them. Not recorded in ROADMAP alongside the other two parapet defects — needs a decision, not just an exception.',
  },
  'prototype.shophouse-ne.v4': {
    faceWrong: 123487,
    reason:
      'Blender export tags wall normals from the mesh axes rather than the world axes the shader decodes, so every wall lights as though it faced the other way. See build-shophouse-v4.py assign_box_faces and the ray cast around line 238. The NW v5 paired path had the same defect and was fixed; this export was never rechecked.',
  },
  'prototype.shophouse-se.v4': {
    faceWrong: 121223,
    reason: 'Same inverted wall normals as the NE export.',
  },
  'prototype.shophouse-sw.v4': {
    faceWrong: 121580,
    reason: 'Same inverted wall normals as the NE export.',
  },
  'prototype.shophouse-nw.v5': {
    unmodelled: 11896,
    reason:
      'The water tank stands on a lattice frame the art draws between the 17.25-step roof deck and the 19.25-step tank base, and no mass spans that gap since tank-support was dropped. Reads as street level to every light. Restoring an occludes:false support mass is the likely fix, not carrying this.',
  },
};

let failures = 0;
const stale = [];

function budgetFor(assetId, field, measured) {
  const accepted = ACCEPTED[assetId]?.[field];
  if (accepted === undefined) {
    return { accepted: undefined, over: false };
  }
  if (measured < accepted) {
    stale.push(
      `${assetId} ${field}: recorded ${accepted}, now ${measured} — tighten or drop the exception`,
    );
  }
  return { accepted, over: measured > accepted };
}

for (const asset of AUDITED_ASSETS) {
  const {
    anchor,
    blockCells,
    heightFrame,
    masses: sourceMasses,
  } = await loadBakedManifest(asset.assetId);
  const { width, height, pixels } = decodePng(
    await readFile(resolve(atlasRoot, `${asset.atlasId}.png`)),
  );
  const masses = projectMasses(sourceMasses, anchor, blockCells);

  let art = 0;
  let pavement = 0;
  let unmodelled = 0;
  let firstUnmodelledRow;
  let lastUnmodelledRow;
  const rows = [];

  for (let y = 0; y < height; y += 1) {
    let row = '';
    for (let x = 0; x < width; x += 1) {
      if (pixels[(y * width + x) * 4 + 3] < 128) {
        row += ' ';
        continue;
      }
      art += 1;
      const surface = sampleMasses(masses, x, y);
      if (surface.unclaimed === 'below-ground-line') {
        pavement += 1;
        row += '-';
      } else if (surface.unclaimed === 'above-silhouette') {
        unmodelled += 1;
        firstUnmodelledRow ??= y;
        lastUnmodelledRow = y;
        row += 'X';
      } else {
        row += surface.claim === 'top' ? '=' : '.';
      }
    }
    rows.push(row);
  }

  const share = unmodelled / art;
  const unmodelledBudget = budgetFor(asset.assetId, 'unmodelled', unmodelled);
  const overBudget =
    unmodelledBudget.accepted === undefined ? share > aboveSilhouetteBudget : unmodelledBudget.over;
  failures += overBudget ? 1 : 0;
  console.log(`\n${asset.label} — ${asset.atlasId} (${width}x${height})`);
  console.log(`  art pixels          ${art}`);
  console.log(
    `  drawn pavement      ${pavement} (${((pavement / art) * 100).toFixed(1)}%) — expected`,
  );
  console.log(
    `  above silhouette    ${unmodelled} (${(share * 100).toFixed(1)}%)` +
      (unmodelled === 0
        ? ''
        : ` — rows ${firstUnmodelledRow}..${lastUnmodelledRow} ${
            overBudget
              ? 'OVER BUDGET'
              : unmodelledBudget.accepted === undefined
                ? 'within budget'
                : 'carried'
          }`),
  );

  // Does the shipped receiver map say the same thing the masses do? A map baked
  // from these masses must; one exported from Blender or derived from authored
  // height rules is only believed once it agrees.
  if (heightFrame !== undefined) {
    const receiver = decodePng(await readFile(resolve(atlasRoot, `${heightFrame.atlasId}.png`)));
    if (receiver.width !== width || receiver.height !== height) {
      console.log('  receiver map        SIZE MISMATCH against the colour atlas');
      failures += 1;
    } else {
      let walls = 0;
      let absolute = 0;
      let signed = 0;
      let faceWrong = 0;
      for (let y = 0; y < height; y += 1) {
        for (let x = 0; x < width; x += 1) {
          const offset = (y * width + x) * 4;
          if (receiver.pixels[offset + 3] < 128) {
            continue;
          }
          const surface = sampleMasses(masses, x, y);
          if (surface.claim !== 'wall') {
            continue;
          }
          const delta = (receiver.pixels[offset] / 255) * MAX_HEIGHT_STEPS - surface.steps;
          walls += 1;
          signed += delta;
          absolute += Math.abs(delta);
          if (receiver.pixels[offset + 2] !== surface.face) {
            faceWrong += 1;
          }
        }
      }
      const meanAbsolute = walls === 0 ? 0 : absolute / walls;
      const faceShare = walls === 0 ? 0 : faceWrong / walls;
      const faceBudget = budgetFor(asset.assetId, 'faceWrong', faceWrong);
      const heightOver = meanAbsolute > receiverToleranceSteps;
      const faceOver =
        faceBudget.accepted === undefined ? faceShare > faceMismatchBudget : faceBudget.over;
      failures += heightOver || faceOver ? 1 : 0;
      console.log(
        `  receiver height     ${meanAbsolute.toFixed(3)} steps mean error over ${walls} wall px` +
          ` (signed ${(signed / Math.max(walls, 1)).toFixed(3)}) ${heightOver ? 'OVER TOLERANCE' : 'ok'}`,
      );
      console.log(
        `  surface normals     ${(faceShare * 100).toFixed(1)}% of wall pixels disagree ` +
          (faceOver ? 'OVER BUDGET' : faceBudget.accepted === undefined ? 'ok' : 'carried'),
      );
    }
  }
  if (printMap) {
    console.log('  . wall   = top face   - drawn pavement   X unmodelled\n');
    for (const [y, row] of rows.entries()) {
      if (row.trim() !== '') {
        console.log(`${String(y).padStart(4)}|${row}`);
      }
    }
  }
}

// Carried defects print every run on purpose. An exception file nobody reads
// is how three shophouses shipped with inverted wall normals.
const accepted = Object.entries(ACCEPTED);
if (accepted.length > 0) {
  console.log(`\ncarried defects — ${accepted.length} asset(s)`);
  for (const [assetId, entry] of accepted) {
    const what =
      entry.unmodelled !== undefined
        ? `${entry.unmodelled} px unmodelled`
        : `${entry.faceWrong} px with the wrong wall normal`;
    console.log(`  ${assetId} — ${what}`);
    console.log(`    ${entry.reason}`);
  }
}

for (const message of stale) {
  console.log(`\nstale exception — ${message}`);
}

console.log(`\n${failures === 0 ? 'pass' : `review — ${failures} asset(s) worse than recorded`}`);
process.exitCode = failures === 0 ? 0 : 1;
