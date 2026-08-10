/**
 * Plan-space rotation for footprints, shadow masses, emitters, and part offsets.
 *
 * Node runs this file directly through type stripping, so the asset tools and
 * the browser runtime share one implementation instead of a hand-written
 * declaration drifting from a parallel `.js` copy.
 */

export type CardinalOrientation = 'ne' | 'se' | 'sw' | 'nw';

export interface OrientationPoint {
  readonly x: number;
  readonly y: number;
}

export interface CellBlock {
  readonly minX: number;
  readonly minY: number;
  readonly width: number;
  readonly height: number;
}

export interface RectangleInCells {
  readonly minX: number;
  readonly minY: number;
  readonly widthCells: number;
  readonly heightCells: number;
}

const CARDINAL_ORIENTATIONS: readonly CardinalOrientation[] = ['ne', 'se', 'sw', 'nw'];

/** Quarter turns from the canonical NE plan to each world orientation. */
const ORIENTATION_DEGREES: Readonly<Record<CardinalOrientation, number>> = {
  ne: 0,
  se: 90,
  sw: 180,
  nw: 270,
};

function unsupported(orientation: never): never {
  throw new RangeError(`Unsupported orientation: ${String(orientation)}`);
}

/**
 * The turn a manifest's plan geometry needs before it lines up with its art.
 *
 * A single-view asset stores canonical geometry and is drawn from one world
 * direction, so its plan is turned to match. A multi-view asset draws the same
 * pixels at every placement orientation — the renderer does not swap frames —
 * so turning its plan would move shadows and depth offsets away from art that
 * never moved. Those assets stay canonical.
 */
export function assetPlanOrientation(
  orientations: readonly CardinalOrientation[],
): CardinalOrientation {
  const only = orientations.length === 1 ? orientations[0] : undefined;
  return only ?? 'ne';
}

/** The turn that undoes `orientation`, for baking geometry a consumer re-turns. */
export function inverseOrientation(orientation: CardinalOrientation): CardinalOrientation {
  const degrees = ORIENTATION_DEGREES[orientation];
  if (degrees === undefined) {
    return unsupported(orientation as never);
  }
  const inverse = CARDINAL_ORIENTATIONS.find(
    (candidate) => (ORIENTATION_DEGREES[candidate] + degrees) % 360 === 0,
  );
  return inverse ?? 'ne';
}

/** Returns the smallest cell-aligned block containing a non-empty footprint. */
export function footprintBlock(footprint: readonly OrientationPoint[]): CellBlock {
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
export function orientedBlockSize(
  block: Readonly<CellBlock>,
  orientation: CardinalOrientation,
): { readonly width: number; readonly height: number } {
  switch (orientation) {
    case 'ne':
    case 'sw':
      return { width: block.width, height: block.height };
    case 'se':
    case 'nw':
      return { width: block.height, height: block.width };
    default:
      return unsupported(orientation);
  }
}

/** Rotates a continuous point around a block's minimum corner. */
export function orientPointInBlock(
  point: Readonly<OrientationPoint>,
  block: Readonly<CellBlock>,
  orientation: CardinalOrientation,
): OrientationPoint {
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
    default:
      return unsupported(orientation);
  }
}

/** Rotates a direction or relative world offset without translating it. */
export function orientVector(
  vector: Readonly<OrientationPoint>,
  orientation: CardinalOrientation,
): OrientationPoint {
  const clean = (value: number): number => (Object.is(value, -0) ? 0 : value);
  switch (orientation) {
    case 'ne':
      return { x: vector.x, y: vector.y };
    case 'se':
      return { x: clean(-vector.y), y: clean(vector.x) };
    case 'sw':
      return { x: clean(-vector.x), y: clean(-vector.y) };
    case 'nw':
      return { x: clean(vector.y), y: clean(-vector.x) };
    default:
      return unsupported(orientation);
  }
}

/** Rotates occupied cells while keeping the footprint block's minimum fixed. */
export function orientFootprint<T extends OrientationPoint>(
  footprint: readonly T[],
  orientation: CardinalOrientation,
): T[] {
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
      default:
        return unsupported(orientation);
    }
  });
}

/** Rotates one axis-aligned mass inside the canonical footprint block. */
export function orientRectangleInBlock<T extends RectangleInCells>(
  rectangle: T,
  block: Readonly<CellBlock>,
  orientation: CardinalOrientation,
): T {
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
    default:
      return unsupported(orientation);
  }
}
