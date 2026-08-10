/**
 * Registers the approved high-detail NW image-generation study to the runtime
 * canvas without changing its proportions. Geometry is revised to this review
 * candidate only after visual approval.
 *
 * Run: node tools/register-shophouse-style-board.mjs [input.png] [output.png]
 */
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

import { decodePng, encodePng } from './lib/png.mjs';

const sourceDirectory = resolve(
  import.meta.dirname,
  '../worlds/prototype/assets/sources/shophouse-v4',
);
const [
  ,
  ,
  inputArgument = 'style-board-nw.imagegen.v1.alpha.png',
  outputArgument = 'beauty-nw.imagegen.v2.png',
] = process.argv;
const source = decodePng(await readFile(resolve(sourceDirectory, inputArgument)));
const logicalSize = { width: 449, height: 584 };
const groundBottom = 576;

function alphaBounds(image) {
  const bounds = { x: image.width, y: image.height, right: -1, bottom: -1 };
  for (let y = 0; y < image.height; y += 1) {
    for (let x = 0; x < image.width; x += 1) {
      if (image.pixels[(y * image.width + x) * 4 + 3] < 128) continue;
      bounds.x = Math.min(bounds.x, x);
      bounds.y = Math.min(bounds.y, y);
      bounds.right = Math.max(bounds.right, x);
      bounds.bottom = Math.max(bounds.bottom, y);
    }
  }
  if (bounds.right < bounds.x) throw new Error('Style board contains no opaque pixels.');
  return {
    x: bounds.x,
    y: bounds.y,
    width: bounds.right - bounds.x + 1,
    height: bounds.bottom - bounds.y + 1,
  };
}

const sourceBounds = alphaBounds(source);
const scale = logicalSize.width / sourceBounds.width;
const targetBounds = {
  x: 0,
  y: groundBottom - Math.round(sourceBounds.height * scale),
  width: logicalSize.width,
  height: Math.round(sourceBounds.height * scale),
};
if (targetBounds.y < 0 || targetBounds.y + targetBounds.height > logicalSize.height) {
  throw new RangeError('Proportional style-board fit exceeds the runtime canvas.');
}

const pixels = Buffer.alloc(logicalSize.width * logicalSize.height * 4);
for (let y = 0; y < targetBounds.height; y += 1) {
  const sourceY =
    sourceBounds.y +
    Math.min(sourceBounds.height - 1, Math.floor((y * sourceBounds.height) / targetBounds.height));
  for (let x = 0; x < targetBounds.width; x += 1) {
    const sourceX =
      sourceBounds.x +
      Math.min(sourceBounds.width - 1, Math.floor((x * sourceBounds.width) / targetBounds.width));
    const sourceOffset = (sourceY * source.width + sourceX) * 4;
    if (source.pixels[sourceOffset + 3] < 128) continue;
    const targetOffset = ((targetBounds.y + y) * logicalSize.width + targetBounds.x + x) * 4;
    pixels[targetOffset] = source.pixels[sourceOffset];
    pixels[targetOffset + 1] = source.pixels[sourceOffset + 1];
    pixels[targetOffset + 2] = source.pixels[sourceOffset + 2];
    pixels[targetOffset + 3] = 255;
  }
}

const output = resolve(sourceDirectory, outputArgument);
await writeFile(output, encodePng(logicalSize.width, logicalSize.height, pixels));
console.log(
  `Generated ${output} · source ${sourceBounds.width}x${sourceBounds.height} -> bounds ${targetBounds.x},${targetBounds.y} ${targetBounds.width}x${targetBounds.height}`,
);
