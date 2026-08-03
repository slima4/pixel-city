import { defaultFilterVert, Filter, type TextureSource, UniformGroup } from 'pixi.js';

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

void main() {
  vec4 light = texture(uTexture, vTextureCoord);
  vec2 mapPosition = (vTextureCoord * uInputSize.xy + uOutputFrame.xy) / uMapSize;
  vec4 ceiling = texture(uShadowCeiling, mapPosition);
  vec4 surface = texture(uHeightMap, mapPosition);
  bool selfOwned = abs(ceiling.g - surface.g) < 0.002;
  // Quantize both heights to whole elevation steps before comparing so the
  // test cannot flicker between adjacent rows of the height map.
  float surfaceSteps = floor(surface.r * uShadowParams.y + 0.5);
  float ceilingSteps = floor(ceiling.r * uShadowParams.y + 0.5);
  // A wall receives a cast shadow only when it faces the light. The visible
  // walls have +x / +y normals; the ceiling's blue channel carries the
  // shadow travel-direction sign bits, and light travelling toward positive
  // x (or y) arrives from behind the matching wall. Float math only: the
  // filter compiles as GLSL ES 1.00, which has no bitwise operators.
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
  // Directional face shading: walls turned away from the light lose part of
  // this light's contribution, sweeping around buildings as the sun moves.
  // uFaceShading = (travelX, travelY, strength, enabled).
  float faceLight = 1.0;
  if (uFaceShading.w > 0.5 && surface.b >= 0.25) {
    vec2 normal = surface.b < 0.75 ? vec2(1.0, 0.0) : vec2(0.0, 1.0);
    if (dot(uFaceShading.xy, normal) >= 0.0) {
      faceLight = 1.0 - uFaceShading.z;
    }
  }
  finalColor = light * (1.0 - shadowed) * faceLight;
}
`;

export interface ShadowApplyFilter extends Filter {
  shadowApplyUniforms: UniformGroup;
}

/**
 * Attenuates one light's contribution where a shadow falls, using per-pixel
 * heights: the ceiling texture encodes how high each shadow reaches (sloping
 * from the caster's top down to the ground at the shadow tip) and the height
 * map encodes the world height of the visible surface at each screen pixel.
 * A pixel is shadowed only when the shadow ceiling is above the surface, so
 * shadows climb neighbouring walls but never leak onto roofs or foreground
 * structures taller than the ceiling. Both maps are owned by the renderer and
 * may be resized between frames; the filter keeps sampling the same sources.
 */
export function createShadowApplyFilter(
  shadowCeiling: TextureSource,
  heightMap: TextureSource,
  shadowStrength: number,
  maxHeightSteps: number,
): ShadowApplyFilter {
  const shadowApplyUniforms = new UniformGroup({
    uMapSize: { value: [1, 1], type: 'vec2<f32>' },
    uShadowParams: { value: [shadowStrength, maxHeightSteps], type: 'vec2<f32>' },
    uFaceShading: { value: [0, 0, 0, 0], type: 'vec4<f32>' },
  });
  const filter = Filter.from({
    gl: { vertex: defaultFilterVert, fragment },
    resources: { shadowApplyUniforms, uShadowCeiling: shadowCeiling, uHeightMap: heightMap },
    resolution: 'inherit',
    antialias: 'off',
  }) as ShadowApplyFilter;
  // The filtered quad composites with the FILTER's blend mode, not the
  // sprite's: without this the shadowed light would replace the accumulated
  // light map instead of adding to it.
  filter.blendMode = 'add';
  filter.shadowApplyUniforms = shadowApplyUniforms;
  return filter;
}

export function setShadowApplyMapSize(
  filter: ShadowApplyFilter,
  width: number,
  height: number,
): void {
  filter.shadowApplyUniforms.uniforms.uMapSize = [width, height];
}

/**
 * Configures directional face shading for the next light blit: walls whose
 * outward normal does not oppose the light's ground-plane travel direction
 * lose `strength` of this light's contribution. Pass strength 0 to disable
 * (point and spot lights wrap too locally to face-shade meaningfully).
 */
export function setShadowApplyFaceShading(
  filter: ShadowApplyFilter,
  travelX: number,
  travelY: number,
  strength: number,
): void {
  filter.shadowApplyUniforms.uniforms.uFaceShading = [
    travelX,
    travelY,
    strength,
    strength > 0 ? 1 : 0,
  ];
}
