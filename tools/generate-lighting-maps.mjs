/**
 * Generates lighting auxiliary maps for the pixel-art building sprites:
 *
 * - `<atlas>.height.png` — per-pixel surface data for the shadow receiver
 *   pass: R = world height in elevation steps (steps / 32 * 255), G = 255
 *   (the renderer multiplies the owner tag in via sprite tint), B = face
 *   orientation (0 flat, 128 +x wall, 255 +y wall), A = art silhouette.
 * - `<atlas>.emissive.png` — window/door glow pixels extracted from the art,
 *   used as an additive light-map sprite so only openings glow at night.
 *
 * Heights assume the sprite is a wall column above the footprint diamond:
 * ground under column x follows the lower diamond edges, and every opaque
 * pixel's height is its rise above that ground line. Roof clutter is capped
 * a few steps above the roofline. Real hand-authored maps can replace these
 * files later without touching the pipeline.
 */
import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { deflateSync, inflateSync } from 'node:zlib';

const atlasRoot = resolve(import.meta.dirname, '../worlds/prototype/assets/atlases');

const ELEVATION_STEP_PIXELS = 16;
const MAX_HEIGHT_STEPS = 32;
const TILE_WIDTH = 64;
const TILE_HEIGHT = 32;

const buildings = [
  {
    atlasId: 'prototype.pixelart.v1',
    regionId: 'corner_store',
    anchor: { x: 63, y: 94 },
    footprintCells: { width: 2, height: 2 },
    heightSteps: 5,
  },
  {
    atlasId: 'prototype.pixelart.tower.v1',
    regionId: 'apartment_tower',
    anchor: { x: 53, y: 186 },
    footprintCells: { width: 2, height: 2 },
    heightSteps: 10,
  },
];

function crc32(buffer) {
  let crc = 0xffffffff;
  for (const value of buffer) {
    crc ^= value;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const typeBytes = Buffer.from(type, 'ascii');
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const checksum = Buffer.alloc(4);
  checksum.writeUInt32BE(crc32(Buffer.concat([typeBytes, data])));
  return Buffer.concat([length, typeBytes, data, checksum]);
}

function decodePng(buffer) {
  const width = buffer.readUInt32BE(16);
  const height = buffer.readUInt32BE(20);
  if (buffer[24] !== 8 || buffer[25] !== 6 || buffer[28] !== 0) {
    throw new Error('Expected non-interlaced 8-bit RGBA PNG.');
  }
  const idatParts = [];
  let position = 8;
  while (position < buffer.length) {
    const length = buffer.readUInt32BE(position);
    const type = buffer.toString('ascii', position + 4, position + 8);
    if (type === 'IDAT') {
      idatParts.push(buffer.subarray(position + 8, position + 8 + length));
    }
    position += 12 + length;
  }
  const raw = inflateSync(Buffer.concat(idatParts));
  const stride = width * 4;
  const pixels = Buffer.alloc(height * stride);
  for (let y = 0; y < height; y += 1) {
    const filter = raw[y * (stride + 1)];
    const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    const out = pixels.subarray(y * stride, (y + 1) * stride);
    const previous = y > 0 ? pixels.subarray((y - 1) * stride, y * stride) : undefined;
    for (let x = 0; x < stride; x += 1) {
      const left = x >= 4 ? out[x - 4] : 0;
      const up = previous ? previous[x] : 0;
      const upLeft = previous && x >= 4 ? previous[x - 4] : 0;
      let value = line[x];
      if (filter === 1) {
        value += left;
      } else if (filter === 2) {
        value += up;
      } else if (filter === 3) {
        value += (left + up) >> 1;
      } else if (filter === 4) {
        const estimate = left + up - upLeft;
        const distLeft = Math.abs(estimate - left);
        const distUp = Math.abs(estimate - up);
        const distUpLeft = Math.abs(estimate - upLeft);
        value +=
          distLeft <= distUp && distLeft <= distUpLeft ? left : distUp <= distUpLeft ? up : upLeft;
      }
      out[x] = value & 0xff;
    }
  }
  return { width, height, pixels };
}

function encodePng(width, height, pixels) {
  const stride = width * 4;
  const raw = Buffer.alloc(height * (stride + 1));
  for (let y = 0; y < height; y += 1) {
    raw[y * (stride + 1)] = 0;
    pixels.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 6;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function isEmissivePixel(r, g, b, a) {
  // Lit windows and door glow: bright warm orange, clearly hotter than brick.
  return a >= 128 && r >= 170 && g >= 70 && b < 110 && r - b >= 90 && r + g >= 270;
}

async function generateForBuilding(building) {
  const sourcePath = resolve(atlasRoot, `${building.atlasId}.png`);
  const source = decodePng(await import('node:fs/promises').then((fs) => fs.readFile(sourcePath)));
  const { width, height, pixels } = source;
  const heightMap = Buffer.alloc(width * height * 4);
  const emissiveMap = Buffer.alloc(width * height * 4);
  const diamondHalfHeight =
    ((building.footprintCells.width + building.footprintCells.height) * TILE_HEIGHT) / 4;
  const diamondHalfWidth = (building.footprintCells.width * TILE_WIDTH) / 2;
  const roofClutterCapSteps = building.heightSteps + 4;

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

      const offsetX = Math.min(Math.abs(x - building.anchor.x), diamondHalfWidth);
      const groundY = building.anchor.y + diamondHalfHeight - offsetX * (TILE_HEIGHT / TILE_WIDTH);
      const rawSteps = Math.max(0, (groundY - y) / ELEVATION_STEP_PIXELS);
      const steps = Math.min(rawSteps, roofClutterCapSteps, MAX_HEIGHT_STEPS);
      const rooflineY = groundY - building.heightSteps * ELEVATION_STEP_PIXELS;
      const face = y < rooflineY ? 0x00 : x >= building.anchor.x ? 0x80 : 0xff;

      heightMap[index] = Math.round((steps / MAX_HEIGHT_STEPS) * 255);
      heightMap[index + 1] = 0xff;
      heightMap[index + 2] = face;
      heightMap[index + 3] = 0xff;

      if (isEmissivePixel(r, g, b, a)) {
        emissiveMap[index] = r;
        emissiveMap[index + 1] = g;
        emissiveMap[index + 2] = b;
        emissiveMap[index + 3] = 0xff;
      }
    }
  }

  for (const [suffix, map] of [
    ['height', heightMap],
    ['emissive', emissiveMap],
  ]) {
    const imageName = `${building.atlasId}.${suffix}.png`;
    await writeFile(resolve(atlasRoot, imageName), encodePng(width, height, map));
    await writeFile(
      resolve(atlasRoot, `${building.atlasId}.${suffix}.atlas.json`),
      `${JSON.stringify(
        {
          schemaVersion: 1,
          atlasId: `${building.atlasId}.${suffix}`,
          image: imageName,
          size: { width, height },
          pixelRatio: 1,
          regions: {
            [building.regionId]: {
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
  console.log(`generated height + emissive maps for ${building.atlasId}`);
}

for (const building of buildings) {
  await generateForBuilding(building);
}
