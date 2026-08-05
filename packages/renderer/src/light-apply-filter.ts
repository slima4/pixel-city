import { defaultFilterVert, Filter, type TextureSource, UniformGroup } from 'pixi.js';

export const LIGHT_KIND_POINT = 0;
export const LIGHT_KIND_SPOT = 1;
export const LIGHT_KIND_DIRECTIONAL = 2;

/**
 * Field texels the traversal may cross; the loop bound must be constant in
 * GLSL ES 1.00. A diagonal ray crosses about 1.4 boundaries per texel of
 * distance, so this covers the reach cap at quarter-cell texels.
 */
export const SHADOW_MARCH_STEPS = 512;

const fragmentHead = `
precision highp float;

in vec2 vTextureCoord;
out vec4 finalColor;

uniform sampler2D uTexture;
uniform sampler2D uHeightField;
uniform sampler2D uHeightMap;
uniform vec4 uInputSize;
uniform vec4 uOutputFrame;
uniform vec2 uMapSize;
uniform vec2 uShadowParams;
uniform vec4 uFaceShading;
uniform vec4 uLightPosition;
uniform vec4 uLightParams;
uniform vec4 uLightColor;
uniform vec4 uSpotDirection;
uniform vec4 uWorldFromMap;
uniform vec4 uProjectionConfig;
uniform vec4 uFieldParams;
uniform vec4 uFieldSize;
uniform vec4 uShadowBias;

/**
 * Direction, climb, and reach of the ray from a lit surface toward the light,
 * shared by every march variant. False means there is nothing to march: the
 * surface sits directly under the light, or the light has no reach here.
 */
bool shadowRay(vec2 world, float height, out vec2 direction, out float slope, out float reachCells) {
  float bias = uShadowBias.y;
  float penumbraScale = uShadowBias.z;
  float fieldMaxHeight = uProjectionConfig.w;
  if (uLightPosition.w > 1.5) {
    // Directional: parallel rays climbing at the sun's altitude. A ray that
    // has climbed past the tallest occluder can no longer be blocked, but it
    // can still be caught by the penumbra while it is only just above one, so
    // the clearance has to outgrow the penumbra before the walk can stop.
    direction = -uFaceShading.xy;
    slope = uSpotDirection.z;
    float escapeSlope = max(slope - penumbraScale, 0.02);
    reachCells = min(uFieldSize.z, (fieldMaxHeight - height + bias) / escapeSlope);
  } else {
    vec3 delta = vec3(uLightPosition.xy - world, uLightPosition.z - height);
    float horizontal = length(delta.xy);
    if (horizontal < 0.0001) {
      return false;
    }
    direction = delta.xy / horizontal;
    slope = delta.z / horizontal;
    reachCells = min(uLightParams.x, horizontal);
  }
  return reachCells > 0.0;
}
`;

/**
 * Walks the occluder field cell by cell from a lit surface toward the light
 * (Amanatides–Woo grid traversal) and returns how much of the light it loses.
 * Visiting every cell the ray crosses — rather than sampling at fixed
 * distances — is what keeps the edge clean: a march that steps over cells
 * decides occlusion by where its samples happen to land, which saws the edge
 * into teeth the width of a stride.
 *
 * With the penumbra on, a ray that clears every occluder outright is fully
 * lit and one that runs into geometry is fully shadowed, but a ray that only
 * just skims a roofline lands in between, by how narrowly it passed and how
 * far away that roofline was. Grazing the edge of a caster is exactly where a
 * real shadow softens, so the penumbra widens with distance and stays sharp
 * at contact — which also dissolves the field's own quantization into the
 * gradient. The hard variant skips that accumulation and keeps every edge a
 * step, whatever the softness setting says.
 */
function gridShadowFactor(soft: boolean): string {
  return `
float shadowFactor(vec2 world, float height) {
  vec2 direction;
  float slope;
  float reachCells;
  if (!shadowRay(world, height, direction, slope, reachCells)) {
    return 0.0;
  }
  float texelsPerCell = uFieldParams.z;
  float bias = uShadowBias.y;
  float penumbraScale = ${soft ? 'uShadowBias.z' : '0.0'};
  float fieldMaxHeight = uProjectionConfig.w;

  // Traversal runs in field-texel space, where a cell boundary is a unit step.
  vec2 position = (world - uFieldParams.xy) * texelsPerCell;
  vec2 cell = floor(position);
  vec2 stepDirection = vec2(direction.x >= 0.0 ? 1.0 : -1.0, direction.y >= 0.0 ? 1.0 : -1.0);
  vec2 inverseDirection = vec2(
    abs(direction.x) < 0.000001 ? 1000000.0 : 1.0 / abs(direction.x),
    abs(direction.y) < 0.000001 ? 1000000.0 : 1.0 / abs(direction.y)
  );
  // Distance along the ray to the first boundary crossing on each axis.
  vec2 nextCrossing = vec2(
    (direction.x >= 0.0 ? cell.x + 1.0 - position.x : position.x - cell.x) * inverseDirection.x,
    (direction.y >= 0.0 ? cell.y + 1.0 - position.y : position.y - cell.y) * inverseDirection.y
  );
  float maximumTravel = reachCells * texelsPerCell;

  float visibility = 1.0;
  for (int index = 0; index < ${SHADOW_MARCH_STEPS}; index += 1) {
    float travelled;
    if (nextCrossing.x < nextCrossing.y) {
      travelled = nextCrossing.x;
      nextCrossing.x += inverseDirection.x;
      cell.x += stepDirection.x;
    } else {
      travelled = nextCrossing.y;
      nextCrossing.y += inverseDirection.y;
      cell.y += stepDirection.y;
    }
    if (travelled > maximumTravel) {
      break;
    }
    float travelledCells = travelled / texelsPerCell;
    float rayHeight = height + slope * travelledCells;
    // Stop once nothing ahead can still darken this pixel. A ray above the
    // tallest occluder can no longer be blocked outright, but while it is
    // only just above one it can still be caught by the penumbra, so the
    // headroom has to clear the penumbra's reach before the walk ends.
    float headroom = rayHeight + bias - fieldMaxHeight;
    if (headroom > 0.0 && headroom > penumbraScale * travelledCells) {
      break;
    }
    vec2 uv = (cell + 0.5) / uFieldSize.xy;
    if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) {
      break;
    }
    // Heights stay continuous. Rounding them to whole elevation steps makes a
    // shadow land only on 16 px bands and jump a whole band as the light
    // moves, which reads as layers stepping up a wall.
    float occluder = texture(uHeightField, uv).r * uFieldParams.w;
    float clearance = rayHeight + bias - occluder;
    if (clearance <= 0.0) {
      return 1.0;
    }
    if (penumbraScale > 0.0) {
      visibility = min(visibility, clearance / (penumbraScale * max(travelledCells, 0.0001)));
    }
  }
  return 1.0 - clamp(visibility, 0.0, 1.0);
}
`;
}

/**
 * The stride-based march the grid traversal replaced, kept for side-by-side
 * comparison in the debug menu: it samples the field at fixed one-texel
 * intervals, so occlusion depends on where the samples happen to land and the
 * shadow edge saws into teeth the width of a stride.
 */
const fixedStepShadowFactor = `
float shadowFactor(vec2 world, float height) {
  vec2 direction;
  float slope;
  float reachCells;
  if (!shadowRay(world, height, direction, slope, reachCells)) {
    return 0.0;
  }
  float texelsPerCell = uFieldParams.z;
  float bias = uShadowBias.y;
  float fieldMaxHeight = uProjectionConfig.w;
  vec2 origin = (world - uFieldParams.xy) * texelsPerCell;
  float maximumTravel = reachCells * texelsPerCell;
  for (int index = 1; index <= ${SHADOW_MARCH_STEPS}; index += 1) {
    float travelled = float(index);
    if (travelled > maximumTravel) {
      break;
    }
    float travelledCells = travelled / texelsPerCell;
    float rayHeight = height + slope * travelledCells;
    if (rayHeight + bias > fieldMaxHeight) {
      break;
    }
    vec2 uv = (origin + direction * travelled) / uFieldSize.xy;
    if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) {
      break;
    }
    float occluder = texture(uHeightField, uv).r * uFieldParams.w;
    if (rayHeight + bias <= occluder) {
      return 1.0;
    }
  }
  return 0.0;
}
`;

/**
 * Bilinear march: the field quantizes occluders to whole texels, so a
 * silhouette read texel-by-texel staircases along any diagonal edge — the
 * penumbra dissolves that far from the caster, but near contact the steps
 * survive. Reading the field as a continuous surface instead — four texels
 * blended by the ray's position between their centers — turns the silhouette
 * into the smooth level-set of that surface, so a building's shadow edge runs
 * straight even where it stays hard. Half-texel strides keep a one-texel wall
 * from slipping between samples.
 */
const bilinearShadowFactor = `
float sampleFieldHeight(vec2 position) {
  vec2 clamped = clamp(position, vec2(0.5), uFieldSize.xy - 0.5);
  vec2 base = floor(clamped - 0.5) + 0.5;
  vec2 blend = clamped - base;
  float h00 = texture(uHeightField, base / uFieldSize.xy).r;
  float h10 = texture(uHeightField, (base + vec2(1.0, 0.0)) / uFieldSize.xy).r;
  float h01 = texture(uHeightField, (base + vec2(0.0, 1.0)) / uFieldSize.xy).r;
  float h11 = texture(uHeightField, (base + vec2(1.0, 1.0)) / uFieldSize.xy).r;
  return mix(mix(h00, h10, blend.x), mix(h01, h11, blend.x), blend.y) * uFieldParams.w;
}

float shadowFactor(vec2 world, float height) {
  vec2 direction;
  float slope;
  float reachCells;
  if (!shadowRay(world, height, direction, slope, reachCells)) {
    return 0.0;
  }
  float texelsPerCell = uFieldParams.z;
  float bias = uShadowBias.y;
  float penumbraScale = uShadowBias.z;
  float fieldMaxHeight = uProjectionConfig.w;
  vec2 origin = (world - uFieldParams.xy) * texelsPerCell;
  float maximumTravel = reachCells * texelsPerCell;
  float visibility = 1.0;
  for (int index = 1; index <= ${SHADOW_MARCH_STEPS}; index += 1) {
    float travelled = float(index) * 0.5;
    if (travelled > maximumTravel) {
      break;
    }
    float travelledCells = travelled / texelsPerCell;
    float rayHeight = height + slope * travelledCells;
    float headroom = rayHeight + bias - fieldMaxHeight;
    if (headroom > 0.0 && headroom > penumbraScale * travelledCells) {
      break;
    }
    vec2 position = origin + direction * travelled;
    if (position.x < 0.0 || position.x > uFieldSize.x || position.y < 0.0 || position.y > uFieldSize.y) {
      break;
    }
    float occluder = sampleFieldHeight(position);
    float clearance = rayHeight + bias - occluder;
    if (clearance <= 0.0) {
      return 1.0;
    }
    if (penumbraScale > 0.0) {
      visibility = min(visibility, clearance / (penumbraScale * max(travelledCells, 0.0001)));
    }
  }
  return 1.0 - clamp(visibility, 0.0, 1.0);
}
`;

/**
 * Interchangeable implementations of shadowFactor, selectable from the debug
 * menu. Each is a different GLSL program built around the same uniforms and
 * ray setup, so switching swaps the whole filter rather than a parameter.
 */
export const SHADOW_SHADERS = {
  'grid-soft': { label: 'Grid walk · soft penumbra', source: gridShadowFactor(true) },
  'grid-hard': { label: 'Grid walk · hard edges', source: gridShadowFactor(false) },
  'bilinear-soft': { label: 'Bilinear march · smooth silhouette', source: bilinearShadowFactor },
  'fixed-step': { label: 'Fixed-stride march', source: fixedStepShadowFactor },
  none: {
    label: 'No cast shadows',
    source: 'float shadowFactor(vec2 world, float height) { return 0.0; }',
  },
} as const;

export type ShadowShaderId = keyof typeof SHADOW_SHADERS;

export const SHADOW_SHADER_IDS = Object.keys(SHADOW_SHADERS) as readonly ShadowShaderId[];

export const DEFAULT_SHADOW_SHADER: ShadowShaderId = 'grid-soft';

const fragmentMain = `
void main() {
  vec2 mapPixel = vTextureCoord * uInputSize.xy + uOutputFrame.xy;
  vec2 mapPosition = mapPixel / uMapSize;
  vec4 surface = texture(uHeightMap, mapPosition);
  // The authored height maps carry sub-step precision; keeping it is what lets
  // a shadow cross a wall smoothly instead of in whole-step bands.
  float surfaceSteps = surface.r * uShadowParams.y;

  // Unproject this pixel back to the world point actually drawn here. A wall
  // pixel sits one tile-height up the screen per elevation step, so reading
  // the light on the ground plane would light it as if it stood that many
  // cells further away from the camera — near and far walls swap over.
  vec2 projected = vec2(
    mapPixel.x * uWorldFromMap.x + uWorldFromMap.y,
    mapPixel.y * uWorldFromMap.z + uWorldFromMap.w
  );
  float elevatedY = projected.y + surfaceSteps * uProjectionConfig.z;
  vec2 world = vec2(
    projected.x / uProjectionConfig.x + elevatedY / uProjectionConfig.y,
    elevatedY / uProjectionConfig.y - projected.x / uProjectionConfig.x
  );

  float kind = uLightPosition.w;
  float bands = max(uLightParams.z, 1.0);
  float contribution = uLightParams.y;
  // Ground-plane direction from this surface toward the light.
  vec2 toLight = -uFaceShading.xy;
  if (kind < 1.5) {
    vec3 delta = vec3(uLightPosition.xy - world, uLightPosition.z - surfaceSteps);
    float distanceCells = length(delta);
    float falloff = clamp(1.0 - distanceCells / max(uLightParams.x, 0.0001), 0.0, 1.0);
    // Match the chunky rings the band polygons used to paint: a pixel inside
    // n of the quantization bands carries n/bands of the light.
    float quantized = falloff > 0.0 ? min(1.0, (floor(falloff * bands) + 1.0) / bands) : 0.0;
    contribution *= quantized;
    toLight = length(delta.xy) > 0.0001 ? normalize(delta.xy) : vec2(0.0, 0.0);
    if (kind > 0.5) {
      float aim = dot(uSpotDirection.xy, -toLight);
      contribution *= step(uLightParams.w, aim);
    }
  }

  // Visible walls carry +x / +y normals in the blue channel.
  vec2 faceNormal = surface.b < 0.25
    ? vec2(0.0, 0.0)
    : (surface.b < 0.75 ? vec2(1.0, 0.0) : vec2(0.0, 1.0));

  // Face shading. A wall angled off the light dims by the shading strength,
  // but one turned past the light's plane cannot see it at all and takes
  // nothing — leaving it on the strength floor lit the front of every building
  // the light stood behind, and the shadow march could not cover for that,
  // because near a roofline its own bias lets the ray clear the wall it starts
  // on. Rolling the last quarter of the angle to zero keeps the terminator a
  // gradient rather than a step.
  float faceLight = 1.0;
  if (surface.b >= 0.25) {
    float facing = clamp(dot(faceNormal, toLight), 0.0, 1.0);
    float shaded = uFaceShading.z > 0.0 ? 1.0 - uFaceShading.z * (1.0 - facing) : 1.0;
    faceLight = shaded * smoothstep(0.0, 0.25, facing);
  }

  float shadowed = 0.0;
  if (uShadowParams.x > 0.0 && contribution > 0.0 && faceLight > 0.0) {
    // Normal-offset bias: a wall pixel unprojects onto its own footprint edge,
    // so a ray leaving it along the wall would cross its own building and
    // shadow the very face it starts on. Stepping out along the face normal
    // first puts the ray outside the column it belongs to.
    vec2 marchOrigin = world + faceNormal * uShadowBias.x;
    shadowed = shadowFactor(marchOrigin, surfaceSteps) * uShadowParams.x;
  }

  float value = max(0.0, contribution * (1.0 - shadowed) * faceLight);
  // Premultiplied, so an additive blit accumulates exactly what a coloured
  // fill of this alpha would have.
  finalColor = vec4(uLightColor.rgb * value, value);
}
`;

/** Full fragment source for one shadow-shader variant; exported for tests. */
export function lightApplyFragment(shader: ShadowShaderId): string {
  return fragmentHead + SHADOW_SHADERS[shader].source + fragmentMain;
}

export interface LightApplyFilter extends Filter {
  lightApplyUniforms: UniformGroup;
}

export interface LightApplySettings {
  readonly kind: number;
  /** World position; z counts elevation steps, matching the height map. */
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly radiusCells: number;
  readonly intensity: number;
  readonly quantizationBands: number;
  readonly color: readonly [number, number, number];
  /** Spot aim on the ground plane, normalized; ignored by other kinds. */
  readonly directionX: number;
  readonly directionY: number;
  readonly cosHalfCone: number;
  /** Ground-plane travel direction, normalized; directional lights only. */
  readonly travelX: number;
  readonly travelY: number;
  /** Height a directional ray gains per cell travelled; sun altitude. */
  readonly shadowSlope: number;
  readonly faceShadingStrength: number;
  /** 0 disables the shadow march for lights that cast none. */
  readonly shadowStrength: number;
}

export interface LightApplyFieldSettings {
  readonly originX: number;
  readonly originY: number;
  readonly texelsPerCell: number;
  readonly widthTexels: number;
  readonly heightTexels: number;
  /** Hard cap on how far a directional ray travels, in cells. */
  readonly maximumReachCells: number;
  /** Tallest occluder in the field; a ray above it can stop early. */
  readonly maximumHeightSteps: number;
  /** Slack in elevation steps that keeps a surface out of its own shadow. */
  readonly bias: number;
  /** Cells a wall's ray starts out along its normal, clearing its own column. */
  readonly normalOffsetCells: number;
  /** Penumbra width per cell of distance; 0 keeps shadow edges hard. */
  readonly softness: number;
}

/**
 * Evaluates one light per screen pixel: unprojects the pixel through its
 * height-map elevation to the world point actually drawn there, measures the
 * real distance to the light, and marches the occluder field toward the light
 * to decide whether anything blocks it. Both maps are owned by the renderer
 * and may be resized between frames; the filter keeps sampling the same
 * sources.
 */
export function createLightApplyFilter(
  heightField: TextureSource,
  heightMap: TextureSource,
  maxHeightSteps: number,
  shader: ShadowShaderId = DEFAULT_SHADOW_SHADER,
): LightApplyFilter {
  const lightApplyUniforms = new UniformGroup({
    uMapSize: { value: [1, 1], type: 'vec2<f32>' },
    uShadowParams: { value: [0, maxHeightSteps], type: 'vec2<f32>' },
    uFaceShading: { value: [0, 0, 0, 0], type: 'vec4<f32>' },
    uLightPosition: { value: [0, 0, 0, LIGHT_KIND_POINT], type: 'vec4<f32>' },
    uLightParams: { value: [1, 0, 1, -1], type: 'vec4<f32>' },
    uLightColor: { value: [1, 1, 1, 1], type: 'vec4<f32>' },
    uSpotDirection: { value: [1, 0, 0, 0], type: 'vec4<f32>' },
    uWorldFromMap: { value: [1, 0, 1, 0], type: 'vec4<f32>' },
    uProjectionConfig: { value: [64, 32, 16, 0], type: 'vec4<f32>' },
    uFieldParams: { value: [0, 0, 1, maxHeightSteps], type: 'vec4<f32>' },
    uFieldSize: { value: [1, 1, 32, 0], type: 'vec4<f32>' },
    uShadowBias: { value: [0.25, 0.75, 0, 0], type: 'vec4<f32>' },
  });
  const filter = Filter.from({
    gl: { vertex: defaultFilterVert, fragment: lightApplyFragment(shader) },
    resources: { lightApplyUniforms, uHeightField: heightField, uHeightMap: heightMap },
    resolution: 'inherit',
    antialias: 'off',
  }) as LightApplyFilter;
  // The filtered quad composites with the FILTER's blend mode, not the
  // sprite's: without this each light would replace the accumulated light map
  // instead of adding to it.
  filter.blendMode = 'add';
  filter.lightApplyUniforms = lightApplyUniforms;
  return filter;
}

export function setLightApplyMapSize(
  filter: LightApplyFilter,
  width: number,
  height: number,
): void {
  filter.lightApplyUniforms.uniforms.uMapSize = [width, height];
}

/**
 * Maps light-map pixels back to projected world pixels: a light-map pixel
 * covers `artScale` viewport pixels, and the camera centers its projected
 * target on the viewport.
 */
export function setLightApplyProjection(
  filter: LightApplyFilter,
  artScale: number,
  zoom: number,
  viewportWidth: number,
  viewportHeight: number,
  projectedTargetX: number,
  projectedTargetY: number,
  tileWidthPixels: number,
  tileHeightPixels: number,
  elevationStepPixels: number,
): void {
  const scale = artScale / zoom;
  filter.lightApplyUniforms.uniforms.uWorldFromMap = [
    scale,
    projectedTargetX - viewportWidth / 2 / zoom,
    scale,
    projectedTargetY - viewportHeight / 2 / zoom,
  ];
  filter.lightApplyUniforms.uniforms.uProjectionConfig = [
    tileWidthPixels,
    tileHeightPixels,
    elevationStepPixels,
    0,
  ];
}

export function setLightApplyField(
  filter: LightApplyFilter,
  field: Readonly<LightApplyFieldSettings>,
): void {
  const uniforms = filter.lightApplyUniforms.uniforms;
  const fieldParams = uniforms.uFieldParams as number[];
  uniforms.uFieldParams = [field.originX, field.originY, field.texelsPerCell, fieldParams[3] ?? 32];
  uniforms.uFieldSize = [field.widthTexels, field.heightTexels, field.maximumReachCells, 0];
  uniforms.uShadowBias = [field.normalOffsetCells, field.bias, field.softness, 0];
  const projectionConfig = uniforms.uProjectionConfig as number[];
  uniforms.uProjectionConfig = [
    projectionConfig[0] ?? 64,
    projectionConfig[1] ?? 32,
    projectionConfig[2] ?? 16,
    field.maximumHeightSteps,
  ];
}

export function setLightApplyLight(filter: LightApplyFilter, light: LightApplySettings): void {
  const uniforms = filter.lightApplyUniforms.uniforms;
  uniforms.uLightPosition = [light.x, light.y, light.z, light.kind];
  uniforms.uLightParams = [
    light.radiusCells,
    light.intensity,
    light.quantizationBands,
    light.cosHalfCone,
  ];
  uniforms.uLightColor = [light.color[0], light.color[1], light.color[2], 1];
  uniforms.uSpotDirection = [light.directionX, light.directionY, light.shadowSlope, 0];
  uniforms.uFaceShading = [
    light.travelX,
    light.travelY,
    light.faceShadingStrength,
    light.faceShadingStrength > 0 ? 1 : 0,
  ];
  const shadowParams = uniforms.uShadowParams as number[];
  uniforms.uShadowParams = [light.shadowStrength, shadowParams[1] ?? 32];
}
