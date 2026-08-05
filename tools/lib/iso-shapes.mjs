/**
 * Projecting and rasterizing axis-aligned blocks, for the tools that draw them.
 *
 * A block's plan shape is a parallelogram, not a rhombus symmetric about its
 * own centre column: its near and far corners sit `(width - depth) / 2` cells
 * to either side of centre, which is 32 pixels for an 8 x 6 building and zero
 * for anything square. Three separate tools assumed the symmetric case, and
 * because every footprint in the project was square until now, all three agreed
 * with reality and with each other. The first oblong building broke all of
 * them at once — a wedge of bare canvas in the drawn roof, two footprints drawn
 * at the wrong shape on the reference sheet, and a scale audit that failed a
 * geometrically exact building.
 *
 * Shared here so the next tool inherits the right shape instead of the
 * assumption. `lighting-geometry.mjs` carries the same geometry for the baker
 * and the lighting audit, which work in sampled form rather than by filling.
 */
export const TILE_WIDTH = 64;
export const TILE_HEIGHT = 32;

/** A plan point in cells, relative to a block's centre, in screen pixels. */
export function projectCell(cellX, cellY) {
  return { x: (cellX - cellY) * (TILE_WIDTH / 2), y: (cellX + cellY) * (TILE_HEIGHT / 2) };
}

/**
 * The four corners of a block's plan shape, relative to its centre, ordered so
 * consecutive entries share an edge: far, right, near, left.
 */
export function blockCorners(widthCells, depthCells) {
  const halfW = widthCells / 2;
  const halfD = depthCells / 2;
  return [
    projectCell(-halfW, -halfD),
    projectCell(halfW, -halfD),
    projectCell(halfW, halfD),
    projectCell(-halfW, halfD),
  ];
}

/**
 * Scan-fills a convex polygon through a caller-supplied plot function.
 *
 * Rows round outward. Rounding inward leaves a one-pixel seam wherever an
 * edge's fractional boundary falls between columns, which along a roofline
 * reads as a dotted outline; rounding outward costs at most a pixel of overhang
 * that whatever is drawn next covers.
 */
export function fillPolygon(plot, points, fill, edge = fill) {
  const minY = Math.ceil(Math.min(...points.map(({ y }) => y)));
  const maxY = Math.floor(Math.max(...points.map(({ y }) => y)));
  for (let y = minY; y <= maxY; y += 1) {
    let left = Number.POSITIVE_INFINITY;
    let right = Number.NEGATIVE_INFINITY;
    for (const [index, from] of points.entries()) {
      const to = points[(index + 1) % points.length];
      if (from.y === to.y || y < Math.min(from.y, to.y) || y > Math.max(from.y, to.y)) {
        continue;
      }
      const x = from.x + ((y - from.y) / (to.y - from.y)) * (to.x - from.x);
      left = Math.min(left, x);
      right = Math.max(right, x);
    }
    if (left > right) {
      continue;
    }
    for (let x = Math.floor(left); x <= Math.ceil(right); x += 1) {
      plot(x, y, x - left < 1.5 || right - x < 1.5 ? edge : fill);
    }
  }
}
