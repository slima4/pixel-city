/**
 * Draws a two-storey commercial building from its proportions, and emits the
 * shadow masses that describe it.
 *
 * Everything here is the projection applied to boxes and a facade grid, so the
 * result is exact rather than approximate: a bay is one metre of run, a storey
 * is six elevation steps, a window opening is 2.5, and each wall meets the
 * ground on its own box's lower diamond edges. That is the half of pixel art
 * that is arithmetic. The half that is not — masonry texture, wear, signage,
 * the irregularity that makes a facade look inhabited — is absent, and this is
 * a production-direction scale-kit asset. Its brick bond, stone trim,
 * storefront, service elevation, roof patches, and fire escape are decorative
 * layers clipped to that exact geometry; none of them get to redefine it.
 *
 * The art and the masses come out of the same box list, which is the point.
 * Every building in the district was drawn first and described afterwards, and
 * `audit-lighting-maps` exists to measure the gap that opens up when a hand
 * draws a silhouette no box can express — 4.4% of the setback block. Here the
 * gap cannot open, because the boxes are what drew it.
 *
 * It exists because the district's authored buildings are scale models: a
 * corner store on a 2 x 2 metre footprint standing 2.8 m tall, shorter than one
 * storey and barely taller than the pedestrian now standing beside it. They
 * were drawn before anything correctly sized existed to judge them against.
 * This one is drawn from the contract in ASSET_SPEC section 5 instead.
 *
 * Run: pnpm draw:shophouse
 */
import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

import { fillPolygon } from './lib/iso-shapes.mjs';
import { ELEVATION_STEP_PIXELS, TILE_HEIGHT, TILE_WIDTH } from './lib/lighting-geometry.mjs';
import { encodePng } from './lib/png.mjs';
import { DOOR_STEPS, STOREFRONT_STEPS, STOREY_STEPS } from './lib/scale-kit.mjs';

const outputPath = resolve(
  import.meta.dirname,
  '../worlds/prototype/assets/atlases/prototype.pixelart.shophouse.v1.png',
);

/** Plan in whole metres, heights in elevation steps. */
const PLAN = { widthCells: 8, depthCells: 6 };
const GROUND_STOREY_STEPS = STOREFRONT_STEPS; // 4 m — taller than the floor above
const UPPER_STOREY_STEPS = STOREY_STEPS; // 3 m
const PARAPET_STEPS = 1; // 0.5 m
const BUILDING_STEPS = GROUND_STOREY_STEPS + UPPER_STOREY_STEPS + PARAPET_STEPS;

/** Solid pier at each end of a facade, so no opening touches the silhouette. */
const PIER_CELLS = 0.5;

const TANK = { widthCells: 1.5, depthCells: 1.5, heightSteps: 4, legSteps: 1 };

const MARGIN = 8;

// Compact ramps from ART_DIRECTION.md. The two visible walls sit one value
// step apart under the common upper-left baked key; roofs remain lighter
// because they face the sky.
const COLORS = {
  wallSe: [148, 106, 90, 255],
  wallSw: [136, 96, 82, 255],
  parapetSe: [122, 88, 76, 255],
  parapetSw: [112, 80, 69, 255],
  coping: [150, 136, 126, 255],
  roof: [86, 82, 78, 255],
  roofEdge: [98, 94, 90, 255],
  corner: [166, 130, 111, 255],
  band: [104, 74, 62, 255],
  frame: [58, 46, 44, 255],
  glass: [72, 86, 96, 255],
  // Deliberately inside the emissive extractor's band, so the baker lifts these
  // into the glow map exactly as it does for the existing buildings.
  glassLit: [230, 170, 80, 255],
  shopGlass: [64, 78, 88, 255],
  shopBase: [96, 70, 60, 255],
  door: [74, 56, 47, 255],
  tankSe: [116, 96, 78, 255],
  tankSw: [104, 86, 70, 255],
  tankTop: [128, 110, 92, 255],
  brickDark: [112, 80, 69, 255],
  brickLight: [166, 130, 111, 255],
  mortar: [128, 91, 78, 255],
  limestone: [150, 136, 126, 255],
  limestoneShadow: [126, 113, 105, 255],
  steel: [47, 41, 43, 255],
  steelLight: [72, 86, 96, 255],
  roofPatch: [72, 70, 68, 255],
  grime: [92, 68, 61, 255],
};

const blockSpan = PLAN.widthCells + PLAN.depthCells;
const blockHalfWidth = (blockSpan * TILE_WIDTH) / 4;
const blockHalfHeight = (blockSpan * TILE_HEIGHT) / 4;
const buildingPixels = BUILDING_STEPS * ELEVATION_STEP_PIXELS;
const tankPixels = (TANK.legSteps + TANK.heightSteps) * ELEVATION_STEP_PIXELS;

// Inclusive of both vertex columns. The plan parallelogram spans x = 0 through
// x = 2 * halfWidth, which is one more column than twice the half width; sizing
// the canvas to the width alone dropped the east vertex — a full-height wall
// column — and left the anchor off the centre of the drawn art.
const canvasWidth = blockHalfWidth * 2 + 1;
const canvasHeight =
  blockHalfHeight * 2 +
  buildingPixels +
  tankPixels +
  (TANK.widthCells + TANK.depthCells) * 8 +
  MARGIN * 2;
const anchor = {
  x: blockHalfWidth,
  y: canvasHeight - MARGIN - blockHalfHeight,
};

const pixels = Buffer.alloc(canvasWidth * canvasHeight * 4);

function plot(x, y, color) {
  const px = Math.round(x);
  const py = Math.round(y);
  if (px < 0 || py < 0 || px >= canvasWidth || py >= canvasHeight) {
    return;
  }
  pixels.set(color, (py * canvasWidth + px) * 4);
}

function hash2(x, y, salt = 0) {
  let value = Math.imul(Math.round(x) + salt * 101, 0x45d9f3b);
  value ^= Math.imul(Math.round(y) + salt * 47, 0x27d4eb2d);
  value ^= value >>> 16;
  return value >>> 0;
}

function drawLine(from, to, color) {
  let x0 = Math.round(from.x);
  let y0 = Math.round(from.y);
  const x1 = Math.round(to.x);
  const y1 = Math.round(to.y);
  const dx = Math.abs(x1 - x0);
  const sx = x0 < x1 ? 1 : -1;
  const dy = -Math.abs(y1 - y0);
  const sy = y0 < y1 ? 1 : -1;
  let error = dx + dy;
  while (true) {
    plot(x0, y0, color);
    if (x0 === x1 && y0 === y1) break;
    const twice = error * 2;
    if (twice >= dy) {
      error += dy;
      x0 += sx;
    }
    if (twice <= dx) {
      error += dx;
      y0 += sy;
    }
  }
}

/** A plan point in cells relative to the block centre, in screen pixels. */
function project(cellX, cellY, steps = 0) {
  return {
    x: anchor.x + (cellX - cellY) * (TILE_WIDTH / 2),
    y: anchor.y + (cellX + cellY) * (TILE_HEIGHT / 2) - steps * ELEVATION_STEP_PIXELS,
  };
}

/**
 * One axis-aligned box, in cells relative to the block centre.
 *
 * Returns the geometry its facades need, so openings can be placed against the
 * same ground lines the walls were filled from rather than against a bounding
 * rectangle they would not shear with.
 */
function boxGeometry({ centerX, centerY, widthCells, depthCells, baseSteps, heightSteps }) {
  const span = widthCells + depthCells;
  return {
    baseSteps,
    heightSteps,
    halfWidth: (span * TILE_WIDTH) / 4,
    halfHeight: (span * TILE_HEIGHT) / 4,
    center: project(centerX, centerY, baseSteps),
    top: project(centerX - widthCells / 2, centerY - depthCells / 2, baseSteps),
    bottom: project(centerX + widthCells / 2, centerY + depthCells / 2, baseSteps),
    right: project(centerX + widthCells / 2, centerY - depthCells / 2, baseSteps),
    left: project(centerX - widthCells / 2, centerY + depthCells / 2, baseSteps),
    runCells: { se: depthCells, sw: widthCells },
  };
}

/** Ground line of a wall at a screen column: the base diamond's 2:1 lower edge. */
function groundLine(box, screenX, face) {
  return face === 'se'
    ? box.bottom.y - (screenX - box.bottom.x) / 2
    : box.bottom.y - (box.bottom.x - screenX) / 2;
}

function wallRange(box, face) {
  return face === 'se'
    ? [Math.ceil(box.bottom.x), Math.floor(box.right.x)]
    : [Math.ceil(box.left.x), Math.floor(box.bottom.x)];
}

function wallPoint(box, face, runCells, steps) {
  const direction = face === 'se' ? 1 : -1;
  const x = box.bottom.x + direction * runCells * (TILE_WIDTH / 2);
  return { x, y: groundLine(box, x, face) - steps * ELEVATION_STEP_PIXELS };
}

function fillWallBand(box, face, fromSteps, toSteps, color) {
  const [fromX, toX] = wallRange(box, face);
  for (let x = fromX; x <= toX; x += 1) {
    const base = groundLine(box, x, face);
    for (
      let y = Math.ceil(base - toSteps * ELEVATION_STEP_PIXELS);
      y <= Math.floor(base - fromSteps * ELEVATION_STEP_PIXELS);
      y += 1
    ) {
      plot(x, y, color);
    }
  }
}

function drawBrickwork(box, face) {
  const [fromX, toX] = wallRange(box, face);
  const wallPixels = box.heightSteps * ELEVATION_STEP_PIXELS;
  for (let x = fromX + 2; x < toX - 1; x += 1) {
    const base = groundLine(box, x, face);
    for (let offset = 7; offset < wallPixels - 8; offset += 8) {
      // Broken one-pixel mortar rows suggest brick without turning the facade
      // into a high-frequency checkerboard at zoom 1.
      if (hash2(x, offset, face === 'se' ? 1 : 2) % 7 !== 0) {
        plot(x, base - offset, COLORS.mortar);
      }
    }
    if (hash2(x, face === 'se' ? 11 : 17) % 23 === 0) {
      const offset = 18 + (hash2(x, 29) % Math.max(1, wallPixels - 44));
      plot(x, base - offset, hash2(x, offset) % 2 === 0 ? COLORS.brickDark : COLORS.brickLight);
      plot(x + 1, base - offset, COLORS.brickDark);
    }
    if (hash2(x, 41) % 5 === 0) plot(x, base - 2, COLORS.grime);
  }
}

/**
 * A box's top face.
 *
 * Scan-filled from its four projected corners rather than as a rhombus
 * symmetric about the centre column. Those are the same shape only when the box
 * is square in plan: an 8 x 6 block's top and bottom vertices sit (w - d) / 2
 * cells off centre, 32 pixels here, and assuming otherwise leaves a wedge of
 * bare canvas between the roof and the wall it is supposed to cap.
 */
function fillTop(box, fill, edge) {
  const lift = box.heightSteps * ELEVATION_STEP_PIXELS;
  const points = [box.top, box.right, box.bottom, box.left].map((point) => ({
    x: point.x,
    y: point.y - lift,
  }));
  fillPolygon((x, y, color) => plot(x, y, color), points, fill, edge);
}

function fillWalls(box, palette) {
  const wallPixels = box.heightSteps * ELEVATION_STEP_PIXELS;
  for (const face of ['se', 'sw']) {
    const [fromX, toX] = wallRange(box, face);
    const base = face === 'se' ? palette.se : palette.sw;
    const cap = face === 'se' ? (palette.capSe ?? palette.se) : (palette.capSw ?? palette.sw);
    const capPixels = (palette.capSteps ?? 0) * ELEVATION_STEP_PIXELS;
    for (let x = fromX; x <= toX; x += 1) {
      const base0 = groundLine(box, x, face);
      // Inclusive of the top row: a ground line falling on a half pixel leaves
      // the roof's lower edge and the wall's top row one apart, which reads as
      // a dotted seam all the way along the roofline.
      for (let offset = 0; offset <= wallPixels; offset += 1) {
        plot(x, base0 - offset, offset >= wallPixels - capPixels ? cap : base);
      }
      if (palette.coping !== undefined) {
        plot(x, base0 - wallPixels + 1, palette.coping);
      }
    }
  }
}

/**
 * An opening, positioned in metres of run from the box's near corner and in
 * elevation steps above its base. It shears with the wall because every column
 * is measured from that column's own ground line.
 */
function drawOpening(box, face, fromRun, toRun, fromSteps, toSteps, fill, frame) {
  const [wallFrom, wallTo] = wallRange(box, face);
  const direction = face === 'se' ? 1 : -1;
  const startX = box.bottom.x + direction * fromRun * (TILE_WIDTH / 2);
  const endX = box.bottom.x + direction * toRun * (TILE_WIDTH / 2);
  const left = Math.max(wallFrom, Math.ceil(Math.min(startX, endX)));
  const right = Math.min(wallTo, Math.floor(Math.max(startX, endX)));
  for (let x = left; x <= right; x += 1) {
    const base0 = groundLine(box, x, face);
    const top = base0 - toSteps * ELEVATION_STEP_PIXELS;
    const bottom = base0 - fromSteps * ELEVATION_STEP_PIXELS;
    const edgeColumn = x <= left + 1 || x >= right - 1;
    for (let y = Math.ceil(top); y <= Math.floor(bottom); y += 1) {
      plot(
        x,
        y,
        edgeColumn || y <= Math.ceil(top) + 1 || y >= Math.floor(bottom) - 1 ? frame : fill,
      );
    }
  }
}

const building = boxGeometry({
  centerX: 0,
  centerY: 0,
  widthCells: PLAN.widthCells,
  depthCells: PLAN.depthCells,
  baseSteps: 0,
  heightSteps: BUILDING_STEPS,
});

// The tank sits toward the back of the roof so it reads against the sky rather
// than against the parapet it stands behind.
const tank = boxGeometry({
  centerX: -PLAN.widthCells / 2 + 1.6,
  centerY: -PLAN.depthCells / 2 + 1.4,
  widthCells: TANK.widthCells,
  depthCells: TANK.depthCells,
  baseSteps: BUILDING_STEPS,
  heightSteps: TANK.legSteps + TANK.heightSteps,
});

fillTop(building, COLORS.roof, COLORS.roofEdge);
fillWalls(building, {
  se: COLORS.wallSe,
  sw: COLORS.wallSw,
  capSe: COLORS.parapetSe,
  capSw: COLORS.parapetSw,
  capSteps: PARAPET_STEPS,
  coping: COLORS.coping,
});

for (const face of ['se', 'sw']) {
  drawBrickwork(building, face);
  fillWallBand(building, face, 6.25, 7.55, COLORS.limestoneShadow);
  fillWallBand(building, face, 7.35, 7.55, COLORS.limestone);
}

// Storey band, drawn after the walls so it crosses both faces unbroken.
for (const face of ['se', 'sw']) {
  const [fromX, toX] = wallRange(building, face);
  for (let x = fromX; x <= toX; x += 1) {
    const bandY = groundLine(building, x, face) - GROUND_STOREY_STEPS * ELEVATION_STEP_PIXELS;
    plot(x, bandY, COLORS.band);
    plot(x, bandY + 1, COLORS.band);
  }
}

// Upper storey: one window per metre of run, sill two steps above the floor and
// the opening 2.5 steps tall — the sizes from ASSET_SPEC. Piers at both ends.
const upperSill = GROUND_STOREY_STEPS + 2;
for (const face of ['se', 'sw']) {
  const run = building.runCells[face];
  const bays = Math.floor(run - PIER_CELLS * 2);
  const start = (run - bays) / 2;
  for (let bay = 0; bay < bays; bay += 1) {
    const lit = (bay + (face === 'se' ? 0 : 2)) % 3 === 0;
    drawOpening(
      building,
      face,
      start + bay + 0.28,
      start + bay + 0.72,
      upperSill,
      upperSill + 2.5,
      lit ? COLORS.glassLit : COLORS.glass,
      COLORS.frame,
    );
  }
}

// Ground floor: the public face is fully glazed; the side elevation gives way
// to a residential door and services. This asymmetry makes orientation matter
// and keeps the building from reading as four mirrored shopfronts.
for (const face of ['se', 'sw']) {
  const run = building.runCells[face];
  const bays = Math.floor(run - PIER_CELLS * 2);
  const start = (run - bays) / 2;
  const doorBay = face === 'se' ? Math.floor(bays / 2) : bays - 3;
  for (let bay = 0; bay < bays; bay += 1) {
    if (bay === doorBay) {
      drawOpening(
        building,
        face,
        start + bay + 0.2,
        start + bay + 0.8,
        0,
        DOOR_STEPS,
        COLORS.door,
        COLORS.frame,
      );
      continue;
    }
    const isSideServiceBay = face === 'sw' && bay > doorBay;
    if (isSideServiceBay) continue;
    drawOpening(
      building,
      face,
      start + bay + 0.12,
      start + bay + 0.88,
      1,
      6,
      COLORS.shopGlass,
      COLORS.shopBase,
    );
  }
}

// Dark steel pilasters give the glazing a storefront rhythm distinct from the
// upper-floor masonry. The sign band uses abstract paint remnants rather than
// model-generated pseudo-lettering or a real-world identity.
for (const [face, runs] of [
  ['se', [0.55, 1.55, 2.55, 3.55, 4.55, 5.45]],
  ['sw', [0.55, 1.55, 2.55, 3.55, 4.55]],
]) {
  for (const run of runs) {
    drawLine(
      wallPoint(building, face, run, 0.15),
      wallPoint(building, face, run, 6.1),
      COLORS.steel,
    );
  }
  for (let run = 0.8; run < building.runCells[face] - 0.7; run += 1.35) {
    drawLine(
      wallPoint(building, face, run, 6.75),
      wallPoint(building, face, Math.min(run + 0.45, building.runCells[face] - 0.6), 6.75),
      hash2(run * 100, face === 'se' ? 3 : 7) % 3 === 0 ? COLORS.grime : COLORS.wallSw,
    );
  }
}

// Stone lintels and sills remain readable after the dark window openings are
// cut into the brickwork.
for (const face of ['se', 'sw']) {
  const run = building.runCells[face];
  const bays = Math.floor(run - PIER_CELLS * 2);
  const start = (run - bays) / 2;
  for (let bay = 0; bay < bays; bay += 1) {
    drawLine(
      wallPoint(building, face, start + bay + 0.2, upperSill - 0.12),
      wallPoint(building, face, start + bay + 0.8, upperSill - 0.12),
      COLORS.limestoneShadow,
    );
    drawLine(
      wallPoint(building, face, start + bay + 0.18, upperSill + 2.65),
      wallPoint(building, face, start + bay + 0.82, upperSill + 2.65),
      COLORS.limestone,
    );
  }
}

// A compact black-painted fire escape on the service elevation. It is kept
// against the wall silhouette so the lighting mass remains exact.
for (const step of [5.5, 9.2]) {
  drawLine(
    wallPoint(building, 'sw', 1.0, step),
    wallPoint(building, 'sw', 3.2, step),
    COLORS.steel,
  );
  drawLine(
    wallPoint(building, 'sw', 1.0, step + 0.7),
    wallPoint(building, 'sw', 3.2, step + 0.7),
    COLORS.steelLight,
  );
  for (let run = 1; run <= 3.2; run += 0.35) {
    drawLine(
      wallPoint(building, 'sw', run, step),
      wallPoint(building, 'sw', run, step + 0.7),
      COLORS.steel,
    );
  }
}
drawLine(wallPoint(building, 'sw', 1.15, 5.5), wallPoint(building, 'sw', 3.0, 9.2), COLORS.steel);
drawLine(
  wallPoint(building, 'sw', 1.35, 5.5),
  wallPoint(building, 'sw', 3.2, 9.2),
  COLORS.steelLight,
);

// Surface-mounted service boxes stay below the sign band and do not masquerade
// as another door opening.
drawOpening(building, 'sw', 6.15, 6.65, 1.1, 2.4, COLORS.steelLight, COLORS.steel);
drawOpening(building, 'sw', 6.85, 7.15, 0.8, 1.7, COLORS.steel, COLORS.steelLight);

// The vertical corner where the two visible walls meet, one pixel of light so
// the box reads as a solid rather than as two flat shapes.
for (let offset = 0; offset < buildingPixels; offset += 1) {
  plot(building.bottom.x, building.bottom.y - offset, COLORS.corner);
}

fillTop(tank, COLORS.tankTop, COLORS.tankTop);
fillWalls(tank, { se: COLORS.tankSe, sw: COLORS.tankSw });

// A few roof repairs and service runs break the large plane while remaining
// flat receiver pixels at the building's declared cap height.
for (const patch of [
  { x: 1.6, y: 0.5, width: 1.2, depth: 0.8 },
  { x: -2.4, y: 1.1, width: 0.8, depth: 0.8 },
]) {
  const points = [
    project(patch.x - patch.width / 2, patch.y - patch.depth / 2, BUILDING_STEPS),
    project(patch.x + patch.width / 2, patch.y - patch.depth / 2, BUILDING_STEPS),
    project(patch.x + patch.width / 2, patch.y + patch.depth / 2, BUILDING_STEPS),
    project(patch.x - patch.width / 2, patch.y + patch.depth / 2, BUILDING_STEPS),
  ];
  fillPolygon((x, y, color) => plot(x, y, color), points, COLORS.roofPatch, COLORS.roofEdge);
}
drawLine(project(-1.6, -1.4, BUILDING_STEPS), project(1.8, -1.4, BUILDING_STEPS), COLORS.steel);
drawLine(project(1.8, -1.4, BUILDING_STEPS), project(1.8, 0.2, BUILDING_STEPS), COLORS.steelLight);

await writeFile(outputPath, encodePng(canvasWidth, canvasHeight, pixels));

/** The masses that describe what was just drawn, in the manifest's own terms. */
const masses = [
  {
    minX: 0,
    minY: 0,
    widthCells: PLAN.widthCells,
    heightCells: PLAN.depthCells,
    baseSteps: 0,
    heightSteps: BUILDING_STEPS,
  },
  {
    minX: 1.6 - TANK.widthCells / 2,
    minY: 1.4 - TANK.depthCells / 2,
    widthCells: TANK.widthCells,
    heightCells: TANK.depthCells,
    baseSteps: BUILDING_STEPS,
    heightSteps: TANK.legSteps + TANK.heightSteps,
  },
];

console.log(`shophouse — ${canvasWidth}x${canvasHeight} → ${outputPath}`);
console.log(`  plan            ${PLAN.widthCells}x${PLAN.depthCells} m`);
console.log(
  `  height          ${BUILDING_STEPS} steps = ${(BUILDING_STEPS / 2).toFixed(1)} m (${GROUND_STOREY_STEPS} storefront + ${UPPER_STOREY_STEPS} upper + ${PARAPET_STEPS} parapet)`,
);
console.log(`  with tank       ${BUILDING_STEPS + TANK.legSteps + TANK.heightSteps} steps`);
console.log(`  anchor          ${anchor.x},${anchor.y}`);
console.log(`\n  "shadowMasses": ${JSON.stringify(masses)}`);
