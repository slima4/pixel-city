/**
 * Draws the generated Phase 2 street modules and transparent crossing and kerb
 * overlays. Vehicle and vegetation art are intentionally absent until their
 * replacement direction is approved.
 *
 * Run: pnpm draw:scale-kit
 */
import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

import { fillPolygon } from './lib/iso-shapes.mjs';
import { ELEVATION_STEP_PIXELS, TILE_HEIGHT, TILE_WIDTH } from './lib/lighting-geometry.mjs';
import { encodePng } from './lib/png.mjs';
import { LANE_WIDTH_CELLS, SIDEWALK_WIDTH_CELLS } from './lib/scale-kit.mjs';

const atlasRoot = resolve(import.meta.dirname, '../worlds/prototype/assets/atlases');
const margin = 8;

const assets = [
  {
    atlasId: 'prototype.pixelart.lane-ew.v1',
    regionId: 'lane_ew',
    footprint: { width: 1, depth: LANE_WIDTH_CELLS },
    masses: [
      {
        minX: 0,
        minY: 0,
        widthCells: 1,
        heightCells: LANE_WIDTH_CELLS,
        baseSteps: 0,
        heightSteps: 0,
        colors: { top: '#36383d', se: '#36383d', sw: '#36383d', edge: '#485660' },
      },
    ],
  },
  {
    atlasId: 'prototype.pixelart.lane-ns.v1',
    regionId: 'lane_ns',
    footprint: { width: LANE_WIDTH_CELLS, depth: 1 },
    masses: [
      {
        minX: 0,
        minY: 0,
        widthCells: LANE_WIDTH_CELLS,
        heightCells: 1,
        baseSteps: 0,
        heightSteps: 0,
        colors: { top: '#36383d', se: '#36383d', sw: '#36383d', edge: '#485660' },
      },
    ],
  },
  {
    atlasId: 'prototype.pixelart.sidewalk-ew.v1',
    regionId: 'sidewalk_ew',
    footprint: { width: 1, depth: SIDEWALK_WIDTH_CELLS },
    masses: [
      {
        minX: 0,
        minY: 0,
        widthCells: 1,
        heightCells: SIDEWALK_WIDTH_CELLS,
        baseSteps: 0,
        heightSteps: 0,
        colors: { top: '#968b82', se: '#968b82', sw: '#968b82', edge: '#a6826f' },
      },
    ],
  },
  {
    atlasId: 'prototype.pixelart.sidewalk-ns.v1',
    regionId: 'sidewalk_ns',
    footprint: { width: SIDEWALK_WIDTH_CELLS, depth: 1 },
    masses: [
      {
        minX: 0,
        minY: 0,
        widthCells: SIDEWALK_WIDTH_CELLS,
        heightCells: 1,
        baseSteps: 0,
        heightSteps: 0,
        colors: { top: '#968b82', se: '#968b82', sw: '#968b82', edge: '#a6826f' },
      },
    ],
  },
  {
    atlasId: 'prototype.pixelart.crosswalk-ew.v1',
    regionId: 'crosswalk_ew',
    footprint: { width: 2, depth: 6 },
    overlays: [0.12, 0.62, 1.12, 1.62].map((minX) => ({
      minX,
      minY: 0.3,
      widthCells: 0.26,
      depthCells: 5.4,
      color: '#d8cbb5',
    })),
  },
  {
    atlasId: 'prototype.pixelart.crosswalk-ns.v1',
    regionId: 'crosswalk_ns',
    footprint: { width: 6, depth: 2 },
    overlays: [0.12, 0.62, 1.12, 1.62].map((minY) => ({
      minX: 0.3,
      minY,
      widthCells: 5.4,
      depthCells: 0.26,
      color: '#d8cbb5',
    })),
  },
  ...[
    ['north', { minX: 0.04, minY: 0.04, widthCells: 0.92, depthCells: 0.08 }],
    ['south', { minX: 0.04, minY: 0.88, widthCells: 0.92, depthCells: 0.08 }],
    ['west', { minX: 0.04, minY: 0.04, widthCells: 0.08, depthCells: 0.92 }],
    ['east', { minX: 0.88, minY: 0.04, widthCells: 0.08, depthCells: 0.92 }],
  ].map(([edge, overlay]) => ({
    atlasId: `prototype.pixelart.kerb-${edge}.v1`,
    regionId: `kerb_${edge}`,
    footprint: { width: 1, depth: 1 },
    overlays: [{ ...overlay, color: '#d8cbb5' }],
  })),
];

function rgba(hex) {
  const value = Number.parseInt(hex.slice(1), 16);
  return [(value >> 16) & 0xff, (value >> 8) & 0xff, value & 0xff, 0xff];
}

function draw(asset) {
  const span = asset.footprint.width + asset.footprint.depth;
  const halfWidth = (span * TILE_WIDTH) / 4;
  const halfHeight = (span * TILE_HEIGHT) / 4;
  const topSteps = Math.max(
    0,
    ...(asset.masses ?? []).map((mass) => mass.baseSteps + mass.heightSteps),
  );
  const width = halfWidth * 2 + margin * 2 + 1;
  const height = halfHeight * 2 + topSteps * ELEVATION_STEP_PIXELS + margin * 2 + 1;
  const anchor = {
    x: margin + halfWidth,
    y: margin + topSteps * ELEVATION_STEP_PIXELS + halfHeight,
  };
  const pixels = Buffer.alloc(width * height * 4);

  const plot = (x, y, color) => {
    const px = Math.round(x);
    const py = Math.round(y);
    if (px < 0 || py < 0 || px >= width || py >= height) return;
    pixels.set(color, (py * width + px) * 4);
  };
  const project = (cellX, cellY, steps = 0) => ({
    x: anchor.x + (cellX - cellY) * (TILE_WIDTH / 2),
    y: anchor.y + (cellX + cellY) * (TILE_HEIGHT / 2) - steps * ELEVATION_STEP_PIXELS,
  });

  for (const mass of asset.masses ?? []) {
    const left = mass.minX - asset.footprint.width / 2;
    const top = mass.minY - asset.footprint.depth / 2;
    const right = left + mass.widthCells;
    const bottom = top + mass.heightCells;
    const base = [
      project(left, top, mass.baseSteps),
      project(right, top, mass.baseSteps),
      project(right, bottom, mass.baseSteps),
      project(left, bottom, mass.baseSteps),
    ];
    const lift = mass.heightSteps * ELEVATION_STEP_PIXELS;
    const roof = base.map(({ x, y }) => ({ x, y: y - lift }));
    const colors = Object.fromEntries(
      Object.entries(mass.colors).map(([key, value]) => [key, rgba(value)]),
    );
    fillPolygon(plot, [base[1], base[2], roof[2], roof[1]], colors.se, colors.edge);
    fillPolygon(plot, [base[2], base[3], roof[3], roof[2]], colors.sw, colors.edge);
    fillPolygon(plot, roof, colors.top, colors.edge);
  }

  for (const overlay of asset.overlays ?? []) {
    const left = overlay.minX - asset.footprint.width / 2;
    const top = overlay.minY - asset.footprint.depth / 2;
    const right = left + overlay.widthCells;
    const bottom = top + overlay.depthCells;
    fillPolygon(
      plot,
      [project(left, top), project(right, top), project(right, bottom), project(left, bottom)],
      rgba(overlay.color),
      rgba(overlay.color),
    );
  }

  return { width, height, anchor, pixels };
}

for (const asset of assets) {
  const image = draw(asset);
  const imageName = `${asset.atlasId}.png`;
  await writeFile(
    resolve(atlasRoot, imageName),
    encodePng(image.width, image.height, image.pixels),
  );
  await writeFile(
    resolve(atlasRoot, `${asset.atlasId}.atlas.json`),
    `${JSON.stringify(
      {
        schemaVersion: 1,
        atlasId: asset.atlasId,
        image: imageName,
        size: { width: image.width, height: image.height },
        pixelRatio: 1,
        regions: {
          [asset.regionId]: {
            atlasPosition: { x: 0, y: 0 },
            packedSize: { width: image.width, height: image.height },
            logicalSize: { width: image.width, height: image.height },
            sourceOffset: { x: 0, y: 0 },
            rotated: false,
          },
        },
      },
      undefined,
      2,
    )}\n`,
  );
  console.log(`Drew ${asset.atlasId} (${image.width} x ${image.height})`);
}
