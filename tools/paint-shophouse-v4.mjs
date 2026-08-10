/**
 * Paints registered pixel-art materials over the approved geometry render.
 * Image generation supplies the style board; geometry remains authoritative.
 *
 * Run: node tools/paint-shophouse-v4.mjs nw
 */
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

import { decodePng, encodePng } from './lib/png.mjs';

const orientation = process.argv[2] ?? 'nw';
const debug = process.argv.includes('--debug');
if (!['nw', 'ne', 'se', 'sw'].includes(orientation)) {
  throw new RangeError('Orientation must be nw, ne, se, or sw.');
}

const sourceDirectory = resolve(
  import.meta.dirname,
  '../worlds/prototype/assets/sources/shophouse-v4',
);
const brief = JSON.parse(await readFile(resolve(sourceDirectory, 'dimensions.json'), 'utf8'));
const orientationSpec = brief.orientations.find(({ id }) => id === orientation);
const blockout = decodePng(await readFile(resolve(sourceDirectory, `blockout-${orientation}.png`)));
const receiver = decodePng(await readFile(resolve(sourceDirectory, `receiver-${orientation}.png`)));
if (blockout.width !== receiver.width || blockout.height !== receiver.height) {
  throw new RangeError('Blockout and receiver dimensions differ.');
}

const materials = [
  { id: 'glass', source: [93, 134, 146], color: [20, 43, 51] },
  { id: 'roof', source: [129, 142, 144], color: [42, 43, 44] },
  { id: 'trim', source: [221, 212, 197], color: [201, 183, 148] },
  { id: 'wall-light', source: [199, 164, 151], color: [151, 73, 55] },
  { id: 'wall-medium', source: [186, 151, 142], color: [132, 60, 47] },
  { id: 'wall-dark', source: [164, 129, 124], color: [112, 51, 43] },
  { id: 'service-top', source: [191, 168, 147], color: [184, 137, 89] },
  { id: 'service-x', source: [173, 146, 129], color: [139, 83, 55] },
  { id: 'service-y', source: [158, 129, 118], color: [105, 60, 48] },
  { id: 'door', source: [111, 101, 101], color: [48, 39, 36] },
  { id: 'steel', source: [94, 108, 111], color: [37, 41, 42] },
];
const materialById = new Map(materials.map((material) => [material.id, material]));
const length = blockout.width * blockout.height;
const materialIds = new Array(length);
const pixels = Buffer.alloc(length * 4);

function distanceSquared(left, right) {
  return left.reduce((total, channel, index) => total + (channel - right[index]) ** 2, 0);
}

function classify(index) {
  const offset = index * 4;
  const source = [...blockout.pixels.subarray(offset, offset + 3)];
  return materials.reduce((best, material) =>
    distanceSquared(source, material.source) < distanceSquared(source, best.source)
      ? material
      : best,
  );
}

function hash(x, y) {
  return ((x * 73856093) ^ (y * 19349663)) >>> 0;
}

function shade(color, amount) {
  return color.map((channel) => Math.max(0, Math.min(255, channel + amount)));
}

function modulo(value, divisor) {
  return ((value % divisor) + divisor) % divisor;
}

function setPixel(index, color) {
  const offset = index * 4;
  pixels[offset] = color[0];
  pixels[offset + 1] = color[1];
  pixels[offset + 2] = color[2];
  pixels[offset + 3] = receiver.pixels[offset + 3];
}

for (let index = 0; index < length; index += 1) {
  if (receiver.pixels[index * 4 + 3] === 0) continue;
  const material = classify(index);
  materialIds[index] = material.id;
  const x = index % blockout.width;
  const y = Math.floor(index / blockout.width);
  const variation = (hash(Math.floor(x / 3), Math.floor(y / 3)) % 3) * 3 - 3;
  setPixel(index, shade(material.color, variation));
}

function hasDifferentNeighbour(x, y, id, radius = 1) {
  for (let dy = -radius; dy <= radius; dy += 1) {
    for (let dx = -radius; dx <= radius; dx += 1) {
      const neighbourX = x + dx;
      const neighbourY = y + dy;
      if (
        neighbourX < 0 ||
        neighbourY < 0 ||
        neighbourX >= blockout.width ||
        neighbourY >= blockout.height
      ) {
        return true;
      }
      if (materialIds[neighbourY * blockout.width + neighbourX] !== id) return true;
    }
  }
  return false;
}

for (let y = 0; y < blockout.height; y += 1) {
  for (let x = 0; x < blockout.width; x += 1) {
    const index = y * blockout.width + x;
    const id = materialIds[index];
    if (id === undefined) continue;
    const face = receiver.pixels[index * 4 + 2];

    if (id?.startsWith('wall-')) {
      const courseCoordinate = face === 128 ? 2 * y + x : 2 * y - x;
      const course = Math.floor(courseCoordinate / 14);
      const mortar = modulo(courseCoordinate, 14) <= 1;
      const joint = modulo(x + modulo(course, 2) * 8, 16) === 0;
      const base = materialById.get(id).color;
      if (mortar) setPixel(index, shade(base, -27));
      else if (joint) setPixel(index, shade(base, -19));
      else if (hash(Math.floor(x / 3), course) % 23 === 0) setPixel(index, shade(base, 8));
    } else if (id === 'roof') {
      const seam = modulo(2 * y + x, 64) <= 1 || modulo(2 * y - x, 64) <= 1;
      if (seam) setPixel(index, [28, 29, 30]);
      else if (hash(Math.floor(x / 8), Math.floor(y / 4)) % 29 === 0) {
        setPixel(index, [57, 52, 48]);
      }
    } else if (id === 'trim') {
      const edge = hasDifferentNeighbour(x, y, id);
      setPixel(
        index,
        edge
          ? [112, 96, 78]
          : hash(Math.floor(x / 8), Math.floor(y / 4)) % 11 === 0
            ? [216, 198, 163]
            : [201, 183, 148],
      );
    } else if (id.startsWith('service-')) {
      const base = materialById.get(id).color;
      const coordinate = face === 128 ? 2 * y + x : 2 * y - x;
      const panelLine = face === 0 ? modulo(2 * y + x, 32) <= 1 : modulo(coordinate, 12) <= 1;
      const joint = face !== 0 && modulo(x + Math.floor(coordinate / 12) * 7, 14) === 0;
      if (panelLine || joint) setPixel(index, shade(base, -24));
    } else if (id === 'steel' && hasDifferentNeighbour(x, y, id)) {
      setPixel(index, [19, 22, 23]);
    }
  }
}

for (let index = 0; index < length; index += 1) {
  const id = materialIds[index];
  if (!id?.startsWith('wall-')) continue;
  const steps = (receiver.pixels[index * 4] / 255) * 64;
  if (steps < 0.65) setPixel(index, [82, 69, 58]);
  else if (steps >= 7.7 && steps <= 8.2) setPixel(index, [181, 158, 124]);
}

function componentsFor(id) {
  const visited = new Uint8Array(length);
  const components = [];
  for (let start = 0; start < length; start += 1) {
    if (visited[start] || materialIds[start] !== id) continue;
    const queue = [start];
    const component = [];
    visited[start] = 1;
    for (let cursor = 0; cursor < queue.length; cursor += 1) {
      const index = queue[cursor];
      component.push(index);
      const x = index % blockout.width;
      const y = Math.floor(index / blockout.width);
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        const nextX = x + dx;
        const nextY = y + dy;
        if (nextX < 0 || nextY < 0 || nextX >= blockout.width || nextY >= blockout.height) continue;
        const next = nextY * blockout.width + nextX;
        if (!visited[next] && materialIds[next] === id) {
          visited[next] = 1;
          queue.push(next);
        }
      }
    }
    if (component.length >= 12) components.push(component);
  }
  return components;
}

const glassComponents = componentsFor('glass')
  .map((indices) => {
    const xs = indices.map((index) => index % blockout.width);
    const ys = indices.map((index) => Math.floor(index / blockout.width));
    return {
      indices,
      minimumX: Math.min(...xs),
      maximumX: Math.max(...xs),
      minimumY: Math.min(...ys),
      maximumY: Math.max(...ys),
    };
  })
  .sort((left, right) => left.minimumX - right.minimumX);

function projectedOpeningCenter(opening) {
  const offset = opening.offsetCells + opening.widthCells / 2;
  let x;
  let y;
  if (opening.side === 'east' || opening.side === 'west') {
    x = opening.side === 'east' ? brief.lotCells.width / 2 : -brief.lotCells.width / 2;
    y = -brief.lotCells.depth / 2 + offset;
  } else {
    x = -brief.lotCells.width / 2 + offset;
    y = opening.side === 'north' ? brief.lotCells.depth / 2 : -brief.lotCells.depth / 2;
  }
  const angle = (orientationSpec.rotationDegrees * Math.PI) / 180;
  const rotatedX = x * Math.cos(angle) - y * Math.sin(angle);
  const rotatedY = x * Math.sin(angle) + y * Math.cos(angle);
  const z = opening.baseSteps + opening.heightSteps / 2;
  return {
    id: opening.id,
    x: blockout.width / 2 + (rotatedY - rotatedX) * 32,
    y: 464 + (rotatedX + rotatedY) * 16 - z * 16,
  };
}

const openingCenters = brief.openings
  .filter(({ kind }) => kind !== 'door')
  .map(projectedOpeningCenter);

for (const component of glassComponents) {
  const width = component.maximumX - component.minimumX + 1;
  const height = component.maximumY - component.minimumY + 1;
  const componentX = (component.minimumX + component.maximumX) / 2;
  const componentY = (component.minimumY + component.maximumY) / 2;
  const opening = openingCenters.reduce((nearest, candidate) =>
    (candidate.x - componentX) ** 2 + (candidate.y - componentY) ** 2 <
    (nearest.x - componentX) ** 2 + (nearest.y - componentY) ** 2
      ? candidate
      : nearest,
  );
  const upperWindow = opening.id.startsWith('upper-');
  const warm = upperWindow && opening.id === 'upper-east-1';
  if (debug) {
    console.log(
      `${orientation} glass ${componentX.toFixed(1)},${componentY.toFixed(1)} -> ${opening.id}${warm ? ' · warm' : ''}`,
    );
  }
  const middleX = Math.round((component.minimumX + component.maximumX) / 2);
  const dividerY = Math.round(component.minimumY + height * 0.58);
  for (const index of component.indices) {
    const x = index % blockout.width;
    const y = Math.floor(index / blockout.width);
    if (hasDifferentNeighbour(x, y, 'glass', 2)) {
      setPixel(index, [36, 33, 30]);
    } else if ((width > 26 && Math.abs(x - middleX) <= 1) || Math.abs(y - dividerY) <= 1) {
      setPixel(index, [49, 43, 38]);
    } else if (warm) {
      setPixel(index, hash(x, y) % 7 === 0 ? [244, 171, 66] : [205, 116, 42]);
    } else if (modulo(x + y * 2, 47) === 0) {
      setPixel(index, [53, 91, 101]);
    } else {
      setPixel(index, hash(x, y) % 5 === 0 ? [23, 52, 61] : [17, 40, 48]);
    }
  }
  if (upperWindow) {
    for (const index of component.indices) {
      const x = index % blockout.width;
      const y = Math.floor(index / blockout.width);
      for (let dy = -3; dy <= 3; dy += 1) {
        for (let dx = -3; dx <= 3; dx += 1) {
          const targetX = x + dx;
          const targetY = y + dy;
          if (
            targetX < 0 ||
            targetY < 0 ||
            targetX >= blockout.width ||
            targetY >= blockout.height
          ) {
            continue;
          }
          const target = targetY * blockout.width + targetX;
          if (!materialIds[target]?.startsWith('wall-')) continue;
          const lintelOrSill = targetY < component.minimumY || targetY > component.maximumY;
          setPixel(target, lintelOrSill ? [201, 183, 148] : [125, 104, 82]);
        }
      }
    }
  }
}

const serviceMask = materialIds.map((id) => id?.startsWith('service-') ?? false);
const serviceVisited = new Uint8Array(length);
for (let start = 0; start < length; start += 1) {
  if (serviceVisited[start] || !serviceMask[start]) continue;
  const queue = [start];
  const component = [];
  serviceVisited[start] = 1;
  for (let cursor = 0; cursor < queue.length; cursor += 1) {
    const index = queue[cursor];
    component.push(index);
    const x = index % blockout.width;
    const y = Math.floor(index / blockout.width);
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      const nextX = x + dx;
      const nextY = y + dy;
      if (nextX < 0 || nextY < 0 || nextX >= blockout.width || nextY >= blockout.height) continue;
      const next = nextY * blockout.width + nextX;
      if (!serviceVisited[next] && serviceMask[next]) {
        serviceVisited[next] = 1;
        queue.push(next);
      }
    }
  }
  const xs = component.map((index) => index % blockout.width);
  const ys = component.map((index) => Math.floor(index / blockout.width));
  const componentWidth = Math.max(...xs) - Math.min(...xs) + 1;
  const componentHeight = Math.max(...ys) - Math.min(...ys) + 1;
  if (componentWidth <= 10 && componentHeight >= 12) {
    for (const index of component) setPixel(index, [35, 39, 40]);
  }
}

for (const component of componentsFor('door')) {
  const xs = component.map((index) => index % blockout.width);
  const ys = component.map((index) => Math.floor(index / blockout.width));
  const minimumX = Math.min(...xs);
  const maximumX = Math.max(...xs);
  const minimumY = Math.min(...ys);
  const maximumY = Math.max(...ys);
  const knobX = Math.round(minimumX + (maximumX - minimumX) * 0.72);
  const knobY = Math.round(minimumY + (maximumY - minimumY) * 0.58);
  for (const index of component) {
    const x = index % blockout.width;
    const y = Math.floor(index / blockout.width);
    if (hasDifferentNeighbour(x, y, 'door', 2)) setPixel(index, [25, 23, 22]);
    else if (Math.abs(x - knobX) <= 1 && Math.abs(y - knobY) <= 1) setPixel(index, [194, 137, 65]);
    else if (modulo(x - minimumX, 12) === 0) setPixel(index, [61, 49, 43]);
  }
}

const output = resolve(sourceDirectory, `beauty-${orientation}.v1.png`);
await writeFile(output, encodePng(blockout.width, blockout.height, pixels));
console.log(`Generated ${output} (${blockout.width}x${blockout.height})`);
