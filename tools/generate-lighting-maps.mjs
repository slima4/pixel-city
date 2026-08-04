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
 * Heights split the sprite into wall, top face, and roof clutter. Ground under
 * column x follows the base diamond's lower edges; below the roofline a pixel's
 * height is its rise above that line, across the top face it is the building's
 * own height, and above the top face it is clutter, capped a few steps up.
 *
 * That diamond is the building's own measured walls, not its footprint block.
 * Both sprites draw pavement around themselves and stand well inside their
 * block, so reading the ground line off the block put every wall pixel's
 * height out by the difference — a fifth of a cell for the store, two thirds
 * for the tower — and the shader unprojects that height to decide which world
 * point a wall pixel shows. Pavement now falls below its own ground line and
 * clamps to zero, which is what it is.
 *
 * Real hand-authored maps can replace these files later without touching the
 * pipeline; so can an orthographic depth pass rendered from a 3D blockout,
 * which is the only way to get roof clutter exactly right.
 */
import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { deflateSync, inflateSync } from 'node:zlib';

const atlasRoot = resolve(import.meta.dirname, '../worlds/prototype/assets/atlases');

const ELEVATION_STEP_PIXELS = 16;
const MAX_HEIGHT_STEPS = 32;
const TILE_WIDTH = 64;
const TILE_HEIGHT = 32;

/**
 * `wallBox` is where the building's walls actually meet the ground, in cells
 * from its footprint block's minimum corner, read off each sprite by walking
 * up every art column to where brick stops and drawn pavement starts. The
 * block itself is 2×2 for both.
 *
 * `roofClutter` describes what stands on the roof, in the same coordinates and
 * with heights above the roof rather than the ground. These repeat the caster
 * grids in `pixel-art-fixture.ts`; both belong on the asset manifest, which
 * cannot hold them yet.
 */
const buildings = [
  {
    atlasId: 'prototype.pixelart.v1',
    regionId: 'corner_store',
    anchor: { x: 63, y: 94 },
    blockCells: { width: 2, height: 2 },
    wallBox: { minX: 0.07, minY: 0.08, widthCells: 1.7, heightCells: 1.7 },
    heightSteps: 4,
    roofClutter: [
      // Water tank by the right corner, 19 px across in the art, its legs
      // meeting the roof at art (87, 32).
      { minX: 1.14, minY: 0.39, widthCells: 0.3, heightCells: 0.3, heightSteps: 1.5 },
    ],
  },
  {
    atlasId: 'prototype.pixelart.tower.v1',
    regionId: 'apartment_tower',
    anchor: { x: 53, y: 186 },
    blockCells: { width: 2, height: 2 },
    wallBox: { minX: 0.15, minY: 0.15, widthCells: 1.17, heightCells: 1.17 },
    heightSteps: 9,
    roofClutter: [
      // Water tank on the roof's centre line, its top rim at art row 0.
      { minX: 0.4125, minY: 0.4125, widthCells: 0.3, heightCells: 0.3, heightSteps: 1.5 },
    ],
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
  // The anchor sits over the block's centre, so the wall box's own centre is
  // wherever that box's centre projects relative to it.
  const { wallBox, blockCells } = building;

  /** Where a box of world cells lands in art, given the height it stands at. */
  function projectBox(box, baseSteps) {
    const offsetCellsX = box.minX + box.widthCells / 2 - blockCells.width / 2;
    const offsetCellsY = box.minY + box.heightCells / 2 - blockCells.height / 2;
    const spanCells = box.widthCells + box.heightCells;
    return {
      centerX: building.anchor.x + (offsetCellsX - offsetCellsY) * (TILE_WIDTH / 2),
      centerY:
        building.anchor.y +
        (offsetCellsX + offsetCellsY) * (TILE_HEIGHT / 2) -
        baseSteps * ELEVATION_STEP_PIXELS,
      halfWidth: (spanCells * TILE_WIDTH) / 4,
      halfHeight: (spanCells * TILE_HEIGHT) / 4,
    };
  }

  const base = projectBox(wallBox, 0);
  const { centerX, centerY, halfWidth: diamondHalfWidth, halfHeight: diamondHalfHeight } = base;
  // Each roof feature is a small solid standing on the roof, so it splits into
  // wall and top face exactly as the building does, only from a raised base.
  const clutter = (building.roofClutter ?? []).map((box) => ({
    box,
    ...projectBox(box, building.heightSteps),
  }));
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

      const offsetX = Math.min(Math.abs(x - centerX), diamondHalfWidth);
      const halfDepth = diamondHalfHeight - offsetX * (TILE_HEIGHT / TILE_WIDTH);
      const groundY = centerY + halfDepth;
      const rooflineY = groundY - building.heightSteps * ELEVATION_STEP_PIXELS;
      // The top face's far edge: the roof diamond is as deep as the base one.
      const roofBackY = rooflineY - 2 * halfDepth;

      // A wall climbs with the column, but a flat roof does not: going up the
      // screen across a top face moves away from the camera at constant
      // height. Running the wall formula over the whole sprite made every roof
      // read taller toward its back edge, and the shader unprojects that
      // height, so a shadow crossing a roof landed on the wrong cells.
      // A described roof feature wins wherever its own silhouette covers the
      // pixel: its base sits on the roof, at a height we know, so it splits
      // into wall and top face the same way and needs no guess about how far
      // back along the column it stands.
      let clutterSteps;
      for (const item of clutter) {
        const clutterOffsetX = Math.abs(x - item.centerX);
        if (clutterOffsetX > item.halfWidth) {
          continue;
        }
        const clutterHalfDepth = item.halfHeight - clutterOffsetX * (TILE_HEIGHT / TILE_WIDTH);
        const clutterGroundY = item.centerY + clutterHalfDepth;
        const clutterBackY =
          clutterGroundY - item.box.heightSteps * ELEVATION_STEP_PIXELS - 2 * clutterHalfDepth;
        if (y > clutterGroundY || y < clutterBackY) {
          continue;
        }
        const rise = Math.min((clutterGroundY - y) / ELEVATION_STEP_PIXELS, item.box.heightSteps);
        clutterSteps = Math.max(clutterSteps ?? 0, building.heightSteps + rise);
      }

      let rawSteps;
      if (clutterSteps !== undefined) {
        rawSteps = clutterSteps;
      } else if (y >= rooflineY) {
        rawSteps = Math.max(0, (groundY - y) / ELEVATION_STEP_PIXELS);
      } else if (y >= roofBackY) {
        rawSteps = building.heightSteps;
      } else {
        // Undescribed clutter — vents, chimneys, aerials. Its base is hidden
        // inside the roof band, so height comes off the roof's far edge, which
        // under-reads anything standing further forward.
        rawSteps = building.heightSteps + (roofBackY - y) / ELEVATION_STEP_PIXELS;
      }
      const steps = Math.min(rawSteps, roofClutterCapSteps, MAX_HEIGHT_STEPS);
      // Anything at or below its own ground line is the drawn pavement, not a
      // wall: tagging it as one would shade it by the light's angle and start
      // its shadow ray a quarter cell out along a normal it does not have.
      const face = steps <= 0 || y < rooflineY ? 0x00 : x >= centerX ? 0x80 : 0xff;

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
