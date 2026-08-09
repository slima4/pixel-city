/**
 * Draws the generated Phase 2 street modules and transparent crossing and kerb
 * overlays. Vehicle and vegetation art are intentionally absent until their
 * replacement direction is approved.
 *
 * Run: pnpm draw:scale-kit
 */
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

import { fillPolygon } from './lib/iso-shapes.mjs';
import { ELEVATION_STEP_PIXELS, TILE_HEIGHT, TILE_WIDTH } from './lib/lighting-geometry.mjs';
import { decodePng, encodePng } from './lib/png.mjs';
import { LANE_WIDTH_CELLS, SIDEWALK_WIDTH_CELLS } from './lib/scale-kit.mjs';

const atlasRoot = resolve(import.meta.dirname, '../worlds/prototype/assets/atlases');
const sourceRoot = resolve(import.meta.dirname, '../worlds/prototype/assets/sources');
const margin = 8;
const asphaltPalette = ['#303337', '#35383c', '#393c40', '#3d4145', '#454a4f'].map(rgba);
const sidewalkPalette = ['#777572', '#7e7b77', '#85817c', '#8c8781', '#938d86'].map(rgba);
const kerbstonePalette = ['#817d77', '#989189', '#afa69b', '#c0b7aa'].map(rgba);
const curbRampPalette = ['#706f6b', '#77746f', '#7e7a74', '#87827b'].map(rgba);
const sidewalkJoint = rgba('#716d69');
const curbRampLip = rgba('#625f5b');
const yellowPaintPalette = ['#9f7837', '#c49a46', '#d6b65d'].map(rgba);
const whitePaintPalette = ['#9d9587', '#c3b8a4', '#d8cbb5'].map(rgba);
const intersectionWearPalette = [
  rgbaWithAlpha('#303236', 0x30),
  rgbaWithAlpha('#292c2f', 0x55),
  rgbaWithAlpha('#222528', 0x90),
];
const asphaltSource = decodePng(
  await readFile(resolve(sourceRoot, 'prototype.asphalt.imagegen.v1.png')),
);
const roadPaintSource = decodePng(
  await readFile(resolve(sourceRoot, 'prototype.road-paint.imagegen.v1.png')),
);
const intersectionWearSource = decodePng(
  await readFile(resolve(sourceRoot, 'prototype.intersection-wear.imagegen.v1.png')),
);
const sidewalkSource = decodePng(
  await readFile(resolve(sourceRoot, 'prototype.sidewalk-concrete.imagegen.v1.png')),
);
const kerbstoneSource = decodePng(
  await readFile(resolve(sourceRoot, 'prototype.kerbstone.imagegen.v1.png')),
);
const curbRampSource = decodePng(
  await readFile(resolve(sourceRoot, 'prototype.curb-ramp.imagegen.v1.png')),
);
const asphaltTile = buildAsphaltTile(asphaltSource);
const roadPaintTile = buildRoadPaintTile(roadPaintSource);
const intersectionWearTile = buildIntersectionWearTile(intersectionWearSource);
const sidewalkTile = buildSidewalkTile(sidewalkSource);
const kerbstoneTile = buildKerbstoneTile(kerbstoneSource);
const curbRampTile = buildCurbRampTile(curbRampSource);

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
        colors: { top: '#393c40', se: '#393c40', sw: '#393c40', edge: '#393c40' },
        material: 'asphalt',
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
        colors: { top: '#393c40', se: '#393c40', sw: '#393c40', edge: '#393c40' },
        material: 'asphalt',
      },
    ],
  },
  {
    atlasId: 'prototype.pixelart.road-marking-ew.v1',
    regionId: 'road_marking_ew',
    footprint: { width: 1, depth: LANE_WIDTH_CELLS * 2 },
    overlays: [2.82, 3.1].map((minY) => ({
      minX: 0,
      minY,
      widthCells: 1,
      depthCells: 0.08,
      material: 'yellow-paint',
    })),
  },
  {
    atlasId: 'prototype.pixelart.road-marking-ns.v1',
    regionId: 'road_marking_ns',
    footprint: { width: LANE_WIDTH_CELLS * 2, depth: 1 },
    overlays: [2.82, 3.1].map((minX) => ({
      minX,
      minY: 0,
      widthCells: 0.08,
      depthCells: 1,
      material: 'yellow-paint',
    })),
  },
  {
    atlasId: 'prototype.pixelart.intersection-wear.v1',
    regionId: 'intersection_wear',
    footprint: { width: LANE_WIDTH_CELLS * 2, depth: LANE_WIDTH_CELLS * 2 },
    overlays: [
      {
        minX: 0,
        minY: 0,
        widthCells: LANE_WIDTH_CELLS * 2,
        depthCells: LANE_WIDTH_CELLS * 2,
        material: 'intersection-wear',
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
        colors: { top: '#867e78', se: '#867e78', sw: '#867e78', edge: '#867e78' },
        material: 'sidewalk',
      },
    ],
    overlays: [
      {
        minX: 0.03,
        minY: 0,
        widthCells: 0.035,
        depthCells: SIDEWALK_WIDTH_CELLS,
        material: 'sidewalk-joint',
      },
      {
        minX: 0,
        minY: 0.99,
        widthCells: 1,
        depthCells: 0.035,
        material: 'sidewalk-joint',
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
        colors: { top: '#867e78', se: '#867e78', sw: '#867e78', edge: '#867e78' },
        material: 'sidewalk',
      },
    ],
    overlays: [
      {
        minX: 0,
        minY: 0.03,
        widthCells: SIDEWALK_WIDTH_CELLS,
        depthCells: 0.035,
        material: 'sidewalk-joint',
      },
      {
        minX: 0.99,
        minY: 0,
        widthCells: 0.035,
        depthCells: 1,
        material: 'sidewalk-joint',
      },
    ],
  },
  {
    atlasId: 'prototype.pixelart.sidewalk-corner.v1',
    regionId: 'sidewalk_corner',
    footprint: { width: SIDEWALK_WIDTH_CELLS, depth: SIDEWALK_WIDTH_CELLS },
    masses: [
      {
        minX: 0,
        minY: 0,
        widthCells: SIDEWALK_WIDTH_CELLS,
        heightCells: SIDEWALK_WIDTH_CELLS,
        baseSteps: 0,
        heightSteps: 0,
        colors: { top: '#85817c', se: '#85817c', sw: '#85817c', edge: '#85817c' },
        material: 'sidewalk',
      },
    ],
    overlays: [
      {
        minX: 0.99,
        minY: 0,
        widthCells: 0.035,
        depthCells: SIDEWALK_WIDTH_CELLS,
        material: 'sidewalk-joint',
      },
      {
        minX: 0,
        minY: 0.99,
        widthCells: SIDEWALK_WIDTH_CELLS,
        depthCells: 0.035,
        material: 'sidewalk-joint',
      },
    ],
  },
  {
    atlasId: 'prototype.pixelart.kerb-ramp-north.v1',
    regionId: 'kerb_ramp_north',
    footprint: { width: 2, depth: 1 },
    overlays: [
      {
        points: [
          { x: 0.16, y: 0.05 },
          { x: 1.84, y: 0.05 },
          { x: 1.52, y: 0.88 },
          { x: 0.48, y: 0.88 },
        ],
        material: 'curb-ramp-x',
      },
      { minX: 0.16, minY: 0.04, widthCells: 1.68, depthCells: 0.04, material: 'curb-ramp-lip' },
    ],
  },
  {
    atlasId: 'prototype.pixelart.kerb-ramp-south.v1',
    regionId: 'kerb_ramp_south',
    footprint: { width: 2, depth: 1 },
    overlays: [
      {
        points: [
          { x: 0.48, y: 0.12 },
          { x: 1.52, y: 0.12 },
          { x: 1.84, y: 0.95 },
          { x: 0.16, y: 0.95 },
        ],
        material: 'curb-ramp-x',
      },
      { minX: 0.16, minY: 0.92, widthCells: 1.68, depthCells: 0.04, material: 'curb-ramp-lip' },
    ],
  },
  {
    atlasId: 'prototype.pixelart.kerb-ramp-west.v1',
    regionId: 'kerb_ramp_west',
    footprint: { width: 1, depth: 2 },
    overlays: [
      {
        points: [
          { x: 0.05, y: 0.16 },
          { x: 0.88, y: 0.48 },
          { x: 0.88, y: 1.52 },
          { x: 0.05, y: 1.84 },
        ],
        material: 'curb-ramp-y',
      },
      { minX: 0.04, minY: 0.16, widthCells: 0.04, depthCells: 1.68, material: 'curb-ramp-lip' },
    ],
  },
  {
    atlasId: 'prototype.pixelart.kerb-ramp-east.v1',
    regionId: 'kerb_ramp_east',
    footprint: { width: 1, depth: 2 },
    overlays: [
      {
        points: [
          { x: 0.12, y: 0.48 },
          { x: 0.95, y: 0.16 },
          { x: 0.95, y: 1.84 },
          { x: 0.12, y: 1.52 },
        ],
        material: 'curb-ramp-y',
      },
      { minX: 0.92, minY: 0.16, widthCells: 0.04, depthCells: 1.68, material: 'curb-ramp-lip' },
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
      material: 'white-paint',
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
      material: 'white-paint',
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
    overlays: [{ ...overlay, material: 'kerbstone' }],
  })),
];

function rgba(hex) {
  const value = Number.parseInt(hex.slice(1), 16);
  return [(value >> 16) & 0xff, (value >> 8) & 0xff, value & 0xff, 0xff];
}

function rgbaWithAlpha(hex, alpha) {
  const color = rgba(hex);
  color[3] = alpha;
  return color;
}

function sampleSourceLuminance(source, size) {
  const values = [];
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const sourceX = Math.floor(((x + 0.5) / size) * source.width);
      const sourceY = Math.floor(((y + 0.5) / size) * source.height);
      const offset = (sourceY * source.width + sourceX) * 4;
      values.push(
        source.pixels[offset] * 0.2126 +
          source.pixels[offset + 1] * 0.7152 +
          source.pixels[offset + 2] * 0.0722,
      );
    }
  }
  return values;
}

function boxBlur(values, size, radius) {
  return values.map((_, index) => {
    const x = index % size;
    const y = Math.floor(index / size);
    let total = 0;
    let count = 0;
    for (let offsetY = -radius; offsetY <= radius; offsetY += 1) {
      for (let offsetX = -radius; offsetX <= radius; offsetX += 1) {
        const sampleX = (x + offsetX + size) % size;
        const sampleY = (y + offsetY + size) % size;
        total += values[sampleY * size + sampleX];
        count += 1;
      }
    }
    return total / count;
  });
}

/**
 * Reduces the immutable image-generation study to a deliberately tiny material
 * tile. Ranking instead of copying its RGB values keeps the project palette in
 * control, while the study still supplies the cluster rhythm and distribution.
 */
function buildAsphaltTile(source) {
  const size = 32;
  const values = sampleSourceLuminance(source, size);

  const clustered = values.map((_, index) => {
    const x = index % size;
    const y = Math.floor(index / size);
    let weighted = 0;
    let weightTotal = 0;
    for (let offsetY = -1; offsetY <= 1; offsetY += 1) {
      for (let offsetX = -1; offsetX <= 1; offsetX += 1) {
        const weight = offsetX === 0 && offsetY === 0 ? 4 : offsetX === 0 || offsetY === 0 ? 2 : 1;
        const sampleX = (x + offsetX + size) % size;
        const sampleY = (y + offsetY + size) % size;
        weighted += values[sampleY * size + sampleX] * weight;
        weightTotal += weight;
      }
    }
    return weighted / weightTotal;
  });
  const ranked = [...clustered].sort((left, right) => left - right);
  const thresholds = [0.06, 0.16, 0.84, 0.96].map(
    (quantile) => ranked[Math.floor((ranked.length - 1) * quantile)],
  );
  return {
    size,
    pixels: clustered.map((value) => {
      const paletteIndex = thresholds.findIndex((threshold) => value <= threshold);
      return asphaltPalette[paletteIndex < 0 ? asphaltPalette.length - 1 : paletteIndex];
    }),
  };
}

function buildRoadPaintTile(source) {
  const size = 32;
  const clustered = boxBlur(sampleSourceLuminance(source, size), size, 1);
  const ranked = [...clustered].sort((left, right) => left - right);
  const thresholds = [0.05, 0.18, 0.9].map(
    (quantile) => ranked[Math.floor((ranked.length - 1) * quantile)],
  );
  return {
    size,
    pixels: clustered.map((value) => {
      if (value <= thresholds[0]) return -1;
      if (value <= thresholds[1]) return 0;
      if (value <= thresholds[2]) return 1;
      return 2;
    }),
  };
}

function buildIntersectionWearTile(source) {
  const size = 96;
  const values = sampleSourceLuminance(source, size);
  const background = boxBlur(values, size, 4);
  const contrast = values.map((value, index) => background[index] - value);
  const ranked = [...contrast].sort((left, right) => left - right);
  const thresholds = [0.9, 0.97, 0.995].map(
    (quantile) => ranked[Math.floor((ranked.length - 1) * quantile)],
  );
  return {
    size,
    pixels: contrast.map((value) => {
      if (value <= thresholds[0]) return -1;
      if (value <= thresholds[1]) return 0;
      if (value <= thresholds[2]) return 1;
      return 2;
    }),
  };
}

function buildPaletteTile(source, palette, quantiles, blurRadius = 1) {
  const size = 32;
  const clustered = boxBlur(sampleSourceLuminance(source, size), size, blurRadius);
  const ranked = [...clustered].sort((left, right) => left - right);
  const thresholds = quantiles.map(
    (quantile) => ranked[Math.floor((ranked.length - 1) * quantile)],
  );
  return {
    size,
    pixels: clustered.map((value) => {
      const paletteIndex = thresholds.findIndex((threshold) => value <= threshold);
      return palette[paletteIndex < 0 ? palette.length - 1 : paletteIndex];
    }),
  };
}

function buildSidewalkTile(source) {
  return buildPaletteTile(source, sidewalkPalette, [0.06, 0.2, 0.82, 0.96], 2);
}

function buildKerbstoneTile(source) {
  return buildPaletteTile(source, kerbstonePalette, [0.08, 0.74, 0.95], 0);
}

function buildCurbRampTile(source) {
  return buildPaletteTile(source, curbRampPalette, [0.08, 0.72, 0.95], 1);
}

function wrapUnit(value) {
  return ((value % 1) + 1) % 1;
}

function sampleAsphalt(cellX, cellY) {
  const x = Math.min(asphaltTile.size - 1, Math.floor(wrapUnit(cellX) * asphaltTile.size));
  const y = Math.min(asphaltTile.size - 1, Math.floor(wrapUnit(cellY) * asphaltTile.size));
  return asphaltTile.pixels[y * asphaltTile.size + x];
}

function sampleTile(tile, cellX, cellY) {
  const x = Math.min(tile.size - 1, Math.floor(wrapUnit(cellX) * tile.size));
  const y = Math.min(tile.size - 1, Math.floor(wrapUnit(cellY) * tile.size));
  return tile.pixels[y * tile.size + x];
}

function sampleSurfaceMaterial(material, cellX, cellY) {
  if (material === 'asphalt') return sampleAsphalt(cellX, cellY);
  if (material === 'sidewalk') return sampleTile(sidewalkTile, cellX, cellY);
  throw new RangeError(`Unknown surface material: ${material}`);
}

function sampleRoadPaint(cellX, cellY, palette) {
  const x = Math.min(roadPaintTile.size - 1, Math.floor(wrapUnit(cellX) * roadPaintTile.size));
  const y = Math.min(roadPaintTile.size - 1, Math.floor(wrapUnit(cellY) * roadPaintTile.size));
  const paletteIndex = roadPaintTile.pixels[y * roadPaintTile.size + x];
  return paletteIndex < 0 ? undefined : palette[paletteIndex];
}

function sampleIntersectionWear(cellX, cellY, footprint) {
  const normalizedX = Math.max(0, Math.min(1, cellX / footprint.width));
  const normalizedY = Math.max(0, Math.min(1, cellY / footprint.depth));
  const x = Math.min(
    intersectionWearTile.size - 1,
    Math.floor(normalizedX * intersectionWearTile.size),
  );
  const y = Math.min(
    intersectionWearTile.size - 1,
    Math.floor(normalizedY * intersectionWearTile.size),
  );
  const paletteIndex = intersectionWearTile.pixels[y * intersectionWearTile.size + x];
  return paletteIndex < 0 ? undefined : intersectionWearPalette[paletteIndex];
}

function sampleOverlayMaterial(material, cellX, cellY, asset) {
  if (material === 'yellow-paint') return sampleRoadPaint(cellX, cellY, yellowPaintPalette);
  if (material === 'white-paint') return sampleRoadPaint(cellX, cellY, whitePaintPalette);
  if (material === 'intersection-wear') {
    return sampleIntersectionWear(cellX, cellY, asset.footprint);
  }
  if (material === 'kerbstone') return sampleTile(kerbstoneTile, cellX, cellY);
  if (material === 'sidewalk-joint') return sidewalkJoint;
  if (material === 'curb-ramp-x') return sampleTile(curbRampTile, cellX, cellY);
  if (material === 'curb-ramp-y') return sampleTile(curbRampTile, cellY, cellX);
  if (material === 'curb-ramp-lip') return curbRampLip;
  throw new RangeError(`Unknown overlay material: ${material}`);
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
    if (mass.material) {
      const plotMaterial = (x, y) => {
        const screenX = x - anchor.x;
        const screenY = y - anchor.y + lift;
        const cellX = screenX / TILE_WIDTH + screenY / TILE_HEIGHT;
        const cellY = screenY / TILE_HEIGHT - screenX / TILE_WIDTH;
        plot(x, y, sampleSurfaceMaterial(mass.material, cellX, cellY));
      };
      fillPolygon(plotMaterial, roof, colors.top, colors.top);
    } else {
      fillPolygon(plot, roof, colors.top, colors.edge);
    }
  }

  for (const overlay of asset.overlays ?? []) {
    const planPoints = overlay.points ?? [
      { x: overlay.minX, y: overlay.minY },
      { x: overlay.minX + overlay.widthCells, y: overlay.minY },
      { x: overlay.minX + overlay.widthCells, y: overlay.minY + overlay.depthCells },
      { x: overlay.minX, y: overlay.minY + overlay.depthCells },
    ];
    const points = planPoints.map(({ x, y }) =>
      project(x - asset.footprint.width / 2, y - asset.footprint.depth / 2),
    );
    if (overlay.material) {
      const plotMaterial = (x, y) => {
        const screenX = x - anchor.x;
        const screenY = y - anchor.y;
        const cellX = screenX / TILE_WIDTH + screenY / TILE_HEIGHT;
        const cellY = screenY / TILE_HEIGHT - screenX / TILE_WIDTH;
        const color = sampleOverlayMaterial(
          overlay.material,
          cellX + asset.footprint.width / 2,
          cellY + asset.footprint.depth / 2,
          asset,
        );
        if (color) plot(x, y, color);
      };
      fillPolygon(plotMaterial, points, asphaltPalette[0], asphaltPalette[0]);
    } else {
      fillPolygon(plot, points, rgba(overlay.color), rgba(overlay.color));
    }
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
