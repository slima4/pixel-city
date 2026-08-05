export { artHeightSteps } from './art-geometry.js';
export { polygonIntersectsViewport } from './culling.js';
export {
  DAY_CYCLE_SUNRISE_HOUR,
  DAY_CYCLE_SUNSET_HOUR,
  type DayCycleSample,
  sampleDayCycle,
} from './day-cycle.js';
export { createDenseGrayboxFixture, type DenseFixtureOptions } from './dense-fixture.js';
export { type FootprintBounds, footprintBounds, footprintCentroid } from './footprint.js';
export type {
  GrayboxAmbientLight,
  GrayboxAssetKind,
  GrayboxChunk,
  GrayboxDebugOverlays,
  GrayboxDynamicLight,
  GrayboxFootprintCell,
  GrayboxHitTarget,
  GrayboxLightEmitter,
  GrayboxLightingMaterial,
  GrayboxLightingState,
  GrayboxPixelPoint,
  GrayboxPixelRectangle,
  GrayboxPixelSize,
  GrayboxPlacement,
  GrayboxRenderLayer,
  GrayboxRenderPart,
  GrayboxRenderStats,
  GrayboxShadowMass,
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
  type GrayboxLightInfluence,
  type GrayboxPlacementInspection,
  placementLightInfluences,
} from './inspection.js';
export {
  DEFAULT_SHADOW_SHADER,
  SHADOW_SHADER_IDS,
  SHADOW_SHADERS,
  type ShadowShaderId,
} from './light-apply-filter.js';
export { emitterLights, withinLightBudget } from './light-emitters.js';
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
export { createOcclusionGrayboxFixture } from './occlusion-fixture.js';
export { cuboidSilhouette, pointInPolygon } from './picking.js';
export { compareRenderOrder } from './render-order.js';
export {
  type OccluderStamp,
  occluderStamps,
  placementOccluderStamps,
  stampIntersectsBounds,
} from './shadow-masses.js';
