/** Package the approved paired NW shophouse source as an independent runtime bundle. */
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

import { inverseOrientation, orientRectangleInBlock } from '../packages/domain/src/orientation.ts';
import { decodePng, encodePng } from './lib/png.mjs';

const sourceRoot = resolve(
  import.meta.dirname,
  '../worlds/prototype/assets/sources/shophouse-paired-v2',
);
const atlasRoot = resolve(import.meta.dirname, '../worlds/prototype/assets/atlases');
const manifestRoot = resolve(import.meta.dirname, '../worlds/prototype/assets/manifests');
const bundleRoot = resolve(import.meta.dirname, '../worlds/prototype/assets/bundles');
const contract = JSON.parse(
  await readFile(resolve(sourceRoot, 'runtime-contract-nw.json'), 'utf8'),
);
const registration = JSON.parse(
  await readFile(resolve(sourceRoot, 'paired-registration.json'), 'utf8'),
);
const beauty = decodePng(await readFile(resolve(sourceRoot, 'beauty-nw.paired.v2.png')));
const receiver = decodePng(await readFile(resolve(sourceRoot, 'receiver-nw.paired.v2.png')));
const emissive = decodePng(await readFile(resolve(sourceRoot, 'emissive-nw.paired.v2.png')));

function format(document) {
  const json = JSON.stringify(document, null, 2).replace(
    /\[\n\s+("(?:[^"\\]|\\.)*"(?:,\n\s+"(?:[^"\\]|\\.)*")*)\n\s+\]/g,
    (match, body) => {
      const collapsed = `[${body.split(/,\n\s+/).join(', ')}]`;
      return collapsed.length <= 120 ? collapsed : match;
    },
  );
  return `${json}\n`;
}
const size = contract.logicalSize;
for (const [id, image] of [
  ['beauty', beauty],
  ['receiver', receiver],
  ['emissive', emissive],
]) {
  if (image.width !== size.width || image.height !== size.height) {
    throw new RangeError(`${id} dimensions do not match the runtime contract.`);
  }
}
for (let offset = 3; offset < beauty.pixels.length; offset += 4) {
  if (beauty.pixels[offset] !== receiver.pixels[offset]) {
    throw new Error('Beauty and receiver silhouettes differ.');
  }
  if (emissive.pixels[offset] > beauty.pixels[offset]) {
    throw new Error('Emissive pixels must be a subset of the beauty silhouette.');
  }
}

function atlasDocument(atlasId) {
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

for (const [suffix, image] of [
  ['', beauty],
  ['.height', receiver],
  ['.emissive', emissive],
]) {
  const atlasId = `${contract.atlasId}${suffix}`;
  await writeFile(
    resolve(atlasRoot, `${atlasId}.png`),
    encodePng(size.width, size.height, image.pixels),
  );
  await writeFile(resolve(atlasRoot, `${atlasId}.atlas.json`), format(atlasDocument(atlasId)));
}

const footprintBlock = {
  minX: 0,
  minY: 0,
  width: contract.footprint.widthCells,
  height: contract.footprint.heightCells,
};
// The masses were measured off this view's own art, so they are already turned.
// The runtime turns a single-view asset's plan by its declared orientation, so
// bake the opposite turn here and the two cancel back to the measured layout.
// Hardcoding one literal would break the moment this ran for another view.
const preOrientation = inverseOrientation(contract.orientation);
const clean = (value) => Number((Math.abs(value) < 1e-9 ? 0 : value).toFixed(10));
const shadowMasses = contract.orientedMasses.map(({ id: _id, ...source }) => {
  const oriented = orientRectangleInBlock(source, footprintBlock, preOrientation);
  return {
    ...(oriented.occludes === false ? { occludes: false } : {}),
    minX: clean(oriented.minX),
    minY: clean(oriented.minY),
    widthCells: clean(oriented.widthCells),
    heightCells: clean(oriented.heightCells),
    baseSteps: clean(oriented.baseSteps),
    heightSteps: clean(oriented.heightSteps),
  };
});
const footprint = Array.from({ length: footprintBlock.height }, (_, y) =>
  Array.from({ length: footprintBlock.width }, (_, x) => ({ x, y, occupancy: 'solid' })),
).flat();
const visualBounds = registration.images.beauty;
const manifest = {
  schemaVersion: 1,
  assetId: contract.assetId,
  bundleId: contract.assetId,
  kind: 'building',
  defaultLayer: 'structure',
  frame: { atlasId: contract.atlasId, regionId: 'shophouse' },
  heightFrame: { atlasId: `${contract.atlasId}.height`, regionId: 'shophouse' },
  emissiveFrame: { atlasId: `${contract.atlasId}.emissive`, regionId: 'shophouse' },
  logicalSize: size,
  anchor: contract.anchor,
  visualBounds,
  interactionBounds: visualBounds,
  footprint,
  orientations: [contract.orientation],
  mirrorSafe: false,
  variants: [],
  lighting: {
    castsShadow: true,
    shadowHeightSteps: contract.shadowHeightSteps,
    shadowMasses,
    emissive: { color: '#ffb347', intensity: 0.35 },
  },
  tags: ['prototype', 'pixel-art', 'building', 'paired-source', 'semantic-guided', 'registered'],
};
await writeFile(resolve(manifestRoot, `${contract.assetId}.asset.json`), format(manifest));
await writeFile(
  resolve(bundleRoot, `${contract.assetId}.bundle.json`),
  format({
    schemaVersion: 1,
    bundleId: contract.assetId,
    manifestSources: [`../manifests/${contract.assetId}.asset.json`],
    atlasSources: [
      `../atlases/${contract.atlasId}.atlas.json`,
      `../atlases/${contract.atlasId}.height.atlas.json`,
      `../atlases/${contract.atlasId}.emissive.atlas.json`,
    ],
  }),
);
console.log(
  `Packaged ${contract.assetId} · ${size.width}x${size.height} · ${shadowMasses.length} masses`,
);
