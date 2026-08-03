import type { Point2D, WorldPoint } from '@pixel-city/domain';

export type GrayboxAssetKind =
  | 'terrain'
  | 'infrastructure'
  | 'prop'
  | 'building'
  | 'vehicle'
  | 'actor'
  | 'vegetation'
  | 'effect';

export type GrayboxRenderLayer =
  | 'ground'
  | 'ground_detail'
  | 'infrastructure'
  | 'ground_prop'
  | 'structure'
  | 'vehicle'
  | 'actor'
  | 'overhead'
  | 'effect'
  | 'annotation';

export interface GrayboxFootprintCell {
  readonly x: number;
  readonly y: number;
  readonly occupancy: 'solid' | 'walkable' | 'road' | 'decorative' | 'overhang';
}

export interface GrayboxPlacement {
  readonly id: string;
  readonly assetId: string;
  readonly position: WorldPoint;
  readonly kind: GrayboxAssetKind;
  readonly renderLayer: GrayboxRenderLayer;
  readonly sortBias: number;
  readonly footprint: readonly GrayboxFootprintCell[];
  readonly tags?: readonly string[];
}

export interface GrayboxChunk {
  readonly x: number;
  readonly y: number;
  readonly placements: readonly GrayboxPlacement[];
}

export interface PickResult {
  readonly id: string;
  readonly assetId: string;
  readonly kind: GrayboxAssetKind;
  readonly position: WorldPoint;
}

export interface GrayboxHitTarget {
  readonly result: PickResult;
  readonly polygon: readonly Point2D[];
}
