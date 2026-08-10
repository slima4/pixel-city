/** Collapse an image-generated semantic render to a small exact RGB palette. */
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

import { decodePng, encodePng } from './lib/png.mjs';

const [, , inputArgument, outputArgument, beautyArgument] = process.argv;
if ([inputArgument, outputArgument].includes(undefined)) {
  throw new Error('Expected <input.png> <output.png>.');
}

const palette = [
  ['roof', [20, 54, 125]],
  ['left-wall', [255, 103, 92]],
  ['right-wall', [244, 173, 34]],
  ['parapet-trim', [255, 246, 207]],
  ['tank-top', [208, 235, 181]],
  ['tank-left', [62, 186, 69]],
  ['tank-right', [36, 140, 48]],
  ['equipment', [0, 220, 255]],
  ['window', [18, 73, 225]],
  ['emissive', [255, 245, 0]],
  ['door-structure', [155, 75, 220]],
];
const source = decodePng(await readFile(resolve(inputArgument)));
const beauty =
  beautyArgument === undefined ? undefined : decodePng(await readFile(resolve(beautyArgument)));
if (beauty !== undefined && (beauty.width !== source.width || beauty.height !== source.height)) {
  throw new RangeError('Optional beauty reference must match the semantic render dimensions.');
}
const pixels = Buffer.alloc(source.pixels.length);
const counts = Object.fromEntries(palette.map(([id]) => [id, 0]));

for (let offset = 0; offset < source.pixels.length; offset += 4) {
  if (source.pixels[offset + 3] < 128) continue;
  const color = source.pixels.subarray(offset, offset + 3);
  const [id, nearest] = palette.reduce(
    (best, entry) => {
      const distance = entry[1].reduce(
        (sum, channel, index) => sum + (channel - color[index]) ** 2,
        0,
      );
      return distance < best.distance ? { entry, distance } : best;
    },
    { entry: palette[0], distance: Number.POSITIVE_INFINITY },
  ).entry;
  pixels.set([...nearest, 255], offset);
  counts[id] += 1;
}

if (beauty !== undefined) {
  const window = palette.find(([id]) => id === 'window')[1];
  const emissive = palette.find(([id]) => id === 'emissive')[1];
  const isColor = (offset, color) =>
    color.every((channel, index) => pixels[offset + index] === channel);
  const visited = new Uint8Array(source.width * source.height);
  for (let start = 0; start < visited.length; start += 1) {
    const startOffset = start * 4;
    if (visited[start] === 1 || (!isColor(startOffset, window) && !isColor(startOffset, emissive)))
      continue;
    const component = [];
    const pending = [start];
    visited[start] = 1;
    let warmOverlap = 0;
    while (pending.length > 0) {
      const index = pending.pop();
      component.push(index);
      const offset = index * 4;
      const r = beauty.pixels[offset];
      const g = beauty.pixels[offset + 1];
      const b = beauty.pixels[offset + 2];
      if (r > 150 && g > 75 && g < 210 && b < 80) warmOverlap += 1;
      const x = index % source.width;
      for (const near of [index - 1, index + 1, index - source.width, index + source.width]) {
        const nearX = near % source.width;
        const nearOffset = near * 4;
        if (
          near < 0 ||
          near >= visited.length ||
          (nearX === source.width - 1 && x === 0) ||
          (nearX === 0 && x === source.width - 1) ||
          visited[near] === 1 ||
          (!isColor(nearOffset, window) && !isColor(nearOffset, emissive))
        )
          continue;
        visited[near] = 1;
        pending.push(near);
      }
    }
    const target = warmOverlap >= 5 ? emissive : window;
    for (const index of component) pixels.set(target, index * 4);
  }
  counts.window = 0;
  counts.emissive = 0;
  for (let offset = 0; offset < pixels.length; offset += 4) {
    if (isColor(offset, window)) counts.window += 1;
    if (isColor(offset, emissive)) counts.emissive += 1;
  }
}

await writeFile(resolve(outputArgument), encodePng(source.width, source.height, pixels));
console.log(JSON.stringify({ output: resolve(outputArgument), palette: counts }, null, 2));
