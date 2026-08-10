// @ts-check

/** @typedef {'ne' | 'se' | 'sw' | 'nw'} CardinalOrientation */
/** @typedef {{ readonly x: number, readonly y: number }} Point2 */
/** @typedef {{ readonly minX: number, readonly minY: number, readonly width: number, readonly height: number }} CellBlock */
/** @typedef {Point2 & { readonly occupancy: string }} FootprintCell */
/** @typedef {{ readonly minX: number, readonly minY: number, readonly widthCells: number, readonly heightCells: number }} RectangleInCells */

/** Returns the smallest cell-aligned block containing a non-empty footprint. */
export function footprintBlock(footprint) {
  if (footprint.length === 0) {
    throw new RangeError('Cannot orient an empty footprint.');
  }
  const xs = footprint.map(({ x }) => x);
  const ys = footprint.map(({ y }) => y);
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  return {
    minX,
    minY,
    width: Math.max(...xs) - minX + 1,
    height: Math.max(...ys) - minY + 1,
  };
}

/** Dimensions of a block after turning its canonical NE plan into a world view. */
export function orientedBlockSize(block, orientation) {
  return orientation === 'se' || orientation === 'nw'
    ? { width: block.height, height: block.width }
    : { width: block.width, height: block.height };
}

/** Rotates a continuous point around a block's minimum corner. */
export function orientPointInBlock(point, block, orientation) {
  const x = point.x - block.minX;
  const y = point.y - block.minY;
  switch (orientation) {
    case 'ne':
      return { x: block.minX + x, y: block.minY + y };
    case 'se':
      return { x: block.minX + block.height - y, y: block.minY + x };
    case 'sw':
      return { x: block.minX + block.width - x, y: block.minY + block.height - y };
    case 'nw':
      return { x: block.minX + y, y: block.minY + block.width - x };
  }
}

/** Rotates a direction or relative world offset without translating it. */
export function orientVector(vector, orientation) {
  /** @param {number} value */
  const clean = (value) => (Object.is(value, -0) ? 0 : value);
  switch (orientation) {
    case 'ne':
      return { x: vector.x, y: vector.y };
    case 'se':
      return { x: clean(-vector.y), y: clean(vector.x) };
    case 'sw':
      return { x: clean(-vector.x), y: clean(-vector.y) };
    case 'nw':
      return { x: clean(vector.y), y: clean(-vector.x) };
  }
}

/** Rotates occupied cells while keeping the footprint block's minimum fixed. */
export function orientFootprint(footprint, orientation) {
  const block = footprintBlock(footprint);
  return footprint.map((cell) => {
    // Cell indices name squares, so rotate their centres and convert back to
    // indices. Continuous points (lights) use the block-edge transform above.
    const x = cell.x - block.minX;
    const y = cell.y - block.minY;
    switch (orientation) {
      case 'ne':
        return { ...cell };
      case 'se':
        return { ...cell, x: block.minX + block.height - 1 - y, y: block.minY + x };
      case 'sw':
        return {
          ...cell,
          x: block.minX + block.width - 1 - x,
          y: block.minY + block.height - 1 - y,
        };
      case 'nw':
        return { ...cell, x: block.minX + y, y: block.minY + block.width - 1 - x };
    }
    throw new RangeError(`Unsupported orientation: ${orientation}`);
  });
}

/** Rotates one axis-aligned mass inside the canonical footprint block. */
export function orientRectangleInBlock(rectangle, block, orientation) {
  const x = rectangle.minX - block.minX;
  const y = rectangle.minY - block.minY;
  switch (orientation) {
    case 'ne':
      return { ...rectangle };
    case 'se':
      return {
        ...rectangle,
        minX: block.minX + block.height - y - rectangle.heightCells,
        minY: block.minY + x,
        widthCells: rectangle.heightCells,
        heightCells: rectangle.widthCells,
      };
    case 'sw':
      return {
        ...rectangle,
        minX: block.minX + block.width - x - rectangle.widthCells,
        minY: block.minY + block.height - y - rectangle.heightCells,
      };
    case 'nw':
      return {
        ...rectangle,
        minX: block.minX + y,
        minY: block.minY + block.width - x - rectangle.widthCells,
        widthCells: rectangle.heightCells,
        heightCells: rectangle.widthCells,
      };
  }
}
