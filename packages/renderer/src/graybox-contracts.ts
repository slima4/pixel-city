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

export interface GrayboxPixelPoint {
  readonly x: number;
  readonly y: number;
}

export interface GrayboxPixelSize {
  readonly width: number;
  readonly height: number;
}

export interface GrayboxPixelRectangle extends GrayboxPixelPoint, GrayboxPixelSize {}

export interface GrayboxRenderPart {
  readonly partId: string;
  readonly frame: {
    readonly atlasId: string;
    readonly regionId: string;
  };
  readonly logicalSize: GrayboxPixelSize;
  readonly anchor: GrayboxPixelPoint;
  readonly visualBounds?: GrayboxPixelRectangle;
  readonly sortOffset: WorldPoint;
  readonly renderLayer?: GrayboxRenderLayer;
  readonly sortBias?: number;
}

export interface GrayboxPlacement {
  readonly id: string;
  readonly assetId: string;
  readonly position: WorldPoint;
  readonly kind: GrayboxAssetKind;
  readonly renderLayer: GrayboxRenderLayer;
  readonly sortBias: number;
  readonly footprint: readonly GrayboxFootprintCell[];
  readonly logicalSize: GrayboxPixelSize;
  readonly anchor: GrayboxPixelPoint;
  readonly visualBounds?: GrayboxPixelRectangle;
  readonly interactionBounds?: GrayboxPixelRectangle;
  readonly renderParts?: readonly GrayboxRenderPart[];
  readonly frame?: {
    readonly atlasId: string;
    readonly regionId: string;
  };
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
  readonly renderLayer: GrayboxRenderLayer;
  readonly sortBias: number;
}

export interface GrayboxDebugOverlays {
  readonly coordinates: boolean;
  readonly chunks: boolean;
  readonly anchors: boolean;
  readonly footprints: boolean;
  readonly bounds: boolean;
  readonly sortOrder: boolean;
}

export interface GrayboxRenderStats {
  readonly sourcePlacements: number;
  readonly visiblePlacements: number;
  readonly culledPlacements: number;
  readonly redrawDurationMs: number;
  readonly texturedPlacements: number;
  readonly fallbackPlacements: number;
  readonly textureBundles: number;
  readonly textureAtlases: number;
  readonly estimatedTextureBytes: number;
}

export interface GrayboxTextureRegion {
  readonly atlasPosition: GrayboxPixelPoint;
  readonly packedSize: GrayboxPixelSize;
  readonly logicalSize: GrayboxPixelSize;
  readonly sourceOffset: GrayboxPixelPoint;
}

export interface GrayboxTextureAtlas {
  readonly atlasId: string;
  readonly imageUrl: string;
  readonly size: GrayboxPixelSize;
  readonly pixelRatio: number;
  readonly regions: Readonly<Record<string, GrayboxTextureRegion>>;
}

export interface GrayboxTextureBundle {
  readonly bundleId: string;
  readonly atlases: readonly GrayboxTextureAtlas[];
}

export const DEFAULT_GRAYBOX_DEBUG_OVERLAYS: GrayboxDebugOverlays = {
  coordinates: true,
  chunks: true,
  anchors: false,
  footprints: false,
  bounds: false,
  sortOrder: false,
};

export interface GrayboxHitTarget {
  readonly result: PickResult;
  readonly polygon: readonly Point2D[];
}
