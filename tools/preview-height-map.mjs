/**
 * Makes packed lighting height maps human-readable without changing them.
 *
 * Left: source art. Right: decoded height, normalized to the asset's declared
 * top rather than the runtime-wide 64-step ceiling. Zero is violet, the top is
 * yellow, and transparent pixels remain transparent. This deliberately omits
 * the packed face-orientation channel: it is a geometry review, not a raw-data
 * dump.
 *
 * Run:
 *   node tools/preview-height-map.mjs <art.png> <height.png> <out.png> [topSteps]
 */
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

import { decodePng, encodePng } from './lib/png.mjs';

const [, , artArgument, heightArgument, outputArgument, topArgument = '20'] = process.argv;

if (artArgument === undefined || heightArgument === undefined || outputArgument === undefined) {
  throw new Error('Expected <art.png> <height.png> <out.png> [topSteps].');
}

const topSteps = Number.parseFloat(topArgument);
if (!Number.isFinite(topSteps) || topSteps <= 0 || topSteps > 64) {
  throw new RangeError('topSteps must be greater than zero and no more than 64.');
}

const art = decodePng(await readFile(resolve(artArgument)));
const heightMap = decodePng(await readFile(resolve(heightArgument)));
if (art.width !== heightMap.width || art.height !== heightMap.height) {
  throw new Error('Art and height map dimensions must match.');
}

const gap = 16;
const width = art.width * 2 + gap;
const pixels = Buffer.alloc(width * art.height * 4);

const stops = [
  [0, [33, 20, 61]],
  [0.25, [34, 91, 120]],
  [0.5, [45, 168, 131]],
  [0.75, [165, 217, 79]],
  [1, [255, 242, 107]],
];

function heatColor(level) {
  const upperIndex = Math.max(
    1,
    stops.findIndex(([position]) => position >= level),
  );
  const [lowerPosition, lowerColor] = stops[upperIndex - 1];
  const [upperPosition, upperColor] = stops[upperIndex];
  const mix = (level - lowerPosition) / (upperPosition - lowerPosition);
  return lowerColor.map((channel, index) =>
    Math.round(channel + (upperColor[index] - channel) * mix),
  );
}

for (let y = 0; y < art.height; y += 1) {
  for (let x = 0; x < art.width; x += 1) {
    const source = (y * art.width + x) * 4;
    const artTarget = (y * width + x) * 4;
    art.pixels.copy(pixels, artTarget, source, source + 4);

    if (heightMap.pixels[source + 3] < 128) {
      continue;
    }
    const encodedSteps = (heightMap.pixels[source] / 255) * 64;
    const color = heatColor(Math.min(1, Math.max(0, encodedSteps / topSteps)));
    const heightTarget = (y * width + x + art.width + gap) * 4;
    pixels[heightTarget] = color[0];
    pixels[heightTarget + 1] = color[1];
    pixels[heightTarget + 2] = color[2];
    pixels[heightTarget + 3] = 0xff;
  }
}

await writeFile(resolve(outputArgument), encodePng(width, art.height, pixels));
console.log(`wrote ${resolve(outputArgument)} · 0–${topSteps} elevation steps`);
