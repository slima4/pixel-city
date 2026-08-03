import { defaultFilterVert, Filter, type TextureSource, UniformGroup } from 'pixi.js';

const fragment = `
precision highp float;

in vec2 vTextureCoord;
out vec4 finalColor;

uniform sampler2D uTexture;
uniform sampler2D uLightMap;
uniform vec4 uInputSize;
uniform vec4 uOutputFrame;
uniform vec2 uMapSize;
uniform float uArtScale;

void main() {
  vec4 scene = texture(uTexture, vTextureCoord);
  vec2 screenPosition = vTextureCoord * uInputSize.xy + uOutputFrame.xy;
  // Snap every screen pixel to its art texel's center. Dividing by the
  // viewport instead drifts when the viewport is not an exact multiple of
  // the art scale, duplicating light-map rows as thin line artifacts.
  vec2 artTexel = (floor(screenPosition / uArtScale) + 0.5) / uMapSize;
  vec3 light = texture(uLightMap, artTexel).rgb;
  finalColor = vec4(scene.rgb * light, scene.a);
}
`;

export interface LightingCompositeFilter extends Filter {
  lightingCompositeUniforms: UniformGroup;
}

/**
 * Multiplies the rendered scene by an art-resolution light map sampled in
 * screen space. The light map texture is owned by the renderer and may be
 * resized between frames; the filter keeps sampling the same source.
 */
export function createLightingCompositeFilter(lightMap: TextureSource): LightingCompositeFilter {
  const lightingCompositeUniforms = new UniformGroup({
    uMapSize: { value: [1, 1], type: 'vec2<f32>' },
    uArtScale: { value: 1, type: 'f32' },
  });
  const filter = Filter.from({
    gl: { vertex: defaultFilterVert, fragment },
    resources: { lightingCompositeUniforms, uLightMap: lightMap },
    resolution: 'inherit',
    antialias: 'off',
  }) as LightingCompositeFilter;
  filter.lightingCompositeUniforms = lightingCompositeUniforms;
  return filter;
}

export function setLightingCompositeViewport(
  filter: LightingCompositeFilter,
  mapWidth: number,
  mapHeight: number,
  artScale: number,
): void {
  filter.lightingCompositeUniforms.uniforms.uMapSize = [mapWidth, mapHeight];
  filter.lightingCompositeUniforms.uniforms.uArtScale = artScale;
}
