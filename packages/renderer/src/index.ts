export { polygonIntersectsViewport } from './culling.js';
export { createDenseGrayboxFixture, type DenseFixtureOptions } from './dense-fixture.js';
export type {
  GrayboxAssetKind,
  GrayboxChunk,
  GrayboxDebugOverlays,
  GrayboxFootprintCell,
  GrayboxHitTarget,
  GrayboxPixelPoint,
  GrayboxPixelRectangle,
  GrayboxPixelSize,
  GrayboxPlacement,
  GrayboxRenderLayer,
  GrayboxRenderStats,
  PickResult,
} from './graybox-contracts.js';
export { DEFAULT_GRAYBOX_DEBUG_OVERLAYS } from './graybox-contracts.js';
export {
  createGrayboxRenderer,
  type GrayboxRenderer,
} from './graybox-renderer.js';
export { cuboidSilhouette, pointInPolygon } from './picking.js';
export { compareRenderOrder } from './render-order.js';
