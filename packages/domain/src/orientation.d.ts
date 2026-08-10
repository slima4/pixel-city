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

export function footprintBlock(footprint: readonly OrientationPoint[]): CellBlock;
export function orientedBlockSize(
  block: Readonly<CellBlock>,
  orientation: CardinalOrientation,
): Readonly<{ width: number; height: number }>;
export function orientPointInBlock(
  point: Readonly<OrientationPoint>,
  block: Readonly<CellBlock>,
  orientation: CardinalOrientation,
): OrientationPoint;
export function orientVector(
  vector: Readonly<OrientationPoint>,
  orientation: CardinalOrientation,
): OrientationPoint;
export function orientFootprint<T extends OrientationPoint>(
  footprint: readonly T[],
  orientation: CardinalOrientation,
): T[];
export function orientRectangleInBlock<T extends RectangleInCells>(
  rectangle: T,
  block: Readonly<CellBlock>,
  orientation: CardinalOrientation,
): T;
