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
 * Heights come from rasterizing the building as a set of boxes, each with its
 * own plan position, base height, and height. A pixel takes the first box whose
 * silhouette covers it, in painter's order; below that box's roofline it climbs
 * with its art column, across its top face it sits at the box's own height, and
 * a pixel no box claims is drawn pavement at zero.
 *
 * Those boxes are the building's measured parts, not its footprint block. Both
 * sprites draw pavement around themselves and stand well inside their block, and
 * the tower's storefront podium is a separate mass entirely — describing only
 * the main one left the podium reading as ground, so the podium's own shadow
 * fell across its face.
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
 * Each building is a list of boxes, in cells from its footprint block's minimum
 * corner. `baseSteps` is the height a box stands at, so a podium and the tower
 * above it are peers, and a water tank is a box standing on a roof.
 *
 * The plan positions come from ground contact, read off each sprite by walking
 * up every art column to where the building stops and drawn pavement starts.
 * Heights come from the roof's own vertex once the plan is pinned.
 *
 * These repeat the caster grids in `pixel-art-fixture.ts`; both belong on the
 * asset manifest, which cannot hold them yet.
 */
const buildings = [
  {
    atlasId: 'prototype.pixelart.v1',
    regionId: 'corner_store',
    anchor: { x: 63, y: 94 },
    blockCells: { width: 2, height: 2 },
    masses: [
      { minX: 0.07, minY: 0.08, widthCells: 1.7, heightCells: 1.7, baseSteps: 0, heightSteps: 4 },
      // Water tank by the right corner, 19 px across, legs on the roof.
      {
        minX: 1.14,
        minY: 0.39,
        widthCells: 0.3,
        heightCells: 0.3,
        baseSteps: 4,
        heightSteps: 1.5,
      },
    ],
  },
  {
    atlasId: 'prototype.pixelart.tower.v1',
    regionId: 'apartment_tower',
    anchor: { x: 53, y: 186 },
    blockCells: { width: 2, height: 2 },
    masses: [
      {
        minX: 0.15,
        minY: 0.15,
        widthCells: 1.17,
        heightCells: 1.17,
        baseSteps: 0,
        heightSteps: 9,
      },
      // Storefront podium along the tower's +x side; its own wall meets the
      // pavement at local x 1.84, from y 0.41 through 1.25.
      {
        minX: 1.32,
        minY: 0.41,
        widthCells: 0.52,
        heightCells: 0.84,
        baseSteps: 0,
        heightSteps: 2,
      },
      // Water tank on the roof's centre line, top rim at art row 0.
      {
        minX: 0.4125,
        minY: 0.4125,
        widthCells: 0.3,
        heightCells: 0.3,
        baseSteps: 9,
        heightSteps: 1.5,
      },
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
  const { blockCells } = building;

  /** Where a box of world cells lands in art, given the height it stands at. */
  function projectBox(box) {
    const offsetCellsX = box.minX + box.widthCells / 2 - blockCells.width / 2;
    const offsetCellsY = box.minY + box.heightCells / 2 - blockCells.height / 2;
    const spanCells = box.widthCells + box.heightCells;
    return {
      box,
      centerX: building.anchor.x + (offsetCellsX - offsetCellsY) * (TILE_WIDTH / 2),
      centerY:
        building.anchor.y +
        (offsetCellsX + offsetCellsY) * (TILE_HEIGHT / 2) -
        box.baseSteps * ELEVATION_STEP_PIXELS,
      halfWidth: (spanCells * TILE_WIDTH) / 4,
      halfHeight: (spanCells * TILE_HEIGHT) / 4,
    };
  }

  // Painter's order for the boxes: whatever stands on top wins over what it
  // stands on, then the nearer of two boxes on the ground wins over the
  // farther, exactly as the artist drew them.
  const masses = building.masses.map(projectBox).sort((left, right) => {
    if (left.box.baseSteps !== right.box.baseSteps) {
      return right.box.baseSteps - left.box.baseSteps;
    }
    const leftDepth = left.box.minX + left.box.widthCells + left.box.minY + left.box.heightCells;
    const rightDepth =
      right.box.minX + right.box.widthCells + right.box.minY + right.box.heightCells;
    return rightDepth - leftDepth;
  });
  const capSteps = Math.max(...building.masses.map((box) => box.baseSteps + box.heightSteps));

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

      // A box's silhouette is its top face plus its two visible walls. Below
      // the roofline a pixel climbs with its art column; across the top face it
      // sits at the box's own height, because going up the screen there moves
      // away from the camera rather than upward.
      let steps = 0;
      let face = 0x00;
      for (const mass of masses) {
        const offsetX = Math.abs(x - mass.centerX);
        if (offsetX > mass.halfWidth) {
          continue;
        }
        const halfDepth = mass.halfHeight - offsetX * (TILE_HEIGHT / TILE_WIDTH);
        const groundY = mass.centerY + halfDepth;
        const rooflineY = groundY - mass.box.heightSteps * ELEVATION_STEP_PIXELS;
        if (y > groundY || y < rooflineY - 2 * halfDepth) {
          continue;
        }
        if (y >= rooflineY) {
          steps = mass.box.baseSteps + (groundY - y) / ELEVATION_STEP_PIXELS;
          // Anything at or below its own ground line is drawn pavement, not a
          // wall: tagging it as one would shade it by the light's angle and
          // start its shadow ray a quarter cell out along a normal it lacks.
          face = steps <= 0 ? 0x00 : x >= mass.centerX ? 0x80 : 0xff;
        } else {
          steps = mass.box.baseSteps + mass.box.heightSteps;
          face = 0x00;
        }
        break;
      }
      steps = Math.min(Math.max(steps, 0), capSteps, MAX_HEIGHT_STEPS);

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
