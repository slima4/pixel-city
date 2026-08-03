import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { deflateSync } from 'node:zlib';

const logicalWidth = 64;
const logicalHeight = 128;
const regions = [
  {
    atlasX: 0,
    sourceX: 1,
    sourceY: 0,
    width: 62,
    height: 127,
    includes: (surface) => surface !== undefined,
  },
  {
    atlasX: 62,
    sourceX: 1,
    sourceY: 0,
    width: 62,
    height: 127,
    includes: (surface) => surface === 'top' || surface === 'left',
  },
  {
    atlasX: 124,
    sourceX: 32,
    sourceY: 16,
    width: 31,
    height: 111,
    includes: (surface) => surface === 'right',
  },
];
const width = 155;
const height = 127;
const output = resolve(
  import.meta.dirname,
  '../worlds/prototype/assets/atlases/prototype.placeholders.v1.png',
);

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

function pointInPolygon(x, y, polygon) {
  let inside = false;
  for (let index = 0, previous = polygon.length - 1; index < polygon.length; index += 1) {
    const current = polygon[index];
    const prior = polygon[previous];
    const crosses =
      current.y > y !== prior.y > y &&
      x < ((prior.x - current.x) * (y - current.y)) / (prior.y - current.y) + current.x;
    if (crosses) inside = !inside;
    previous = index;
  }
  return inside;
}

const top = [
  { x: 32, y: 0 },
  { x: 63, y: 16 },
  { x: 32, y: 32 },
  { x: 1, y: 16 },
];
const left = [
  { x: 1, y: 16 },
  { x: 32, y: 32 },
  { x: 32, y: 127 },
  { x: 1, y: 111 },
];
const right = [
  { x: 32, y: 32 },
  { x: 63, y: 16 },
  { x: 63, y: 111 },
  { x: 32, y: 127 },
];

function logicalPixel(x, y) {
  if (x < 0 || x >= logicalWidth || y < 0 || y >= logicalHeight) return undefined;
  if (pointInPolygon(x + 0.5, y + 0.5, top)) {
    return { surface: 'top', color: [232, 238, 235, 255] };
  }
  if (pointInPolygon(x + 0.5, y + 0.5, left)) {
    return { surface: 'left', color: [177, 188, 183, 255] };
  }
  if (pointInPolygon(x + 0.5, y + 0.5, right)) {
    return { surface: 'right', color: [132, 145, 140, 255] };
  }
  return undefined;
}

const raw = Buffer.alloc((width * 4 + 1) * height);

for (let y = 0; y < height; y += 1) {
  const row = y * (width * 4 + 1);
  raw[row] = 0;
  for (let x = 0; x < width; x += 1) {
    const offset = row + 1 + x * 4;
    const region = regions.find(
      (candidate) =>
        x >= candidate.atlasX && x < candidate.atlasX + candidate.width && y < candidate.height,
    );
    const pixel =
      region === undefined
        ? undefined
        : logicalPixel(x - region.atlasX + region.sourceX, y + region.sourceY);
    const color =
      pixel !== undefined && region?.includes(pixel.surface) ? pixel.color : [0, 0, 0, 0];
    raw.set(color, offset);
  }
}

const header = Buffer.alloc(13);
header.writeUInt32BE(width, 0);
header.writeUInt32BE(height, 4);
header.set([8, 6, 0, 0, 0], 8);
const png = Buffer.concat([
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  chunk('IHDR', header),
  chunk('IDAT', deflateSync(raw, { level: 9 })),
  chunk('IEND', Buffer.alloc(0)),
]);

await mkdir(dirname(output), { recursive: true });
await writeFile(output, png);
console.log(`Generated ${output} (${png.length} bytes)`);
