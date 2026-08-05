/**
 * Writes the pixel-art lighting district as an ordinary world chunk.
 *
 * The scene used to be built in renderer code, which meant its casters carried
 * a second copy of the shadow masses the manifests already declare. Emitting
 * plain placements keeps every property of an asset on the asset: this script
 * only decides what stands where.
 *
 * Run: pnpm generate:district
 */
import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const chunkSizeCells = 32;
const chunk = { x: 2, y: 2 };
const output = resolve(import.meta.dirname, '../worlds/prototype/chunks/2_2.chunk.json');

const ground = { x: 66, y: 71, sizeCells: 20 };
/** Lanes crossing the block on both axes, so a shadow runs over a colour change. */
const roadLanes = new Set([78, 79]);
const alleyLane = 82;

/**
 * A six-building block, two terraces of three. Neighbours touch along +x so
 * cast shadows still have to climb a wall standing right against them, but the
 * terraces are three cells apart along +y — a shadow needs open ground to fall
 * on before it reaches the next building, and with the terraces flush there was
 * nowhere to see its shape, only where it crossed a facade.
 *
 * Towers and stores alternate so every short roof sits beside a tall wall.
 */
const neighborhood = { x: 70, y: 80, columns: 3, rows: 2, columnStride: 2, rowStride: 3 };

const cornerStore = 'prototype.corner-store.v1';
const apartmentTower = 'prototype.apartment-tower.v1';

const placements = [];

for (let row = 0; row < ground.sizeCells; row += 1) {
  for (let column = 0; column < ground.sizeCells; column += 1) {
    const x = ground.x + column;
    const y = ground.y + row;
    const road = roadLanes.has(x) || roadLanes.has(y) || y === alleyLane;
    placements.push({
      id: `pixel-art.ground.${x}.${y}`,
      assetId: road ? 'prototype.road.v1' : 'prototype.pavement.v1',
      position: { x, y, z: 0 },
      orientation: 'ne',
    });
  }
}

// Foreground pair, clear of the terraces behind them.
placements.push(
  {
    id: 'pixel-art.corner-store',
    assetId: cornerStore,
    position: { x: 71, y: 75, z: 0 },
    orientation: 'ne',
    tags: ['debug-scene'],
  },
  {
    id: 'pixel-art.apartment-tower',
    assetId: apartmentTower,
    position: { x: 75, y: 75, z: 0 },
    orientation: 'ne',
    tags: ['debug-scene'],
  },
);

// Lamps down both kerbs of the north-south road, facing across it, spaced far
// enough apart that the pools of light stay separate — a continuous wash would
// hide whether the cones aim where the manifest says.
for (const [index, y] of [72, 76, 80, 84, 88].entries()) {
  placements.push(
    {
      id: `pixel-art.streetlamp.west.${index}`,
      assetId: 'prototype.streetlamp.v1',
      position: { x: 77, y, z: 0 },
      orientation: 'ne',
      tags: ['debug-scene'],
    },
    {
      id: `pixel-art.streetlamp.east.${index}`,
      assetId: 'prototype.streetlamp.v1',
      position: { x: 80, y, z: 0 },
      orientation: 'ne',
      tags: ['debug-scene'],
    },
  );
}

// The two new authored sprites, on open ground east and south of the block so
// their shadows have somewhere to fall and nothing overlaps the terraces.
placements.push(
  {
    id: 'pixel-art.setback-block',
    assetId: 'prototype.setback-block.v1',
    position: { x: 81, y: 71, z: 0 },
    orientation: 'ne',
    tags: ['debug-scene'],
  },
  {
    id: 'pixel-art.awning-shop',
    assetId: 'prototype.awning-shop.v1',
    position: { x: 67, y: 86, z: 0 },
    orientation: 'ne',
    tags: ['debug-scene'],
  },
);

// The scale reference, standing where the comparisons are worth making: beside
// the smallest building, beside a lamp, and beside the tallest thing here. It
// is the only asset in the district whose job is to be looked at rather than to
// light or shadow something, so it goes on open pavement each time.
for (const [index, spot] of [
  { x: 73, y: 75, beside: 'corner store' },
  { x: 76, y: 72, beside: 'streetlamp' },
  { x: 81, y: 76, beside: 'setback block' },
].entries()) {
  placements.push({
    id: `pixel-art.person.${index}`,
    assetId: 'prototype.person.v1',
    position: { x: spot.x, y: spot.y, z: 0 },
    orientation: 'se',
    tags: ['debug-scene', 'scale-reference'],
  });
}

for (let row = 0; row < neighborhood.rows; row += 1) {
  for (let column = 0; column < neighborhood.columns; column += 1) {
    placements.push({
      id: `pixel-art.neighborhood.${row}.${column}`,
      assetId: (row + column) % 2 === 0 ? apartmentTower : cornerStore,
      position: {
        x: neighborhood.x + column * neighborhood.columnStride,
        y: neighborhood.y + row * neighborhood.rowStride,
        z: 0,
      },
      orientation: 'ne',
      tags: ['debug-scene', 'neighborhood'],
    });
  }
}

const minimumX = chunk.x * chunkSizeCells;
const minimumY = chunk.y * chunkSizeCells;
for (const placement of placements) {
  const { x, y } = placement.position;
  if (
    x < minimumX ||
    x >= minimumX + chunkSizeCells ||
    y < minimumY ||
    y >= minimumY + chunkSizeCells
  ) {
    throw new RangeError(`${placement.id} at ${x},${y} falls outside chunk ${chunk.x},${chunk.y}`);
  }
}

const document = {
  schemaVersion: 1,
  worldId: 'pixme.prototype',
  chunk,
  placements,
};

// Emit what the formatter would emit, so regenerating never leaves the tree
// dirty for lint: short string arrays go on one line.
const json = JSON.stringify(document, undefined, 2).replace(
  /\[\n\s+("(?:[^"\\]|\\.)*"(?:,\n\s+"(?:[^"\\]|\\.)*")*)\n\s+\]/g,
  (match, body) => {
    const collapsed = `[${body.split(/,\n\s+/).join(', ')}]`;
    return collapsed.length <= 80 ? collapsed : match;
  },
);

await writeFile(output, `${json}\n`);
console.log(`Generated ${output} (${placements.length} placements)`);
