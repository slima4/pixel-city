/** Compose two equal-size transparent images into a simple side-by-side sheet. */
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

import { decodePng, encodePng } from './lib/png.mjs';

const [, , leftArgument, rightArgument, outputArgument] = process.argv;
if ([leftArgument, rightArgument, outputArgument].includes(undefined)) {
  throw new Error('Expected <left.png> <right.png> <output.png>.');
}
const left = decodePng(await readFile(resolve(leftArgument)));
const right = decodePng(await readFile(resolve(rightArgument)));
if (left.width !== right.width || left.height !== right.height) {
  throw new RangeError('Pair images must have equal dimensions.');
}
const gap = 16;
const width = left.width * 2 + gap;
const pixels = Buffer.alloc(width * left.height * 4);
for (let y = 0; y < left.height; y += 1) {
  const sourceStart = y * left.width * 4;
  const sourceEnd = sourceStart + left.width * 4;
  left.pixels.copy(pixels, y * width * 4, sourceStart, sourceEnd);
  right.pixels.copy(pixels, (y * width + left.width + gap) * 4, sourceStart, sourceEnd);
}
await writeFile(resolve(outputArgument), encodePng(width, left.height, pixels));
console.log(`wrote ${resolve(outputArgument)} (${width}x${left.height})`);
