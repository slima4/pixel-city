import {
  type CameraState,
  createIsometricProjection,
  type Point2D,
  type ViewportSize,
  WORLD_CHUNK_SIZE_CELLS,
  WORLD_PROJECTION_CONFIG,
  type WorldPoint,
  worldToViewport,
} from '@pixel-city/domain';
import {
  Application,
  Assets,
  Container,
  Graphics,
  Rectangle,
  RenderTexture,
  Sprite,
  Texture,
  TextureStyle,
} from 'pixi.js';
import { artHeightSteps } from './art-geometry.js';
import {
  type ArtExtent,
  artExtent,
  chunkIntersectsViewport,
  EMPTY_ART_EXTENT,
  polygonIntersectsViewport,
} from './culling.js';
import type {
  GrayboxAssetKind,
  GrayboxChunk,
  GrayboxDebugOverlays,
  GrayboxDynamicLight,
  GrayboxFootprintCell,
  GrayboxHitTarget,
  GrayboxLightingState,
  GrayboxPlacement,
  GrayboxRenderLayer,
  GrayboxRenderPart,
  GrayboxRenderStats,
  GrayboxTextureAtlas,
  GrayboxTextureBundle,
  PickResult,
} from './graybox-contracts.js';
import { DEFAULT_GRAYBOX_DEBUG_OVERLAYS, DEFAULT_GRAYBOX_LIGHTING } from './graybox-contracts.js';
import {
  convexHull,
  emissiveDayNightFactor,
  encodeCeilingColor,
  encodeSurfaceColor,
  lightWorldPolygon,
  MAX_LIGHTING_HEIGHT_STEPS,
  shadowProjection,
  shadowSlicePoints,
  shadowWorldPoints,
  validateLightingState,
} from './lighting.js';
import {
  createLightingCompositeFilter,
  type LightingCompositeFilter,
  setLightingCompositeViewport,
} from './lighting-composite-filter.js';
import { cuboidSilhouette, pointInPolygon } from './picking.js';
import { compareRenderOrder, type GrayboxRenderOrderItem } from './render-order.js';
import {
  createShadowApplyFilter,
  type ShadowApplyFilter,
  setShadowApplyFaceShading,
  setShadowApplyMapSize,
} from './shadow-apply-filter.js';

export interface GrayboxRenderer {
  readonly canvas: HTMLCanvasElement;
  readonly stats: GrayboxRenderStats;
  readonly viewport: ViewportSize;
  clientToViewport(clientX: number, clientY: number): Point2D;
  onViewportResize(listener: (viewport: Readonly<ViewportSize>) => void): () => void;
  onStatsChange(listener: (stats: Readonly<GrayboxRenderStats>) => void): () => void;
  pick(point: Readonly<Point2D>): PickResult | undefined;
  setCamera(camera: Readonly<CameraState>): void;
  setChunks(chunks: readonly GrayboxChunk[]): void;
  setDebugOverlays(overlays: Readonly<GrayboxDebugOverlays>): void;
  setLighting(lighting: Readonly<GrayboxLightingState>): void;
  setSelectedPlacement(id: string | undefined): void;
  synchronizeTextureBundles(bundles: readonly GrayboxTextureBundle[]): Promise<boolean>;
}

const projection = createIsometricProjection(WORLD_PROJECTION_CONFIG);
const visibleChunkRadius = 2;
const cullingPaddingPixels = 64;

// Portion of the sun's light a wall loses when it faces away from the sun.
const faceShadingStrength = 0.35;

// Layers that read as flat surfaces: they stay at ground height in the
// shadow-receiver height map so shadows can fall across them.
const heightlessRenderLayers: ReadonlySet<GrayboxRenderLayer> = new Set([
  'ground',
  'ground_detail',
  'infrastructure',
  'annotation',
  'effect',
]);

type CellCorners = readonly [Point2D, Point2D, Point2D, Point2D];

interface PlaceholderStyle {
  readonly color: string;
  readonly heightSteps: number;
}

interface PlacementGeometry {
  readonly placement: GrayboxPlacement;
  readonly style: PlaceholderStyle;
  readonly base: CellCorners;
  readonly top: CellCorners;
  readonly polygon: readonly Point2D[];
  readonly visualBounds: ScreenRectangle;
  readonly origin: Point2D;
  readonly blockOrigin: WorldPoint;
  readonly bounds: FootprintBounds;
}

/**
 * Everything a redraw derives from the camera, chunks, textures, overlays,
 * and selection. Lighting changes reuse it verbatim, so a moving sun runs the
 * light-map passes without rebuilding sprites, hulls, or hit targets.
 */
interface SceneFrame {
  readonly placements: readonly PlacementGeometry[];
  readonly orderedGeometries: readonly PlacementGeometry[];
  readonly emissiveGeometries: readonly PlacementGeometry[];
  readonly placementOwnerIds: ReadonlyMap<string, number>;
  readonly hitTargets: readonly GrayboxHitTarget[];
  readonly sourcePlacements: number;
  readonly texturedPlacements: number;
  readonly fallbackPlacements: number;
}

interface NormalizedRenderPart {
  readonly partId: string;
  readonly frame:
    | {
        readonly atlasId: string;
        readonly regionId: string;
      }
    | undefined;
  readonly logicalSize: GrayboxRenderPart['logicalSize'];
  readonly anchor: GrayboxRenderPart['anchor'];
  readonly visualBounds: GrayboxRenderPart['visualBounds'];
  readonly sortOffset: WorldPoint;
  readonly renderLayer: GrayboxRenderLayer;
  readonly sortBias: number;
}

interface RenderEntry {
  readonly key: string;
  readonly geometry: PlacementGeometry;
  readonly part: NormalizedRenderPart;
  readonly order: GrayboxRenderOrderItem;
}

interface ScreenRectangle {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

interface LoadedTextureAtlas {
  readonly descriptor: GrayboxTextureAtlas;
  readonly sourceTexture: Texture;
  readonly regions: ReadonlyMap<string, Texture>;
}

interface LoadedTextureBundle {
  readonly descriptor: GrayboxTextureBundle;
  readonly atlases: readonly LoadedTextureAtlas[];
}

function addWorldLine(
  graphics: Graphics,
  from: Readonly<WorldPoint>,
  to: Readonly<WorldPoint>,
  camera: Readonly<CameraState>,
  viewport: Readonly<ViewportSize>,
): void {
  const start = worldToViewport(from, camera, viewport, projection);
  const end = worldToViewport(to, camera, viewport, projection);
  graphics.moveTo(start.x, start.y).lineTo(end.x, end.y);
}

function polygonPoints(points: readonly Readonly<Point2D>[]): number[] {
  return points.flatMap(({ x, y }) => [x, y]);
}

function hexColorToRgb(color: string): readonly [number, number, number] {
  return [
    Number.parseInt(color.slice(1, 3), 16) / 255,
    Number.parseInt(color.slice(3, 5), 16) / 255,
    Number.parseInt(color.slice(5, 7), 16) / 255,
  ];
}

function footprintCentroid(placement: Readonly<GrayboxPlacement>): Point2D {
  if (placement.footprint.length === 0) {
    return { x: placement.position.x + 0.5, y: placement.position.y + 0.5 };
  }
  const total = placement.footprint.reduce(
    (sum, cell) => ({ x: sum.x + cell.x + 0.5, y: sum.y + cell.y + 0.5 }),
    { x: 0, y: 0 },
  );
  return {
    x: placement.position.x + total.x / placement.footprint.length,
    y: placement.position.y + total.y / placement.footprint.length,
  };
}

function blockCorners(
  origin: Readonly<WorldPoint>,
  widthCells: number,
  heightCells: number,
  camera: Readonly<CameraState>,
  viewport: Readonly<ViewportSize>,
): CellCorners {
  return [
    worldToViewport(origin, camera, viewport, projection),
    worldToViewport({ ...origin, x: origin.x + widthCells }, camera, viewport, projection),
    worldToViewport(
      { ...origin, x: origin.x + widthCells, y: origin.y + heightCells },
      camera,
      viewport,
      projection,
    ),
    worldToViewport({ ...origin, y: origin.y + heightCells }, camera, viewport, projection),
  ];
}

function cellCorners(
  origin: Readonly<WorldPoint>,
  camera: Readonly<CameraState>,
  viewport: Readonly<ViewportSize>,
): CellCorners {
  return blockCorners(origin, 1, 1, camera, viewport);
}

interface FootprintBounds {
  readonly minX: number;
  readonly minY: number;
  readonly widthCells: number;
  readonly heightCells: number;
}

function footprintBounds(footprint: readonly GrayboxFootprintCell[]): FootprintBounds {
  if (footprint.length === 0) {
    return { minX: 0, minY: 0, widthCells: 1, heightCells: 1 };
  }
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const cell of footprint) {
    minX = Math.min(minX, cell.x);
    minY = Math.min(minY, cell.y);
    maxX = Math.max(maxX, cell.x);
    maxY = Math.max(maxY, cell.y);
  }
  return { minX, minY, widthCells: maxX - minX + 1, heightCells: maxY - minY + 1 };
}

function groundCirclePolygon(
  center: Readonly<WorldPoint>,
  radiusCells: number,
  camera: Readonly<CameraState>,
  viewport: Readonly<ViewportSize>,
  segments = 16,
): readonly Point2D[] {
  return Array.from({ length: segments }, (_, index) => {
    const angle = (index / segments) * Math.PI * 2;
    return worldToViewport(
      {
        x: center.x + Math.cos(angle) * radiusCells,
        y: center.y + Math.sin(angle) * radiusCells,
        z: center.z,
      },
      camera,
      viewport,
      projection,
    );
  });
}

function placeholderStyle(
  kind: GrayboxAssetKind,
  tags: readonly string[] | undefined,
): PlaceholderStyle {
  if (tags?.includes('building') === true) {
    return { color: '#d46b55', heightSteps: 8 };
  }
  if (tags?.includes('vegetation') === true) {
    return { color: '#70a66b', heightSteps: 5 };
  }
  if (tags?.includes('vehicle') === true) {
    return { color: '#e0b94f', heightSteps: 2 };
  }
  if (tags?.includes('actor') === true) {
    return { color: '#b889d6', heightSteps: 3 };
  }
  switch (kind) {
    case 'building':
      return { color: '#d46b55', heightSteps: 8 };
    case 'vegetation':
      return { color: '#70a66b', heightSteps: 5 };
    case 'vehicle':
      return { color: '#e0b94f', heightSteps: 2 };
    case 'actor':
      return { color: '#b889d6', heightSteps: 3 };
    default:
      return { color: '#6ca8c7', heightSteps: 2 };
  }
}

function renderLayerColor(layer: GrayboxRenderLayer): string {
  switch (layer) {
    case 'ground':
    case 'ground_detail':
      return '#8fa7a5';
    case 'infrastructure':
      return '#6ca8c7';
    case 'ground_prop':
      return '#70a66b';
    case 'structure':
      return '#d46b55';
    case 'vehicle':
      return '#e0b94f';
    case 'actor':
      return '#b889d6';
    case 'overhead':
      return '#51d6c2';
    case 'effect':
      return '#f29f67';
    case 'annotation':
      return '#f6d98d';
  }
}

function chunkArtExtent(placements: readonly GrayboxPlacement[]): ArtExtent {
  let cuboidTopPixels = 0;
  const sources: (GrayboxPlacement | GrayboxRenderPart)[] = [];
  for (const placement of placements) {
    // Untextured placements draw as cuboid placeholders, which rise above the
    // ground square even when their art box does not.
    cuboidTopPixels = Math.max(
      cuboidTopPixels,
      placeholderStyle(placement.kind, placement.tags).heightSteps *
        WORLD_PROJECTION_CONFIG.elevationStepPixels,
    );
    sources.push(placement, ...(placement.renderParts ?? []));
  }
  return artExtent(sources, { ...EMPTY_ART_EXTENT, topPixels: cuboidTopPixels });
}

function screenBounds(
  logicalSize: Readonly<GrayboxRenderPart['logicalSize']>,
  anchor: Readonly<GrayboxRenderPart['anchor']>,
  visualBounds: Readonly<GrayboxRenderPart['visualBounds']>,
  origin: Readonly<Point2D>,
  zoom: number,
): ScreenRectangle {
  const bounds = visualBounds ?? { x: 0, y: 0, ...logicalSize };
  return {
    x: origin.x + (bounds.x - anchor.x) * zoom,
    y: origin.y + (bounds.y - anchor.y) * zoom,
    width: bounds.width * zoom,
    height: bounds.height * zoom,
  };
}

function rectangleCorners(rectangle: Readonly<ScreenRectangle>): readonly Point2D[] {
  return [
    { x: rectangle.x, y: rectangle.y },
    { x: rectangle.x + rectangle.width, y: rectangle.y },
    { x: rectangle.x + rectangle.width, y: rectangle.y + rectangle.height },
    { x: rectangle.x, y: rectangle.y + rectangle.height },
  ];
}

class PixiGrayboxRenderer implements GrayboxRenderer {
  readonly #app: Application;
  readonly #scene = new Container();
  readonly #sceneFilterArea = new Rectangle(0, 0, 1, 1);
  readonly #loadedAreas = new Graphics();
  readonly #fineGrid = new Graphics();
  readonly #chunkGrid = new Graphics();
  readonly #contactShadows = new Graphics();
  readonly #content = new Container();
  readonly #lightMapTexture = RenderTexture.create({ width: 1, height: 1, resolution: 1 });
  readonly #lightScratchTexture = RenderTexture.create({ width: 1, height: 1, resolution: 1 });
  readonly #lightShadowMaskTexture = RenderTexture.create({ width: 1, height: 1, resolution: 1 });
  readonly #heightMapTexture = RenderTexture.create({ width: 1, height: 1, resolution: 1 });
  readonly #heightMapRoot = new Container();
  readonly #heightGraphicsPool = new Map<string, Graphics>();
  readonly #heightSpritePool = new Map<string, Sprite>();
  readonly #emissiveSpritePool = new Map<string, Sprite>();
  #heightMapKey: string | undefined;
  #chunkRevision = 0;
  readonly #lightMapRoot = new Container();
  readonly #lightMapBase = new Graphics();
  readonly #lightMapAdditive = new Graphics();
  readonly #lightScratchRoot = new Container();
  readonly #lightScratchLight = new Graphics();
  readonly #lightShadowCeiling = new Graphics();
  readonly #lightScratchBlit = new Container();
  readonly #lightShadowMaskRoot = new Container();
  readonly #compositeFilter: LightingCompositeFilter;
  readonly #shadowApplyFilter: ShadowApplyFilter;
  readonly #debug = new Graphics();
  readonly #lightDebug = new Graphics();
  readonly #selection = new Graphics();
  readonly #focusCell = new Graphics();
  readonly #resizeListeners = new Set<(viewport: Readonly<ViewportSize>) => void>();
  readonly #statsListeners = new Set<(stats: Readonly<GrayboxRenderStats>) => void>();
  readonly #textureBundles = new Map<string, LoadedTextureBundle>();
  readonly #textureInFlight = new Map<string, Promise<void>>();
  readonly #sprites = new Map<string, Sprite>();
  readonly #fallbacks = new Map<string, Graphics>();
  #camera: Readonly<CameraState>;
  #chunks: readonly GrayboxChunk[] = [];
  readonly #chunkExtents = new Map<string, ArtExtent>();
  #sceneFrame: SceneFrame | undefined;
  #sceneKey: string | undefined;
  #hitTargets: readonly GrayboxHitTarget[] = [];
  #selectedPlacementId: string | undefined;
  #debugOverlays: Readonly<GrayboxDebugOverlays> = DEFAULT_GRAYBOX_DEBUG_OVERLAYS;
  #lighting: Readonly<GrayboxLightingState> = DEFAULT_GRAYBOX_LIGHTING;
  #stats: GrayboxRenderStats = {
    sourcePlacements: 0,
    visiblePlacements: 0,
    culledPlacements: 0,
    redrawDurationMs: 0,
    texturedPlacements: 0,
    fallbackPlacements: 0,
    textureBundles: 0,
    textureAtlases: 0,
    estimatedTextureBytes: 0,
    activeLights: 0,
    shadowCastingLights: 0,
    shadowPolygons: 0,
  };
  #textureRevision = 0;
  #desiredTextureBundleIds = new Set<string>();
  #textureSynchronization: Promise<void> = Promise.resolve();

  constructor(app: Application, camera: Readonly<CameraState>) {
    this.#app = app;
    this.#camera = camera;
    this.#scene.addChild(
      this.#loadedAreas,
      this.#fineGrid,
      this.#chunkGrid,
      this.#contactShadows,
      this.#content,
    );
    this.#contactShadows.blendMode = 'multiply';
    this.#app.stage.addChild(
      this.#scene,
      this.#debug,
      this.#lightDebug,
      this.#selection,
      this.#focusCell,
    );

    // Offscreen light-map scenes; rendered manually into the light-map textures.
    this.#lightMapAdditive.blendMode = 'add';
    this.#lightMapRoot.addChild(this.#lightMapBase, this.#lightMapAdditive);
    this.#lightScratchLight.blendMode = 'add';
    this.#lightScratchRoot.addChild(this.#lightScratchLight);
    // Shadow hulls render into their own ceiling texture (alpha masks are
    // filter-based, so they only work under a normal render), then the blit
    // filter attenuates the scratch light per pixel wherever the shadow
    // ceiling rises above the visible surface height.
    const scratchSprite = new Sprite(this.#lightScratchTexture);
    this.#shadowApplyFilter = createShadowApplyFilter(
      this.#lightShadowMaskTexture.source,
      this.#heightMapTexture.source,
      0.85,
      MAX_LIGHTING_HEIGHT_STEPS,
    );
    scratchSprite.filters = [this.#shadowApplyFilter];
    this.#lightScratchBlit.addChild(scratchSprite);
    this.#lightShadowMaskRoot.addChild(this.#lightShadowCeiling);
    this.#compositeFilter = createLightingCompositeFilter(this.#lightMapTexture.source);

    this.#app.renderer.on('resize', () => {
      this.#redraw();
      for (const listener of this.#resizeListeners) {
        listener(this.viewport);
      }
    });
    this.#redraw();
  }

  get canvas(): HTMLCanvasElement {
    return this.#app.canvas;
  }

  get stats(): GrayboxRenderStats {
    return this.#stats;
  }

  get viewport(): ViewportSize {
    return { width: this.#app.screen.width, height: this.#app.screen.height };
  }

  clientToViewport(clientX: number, clientY: number): Point2D {
    const bounds = this.canvas.getBoundingClientRect();

    return {
      x: ((clientX - bounds.left) / bounds.width) * this.#app.screen.width,
      y: ((clientY - bounds.top) / bounds.height) * this.#app.screen.height,
    };
  }

  onViewportResize(listener: (viewport: Readonly<ViewportSize>) => void): () => void {
    this.#resizeListeners.add(listener);
    return () => this.#resizeListeners.delete(listener);
  }

  onStatsChange(listener: (stats: Readonly<GrayboxRenderStats>) => void): () => void {
    this.#statsListeners.add(listener);
    listener(this.#stats);
    return () => this.#statsListeners.delete(listener);
  }

  pick(point: Readonly<Point2D>): PickResult | undefined {
    for (const target of this.#hitTargets.toReversed()) {
      if (pointInPolygon(point, target.polygon)) {
        return target.result;
      }
    }
    return undefined;
  }

  setCamera(camera: Readonly<CameraState>): void {
    this.#camera = camera;
    this.#redraw();
  }

  setChunks(chunks: readonly GrayboxChunk[]): void {
    this.#chunks = chunks;
    this.#chunkRevision += 1;
    this.#chunkExtents.clear();
    for (const chunk of chunks) {
      this.#chunkExtents.set(`${chunk.x}:${chunk.y}`, chunkArtExtent(chunk.placements));
    }
    this.#redraw();
  }

  setDebugOverlays(overlays: Readonly<GrayboxDebugOverlays>): void {
    this.#debugOverlays = { ...overlays };
    this.#redraw();
  }

  setLighting(lighting: Readonly<GrayboxLightingState>): void {
    validateLightingState(lighting);
    this.#lighting = {
      ambient: { ...lighting.ambient },
      lights: lighting.lights.map((light) => ({
        ...light,
        position: { ...light.position },
        ...(light.direction === undefined ? {} : { direction: { ...light.direction } }),
      })),
      quantizationBands: lighting.quantizationBands,
    };
    this.#redraw();
  }

  setSelectedPlacement(id: string | undefined): void {
    this.#selectedPlacementId = id;
    this.#redraw();
  }

  async synchronizeTextureBundles(bundles: readonly GrayboxTextureBundle[]): Promise<boolean> {
    const revision = ++this.#textureRevision;
    this.#desiredTextureBundleIds = new Set(bundles.map(({ bundleId }) => bundleId));
    let synchronized = false;
    const operation = this.#textureSynchronization.then(async () => {
      if (revision === this.#textureRevision) {
        await Promise.all(bundles.map((bundle) => this.#ensureTextureBundle(bundle)));
      }
      if (revision === this.#textureRevision) {
        await this.#releaseUndesiredTextureBundles();
        this.#redraw();
        synchronized = true;
      }
    });
    this.#textureSynchronization = operation.catch(() => undefined);
    await operation;
    return synchronized;
  }

  async #ensureTextureBundle(bundle: Readonly<GrayboxTextureBundle>): Promise<void> {
    if (this.#textureBundles.has(bundle.bundleId)) {
      return;
    }
    const existing = this.#textureInFlight.get(bundle.bundleId);
    if (existing !== undefined) {
      return existing;
    }

    const task = this.#loadTextureBundle(bundle).finally(() =>
      this.#textureInFlight.delete(bundle.bundleId),
    );
    this.#textureInFlight.set(bundle.bundleId, task);
    return task;
  }

  async #loadTextureBundle(bundle: Readonly<GrayboxTextureBundle>): Promise<void> {
    const atlases: LoadedTextureAtlas[] = [];
    try {
      for (const atlas of bundle.atlases) {
        const sourceTexture = await Assets.load<Texture>(atlas.imageUrl);
        if (
          sourceTexture.width !== atlas.size.width ||
          sourceTexture.height !== atlas.size.height
        ) {
          throw new Error(
            `Texture atlas ${atlas.atlasId} loaded as ${sourceTexture.width}×${sourceTexture.height}, expected ${atlas.size.width}×${atlas.size.height}.`,
          );
        }
        const regions = new Map<string, Texture>();
        for (const [regionId, region] of Object.entries(atlas.regions)) {
          regions.set(
            regionId,
            new Texture({
              source: sourceTexture.source,
              label: `${atlas.atlasId}:${regionId}`,
              frame: new Rectangle(
                region.atlasPosition.x,
                region.atlasPosition.y,
                region.packedSize.width,
                region.packedSize.height,
              ),
              orig: new Rectangle(0, 0, region.logicalSize.width, region.logicalSize.height),
              trim: new Rectangle(
                region.sourceOffset.x,
                region.sourceOffset.y,
                region.packedSize.width,
                region.packedSize.height,
              ),
            }),
          );
        }
        atlases.push({ descriptor: atlas, sourceTexture, regions });
      }
      this.#textureBundles.set(bundle.bundleId, { descriptor: bundle, atlases });
    } catch (error: unknown) {
      await this.#destroyTextureAtlases(atlases);
      throw error;
    }
  }

  async #releaseUndesiredTextureBundles(): Promise<void> {
    const releases: Promise<void>[] = [];
    for (const [bundleId, bundle] of this.#textureBundles) {
      if (this.#desiredTextureBundleIds.has(bundleId)) {
        continue;
      }
      this.#textureBundles.delete(bundleId);
      releases.push(this.#destroyTextureAtlases(bundle.atlases));
    }
    await Promise.all(releases);
  }

  async #destroyTextureAtlases(atlases: readonly LoadedTextureAtlas[]): Promise<void> {
    for (const atlas of atlases) {
      for (const texture of atlas.regions.values()) {
        texture.destroy(false);
      }
      await Assets.unload(atlas.descriptor.imageUrl);
    }
  }

  #textureRegion(
    frame: Readonly<{ atlasId: string; regionId: string }>,
  ): { readonly texture: Texture; readonly pixelRatio: number } | undefined {
    for (const bundle of this.#textureBundles.values()) {
      const atlas = bundle.atlases.find(({ descriptor }) => descriptor.atlasId === frame.atlasId);
      const texture = atlas?.regions.get(frame.regionId);
      if (atlas !== undefined && texture !== undefined) {
        return { texture, pixelRatio: atlas.descriptor.pixelRatio };
      }
    }
    return undefined;
  }

  // Everything the scene pass reads. A key match means only the lighting
  // state moved, so the cached scene frame still describes the screen.
  #sceneCacheKey(viewport: Readonly<ViewportSize>): string {
    const overlays = this.#debugOverlays;
    const overlayFlags = [
      overlays.coordinates,
      overlays.chunks,
      overlays.anchors,
      overlays.footprints,
      overlays.bounds,
      overlays.sortOrder,
      overlays.lighting,
      overlays.lightVectors,
    ]
      .map((enabled) => (enabled ? '1' : '0'))
      .join('');

    return [
      this.#camera.target.x,
      this.#camera.target.y,
      this.#camera.target.z,
      this.#camera.zoom,
      this.#chunkRevision,
      this.#textureRevision,
      viewport.width,
      viewport.height,
      this.#selectedPlacementId ?? '',
      overlayFlags,
    ].join(':');
  }

  #redraw(): void {
    const redrawStarted = performance.now();
    const viewport = this.viewport;
    const sceneKey = this.#sceneCacheKey(viewport);
    let frame = this.#sceneFrame;
    if (frame === undefined || sceneKey !== this.#sceneKey) {
      frame = this.#rebuildScene(viewport);
      this.#sceneKey = sceneKey;
      this.#sceneFrame = frame;
      this.#hitTargets = frame.hitTargets;
    }
    const lighting = this.#renderLighting(frame, viewport);

    this.#app.renderer.render(this.#app.stage);
    const textureAtlases = [...this.#textureBundles.values()].reduce(
      (count, bundle) => count + bundle.atlases.length,
      0,
    );
    const estimatedTextureBytes = [...this.#textureBundles.values()].reduce(
      (bundleTotal, bundle) =>
        bundleTotal +
        bundle.atlases.reduce(
          (atlasTotal, atlas) =>
            atlasTotal + atlas.descriptor.size.width * atlas.descriptor.size.height * 4,
          0,
        ),
      0,
    );
    this.#stats = {
      sourcePlacements: frame.sourcePlacements,
      visiblePlacements: frame.placements.length,
      culledPlacements: frame.sourcePlacements - frame.placements.length,
      redrawDurationMs: performance.now() - redrawStarted,
      texturedPlacements: frame.texturedPlacements,
      fallbackPlacements: frame.fallbackPlacements,
      textureBundles: this.#textureBundles.size,
      textureAtlases,
      estimatedTextureBytes,
      activeLights: lighting.activeLights,
      shadowCastingLights: lighting.shadowCastingLights,
      shadowPolygons: lighting.shadowPolygons,
    };
    for (const listener of this.#statsListeners) {
      listener(this.#stats);
    }
  }

  #rebuildScene(viewport: Readonly<ViewportSize>): SceneFrame {
    const centerChunkX = Math.floor(this.#camera.target.x / WORLD_CHUNK_SIZE_CELLS);
    const centerChunkY = Math.floor(this.#camera.target.y / WORLD_CHUNK_SIZE_CELLS);
    const minimumX = (centerChunkX - visibleChunkRadius) * WORLD_CHUNK_SIZE_CELLS;
    const minimumY = (centerChunkY - visibleChunkRadius) * WORLD_CHUNK_SIZE_CELLS;
    const maximumX = (centerChunkX + visibleChunkRadius + 1) * WORLD_CHUNK_SIZE_CELLS;
    const maximumY = (centerChunkY + visibleChunkRadius + 1) * WORLD_CHUNK_SIZE_CELLS;

    this.#loadedAreas.clear();
    this.#fineGrid.clear();
    this.#chunkGrid.clear();
    this.#contactShadows.clear();
    this.#content.removeChildren();
    this.#debug.clear();
    this.#selection.clear();
    this.#focusCell.clear();

    for (const chunk of this.#debugOverlays.chunks ? this.#chunks : []) {
      const chunkOrigin = {
        x: chunk.x * WORLD_CHUNK_SIZE_CELLS,
        y: chunk.y * WORLD_CHUNK_SIZE_CELLS,
        z: 0,
      };
      const corners = [
        worldToViewport(chunkOrigin, this.#camera, viewport, projection),
        worldToViewport(
          { ...chunkOrigin, x: chunkOrigin.x + WORLD_CHUNK_SIZE_CELLS },
          this.#camera,
          viewport,
          projection,
        ),
        worldToViewport(
          {
            ...chunkOrigin,
            x: chunkOrigin.x + WORLD_CHUNK_SIZE_CELLS,
            y: chunkOrigin.y + WORLD_CHUNK_SIZE_CELLS,
          },
          this.#camera,
          viewport,
          projection,
        ),
        worldToViewport(
          { ...chunkOrigin, y: chunkOrigin.y + WORLD_CHUNK_SIZE_CELLS },
          this.#camera,
          viewport,
          projection,
        ),
      ];
      const color = (chunk.x + chunk.y) % 2 === 0 ? '#17313a' : '#1b3740';

      this.#loadedAreas.poly(polygonPoints(corners)).fill({ color, alpha: 0.7 });
    }

    for (let x = minimumX; x <= maximumX; x += 1) {
      const isChunkBoundary = x % WORLD_CHUNK_SIZE_CELLS === 0;
      const target = isChunkBoundary ? this.#chunkGrid : this.#fineGrid;
      if (
        (isChunkBoundary && !this.#debugOverlays.chunks) ||
        (!isChunkBoundary && !this.#debugOverlays.coordinates)
      ) {
        continue;
      }
      addWorldLine(
        target,
        { x, y: minimumY, z: 0 },
        { x, y: maximumY, z: 0 },
        this.#camera,
        viewport,
      );
    }

    for (let y = minimumY; y <= maximumY; y += 1) {
      const isChunkBoundary = y % WORLD_CHUNK_SIZE_CELLS === 0;
      const target = isChunkBoundary ? this.#chunkGrid : this.#fineGrid;
      if (
        (isChunkBoundary && !this.#debugOverlays.chunks) ||
        (!isChunkBoundary && !this.#debugOverlays.coordinates)
      ) {
        continue;
      }
      addWorldLine(
        target,
        { x: minimumX, y, z: 0 },
        { x: maximumX, y, z: 0 },
        this.#camera,
        viewport,
      );
    }

    this.#fineGrid.stroke({ color: '#29434d', alpha: 0.48, width: 1 });
    this.#chunkGrid.stroke({ color: '#51d6c2', alpha: 0.9, width: 2 });

    // Chunk-level pre-cull first: off-screen chunks never reach the per
    // placement projection, so pan cost tracks the chunks on screen instead
    // of every placement the world streams in.
    const sourcePlacementCount = this.#chunks.reduce(
      (total, { placements: chunkPlacements }) => total + chunkPlacements.length,
      0,
    );
    const visiblePlacements = this.#chunks
      .filter((chunk) =>
        chunkIntersectsViewport(
          blockCorners(
            { x: chunk.x * WORLD_CHUNK_SIZE_CELLS, y: chunk.y * WORLD_CHUNK_SIZE_CELLS, z: 0 },
            WORLD_CHUNK_SIZE_CELLS,
            WORLD_CHUNK_SIZE_CELLS,
            this.#camera,
            viewport,
          ),
          this.#chunkExtents.get(`${chunk.x}:${chunk.y}`) ?? EMPTY_ART_EXTENT,
          this.#camera.zoom,
          viewport,
          cullingPaddingPixels,
        ),
      )
      .flatMap(({ placements: chunkPlacements }) => chunkPlacements);
    const placements = visiblePlacements
      .map((placement): PlacementGeometry => {
        const fallbackStyle = placeholderStyle(placement.kind, placement.tags);
        const bounds = footprintBounds(placement.footprint);
        const style =
          placement.frame === undefined
            ? fallbackStyle
            : { ...fallbackStyle, heightSteps: artHeightSteps(placement.anchor) };
        const blockOrigin = {
          x: placement.position.x + bounds.minX,
          y: placement.position.y + bounds.minY,
          z: placement.position.z,
        };
        const base = blockCorners(
          blockOrigin,
          bounds.widthCells,
          bounds.heightCells,
          this.#camera,
          viewport,
        );
        const origin = {
          x: (base[0].x + base[2].x) / 2,
          y: (base[0].y + base[2].y) / 2,
        };
        const top = blockCorners(
          { ...blockOrigin, z: blockOrigin.z + style.heightSteps },
          bounds.widthCells,
          bounds.heightCells,
          this.#camera,
          viewport,
        );
        return {
          placement,
          style,
          base,
          top,
          origin,
          blockOrigin,
          bounds,
          polygon: cuboidSilhouette(base, top),
          visualBounds: screenBounds(
            placement.logicalSize,
            placement.anchor,
            placement.visualBounds,
            origin,
            this.#camera.zoom,
          ),
        };
      })
      .filter(({ polygon, visualBounds }) =>
        polygonIntersectsViewport(
          [...polygon, ...rectangleCorners(visualBounds)],
          viewport,
          cullingPaddingPixels,
        ),
      );

    const hitTargets: GrayboxHitTarget[] = [];
    const activeSpriteIds = new Set<string>();
    const activeFallbackIds = new Set<string>();
    const texturedPlacementIds = new Set<string>();
    const fallbackPlacementIds = new Set<string>();
    const renderEntries = placements
      .flatMap((geometry): readonly RenderEntry[] => {
        const { placement } = geometry;
        const parts: readonly NormalizedRenderPart[] = placement.renderParts?.map((part) => ({
          ...part,
          visualBounds: part.visualBounds,
          renderLayer: part.renderLayer ?? placement.renderLayer,
          sortBias: placement.sortBias + (part.sortBias ?? 0),
        })) ?? [
          {
            partId: 'default',
            frame: placement.frame,
            logicalSize: placement.logicalSize,
            anchor: placement.anchor,
            visualBounds: placement.visualBounds,
            sortOffset: { x: 0, y: 0, z: 0 },
            renderLayer: placement.renderLayer,
            sortBias: placement.sortBias,
          },
        ];

        return parts.map((part) => ({
          key: `${placement.id}:${part.partId}`,
          geometry,
          part,
          order: {
            id: `${placement.id}:${part.partId}`,
            position: {
              x: placement.position.x + part.sortOffset.x,
              y: placement.position.y + part.sortOffset.y,
              z: placement.position.z + part.sortOffset.z,
            },
            renderLayer: part.renderLayer,
            sortBias: part.sortBias,
          },
        }));
      })
      .toSorted((left, right) => compareRenderOrder(left.order, right.order));
    const orderedGeometries = new Map<string, PlacementGeometry>();

    for (const { key, geometry, part } of renderEntries) {
      const { placement, style, base, top, polygon, origin } = geometry;
      const textureRegion = part.frame === undefined ? undefined : this.#textureRegion(part.frame);
      if (textureRegion === undefined) {
        fallbackPlacementIds.add(placement.id);
        activeFallbackIds.add(key);
        let fallback = this.#fallbacks.get(key);
        if (fallback === undefined) {
          fallback = new Graphics();
          this.#fallbacks.set(key, fallback);
        }
        fallback
          .clear()
          .poly(polygonPoints([base[1], base[2], top[2], top[1]]))
          .fill({ color: style.color, alpha: 0.58 })
          .poly(polygonPoints([base[2], base[3], top[3], top[2]]))
          .fill({ color: style.color, alpha: 0.76 })
          .poly(polygonPoints(top))
          .fill({ color: style.color, alpha: 1 })
          .stroke({ color: '#0b1216', alpha: 0.8, width: 1 });
        this.#content.addChild(fallback);
      } else {
        texturedPlacementIds.add(placement.id);
        activeSpriteIds.add(key);
        let sprite = this.#sprites.get(key);
        if (sprite === undefined) {
          sprite = new Sprite({ roundPixels: true });
          this.#sprites.set(key, sprite);
        }
        sprite.texture = textureRegion.texture;
        sprite.position.set(origin.x, origin.y);
        sprite.anchor.set(
          part.anchor.x / part.logicalSize.width,
          part.anchor.y / part.logicalSize.height,
        );
        sprite.scale.set(this.#camera.zoom / textureRegion.pixelRatio);
        sprite.tint = style.color;
        this.#content.addChild(sprite);
      }

      const partBounds = screenBounds(
        part.logicalSize,
        part.anchor,
        part.visualBounds,
        origin,
        this.#camera.zoom,
      );
      hitTargets.push({
        result: {
          id: placement.id,
          assetId: placement.assetId,
          kind: placement.kind,
          position: placement.position,
          renderLayer: placement.renderLayer,
          sortBias: placement.sortBias,
        },
        polygon:
          placement.renderParts === undefined || textureRegion === undefined
            ? polygon
            : rectangleCorners(partBounds),
      });

      orderedGeometries.delete(placement.id);
      orderedGeometries.set(placement.id, geometry);
    }

    for (const { placement, polygon, visualBounds, origin } of orderedGeometries.values()) {
      if (placement.id === this.#selectedPlacementId) {
        this.#selection
          .poly(polygonPoints(polygon))
          .fill({ color: '#f6c453', alpha: 0.14 })
          .stroke({ color: '#f6c453', alpha: 1, width: 3 });
      }

      if (this.#debugOverlays.anchors) {
        this.#debug
          .moveTo(origin.x - 5, origin.y)
          .lineTo(origin.x + 5, origin.y)
          .moveTo(origin.x, origin.y - 5)
          .lineTo(origin.x, origin.y + 5)
          .stroke({ color: '#f6c453', alpha: 1, width: 2 });
      }
      if (this.#debugOverlays.footprints) {
        for (const footprintCell of placement.footprint) {
          const corners = cellCorners(
            {
              x: placement.position.x + footprintCell.x,
              y: placement.position.y + footprintCell.y,
              z: placement.position.z,
            },
            this.#camera,
            viewport,
          );
          this.#debug
            .poly(polygonPoints(corners))
            .fill({ color: '#51d6c2', alpha: 0.12 })
            .stroke({ color: '#51d6c2', alpha: 0.95, width: 2 });
        }
      }
      if (this.#debugOverlays.bounds) {
        const frameX = origin.x - placement.anchor.x * this.#camera.zoom;
        const frameY = origin.y - placement.anchor.y * this.#camera.zoom;
        this.#debug
          .rect(visualBounds.x, visualBounds.y, visualBounds.width, visualBounds.height)
          .stroke({ color: '#f29f67', alpha: 0.95, width: 2 });
        if (placement.interactionBounds !== undefined) {
          this.#debug
            .rect(
              frameX + placement.interactionBounds.x * this.#camera.zoom,
              frameY + placement.interactionBounds.y * this.#camera.zoom,
              placement.interactionBounds.width * this.#camera.zoom,
              placement.interactionBounds.height * this.#camera.zoom,
            )
            .stroke({ color: '#b889d6', alpha: 0.9, width: 1 });
        }
      }
      if (this.#debugOverlays.sortOrder) {
        this.#debug
          .circle(origin.x, origin.y, 4)
          .fill({ color: renderLayerColor(placement.renderLayer), alpha: 1 })
          .moveTo(origin.x - 7, origin.y + 7)
          .lineTo(origin.x + 7 + placement.sortBias, origin.y + 7)
          .stroke({ color: '#edf5f2', alpha: 0.9, width: 1 });
      }
    }

    // Static contact shadow: grounds every solid caster regardless of the
    // dynamic lights, drawn beneath sprites so it never covers art.
    for (const { placement } of placements) {
      if (placement.lighting?.castsShadow !== true) {
        continue;
      }
      const centroid = footprintCentroid(placement);
      const center = { x: centroid.x, y: centroid.y, z: placement.position.z };
      const reach = placement.footprint.reduce(
        (max, cell) =>
          Math.max(
            max,
            Math.hypot(
              placement.position.x + cell.x + 0.5 - centroid.x,
              placement.position.y + cell.y + 0.5 - centroid.y,
            ),
          ),
        0,
      );
      const radius = reach + 0.9;
      this.#contactShadows
        .poly(polygonPoints(groundCirclePolygon(center, radius, this.#camera, viewport)))
        .fill({ color: '#101820', alpha: 0.12 })
        .poly(polygonPoints(groundCirclePolygon(center, radius * 0.62, this.#camera, viewport)))
        .fill({ color: '#101820', alpha: 0.16 });
    }

    for (const [renderPartId, sprite] of this.#sprites) {
      if (!activeSpriteIds.has(renderPartId)) {
        this.#sprites.delete(renderPartId);
        sprite.destroy(false);
      }
    }
    for (const [renderPartId, fallback] of this.#fallbacks) {
      if (!activeFallbackIds.has(renderPartId)) {
        this.#fallbacks.delete(renderPartId);
        fallback.destroy();
      }
    }

    if (this.#debugOverlays.coordinates) {
      const focusOrigin = {
        x: Math.floor(this.#camera.target.x),
        y: Math.floor(this.#camera.target.y),
        z: 0,
      };
      this.#focusCell
        .poly(polygonPoints(cellCorners(focusOrigin, this.#camera, viewport)))
        .fill({ color: '#f6c453', alpha: 0.3 })
        .stroke({ color: '#f6c453', alpha: 0.95, width: 2 });
    }

    // Stable per-frame owner tags let the shadow shader skip a caster's own
    // pixels instead of per-caster inverse masks.
    const placementOwnerIds = new Map<string, number>();
    let ownerIndex = 0;
    for (const { placement } of orderedGeometries.values()) {
      placementOwnerIds.set(placement.id, (ownerIndex % 254) + 1);
      ownerIndex += 1;
    }

    return {
      placements,
      orderedGeometries: [...orderedGeometries.values()],
      emissiveGeometries: placements.filter(
        ({ placement }) => (placement.lighting?.emissive?.intensity ?? 0) > 0,
      ),
      placementOwnerIds,
      hitTargets,
      sourcePlacements: sourcePlacementCount,
      texturedPlacements: texturedPlacementIds.size,
      fallbackPlacements: fallbackPlacementIds.size,
    };
  }

  #renderLighting(
    frame: SceneFrame,
    viewport: Readonly<ViewportSize>,
  ): {
    readonly activeLights: number;
    readonly shadowCastingLights: number;
    readonly shadowPolygons: number;
  } {
    const { placements, emissiveGeometries, orderedGeometries, placementOwnerIds } = frame;
    this.#lightMapBase.clear();
    this.#lightMapAdditive.clear();
    this.#lightDebug.clear();

    const activeLights = this.#lighting.lights
      .map((light) => {
        const polygon =
          light.kind === 'directional'
            ? undefined
            : lightWorldPolygon(light).map((point) =>
                worldToViewport(point, this.#camera, viewport, projection),
              );
        return { light, polygon };
      })
      .filter(
        ({ polygon }) =>
          polygon === undefined ||
          polygonIntersectsViewport(polygon, viewport, cullingPaddingPixels),
      );
    const shadowLights = activeLights.filter(({ light }) => light.castsShadows);
    const lightingActive =
      this.#lighting.ambient.intensity < 1 ||
      activeLights.length > 0 ||
      emissiveGeometries.length > 0;

    let shadowPolygons = 0;
    if (lightingActive) {
      // One light-map texel per art pixel keeps quantized falloff edges chunky.
      const artScale = Math.max(1, this.#camera.zoom);
      const lightMapWidth = Math.max(1, Math.ceil(viewport.width / artScale));
      const lightMapHeight = Math.max(1, Math.ceil(viewport.height / artScale));
      if (
        this.#lightMapTexture.width !== lightMapWidth ||
        this.#lightMapTexture.height !== lightMapHeight
      ) {
        this.#lightMapTexture.resize(lightMapWidth, lightMapHeight);
        this.#lightScratchTexture.resize(lightMapWidth, lightMapHeight);
        this.#lightShadowMaskTexture.resize(lightMapWidth, lightMapHeight);
        this.#heightMapTexture.resize(lightMapWidth, lightMapHeight);
      }
      this.#lightMapRoot.scale.set(1 / artScale);
      this.#lightScratchRoot.scale.set(1 / artScale);
      this.#lightShadowMaskRoot.scale.set(1 / artScale);
      this.#heightMapRoot.scale.set(1 / artScale);
      setShadowApplyMapSize(this.#shadowApplyFilter, lightMapWidth, lightMapHeight);

      const ambientColor = hexColorToRgb(this.#lighting.ambient.color);
      this.#lightMapBase.rect(0, 0, viewport.width, viewport.height).fill({
        color: [
          ambientColor[0] * this.#lighting.ambient.intensity,
          ambientColor[1] * this.#lighting.ambient.intensity,
          ambientColor[2] * this.#lighting.ambient.intensity,
        ],
      });

      const drawLightBands = (target: Graphics, light: GrayboxDynamicLight): void => {
        if (light.kind === 'directional') {
          // Parallel light has no falloff: one uniform fullscreen layer.
          target.rect(0, 0, viewport.width, viewport.height).fill({
            color: light.color,
            alpha: light.intensity,
          });
          return;
        }
        for (let band = this.#lighting.quantizationBands; band >= 1; band -= 1) {
          const radius = light.radiusCells * (band / this.#lighting.quantizationBands);
          const bandPolygon = lightWorldPolygon(light, radius).map((point) =>
            worldToViewport(point, this.#camera, viewport, projection),
          );
          target.poly(polygonPoints(bandPolygon)).fill({
            color: light.color,
            alpha: light.intensity / this.#lighting.quantizationBands,
          });
        }
      };

      for (const { light } of activeLights) {
        if (!light.castsShadows) {
          drawLightBands(this.#lightMapAdditive, light);
        }
      }
      const usedEmissiveIds = new Set<string>();
      // Lit windows only read against darkness: full glow at night, off in
      // daylight, fading through dusk and dawn.
      const emissiveFactor = emissiveDayNightFactor(this.#lighting.ambient.intensity);
      for (const { placement, polygon, origin } of emissiveGeometries) {
        const emissive = placement.lighting?.emissive;
        if (emissive === undefined || emissiveFactor <= 0) {
          continue;
        }
        const emissiveRegion =
          placement.emissiveFrame === undefined
            ? undefined
            : this.#textureRegion(placement.emissiveFrame);
        if (emissiveRegion !== undefined) {
          usedEmissiveIds.add(placement.id);
          let sprite = this.#emissiveSpritePool.get(placement.id);
          if (sprite === undefined) {
            sprite = new Sprite({ roundPixels: true });
            sprite.blendMode = 'add';
            this.#lightMapRoot.addChild(sprite);
            this.#emissiveSpritePool.set(placement.id, sprite);
          }
          sprite.visible = true;
          sprite.texture = emissiveRegion.texture;
          sprite.position.set(origin.x, origin.y);
          sprite.anchor.set(
            placement.anchor.x / placement.logicalSize.width,
            placement.anchor.y / placement.logicalSize.height,
          );
          sprite.scale.set(this.#camera.zoom / emissiveRegion.pixelRatio);
          // The mask covers only the lit openings, a fraction of the old
          // whole-silhouette glow area, so it can burn noticeably brighter.
          sprite.alpha = Math.min(1, emissive.intensity * 2.5) * emissiveFactor;
          continue;
        }
        this.#lightMapAdditive.poly(polygonPoints(polygon)).fill({
          color: emissive.color,
          alpha: emissive.intensity * 0.4 * emissiveFactor,
        });
      }
      for (const [id, sprite] of this.#emissiveSpritePool) {
        if (!usedEmissiveIds.has(id)) {
          sprite.visible = false;
        }
      }

      this.#app.renderer.render({
        container: this.#lightMapRoot,
        target: this.#lightMapTexture,
        clear: true,
      });

      // Screen-space height map, in paint order so the nearest surface wins
      // per pixel — the receiver term of the shadow height test. Placements
      // with an authored heightFrame draw it as a sprite (owner tag applied
      // via tint); the rest fall back to flat per-step cuboid wall slabs (a
      // canvas gradient would dither and stripe the shadow test). Light
      // changes leave it untouched; camera, chunk, texture, or resize
      // changes invalidate.
      const heightMapKey = `${this.#camera.target.x}:${this.#camera.target.y}:${this.#camera.zoom}:${this.#chunkRevision}:${this.#textureRevision}:${lightMapWidth}:${lightMapHeight}`;
      if (shadowLights.length > 0 && this.#heightMapKey !== heightMapKey) {
        this.#heightMapKey = heightMapKey;
        this.#heightMapRoot.removeChildren();
        const usedHeightIds = new Set<string>();
        for (const { placement, style, top, origin, blockOrigin, bounds } of orderedGeometries) {
          if (heightlessRenderLayers.has(placement.renderLayer)) {
            continue;
          }
          usedHeightIds.add(placement.id);
          const ownerId = placementOwnerIds.get(placement.id) ?? 255;
          const heightRegion =
            placement.heightFrame === undefined
              ? undefined
              : this.#textureRegion(placement.heightFrame);
          if (heightRegion !== undefined) {
            let sprite = this.#heightSpritePool.get(placement.id);
            if (sprite === undefined) {
              sprite = new Sprite({ roundPixels: true });
              this.#heightSpritePool.set(placement.id, sprite);
            }
            sprite.texture = heightRegion.texture;
            sprite.position.set(origin.x, origin.y);
            sprite.anchor.set(
              placement.anchor.x / placement.logicalSize.width,
              placement.anchor.y / placement.logicalSize.height,
            );
            sprite.scale.set(this.#camera.zoom / heightRegion.pixelRatio);
            // The authored map stores G = 255; tinting green by the owner tag
            // multiplies the tag into the channel without touching R or B.
            sprite.tint = 0xff00ff | (ownerId << 8);
            this.#heightMapRoot.addChild(sprite);
            continue;
          }
          let graphics = this.#heightGraphicsPool.get(placement.id);
          if (graphics === undefined) {
            graphics = new Graphics();
            this.#heightGraphicsPool.set(placement.id, graphics);
          }
          graphics.clear();
          let lower = blockCorners(
            blockOrigin,
            bounds.widthCells,
            bounds.heightCells,
            this.#camera,
            viewport,
          );
          for (let step = 0; step < style.heightSteps; step += 1) {
            const upper = blockCorners(
              { ...blockOrigin, z: blockOrigin.z + step + 1 },
              bounds.widthCells,
              bounds.heightCells,
              this.#camera,
              viewport,
            );
            const slabHeight = blockOrigin.z + step + 1;
            graphics
              .poly(polygonPoints([lower[1], lower[2], upper[2], upper[1]]))
              .fill({ color: encodeSurfaceColor(slabHeight, ownerId, 'wallX') })
              .poly(polygonPoints([lower[2], lower[3], upper[3], upper[2]]))
              .fill({ color: encodeSurfaceColor(slabHeight, ownerId, 'wallY') });
            lower = upper;
          }
          graphics.poly(polygonPoints(top)).fill({
            color: encodeSurfaceColor(blockOrigin.z + style.heightSteps, ownerId, 'flat'),
          });
          this.#heightMapRoot.addChild(graphics);
        }
        for (const [id, sprite] of this.#heightSpritePool) {
          if (!usedHeightIds.has(id)) {
            sprite.destroy(false);
            this.#heightSpritePool.delete(id);
          }
        }
        for (const [id, graphics] of this.#heightGraphicsPool) {
          if (!usedHeightIds.has(id)) {
            graphics.destroy();
            this.#heightGraphicsPool.delete(id);
          }
        }
        this.#app.renderer.render({
          container: this.#heightMapRoot,
          target: this.#heightMapTexture,
          clear: true,
        });
      }

      // Shadow-casting lights render alone into a scratch texture so their
      // shadow ceilings attenuate only that light's contribution before it
      // is added to the accumulated light map.
      for (const { light } of shadowLights) {
        this.#lightScratchLight.clear();
        drawLightBands(this.#lightScratchLight, light);
        // Spot cones keep the polygon test; point lights use the exact radius,
        // since the inscribed influence polygon undershoots the circle near
        // chord midpoints and casters at the rim would pop their shadows.
        const spotInfluence =
          light.kind === 'spot'
            ? lightWorldPolygon(light).map(({ x, y }) => ({ x, y }))
            : undefined;
        const ceilingSlices: { ceiling: number; color: number; points: number[] }[] = [];
        for (const { placement } of placements) {
          const material = placement.lighting;
          if (material?.castsShadow !== true || material.shadowHeightSteps === undefined) {
            continue;
          }
          const centroid = footprintCentroid(placement);
          const withinInfluence =
            light.kind === 'directional'
              ? true
              : spotInfluence === undefined
                ? Math.hypot(centroid.x - light.position.x, centroid.y - light.position.y) <=
                  light.radiusCells
                : pointInPolygon(centroid, spotInfluence);
          if (!withinInfluence) {
            continue;
          }
          const shadow = convexHull(
            shadowWorldPoints(
              placement.position,
              placement.footprint,
              material.shadowHeightSteps,
              light,
            ).map((point) => worldToViewport(point, this.#camera, viewport, projection)),
          );
          if (!polygonIntersectsViewport(shadow, viewport, cullingPaddingPixels)) {
            continue;
          }
          shadowPolygons += 1;
          // Fallback 255 is never assigned as a surface owner (tags cycle
          // 1-254, ground is 0), so a missing entry can never make the
          // shader treat ground or another building as this caster's own
          // pixels and drop the shadow.
          const ownerId = placementOwnerIds.get(placement.id) ?? 255;
          // The hull carries a sloped "shadow ceiling": caster-top height at
          // the base falling to ground at the tip, quantized to one slab per
          // elevation step and drawn as flat fills — gradients would upload
          // a texture per animated frame. The apply filter darkens a pixel
          // only when this ceiling is above the surface height there and the
          // surface is not the caster itself.
          const vector = shadowProjection(
            placement.position,
            placement.footprint,
            material.shadowHeightSteps,
            light,
          );
          const ceilingFrom = worldToViewport(
            { x: vector.center.x, y: vector.center.y, z: placement.position.z },
            this.#camera,
            viewport,
            projection,
          );
          const ceilingTip = worldToViewport(
            {
              x: vector.center.x + vector.directionX * vector.lengthCells,
              y: vector.center.y + vector.directionY * vector.lengthCells,
              z: placement.position.z,
            },
            this.#camera,
            viewport,
            projection,
          );
          const sliceCount = Math.max(1, Math.min(8, Math.round(material.shadowHeightSteps)));
          for (let slice = 0; slice < sliceCount; slice += 1) {
            const ceilingSteps =
              placement.position.z + material.shadowHeightSteps * (1 - slice / sliceCount);
            const slicePolygon = convexHull(
              shadowSlicePoints(
                placement.position,
                placement.footprint,
                vector.directionX,
                vector.directionY,
                (vector.lengthCells * slice) / sliceCount,
                (vector.lengthCells * (slice + 1)) / sliceCount,
              ).map((point) => worldToViewport(point, this.#camera, viewport, projection)),
            );
            ceilingSlices.push({
              ceiling: ceilingSteps,
              color: encodeCeilingColor(
                ceilingSteps,
                ownerId,
                vector.directionX,
                vector.directionY,
              ),
              points: polygonPoints(slicePolygon),
            });
          }
          if (this.#debugOverlays.lighting) {
            this.#lightDebug
              .poly(polygonPoints(shadow))
              .stroke({ color: '#8fa7a5', alpha: 0.7, width: 1 });
          }
          if (this.#debugOverlays.lightVectors) {
            const from = ceilingFrom;
            const to = ceilingTip;
            const angle = Math.atan2(to.y - from.y, to.x - from.x);
            const headLength = 6;
            if (light.kind !== 'directional') {
              // Ground point, matching the influence polygon: shadow direction
              // comes from the light's x/y, not its elevation.
              const lightCenter = worldToViewport(
                { x: light.position.x, y: light.position.y, z: 0 },
                this.#camera,
                viewport,
                projection,
              );
              this.#lightDebug
                .moveTo(lightCenter.x, lightCenter.y)
                .lineTo(from.x, from.y)
                .stroke({ color: light.color, alpha: 0.3, width: 1 });
            }
            this.#lightDebug
              .moveTo(from.x, from.y)
              .lineTo(to.x, to.y)
              .moveTo(to.x, to.y)
              .lineTo(
                to.x - Math.cos(angle - Math.PI / 6) * headLength,
                to.y - Math.sin(angle - Math.PI / 6) * headLength,
              )
              .moveTo(to.x, to.y)
              .lineTo(
                to.x - Math.cos(angle + Math.PI / 6) * headLength,
                to.y - Math.sin(angle + Math.PI / 6) * headLength,
              )
              .stroke({ color: '#f6c453', alpha: 0.9, width: 1.5 });
          }
        }
        // Overlapping hulls must combine as MAX ceiling: drawing every slice
        // sorted by ascending ceiling with normal blending leaves the highest
        // ceiling on top wherever hulls overlap; additive blending would sum
        // ceilings and over-shadow walls under crossing shadows.
        ceilingSlices.sort((left, right) => left.ceiling - right.ceiling);
        this.#lightShadowCeiling.clear();
        for (const slice of ceilingSlices) {
          this.#lightShadowCeiling.poly(slice.points).fill({ color: slice.color });
        }
        this.#app.renderer.render({
          container: this.#lightShadowMaskRoot,
          target: this.#lightShadowMaskTexture,
          clear: true,
        });
        this.#app.renderer.render({
          container: this.#lightScratchRoot,
          target: this.#lightScratchTexture,
          clear: true,
        });
        if (light.kind === 'directional') {
          const direction = light.direction ?? { x: Math.SQRT1_2, y: Math.SQRT1_2 };
          const magnitude = Math.hypot(direction.x, direction.y) || 1;
          setShadowApplyFaceShading(
            this.#shadowApplyFilter,
            direction.x / magnitude,
            direction.y / magnitude,
            faceShadingStrength,
          );
        } else {
          setShadowApplyFaceShading(this.#shadowApplyFilter, 0, 0, 0);
        }
        this.#app.renderer.render({
          container: this.#lightScratchBlit,
          target: this.#lightMapTexture,
          clear: false,
        });
      }

      this.#sceneFilterArea.width = viewport.width;
      this.#sceneFilterArea.height = viewport.height;
      this.#scene.filterArea = this.#sceneFilterArea;
      setLightingCompositeViewport(this.#compositeFilter, lightMapWidth, lightMapHeight, artScale);
      this.#scene.filters = [this.#compositeFilter];
    } else {
      this.#scene.filters = [];
    }

    if (this.#debugOverlays.lighting) {
      for (const { light, polygon } of activeLights) {
        if (polygon === undefined) {
          continue;
        }
        // Cross marks the ground point the light stands over — the center of
        // its influence polygon — with a stem up to its elevation.
        const ground = worldToViewport(
          { x: light.position.x, y: light.position.y, z: 0 },
          this.#camera,
          viewport,
          projection,
        );
        const elevated = worldToViewport(light.position, this.#camera, viewport, projection);
        this.#lightDebug
          .poly(polygonPoints(polygon))
          .stroke({ color: light.color, alpha: 0.9, width: 2 })
          .moveTo(ground.x - 5, ground.y)
          .lineTo(ground.x + 5, ground.y)
          .moveTo(ground.x, ground.y - 5)
          .lineTo(ground.x, ground.y + 5)
          .stroke({ color: '#ffffff', alpha: 1, width: 1 });
        if (elevated.y !== ground.y) {
          this.#lightDebug
            .moveTo(ground.x, ground.y)
            .lineTo(elevated.x, elevated.y)
            .circle(elevated.x, elevated.y, 3)
            .stroke({ color: '#ffffff', alpha: 0.55, width: 1 });
        }
      }
    }

    return {
      activeLights: activeLights.length,
      shadowCastingLights: shadowLights.length,
      shadowPolygons,
    };
  }
}

export async function createGrayboxRenderer(
  host: HTMLElement,
  initialCamera: Readonly<CameraState>,
): Promise<GrayboxRenderer> {
  TextureStyle.defaultOptions.scaleMode = 'nearest';
  const app = new Application();

  await app.init({
    antialias: false,
    autoDensity: true,
    autoStart: false,
    background: '#101820',
    preference: 'webgl',
    resolution: Math.min(window.devicePixelRatio, 2),
    resizeTo: host,
  });

  app.canvas.setAttribute('aria-hidden', 'true');
  host.append(app.canvas);

  return new PixiGrayboxRenderer(app, initialCamera);
}
