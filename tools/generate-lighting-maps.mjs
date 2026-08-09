/**
 * Generates lighting auxiliary maps for the pixel-art building sprites:
 *
 * - `<atlas>.height.png` — per-pixel surface data for the shadow receiver
 *   pass: R = world height over MAX_HEIGHT_STEPS, G = 255
 *   (the renderer multiplies the owner tag in via sprite tint), B = face
 *   orientation (0 flat, 128 +x wall, 255 +y wall), A = art silhouette.
 * - `<atlas>.emissive.png` — window/door glow pixels extracted from the art,
 *   used as an additive light-map sprite so only openings glow at night.
 *
 * Heights come from rasterizing the building as the set of boxes its manifest
 * declares, each with its own plan position, base height, and height. Those are
 * the same boxes the runtime occluder field stamps, so the caster and the
 * receiver cannot describe a building differently.
 *
 * What a box list cannot describe, this cannot bake: an overhanging cornice, a
 * sloped roof, a railing. Those pixels fall through to zero and read as street
 * level. Run `pnpm audit:lighting-maps` to see how much of each
 * sprite that is; an orthographic depth pass rendered from a 3D blockout is the
 * only way to get an arbitrary silhouette exactly right.
 */
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

import {
  BAKED_ASSETS,
  loadBakedManifest,
  MAX_HEIGHT_STEPS,
  projectMasses,
  sampleMasses,
} from './lib/lighting-geometry.mjs';
import { decodePng, encodePng } from './lib/png.mjs';

const atlasRoot = resolve(import.meta.dirname, '../worlds/prototype/assets/atlases');

function isEmissivePixel(r, g, b, a) {
  // Lit windows and door glow: bright warm orange, clearly hotter than brick.
  return a >= 128 && r >= 170 && g >= 70 && b < 110 && r - b >= 90 && r + g >= 270;
}

async function generateForAsset(asset) {
  const {
    regionId,
    anchor,
    blockCells,
    masses: sourceMasses,
    emissiveFrame,
  } = await loadBakedManifest(asset.assetId);
  const source = decodePng(await readFile(resolve(atlasRoot, `${asset.atlasId}.png`)));
  const { width, height, pixels } = source;
  const heightMap = Buffer.alloc(width * height * 4);
  const emissiveMap = Buffer.alloc(width * height * 4);
  const masses = projectMasses(sourceMasses, anchor, blockCells);
  const capSteps = Math.max(...sourceMasses.map((box) => box.baseSteps + box.heightSteps));

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const index = (y * width + x) * 4;
      const r = pixels[index];
      const g = pixels[index + 1];
      const b = pixels[index + 2];
      const a = pixels[index + 3];
      if (a < 128) {
        continue;
      }

      const surface = sampleMasses(masses, x, y);
      const steps = Math.min(Math.max(surface.steps, 0), capSteps, MAX_HEIGHT_STEPS);

      heightMap[index] = Math.round((steps / MAX_HEIGHT_STEPS) * 255);
      heightMap[index + 1] = 0xff;
      heightMap[index + 2] = surface.face;
      heightMap[index + 3] = 0xff;

      if (isEmissivePixel(r, g, b, a)) {
        emissiveMap[index] = r;
        emissiveMap[index + 1] = g;
        emissiveMap[index + 2] = b;
        emissiveMap[index + 3] = 0xff;
      }
    }
  }

  const maps = [['height', heightMap]];
  if (emissiveFrame !== undefined) maps.push(['emissive', emissiveMap]);
  for (const [suffix, map] of maps) {
    const imageName = `${asset.atlasId}.${suffix}.png`;
    await writeFile(resolve(atlasRoot, imageName), encodePng(width, height, map));
    await writeFile(
      resolve(atlasRoot, `${asset.atlasId}.${suffix}.atlas.json`),
      `${JSON.stringify(
        {
          schemaVersion: 1,
          atlasId: `${asset.atlasId}.${suffix}`,
          image: imageName,
          size: { width, height },
          pixelRatio: 1,
          regions: {
            [regionId]: {
              atlasPosition: { x: 0, y: 0 },
              packedSize: { width, height },
              logicalSize: { width, height },
              sourceOffset: { x: 0, y: 0 },
              rotated: false,
            },
          },
        },
        null,
        2,
      )}\n`,
    );
  }
  console.log(
    `generated height${emissiveFrame === undefined ? '' : ' + emissive'} maps for ${asset.atlasId}`,
  );
}

for (const asset of BAKED_ASSETS) {
  await generateForAsset(asset);
}
