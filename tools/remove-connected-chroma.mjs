/** Remove only chroma-like pixels connected to the canvas border. */
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

import { decodePng, encodePng } from './lib/png.mjs';

const [, , inputArgument, outputArgument, protectionArgument] = process.argv;
if ([inputArgument, outputArgument].includes(undefined)) {
  throw new Error('Expected <input.png> <output.png>.');
}
const source = decodePng(await readFile(resolve(inputArgument)));
const protectedPolygons =
  protectionArgument === undefined
    ? []
    : JSON.parse(await readFile(resolve(protectionArgument), 'utf8')).polygons;
const pixels = Buffer.from(source.pixels);
const background = new Uint8Array(source.width * source.height);
const pending = [];

function chromaLike(index) {
  const offset = index * 4;
  const r = source.pixels[offset];
  const g = source.pixels[offset + 1];
  const b = source.pixels[offset + 2];
  return g > 125 && g > r * 1.45 && g > b * 1.25;
}

function seed(index) {
  if (background[index] === 1 || !chromaLike(index)) return;
  background[index] = 1;
  pending.push(index);
}

for (let x = 0; x < source.width; x += 1) {
  seed(x);
  seed((source.height - 1) * source.width + x);
}
for (let y = 0; y < source.height; y += 1) {
  seed(y * source.width);
  seed(y * source.width + source.width - 1);
}

while (pending.length > 0) {
  const index = pending.pop();
  const x = index % source.width;
  for (const near of [index - 1, index + 1, index - source.width, index + source.width]) {
    const nearX = near % source.width;
    if (
      near < 0 ||
      near >= background.length ||
      (nearX === source.width - 1 && x === 0) ||
      (nearX === 0 && x === source.width - 1) ||
      background[near] === 1 ||
      !chromaLike(near)
    )
      continue;
    background[near] = 1;
    pending.push(near);
  }
}

let transparentPixels = 0;
function insidePolygon(x, y, polygon) {
  let inside = false;
  for (let index = 0, previous = polygon.length - 1; index < polygon.length; previous = index++) {
    const a = polygon[index];
    const b = polygon[previous];
    if (a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}
for (let index = 0; index < background.length; index += 1) {
  const offset = index * 4;
  const x = index % source.width;
  const y = Math.floor(index / source.width);
  const protectedPixel = protectedPolygons.some((polygon) => insidePolygon(x, y, polygon));
  pixels[offset + 3] = background[index] === 1 && !protectedPixel ? 0 : 255;
  if (pixels[offset + 3] === 0) transparentPixels += 1;
}
await writeFile(resolve(outputArgument), encodePng(source.width, source.height, pixels));
console.log(
  `wrote ${resolve(outputArgument)} · ${transparentPixels} connected chroma pixels removed`,
);
