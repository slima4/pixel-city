export { artHeightSteps } from './art-geometry.js';
export { polygonIntersectsViewport } from './culling.js';
export {
  DAY_CYCLE_SUNRISE_HOUR,
  DAY_CYCLE_SUNSET_HOUR,
  type DayCycleSample,
  sampleDayCycle,
} from './day-cycle.js';
export { createDenseGrayboxFixture, type DenseFixtureOptions } from './dense-fixture.js';
export type {
  GrayboxAmbientLight,
  GrayboxAssetKind,
  GrayboxChunk,
  GrayboxDebugOverlays,
  GrayboxDynamicLight,
  GrayboxFootprintCell,
  GrayboxHitTarget,
  GrayboxLightingMaterial,
  GrayboxLightingState,
  GrayboxPixelPoint,
  GrayboxPixelRectangle,
  GrayboxPixelSize,
  GrayboxPlacement,
  GrayboxRenderLayer,
  GrayboxRenderPart,
  GrayboxRenderStats,
  GrayboxShadowHeightGrid,
  GrayboxShadowQuality,
  GrayboxTextureAtlas,
  GrayboxTextureBundle,
  GrayboxTextureRegion,
  PickResult,
} from './graybox-contracts.js';
export { DEFAULT_GRAYBOX_DEBUG_OVERLAYS, DEFAULT_GRAYBOX_LIGHTING } from './graybox-contracts.js';
export {
  createGrayboxRenderer,
  type GrayboxRenderer,
} from './graybox-renderer.js';
export {
  emissiveDayNightFactor,
  encodeHeightColor,
  encodeSurfaceColor,
  type LightingSurfaceFace,
  lightWorldPolygon,
  MAX_LIGHTING_HEIGHT_STEPS,
  MAX_SHADOW_CASTING_LIGHTS,
  MAX_VISIBLE_LIGHTS,
  validateLightingState,
} from './lighting.js';
export {
  createLightingFixtureState,
  createLightingGrayboxFixture,
  type LightingFixtureOptions,
  type LightingFixtureTime,
} from './lighting-fixture.js';
export {
  MAX_SHADOW_GRID_SAMPLES_PER_CELL,
  type OccluderStamp,
  occluderStamps,
} from './occluder-grid.js';
export { createOcclusionGrayboxFixture } from './occlusion-fixture.js';
export { cuboidSilhouette, pointInPolygon } from './picking.js';
export { createPixelArtLightingFixture } from './pixel-art-fixture.js';
export { compareRenderOrder } from './render-order.js';
