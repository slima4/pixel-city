import {
  type CameraState,
  createIsometricProjection,
  type Point2D,
  type ViewportSize,
  viewportToWorld,
  WORLD_CHUNK_SIZE_CELLS,
  WORLD_PROJECTION_CONFIG,
  type WorldPoint,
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
  chunkIntersectsBounds,
  circleIntersectsBounds,
  EMPTY_ART_EXTENT,
  polygonIntersectsBounds,
  type ViewBounds,
} from './culling.js';
import { type FootprintBounds, footprintBounds, footprintCentroid } from './footprint.js';
import type {
  GrayboxAssetKind,
  GrayboxChunk,
  GrayboxDebugOverlays,
  GrayboxDynamicLight,
  GrayboxHitTarget,
  GrayboxLightingState,
  GrayboxPlacement,
  GrayboxRenderLayer,
  GrayboxRenderPart,
  GrayboxRenderStats,
  GrayboxShadowQuality,
  GrayboxTextureAtlas,
  GrayboxTextureBundle,
  PickResult,
} from './graybox-contracts.js';
import { DEFAULT_GRAYBOX_DEBUG_OVERLAYS, DEFAULT_GRAYBOX_LIGHTING } from './graybox-contracts.js';
import { heightFieldBounds } from './height-field.js';
import { type GrayboxPlacementInspection, placementLightInfluences } from './inspection.js';
import {
  createLightApplyFilter,
  DEFAULT_SHADOW_SHADER,
  LIGHT_KIND_DIRECTIONAL,
  LIGHT_KIND_POINT,
  LIGHT_KIND_SPOT,
  type LightApplyFilter,
  SHADOW_MARCH_STEPS,
  SHADOW_SHADERS,
  type ShadowShaderId,
  setLightApplyField,
  setLightApplyLight,
  setLightApplyMapSize,
  setLightApplyProjection,
} from './light-apply-filter.js';
import { emitterLights, withinLightBudget } from './light-emitters.js';
import {
  emissiveDayNightFactor,
  encodeHeightColor,
  encodeSurfaceColor,
  lightWorldPolygon,
  MAX_LIGHTING_HEIGHT_STEPS,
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
  type OccluderStamp,
  occluderTexelRect,
  placementOccluderStamps,
  stampIntersectsBounds,
} from './shadow-masses.js';

export interface GrayboxRenderer {
  readonly canvas: HTMLCanvasElement;
  readonly stats: GrayboxRenderStats;
  readonly viewport: ViewportSize;
  clientToViewport(clientX: number, clientY: number): Point2D;
  /**
   * The full lighting story of one placement for debug inspection: the
   * placement data, its occluder stamps, and how the current frame's active
   * lights relate to it. Undefined when no loaded chunk carries the ID.
   */
  inspectPlacement(id: string): GrayboxPlacementInspection | undefined;
  onViewportResize(listener: (viewport: Readonly<ViewportSize>) => void): () => void;
  onStatsChange(listener: (stats: Readonly<GrayboxRenderStats>) => void): () => void;
  pick(point: Readonly<Point2D>): PickResult | undefined;
  setCamera(camera: Readonly<CameraState>): void;
  setChunks(chunks: readonly GrayboxChunk[]): void;
  setDebugOverlays(overlays: Readonly<GrayboxDebugOverlays>): void;
  setLighting(lighting: Readonly<GrayboxLightingState>): void;
  setSelectedPlacement(id: string | undefined): void;
  setShadowQuality(quality: Readonly<GrayboxShadowQuality>): void;
  setShadowShader(shader: ShadowShaderId): void;
  synchronizeTextureBundles(bundles: readonly GrayboxTextureBundle[]): Promise<boolean>;
}

const projection = createIsometricProjection(WORLD_PROJECTION_CONFIG);
const visibleChunkRadius = 2;
const cullingPaddingPixels = 64;

// Portion of a light's contribution a wall loses when it faces fully away.
const faceShadingStrength = 0.35;
// Portion of a light a cast shadow removes where it covers a surface.
const shadowStrength = 0.85;
// Occluder field: world cells of padding beyond the view, so a caster just
// off screen still throws its shadow into it; texels per cell; texture cap.
// Default occluder-field resolution; the debug panel can raise or lower it.
const defaultShadowTexelsPerCell = 4;
const heightFieldMaximumTexels = 4096;
// A diagonal ray crosses about this many field boundaries per texel travelled.
const diagonalCrossingsPerTexel = 1.42;
// Slack that keeps a surface out of its own column's shadow, and how far a
// wall's ray steps out along its normal before the traversal starts.
const shadowMarchBiasSteps = 0.75;
const shadowNormalOffsetCells = 0.25;
const defaultShadowSoftness = 0.12;
// A dawn sun would otherwise throw shadows across the whole world.
const shadowMaximumReachCells = 32;

// Layers that read as flat surfaces: they stay at ground height in the
// shadow-receiver height map so shadows can fall across them.
/** Layers whose flat fallbacks share one Graphics; see the ground batch. */
const batchedGroundLayers: ReadonlySet<GrayboxRenderLayer> = new Set(['ground', 'ground_detail']);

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
): void {
  const start = projection.project(from);
  const end = projection.project(to);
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

function blockCorners(
  origin: Readonly<WorldPoint>,
  widthCells: number,
  heightCells: number,
): CellCorners {
  return [
    projection.project(origin),
    projection.project({ ...origin, x: origin.x + widthCells }),
    projection.project({ ...origin, x: origin.x + widthCells, y: origin.y + heightCells }),
    projection.project({ ...origin, y: origin.y + heightCells }),
  ];
}

function cellCorners(origin: Readonly<WorldPoint>): CellCorners {
  return blockCorners(origin, 1, 1);
}

function groundCirclePolygon(
  center: Readonly<WorldPoint>,
  radiusCells: number,
  segments = 16,
): readonly Point2D[] {
  return Array.from({ length: segments }, (_, index) => {
    const angle = (index / segments) * Math.PI * 2;
    return projection.project({
      x: center.x + Math.cos(angle) * radiusCells,
      y: center.y + Math.sin(angle) * radiusCells,
      z: center.z,
    });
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
  // Ground is a surface, not a solid: zero steps collapses the cuboid to its
  // top face, which is what a shadow needs something to land on.
  if (tags?.includes('road') === true) {
    return { color: '#2f3a3d', heightSteps: 0 };
  }
  switch (kind) {
    case 'terrain':
      return { color: '#55605c', heightSteps: 0 };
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

/**
 * Where a sprite's art lands around its origin. Projected space is art pixels,
 * so the camera's zoom does not appear: it is the container's scale.
 */
function artBounds(
  logicalSize: Readonly<GrayboxRenderPart['logicalSize']>,
  anchor: Readonly<GrayboxRenderPart['anchor']>,
  visualBounds: Readonly<GrayboxRenderPart['visualBounds']>,
  origin: Readonly<Point2D>,
): ScreenRectangle {
  const bounds = visualBounds ?? { x: 0, y: 0, ...logicalSize };
  return {
    x: origin.x + (bounds.x - anchor.x),
    y: origin.y + (bounds.y - anchor.y),
    width: bounds.width,
    height: bounds.height,
  };
}

/**
 * The camera as a container transform rather than an offset baked into every
 * vertex. Geometry then survives a pan untouched, which is the difference
 * between moving one object and re-tessellating every quad on screen.
 */
function viewTransform(
  camera: Readonly<CameraState>,
  viewport: Readonly<ViewportSize>,
): { readonly x: number; readonly y: number; readonly scale: number } {
  const target = projection.project(camera.target);
  return {
    // Whole pixels: a fractional offset makes pixel art shimmer while panning.
    x: Math.round(viewport.width / 2 - target.x * camera.zoom),
    y: Math.round(viewport.height / 2 - target.y * camera.zoom),
    scale: camera.zoom,
  };
}

/** The viewport expressed in projected space, for culling geometry built there. */
function viewBounds(camera: Readonly<CameraState>, viewport: Readonly<ViewportSize>): ViewBounds {
  const transform = viewTransform(camera, viewport);
  return {
    minX: -transform.x / transform.scale,
    minY: -transform.y / transform.scale,
    maxX: (viewport.width - transform.x) / transform.scale,
    maxY: (viewport.height - transform.y) / transform.scale,
  };
}

/** Ramps an occluder height to a readable tint: cool and dark low, hot and bright high. */
function occluderTint(heightSteps: number): number {
  const level = Math.min(1, Math.max(0, heightSteps / MAX_LIGHTING_HEIGHT_STEPS));
  return (
    (Math.round(40 + level * 215) << 16) |
    (Math.round(120 + level * 110) << 8) |
    Math.round(200 - level * 130)
  );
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
  // Everything the camera moves, so a pan is a transform and not a rebuild.
  readonly #world = new Container();
  readonly #overlayWorld = new Container();
  readonly #sceneFilterArea = new Rectangle(0, 0, 1, 1);
  readonly #loadedAreas = new Graphics();
  readonly #fineGrid = new Graphics();
  readonly #chunkGrid = new Graphics();
  readonly #contactShadows = new Graphics();
  readonly #groundBatch = new Graphics();
  readonly #content = new Container();
  readonly #lightMapTexture = RenderTexture.create({ width: 1, height: 1, resolution: 1 });
  readonly #heightFieldTexture = RenderTexture.create({ width: 1, height: 1, resolution: 1 });
  readonly #heightMapTexture = RenderTexture.create({ width: 1, height: 1, resolution: 1 });
  readonly #heightMapRoot = new Container();
  readonly #heightGraphicsPool = new Map<string, Graphics>();
  readonly #heightSpritePool = new Map<string, Sprite>();
  readonly #emissiveSpritePool = new Map<string, Sprite>();
  #heightMapKey: string | undefined;
  #chunkRevision = 0;
  readonly #lightMapRoot = new Container();
  readonly #lightMapBase = new Graphics();
  readonly #lightMapWorld = new Container();
  readonly #lightMapAdditive = new Graphics();
  readonly #heightFieldRoot = new Container();
  readonly #heightFieldOccluders = new Graphics();
  #heightFieldKey: string | undefined;
  #heightFieldMaximum = 0;
  #shadowCasterCount = 0;
  #occluderStamps: readonly OccluderStamp[] = [];
  // The most recent lighting pass, kept for placement inspection.
  #lastActiveLights: readonly GrayboxDynamicLight[] = [];
  #lastFieldRect: ViewBounds | undefined;
  #shadowTexelsPerCell = defaultShadowTexelsPerCell;
  #shadowSoftness = defaultShadowSoftness;
  // Resolution actually granted after the texture cap, and the reach it buys.
  #shadowFieldTexelsPerCell = defaultShadowTexelsPerCell;
  #shadowReachCells = shadowMaximumReachCells;
  readonly #lightQuadRoot = new Container();
  readonly #lightQuad = new Sprite(Texture.WHITE);

  readonly #compositeFilter: LightingCompositeFilter;
  #lightApplyFilter: LightApplyFilter;
  #shadowShader: ShadowShaderId = DEFAULT_SHADOW_SHADER;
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
    shadowCasters: 0,
    shadowTexelsPerCell: defaultShadowTexelsPerCell,
    shadowReachCells: shadowMaximumReachCells,
  };
  #textureRevision = 0;
  #desiredTextureBundleIds = new Set<string>();
  #textureSynchronization: Promise<void> = Promise.resolve();

  constructor(app: Application, camera: Readonly<CameraState>) {
    this.#app = app;
    this.#camera = camera;
    this.#world.addChild(
      this.#loadedAreas,
      this.#fineGrid,
      this.#chunkGrid,
      this.#contactShadows,
      this.#content,
    );
    this.#scene.addChild(this.#world);
    this.#overlayWorld.addChild(this.#debug, this.#lightDebug, this.#selection, this.#focusCell);
    this.#contactShadows.blendMode = 'multiply';
    this.#app.stage.addChild(this.#scene, this.#overlayWorld);

    // Offscreen light-map scenes; rendered manually into the light-map textures.
    this.#lightMapAdditive.blendMode = 'add';
    this.#lightMapWorld.addChild(this.#lightMapAdditive);
    this.#lightMapRoot.addChild(this.#lightMapBase, this.#lightMapWorld);
    // Shadow hulls render into their own ceiling texture (alpha masks are
    // filter-based, so they only work under a normal render). One blank quad
    // per light then runs the apply filter, which evaluates that light for
    // every pixel against the height map and darkens it under the ceiling.
    this.#lightApplyFilter = createLightApplyFilter(
      this.#heightFieldTexture.source,
      this.#heightMapTexture.source,
      MAX_LIGHTING_HEIGHT_STEPS,
    );
    this.#lightQuad.filters = [this.#lightApplyFilter];
    this.#lightQuadRoot.addChild(this.#lightQuad);
    this.#heightFieldRoot.addChild(this.#heightFieldOccluders);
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

  inspectPlacement(id: string): GrayboxPlacementInspection | undefined {
    let placement: GrayboxPlacement | undefined;
    for (const chunk of this.#chunks) {
      placement = chunk.placements.find((candidate) => candidate.id === id);
      if (placement !== undefined) {
        break;
      }
    }
    if (placement === undefined) {
      return undefined;
    }
    const stamps = placementOccluderStamps(placement);
    const fieldRect = this.#lastFieldRect;
    return {
      placement,
      visibleOnScreen:
        this.#sceneFrame?.placements.some((geometry) => geometry.placement.id === id) ?? false,
      occluderStamps: stamps,
      stampsInField:
        fieldRect === undefined
          ? 0
          : stamps.filter((stamp) => stampIntersectsBounds(stamp, fieldRect)).length,
      ambient: { ...this.#lighting.ambient },
      emissiveFactor: emissiveDayNightFactor(this.#lighting.ambient.intensity),
      lights: placementLightInfluences(placement, this.#lastActiveLights),
    };
  }

  pick(point: Readonly<Point2D>): PickResult | undefined {
    // Hit shapes are built in projected space with the rest of the scene, so
    // the pointer comes to them rather than the other way round.
    const transform = viewTransform(this.#camera, this.viewport);
    const projected = {
      x: (point.x - transform.x) / transform.scale,
      y: (point.y - transform.y) / transform.scale,
    };
    for (const target of this.#hitTargets.toReversed()) {
      if (pointInPolygon(projected, target.polygon)) {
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

  setShadowQuality(quality: Readonly<GrayboxShadowQuality>): void {
    const { texelsPerCell, softness } = quality;
    if (!Number.isFinite(texelsPerCell) || texelsPerCell < 1 || texelsPerCell > 16) {
      throw new RangeError('Shadow field resolution must be between 1 and 16 texels per cell.');
    }
    if (!Number.isFinite(softness) || softness < 0 || softness > 1) {
      throw new RangeError('Shadow softness must be between 0 and 1.');
    }
    this.#shadowTexelsPerCell = texelsPerCell;
    this.#shadowSoftness = softness;
    this.#heightFieldKey = undefined;
    this.#redraw();
  }

  setShadowShader(shader: ShadowShaderId): void {
    if (!(shader in SHADOW_SHADERS)) {
      throw new RangeError(`Unknown shadow shader "${shader}".`);
    }
    if (shader === this.#shadowShader) {
      return;
    }
    // A variant is a different GLSL program, not a uniform — the march's loop
    // structure is fixed at compile time — so switching builds a fresh filter.
    // Every uniform is repopulated during redraw, so nothing else carries over.
    this.#shadowShader = shader;
    const previous = this.#lightApplyFilter;
    this.#lightApplyFilter = createLightApplyFilter(
      this.#heightFieldTexture.source,
      this.#heightMapTexture.source,
      MAX_LIGHTING_HEIGHT_STEPS,
      shader,
    );
    this.#lightQuad.filters = [this.#lightApplyFilter];
    previous.destroy();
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
      overlays.occluders,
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
    const transform = viewTransform(this.#camera, viewport);
    for (const container of [this.#world, this.#overlayWorld]) {
      container.position.set(transform.x, transform.y);
      container.scale.set(transform.scale);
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
      shadowCasters: lighting.shadowCasters,
      shadowTexelsPerCell: lighting.shadowTexelsPerCell,
      shadowReachCells: lighting.shadowReachCells,
    };
    for (const listener of this.#statsListeners) {
      listener(this.#stats);
    }
  }

  #rebuildScene(viewport: Readonly<ViewportSize>): SceneFrame {
    const view = viewBounds(this.#camera, viewport);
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
        projection.project(chunkOrigin),
        projection.project({ ...chunkOrigin, x: chunkOrigin.x + WORLD_CHUNK_SIZE_CELLS }),
        projection.project({
          ...chunkOrigin,
          x: chunkOrigin.x + WORLD_CHUNK_SIZE_CELLS,
          y: chunkOrigin.y + WORLD_CHUNK_SIZE_CELLS,
        }),
        projection.project({ ...chunkOrigin, y: chunkOrigin.y + WORLD_CHUNK_SIZE_CELLS }),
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
      addWorldLine(target, { x, y: minimumY, z: 0 }, { x, y: maximumY, z: 0 });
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
      addWorldLine(target, { x: minimumX, y, z: 0 }, { x: maximumX, y, z: 0 });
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
        chunkIntersectsBounds(
          blockCorners(
            { x: chunk.x * WORLD_CHUNK_SIZE_CELLS, y: chunk.y * WORLD_CHUNK_SIZE_CELLS, z: 0 },
            WORLD_CHUNK_SIZE_CELLS,
            WORLD_CHUNK_SIZE_CELLS,
          ),
          this.#chunkExtents.get(`${chunk.x}:${chunk.y}`) ?? EMPTY_ART_EXTENT,
          view,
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
            : {
                ...fallbackStyle,
                heightSteps: artHeightSteps(
                  placement.anchor,
                  bounds.widthCells,
                  bounds.heightCells,
                ),
              };
        const blockOrigin = {
          x: placement.position.x + bounds.minX,
          y: placement.position.y + bounds.minY,
          z: placement.position.z,
        };
        const base = blockCorners(blockOrigin, bounds.widthCells, bounds.heightCells);
        const origin = {
          x: (base[0].x + base[2].x) / 2,
          y: (base[0].y + base[2].y) / 2,
        };
        const top = blockCorners(
          { ...blockOrigin, z: blockOrigin.z + style.heightSteps },
          bounds.widthCells,
          bounds.heightCells,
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
          visualBounds: artBounds(
            placement.logicalSize,
            placement.anchor,
            placement.visualBounds,
            origin,
          ),
        };
      })
      .filter(({ polygon, visualBounds }) =>
        polygonIntersectsBounds(
          [...polygon, ...rectangleCorners(visualBounds)],
          view,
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

    let groundBatched = false;
    this.#groundBatch.clear();

    for (const { key, geometry, part } of renderEntries) {
      const { placement, style, base, top, polygon, origin } = geometry;
      const textureRegion = part.frame === undefined ? undefined : this.#textureRegion(part.frame);
      // Flat paving is coplanar, sorts before everything, and only ever
      // overlaps other paving, so the whole layer can share one Graphics and
      // still be painted in order. Keeping one per placement made a floor cost
      // more to rebuild than the city standing on it: the work is the object
      // and its place in the scene graph, not the quad.
      if (
        textureRegion === undefined &&
        style.heightSteps === 0 &&
        batchedGroundLayers.has(part.renderLayer ?? placement.renderLayer)
      ) {
        fallbackPlacementIds.add(placement.id);
        if (!groundBatched) {
          groundBatched = true;
          this.#content.addChild(this.#groundBatch);
        }
        // No per-tile outline: paving is a surface, not a solid, and a stroke a
        // cell is most of what the layer costs. The coordinate overlay draws
        // cell lines when they are wanted.
        this.#groundBatch.poly(polygonPoints(top)).fill({ color: style.color, alpha: 1 });
        orderedGeometries.delete(placement.id);
        orderedGeometries.set(placement.id, geometry);
        continue;
      }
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
        sprite.scale.set(1 / textureRegion.pixelRatio);
        // Only what the asset asks for. Tinting by kind was written when every
        // sprite came from the near-white graybox atlas, where the colour is
        // the whole signal; it silently multiplied the graybox palette into
        // authored pixel art, which arrives with its colour already chosen.
        sprite.tint = placement.tint ?? 0xffffff;
        this.#content.addChild(sprite);
      }

      const partBounds = artBounds(part.logicalSize, part.anchor, part.visualBounds, origin);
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
          const corners = cellCorners({
            x: placement.position.x + footprintCell.x,
            y: placement.position.y + footprintCell.y,
            z: placement.position.z,
          });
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
        .poly(polygonPoints(groundCirclePolygon(center, radius)))
        .fill({ color: '#101820', alpha: 0.12 })
        .poly(polygonPoints(groundCirclePolygon(center, radius * 0.62)))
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
        .poly(polygonPoints(cellCorners(focusOrigin)))
        .fill({ color: '#f6c453', alpha: 0.3 })
        .stroke({ color: '#f6c453', alpha: 0.95, width: 2 });
    }

    return {
      placements,
      orderedGeometries: [...orderedGeometries.values()],
      emissiveGeometries: placements.filter(
        ({ placement }) => (placement.lighting?.emissive?.intensity ?? 0) > 0,
      ),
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
    readonly shadowCasters: number;
    readonly shadowTexelsPerCell: number;
    readonly shadowReachCells: number;
  } {
    const { placements, emissiveGeometries, orderedGeometries } = frame;
    const view = viewBounds(this.#camera, viewport);
    this.#lightMapBase.clear();
    this.#lightMapAdditive.clear();
    this.#lightDebug.clear();

    // The ground the viewport stands over, for choosing lighting inputs in
    // world space. Screen culling is the wrong sieve for those: a lamp or a
    // tower just past the screen edge still lights and shadows what is on it.
    const groundCorners = [
      { x: 0, y: 0 },
      { x: viewport.width, y: 0 },
      { x: viewport.width, y: viewport.height },
      { x: 0, y: viewport.height },
    ].map((corner) => viewportToWorld(corner, 0, this.#camera, viewport, projection));
    let worldMinX = Number.POSITIVE_INFINITY;
    let worldMinY = Number.POSITIVE_INFINITY;
    let worldMaxX = Number.NEGATIVE_INFINITY;
    let worldMaxY = Number.NEGATIVE_INFINITY;
    for (const corner of groundCorners) {
      worldMinX = Math.min(worldMinX, corner.x);
      worldMinY = Math.min(worldMinY, corner.y);
      worldMaxX = Math.max(worldMaxX, corner.x);
      worldMaxY = Math.max(worldMaxY, corner.y);
    }
    const worldView: ViewBounds = {
      minX: worldMinX,
      minY: worldMinY,
      maxX: worldMaxX,
      maxY: worldMaxY,
    };

    // Lights the loaded assets carry, fitted around the snapshot's own.
    // Gathered from every loaded placement rather than the culled scene: a
    // lamp's placement can leave the screen while its glow still reaches it.
    // On-screen placements keep theirs regardless — a wall high on a tower is
    // visible above the ground rect its own lamp stands in.
    const visiblePlacementIds = new Set(placements.map(({ placement }) => placement.id));
    const loadedPlacements = this.#chunks.flatMap(
      ({ placements: chunkPlacements }) => chunkPlacements,
    );
    const emitterPlacements = loadedPlacements.filter((placement) => {
      const emitters = placement.lighting?.emitters;
      if (emitters === undefined || emitters.length === 0) {
        return false;
      }
      return (
        visiblePlacementIds.has(placement.id) ||
        emitters.some((emitter) =>
          circleIntersectsBounds(
            {
              x: placement.position.x + emitter.offset.x,
              y: placement.position.y + emitter.offset.y,
            },
            emitter.radiusCells,
            worldView,
          ),
        )
      );
    });
    const sceneLights = withinLightBudget(
      this.#lighting.lights,
      emitterLights(emitterPlacements, this.#lighting.ambient.intensity),
      this.#camera.target,
    );
    const activeLights = sceneLights
      .map((light) => {
        const polygon =
          light.kind === 'directional'
            ? undefined
            : lightWorldPolygon(light).map((point) => projection.project(point));
        return { light, polygon };
      })
      .filter(
        ({ polygon }) =>
          polygon === undefined || polygonIntersectsBounds(polygon, view, cullingPaddingPixels),
      );
    const shadowLights = activeLights.filter(({ light }) => light.castsShadows);
    this.#lastActiveLights = activeLights.map(({ light }) => light);
    const lightingActive =
      this.#lighting.ambient.intensity < 1 ||
      activeLights.length > 0 ||
      emissiveGeometries.length > 0;

    let shadowCasters = 0;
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
        this.#heightMapTexture.resize(lightMapWidth, lightMapHeight);
      }
      // Both maps are screen-space targets drawn at art resolution, so they
      // carry the camera themselves rather than having it baked into every
      // child. The light map's base fill is already screen-sized, so only its
      // world part moves; the height map has no such fill and moves whole.
      const mapTransform = viewTransform(this.#camera, viewport);
      this.#lightMapRoot.scale.set(1 / artScale);
      this.#lightMapWorld.position.set(mapTransform.x, mapTransform.y);
      this.#lightMapWorld.scale.set(mapTransform.scale);
      this.#heightMapRoot.position.set(mapTransform.x / artScale, mapTransform.y / artScale);
      this.#heightMapRoot.scale.set(mapTransform.scale / artScale);
      this.#lightQuad.width = lightMapWidth;
      this.#lightQuad.height = lightMapHeight;
      setLightApplyMapSize(this.#lightApplyFilter, lightMapWidth, lightMapHeight);
      const projectedTarget = projection.project(this.#camera.target);
      setLightApplyProjection(
        this.#lightApplyFilter,
        artScale,
        this.#camera.zoom,
        viewport.width,
        viewport.height,
        projectedTarget.x,
        projectedTarget.y,
        WORLD_PROJECTION_CONFIG.tileWidthPixels,
        WORLD_PROJECTION_CONFIG.tileHeightPixels,
        WORLD_PROJECTION_CONFIG.elevationStepPixels,
      );

      // Top-down occluder field: every shadow caster stamps its footprint at
      // its own height, so the apply filter can march a ray toward each light
      // and let real geometry block it. Rebuilds with the camera and the
      // chunks, never with the lights.
      // Finer texels mean more boundaries per cell travelled, so the fixed ray
      // budget buys a shorter reach; the field only needs padding for as far
      // as a shadow can actually come from.
      const reachCells = Math.max(
        4,
        Math.min(
          shadowMaximumReachCells,
          Math.floor(SHADOW_MARCH_STEPS / (diagonalCrossingsPerTexel * this.#shadowTexelsPerCell)),
        ),
      );
      this.#shadowReachCells = reachCells;
      const fieldBounds = heightFieldBounds(
        groundCorners,
        reachCells + 4,
        this.#shadowTexelsPerCell,
        heightFieldMaximumTexels,
      );
      this.#shadowFieldTexelsPerCell = fieldBounds.texelsPerCell;
      const fieldRect: ViewBounds = {
        minX: fieldBounds.originX,
        minY: fieldBounds.originY,
        maxX: fieldBounds.originX + fieldBounds.widthCells,
        maxY: fieldBounds.originY + fieldBounds.heightCells,
      };
      this.#lastFieldRect = fieldRect;
      const fieldKey = `${fieldBounds.originX}:${fieldBounds.originY}:${fieldBounds.widthTexels}:${fieldBounds.heightTexels}:${fieldBounds.texelsPerCell}:${this.#chunkRevision}`;
      if (this.#heightFieldKey !== fieldKey) {
        this.#heightFieldKey = fieldKey;
        if (
          this.#heightFieldTexture.width !== fieldBounds.widthTexels ||
          this.#heightFieldTexture.height !== fieldBounds.heightTexels
        ) {
          this.#heightFieldTexture.resize(fieldBounds.widthTexels, fieldBounds.heightTexels);
        }
        // Casters come from every loaded placement, not the culled scene: the
        // field is padded by the reach of a shadow precisely so a tower past
        // the screen edge can still throw one across it. Stamps that miss the
        // padded field entirely are dropped rather than drawn off its texture.
        shadowCasters = 0;
        const stamps: OccluderStamp[] = [];
        for (const placement of loadedPlacements) {
          const inField = placementOccluderStamps(placement).filter((stamp) =>
            stampIntersectsBounds(stamp, fieldRect),
          );
          if (inField.length === 0) {
            continue;
          }
          shadowCasters += 1;
          stamps.push(...inField);
        }
        this.#shadowCasterCount = shadowCasters;
        // Taller patches last: overlapping stamps keep the highest, which is
        // what a heightfield means.
        stamps.sort((left, right) => left.heightSteps - right.heightSteps);
        this.#occluderStamps = stamps;
        this.#heightFieldMaximum = stamps.at(-1)?.heightSteps ?? 0;
        this.#heightFieldOccluders.clear();
        for (const stamp of stamps) {
          const rect = occluderTexelRect(
            stamp,
            fieldBounds.originX,
            fieldBounds.originY,
            fieldBounds.texelsPerCell,
          );
          this.#heightFieldOccluders
            .rect(rect.x, rect.y, rect.width, rect.height)
            .fill({ color: encodeHeightColor(stamp.heightSteps) });
        }
        this.#app.renderer.render({
          container: this.#heightFieldRoot,
          target: this.#heightFieldTexture,
          clear: true,
        });
      } else {
        // The field did not rebuild, so the casters stamped into it stand.
        shadowCasters = this.#shadowCasterCount;
      }
      const fieldMaximumHeight = Math.max(1, this.#heightFieldMaximum);
      setLightApplyField(this.#lightApplyFilter, {
        originX: fieldBounds.originX,
        originY: fieldBounds.originY,
        texelsPerCell: fieldBounds.texelsPerCell,
        widthTexels: fieldBounds.widthTexels,
        heightTexels: fieldBounds.heightTexels,
        maximumReachCells: reachCells,
        maximumHeightSteps: fieldMaximumHeight,
        bias: shadowMarchBiasSteps,
        normalOffsetCells: shadowNormalOffsetCells,
        softness: this.#shadowSoftness,
      });

      const ambientColor = hexColorToRgb(this.#lighting.ambient.color);
      this.#lightMapBase.rect(0, 0, viewport.width, viewport.height).fill({
        color: [
          ambientColor[0] * this.#lighting.ambient.intensity,
          ambientColor[1] * this.#lighting.ambient.intensity,
          ambientColor[2] * this.#lighting.ambient.intensity,
        ],
      });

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
            this.#lightMapWorld.addChild(sprite);
            this.#emissiveSpritePool.set(placement.id, sprite);
          }
          sprite.visible = true;
          sprite.texture = emissiveRegion.texture;
          sprite.position.set(origin.x, origin.y);
          sprite.anchor.set(
            placement.anchor.x / placement.logicalSize.width,
            placement.anchor.y / placement.logicalSize.height,
          );
          sprite.scale.set(1 / emissiveRegion.pixelRatio);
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
      // per pixel. The apply filter reads it for every light, not only the
      // shadow-casting ones: unprojecting a pixel to the world point actually
      // drawn there and shading its wall face both start from the surface
      // under the pixel, so any light at all needs the map current.
      // Placements with an authored heightFrame draw it as a sprite (owner
      // tag applied via tint); the rest fall back to flat per-step cuboid
      // wall slabs (a canvas gradient would dither and stripe the shadow
      // test). Light changes leave it untouched; camera, chunk, texture, or
      // resize changes invalidate.
      const heightMapKey = `${this.#sceneKey}:${lightMapWidth}:${lightMapHeight}`;
      if (activeLights.length > 0 && this.#heightMapKey !== heightMapKey) {
        this.#heightMapKey = heightMapKey;
        this.#heightMapRoot.removeChildren();
        const usedHeightIds = new Set<string>();
        for (const { placement, style, top, origin, blockOrigin, bounds } of orderedGeometries) {
          if (heightlessRenderLayers.has(placement.renderLayer)) {
            continue;
          }
          usedHeightIds.add(placement.id);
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
            sprite.scale.set(1 / heightRegion.pixelRatio);
            this.#heightMapRoot.addChild(sprite);
            continue;
          }
          let graphics = this.#heightGraphicsPool.get(placement.id);
          if (graphics === undefined) {
            graphics = new Graphics();
            this.#heightGraphicsPool.set(placement.id, graphics);
          }
          graphics.clear();
          let lower = blockCorners(blockOrigin, bounds.widthCells, bounds.heightCells);
          for (let step = 0; step < style.heightSteps; step += 1) {
            const upper = blockCorners(
              { ...blockOrigin, z: blockOrigin.z + step + 1 },
              bounds.widthCells,
              bounds.heightCells,
            );
            const slabHeight = blockOrigin.z + step + 1;
            graphics
              .poly(polygonPoints([lower[1], lower[2], upper[2], upper[1]]))
              .fill({ color: encodeSurfaceColor(slabHeight, 'wallX') })
              .poly(polygonPoints([lower[2], lower[3], upper[3], upper[2]]))
              .fill({ color: encodeSurfaceColor(slabHeight, 'wallY') });
            lower = upper;
          }
          graphics.poly(polygonPoints(top)).fill({
            color: encodeSurfaceColor(blockOrigin.z + style.heightSteps, 'flat'),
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

      // Every light is evaluated per pixel against the height map and the
      // occluder field, alone, before being added to the accumulated map.
      for (const { light } of activeLights) {
        if (this.#debugOverlays.lightVectors && light.kind !== 'directional') {
          const ground = projection.project({ x: light.position.x, y: light.position.y, z: 0 });
          for (const { placement } of placements) {
            if (placement.lighting?.castsShadow !== true) {
              continue;
            }
            const centroid = footprintCentroid(placement);
            if (
              Math.hypot(centroid.x - light.position.x, centroid.y - light.position.y) >
              light.radiusCells
            ) {
              continue;
            }
            const caster = projection.project({
              x: centroid.x,
              y: centroid.y,
              z: placement.position.z,
            });
            this.#lightDebug
              .moveTo(ground.x, ground.y)
              .lineTo(caster.x, caster.y)
              .stroke({ color: light.color, alpha: 0.3, width: 1 });
          }
        }

        const direction = light.direction ?? { x: Math.SQRT1_2, y: Math.SQRT1_2 };
        const magnitude = Math.hypot(direction.x, direction.y) || 1;
        const lightColor = hexColorToRgb(light.color);
        setLightApplyLight(this.#lightApplyFilter, {
          kind:
            light.kind === 'directional'
              ? LIGHT_KIND_DIRECTIONAL
              : light.kind === 'spot'
                ? LIGHT_KIND_SPOT
                : LIGHT_KIND_POINT,
          x: light.position.x,
          y: light.position.y,
          z: light.position.z,
          radiusCells: light.radiusCells,
          intensity: light.intensity,
          quantizationBands: this.#lighting.quantizationBands,
          color: lightColor,
          directionX: direction.x / magnitude,
          directionY: direction.y / magnitude,
          cosHalfCone: Math.cos((((light.coneAngleDegrees ?? 60) / 2) * Math.PI) / 180),
          // Sun altitude as a slope: how much height a ray gains per cell.
          shadowSlope:
            light.kind === 'directional'
              ? Math.tan((Math.max(1, light.elevationDegrees ?? 45) * Math.PI) / 180)
              : 0,
          travelX: light.kind === 'directional' ? direction.x / magnitude : 0,
          travelY: light.kind === 'directional' ? direction.y / magnitude : 0,
          faceShadingStrength,
          shadowStrength: light.castsShadows ? shadowStrength : 0,
        });
        this.#app.renderer.render({
          container: this.#lightQuadRoot,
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
      this.#lastFieldRect = undefined;
    }

    // The occluder field is the one input to the shadow march with no pixels
    // of its own: it lives in world space, top down, while everything else on
    // screen is projected art. Drawing each patch as an iso quad at the height
    // it casts from is the only way to see what the rays are actually hitting.
    if (this.#debugOverlays.occluders) {
      for (const stamp of this.#occluderStamps) {
        const tint = occluderTint(stamp.heightSteps);
        this.#lightDebug
          .poly(
            polygonPoints(
              blockCorners(
                { x: stamp.x, y: stamp.y, z: stamp.heightSteps },
                stamp.widthCells,
                stamp.heightCells,
              ),
            ),
          )
          .fill({ color: tint, alpha: 0.28 })
          .stroke({ color: tint, alpha: 0.75, width: 1 });
      }
    }

    if (this.#debugOverlays.lighting) {
      for (const { light, polygon } of activeLights) {
        if (polygon === undefined) {
          continue;
        }
        // Cross marks the ground point the light stands over — the center of
        // its influence polygon — with a stem up to its elevation.
        const ground = projection.project({ x: light.position.x, y: light.position.y, z: 0 });
        const elevated = projection.project(light.position);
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
      shadowCasters,
      shadowTexelsPerCell: this.#shadowFieldTexelsPerCell,
      shadowReachCells: this.#shadowReachCells,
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

  // Pixi's `resizeTo` only listens for window resizes, and the host is a grid
  // cell between two panel rails: it changes size when a rail opens, with the
  // window untouched. Without this the canvas keeps the width it was born with
  // and the scene sits stretched under the rails.
  if (typeof ResizeObserver !== 'undefined') {
    new ResizeObserver(() => {
      app.resize();
    }).observe(host);
  }

  return new PixiGrayboxRenderer(app, initialCamera);
}
