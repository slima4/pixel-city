import {
  type AssetManifest,
  AssetRegistry,
  HttpAssetRepository,
  HttpWorldRepository,
  type LoadedWorldIndex,
} from '@pixel-city/content';
import {
  adjacentZoomLevel,
  CAMERA_CONSTRAINTS,
  type CameraState,
  createIsometricProjection,
  INITIAL_CAMERA_STATE,
  type Point2D,
  panCameraByScreenDelta,
  viewportToWorld,
  viewportWorldBounds,
  WORLD_CHUNK_SIZE_CELLS,
  WORLD_PROJECTION_CONFIG,
  zoomCameraAtViewportPoint,
} from '@pixel-city/domain';
import {
  createDenseGrayboxFixture,
  createGrayboxRenderer,
  createLightingFixtureState,
  createLightingGrayboxFixture,
  createOcclusionGrayboxFixture,
  DEFAULT_GRAYBOX_DEBUG_OVERLAYS,
  DEFAULT_SHADOW_SHADER,
  footprintBounds,
  type GrayboxDebugOverlays,
  type GrayboxDynamicLight,
  type GrayboxLightingState,
  type GrayboxPlacementInspection,
  type GrayboxRenderStats,
  type LightingFixtureTime,
  SHADOW_SHADER_IDS,
  SHADOW_SHADERS,
  type ShadowShaderId,
  sampleDayCycle,
} from '@pixel-city/renderer';
import { VisibleChunkRuntime, type VisibleChunkSnapshot } from '@pixel-city/world';

import { createManifestSession, type ManifestSession } from './manifest-session.js';
import { createGrayboxChunks, createGrayboxTextureBundles } from './render-view-model.js';
import { runLightingRendererBenchmark, runRendererBenchmark } from './renderer-benchmark.js';
import './styles.css';

function requireElement<T extends Element>(selector: string): T {
  const element = document.querySelector<T>(selector);

  if (element === null) {
    throw new Error(`Pixel City application shell is missing ${selector}.`);
  }

  return element;
}

function normalizeError(error: unknown): Error {
  return error instanceof Error ? error : new Error(String(error));
}

/**
 * Which panels and rails are folded is a working posture, not scene state: a
 * reload while chasing one bug should not hand back the panel that was in the
 * way. Storage is best-effort — a private window that refuses it just opens
 * every panel, which is the default anyway.
 */
const LAYOUT_STORAGE_KEY = 'pixel-city.debug-layout';

function readStoredLayout(): Record<string, boolean> {
  try {
    const stored: unknown = JSON.parse(window.localStorage.getItem(LAYOUT_STORAGE_KEY) ?? '{}');
    if (stored === null || typeof stored !== 'object') {
      return {};
    }
    return Object.fromEntries(
      Object.entries(stored as Record<string, unknown>).filter(
        (entry): entry is [string, boolean] => typeof entry[1] === 'boolean',
      ),
    );
  } catch {
    return {};
  }
}

function writeStoredLayout(layout: Readonly<Record<string, boolean>>): void {
  try {
    window.localStorage.setItem(LAYOUT_STORAGE_KEY, JSON.stringify(layout));
  } catch {
    // A full or blocked store costs the memory of the fold, nothing more.
  }
}

function setUpCollapsibleLayout(): void {
  const layout = readStoredLayout();
  const remember = (key: string, open: boolean): void => {
    layout[key] = open;
    writeStoredLayout(layout);
  };

  for (const panel of document.querySelectorAll<HTMLDetailsElement>('[data-collapsible]')) {
    const key = panel.dataset.collapsible;
    if (key === undefined) {
      continue;
    }
    const stored = layout[key];
    if (stored !== undefined) {
      panel.open = stored;
    }
    panel.addEventListener('toggle', () => remember(key, panel.open));
  }

  const railToggles = new Map<string, HTMLButtonElement>();
  for (const toggle of document.querySelectorAll<HTMLButtonElement>('[data-rail-toggle]')) {
    const side = toggle.dataset.railToggle;
    const rail = document.querySelector<HTMLElement>(`[data-rail="${side}"]`);
    if (side === undefined || rail === null) {
      continue;
    }
    const key = `rail.${side}`;
    const applyRail = (expanded: boolean): void => {
      rail.dataset.collapsed = expanded ? 'false' : 'true';
      toggle.setAttribute('aria-expanded', String(expanded));
      toggle.title = expanded ? `Collapse the ${side} panels` : `Expand the ${side} panels`;
    };
    applyRail(layout[key] ?? true);
    toggle.addEventListener('click', () => {
      const expanded = toggle.getAttribute('aria-expanded') !== 'true';
      applyRail(expanded);
      remember(key, expanded);
    });
    railToggles.set(side, toggle);
  }

  window.addEventListener('keydown', (event) => {
    const target = event.target;
    if (
      target instanceof HTMLInputElement ||
      target instanceof HTMLTextAreaElement ||
      target instanceof HTMLSelectElement ||
      (target instanceof HTMLElement && target.isContentEditable)
    ) {
      return;
    }
    const side = event.key === '[' ? 'left' : event.key === ']' ? 'right' : undefined;
    const toggle = side === undefined ? undefined : railToggles.get(side);
    if (toggle === undefined) {
      return;
    }
    toggle.click();
    event.preventDefault();
  });
}

const viewportElement = requireElement<HTMLElement>('#city-viewport');
const status = requireElement<HTMLElement>('#renderer-status');
const selectionStatus = requireElement<HTMLElement>('#selection-status');
const benchmarkStatus = requireElement<HTMLElement>('#benchmark-status');
const debugScenePanel = requireElement<HTMLElement>('#debug-scene-panel');
const debugSceneStatus = requireElement<HTMLElement>('#debug-scene-status');
const debugLightPanel = requireElement<HTMLElement>('#debug-light-panel');
const debugLightStatus = requireElement<HTMLElement>('#debug-light-status');
const inspectorPanel = requireElement<HTMLElement>('#inspector-panel');
const inspectorBody = requireElement<HTMLElement>('#inspector-body');
/** Holds the per-frame readouts, so refreshing them cannot disturb the editor. */
const inspectorReadouts = document.createElement('div');
const inspectorClose = requireElement<HTMLButtonElement>('#inspector-close');
const cycleToggle = requireElement<HTMLButtonElement>('#cycle-toggle');
const shadowShaderSelect = requireElement<HTMLSelectElement>('[data-shadow-shader]');
const cycleTimeInput = requireElement<HTMLInputElement>('[data-cycle-time]');
const cycleDaySecondsInput = requireElement<HTMLInputElement>('[data-cycle-day-seconds]');
const projection = createIsometricProjection(WORLD_PROJECTION_CONFIG);
const searchParameters = new URLSearchParams(window.location.search);
const debugScene = searchParameters.get('scene') === 'debug';
const requestedFixtureName = searchParameters.get('fixture');
// The pixel-art district is authored content: it loads from the world like any
// other chunk, so the only thing set up for it here is the camera and the light
// rig. `?scene=debug` alone opens it, because that is the scene worth looking at.
// The scale district is the same kind of scene as the lighting one — authored
// content loaded from the world — so it takes the same path and differs only in
// where the camera starts.
const scaleScene = searchParameters.get('scene') === 'scale';
const shophouseKitScene = searchParameters.get('scene') === 'kit';
const districtScene =
  scaleScene ||
  shophouseKitScene ||
  requestedFixtureName === 'pixelart' ||
  (debugScene && requestedFixtureName === null);
const fixtureName = districtScene ? undefined : requestedFixtureName;
const fixtureMode =
  fixtureName === 'dense' || fixtureName === 'occlusion' || fixtureName === 'lighting';
// Any panning scene can be benchmarked, not just the dense fixture: the scene a
// change is being judged in is the scene worth measuring it in.
const benchmarkRequested =
  (fixtureMode || districtScene) && searchParameters.get('benchmark') === '1';
const requestedLightingTime = searchParameters.get('time');
const lightingTime: LightingFixtureTime =
  requestedLightingTime === 'day' || requestedLightingTime === 'sunset'
    ? requestedLightingTime
    : 'night';
/**
 * Where each authored scene opens: the lighting district's foreground pair in
 * chunk 2,2, or the scale district's frontage in chunk 3,2 — centred on the
 * true-scale shophouse, with the scale-model buildings to its east.
 */
const districtCenter = shophouseKitScene
  ? { x: 171, y: 84, z: 0 }
  : scaleScene
    ? { x: 111, y: 74, z: 0 }
    : { x: 71, y: 75, z: 0 };
type SunMode = 'east' | 'west' | 'night';
const requestedSunMode = searchParameters.get('sun');
const initialSunMode: SunMode =
  requestedSunMode === 'west' || requestedSunMode === 'night' ? requestedSunMode : 'east';
const lightPanelActive =
  (fixtureName === 'lighting' || districtScene) &&
  !benchmarkRequested &&
  searchParameters.get('animate') !== '1';
let camera: CameraState = INITIAL_CAMERA_STATE;
let activePointerId: number | undefined;
let chunkSnapshot: VisibleChunkSnapshot = { loaded: [], loadingKeys: [], failures: [] };
let previousPointer: Point2D | undefined;
let dragDistance = 0;
let assetLoadFailure: Error | undefined;
let loadedBundleCount = 0;
let denseObjectCount: number | undefined;
let fixtureLabel = '';
let fixtureChunkCount = 0;
let worldId = 'loading';
let worldChunkSize = WORLD_CHUNK_SIZE_CELLS;
let renderStats: GrayboxRenderStats = {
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
  shadowTexelsPerCell: 4,
  shadowReachCells: 32,
};
let interactiveLighting: GrayboxLightingState | undefined;
let baseFixtureLights: readonly GrayboxDynamicLight[] = [];
interface WorldCellBounds {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
}

/**
 * Where the cursor light is allowed to go, in world cells.
 *
 * A fixture builds its placements outside any chunk grid, so it keeps this
 * fixed box. A loaded world replaces it with the extent of the chunks it holds,
 * which follows the camera as sections load and unload: the light crosses into
 * the next section with the pointer, and stops only at the edge of ground that
 * exists — a light out in unloaded space lights nothing and casts nothing while
 * still reading as a live light in the panel.
 *
 * Undefined until a world has chunks to speak for: the first snapshot arrives
 * before any chunk has been fetched, and holding the light to a box no loaded
 * ground stands behind would pin it to a corner of the map for as long as the
 * fetch takes.
 */
let interactiveLightBounds: WorldCellBounds | undefined = {
  minX: -8,
  minY: -8,
  maxX: 24,
  maxY: 24,
};
/** Whether those bounds are currently holding the light back from the pointer. */
let interactiveLightClamped = false;

function loadedChunkBounds(
  snapshot: Readonly<VisibleChunkSnapshot>,
  chunkSizeCells: number,
): WorldCellBounds | undefined {
  if (snapshot.loaded.length === 0) {
    return undefined;
  }
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const { descriptor } of snapshot.loaded) {
    minX = Math.min(minX, descriptor.x * chunkSizeCells);
    minY = Math.min(minY, descriptor.y * chunkSizeCells);
    maxX = Math.max(maxX, (descriptor.x + 1) * chunkSizeCells);
    maxY = Math.max(maxY, (descriptor.y + 1) * chunkSizeCells);
  }
  return { minX, minY, maxX, maxY };
}
const lightSettings = {
  sun: {
    enabled: initialSunMode !== 'night',
    azimuthDegrees: initialSunMode === 'west' ? 180 : 0,
    elevationDegrees: 35,
    // Day ambient plus sun stays at ~1.0: the light map clips above that,
    // which hides face shading and flattens shadow contrast.
    intensity: 0.6,
    color: initialSunMode === 'west' ? '#ff9566' : '#ffd27a',
    castsShadows: true,
  },
  cursor: {
    follow: debugScene || districtScene,
    intensity: 0.5,
    radiusCells: 4,
    heightCells: 4,
    color: '#ffb65c',
    castsShadows: true,
  },
  ambient: { color: '#263451', intensity: 0.22 },
  quantizationBands: 6,
  // Occluder-field resolution as a power of two: 2 means 4 texels per cell.
  shadow: { detail: 2, softness: 0.12, shader: DEFAULT_SHADOW_SHADER as ShadowShaderId },
};
let cycleRunning = false;
let cycleTimeHours = 12;
let cycleDaySeconds = 60;
let cycleFrame: number | undefined;
let cycleLastTimestamp: number | undefined;

function formatCycleClock(timeHours: number): string {
  const totalMinutes = Math.floor(timeHours * 60) % (24 * 60);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}
let pendingInteractiveLightPosition: { x: number; y: number } | undefined;
let interactiveLightFrame: number | undefined;
let inspectedPlacementId: string | undefined;
// Rebound once the renderer exists; updateStatus keeps the panel live.
let refreshInspector: () => void = () => undefined;

function formatWorldNumber(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(2);
}

function formatWorldPoint(point: Readonly<{ x: number; y: number; z: number }>): string {
  return `${formatWorldNumber(point.x)}, ${formatWorldNumber(point.y)}, ${formatWorldNumber(point.z)}`;
}

function inspectorSection(title: string): { section: HTMLElement; list: HTMLElement } {
  const section = document.createElement('section');
  section.className = 'inspector-section';
  const heading = document.createElement('h3');
  heading.textContent = title;
  const list = document.createElement('dl');
  section.append(heading, list);
  return { section, list };
}

function inspectorRow(list: HTMLElement, label: string, value: string, muted = false): void {
  const row = document.createElement('div');
  const term = document.createElement('dt');
  term.textContent = label;
  const detail = document.createElement('dd');
  detail.textContent = value;
  if (muted) {
    detail.className = 'inspector-muted';
  }
  row.append(term, detail);
  list.append(row);
}

function inspectorPlacementSection(inspection: Readonly<GrayboxPlacementInspection>): HTMLElement {
  const { placement } = inspection;
  const { section, list } = inspectorSection('Placement');
  inspectorRow(list, 'ID', placement.id);
  inspectorRow(list, 'Asset', placement.assetId);
  inspectorRow(
    list,
    'Kind',
    placement.tags !== undefined && placement.tags.length > 0
      ? `${placement.kind} · ${placement.tags.join(', ')}`
      : placement.kind,
  );
  inspectorRow(list, 'Layer', `${placement.renderLayer} · bias ${placement.sortBias}`);
  inspectorRow(list, 'Position', formatWorldPoint(placement.position));
  const bounds = footprintBounds(placement.footprint);
  inspectorRow(
    list,
    'Footprint',
    `${placement.footprint.length} cells · ${bounds.widthCells}×${bounds.heightCells} block`,
  );
  inspectorRow(
    list,
    'Art',
    `${placement.logicalSize.width}×${placement.logicalSize.height} px · anchor ${placement.anchor.x}, ${placement.anchor.y}`,
  );
  inspectorRow(
    list,
    'Frame',
    placement.frame === undefined
      ? 'none — fallback cuboid'
      : `${placement.frame.atlasId} : ${placement.frame.regionId}`,
    placement.frame === undefined,
  );
  if (placement.heightFrame !== undefined) {
    inspectorRow(
      list,
      'Height map',
      `${placement.heightFrame.atlasId} : ${placement.heightFrame.regionId}`,
    );
  }
  if (placement.emissiveFrame !== undefined) {
    inspectorRow(
      list,
      'Emissive map',
      `${placement.emissiveFrame.atlasId} : ${placement.emissiveFrame.regionId}`,
    );
  }
  if (placement.tint !== undefined) {
    inspectorRow(list, 'Tint', placement.tint);
  }
  for (const part of placement.renderParts ?? []) {
    inspectorRow(
      list,
      `Part ${part.partId}`,
      `${part.renderLayer ?? placement.renderLayer} · bias ${part.sortBias ?? 0} · offset ${formatWorldPoint(part.sortOffset)}`,
    );
  }
  inspectorRow(
    list,
    'On screen',
    inspection.visibleOnScreen ? 'yes' : 'culled',
    !inspection.visibleOnScreen,
  );
  return section;
}

function inspectorShadowSection(inspection: Readonly<GrayboxPlacementInspection>): HTMLElement {
  const { section, list } = inspectorSection('Shadows');
  const lighting = inspection.placement.lighting;
  const casts = lighting?.castsShadow === true;
  inspectorRow(list, 'Casts shadow', casts ? 'yes' : 'no', !casts);
  if (lighting?.shadowMasses !== undefined) {
    // Quarter-cell masses print as 2.5399999999 without this.
    const number = (value: number): string => String(Number(value.toFixed(2)));
    lighting.shadowMasses.forEach((mass, index) => {
      inspectorRow(
        list,
        `Mass ${index}`,
        `${number(mass.widthCells)}×${number(mass.heightCells)} cells at ${number(mass.minX)}, ${number(mass.minY)} · base ${number(mass.baseSteps)} · height ${number(mass.heightSteps)}${mass.occludes === false ? ' · lets light through' : ''}`,
      );
    });
  }
  if (lighting?.shadowHeightSteps !== undefined) {
    const superseded = lighting.shadowMasses !== undefined;
    inspectorRow(
      list,
      'Fallback height',
      `${lighting.shadowHeightSteps} steps over footprint${superseded ? ' · inactive while masses exist' : ''}`,
      superseded,
    );
  }
  if (casts) {
    inspectorRow(
      list,
      'Field stamps',
      `${inspection.occluderStamps.length} stamped · ${inspection.stampsInField} in current field`,
    );
  }
  return section;
}

function inspectorLightSection(inspection: Readonly<GrayboxPlacementInspection>): HTMLElement {
  const { section, list } = inspectorSection('Lights');
  const { placement } = inspection;
  inspectorRow(
    list,
    'Ambient',
    `${inspection.ambient.color} · ${inspection.ambient.intensity.toFixed(2)}`,
  );
  const emissive = placement.lighting?.emissive;
  inspectorRow(
    list,
    'Emissive',
    emissive === undefined
      ? 'none'
      : `${emissive.color} · ${emissive.intensity.toFixed(2)} · burning ×${inspection.emissiveFactor.toFixed(2)}`,
    emissive === undefined,
  );
  for (const emitter of placement.lighting?.emitters ?? []) {
    inspectorRow(
      list,
      `Emitter ${emitter.id}`,
      `${emitter.kind} · ${emitter.color} · i ${emitter.intensity.toFixed(2)} · r ${emitter.radiusCells}${emitter.castsShadows === true ? ' · casts' : ''}${emitter.activeBelowAmbient === undefined ? '' : ` · below ambient ${emitter.activeBelowAmbient}`}`,
    );
  }
  const reaching = inspection.lights.filter(({ reaches }) => reaches);
  inspectorRow(
    list,
    'Reached by',
    `${reaching.length} of ${inspection.lights.length} active lights`,
    reaching.length === 0,
  );
  for (const influence of reaching) {
    const { light } = influence;
    inspectorRow(
      list,
      light.id,
      `${light.kind} · ${light.color} · i ${light.intensity.toFixed(2)}${influence.distanceCells === undefined ? '' : ` · d ${influence.distanceCells.toFixed(1)}`}${light.castsShadows ? ' · shadows' : ''}`,
    );
  }
  return section;
}

/**
 * The manifest section is a live editor, so it is built once per asset and left
 * alone: rebuilding it on the inspector's per-frame refresh would take the
 * controls out from under the pointer holding one.
 */
let manifestSectionAssetId: string | undefined;
let manifestSectionElement: HTMLElement | undefined;
let manifestSession: ManifestSession | undefined;

function buildFixtureManifestSection(assetId: string): HTMLElement {
  const section = document.createElement('section');
  section.className = 'inspector-section';
  const heading = document.createElement('h3');
  heading.textContent = 'Manifest';
  const note = document.createElement('p');
  note.className = 'inspector-muted';
  note.textContent = `No manifest — ${assetId} is built by a fixture.`;
  section.append(heading, note);
  return section;
}

/**
 * A fixture's placements are built in code rather than loaded from chunks, so
 * editing the manifest they name would change nothing on screen. Those scenes
 * read the document instead of editing it.
 */
function buildReadOnlyManifestSection(manifest: Readonly<AssetManifest>): HTMLElement {
  const section = document.createElement('section');
  section.className = 'inspector-section';
  const heading = document.createElement('h3');
  heading.textContent = 'Manifest · read only';
  const pre = document.createElement('pre');
  pre.textContent = JSON.stringify(manifest, undefined, 2);
  section.append(heading, pre);
  return section;
}

/**
 * Rebound once a scene has an asset registry: to the editor for the world,
 * which is the only scene whose placements a manifest edit can redraw, and to a
 * readout for the fixtures that load one. The occlusion fixture has no registry
 * at all and keeps the note this starts as.
 */
let buildManifestSection: (assetId: string) => HTMLElement = buildFixtureManifestSection;

function inspectorManifestSection(assetId: string): HTMLElement {
  if (manifestSectionElement !== undefined && manifestSectionAssetId === assetId) {
    return manifestSectionElement;
  }
  const section = buildManifestSection(assetId);
  manifestSectionAssetId = assetId;
  manifestSectionElement = section;
  return section;
}

function setDebugValue(key: string, value: string): void {
  const element = document.querySelector<HTMLElement>(`[data-debug-value="${key}"]`);
  if (element !== null) {
    element.textContent = value;
  }
}

function setLightValue(key: string, value: string): void {
  const element = document.querySelector<HTMLElement>(`[data-light-value="${key}"]`);
  if (element !== null) {
    element.textContent = value;
  }
}

function formatLightSetting(path: string, value: number): string {
  switch (path) {
    case 'sun.azimuthDegrees':
    case 'sun.elevationDegrees':
      return `${value.toFixed(0)}°`;
    case 'quantizationBands':
      return value.toFixed(0);
    case 'shadow.detail':
      return `${2 ** value} / cell`;
    case 'shadow.softness':
      return value === 0 ? 'hard' : value.toFixed(2);
    case 'cursor.radiusCells':
    case 'cursor.heightCells':
      return value.toFixed(1);
    default:
      return value.toFixed(2);
  }
}

function updateLightOutput(input: HTMLInputElement): void {
  const output = input.parentElement?.querySelector('output');
  if (output === null || output === undefined) {
    return;
  }
  output.textContent = formatLightSetting(
    input.dataset.lightSetting ?? '',
    Number.parseFloat(input.value),
  );
}

function updateDebugLight(): void {
  if (!lightPanelActive) {
    return;
  }
  const sun = interactiveLighting?.lights.find((light) => light.id === 'debug.sun');
  const cursor = interactiveLighting?.lights[0];
  setLightValue(
    'sun',
    sun === undefined
      ? 'off'
      : `directional · az ${lightSettings.sun.azimuthDegrees.toFixed(0)}° · alt ${lightSettings.sun.elevationDegrees.toFixed(0)}°`,
  );
  setLightValue(
    'cursor',
    cursor === undefined
      ? '—'
      : // A light that stops short of the pointer says why: without this the
        // bounds are invisible and read as the light having frozen. A pinned
        // light answers to no pointer, so the note goes with the following.
        `x ${cursor.position.x.toFixed(1)} · y ${cursor.position.y.toFixed(1)} · z ${cursor.position.z.toFixed(1)} · ${lightSettings.cursor.follow ? 'follow' : 'pinned'}${lightSettings.cursor.follow && interactiveLightClamped ? ' · held at loaded edge' : ''}`,
  );
  setLightValue(
    'lights',
    `${renderStats.activeLights} active · ${renderStats.shadowCastingLights} casting shadows`,
  );
  setLightValue('shadows', `${renderStats.shadowCasters} casters`);
  setLightValue(
    'field',
    `${renderStats.shadowTexelsPerCell}/cell · reach ${renderStats.shadowReachCells} cells`,
  );
  setLightValue('shader', SHADOW_SHADERS[lightSettings.shadow.shader].label);
  debugLightStatus.textContent = `${renderStats.activeLights} lights · ${renderStats.shadowCasters} shadow casters`;
}

function updateDebugScene(): void {
  if (!debugScene) {
    return;
  }
  const enabledOverlays = [...document.querySelectorAll<HTMLInputElement>('[data-debug-overlay]')]
    .filter((input) => input.checked)
    .map((input) => input.dataset.debugOverlay)
    .filter((value): value is string => value !== undefined);
  const loadedChunks = fixtureMode ? fixtureChunkCount : chunkSnapshot.loaded.length;
  const chunkState = fixtureMode
    ? `${loadedChunks} fixture`
    : `${loadedChunks} loaded · ${chunkSnapshot.loadingKeys.length} loading · ${chunkSnapshot.failures.length} failed`;
  const textureKiB = renderStats.estimatedTextureBytes / 1024;
  setDebugValue(
    'scene',
    `${fixtureLabel || 'world'} · ${benchmarkRequested ? 'benchmark' : 'live'}`,
  );
  setDebugValue(
    'world',
    `${worldId} · ${WORLD_PROJECTION_CONFIG.tileWidthPixels}×${WORLD_PROJECTION_CONFIG.tileHeightPixels} iso · ${worldChunkSize}×${worldChunkSize} chunks`,
  );
  setDebugValue(
    'camera',
    `x ${camera.target.x.toFixed(2)} · y ${camera.target.y.toFixed(2)} · z ${camera.target.z.toFixed(2)} · ${camera.zoom}×`,
  );
  // The drawn area, not the window: the rails take their width out of the
  // canvas, so the two stopped being the same number.
  setDebugValue(
    'viewport',
    `${viewportElement.clientWidth}×${viewportElement.clientHeight} · DPR ${window.devicePixelRatio.toFixed(2)}`,
  );
  setDebugValue('chunks', chunkState);
  setDebugValue('placements', `${renderStats.sourcePlacements.toLocaleString()} source`);
  setDebugValue(
    'visibility',
    `${renderStats.visiblePlacements.toLocaleString()} visible · ${renderStats.culledPlacements.toLocaleString()} culled`,
  );
  setDebugValue(
    'textures',
    `${renderStats.texturedPlacements.toLocaleString()} textured · ${renderStats.fallbackPlacements.toLocaleString()} fallback · ${loadedBundleCount} bundles`,
  );
  setDebugValue('memory', `${textureKiB.toFixed(1)} KiB · ${renderStats.textureAtlases} atlases`);
  setDebugValue(
    'lighting',
    `${renderStats.activeLights} active · ${renderStats.shadowCastingLights} shadow · ${renderStats.shadowCasters} casters${interactiveLighting === undefined ? '' : ` · cursor x ${interactiveLighting.lights[0]?.position.x.toFixed(1) ?? '—'} y ${interactiveLighting.lights[0]?.position.y.toFixed(1) ?? '—'}`}`,
  );
  setDebugValue('redraw', `${renderStats.redrawDurationMs.toFixed(2)} ms`);
  setDebugValue('overlays', enabledOverlays.length > 0 ? enabledOverlays.join(', ') : 'none');
  setDebugValue('selection', selectionStatus.textContent ?? '—');
  debugSceneStatus.textContent = `live · ${renderStats.redrawDurationMs.toFixed(2)} ms last redraw`;
}

function updateStatus(worldX = camera.target.x, worldY = camera.target.y): void {
  updateDebugScene();
  updateDebugLight();
  refreshInspector();
  // Every count in the long status line is already a row in the debug scene
  // table, so the header drops to the camera reading the table does not carry.
  if (!debugScenePanel.hidden) {
    const failures =
      chunkSnapshot.failures.length > 0 ? ` · ${chunkSnapshot.failures.length} chunk failed` : '';
    const assetFailure = assetLoadFailure === undefined ? '' : ' · asset metadata failed';
    status.textContent = `x ${worldX.toFixed(2)} · y ${worldY.toFixed(2)} · zoom ${camera.zoom}× · ${renderStats.redrawDurationMs.toFixed(1)} ms${failures}${assetFailure}`;
    return;
  }
  if (denseObjectCount !== undefined) {
    const textureKiB = renderStats.estimatedTextureBytes / 1024;
    const lightingStatus =
      renderStats.activeLights > 0
        ? ` · ${renderStats.activeLights} lights · ${renderStats.shadowCasters} casters`
        : '';
    status.textContent = `x ${worldX.toFixed(2)} · y ${worldY.toFixed(2)} · zoom ${camera.zoom}× · ${fixtureLabel} ${renderStats.visiblePlacements.toLocaleString()}/${denseObjectCount.toLocaleString()} visible · ${renderStats.texturedPlacements.toLocaleString()} textured · ${textureKiB.toFixed(0)} KiB${lightingStatus} · ${renderStats.redrawDurationMs.toFixed(1)} ms`;
    return;
  }

  const chunkFailures =
    chunkSnapshot.failures.length > 0 ? ` · ${chunkSnapshot.failures.length} chunk failed` : '';
  const assetFailure = assetLoadFailure === undefined ? '' : ' · asset metadata failed';
  const textureKiB = renderStats.estimatedTextureBytes / 1024;
  status.textContent = `x ${worldX.toFixed(2)} · y ${worldY.toFixed(2)} · zoom ${camera.zoom}× · ${chunkSnapshot.loaded.length} loaded · ${renderStats.visiblePlacements}/${renderStats.sourcePlacements} visible · ${renderStats.texturedPlacements} textured · ${loadedBundleCount} bundles · ${textureKiB.toFixed(0)} KiB · ${renderStats.redrawDurationMs.toFixed(1)} ms${chunkFailures}${assetFailure}`;
}

function debugOverlayKey(value: string | undefined): keyof GrayboxDebugOverlays | undefined {
  switch (value) {
    case 'coordinates':
    case 'chunks':
    case 'anchors':
    case 'footprints':
    case 'bounds':
    case 'sortOrder':
    case 'lighting':
    case 'lightVectors':
    case 'occluders':
      return value;
    default:
      return undefined;
  }
}

function assertAcceptedWorldContract(world: Readonly<LoadedWorldIndex>): void {
  const { projection: worldProjection } = world.index;
  if (
    worldProjection.tileWidthPixels !== WORLD_PROJECTION_CONFIG.tileWidthPixels ||
    worldProjection.tileHeightPixels !== WORLD_PROJECTION_CONFIG.tileHeightPixels ||
    worldProjection.elevationStepPixels !== WORLD_PROJECTION_CONFIG.elevationStepPixels ||
    world.index.chunkSizeCells !== WORLD_CHUNK_SIZE_CELLS
  ) {
    throw new Error(`World ${world.index.worldId} does not use the accepted projection contract.`);
  }
}

try {
  status.textContent = 'Loading prototype world…';
  const worldRepository = new HttpWorldRepository();
  const loadedWorld = await worldRepository.loadWorld(
    new URL('/prototype/world.json', window.location.href),
  );
  assertAcceptedWorldContract(loadedWorld);
  worldId = loadedWorld.index.worldId;
  worldChunkSize = loadedWorld.index.chunkSizeCells;
  camera = {
    target: loadedWorld.index.initialView.position,
    zoom: loadedWorld.index.initialView.zoom,
  };
  const initialCamera = camera;
  const renderer = await createGrayboxRenderer(viewportElement, camera);
  const rebuildLighting = (): void => {
    const cursorBase = interactiveLighting?.lights[0];
    if (interactiveLighting === undefined || cursorBase === undefined) {
      return;
    }
    const azimuthRadians = (lightSettings.sun.azimuthDegrees * Math.PI) / 180;
    const lights: GrayboxDynamicLight[] = [
      {
        id: cursorBase.id,
        kind: 'point',
        position: {
          x: cursorBase.position.x,
          y: cursorBase.position.y,
          z: lightSettings.cursor.heightCells,
        },
        color: lightSettings.cursor.color,
        intensity: lightSettings.cursor.intensity,
        radiusCells: lightSettings.cursor.radiusCells,
        castsShadows: lightSettings.cursor.castsShadows,
      },
      ...baseFixtureLights,
      ...(lightSettings.sun.enabled
        ? [
            {
              id: 'debug.sun',
              kind: 'directional' as const,
              position: { x: 0, y: 0, z: 0 },
              // Light travels away from the sun's compass position.
              direction: {
                x: -Math.cos(azimuthRadians),
                y: -Math.sin(azimuthRadians),
              },
              elevationDegrees: Math.max(1, lightSettings.sun.elevationDegrees),
              color: lightSettings.sun.color,
              intensity: lightSettings.sun.intensity,
              radiusCells: 64,
              castsShadows: lightSettings.sun.castsShadows,
            },
          ]
        : []),
    ];
    interactiveLighting = {
      ambient: { ...lightSettings.ambient },
      quantizationBands: lightSettings.quantizationBands,
      lights,
    };
    renderer.setLighting(interactiveLighting);
    updateDebugScene();
    updateDebugLight();
  };
  const renderInspector = (): void => {
    if (inspectedPlacementId === undefined) {
      inspectorPanel.hidden = true;
      return;
    }
    const inspection = renderer.inspectPlacement(inspectedPlacementId);
    if (inspection === undefined) {
      // The placement's chunk unloaded from under the selection.
      inspectorPanel.hidden = true;
      return;
    }
    inspectorPanel.hidden = false;
    // The readouts are rebuilt every frame; the manifest editor is not, and is
    // not re-attached either. Taking a live control out of the document and
    // putting it back releases the pointer holding it, which ends a slider drag
    // a frame after it starts.
    inspectorReadouts.replaceChildren(
      inspectorPlacementSection(inspection),
      inspectorShadowSection(inspection),
      inspectorLightSection(inspection),
    );
    const manifestSection = inspectorManifestSection(inspection.placement.assetId);
    if (manifestSection.parentElement !== inspectorBody) {
      inspectorBody.replaceChildren(inspectorReadouts, manifestSection);
    }
  };
  refreshInspector = (): void => {
    if (inspectedPlacementId !== undefined) {
      renderInspector();
    }
  };
  inspectorClose.addEventListener('click', (event) => {
    // The close button lives in the panel's summary, where a click would
    // otherwise fold the panel on its way to closing it.
    event.preventDefault();
    inspectedPlacementId = undefined;
    renderer.setSelectedPlacement(undefined);
    selectionStatus.textContent = 'Nothing selected';
    renderInspector();
    updateDebugScene();
  });
  const syncLightInputs = (): void => {
    for (const input of debugLightPanel.querySelectorAll<HTMLInputElement>(
      '[data-light-setting]',
    )) {
      switch (input.dataset.lightSetting) {
        case 'sun.enabled':
          input.checked = lightSettings.sun.enabled;
          break;
        case 'sun.azimuthDegrees':
          input.value = String(lightSettings.sun.azimuthDegrees);
          break;
        case 'sun.elevationDegrees':
          input.value = String(lightSettings.sun.elevationDegrees);
          break;
        case 'sun.intensity':
          input.value = String(lightSettings.sun.intensity);
          break;
        case 'sun.color':
          input.value = lightSettings.sun.color;
          break;
        case 'sun.castsShadows':
          input.checked = lightSettings.sun.castsShadows;
          break;
        case 'cursor.follow':
          input.checked = lightSettings.cursor.follow;
          break;
        case 'cursor.intensity':
          input.value = String(lightSettings.cursor.intensity);
          break;
        case 'cursor.radiusCells':
          input.value = String(lightSettings.cursor.radiusCells);
          break;
        case 'cursor.heightCells':
          input.value = String(lightSettings.cursor.heightCells);
          break;
        case 'cursor.color':
          input.value = lightSettings.cursor.color;
          break;
        case 'cursor.castsShadows':
          input.checked = lightSettings.cursor.castsShadows;
          break;
        case 'ambient.intensity':
          input.value = String(lightSettings.ambient.intensity);
          break;
        case 'ambient.color':
          input.value = lightSettings.ambient.color;
          break;
        case 'quantizationBands':
          input.value = String(lightSettings.quantizationBands);
          break;
        case 'shadow.detail':
          input.value = String(lightSettings.shadow.detail);
          break;
        case 'shadow.softness':
          input.value = String(lightSettings.shadow.softness);
          break;
        default:
          break;
      }
      if (input.type === 'range') {
        updateLightOutput(input);
      }
    }
  };
  const updateCycleOutputs = (): void => {
    cycleTimeInput.value = String(Math.round(cycleTimeHours * 10) / 10);
    cycleDaySecondsInput.value = String(cycleDaySeconds);
    const clock = document.querySelector<HTMLElement>('[data-cycle-clock]');
    if (clock !== null) {
      clock.textContent = formatCycleClock(cycleTimeHours);
    }
    const speed = document.querySelector<HTMLElement>('[data-cycle-speed]');
    if (speed !== null) {
      speed.textContent = `${cycleDaySeconds}s`;
    }
  };
  const applyCycleSample = (): void => {
    const sample = sampleDayCycle(cycleTimeHours);
    lightSettings.sun.enabled = sample.sunAboveHorizon;
    lightSettings.sun.azimuthDegrees = Math.round(sample.sunAzimuthDegrees * 10) / 10;
    lightSettings.sun.elevationDegrees = Math.round(sample.sunElevationDegrees * 10) / 10;
    lightSettings.sun.intensity = Math.round(sample.sunIntensity * 100) / 100;
    lightSettings.sun.color = sample.sunColor;
    lightSettings.ambient = {
      color: sample.ambientColor,
      intensity: Math.round(sample.ambientIntensity * 100) / 100,
    };
    syncLightInputs();
    updateCycleOutputs();
    rebuildLighting();
  };
  const stopCycle = (): void => {
    cycleRunning = false;
    cycleLastTimestamp = undefined;
    if (cycleFrame !== undefined) {
      cancelAnimationFrame(cycleFrame);
      cycleFrame = undefined;
    }
    cycleToggle.textContent = 'Play';
  };
  const cycleTick = (timestamp: number): void => {
    cycleFrame = undefined;
    if (!cycleRunning) {
      return;
    }
    if (cycleLastTimestamp !== undefined) {
      const deltaSeconds = (timestamp - cycleLastTimestamp) / 1000;
      cycleTimeHours = (cycleTimeHours + (deltaSeconds * 24) / cycleDaySeconds) % 24;
    }
    cycleLastTimestamp = timestamp;
    applyCycleSample();
    cycleFrame = requestAnimationFrame(cycleTick);
  };
  const startCycle = (): void => {
    if (cycleRunning) {
      return;
    }
    cycleRunning = true;
    cycleLastTimestamp = undefined;
    cycleToggle.textContent = 'Pause';
    cycleFrame = requestAnimationFrame(cycleTick);
  };
  const toggleCycle = (): void => {
    if (cycleRunning) {
      stopCycle();
    } else {
      startCycle();
    }
  };
  const applyLightInput = (input: HTMLInputElement): void => {
    const settingPath = input.dataset.lightSetting;
    // Manual sun or ambient edits take over from the running simulation.
    if (
      cycleRunning &&
      settingPath !== undefined &&
      (settingPath.startsWith('sun.') || settingPath.startsWith('ambient.'))
    ) {
      stopCycle();
    }
    const numeric = Number.parseFloat(input.value);
    switch (input.dataset.lightSetting) {
      case 'sun.enabled':
        lightSettings.sun.enabled = input.checked;
        break;
      case 'sun.azimuthDegrees':
        lightSettings.sun.azimuthDegrees = numeric;
        break;
      case 'sun.elevationDegrees':
        lightSettings.sun.elevationDegrees = numeric;
        break;
      case 'sun.intensity':
        lightSettings.sun.intensity = numeric;
        break;
      case 'sun.color':
        lightSettings.sun.color = input.value;
        break;
      case 'sun.castsShadows':
        lightSettings.sun.castsShadows = input.checked;
        break;
      case 'cursor.follow':
        lightSettings.cursor.follow = input.checked;
        break;
      case 'cursor.intensity':
        lightSettings.cursor.intensity = numeric;
        break;
      case 'cursor.radiusCells':
        lightSettings.cursor.radiusCells = numeric;
        break;
      case 'cursor.heightCells':
        lightSettings.cursor.heightCells = numeric;
        break;
      case 'cursor.color':
        lightSettings.cursor.color = input.value;
        break;
      case 'cursor.castsShadows':
        lightSettings.cursor.castsShadows = input.checked;
        break;
      case 'ambient.intensity':
        lightSettings.ambient = { ...lightSettings.ambient, intensity: numeric };
        break;
      case 'ambient.color':
        lightSettings.ambient = { ...lightSettings.ambient, color: input.value };
        break;
      case 'quantizationBands':
        lightSettings.quantizationBands = Math.round(numeric);
        break;
      case 'shadow.detail':
      case 'shadow.softness': {
        if (settingPath === 'shadow.detail') {
          lightSettings.shadow.detail = Math.round(numeric);
        } else {
          lightSettings.shadow.softness = numeric;
        }
        renderer.setShadowQuality({
          texelsPerCell: 2 ** lightSettings.shadow.detail,
          softness: lightSettings.shadow.softness,
        });
        updateLightOutput(input);
        updateDebugLight();
        return;
      }
      default:
        return;
    }
    if (input.type === 'range') {
      updateLightOutput(input);
    }
    rebuildLighting();
  };
  const applySunPreset = (mode: SunMode): void => {
    stopCycle();
    if (mode === 'night') {
      lightSettings.sun.enabled = false;
      lightSettings.ambient = { color: '#263451', intensity: 0.22 };
    } else {
      lightSettings.sun.enabled = true;
      lightSettings.sun.azimuthDegrees = mode === 'east' ? 0 : 180;
      lightSettings.sun.elevationDegrees = 35;
      lightSettings.sun.intensity = 0.6;
      lightSettings.sun.color = mode === 'east' ? '#ffd27a' : '#ff9566';
      lightSettings.ambient =
        mode === 'east'
          ? { color: '#fff0cf', intensity: 0.4 }
          : { color: '#d98262', intensity: 0.4 };
    }
    syncLightInputs();
    rebuildLighting();
  };
  // The graybox fixtures are diagrams, so they open fully annotated. The
  // district is art standing on 400 paving tiles: the per-placement overlays
  // bury it, and drawing an anchor, a footprint diamond, two bounds rectangles
  // and a sort marker for each of 408 placements costs several times what the
  // scene itself does to draw. Everything stays one keypress away.
  let debugOverlays: GrayboxDebugOverlays = !debugScene
    ? { ...DEFAULT_GRAYBOX_DEBUG_OVERLAYS }
    : districtScene
      ? {
          coordinates: false,
          chunks: false,
          anchors: false,
          footprints: false,
          bounds: false,
          sortOrder: false,
          lighting: true,
          lightVectors: false,
          occluders: false,
        }
      : {
          coordinates: true,
          chunks: true,
          anchors: true,
          footprints: true,
          bounds: true,
          sortOrder: true,
          lighting: true,
          lightVectors: false,
          occluders: false,
        };
  debugScenePanel.hidden = !debugScene;
  debugLightPanel.hidden = !lightPanelActive;
  setUpCollapsibleLayout();
  if (debugScene) {
    document.body.dataset.debugScene = 'true';
  }
  if (lightPanelActive) {
    document.body.dataset.lightPanel = 'true';
    updateCycleOutputs();
  }
  for (const input of document.querySelectorAll<HTMLInputElement>('[data-debug-overlay]')) {
    const key = debugOverlayKey(input.dataset.debugOverlay);
    if (key !== undefined) {
      input.checked = debugOverlays[key];
    }
  }
  renderer.setDebugOverlays(debugOverlays);
  for (const input of document.querySelectorAll<HTMLInputElement>('[data-debug-overlay]')) {
    input.addEventListener('change', () => {
      const key = debugOverlayKey(input.dataset.debugOverlay);
      if (key === undefined) {
        return;
      }
      debugOverlays = { ...debugOverlays, [key]: input.checked };
      renderer.setDebugOverlays(debugOverlays);
    });
  }
  renderer.onStatsChange((stats) => {
    renderStats = stats;
    updateStatus();
  });
  let synchronizeVisibleChunks = (): void => undefined;
  // Benchmarks must sample a drawn scene, and world chunks arrive over the
  // network, so the run waits for the first successful setChunks.
  let markSceneReady = (): void => undefined;
  const sceneReady = new Promise<void>((resolve) => {
    markSceneReady = (): void => {
      resolve();
    };
  });
  /** Seeds the cursor light and the debug panel from a fixture light state. */
  const adoptLightingState = (state: Readonly<GrayboxLightingState>): void => {
    interactiveLighting = state;
    renderer.setLighting(state);
    baseFixtureLights = state.lights.slice(1);
    const cursorSeed = state.lights[0];
    if (cursorSeed !== undefined) {
      lightSettings.cursor.intensity = cursorSeed.intensity;
      lightSettings.cursor.radiusCells = cursorSeed.radiusCells;
      lightSettings.cursor.heightCells = cursorSeed.position.z;
      lightSettings.cursor.color = cursorSeed.color;
      lightSettings.cursor.castsShadows = cursorSeed.castsShadows;
    }
    lightSettings.ambient = { ...state.ambient };
    lightSettings.quantizationBands = state.quantizationBands;
  };

  if (fixtureMode) {
    const fixture =
      fixtureName === 'occlusion'
        ? createOcclusionGrayboxFixture()
        : fixtureName === 'lighting'
          ? createLightingGrayboxFixture({ stress: benchmarkRequested })
          : createDenseGrayboxFixture();
    if (fixtureName === 'occlusion') {
      camera = { target: { x: 31, y: 16, z: 0 }, zoom: 2 };
      renderer.setCamera(camera);
    }
    if (fixtureName === 'lighting') {
      camera = {
        target: benchmarkRequested
          ? { x: 15, y: 15, z: 0 }
          : debugScene
            ? { x: 7, y: 10, z: 0 }
            : { x: 7, y: 7, z: 0 },
        zoom: 1,
      };
      renderer.setCamera(camera);
    }
    if (fixtureName === 'dense' || fixtureName === 'lighting') {
      const assetRegistry = new AssetRegistry(
        new HttpAssetRepository(),
        new URL(loadedWorld.index.assetCatalogSource, loadedWorld.url),
      );
      const bundleIds = ['prototype.placeholders.v1'];
      await assetRegistry.synchronizeBundleOwner('dense-fixture', bundleIds);
      await renderer.synchronizeTextureBundles(
        createGrayboxTextureBundles(bundleIds, assetRegistry),
      );
      loadedBundleCount = assetRegistry.loadedBundleIds.length;
      buildManifestSection = (assetId) => {
        const manifest = assetRegistry.getAsset(assetId);
        return manifest === undefined
          ? buildFixtureManifestSection(assetId)
          : buildReadOnlyManifestSection(manifest);
      };
    }
    fixtureLabel = fixtureName ?? 'fixture';
    fixtureChunkCount = fixture.length;
    denseObjectCount = fixture.reduce((count, chunk) => count + chunk.placements.length, 0);
    renderer.setChunks(fixture);
    markSceneReady();
    if (fixtureName === 'lighting') {
      adoptLightingState(createLightingFixtureState(0, benchmarkRequested ? 32 : 8, lightingTime));
      if (lightPanelActive) {
        lightSettings.sun.enabled = false;
        syncLightInputs();
        rebuildLighting();
      }
      if (searchParameters.get('animate') === '1' && !benchmarkRequested) {
        const animationStarted = performance.now();
        const animateLighting = (timestamp: number): void => {
          interactiveLighting = createLightingFixtureState(
            (timestamp - animationStarted) / 1_600,
            8,
            lightingTime,
          );
          renderer.setLighting(interactiveLighting);
          requestAnimationFrame(animateLighting);
        };
        requestAnimationFrame(animateLighting);
      }
    }
  } else {
    if (districtScene) {
      fixtureLabel = 'pixel-art district';
      camera = { target: districtCenter, zoom: shophouseKitScene ? 0.75 : 1 };
      renderer.setCamera(camera);
      const seed = createLightingFixtureState(0, 1, lightingTime);
      // One pointer-driven light, so the fixture's rig collapses onto the
      // camera target. Multiply compositing needs a stronger key than the old
      // additive overlay to read against the night ambient base, and the
      // production shophouse reaches 17 steps: below its parapet the light
      // reveals nothing above the ground-floor threshold.
      const CURSOR_LIGHT_HEIGHT_STEPS = 8;
      adoptLightingState({
        ...seed,
        lights: seed.lights.map((light) => ({
          ...light,
          position: { ...districtCenter, z: CURSOR_LIGHT_HEIGHT_STEPS },
          intensity: 0.9,
          radiusCells: 10,
        })),
      });
      applySunPreset(initialSunMode);
    }
    const assetRegistry = new AssetRegistry(
      new HttpAssetRepository(),
      new URL(loadedWorld.index.assetCatalogSource, loadedWorld.url),
    );
    /**
     * What the scene draws an asset from: the registry's document until the
     * inspector edits one. Chunks are rebuilt from the manifest rather than
     * patched, because a manifest decides a placement's footprint, sort order
     * and masses together — there is no smaller unit to update.
     */
    const editedManifests = new Map<string, AssetManifest>();
    const sceneAssets = {
      getAsset: (assetId: string): AssetManifest | undefined =>
        editedManifests.get(assetId) ?? assetRegistry.getAsset(assetId),
    };
    /**
     * Rebuilding the scene costs about a frame: every loaded placement is
     * rebuilt and the occluder field re-rendered, because a manifest edit can
     * move any of them. A dragged slider fires input events faster than that,
     * so rebuilding per event queues work the main thread never finishes — the
     * page stops answering and the browser kills the tab.
     *
     * One rebuild per animation frame instead, drawing whatever the manifest
     * says when the frame arrives. Intermediate values of a drag are worth
     * nothing on their own; the one being looked at is the one that lands.
     */
    let manifestRebuildFrame: number | undefined;
    manifestSession = createManifestSession({
      readManifest: (assetId) => assetRegistry.getAsset(assetId),
      applyManifest: (assetId, manifest) => {
        if (manifest === undefined) {
          editedManifests.delete(assetId);
        } else {
          editedManifests.set(assetId, manifest);
        }
        if (manifestRebuildFrame !== undefined) {
          return;
        }
        manifestRebuildFrame = requestAnimationFrame(() => {
          manifestRebuildFrame = undefined;
          // A manifest is validated on its own, and chunks are what put it
          // together with everything else: an orientation dropped here is one
          // some placement elsewhere still asks for, and a chunk that arrived
          // this frame may not have its bundle yet. Both throw from
          // createGrayboxChunks, and a throw inside an animation frame reaches
          // no caller — the scene would simply stop following the panel with
          // nothing said. The last good scene stays up and the panel reports.
          try {
            renderer.setChunks(createGrayboxChunks(chunkSnapshot, sceneAssets));
            assetLoadFailure = undefined;
          } catch (error: unknown) {
            assetLoadFailure = normalizeError(error);
            console.error('Unable to draw the edited manifest.', assetLoadFailure);
          }
          updateStatus();
        });
      },
    });
    buildManifestSection = (assetId) =>
      manifestSession?.buildSection(assetId) ?? buildFixtureManifestSection(assetId);
    const worldRuntime = new VisibleChunkRuntime(worldRepository, loadedWorld);
    let renderRevision = 0;

    synchronizeVisibleChunks = () => {
      void worldRuntime.synchronize(viewportWorldBounds(0, camera, renderer.viewport, projection));
    };

    worldRuntime.subscribe((snapshot) => {
      chunkSnapshot = snapshot;
      // Chunks the runtime dropped behind the camera take their ground with
      // them, so the light's room to move is whatever is loaded right now —
      // and nothing loaded means nothing to hold it against.
      interactiveLightBounds = loadedChunkBounds(snapshot, worldChunkSize);
      const revision = ++renderRevision;
      updateStatus();

      void (async () => {
        try {
          const requiredBundleIds = snapshot.loaded.flatMap(
            ({ descriptor }) => descriptor.bundleIds,
          );
          const ownerIsCurrent = await assetRegistry.synchronizeBundleOwner(
            'visible-world',
            requiredBundleIds,
          );
          if (!ownerIsCurrent || revision !== renderRevision) {
            assetRegistry.pruneUnownedBundles();
            return;
          }
          const textureBundles = createGrayboxTextureBundles(requiredBundleIds, assetRegistry);
          const texturesAreCurrent = await renderer.synchronizeTextureBundles(textureBundles);
          if (!texturesAreCurrent || revision !== renderRevision) {
            return;
          }
          renderer.setChunks(createGrayboxChunks(snapshot, sceneAssets));
          loadedBundleCount = assetRegistry.loadedBundleIds.length;
          assetLoadFailure = undefined;
          markSceneReady();
          updateStatus();
        } catch (error: unknown) {
          if (revision !== renderRevision) {
            return;
          }
          assetLoadFailure = normalizeError(error);
          void renderer.synchronizeTextureBundles([]);
          renderer.setChunks([]);
          updateStatus();
          console.error('Unable to resolve visible city assets.', assetLoadFailure);
        }
      })();
    });
  }

  renderer.onViewportResize(synchronizeVisibleChunks);

  function applyCamera(nextCamera: CameraState): void {
    camera = nextCamera;
    renderer.setCamera(camera);
    synchronizeVisibleChunks();
    updateStatus();
  }

  function zoomAt(focus: Point2D, direction: -1 | 1): void {
    applyCamera(
      zoomCameraAtViewportPoint(
        camera,
        adjacentZoomLevel(camera.zoom, direction),
        focus,
        renderer.viewport,
        projection,
        CAMERA_CONSTRAINTS,
      ),
    );
  }

  renderer.canvas.addEventListener('pointerdown', (event) => {
    activePointerId = event.pointerId;
    previousPointer = { x: event.clientX, y: event.clientY };
    dragDistance = 0;
    renderer.canvas.setPointerCapture(event.pointerId);
    viewportElement.dataset.dragging = 'true';
  });

  renderer.canvas.addEventListener('pointermove', (event) => {
    const pointer = renderer.clientToViewport(event.clientX, event.clientY);
    const world = viewportToWorld(pointer, 0, camera, renderer.viewport, projection);
    updateStatus(world.x, world.y);

    if (
      (fixtureName === 'lighting' || districtScene) &&
      !benchmarkRequested &&
      lightSettings.cursor.follow &&
      interactiveLighting
    ) {
      const cursorLight = interactiveLighting.lights[0];
      if (cursorLight !== undefined) {
        const bounds = interactiveLightBounds;
        const x =
          bounds === undefined ? world.x : Math.max(bounds.minX, Math.min(bounds.maxX, world.x));
        const y =
          bounds === undefined ? world.y : Math.max(bounds.minY, Math.min(bounds.maxY, world.y));
        interactiveLightClamped = x !== world.x || y !== world.y;
        pendingInteractiveLightPosition = { x, y };
        if (interactiveLightFrame === undefined) {
          interactiveLightFrame = requestAnimationFrame(() => {
            interactiveLightFrame = undefined;
            const position = pendingInteractiveLightPosition;
            pendingInteractiveLightPosition = undefined;
            const currentLighting = interactiveLighting;
            const currentCursorLight = currentLighting?.lights[0];
            if (
              position === undefined ||
              currentLighting === undefined ||
              currentCursorLight === undefined
            ) {
              return;
            }
            const nextLighting: GrayboxLightingState = {
              ...currentLighting,
              lights: [
                {
                  ...currentCursorLight,
                  position: { ...position, z: currentCursorLight.position.z },
                },
                ...currentLighting.lights.slice(1),
              ],
            };
            interactiveLighting = nextLighting;
            renderer.setLighting(nextLighting);
            updateDebugScene();
            updateDebugLight();
          });
        }
      }
    }

    if (event.pointerId !== activePointerId || previousPointer === undefined) {
      return;
    }

    const nextPointer = { x: event.clientX, y: event.clientY };
    const delta = {
      x: nextPointer.x - previousPointer.x,
      y: nextPointer.y - previousPointer.y,
    };
    dragDistance += Math.hypot(delta.x, delta.y);
    applyCamera(panCameraByScreenDelta(camera, delta, projection));
    previousPointer = nextPointer;
  });

  function clearPointerInteraction(): void {
    activePointerId = undefined;
    previousPointer = undefined;
    dragDistance = 0;
    viewportElement.dataset.dragging = 'false';
  }

  renderer.canvas.addEventListener('pointerup', (event) => {
    if (event.pointerId !== activePointerId) {
      return;
    }

    if (dragDistance <= 4) {
      const picked = renderer.pick(renderer.clientToViewport(event.clientX, event.clientY));
      renderer.setSelectedPlacement(picked?.id);
      selectionStatus.textContent =
        picked === undefined
          ? 'Nothing selected'
          : `Selected ${picked.kind}: ${picked.id} at ${picked.position.x}, ${picked.position.y}, ${picked.position.z} · ${picked.renderLayer} · bias ${picked.sortBias}`;
      inspectedPlacementId = picked?.id;
      renderInspector();
      updateDebugScene();
    }
    clearPointerInteraction();
  });

  renderer.canvas.addEventListener('pointercancel', (event) => {
    if (event.pointerId === activePointerId) {
      clearPointerInteraction();
    }
  });

  renderer.canvas.addEventListener(
    'wheel',
    (event) => {
      event.preventDefault();
      zoomAt(renderer.clientToViewport(event.clientX, event.clientY), event.deltaY > 0 ? -1 : 1);
    },
    { passive: false },
  );

  const panStep = 48;
  const cameraControls = document.querySelectorAll<HTMLButtonElement>('[data-camera-action]');

  for (const control of cameraControls) {
    control.addEventListener('click', () => {
      switch (control.dataset.cameraAction) {
        case 'up':
          applyCamera(panCameraByScreenDelta(camera, { x: 0, y: panStep }, projection));
          break;
        case 'down':
          applyCamera(panCameraByScreenDelta(camera, { x: 0, y: -panStep }, projection));
          break;
        case 'left':
          applyCamera(panCameraByScreenDelta(camera, { x: panStep, y: 0 }, projection));
          break;
        case 'right':
          applyCamera(panCameraByScreenDelta(camera, { x: -panStep, y: 0 }, projection));
          break;
        case 'zoom-in':
          zoomAt({ x: renderer.viewport.width / 2, y: renderer.viewport.height / 2 }, 1);
          break;
        case 'zoom-out':
          zoomAt({ x: renderer.viewport.width / 2, y: renderer.viewport.height / 2 }, -1);
          break;
      }
    });
  }

  // The light panel and the pointer light are on wherever `lightPanelActive`
  // is, which is more scenes than `?scene=debug`. Wiring these up only for the
  // debug scene left the scale and kit scenes showing a panel of dead inputs,
  // an empty shader dropdown, and a pointer light with no key to turn it off.
  if (debugScene || lightPanelActive) {
    for (const control of document.querySelectorAll<HTMLButtonElement>('[data-sun-position]')) {
      control.addEventListener('click', () => {
        const nextMode = control.dataset.sunPosition;
        if (nextMode === 'east' || nextMode === 'west' || nextMode === 'night') {
          applySunPreset(nextMode);
        }
      });
    }
    for (const input of debugLightPanel.querySelectorAll<HTMLInputElement>(
      '[data-light-setting]',
    )) {
      input.addEventListener('input', () => {
        applyLightInput(input);
      });
    }
    for (const id of SHADOW_SHADER_IDS) {
      const option = document.createElement('option');
      option.value = id;
      option.textContent = SHADOW_SHADERS[id].label;
      shadowShaderSelect.append(option);
    }
    shadowShaderSelect.value = lightSettings.shadow.shader;
    shadowShaderSelect.addEventListener('change', () => {
      const shader = shadowShaderSelect.value as ShadowShaderId;
      lightSettings.shadow.shader = shader;
      renderer.setShadowShader(shader);
      updateDebugLight();
    });
    cycleToggle.addEventListener('click', toggleCycle);
    cycleTimeInput.addEventListener('input', () => {
      cycleTimeHours = Number.parseFloat(cycleTimeInput.value);
      applyCycleSample();
    });
    cycleDaySecondsInput.addEventListener('input', () => {
      cycleDaySeconds = Math.max(1, Number.parseFloat(cycleDaySecondsInput.value));
      updateCycleOutputs();
    });
    const overlayHotkeys: Readonly<Record<string, keyof GrayboxDebugOverlays>> = {
      g: 'coordinates',
      c: 'chunks',
      a: 'anchors',
      f: 'footprints',
      b: 'bounds',
      s: 'sortOrder',
      l: 'lighting',
      v: 'lightVectors',
      o: 'occluders',
    };
    window.addEventListener('keydown', (event) => {
      const target = event.target;
      if (
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target instanceof HTMLSelectElement ||
        (target instanceof HTMLElement && target.isContentEditable)
      ) {
        return;
      }
      const key = event.key.toLowerCase();
      const overlayKey = overlayHotkeys[key];
      if (overlayKey !== undefined) {
        const input = document.querySelector<HTMLInputElement>(
          `[data-debug-overlay="${overlayKey}"]`,
        );
        if (input !== null) {
          input.checked = !input.checked;
          input.dispatchEvent(new Event('change'));
          updateDebugScene();
        }
        event.preventDefault();
        return;
      }
      if (key === 'h') {
        lightSettings.cursor.follow = !lightSettings.cursor.follow;
        syncLightInputs();
        updateDebugLight();
        debugSceneStatus.textContent = lightSettings.cursor.follow
          ? 'live · pointer light on'
          : 'live · pointer light off';
        event.preventDefault();
        return;
      }
      if (key === 'e' || key === 'w' || key === 'n') {
        applySunPreset(key === 'e' ? 'east' : key === 'w' ? 'west' : 'night');
        event.preventDefault();
        return;
      }
      if (key === 'p') {
        toggleCycle();
        event.preventDefault();
        return;
      }
      if (key === 'r' || event.key === '0') {
        applyCamera(initialCamera);
        event.preventDefault();
      }
    });
  }

  synchronizeVisibleChunks();
  updateStatus();

  if (benchmarkRequested) {
    document.body.dataset.benchmark = 'true';
    benchmarkStatus.hidden = false;
    benchmarkStatus.textContent =
      fixtureName === 'lighting'
        ? 'Dynamic lighting benchmark running…'
        : `${fixtureLabel} redraw benchmark running…`;
    const benchmark = sceneReady.then(async () =>
      fixtureName === 'lighting'
        ? runLightingRendererBenchmark(renderer, (phase) =>
            createLightingFixtureState(phase, 32, lightingTime),
          )
        : runRendererBenchmark(renderer, camera),
    );
    void benchmark
      .then((summary) => {
        const targetMs = 16.7;
        const result = summary.p95Ms <= targetMs ? 'pass' : 'review';
        const sampleLabel = fixtureName === 'lighting' ? 'light updates' : 'redraws';
        benchmarkStatus.dataset.result = result;
        benchmarkStatus.dataset.p95Ms = summary.p95Ms.toFixed(2);
        benchmarkStatus.textContent = `${summary.samples} ${sampleLabel} · median ${summary.medianMs.toFixed(1)} ms · p95 ${summary.p95Ms.toFixed(1)} ms · max ${summary.maximumMs.toFixed(1)} ms · ${result}`;
      })
      .catch((error: unknown) => {
        benchmarkStatus.dataset.result = 'failed';
        benchmarkStatus.textContent = `Renderer benchmark failed: ${normalizeError(error).message}`;
      });
  }
} catch (error: unknown) {
  status.textContent = 'Renderer failed to start';
  viewportElement.dataset.state = 'error';
  console.error('Unable to initialize Pixel City.', error);
}
