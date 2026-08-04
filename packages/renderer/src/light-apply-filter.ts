import { defaultFilterVert, Filter, type TextureSource, UniformGroup } from 'pixi.js';

export const LIGHT_KIND_POINT = 0;
export const LIGHT_KIND_SPOT = 1;
export const LIGHT_KIND_DIRECTIONAL = 2;

/** Ray-march sample budget; the loop bound must be a constant in GLSL ES 1.00. */
export const SHADOW_MARCH_STEPS = 48;
/** Per-step stride growth, so the budget covers both detail and long reach. */
export const SHADOW_MARCH_GROWTH = 1.08;

const fragment = `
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

// Height standing at a world point, in elevation steps, read from the
// top-down occluder field.
float occluderHeight(vec2 world) {
  vec2 texel = (world - uFieldParams.xy) * uFieldParams.z;
  vec2 uv = texel / uFieldSize.xy;
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) {
    return -1.0;
  }
  return floor(texture(uHeightField, uv).r * uFieldParams.w + 0.5);
}

/**
 * Marches from a lit surface toward the light through the occluder field.
 * Anything standing above the ray on the way blocks it, so a shadow lands on
 * whatever geometry is really in its path — a taller neighbour shades a roof,
 * and a building in front of the caster stays lit.
 */
float shadowFactor(vec2 world, float height) {
  float stepCells = uFieldSize.z;
  float bias = uFieldSize.w;
  vec2 direction;
  float slope;
  float reach = uLightParams.x;
  if (uLightPosition.w > 1.5) {
    // Directional: parallel rays climbing at the sun's altitude. The ray can
    // stop once it clears the tallest thing the world can hold.
    direction = -uFaceShading.xy;
    slope = uSpotDirection.z;
    reach = min(uProjectionConfig.w, uFieldParams.w / max(slope, 0.02));
  } else {
    vec3 delta = vec3(uLightPosition.xy - world, uLightPosition.z - height);
    float horizontal = length(delta.xy);
    if (horizontal < 0.0001) {
      return 0.0;
    }
    direction = delta.xy / horizontal;
    slope = delta.z / horizontal;
    reach = min(reach, horizontal);
  }

  // The stride grows as the ray leaves the surface: near the receiver the
  // samples must be fine enough to catch a neighbouring wall, but a long dawn
  // shadow would otherwise run out of samples and end at a straight line
  // drawn across the world.
  float travelled = 0.0;
  float stride = stepCells;
  for (int index = 1; index <= ${SHADOW_MARCH_STEPS}; index += 1) {
    travelled += stride;
    stride *= ${SHADOW_MARCH_GROWTH.toFixed(2)};
    if (travelled > reach) {
      break;
    }
    float rayHeight = height + slope * travelled;
    if (rayHeight > uFieldParams.w) {
      // Above everything the world can contain: nothing left to hit.
      break;
    }
    float occluder = occluderHeight(world + direction * travelled);
    if (occluder < 0.0) {
      break;
    }
    if (occluder > rayHeight + bias) {
      return 1.0;
    }
  }
  return 0.0;
}

void main() {
  vec2 mapPixel = vTextureCoord * uInputSize.xy + uOutputFrame.xy;
  vec2 mapPosition = mapPixel / uMapSize;
  vec4 surface = texture(uHeightMap, mapPosition);
  // Quantize to whole elevation steps before comparing so neither the shadow
  // test nor the unprojection can flicker between adjacent map rows.
  float surfaceSteps = floor(surface.r * uShadowParams.y + 0.5);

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

  float shadowed = 0.0;
  if (uShadowParams.x > 0.0 && contribution > 0.0) {
    shadowed = shadowFactor(world, surfaceSteps) * uShadowParams.x;
  }

  // Face shading: a wall turned away from the light keeps only part of its
  // contribution. Visible walls carry +x / +y normals in the blue channel.
  float faceLight = 1.0;
  if (uFaceShading.z > 0.0 && surface.b >= 0.25) {
    vec2 normal = surface.b < 0.75 ? vec2(1.0, 0.0) : vec2(0.0, 1.0);
    float facing = clamp(dot(normal, toLight), 0.0, 1.0);
    faceLight = 1.0 - uFaceShading.z * (1.0 - facing);
  }

  float value = max(0.0, contribution * (1.0 - shadowed) * faceLight);
  // Premultiplied, so an additive blit accumulates exactly what a coloured
  // fill of this alpha would have.
  finalColor = vec4(uLightColor.rgb * value, value);
}
`;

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
  readonly stepCells: number;
  /** Hard cap on how far a directional ray travels, in cells. */
  readonly maximumReachCells: number;
  /** Slack in elevation steps that keeps a surface out of its own shadow. */
  readonly bias: number;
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
    uFieldSize: { value: [1, 1, 0.5, 0.5], type: 'vec4<f32>' },
  });
  const filter = Filter.from({
    gl: { vertex: defaultFilterVert, fragment },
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
  uniforms.uFieldSize = [field.widthTexels, field.heightTexels, field.stepCells, field.bias];
  const projectionConfig = uniforms.uProjectionConfig as number[];
  uniforms.uProjectionConfig = [
    projectionConfig[0] ?? 64,
    projectionConfig[1] ?? 32,
    projectionConfig[2] ?? 16,
    field.maximumReachCells,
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
