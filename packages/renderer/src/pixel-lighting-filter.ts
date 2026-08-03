import { defaultFilterVert, Filter, UniformGroup } from 'pixi.js';

const fragment = `
in vec2 vTextureCoord;
out vec4 finalColor;

uniform sampler2D uTexture;
uniform vec3 uAmbientColor;
uniform float uAmbientIntensity;
uniform float uQuantizationBands;
uniform vec2 uSpriteSize;
uniform vec2 uLight0Position;
uniform vec3 uLight0Color;
uniform float uLight0Radius;
uniform float uLight0Intensity;
uniform float uLight0Enabled;
uniform vec2 uLight1Position;
uniform vec3 uLight1Color;
uniform float uLight1Radius;
uniform float uLight1Intensity;
uniform float uLight1Enabled;

float quantizedFalloff(vec2 pixel, vec2 position, float radius, float intensity) {
  float distanceToLight = distance(pixel, position);
  float falloff = clamp(1.0 - distanceToLight / max(radius, 1.0), 0.0, 1.0) * intensity;
  return floor(falloff * uQuantizationBands) / uQuantizationBands;
}

void main() {
  vec4 sampleColor = texture(uTexture, vTextureCoord);
  if (sampleColor.a <= 0.0) {
    finalColor = sampleColor;
    return;
  }

  vec3 base = sampleColor.rgb / sampleColor.a;
  vec3 illumination = uAmbientColor * uAmbientIntensity;
  vec2 pixelPosition = vTextureCoord * uSpriteSize;
  float light0 = quantizedFalloff(pixelPosition, uLight0Position, uLight0Radius, uLight0Intensity) * uLight0Enabled;
  float light1 = quantizedFalloff(pixelPosition, uLight1Position, uLight1Radius, uLight1Intensity) * uLight1Enabled;
  illumination += uLight0Color * light0 * 0.72;
  illumination += uLight1Color * light1 * 0.72;
  vec3 lit = base * clamp(illumination, vec3(0.08), vec3(1.65));
  finalColor = vec4(lit * sampleColor.a, sampleColor.a);
}
`;

export interface PixelLightingFilterState {
  readonly ambientColor: readonly [number, number, number];
  readonly ambientIntensity: number;
  readonly quantizationBands: number;
  readonly spriteSize: readonly [number, number];
  readonly light0Position: readonly [number, number];
  readonly light0Color: readonly [number, number, number];
  readonly light0Radius: number;
  readonly light0Intensity: number;
  readonly light0Enabled: number;
  readonly light1Position: readonly [number, number];
  readonly light1Color: readonly [number, number, number];
  readonly light1Radius: number;
  readonly light1Intensity: number;
  readonly light1Enabled: number;
}

export interface PixelLightingFilter extends Filter {
  pixelLightingUniforms: UniformGroup;
}

export function createPixelLightingFilter(): PixelLightingFilter {
  const pixelLightingUniforms = new UniformGroup({
    uAmbientColor: { value: [1, 1, 1], type: 'vec3<f32>' },
    uAmbientIntensity: { value: 1, type: 'f32' },
    uQuantizationBands: { value: 6, type: 'f32' },
    uSpriteSize: { value: [1, 1], type: 'vec2<f32>' },
    uLight0Position: { value: [0, 0], type: 'vec2<f32>' },
    uLight0Color: { value: [1, 1, 1], type: 'vec3<f32>' },
    uLight0Radius: { value: 1, type: 'f32' },
    uLight0Intensity: { value: 0, type: 'f32' },
    uLight0Enabled: { value: 0, type: 'f32' },
    uLight1Position: { value: [0, 0], type: 'vec2<f32>' },
    uLight1Color: { value: [1, 1, 1], type: 'vec3<f32>' },
    uLight1Radius: { value: 1, type: 'f32' },
    uLight1Intensity: { value: 0, type: 'f32' },
    uLight1Enabled: { value: 0, type: 'f32' },
  });
  const filter = Filter.from({
    gl: { vertex: defaultFilterVert, fragment },
    resources: { pixelLightingUniforms },
    // Hero sprites use a half-resolution pass; nearest sampling keeps the pixel language crisp.
    resolution: 0.5,
    antialias: 'off',
  }) as PixelLightingFilter;
  filter.pixelLightingUniforms = pixelLightingUniforms;
  return filter;
}

export function setPixelLightingFilterState(
  filter: PixelLightingFilter,
  state: Readonly<PixelLightingFilterState>,
): void {
  const uniforms = filter.pixelLightingUniforms.uniforms;
  uniforms.uAmbientColor = [...state.ambientColor];
  uniforms.uAmbientIntensity = state.ambientIntensity;
  uniforms.uQuantizationBands = state.quantizationBands;
  uniforms.uSpriteSize = [...state.spriteSize];
  uniforms.uLight0Position = [...state.light0Position];
  uniforms.uLight0Color = [...state.light0Color];
  uniforms.uLight0Radius = state.light0Radius;
  uniforms.uLight0Intensity = state.light0Intensity;
  uniforms.uLight0Enabled = state.light0Enabled;
  uniforms.uLight1Position = [...state.light1Position];
  uniforms.uLight1Color = [...state.light1Color];
  uniforms.uLight1Radius = state.light1Radius;
  uniforms.uLight1Intensity = state.light1Intensity;
  uniforms.uLight1Enabled = state.light1Enabled;
}
