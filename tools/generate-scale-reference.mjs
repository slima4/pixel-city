/**
 * Draws the measuring stick every asset is authored against.
 *
 * ASSET_SPEC section 5 states the sizes as numbers. Numbers are what an image
 * model approximates: "a four-storey building" comes back with whatever storey
 * height makes the composition work, and the error is invisible until a second
 * asset stands beside the first. A picture of a 64-pixel door is a constraint a
 * sentence about one is not, so every generation prompt carries this sheet.
 *
 * Everything here is geometry, not art. It derives from the same projection
 * constants the renderer and both audits use, so the sheet cannot drift from
 * the code that enforces it. Nothing on it is drawn freehand and nothing on it
 * is a style proposal — the colours are flat greys and one blue for the ground
 * plane precisely because the palette is still an open Phase 2 decision, and a
 * reference sheet that implied one would be answering a question it was not
 * asked.
 *
 * Three registers:
 *
 *   heights   Upright bars on a shared ground line, with a step ruler beside
 *             them. This is the register that matters: a door is two thirds of
 *             a storey and a person is just under a door, and those ratios are
 *             what a generator actually copies.
 *   plan      Footprint diamonds at 64 x 32 per cell. A lane is three cells
 *             wide and a sidewalk two, drawn rather than asserted.
 *   envelope  The silhouette the projection permits a 2 x 2 solid six steps
 *             tall: the base diamond swept upward. Art outside it fails
 *             `pnpm audit:asset-scale`, so it is worth seeing before drawing.
 *
 * Run: pnpm generate:scale-reference
 */
import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

import { blockCorners, fillPolygon } from './lib/iso-shapes.mjs';
import { ELEVATION_STEP_PIXELS, TILE_HEIGHT, TILE_WIDTH } from './lib/lighting-geometry.mjs';
import { drawText, GLYPH_HEIGHT, textWidth } from './lib/pixel-font.mjs';
import { encodePng } from './lib/png.mjs';
import {
  CAR_LENGTH_CELLS,
  CAR_ROOF_STEPS,
  CAR_WIDTH_CELLS,
  DOOR_STEPS,
  LANE_WIDTH_CELLS,
  PERSON_STEPS,
  SIDEWALK_WIDTH_CELLS,
  STOREFRONT_STEPS,
  STOREY_STEPS,
  WINDOW_SILL_STEPS,
  WINDOW_STEPS,
} from './lib/scale-kit.mjs';

const outputPath = resolve(import.meta.dirname, '../docs/world/scale-reference.png');

/** Mirrors the table in ASSET_SPEC section 5. Steps, because pixels follow. */
const HEIGHT_REFERENCES = [
  { label: 'storefront', steps: STOREFRONT_STEPS },
  { label: 'storey', steps: STOREY_STEPS },
  { label: 'door', steps: DOOR_STEPS },
  { label: 'person', steps: PERSON_STEPS },
  { label: 'car', steps: CAR_ROOF_STEPS },
  { label: 'window', steps: WINDOW_STEPS, sillSteps: WINDOW_SILL_STEPS },
];

/** Plan footprints, in cells. */
const PLAN_REFERENCES = [
  { label: 'cell', width: 1, height: 1 },
  { label: 'lane', width: LANE_WIDTH_CELLS, height: 1 },
  { label: 'sidewalk', width: SIDEWALK_WIDTH_CELLS, height: 1 },
  { label: 'car', width: CAR_LENGTH_CELLS, height: CAR_WIDTH_CELLS },
];

const ENVELOPE_CELLS = { width: 2, height: 2 };
const ENVELOPE_STEPS = 6;

const BACKGROUND = [24, 24, 27, 255];
const RULE = [63, 63, 70, 255];
const GROUND = [37, 78, 112, 255];
const GROUND_EDGE = [96, 152, 199, 255];
const BAR = [212, 212, 216, 255];
const BAR_ALT = [82, 82, 91, 255];
const HIGHLIGHT = [228, 228, 231, 255];
const LABEL = [161, 161, 170, 255];

const margin = 24;
const barWidth = 32;
const barGap = 32;
const registerGap = 44;
/** Two lines of label plus the gap above them. */
const labelBand = GLYPH_HEIGHT * 2 + 8;

function createCanvas(width, height) {
  const pixels = Buffer.alloc(width * height * 4);
  for (let index = 0; index < width * height; index += 1) {
    pixels.set(BACKGROUND, index * 4);
  }
  return { width, height, pixels };
}

function setPixel(canvas, x, y, color) {
  if (x < 0 || y < 0 || x >= canvas.width || y >= canvas.height) {
    return;
  }
  canvas.pixels.set(color, (y * canvas.width + x) * 4);
}

function fillRect(canvas, x, y, width, height, color) {
  for (let row = 0; row < height; row += 1) {
    for (let column = 0; column < width; column += 1) {
      setPixel(canvas, x + column, y + row, color);
    }
  }
}

function registerTitle(canvas, y, text) {
  drawText((x, pixelY) => setPixel(canvas, x, pixelY, LABEL), margin, y, text);
}

function label(canvas, centerX, y, text, color = LABEL) {
  drawText(
    (x, pixelY) => setPixel(canvas, x, pixelY, color),
    Math.round(centerX - textWidth(text) / 2),
    y,
    text,
  );
}

/** Two stacked centred lines: what the thing is, then how big it is. */
function captionBelow(canvas, centerX, y, name, size) {
  label(canvas, centerX, y, name, HIGHLIGHT);
  label(canvas, centerX, y + GLYPH_HEIGHT + 3, size);
}

/**
 * A footprint block's plan shape, centred on its own anchor.
 *
 * Built from the block's four projected corners. It was a rhombus symmetric
 * about the centre column until an oblong footprint proved that wrong: three of
 * the four references here are not square, and `lane` was being drawn 33% too
 * large with a thousand pixels of its real footprint missing — on the sheet
 * whose whole purpose is to be the contract an image model copies.
 */
function fillDiamond(canvas, centerX, centerY, cells, fill, edge) {
  const points = blockCorners(cells.width, cells.height).map(({ x, y }) => ({
    x: centerX + x,
    y: centerY + y,
  }));
  fillPolygon((x, y, color) => setPixel(canvas, x, y, color), points, fill, edge);
}

/**
 * The swept silhouette: the base diamond dragged up by the solid's height. The
 * same allowance `audit-asset-scale` grants, drawn so it can be seen.
 */
function strokeEnvelope(canvas, anchorX, anchorY, cells, heightSteps, color) {
  const spanCells = cells.width + cells.height;
  const halfWidth = (spanCells * TILE_WIDTH) / 4;
  const halfHeight = (spanCells * TILE_HEIGHT) / 4;
  const roofY = anchorY - heightSteps * ELEVATION_STEP_PIXELS;
  for (let y = Math.round(roofY - halfHeight); y <= Math.round(anchorY + halfHeight); y += 1) {
    const taper = Math.max(0, y - anchorY, roofY - y);
    const allowed = Math.max(0, halfWidth * (1 - taper / halfHeight));
    setPixel(canvas, Math.round(anchorX - allowed), y, color);
    setPixel(canvas, Math.round(anchorX + allowed), y, color);
  }
}

const tallestSteps = Math.max(...HEIGHT_REFERENCES.map(({ steps }) => steps));
const rulerSteps = Math.ceil(tallestSteps) + 2;
const heightsRegion = rulerSteps * ELEVATION_STEP_PIXELS;

const planSpan = Math.max(...PLAN_REFERENCES.map(({ width, height }) => width + height));
const planRegion = (planSpan * TILE_HEIGHT) / 2;

const envelopeSpan = ENVELOPE_CELLS.width + ENVELOPE_CELLS.height;
const envelopeRegion = ENVELOPE_STEPS * ELEVATION_STEP_PIXELS + (envelopeSpan * TILE_HEIGHT) / 2;

const rulerWidth = barWidth;
const heightsWidth = rulerWidth + barGap + HEIGHT_REFERENCES.length * (barWidth + barGap) - barGap;
const planWidth = PLAN_REFERENCES.reduce(
  (total, { width, height }) => total + ((width + height) * TILE_WIDTH) / 2 + barGap,
  -barGap,
);
const envelopeWidth = (envelopeSpan * TILE_WIDTH) / 2;

/** Title, units, and the first register's own heading, each on its own line. */
const titleLine = GLYPH_HEIGHT + 5;
const titleBand = titleLine * 3 + 10;
const canvasWidth = margin * 2 + Math.max(heightsWidth, planWidth, envelopeWidth);
const canvasHeight =
  margin * 2 +
  titleBand +
  heightsRegion +
  labelBand +
  registerGap +
  planRegion +
  labelBand +
  registerGap +
  envelopeRegion +
  labelBand;
const canvas = createCanvas(canvasWidth, canvasHeight);

// The three constants everything else is derived from, stated once at the top
// so the sheet carries its own units.
drawText((x, y) => setPixel(canvas, x, y, HIGHLIGHT), margin, margin, 'PIXME SCALE REFERENCE');
drawText(
  (x, y) => setPixel(canvas, x, y, LABEL),
  margin,
  margin + titleLine,
  `ONE METER ${ELEVATION_STEP_PIXELS * 2} PX. ONE CELL ${TILE_WIDTH}X${TILE_HEIGHT} PX. ONE ELEVATION STEP ${ELEVATION_STEP_PIXELS} PX.`,
);

// Heights, on a shared ground line. The bars are measuring sticks and their
// widths mean nothing — said here, because a uniform 32-pixel bar beside the
// word PERSON otherwise reads as a person one metre wide.
registerTitle(canvas, margin + titleLine * 2, 'HEIGHTS. BAR WIDTH IS NOT A MEASURE.');
const heightsBaseline = margin + titleBand + heightsRegion;
fillRect(canvas, margin, heightsBaseline, canvasWidth - margin * 2, 1, RULE);

// The step ruler: one band per elevation step, alternating so the 16-pixel unit
// can be counted off against every bar beside it.
for (let step = 0; step < rulerSteps; step += 1) {
  fillRect(
    canvas,
    margin,
    heightsBaseline - (step + 1) * ELEVATION_STEP_PIXELS,
    rulerWidth,
    ELEVATION_STEP_PIXELS,
    step % 2 === 0 ? BAR_ALT : BAR,
  );
}

label(canvas, margin + rulerWidth / 2, heightsBaseline + 6, 'STEP', LABEL);

let cursorX = margin + rulerWidth + barGap;
for (const reference of HEIGHT_REFERENCES) {
  const sillPixels = (reference.sillSteps ?? 0) * ELEVATION_STEP_PIXELS;
  const barPixels = reference.steps * ELEVATION_STEP_PIXELS;
  fillRect(
    canvas,
    cursorX,
    heightsBaseline - sillPixels - barPixels,
    barWidth,
    barPixels,
    HIGHLIGHT,
  );
  // A window has a sill: its opening floats, and drawing it on the ground line
  // would teach the wrong thing about where it sits in a wall.
  if (sillPixels > 0) {
    fillRect(canvas, cursorX + barWidth / 2 - 1, heightsBaseline - sillPixels, 2, sillPixels, RULE);
  }
  captionBelow(
    canvas,
    cursorX + barWidth / 2,
    heightsBaseline + 6,
    reference.label,
    `${barPixels} PX`,
  );
  cursorX += barWidth + barGap;
}

// Plan footprints.
const planTop = heightsBaseline + labelBand + registerGap;
registerTitle(canvas, planTop - GLYPH_HEIGHT - 10, 'PLAN FOOTPRINTS.');
cursorX = margin;
for (const reference of PLAN_REFERENCES) {
  const spanCells = reference.width + reference.height;
  const diamondWidth = (spanCells * TILE_WIDTH) / 2;
  fillDiamond(
    canvas,
    cursorX + diamondWidth / 2,
    planTop + planRegion / 2,
    reference,
    GROUND,
    GROUND_EDGE,
  );
  captionBelow(
    canvas,
    cursorX + diamondWidth / 2,
    planTop + planRegion + 4,
    reference.label,
    `${reference.width}X${reference.height} CELLS`,
  );
  cursorX += diamondWidth + barGap;
}

// The permitted envelope for a 2 x 2 solid standing six steps.
const envelopeTop = planTop + planRegion + labelBand + registerGap;
registerTitle(
  canvas,
  envelopeTop - GLYPH_HEIGHT - 10,
  'PERMITTED ENVELOPE. ART OUTSIDE IT FAILS THE SCALE AUDIT.',
);
const envelopeAnchorY = envelopeTop + envelopeRegion - (envelopeSpan * TILE_HEIGHT) / 4;
const envelopeAnchorX = margin + envelopeWidth / 2;
fillDiamond(canvas, envelopeAnchorX, envelopeAnchorY, ENVELOPE_CELLS, GROUND, GROUND_EDGE);
strokeEnvelope(canvas, envelopeAnchorX, envelopeAnchorY, ENVELOPE_CELLS, ENVELOPE_STEPS, HIGHLIGHT);
captionBelow(
  canvas,
  envelopeAnchorX,
  envelopeTop + envelopeRegion + 4,
  'ENVELOPE',
  `${ENVELOPE_CELLS.width}X${ENVELOPE_CELLS.height} CELLS ${ENVELOPE_STEPS} STEPS`,
);

await writeFile(outputPath, encodePng(canvas.width, canvas.height, canvas.pixels));

console.log(`scale reference — ${canvas.width}x${canvas.height} → ${outputPath}\n`);
console.log(`  ground cell         ${TILE_WIDTH}x${TILE_HEIGHT} px, one meter`);
console.log(`  elevation step      ${ELEVATION_STEP_PIXELS} px, half a meter`);
console.log('\n  heights, left to right after the ruler:');
for (const reference of HEIGHT_REFERENCES) {
  const pixels = reference.steps * ELEVATION_STEP_PIXELS;
  const sill =
    reference.sillSteps === undefined
      ? ''
      : `, sill at ${reference.sillSteps * ELEVATION_STEP_PIXELS} px`;
  console.log(
    `    ${reference.label.padEnd(12)}${reference.steps} steps = ${pixels} px (${(reference.steps / 2).toFixed(2)} m)${sill}`,
  );
}
console.log('\n  plan footprints, left to right:');
for (const reference of PLAN_REFERENCES) {
  const spanCells = reference.width + reference.height;
  console.log(
    `    ${reference.label.padEnd(12)}${reference.width}x${reference.height} cells = ${(spanCells * TILE_WIDTH) / 2}x${(spanCells * TILE_HEIGHT) / 2} px`,
  );
}
console.log(
  `\n  envelope            ${ENVELOPE_CELLS.width}x${ENVELOPE_CELLS.height} cells at ${ENVELOPE_STEPS} steps`,
);
