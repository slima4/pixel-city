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

/**
 * One solid part of a building: an axis-aligned box in cells from its footprint
 * block's minimum corner. `baseSteps` is the height the box stands at, so a
 * storefront podium and the tower beside it are peers, and a water tank is a
 * box standing on a roof.
 *
 * Authored (or exported from source geometry) rather than derived from the
 * sprite: depth and height trade off exactly under this projection, so a single
 * iso view cannot fix both, and only where a mass meets the ground — where its
 * height is known to be zero — can its plan position be read at all.
 */
export interface GrayboxShadowMass {
  /**
   * Whether the mass blocks light as well as receiving it. Lamp glass, railings
   * and grilles are surfaces a light lands on but does not stop at, and a mass
   * standing where a light is emitted will shadow that light if it occludes.
   * Defaults to true.
   */
  readonly occludes?: boolean;
  readonly minX: number;
  readonly minY: number;
  readonly widthCells: number;
  readonly heightCells: number;
  readonly baseSteps: number;
  readonly heightSteps: number;
}

/**
 * A light the asset carries, in the asset's own frame of reference.
 *
 * `emissive` makes a sprite's own pixels glow; it lights nothing around it. An
 * emitter is the other half: a streetlamp's cone, a sign's wash, a headlight.
 * It rides the placement, so moving the lamp moves the light with no snapshot
 * to keep in step.
 *
 * `offset` is cells along x and y from the placement origin, and elevation
 * steps along z — the same units `GrayboxDynamicLight.position` uses.
 */
export interface GrayboxLightEmitter {
  readonly id: string;
  readonly kind: 'point' | 'spot';
  readonly offset: Readonly<{ x: number; y: number; z: number }>;
  readonly color: string;
  readonly intensity: number;
  readonly radiusCells: number;
  readonly castsShadows?: boolean;
  /** Spot only: cone axis on the ground plane, and the cone's full width. */
  readonly direction?: Readonly<{ x: number; y: number }>;
  readonly coneAngleDegrees?: number;
  /**
   * Burns only while ambient intensity is below this, so street lighting comes
   * up as the sun goes down without a separate switch to keep in sync. Absent
   * means always lit.
   */
  readonly activeBelowAmbient?: number;
}

export interface GrayboxLightingMaterial {
  readonly castsShadow?: boolean;
  /** Lights this asset casts into the world, as opposed to the ones it takes. */
  readonly emitters?: readonly GrayboxLightEmitter[];
  /** Flat height over the whole footprint; ignored when masses are present. */
  readonly shadowHeightSteps?: number;
  /**
   * The building's parts, for casters whose mass does not fill their footprint
   * block — a setback, a storefront podium, a slender tower in a wide block.
   */
  readonly shadowMasses?: readonly GrayboxShadowMass[];
  readonly emissive?: {
    readonly color: string;
    readonly intensity: number;
  };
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
  readonly lighting?: GrayboxLightingMaterial;
  readonly frame?: {
    readonly atlasId: string;
    readonly regionId: string;
  };
  /**
   * Optional per-pixel surface map for the shadow receiver pass: R = world
   * height over MAX_LIGHTING_HEIGHT_STEPS, G = 255 (the renderer
   * multiplies the owner tag in via tint), B = face orientation (0 flat,
   * 128 +x wall, 255 +y wall), A = silhouette. Falls back to the footprint
   * cuboid when absent.
   */
  readonly heightFrame?: {
    readonly atlasId: string;
    readonly regionId: string;
  };
  /**
   * Optional emissive mask drawn additively into the light map, so only the
   * lit openings glow. Falls back to a whole-silhouette glow when absent.
   */
  readonly emissiveFrame?: {
    readonly atlasId: string;
    readonly regionId: string;
  };
  /**
   * Multiplied into `frame` when it draws. Graybox markers declare one, because
   * a single near-white sprite stands in for every kind and the colour is what
   * tells them apart. Authored art declares none: it already carries its own
   * colour, and multiplying anything into it only takes colour away.
   */
  readonly tint?: string;
  readonly tags?: readonly string[];
}

export interface GrayboxChunk {
  readonly x: number;
  readonly y: number;
  readonly placements: readonly GrayboxPlacement[];
}

/**
 * Occluder-field resolution. Finer texels put the shadow edge closer to the
 * straight line it approximates, at the cost of traversal steps: the ray
 * budget is fixed, so raising this shortens how far a shadow can reach.
 */
export interface GrayboxShadowQuality {
  /** Field texels per world cell; 1 through 16. */
  readonly texelsPerCell: number;
  /**
   * How wide a shadow's penumbra grows per cell of distance from its caster.
   * 0 keeps edges hard; contact stays sharp at any setting.
   */
  readonly softness: number;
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
  readonly lighting: boolean;
  readonly lightVectors: boolean;
  /** Draws the occluder field as iso quads at the height each patch casts from. */
  readonly occluders: boolean;
}

export interface GrayboxAmbientLight {
  readonly color: string;
  readonly intensity: number;
}

export interface GrayboxDynamicLight {
  readonly id: string;
  readonly kind: 'point' | 'spot' | 'directional';
  /** Ignored for directional lights, which have no falloff or origin. */
  readonly position: WorldPoint;
  readonly color: string;
  readonly intensity: number;
  /** Ignored for directional lights. */
  readonly radiusCells: number;
  readonly castsShadows: boolean;
  /**
   * Spot: cone axis. Directional: ground-plane direction the light travels
   * (shadows extend this way). Required for both kinds.
   */
  readonly direction?: Readonly<{ x: number; y: number }>;
  readonly coneAngleDegrees?: number;
  /** Directional only: sun altitude above the horizon, 1-90 degrees. */
  readonly elevationDegrees?: number;
}

export interface GrayboxLightingState {
  readonly ambient: GrayboxAmbientLight;
  readonly lights: readonly GrayboxDynamicLight[];
  readonly quantizationBands: number;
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
  readonly activeLights: number;
  readonly shadowCastingLights: number;
  readonly shadowCasters: number;
  /** Occluder-field resolution actually in use, after the texture cap. */
  readonly shadowTexelsPerCell: number;
  /** How far a shadow ray may travel at that resolution, in cells. */
  readonly shadowReachCells: number;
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
  lighting: false,
  lightVectors: false,
  occluders: false,
};

export const DEFAULT_GRAYBOX_LIGHTING: GrayboxLightingState = {
  ambient: { color: '#ffffff', intensity: 1 },
  lights: [],
  quantizationBands: 6,
};

export interface GrayboxHitTarget {
  readonly result: PickResult;
  readonly polygon: readonly Point2D[];
}
