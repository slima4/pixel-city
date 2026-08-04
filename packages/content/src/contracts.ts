export type Orientation = 'ne' | 'se' | 'sw' | 'nw';

export type RenderLayer =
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

export interface WorldPosition {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface WorldChunkDescriptor {
  readonly x: number;
  readonly y: number;
  readonly source: string;
  readonly bundleIds: readonly string[];
}

export interface WorldIndex {
  readonly schemaVersion: 1;
  readonly worldId: string;
  readonly projection: {
    readonly kind: 'isometric-2to1';
    readonly tileWidthPixels: number;
    readonly tileHeightPixels: number;
    readonly elevationStepPixels: number;
  };
  readonly chunkSizeCells: number;
  readonly assetCatalogSource: string;
  readonly initialView: {
    readonly position: WorldPosition;
    readonly zoom: number;
  };
  readonly chunks: readonly WorldChunkDescriptor[];
}

export interface WorldPlacement {
  readonly id: string;
  readonly assetId: string;
  readonly position: WorldPosition;
  readonly orientation: Orientation;
  readonly variant?: string;
  readonly renderLayerOverride?: RenderLayer;
  readonly sortBias?: number;
  readonly tags?: readonly string[];
}

export interface WorldChunk {
  readonly schemaVersion: 1;
  readonly worldId: string;
  readonly chunk: {
    readonly x: number;
    readonly y: number;
  };
  readonly placements: readonly WorldPlacement[];
}

export interface LoadedWorldIndex {
  readonly url: URL;
  readonly index: WorldIndex;
}

export type AssetKind =
  | 'terrain'
  | 'infrastructure'
  | 'prop'
  | 'building'
  | 'vehicle'
  | 'actor'
  | 'vegetation'
  | 'effect';

export type FootprintOccupancy = 'solid' | 'walkable' | 'road' | 'decorative' | 'overhang';

export interface PixelPoint {
  readonly x: number;
  readonly y: number;
}

export interface PixelSize {
  readonly width: number;
  readonly height: number;
}

export interface PixelRectangle extends PixelPoint, PixelSize {}

export interface AssetFootprintCell {
  readonly x: number;
  readonly y: number;
  readonly occupancy: FootprintOccupancy;
}

export interface AssetRenderPart {
  readonly partId: string;
  readonly frame: {
    readonly atlasId: string;
    readonly regionId: string;
  };
  readonly logicalSize: PixelSize;
  readonly anchor: PixelPoint;
  readonly visualBounds?: PixelRectangle;
  readonly sortOffset: WorldPosition;
  readonly renderLayer?: RenderLayer;
  readonly sortBias?: number;
}

/**
 * One solid part of a building: an axis-aligned box in cells from its footprint
 * block's minimum corner. `baseSteps` is the height the box stands at, so a
 * storefront podium and the tower beside it are peers, and a water tank is a
 * box standing on a roof. Both the occluder field and the baked height map read
 * these, which is why they live on the asset rather than in either tool.
 */
export interface AssetShadowMass {
  /** Whether the mass blocks light as well as receiving it; defaults to true. */
  readonly occludes?: boolean;
  readonly minX: number;
  readonly minY: number;
  readonly widthCells: number;
  readonly heightCells: number;
  readonly baseSteps: number;
  readonly heightSteps: number;
}

/**
 * A light the asset carries, in its own frame of reference. `emissive` makes an
 * asset's own pixels glow; an emitter lights the world around it. `offset` is
 * cells along x and y from the placement origin, elevation steps along z.
 */
export interface AssetLightEmitter {
  readonly id: string;
  readonly kind: 'point' | 'spot';
  readonly offset: { readonly x: number; readonly y: number; readonly z: number };
  readonly color: string;
  readonly intensity: number;
  readonly radiusCells: number;
  readonly castsShadows?: boolean;
  readonly direction?: { readonly x: number; readonly y: number };
  readonly coneAngleDegrees?: number;
  /** Burns only while ambient intensity is below this; absent means always. */
  readonly activeBelowAmbient?: number;
}

export interface AssetLightingMaterial {
  readonly castsShadow?: boolean;
  readonly emitters?: readonly AssetLightEmitter[];
  /** Flat height over the whole footprint; ignored when masses are present. */
  readonly shadowHeightSteps?: number;
  readonly shadowMasses?: readonly AssetShadowMass[];
  readonly emissive?: {
    readonly color: string;
    readonly intensity: number;
  };
}

export interface AssetManifest {
  readonly schemaVersion: 1;
  readonly assetId: string;
  readonly bundleId: string;
  readonly kind: AssetKind;
  readonly defaultLayer: RenderLayer;
  readonly allowLayerOverride?: boolean;
  /**
   * Omitted while an asset has no sprite yet: the renderer draws those as the
   * graybox solid its kind and tags describe. Flat paving stays that way on
   * purpose — a lighting scene wants an unpatterned floor to read shadow edges
   * against, and untextured ground batches into a single draw.
   */
  readonly frame?: {
    readonly atlasId: string;
    readonly regionId: string;
  };
  /**
   * Multiplied into `frame` when it draws. Graybox markers declare one, because
   * a single near-white sprite stands in for every kind and the colour is what
   * tells them apart. Authored art declares none.
   */
  readonly tint?: string;
  /** Per-pixel surface map for the shadow receiver pass; baked, not authored. */
  readonly heightFrame?: {
    readonly atlasId: string;
    readonly regionId: string;
  };
  /** Mask of the lit openings, so only those glow at night. */
  readonly emissiveFrame?: {
    readonly atlasId: string;
    readonly regionId: string;
  };
  readonly logicalSize: PixelSize;
  readonly anchor: PixelPoint;
  readonly visualBounds?: PixelRectangle;
  readonly interactionBounds?: PixelRectangle;
  readonly renderParts?: readonly AssetRenderPart[];
  readonly lighting?: AssetLightingMaterial;
  readonly footprint: readonly AssetFootprintCell[];
  readonly orientations: readonly Orientation[];
  readonly mirrorSafe?: boolean;
  readonly variants: readonly string[];
  readonly tags?: readonly string[];
}

export interface TextureAtlasRegion {
  readonly atlasPosition: PixelPoint;
  readonly packedSize: PixelSize;
  readonly logicalSize: PixelSize;
  readonly sourceOffset: PixelPoint;
  readonly rotated?: false;
}

export interface TextureAtlas {
  readonly schemaVersion: 1;
  readonly atlasId: string;
  readonly image: string;
  readonly size: PixelSize;
  readonly pixelRatio: number;
  readonly contentHash?: string;
  readonly regions: Readonly<Record<string, TextureAtlasRegion>>;
}

export interface AssetBundleDescriptor {
  readonly bundleId: string;
  readonly source: string;
}

export interface AssetCatalog {
  readonly schemaVersion: 1;
  readonly catalogId: string;
  readonly bundles: readonly AssetBundleDescriptor[];
}

export interface AssetBundle {
  readonly schemaVersion: 1;
  readonly bundleId: string;
  readonly manifestSources: readonly string[];
  readonly atlasSources: readonly string[];
}

export interface LoadedAssetCatalog {
  readonly url: URL;
  readonly catalog: AssetCatalog;
}

export interface ResolvedAssetBundle {
  readonly url: URL;
  readonly bundle: AssetBundle;
  readonly manifests: readonly AssetManifest[];
  readonly atlases: readonly TextureAtlas[];
}
