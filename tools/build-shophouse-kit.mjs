/**
 * Normalizes the four image-generated shophouse studies into runtime sprites.
 *
 * Image generation establishes the material and facade language, but it does
 * not establish scale. Every source is therefore fitted to the same logical
 * canvas and standing-art envelope as the exact 8 x 6 m projection blockout.
 * Sampling is nearest-neighbour and alpha is binary; no generated antialiasing
 * or chroma fringe enters the game atlas.
 *
 * Run: pnpm build:shophouse-kit
 */
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

import { decodePng, encodePng } from './lib/png.mjs';

const sourceRoot = resolve(import.meta.dirname, '../worlds/prototype/assets/sources');
const atlasRoot = resolve(import.meta.dirname, '../worlds/prototype/assets/atlases');
const manifestRoot = resolve(import.meta.dirname, '../worlds/prototype/assets/manifests');

const LOGICAL_SIZE = { width: 449, height: 584 };
const TARGET_BOUNDS = { x: 0, y: 56, width: 449, height: 521 };
const ANCHOR = { x: 224, y: 464 };
const orientations = ['ne', 'se', 'sw', 'nw'];

function alphaBounds(image) {
  let minX = image.width;
  let minY = image.height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < image.height; y += 1) {
    for (let x = 0; x < image.width; x += 1) {
      if (image.pixels[(y * image.width + x) * 4 + 3] < 128) continue;
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x);
      maxY = Math.max(maxY, y);
    }
  }
  if (maxX < minX || maxY < minY) throw new Error('Shophouse source contains no opaque pixels.');
  return { x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1 };
}

function normalize(source) {
  const bounds = alphaBounds(source);
  const output = Buffer.alloc(LOGICAL_SIZE.width * LOGICAL_SIZE.height * 4);
  for (let y = 0; y < TARGET_BOUNDS.height; y += 1) {
    const sourceY =
      bounds.y +
      Math.min(bounds.height - 1, Math.floor((y * bounds.height) / TARGET_BOUNDS.height));
    for (let x = 0; x < TARGET_BOUNDS.width; x += 1) {
      const sourceX =
        bounds.x + Math.min(bounds.width - 1, Math.floor((x * bounds.width) / TARGET_BOUNDS.width));
      const sourceIndex = (sourceY * source.width + sourceX) * 4;
      if (source.pixels[sourceIndex + 3] < 128) continue;
      const outputIndex = ((TARGET_BOUNDS.y + y) * LOGICAL_SIZE.width + TARGET_BOUNDS.x + x) * 4;
      output[outputIndex] = source.pixels[sourceIndex];
      output[outputIndex + 1] = source.pixels[sourceIndex + 1];
      output[outputIndex + 2] = source.pixels[sourceIndex + 2];
      output[outputIndex + 3] = 0xff;
    }
  }
  return { pixels: output, sourceBounds: bounds };
}

function footprint() {
  return Array.from({ length: 6 }, (_, y) =>
    Array.from({ length: 8 }, (_, x) => ({ x, y, occupancy: 'solid' })),
  ).flat();
}

function atlasDocument(atlasId) {
  return {
    schemaVersion: 1,
    atlasId,
    image: `${atlasId}.png`,
    size: LOGICAL_SIZE,
    pixelRatio: 1,
    regions: {
      shophouse: {
        atlasPosition: { x: 0, y: 0 },
        packedSize: LOGICAL_SIZE,
        logicalSize: LOGICAL_SIZE,
        sourceOffset: { x: 0, y: 0 },
        rotated: false,
      },
    },
  };
}

function manifestDocument(orientation, atlasId) {
  return {
    schemaVersion: 1,
    assetId: `prototype.shophouse-${orientation}.v3`,
    bundleId: `prototype.shophouse-${orientation}.v3`,
    kind: 'building',
    defaultLayer: 'structure',
    frame: { atlasId, regionId: 'shophouse' },
    heightFrame: { atlasId: `${atlasId}.height`, regionId: 'shophouse' },
    emissiveFrame: { atlasId: `${atlasId}.emissive`, regionId: 'shophouse' },
    logicalSize: LOGICAL_SIZE,
    anchor: ANCHOR,
    visualBounds: TARGET_BOUNDS,
    interactionBounds: TARGET_BOUNDS,
    // The current runtime validates an authored view but does not rotate
    // footprint, anchor, or receiver geometry. Keep one common lot contract
    // until those three transforms can land atomically.
    footprint: footprint(),
    orientations: [orientation],
    mirrorSafe: false,
    variants: [],
    lighting: {
      castsShadow: true,
      shadowHeightSteps: 15,
      shadowMasses: [
        {
          minX: 0,
          minY: 0,
          widthCells: 8,
          heightCells: 6,
          baseSteps: 0,
          heightSteps: 15,
        },
        {
          minX: 0.85,
          minY: 0.65,
          widthCells: 1.5,
          heightCells: 1.5,
          baseSteps: 15,
          heightSteps: 5,
        },
      ],
      emissive: { color: '#ffb347', intensity: 0.35 },
    },
    tags: [
      'prototype',
      'pixel-art',
      'building',
      'true-scale',
      'production-direction',
      'imagegen-derived',
    ],
  };
}

for (const orientation of orientations) {
  const sourceName = `prototype.shophouse-${orientation}.imagegen.v1.png`;
  const source = decodePng(await readFile(resolve(sourceRoot, sourceName)));
  const { pixels, sourceBounds } = normalize(source);
  const atlasId = `prototype.pixelart.shophouse-${orientation}.v3`;
  await writeFile(
    resolve(atlasRoot, `${atlasId}.png`),
    encodePng(LOGICAL_SIZE.width, LOGICAL_SIZE.height, pixels),
  );
  await writeFile(
    resolve(atlasRoot, `${atlasId}.atlas.json`),
    `${JSON.stringify(atlasDocument(atlasId), null, 2)}\n`,
  );
  await writeFile(
    resolve(manifestRoot, `prototype.shophouse-${orientation}.v3.asset.json`),
    `${JSON.stringify(manifestDocument(orientation, atlasId), null, 2).replace(
      /"orientations": \[\n\s+"(ne|se|sw|nw)"\n\s+\]/,
      '"orientations": ["$1"]',
    )}\n`,
  );
  console.log(
    `${orientation.toUpperCase()} shophouse: ${source.width}x${source.height} source bounds ${sourceBounds.width}x${sourceBounds.height} -> ${LOGICAL_SIZE.width}x${LOGICAL_SIZE.height}`,
  );
}
