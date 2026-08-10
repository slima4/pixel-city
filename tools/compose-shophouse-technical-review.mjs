/**
 * Decodes the geometry-authored shophouse receiver and occluder data into
 * human-readable review images. Generated data remains untouched.
 *
 * Run: node tools/compose-shophouse-technical-review.mjs
 */
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

import { drawText, textWidth } from './lib/pixel-font.mjs';
import { decodePng, encodePng } from './lib/png.mjs';

const sourceDirectory = resolve(
  import.meta.dirname,
  '../worlds/prototype/assets/sources/shophouse-v4',
);
const contract = JSON.parse(
  await readFile(resolve(sourceDirectory, 'technical-contract.json'), 'utf8'),
);
const topSteps = 20;
const orientations = await Promise.all(
  contract.orientations.map(async (metadata) => ({
    metadata,
    id: metadata.id.toUpperCase(),
    blockout: decodePng(await readFile(resolve(sourceDirectory, metadata.blockout))),
    receiver: decodePng(await readFile(resolve(sourceDirectory, metadata.receiverMap))),
  })),
);

const background = [13, 20, 24, 255];
const heatStops = [
  [0, [33, 20, 61]],
  [0.25, [34, 91, 120]],
  [0.5, [45, 168, 131]],
  [0.75, [165, 217, 79]],
  [1, [255, 242, 107]],
];

function heatColor(level) {
  const clamped = Math.min(1, Math.max(0, level));
  const upperIndex = Math.max(
    1,
    heatStops.findIndex(([position]) => position >= clamped),
  );
  const [lowerPosition, lowerColor] = heatStops[upperIndex - 1];
  const [upperPosition, upperColor] = heatStops[upperIndex];
  const mix = (clamped - lowerPosition) / (upperPosition - lowerPosition);
  return lowerColor.map((channel, index) =>
    Math.round(channel + (upperColor[index] - channel) * mix),
  );
}

function makeCanvas(width, height) {
  const pixels = Buffer.alloc(width * height * 4);
  for (let offset = 0; offset < pixels.length; offset += 4) pixels.set(background, offset);
  return {
    width,
    height,
    pixels,
    plot(x, y, color) {
      if (x < 0 || y < 0 || x >= width || y >= height) return;
      pixels.set(color, (y * width + x) * 4);
    },
  };
}

function validateReceiver({ id, blockout, receiver, metadata }) {
  if (blockout.width !== receiver.width || blockout.height !== receiver.height) {
    throw new RangeError(`${id} blockout and receiver dimensions differ.`);
  }
  const bounds = { x: receiver.width, y: receiver.height, right: -1, bottom: -1 };
  const faces = new Set();
  let maximumHeight = 0;
  for (let y = 0; y < receiver.height; y += 1) {
    for (let x = 0; x < receiver.width; x += 1) {
      const offset = (y * receiver.width + x) * 4;
      if (receiver.pixels[offset + 3] === 0) continue;
      maximumHeight = Math.max(maximumHeight, receiver.pixels[offset]);
      faces.add(receiver.pixels[offset + 2]);
      bounds.x = Math.min(bounds.x, x);
      bounds.y = Math.min(bounds.y, y);
      bounds.right = Math.max(bounds.right, x);
      bounds.bottom = Math.max(bounds.bottom, y);
    }
  }
  const actualBounds = {
    x: bounds.x,
    y: bounds.y,
    width: bounds.right - bounds.x + 1,
    height: bounds.bottom - bounds.y + 1,
  };
  if (JSON.stringify(actualBounds) !== JSON.stringify(metadata.visualBounds)) {
    throw new RangeError(`${id} encoded silhouette does not match its declared visual bounds.`);
  }
  if ([...faces].some((face) => ![0, 128, 255].includes(face)) || faces.size !== 3) {
    throw new RangeError(`${id} receiver must contain only flat, X, and Y face tags.`);
  }
  const expectedMaximum = Math.round((topSteps / contract.projection.maximumHeightSteps) * 255);
  if (maximumHeight !== expectedMaximum) {
    throw new RangeError(`${id} receiver does not reach the ${topSteps}-step tank top.`);
  }
}

for (const orientation of orientations) validateReceiver(orientation);

function decodedPixel(kind, source, offset) {
  if (source.pixels[offset + 3] < 128) return undefined;
  if (kind === 'blockout') return [...source.pixels.subarray(offset, offset + 4)];
  if (kind === 'height') {
    const steps = (source.pixels[offset] / 255) * contract.projection.maximumHeightSteps;
    return [...heatColor(steps / topSteps), 255];
  }
  const face = source.pixels[offset + 2];
  return face < 64 ? [80, 190, 170, 255] : face < 192 ? [236, 153, 70, 255] : [174, 110, 220, 255];
}

function drawThumbnail(canvas, source, kind, targetX, targetY, divisor = 2) {
  const targetWidth = Math.ceil(source.width / divisor);
  const targetHeight = Math.ceil(source.height / divisor);
  for (let y = 0; y < targetHeight; y += 1) {
    for (let x = 0; x < targetWidth; x += 1) {
      const sourceX = Math.min(source.width - 1, x * divisor);
      const sourceY = Math.min(source.height - 1, y * divisor);
      const offset = (sourceY * source.width + sourceX) * 4;
      const color = decodedPixel(kind, source, offset);
      if (color !== undefined) canvas.plot(targetX + x, targetY + y, color);
    }
  }
}

const thumbnailWidth = Math.ceil(orientations[0].blockout.width / 2);
const thumbnailHeight = Math.ceil(orientations[0].blockout.height / 2);
const margin = 20;
const gap = 10;
const panelGap = 18;
const headingHeight = 24;
const panelWidth = thumbnailWidth * 3 + gap * 2;
const panelHeight = headingHeight + thumbnailHeight;
const sheet = makeCanvas(
  margin * 2 + panelWidth * 2 + panelGap,
  margin * 2 + panelHeight * 2 + panelGap,
);

for (const [index, orientation] of orientations.entries()) {
  const column = index % 2;
  const row = Math.floor(index / 2);
  const x = margin + column * (panelWidth + panelGap);
  const y = margin + row * (panelHeight + panelGap);
  const entries = [
    [`${orientation.id} / BLOCK`, orientation.blockout, 'blockout'],
    ['HEIGHT 0-20', orientation.receiver, 'height'],
    ['FACE F-X-Y', orientation.receiver, 'face'],
  ];
  for (const [entryIndex, [label, source, kind]] of entries.entries()) {
    const entryX = x + entryIndex * (thumbnailWidth + gap);
    const labelX = entryX + Math.floor((thumbnailWidth - textWidth(label, 2)) / 2);
    drawText(
      (pixelX, pixelY) => sheet.plot(pixelX, pixelY, [126, 231, 213, 255]),
      labelX,
      y + 4,
      label,
      2,
    );
    drawThumbnail(sheet, source, kind, entryX, y + headingHeight);
  }
}

const sheetPath = resolve(sourceDirectory, 'technical-review.png');
await writeFile(sheetPath, encodePng(sheet.width, sheet.height, sheet.pixels));
console.log(`Generated ${sheetPath} (${sheet.width}x${sheet.height})`);

const cells = 64;
const mapMargin = 28;
const mapWidth = contract.footprint.widthCells * cells;
const mapHeight = contract.footprint.heightCells * cells;
const caster = makeCanvas(mapWidth + mapMargin * 2, mapHeight + mapMargin * 2);
const occluders = contract.shadowMasses.filter(({ occludes }) => occludes);
for (let y = 0; y < mapHeight; y += 1) {
  for (let x = 0; x < mapWidth; x += 1) {
    const worldX = (x + 0.5) / cells;
    const worldY = (y + 0.5) / cells;
    const top = occluders.reduce((highest, mass) => {
      const inside =
        worldX >= mass.minX &&
        worldX < mass.minX + mass.widthCells &&
        worldY >= mass.minY &&
        worldY < mass.minY + mass.heightCells;
      return inside ? Math.max(highest, mass.baseSteps + mass.heightSteps) : highest;
    }, 0);
    caster.plot(mapMargin + x, mapMargin + mapHeight - 1 - y, [...heatColor(top / topSteps), 255]);
  }
}
for (let cell = 0; cell <= contract.footprint.widthCells; cell += 1) {
  const position = mapMargin + cell * cells;
  for (let y = mapMargin; y < mapMargin + mapHeight; y += 1)
    caster.plot(position, y, [14, 34, 38, 255]);
}
for (let cell = 0; cell <= contract.footprint.heightCells; cell += 1) {
  const position = mapMargin + cell * cells;
  for (let x = mapMargin; x < mapMargin + mapWidth; x += 1)
    caster.plot(x, position, [14, 34, 38, 255]);
}
const casterTitle = 'TOP-DOWN OCCLUDER / HEIGHT 0-20';
drawText(
  (x, y) => caster.plot(x, y, [126, 231, 213, 255]),
  Math.floor((caster.width - textWidth(casterTitle, 2)) / 2),
  8,
  casterTitle,
  2,
);
const casterPath = resolve(sourceDirectory, 'occluder-review.png');
await writeFile(casterPath, encodePng(caster.width, caster.height, caster.pixels));
console.log(`Generated ${casterPath} (${caster.width}x${caster.height})`);
