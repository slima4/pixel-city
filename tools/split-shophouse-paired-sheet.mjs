/** Split an image-generated beauty/mock pair onto identical runtime canvases. */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { basename, resolve } from 'node:path';

import { decodePng, encodePng } from './lib/png.mjs';

const [, , inputArgument, outputDirectoryArgument, version = 'v1'] = process.argv;
if (inputArgument === undefined || outputDirectoryArgument === undefined) {
  throw new Error('Expected <paired.png> <output-directory>.');
}

const source = decodePng(await readFile(resolve(inputArgument)));
const outputDirectory = resolve(outputDirectoryArgument);
const canvas = { width: 449, height: 584 };
const groundBottom = 576;
const runtimeAnchorY = 464;
const maximumArtHeight = 540;
const midpoint = Math.floor(source.width / 2);

function alphaBounds(minimumX, maximumX) {
  const bounds = { x: maximumX, y: source.height, right: -1, bottom: -1 };
  for (let y = 0; y < source.height; y += 1) {
    for (let x = minimumX; x < maximumX; x += 1) {
      if (source.pixels[(y * source.width + x) * 4 + 3] < 128) continue;
      bounds.x = Math.min(bounds.x, x);
      bounds.y = Math.min(bounds.y, y);
      bounds.right = Math.max(bounds.right, x);
      bounds.bottom = Math.max(bounds.bottom, y);
    }
  }
  if (bounds.right < bounds.x) throw new Error('A paired-sheet half contains no opaque pixels.');
  return {
    x: bounds.x,
    y: bounds.y,
    width: bounds.right - bounds.x + 1,
    height: bounds.bottom - bounds.y + 1,
  };
}

const entries = [
  { id: 'beauty', bounds: alphaBounds(0, midpoint) },
  { id: 'geometry', bounds: alphaBounds(midpoint, source.width) },
];
const widest = Math.max(...entries.map(({ bounds }) => bounds.width));
const tallest = Math.max(...entries.map(({ bounds }) => bounds.height));
const scale = Math.min(canvas.width / widest, maximumArtHeight / tallest);

function register({ id, bounds }) {
  const targetWidth = Math.round(bounds.width * scale);
  const targetHeight = Math.round(bounds.height * scale);
  const targetX = Math.round((canvas.width - targetWidth) / 2);
  const targetY = groundBottom - targetHeight;
  const pixels = Buffer.alloc(canvas.width * canvas.height * 4);

  for (let y = 0; y < targetHeight; y += 1) {
    const sourceY = bounds.y + Math.min(bounds.height - 1, Math.floor(y / scale));
    for (let x = 0; x < targetWidth; x += 1) {
      const sourceX = bounds.x + Math.min(bounds.width - 1, Math.floor(x / scale));
      const sourceOffset = (sourceY * source.width + sourceX) * 4;
      if (source.pixels[sourceOffset + 3] < 128) continue;
      const targetOffset = ((targetY + y) * canvas.width + targetX + x) * 4;
      source.pixels.copy(pixels, targetOffset, sourceOffset, sourceOffset + 4);
      pixels[targetOffset + 3] = 255;
    }
  }
  return {
    id,
    pixels,
    bounds: { x: targetX, y: targetY, width: targetWidth, height: targetHeight },
  };
}

const registered = entries.map(register);
await mkdir(outputDirectory, { recursive: true });
for (const entry of registered) {
  await writeFile(
    resolve(outputDirectory, `${entry.id}-nw.paired.${version}.png`),
    encodePng(canvas.width, canvas.height, entry.pixels),
  );
}

let union = 0;
let intersection = 0;
for (let index = 3; index < registered[0].pixels.length; index += 4) {
  const beauty = registered[0].pixels[index] >= 128;
  const geometry = registered[1].pixels[index] >= 128;
  if (beauty || geometry) union += 1;
  if (beauty && geometry) intersection += 1;
}

const metadata = {
  schemaVersion: 1,
  source: basename(inputArgument),
  logicalSize: canvas,
  anchor: { x: Math.floor(canvas.width / 2), y: runtimeAnchorY },
  groundBottom,
  sharedScale: scale,
  silhouetteIntersectionOverUnion: intersection / union,
  images: Object.fromEntries(registered.map(({ id, bounds }) => [id, bounds])),
};
await writeFile(
  resolve(outputDirectory, 'paired-registration.json'),
  `${JSON.stringify(metadata, null, 2)}\n`,
);
console.log(JSON.stringify(metadata, null, 2));
