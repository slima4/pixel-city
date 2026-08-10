/**
 * Writes the scale district: a street built at the sizes ASSET_SPEC section 5
 * actually specifies, with the old scale-model buildings standing in it for
 * comparison.
 *
 * The lighting district in chunk 2,2 is a rig. Its job is to make shadows and
 * emissive visible, and it does that well, but every building in it was drawn
 * before anything correctly sized existed to judge against — a corner store on
 * a 2 x 2 metre footprint standing 2.8 m, shorter than one storey. Nothing in
 * that scene reveals it, because everything in it is wrong by the same factor.
 *
 * This one is arranged so the comparison cannot be avoided: a true-scale
 * shophouse, then the corner store, apartment tower and awning shop on the same
 * frontage, each with a pedestrian standing in front of it and centred on its
 * screen columns. The street is drawn to the contract too — a three-metre lane
 * each way between two-metre sidewalks, which is 10 m kerb to kerb and about
 * half the width of the entire 2,2 district.
 *
 * Run: pnpm generate:scale-district
 */
import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

import { LANE_WIDTH_CELLS, SIDEWALK_WIDTH_CELLS } from './lib/scale-kit.mjs';

const chunkSizeCells = 32;
const chunk = { x: 3, y: 2 };
const output = resolve(import.meta.dirname, '../worlds/prototype/chunks/3_2.chunk.json');

const ground = { x: 96, y: 64, widthCells: 32, heightCells: 24 };

/**
 * Buildings behind, street in front.
 *
 * Depth is `x + y`, so the higher row draws later and stands in front. Putting
 * the frontage at the higher row hid the scene behind itself: two of the four
 * kerb pedestrians were drawn entirely inside the shophouse's silhouette, in a
 * scene whose only purpose is standing a person next to a building. The
 * frontage now takes the lower rows and every figure in front of it is drawn
 * over whatever it stands against, which is also the reading that makes a
 * height comparison legible.
 */
const frontageY = 66;
/** Two three-metre lanes crossing at right angles, bounded by two-metre sidewalks. */
const roadway = {
  horizontal: { fromY: 73, toY: 78 },
  vertical: { fromX: 108, toX: 113 },
};

const placements = [];

// Surface modules claim their complete plan footprints. Anything not covered
// by a module is filled with the single-cell pavement fallback afterward, so a
// missing or overlapping module fails generation instead of leaving a visual
// seam that only shows in the browser.
const surfaceCells = new Map();
const addSurface = (id, assetId, x, y, widthCells, depthCells) => {
  for (let dx = 0; dx < widthCells; dx += 1) {
    for (let dy = 0; dy < depthCells; dy += 1) {
      const key = `${x + dx},${y + dy}`;
      const owner = surfaceCells.get(key);
      if (owner !== undefined) throw new RangeError(`${id} overlaps ${owner} at ${key}`);
      surfaceCells.set(key, id);
    }
  }
  placements.push({
    id: `scale.surface.${id}`,
    assetId,
    position: { x, y, z: 0 },
    orientation: 'ne',
    tags: ['scale-scene', 'scale-module'],
  });
};

// Horizontal carriageway: one reusable 1 x 3 m lane-width section per metre
// of street length, twice for the opposing lanes.
for (let x = ground.x; x < ground.x + ground.widthCells; x += 1) {
  addSurface(
    `lane-ew.${x}.0`,
    'prototype.lane-ew.v1',
    x,
    roadway.horizontal.fromY,
    1,
    LANE_WIDTH_CELLS,
  );
  addSurface(
    `lane-ew.${x}.1`,
    'prototype.lane-ew.v1',
    x,
    roadway.horizontal.fromY + LANE_WIDTH_CELLS,
    1,
    LANE_WIDTH_CELLS,
  );
}

// The north-south road uses the same module dimensions on the other axis. The
// six-by-six crossing itself is already owned by the horizontal modules.
for (let y = ground.y; y < ground.y + ground.heightCells; y += 1) {
  if (y >= roadway.horizontal.fromY && y <= roadway.horizontal.toY) continue;
  for (const x of [roadway.vertical.fromX, roadway.vertical.fromX + LANE_WIDTH_CELLS]) {
    addSurface(`lane-ns.${x}.${y}`, 'prototype.lane-ns.v1', x, y, LANE_WIDTH_CELLS, 1);
  }
}

const horizontalSidewalkRows = [
  roadway.horizontal.fromY - SIDEWALK_WIDTH_CELLS,
  roadway.horizontal.toY + 1,
];
const crossingColumns = [roadway.vertical.fromX - SIDEWALK_WIDTH_CELLS, roadway.vertical.toX + 1];
const crossingRows = horizontalSidewalkRows;
const crossingGap = {
  fromX: crossingColumns[0],
  toX: crossingColumns[1] + SIDEWALK_WIDTH_CELLS - 1,
  fromY: crossingRows[0],
  toY: crossingRows[1] + SIDEWALK_WIDTH_CELLS - 1,
};
for (let x = ground.x; x < ground.x + ground.widthCells; x += 1) {
  if (
    x >= roadway.vertical.fromX - SIDEWALK_WIDTH_CELLS &&
    x <= roadway.vertical.toX + SIDEWALK_WIDTH_CELLS
  ) {
    continue;
  }
  for (const y of horizontalSidewalkRows) {
    addSurface(`sidewalk-ew.${x}.${y}`, 'prototype.sidewalk-ew.v1', x, y, 1, SIDEWALK_WIDTH_CELLS);
  }
}

for (let y = ground.y; y < ground.y + ground.heightCells; y += 1) {
  if (y >= horizontalSidewalkRows[0] && y < horizontalSidewalkRows[1] + SIDEWALK_WIDTH_CELLS) {
    continue;
  }
  for (const x of [roadway.vertical.fromX - SIDEWALK_WIDTH_CELLS, roadway.vertical.toX + 1]) {
    addSurface(`sidewalk-ns.${x}.${y}`, 'prototype.sidewalk-ns.v1', x, y, SIDEWALK_WIDTH_CELLS, 1);
  }
}

// Four explicit 2 x 2 m corner slabs replace straight sidewalk modules where
// the two street axes meet. Ramp overlays can now attach to a stable corner
// footprint without changing its walkable occupancy.
for (const x of crossingColumns) {
  for (const y of crossingRows) {
    addSurface(
      `sidewalk-corner.${x}.${y}`,
      'prototype.sidewalk-corner.v1',
      x,
      y,
      SIDEWALK_WIDTH_CELLS,
      SIDEWALK_WIDTH_CELLS,
    );
  }
}

for (let row = 0; row < ground.heightCells; row += 1) {
  for (let column = 0; column < ground.widthCells; column += 1) {
    const x = ground.x + column;
    const y = ground.y + row;
    if (surfaceCells.has(`${x},${y}`)) continue;
    placements.push({
      id: `scale.surface.pavement.${x}.${y}`,
      assetId: 'prototype.pavement.v1',
      position: { x, y, z: 0 },
      orientation: 'ne',
    });
  }
}

const addDetail = (id, assetId, x, y) => {
  placements.push({
    id: `scale.detail.${id}`,
    assetId,
    position: { x, y, z: 0 },
    orientation: 'ne',
    tags: ['scale-scene', 'scale-module', 'street-detail'],
  });
};

// Four two-metre-wide crossings sit immediately outside the six-by-six road
// intersection. Their footprints are decorative overlays: the lane modules
// remain the authoritative road occupancy beneath them.
addDetail(
  'crosswalk.west',
  'prototype.crosswalk-ew.v1',
  crossingColumns[0],
  roadway.horizontal.fromY,
);
addDetail(
  'crosswalk.east',
  'prototype.crosswalk-ew.v1',
  crossingColumns[1],
  roadway.horizontal.fromY,
);
addDetail('crosswalk.north', 'prototype.crosswalk-ns.v1', roadway.vertical.fromX, crossingRows[0]);
addDetail('crosswalk.south', 'prototype.crosswalk-ns.v1', roadway.vertical.fromX, crossingRows[1]);

// Each crossing terminates at a plain concrete 1987-style kerb ramp. Modern
// tactile-warning panels are intentionally absent from this period kit.
for (const x of crossingColumns) {
  addDetail(
    `kerb-ramp.south.${x}`,
    'prototype.kerb-ramp-south.v1',
    x,
    crossingRows[0] + SIDEWALK_WIDTH_CELLS - 1,
  );
  addDetail(`kerb-ramp.north.${x}`, 'prototype.kerb-ramp-north.v1', x, crossingRows[1]);
}
for (const y of crossingRows) {
  addDetail(
    `kerb-ramp.east.${y}`,
    'prototype.kerb-ramp-east.v1',
    crossingColumns[0] + SIDEWALK_WIDTH_CELLS - 1,
    y,
  );
  addDetail(`kerb-ramp.west.${y}`, 'prototype.kerb-ramp-west.v1', crossingColumns[1], y);
}

// A double-yellow centre line divides each pair of opposing lanes. It stops at
// the crossing approaches and does not continue through the intersection.
for (let x = ground.x; x < ground.x + ground.widthCells; x += 1) {
  if (x >= crossingGap.fromX && x <= crossingGap.toX) continue;
  addDetail(`road-marking.ew.${x}`, 'prototype.road-marking-ew.v1', x, roadway.horizontal.fromY);
}
for (let y = ground.y; y < ground.y + ground.heightCells; y += 1) {
  if (y >= crossingGap.fromY && y <= crossingGap.toY) continue;
  addDetail(`road-marking.ns.${y}`, 'prototype.road-marking-ns.v1', roadway.vertical.fromX, y);
}

// Wear is independent of the asphalt and markings. Other intersections can
// omit or replace this decorative layer without changing road occupancy.
addDetail(
  'intersection-wear',
  'prototype.intersection-wear.v1',
  roadway.vertical.fromX,
  roadway.horizontal.fromY,
);

// Kerbs stop for each crossing and for the open intersection. This explicit
// interruption is the pedestrian contract: a continuous bright edge means
// kerb; a break aligned with stripes means a place to cross.
for (let x = ground.x; x < ground.x + ground.widthCells; x += 1) {
  if (x >= crossingGap.fromX && x <= crossingGap.toX) continue;
  addDetail(`kerb.north.${x}`, 'prototype.kerb-south.v1', x, 72);
  addDetail(`kerb.south.${x}`, 'prototype.kerb-north.v1', x, 79);
}
for (let y = ground.y; y < ground.y + ground.heightCells; y += 1) {
  if (y >= crossingGap.fromY && y <= crossingGap.toY) continue;
  addDetail(`kerb.west.${y}`, 'prototype.kerb-east.v1', 107, y);
  addDetail(`kerb.east.${y}`, 'prototype.kerb-west.v1', 114, y);
}

/**
 * The frontage, west to east, each building with a person standing in front of
 * it on the pedestrian row.
 *
 * Depths come from the manifests rather than being assumed, because the
 * overlap check below is only as honest as the footprints it is given.
 */
const frontage = [
  {
    id: 'shophouse',
    assetId: 'prototype.shophouse-nw.v5',
    orientation: 'nw',
    x: 97,
    widthCells: 7,
    depthCells: 7,
  },
  {
    id: 'corner-store',
    assetId: 'prototype.corner-store.v1',
    x: 116,
    widthCells: 2,
    depthCells: 2,
  },
  {
    id: 'apartment-tower',
    assetId: 'prototype.apartment-tower.v1',
    x: 120,
    widthCells: 2,
    depthCells: 2,
  },
  { id: 'awning-shop', assetId: 'prototype.awning-shop.v1', x: 124, widthCells: 2, depthCells: 2 },
];

for (const building of frontage) {
  placements.push({
    id: `scale.${building.id}`,
    assetId: building.assetId,
    position: { x: building.x, y: frontageY, z: 0 },
    orientation: building.orientation ?? 'ne',
    tags: ['scale-scene'],
  });
  // One row in front of this building's own front face, and aligned to the
  // centre of the screen columns it occupies. Screen position is (x - y) * 32,
  // so a figure sharing a world column with its building lands a long way to
  // the side of it: standing every figure on one shared row put the corner
  // store's pedestrian 224 px left, in front of the shophouse instead.
  const personY = frontageY + building.depthCells;
  const personX =
    building.x + building.depthCells + (building.widthCells - building.depthCells) / 2;
  placements.push({
    id: `scale.person.${building.id}`,
    assetId: 'prototype.person.v1',
    position: { x: Math.round(personX), y: personY, z: 0 },
    orientation: 'se',
    tags: ['scale-scene', 'scale-reference'],
  });
}

// Lamps along the kerb. Their 2.1 m head is barely above head height, which is
// its own scale problem and worth seeing beside a pedestrian.
for (const [index, x] of [96, 105, 118, 123, 127].entries()) {
  placements.push({
    id: `scale.streetlamp.${index}`,
    assetId: 'prototype.streetlamp.v1',
    position: { x, y: roadway.horizontal.fromY - 1, z: 0 },
    orientation: 'ne',
    tags: ['scale-scene'],
  });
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

// Nothing may share a cell with anything else: the whole point of the scene is
// that sizes are read against each other, and an overlap reads as a size error.
// Every non-ground placement is claimed, not only the ones easy to reason
// about — the first version skipped streetlamps entirely and hardcoded every
// building's depth as two, so it would have stayed silent on a lamp standing
// inside the eight-by-six shophouse.
const footprints = new Map();
const claim = (id, x, y) => {
  const key = `${x},${y}`;
  const owner = footprints.get(key);
  if (owner !== undefined) {
    throw new RangeError(`${id} overlaps ${owner} at ${key}`);
  }
  footprints.set(key, id);
};
const buildingById = new Map(frontage.map((building) => [`scale.${building.id}`, building]));
for (const placement of placements) {
  if (placement.id.startsWith('scale.surface.') || placement.id.startsWith('scale.detail.')) {
    continue;
  }
  const building = buildingById.get(placement.id);
  const width = building?.widthCells ?? 1;
  const depth = building?.depthCells ?? 1;
  for (let dx = 0; dx < width; dx += 1) {
    for (let dy = 0; dy < depth; dy += 1) {
      claim(placement.id, placement.position.x + dx, placement.position.y + dy);
    }
  }
}

/**
 * Nothing standing in front may be hidden by anything behind it.
 *
 * `compareRenderOrder` sorts on the placement origin's `x + y`, so a figure is
 * drawn over a building only when its own origin key is greater — and that only
 * matters where the two overlap horizontally on screen, at `(x - y) * 32`. Cell
 * occupancy cannot catch this: the pedestrians the first version of this scene
 * lost stood two clear cells from the building that swallowed them, and a check
 * against the building's far corner instead flags figures that are nowhere near
 * it.
 */
const screenColumn = ({ x, y }) => (x - y) * 32;
for (const placement of placements) {
  if (placement.assetId !== 'prototype.person.v1') {
    continue;
  }
  const key = placement.position.x + placement.position.y;
  const column = screenColumn(placement.position);
  for (const building of frontage) {
    const left = screenColumn({ x: building.x, y: frontageY + building.depthCells - 1 }) - 32;
    const right = screenColumn({ x: building.x + building.widthCells - 1, y: frontageY }) + 32;
    if (column >= left && column <= right && key <= building.x + frontageY) {
      throw new RangeError(
        `${placement.id} (depth ${key}, screen column ${column}) is hidden by scale.${building.id} (depth ${building.x + frontageY}, columns ${left}..${right})`,
      );
    }
  }
}

const document = {
  schemaVersion: 1,
  worldId: 'pixme.prototype',
  chunk,
  placements,
};

const json = JSON.stringify(document, undefined, 2).replace(
  /\[\n\s+("(?:[^"\\]|\\.)*"(?:,\n\s+"(?:[^"\\]|\\.)*")*)\n\s+\]/g,
  (match, body) => {
    const collapsed = `[${body.split(/,\n\s+/).join(', ')}]`;
    return collapsed.length <= 80 ? collapsed : match;
  },
);

await writeFile(output, `${json}\n`);
console.log(`Generated ${output} (${placements.length} placements)`);
