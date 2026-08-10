/**
 * Packages the approved geometry-authored shophouse-v4 sources for runtime.
 * Beauty, receiver, footprint, bounds, and casters all derive from the same
 * canonical brief; no image fitting or hand-authored height map is involved.
 *
 * Run: pnpm build:shophouse-kit
 */
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

import { orientRectangleInBlock } from '../packages/domain/src/orientation.ts';
import { decodePng, encodePng } from './lib/png.mjs';

const sourceRoot = resolve(import.meta.dirname, '../worlds/prototype/assets/sources/shophouse-v4');
const atlasRoot = resolve(import.meta.dirname, '../worlds/prototype/assets/atlases');
const manifestRoot = resolve(import.meta.dirname, '../worlds/prototype/assets/manifests');
const bundleRoot = resolve(import.meta.dirname, '../worlds/prototype/assets/bundles');
const brief = JSON.parse(await readFile(resolve(sourceRoot, 'dimensions.json'), 'utf8'));
const contract = JSON.parse(await readFile(resolve(sourceRoot, 'technical-contract.json'), 'utf8'));
const orientations = ['ne', 'se', 'sw', 'nw'];
const domainRotationDegrees = { ne: 0, se: 90, sw: 180, nw: 270 };
const orientationAtDegrees = { 0: 'ne', 90: 'se', 180: 'sw', 270: 'nw' };
const footprintBlock = {
  minX: 0,
  minY: 0,
  width: contract.footprint.widthCells,
  height: contract.footprint.heightCells,
};

function formatJson(document) {
  const json = JSON.stringify(document, null, 2).replace(
    /\[\n\s+("(?:[^"\\]|\\.)*"(?:,\n\s+"(?:[^"\\]|\\.)*")*)\n\s+\]/g,
    (match, body) => {
      const collapsed = `[${body.split(/,\n\s+/).join(', ')}]`;
      return collapsed.length <= 100 ? collapsed : match;
    },
  );
  return `${json}\n`;
}

function atlasDocument(atlasId, size) {
  return {
    schemaVersion: 1,
    atlasId,
    image: `${atlasId}.png`,
    size,
    pixelRatio: 1,
    regions: {
      shophouse: {
        atlasPosition: { x: 0, y: 0 },
        packedSize: size,
        logicalSize: size,
        sourceOffset: { x: 0, y: 0 },
        rotated: false,
      },
    },
  };
}

function footprint() {
  return Array.from({ length: contract.footprint.heightCells }, (_, y) =>
    Array.from({ length: contract.footprint.widthCells }, (_, x) => ({
      x,
      y,
      occupancy: 'solid',
    })),
  ).flat();
}

function packagedMasses(orientation) {
  const geometryRotation = brief.orientations.find(({ id }) => id === orientation).rotationDegrees;
  const preRotation = (geometryRotation - domainRotationDegrees[orientation] + 360) % 360;
  const preOrientation = orientationAtDegrees[preRotation];
  if (preOrientation === undefined) {
    throw new RangeError(`${orientation} geometry rotation is not a cardinal turn.`);
  }
  return contract.shadowMasses.map((source) => {
    const mass = orientRectangleInBlock(source, footprintBlock, preOrientation);
    const clean = (value) => (Math.abs(value) < 1e-9 ? 0 : Number(value.toFixed(10)));
    return {
      // Omitted means occluding, so only an explicit false survives packaging.
      ...(mass.occludes === false ? { occludes: false } : {}),
      minX: clean(mass.minX),
      minY: clean(mass.minY),
      widthCells: clean(mass.widthCells),
      heightCells: clean(mass.heightCells),
      baseSteps: clean(mass.baseSteps),
      heightSteps: clean(mass.heightSteps),
    };
  });
}

function emissivePixels(beauty) {
  const pixels = Buffer.alloc(beauty.pixels.length);
  let count = 0;
  for (let offset = 0; offset < beauty.pixels.length; offset += 4) {
    const r = beauty.pixels[offset];
    const g = beauty.pixels[offset + 1];
    const b = beauty.pixels[offset + 2];
    const windowGlow = (r === 244 && g === 171 && b === 66) || (r === 205 && g === 116 && b === 42);
    if (!windowGlow) continue;
    pixels[offset] = r;
    pixels[offset + 1] = g;
    pixels[offset + 2] = b;
    pixels[offset + 3] = 255;
    count += 1;
  }
  return { pixels, count };
}

function manifestDocument(orientation, atlasId, geometry) {
  return {
    schemaVersion: 1,
    assetId: `prototype.shophouse-${orientation}.v4`,
    bundleId: `prototype.shophouse-${orientation}.v4`,
    kind: 'building',
    defaultLayer: 'structure',
    frame: { atlasId, regionId: 'shophouse' },
    heightFrame: { atlasId: `${atlasId}.height`, regionId: 'shophouse' },
    emissiveFrame: { atlasId: `${atlasId}.emissive`, regionId: 'shophouse' },
    logicalSize: geometry.logicalSize,
    anchor: geometry.anchor,
    visualBounds: geometry.visualBounds,
    interactionBounds: geometry.visualBounds,
    footprint: footprint(),
    orientations: [orientation],
    mirrorSafe: false,
    variants: [],
    lighting: {
      castsShadow: true,
      shadowHeightSteps: Math.max(
        ...contract.shadowMasses.map(({ baseSteps, heightSteps }) => baseSteps + heightSteps),
      ),
      shadowMasses: packagedMasses(orientation),
      emissive: { color: '#ffb347', intensity: 0.35 },
    },
    tags: [
      'prototype',
      'pixel-art',
      'building',
      'true-scale',
      'geometry-authored',
      'imagegen-guided',
      'registered',
    ],
  };
}

for (const orientation of orientations) {
  const geometry = contract.orientations.find(({ id }) => id === orientation);
  if (geometry === undefined) throw new Error(`Missing ${orientation} technical contract.`);
  const beauty = decodePng(await readFile(resolve(sourceRoot, `beauty-${orientation}.v1.png`)));
  const receiver = decodePng(await readFile(resolve(sourceRoot, geometry.receiverMap)));
  if (
    beauty.width !== geometry.logicalSize.width ||
    beauty.height !== geometry.logicalSize.height ||
    receiver.width !== beauty.width ||
    receiver.height !== beauty.height
  ) {
    throw new RangeError(`${orientation} package sources do not match the technical contract.`);
  }
  for (let offset = 3; offset < beauty.pixels.length; offset += 4) {
    if (beauty.pixels[offset] !== receiver.pixels[offset]) {
      throw new Error(`${orientation} beauty silhouette differs from its receiver map.`);
    }
  }

  const atlasId = `prototype.pixelart.shophouse-${orientation}.v4`;
  const size = geometry.logicalSize;
  const emissive = emissivePixels(beauty);
  for (const [suffix, pixels] of [
    ['', beauty.pixels],
    ['.height', receiver.pixels],
    ['.emissive', emissive.pixels],
  ]) {
    const outputId = `${atlasId}${suffix}`;
    await writeFile(
      resolve(atlasRoot, `${outputId}.png`),
      encodePng(size.width, size.height, pixels),
    );
    await writeFile(
      resolve(atlasRoot, `${outputId}.atlas.json`),
      formatJson(atlasDocument(outputId, size)),
    );
  }

  const assetId = `prototype.shophouse-${orientation}.v4`;
  await writeFile(
    resolve(manifestRoot, `${assetId}.asset.json`),
    formatJson(manifestDocument(orientation, atlasId, geometry)),
  );
  await writeFile(
    resolve(bundleRoot, `${assetId}.bundle.json`),
    formatJson({
      schemaVersion: 1,
      bundleId: assetId,
      manifestSources: [`../manifests/${assetId}.asset.json`],
      atlasSources: [
        `../atlases/${atlasId}.atlas.json`,
        `../atlases/${atlasId}.height.atlas.json`,
        `../atlases/${atlasId}.emissive.atlas.json`,
      ],
    }),
  );
  console.log(
    `${orientation.toUpperCase()} v4: ${size.width}x${size.height}, ${emissive.count} emissive pixels, ${contract.shadowMasses.length} geometry masses`,
  );
}
