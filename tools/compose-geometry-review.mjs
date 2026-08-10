/** Makes an art / blockout / registration-overlay strip for visual approval. */
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

import { decodePng, encodePng } from './lib/png.mjs';

const [, , artArgument, blockoutArgument, outputArgument] = process.argv;
if (artArgument === undefined || blockoutArgument === undefined || outputArgument === undefined) {
  throw new Error('Expected <art.png> <blockout.png> <out.png>.');
}

const art = decodePng(await readFile(resolve(artArgument)));
const blockout = decodePng(await readFile(resolve(blockoutArgument)));
if (art.width !== blockout.width || art.height !== blockout.height) {
  throw new Error('Art and blockout dimensions must match.');
}

const gap = 16;
const width = art.width * 3 + gap * 2;
const pixels = Buffer.alloc(width * art.height * 4);

function copyPixel(source, sourceIndex, targetX, targetY) {
  const targetIndex = (targetY * width + targetX) * 4;
  source.copy(pixels, targetIndex, sourceIndex, sourceIndex + 4);
}

function blockoutEdge(x, y) {
  const index = (y * blockout.width + x) * 4;
  if (blockout.pixels[index + 3] < 128) return false;
  const color = blockout.pixels.subarray(index, index + 3);
  return [
    [x - 1, y],
    [x + 1, y],
    [x, y - 1],
    [x, y + 1],
  ].some(([nearX, nearY]) => {
    if (nearX < 0 || nearY < 0 || nearX >= blockout.width || nearY >= blockout.height) {
      return true;
    }
    const near = (nearY * blockout.width + nearX) * 4;
    return (
      blockout.pixels[near + 3] < 128 ||
      color.some((channel, offset) => Math.abs(channel - blockout.pixels[near + offset]) > 12)
    );
  });
}

for (let y = 0; y < art.height; y += 1) {
  for (let x = 0; x < art.width; x += 1) {
    const source = (y * art.width + x) * 4;
    copyPixel(art.pixels, source, x, y);
    copyPixel(blockout.pixels, source, x + art.width + gap, y);
    copyPixel(art.pixels, source, x + (art.width + gap) * 2, y);

    if (!blockoutEdge(x, y)) continue;
    const overlay = (y * width + x + (art.width + gap) * 2) * 4;
    pixels[overlay] = 0x51;
    pixels[overlay + 1] = 0xd6;
    pixels[overlay + 2] = 0xc2;
    pixels[overlay + 3] = 0xff;
  }
}

await writeFile(resolve(outputArgument), encodePng(width, art.height, pixels));
console.log(`wrote ${resolve(outputArgument)}`);
