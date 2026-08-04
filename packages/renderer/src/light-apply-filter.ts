import { defaultFilterVert, Filter, type TextureSource, UniformGroup } from 'pixi.js';

export const LIGHT_KIND_POINT = 0;
export const LIGHT_KIND_SPOT = 1;
export const LIGHT_KIND_DIRECTIONAL = 2;

const fragment = `
precision highp float;

in vec2 vTextureCoord;
out vec4 finalColor;

uniform sampler2D uTexture;
uniform sampler2D uShadowCeiling;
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

void main() {
  vec2 mapPixel = vTextureCoord * uInputSize.xy + uOutputFrame.xy;
  vec2 mapPosition = mapPixel / uMapSize;
  vec4 ceiling = texture(uShadowCeiling, mapPosition);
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

  // Cast shadows: the ceiling texture stores how high the shadow reaches, and
  // a wall only receives one when it faces the light that threw it.
  bool selfOwned = abs(ceiling.g - surface.g) < 0.002;
  float ceilingSteps = floor(ceiling.r * uShadowParams.y + 0.5);
  float directionBits = floor(ceiling.b * 3.0 + 0.5);
  bool travelXPositive = mod(directionBits, 2.0) >= 1.0;
  bool travelYPositive = directionBits >= 2.0;
  bool faceReceives = surface.b < 0.25
    ? true
    : surface.b < 0.75
      ? !travelXPositive
      : !travelYPositive;
  float shadowed =
    ceiling.a > 0.001 && !selfOwned && faceReceives && ceilingSteps > surfaceSteps
      ? uShadowParams.x
      : 0.0;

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
  readonly faceShadingStrength: number;
  /** 0 disables the shadow test for lights that cast none. */
  readonly shadowStrength: number;
}

/**
 * Evaluates one light per screen pixel and attenuates it where a shadow falls.
 * The height map gives each pixel the elevation of the surface drawn there, so
 * the filter can unproject back to the world point and measure the real
 * distance to the light — walls, roofs, and ground all read the light from
 * where they actually stand rather than from the ground plane beneath them.
 * Shadow ceilings encode how high each shadow reaches, so shadows climb
 * neighbouring walls without leaking onto taller roofs. Both maps are owned by
 * the renderer and may be resized between frames; the filter keeps sampling
 * the same sources.
 */
export function createLightApplyFilter(
  shadowCeiling: TextureSource,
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
  });
  const filter = Filter.from({
    gl: { vertex: defaultFilterVert, fragment },
    resources: { lightApplyUniforms, uShadowCeiling: shadowCeiling, uHeightMap: heightMap },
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
  uniforms.uSpotDirection = [light.directionX, light.directionY, 0, 0];
  uniforms.uFaceShading = [
    light.travelX,
    light.travelY,
    light.faceShadingStrength,
    light.faceShadingStrength > 0 ? 1 : 0,
  ];
  const shadowParams = uniforms.uShadowParams as number[];
  uniforms.uShadowParams = [light.shadowStrength, shadowParams[1] ?? 32];
}
