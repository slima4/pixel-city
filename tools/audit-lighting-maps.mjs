/**
 * Reports how much of each building's art its shadow masses fail to describe.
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
  BAKED_BUILDINGS,
  loadBakedManifest,
  projectMasses,
  sampleMasses,
} from './lib/lighting-geometry.mjs';
import { decodePng } from './lib/png.mjs';

const atlasRoot = resolve(import.meta.dirname, '../worlds/prototype/assets/atlases');
const printMap = process.argv.includes('--map');

/** Above this share of a sprite's art standing unmodelled, the bake is wrong. */
const aboveSilhouetteBudget = 0.01;

let failures = 0;

for (const building of BAKED_BUILDINGS) {
  const { anchor, blockCells, masses: sourceMasses } = await loadBakedManifest(building.assetId);
  const { width, height, pixels } = decodePng(
    await readFile(resolve(atlasRoot, `${building.atlasId}.png`)),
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
  const overBudget = share > aboveSilhouetteBudget;
  failures += overBudget ? 1 : 0;
  console.log(`\n${building.label} — ${building.atlasId} (${width}x${height})`);
  console.log(`  art pixels          ${art}`);
  console.log(
    `  drawn pavement      ${pavement} (${((pavement / art) * 100).toFixed(1)}%) — expected`,
  );
  console.log(
    `  above silhouette    ${unmodelled} (${(share * 100).toFixed(1)}%)` +
      (unmodelled === 0
        ? ''
        : ` — rows ${firstUnmodelledRow}..${lastUnmodelledRow} ${overBudget ? 'OVER BUDGET' : 'within budget'}`),
  );
  if (printMap) {
    console.log('  . wall   = top face   - drawn pavement   X unmodelled\n');
    for (const [y, row] of rows.entries()) {
      if (row.trim() !== '') {
        console.log(`${String(y).padStart(4)}|${row}`);
      }
    }
  }
}

console.log(
  `\n${failures === 0 ? 'pass' : `review — ${failures} building(s) over the ${(aboveSilhouetteBudget * 100).toFixed(0)}% budget`}`,
);
process.exitCode = failures === 0 ? 0 : 1;
