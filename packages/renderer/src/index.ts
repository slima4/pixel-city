export { createDenseGrayboxFixture, type DenseFixtureOptions } from './dense-fixture.js';
export type {
  GrayboxAssetKind,
  GrayboxChunk,
  GrayboxFootprintCell,
  GrayboxHitTarget,
  GrayboxPlacement,
  GrayboxRenderLayer,
  PickResult,
} from './graybox-contracts.js';
export {
  createGrayboxRenderer,
  type GrayboxRenderer,
} from './graybox-renderer.js';
export { cuboidSilhouette, pointInPolygon } from './picking.js';
export { compareRenderOrder } from './render-order.js';
