/**
 * Composes the four canonical shophouse blockout or beauty renders into one sheet.
 *
 * Run: node tools/compose-shophouse-blockout-review.mjs [blockout|beauty]
 */
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { drawText, textWidth } from './lib/pixel-font.mjs';
import { decodePng, encodePng } from './lib/png.mjs';

const sourceDirectory = resolve(
  import.meta.dirname,
  '../worlds/prototype/assets/sources/shophouse-v4',
);
const mode = process.argv[2] ?? 'blockout';
if (!['blockout', 'beauty'].includes(mode)) {
  throw new RangeError('Review mode must be blockout or beauty.');
}
const views = ['nw', 'ne', 'se', 'sw'].map((orientation) => [
  orientation.toUpperCase(),
  mode === 'blockout' ? `blockout-${orientation}.png` : `beauty-${orientation}.v1.png`,
]);
const renders = await Promise.all(
  views.map(async ([label, filename]) => [
    label,
    decodePng(await readFile(resolve(sourceDirectory, filename))),
  ]),
);

const [{ width: renderWidth, height: renderHeight }] = renders.map(([, render]) => render);
for (const [label, render] of renders) {
  if (render.width !== renderWidth || render.height !== renderHeight) {
    throw new RangeError(`${label} render does not match ${renderWidth}x${renderHeight}.`);
  }
}

const margin = 24;
const gutter = 16;
const labelHeight = 32;
const width = margin * 2 + renderWidth * 2 + gutter;
const height = margin * 2 + (labelHeight + renderHeight) * 2 + gutter;
const pixels = Buffer.alloc(width * height * 4);

function setPixel(x, y, color) {
  if (x < 0 || y < 0 || x >= width || y >= height) return;
  const offset = (y * width + x) * 4;
  pixels.set(color, offset);
}

for (let y = 0; y < height; y += 1) {
  for (let x = 0; x < width; x += 1) {
    setPixel(x, y, [13, 20, 24, 255]);
  }
}

function composite(render, targetX, targetY) {
  for (let y = 0; y < render.height; y += 1) {
    for (let x = 0; x < render.width; x += 1) {
      const sourceOffset = (y * render.width + x) * 4;
      const alpha = render.pixels[sourceOffset + 3] / 255;
      if (alpha === 0) continue;
      const targetOffset = ((targetY + y) * width + targetX + x) * 4;
      for (let channel = 0; channel < 3; channel += 1) {
        pixels[targetOffset + channel] = Math.round(
          render.pixels[sourceOffset + channel] * alpha +
            pixels[targetOffset + channel] * (1 - alpha),
        );
      }
      pixels[targetOffset + 3] = 255;
    }
  }
}

for (const [index, [label, render]] of renders.entries()) {
  const column = index % 2;
  const row = Math.floor(index / 2);
  const x = margin + column * (renderWidth + gutter);
  const y = margin + row * (labelHeight + renderHeight + gutter);
  const labelScale = 4;
  const labelX = x + Math.floor((renderWidth - textWidth(label, labelScale)) / 2);
  drawText(
    (pixelX, pixelY) => setPixel(pixelX, pixelY, [126, 231, 213, 255]),
    labelX,
    y,
    label,
    labelScale,
  );
  composite(render, x, y + labelHeight);
}

const output = resolve(sourceDirectory, `${mode}-review.png`);
await writeFile(output, encodePng(width, height, pixels));
console.log(`Generated ${output} (${width}x${height})`);
