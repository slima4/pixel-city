/**
 * Measures what each sprite is actually drawn at against the scale its manifest
 * claims.
 *
 * `audit-lighting-maps` asks whether an asset's shadow masses describe its art.
 * This asks the question underneath that one: is the art the right size at all.
 * A sprite can have masses fitted perfectly to it and still be a building drawn
 * for a footprint it does not have, and nothing downstream notices — the world
 * places it on its declared cells, the lighting bakes against its declared
 * boxes, and it simply stands too large beside its neighbours.
 *
 * That is the failure generated art makes by default. An image model reads
 * "four storeys on a 5 × 5 lot" as proportion rather than measurement, and the
 * error only becomes visible once a second asset stands next to the first.
 *
 * Three things are measurable from a flat PNG and a manifest:
 *
 *   envelope    The projection fixes a solid's silhouette: the base diamond,
 *               (w + h) · 32 px wide, swept up by H · 16 px. Art outside it is
 *               drawn to a scale the world does not have. ADR 0002 allows
 *               visual overhang, so this carries a budget rather than a zero.
 *   height      The topmost row the declared masses reach, against the topmost
 *               row the art reaches.
 *   ground line Where the drawn bottom sits against the base diamond.
 *
 * Each of the three is measured over the part of the sprite it can speak for,
 * which is narrower than it first appears:
 *
 * The envelope is only tested at and above the base diamond's centre. Below
 * that line a sprite draws its own pavement and ground contact, which spreads
 * outside the diamond on purpose; every building here has some, and testing it
 * reported that drawn pavement as a scale defect at three times the rate of the
 * real thing.
 *
 * Height comes from projecting the masses rather than from art-geometry.ts's
 * anchor formula. That formula subtracts the whole block's top-face half
 * diamond, which is correct for a solid filling its footprint and wrong for
 * every building whose highest point is a smaller box — a water tank, a
 * setback. It under-reported the apartment tower by 0.9 steps for that reason.
 *
 * The ground line accepts anywhere between the diamond's centre and its lower
 * vertex. A building meets the ground across its whole footprint and bottoms
 * out at the vertex; a lamp post meets it at a point and bottoms out near the
 * centre. Both are ground contact. Ground-detail overlays are exempt because a
 * kerb or marking is deliberately allowed to occupy only one remote edge of
 * its decorative footprint.
 *
 * Door, window, and storey sizes are not measurable here — nothing in a flat
 * PNG says which pixels are a door. Those stay a reference-sheet matter, and
 * ASSET_SPEC section 5 carries the numbers.
 *
 * Run: pnpm audit:asset-scale [-- --map]
 *   --map  print an ASCII silhouette per asset, X marking art outside the
 *          envelope and _ marking the rows below the contact line that are
 *          not tested
 */
import { readdir, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

import {
  footprintBlock,
  orientFootprint,
  orientRectangleInBlock,
} from '../packages/domain/src/orientation.js';

import {
  ELEVATION_STEP_PIXELS,
  projectMasses,
  sampleMasses,
  TILE_HEIGHT,
} from './lib/lighting-geometry.mjs';
import { decodePng } from './lib/png.mjs';

const assetRoot = resolve(import.meta.dirname, '../worlds/prototype/assets');
const manifestRoot = resolve(assetRoot, 'manifests');
const atlasRoot = resolve(assetRoot, 'atlases');
const printMap = process.argv.includes('--map');

/** Above this share of an asset's art outside its envelope, the scale is wrong. */
const envelopeBudget = 0.01;

/** Elevation steps of disagreement between drawn and declared height to accept. */
const heightToleranceSteps = 0.5;

/** Pixels the drawn bottom may sit outside the diamond centre-to-vertex band. */
const groundLineTolerancePixels = 4;

/** Height the manifest claims, in elevation steps above the footprint block. */
function declaredHeightSteps(lighting) {
  const masses = lighting?.shadowMasses;
  if (masses !== undefined && masses.length > 0) {
    return Math.max(...masses.map((mass) => mass.baseSteps + mass.heightSteps));
  }
  return lighting?.shadowHeightSteps ?? 0;
}

/**
 * The highest art row the declared geometry accounts for.
 *
 * A box's top face is a diamond, so its highest pixel is that diamond's upper
 * vertex — half the box's own projected depth above its centre, not the
 * block's. Masses give it exactly; an asset with only a flat `shadowHeightSteps`
 * gets the whole block raised to that height.
 */
function declaredTopRow(manifest, anchorY, cells, heightSteps) {
  const masses = manifest.lighting?.shadowMasses;
  const boxes =
    masses !== undefined && masses.length > 0
      ? masses
      : [
          {
            minX: 0,
            minY: 0,
            widthCells: cells.width,
            heightCells: cells.height,
            baseSteps: 0,
            heightSteps,
          },
        ];
  const projected = projectMasses(boxes, { x: 0, y: anchorY }, cells);
  return Math.min(
    ...projected.map(
      (mass) => mass.centerY - mass.box.heightSteps * ELEVATION_STEP_PIXELS - mass.halfHeight,
    ),
  );
}

/**
 * The envelope, as one box filling the declared footprint at the declared
 * height, projected by the same code the baker and the lighting audit use.
 *
 * This was its own taper calculation until an 8 x 6 building met it. A block's
 * plan shape is a parallelogram whose near corner sits off the centre column
 * unless the block is square, and a hand-rolled symmetric taper both flagged a
 * geometrically exact building and, on the opposite side, granted 32 pixels of
 * overhang it should have caught. Sharing `sampleMasses` means the envelope can
 * only be wrong if the renderer's own geometry is.
 */
function envelopeMass(cells, heightSteps, anchor) {
  return projectMasses(
    [
      {
        minX: 0,
        minY: 0,
        widthCells: cells.width,
        heightCells: cells.height,
        baseSteps: 0,
        heightSteps: Math.max(heightSteps, 0),
      },
    ],
    anchor,
    cells,
  );
}

async function loadRegion(frame) {
  const atlas = JSON.parse(
    await readFile(resolve(atlasRoot, `${frame.atlasId}.atlas.json`), 'utf8'),
  );
  const region = atlas.regions[frame.regionId];
  if (region === undefined) {
    throw new Error(`Atlas ${frame.atlasId} has no region ${frame.regionId}.`);
  }
  const image = decodePng(await readFile(resolve(atlasRoot, atlas.image)));
  return { image, region };
}

/** Alpha of one pixel of a region, in the region's own coordinates. */
function regionAlpha(image, region, x, y) {
  const atlasX = region.atlasPosition.x + x;
  const atlasY = region.atlasPosition.y + y;
  return image.pixels[(atlasY * image.width + atlasX) * 4 + 3];
}

/**
 * The Phase 1 geometric fixture, exempt by ASSET_SPEC section 9: it is a
 * placement fixture rather than artwork, and its markers are deliberately one
 * cube at every scale. Measuring them says nothing about the art.
 */
const fixtureBundleId = 'prototype.placeholders.v1';

const manifestFiles = (await readdir(manifestRoot)).filter((name) => name.endsWith('.asset.json'));
const reports = [];
const skipped = [];

for (const file of manifestFiles) {
  const manifest = JSON.parse(await readFile(resolve(manifestRoot, file), 'utf8'));
  if (manifest.bundleId === fixtureBundleId) {
    skipped.push(`${manifest.assetId} — Phase 1 placement fixture`);
    continue;
  }
  if (manifest.frame === undefined) {
    skipped.push(`${manifest.assetId} — no frame; drawn by the renderer`);
    continue;
  }
  const { image, region } = await loadRegion(manifest.frame);
  const width = region.packedSize.width;
  const height = region.packedSize.height;
  // A single-view asset is already authored for that world direction. Audit
  // the same turned plan the runtime and height-map baker use; multi-view
  // assets retain their canonical NE contract until a placement selects one.
  const orientation = manifest.orientations.length === 1 ? manifest.orientations[0] : 'ne';
  const canonicalBlock = footprintBlock(manifest.footprint);
  const orientedFootprint = orientFootprint(manifest.footprint, orientation);
  const orientedLighting =
    manifest.lighting?.shadowMasses === undefined
      ? manifest.lighting
      : {
          ...manifest.lighting,
          shadowMasses: manifest.lighting.shadowMasses.map((mass) =>
            orientRectangleInBlock(mass, canonicalBlock, orientation),
          ),
        };
  const orientedManifest = {
    ...manifest,
    footprint: orientedFootprint,
    ...(orientedLighting === undefined ? {} : { lighting: orientedLighting }),
  };
  const orientedBlock = footprintBlock(orientedFootprint);
  const cells = { width: orientedBlock.width, height: orientedBlock.height };
  const heightSteps = declaredHeightSteps(orientedLighting);

  // The manifest anchor is in untrimmed logical space; the pixels are in the
  // packed region, so trimming has to come off before the two can be compared.
  const anchorX = manifest.anchor.x - (region.sourceOffset?.x ?? 0);
  const anchorY = manifest.anchor.y - (region.sourceOffset?.y ?? 0);

  let art = 0;
  let outside = 0;
  let topRow;
  let bottomRow;
  let worstRow;
  let worstExcess = 0;
  const rows = [];

  // Below the base diamond's centre a sprite draws its own ground contact and
  // pavement, which spreads outside the diamond by design.
  let standing = 0;

  const envelope = envelopeMass(cells, heightSteps, { x: anchorX, y: anchorY });

  for (let y = 0; y < height; y += 1) {
    const testable = y <= anchorY;
    let row = '';
    for (let x = 0; x < width; x += 1) {
      if (regionAlpha(image, region, x, y) < 128) {
        row += ' ';
        continue;
      }
      art += 1;
      topRow ??= y;
      bottomRow = y;
      if (!testable) {
        row += '_';
        continue;
      }
      standing += 1;
      if (sampleMasses(envelope, x, y).unclaimed === 'above-silhouette') {
        outside += 1;
        // Distance past the envelope's own edge on this row, for the report.
        const excess = Math.abs(x - anchorX) - envelope[0].halfWidth;
        if (excess > worstExcess) {
          worstExcess = excess;
          worstRow = y;
        }
        row += 'X';
      } else {
        row += '.';
      }
    }
    rows.push(row);
  }

  if (art === 0) {
    reports.push({ assetId: manifest.assetId, empty: true, failures: [] });
    continue;
  }

  const halfDiamond = ((cells.width + cells.height) * TILE_HEIGHT) / 4;
  const groundVertexY = anchorY + halfDiamond;
  // Ground contact runs from the diamond's centre to its lower vertex: a
  // building bottoms out at the vertex, a post at the centre.
  const groundLineDelta =
    bottomRow > groundVertexY ? bottomRow - groundVertexY : Math.min(0, bottomRow - anchorY);

  const declaredTop = declaredTopRow(orientedManifest, anchorY, cells, heightSteps);
  const heightDelta = (declaredTop - topRow) / ELEVATION_STEP_PIXELS;
  const drawnSteps = heightSteps + heightDelta;

  const outsideShare = standing === 0 ? 0 : outside / standing;
  const failures = [];
  if (outsideShare > envelopeBudget) {
    failures.push('envelope');
  }
  if (heightSteps === 0) {
    // Nothing to measure against, and silence would let an undeclared solid
    // ship as a flat tile — which is what the placeholder markers are.
    if (drawnSteps > 1) {
      failures.push('undeclared height');
    }
  } else if (Math.abs(heightDelta) > heightToleranceSteps) {
    failures.push('height');
  }
  const groundLineApplicable = manifest.defaultLayer !== 'ground_detail';
  if (groundLineApplicable && Math.abs(groundLineDelta) > groundLineTolerancePixels) {
    failures.push('ground line');
  }

  reports.push({
    assetId: manifest.assetId,
    kind: manifest.kind,
    width,
    height,
    cells,
    heightSteps,
    art,
    standing,
    outside,
    outsideShare,
    worstRow,
    worstExcess,
    drawnSteps,
    heightDelta,
    groundLineDelta,
    groundLineApplicable,
    failures,
    rows,
  });
}

reports.sort((left, right) => left.assetId.localeCompare(right.assetId));

for (const report of reports) {
  if (report.empty) {
    console.log(`\n${report.assetId}\n  no opaque pixels — nothing to measure`);
    continue;
  }
  const meters = (report.drawnSteps / 2).toFixed(1);
  console.log(`\n${report.assetId} — ${report.kind} (${report.width}x${report.height})`);
  console.log(
    `  footprint           ${report.cells.width}x${report.cells.height} cells, declared ${report.heightSteps.toFixed(2)} steps`,
  );
  console.log(
    report.groundLineApplicable
      ? `  drawn height        ${report.drawnSteps.toFixed(1)} steps (${meters} m)` +
          (report.heightSteps === 0
            ? ` — declares no height${report.failures.includes('undeclared height') ? ' BUT STANDS UP' : ''}`
            : ` — ${report.heightDelta >= 0 ? '+' : ''}${report.heightDelta.toFixed(1)} vs declared${
                report.failures.includes('height') ? ' OVER TOLERANCE' : ''
              }`)
      : '  drawn height        flat ground-detail overlay',
  );
  console.log(
    `  outside envelope    ${report.outside}/${report.standing} standing (${(report.outsideShare * 100).toFixed(1)}%)` +
      (report.outside === 0
        ? ''
        : ` — worst ${report.worstExcess.toFixed(0)} px at row ${report.worstRow}${
            report.failures.includes('envelope') ? ' OVER BUDGET' : ''
          }`),
  );
  console.log(
    report.groundLineApplicable
      ? `  ground line         ${report.groundLineDelta >= 0 ? '+' : ''}${report.groundLineDelta.toFixed(0)} px outside the contact band` +
          (report.failures.includes('ground line') ? ' OUT OF TOLERANCE' : '')
      : '  ground line         not applicable to ground-detail overlay',
  );
  if (printMap) {
    console.log('  . inside envelope   X outside   _ below the contact line\n');
    for (const [y, row] of report.rows.entries()) {
      if (row.trim() !== '') {
        console.log(`${String(y).padStart(4)}|${row}`);
      }
    }
  }
}

if (skipped.length > 0) {
  console.log('\nnot measured');
  for (const note of skipped) {
    console.log(`  ${note}`);
  }
}

const failed = reports.filter(({ failures }) => failures.length > 0);
console.log(
  `\n${failed.length === 0 ? 'pass' : `review — ${failed.length} asset(s) off the scale contract`}`,
);
for (const report of failed) {
  console.log(`  ${report.assetId}: ${report.failures.join(', ')}`);
}
process.exitCode = failed.length === 0 ? 0 : 1;
