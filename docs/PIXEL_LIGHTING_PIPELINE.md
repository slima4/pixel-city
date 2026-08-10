# Pixel Lighting Pipeline

Status: screen-space light map with a world-space occluder field. Supersedes the
per-sprite filter this document described through Phase 2A.

## Runtime path

Source PNGs are immutable and nearest-neighbor. Nothing writes to them, and
moving a light never re-uploads a texture.

```text
scene container (sprites, graybox solids, batched ground)
  -> screen-space height map        what surface each pixel is, and how high
  -> world-space occluder field     what stands where, top down
  -> per-light apply pass           DDA march through the field, accumulated
  -> emissive pass                  authored masks, added into the light map
  -> composite                      scene x light map
```

The pipeline replaced a per-object Pixi filter, which cost a render target per
filtered sprite and could only afford the two strongest lights each. Cost now
scales with lights and screen area rather than with object count.

### Height map — the receiver

A screen-space map of what each pixel *is*, drawn in paint order so the nearest
surface wins. Channels: R = height in elevation steps over
`MAX_LIGHTING_HEIGHT_STEPS`, G = the owner tag, B = face orientation (0 flat,
128 +x wall, 255 +y wall), A = silhouette.

A placement with an authored `heightFrame` draws it as a sprite, with the owner
tag multiplied in via tint. Everything else falls back to per-step cuboid wall
slabs — flat fills per step, because a gradient dithers and stripes the shadow
test.

Rebuilt when the scene, camera, textures or viewport change. Light movement
leaves it alone.

### Occluder field — the caster

A world-aligned top-down heightfield covering the visible world plus the
distance a shadow can travel into it. Casters stamp their `lighting.shadowMasses`
into it — one patch per box, sorted so the tallest survives.

Masses matter because a single flat height over the footprint makes a tower with
a low storefront podium cast its full height across ground it does not stand on.
The offline height-map baker reads the same array, so caster and receiver cannot
describe a building differently.

Resolution is `texelsPerCell` (4 by default, adjustable in the debug panel) and
halves until the texture fits its texel cap, so a zoomed-out camera trades
crispness for coverage rather than failing. A mass thinner than a texel is drawn
as a whole one, centred where it stands: at its true size it covers no pixel
centre and vanishes, and a partly covered texel is worse still, because coverage
scales the fill and the occluder reads shorter than it is. One texel is the
thinnest shadow the field can draw.

A mass may set `"occludes": false` to receive light without stopping it — lamp
glass, railings, grilles. It still bakes into the height map at its real height,
so the surface is lit correctly; it just never reaches the field. Without it a
lamp whose head stands above its own bulb shadows the light it emits, and every
ray converging on that light is a coin flip, which speckles the street.

### Apply pass — one light at a time

Each light is evaluated per pixel against the height map and the field, alone,
then added to the accumulated map.

- **Shadowing** walks the field cell by cell from the lit surface toward the
  light, Amanatides–Woo grid traversal, up to `SHADOW_MARCH_STEPS`. Visiting
  every cell the ray crosses — instead of sampling at fixed distances — is what
  keeps the edge clean; a march that steps over cells decides occlusion by where
  its samples land, which saws the edge into teeth a stride wide.
- **Falloff** is quantized into `quantizationBands` discrete rings. A pixel
  inside *n* bands carries *n / bands* of the light.
- **Face shading** dots the surface normal against the direction to the light
  and gates through `smoothstep(0, 0.25, facing)`, so a face turned away takes
  nothing. A floor under the shading strength left back walls lit.

### Emissive and composite

Authored `emissiveFrame` masks are drawn additively into the light map, scaled by
`emissiveDayNightFactor(ambientIntensity)` — only lit openings glow, and only
after dark. Placements without a mask fall back to a whole-silhouette glow.

Compositing multiplies the scene by the light map, snapping each screen pixel to
its art texel center. Dividing by the viewport instead drifts whenever the
viewport is not an exact multiple of the art scale, duplicating light-map rows
as thin bright lines.

## Accepted limits

- 32 visible lights, 8 of them shadow-casting. Invalid snapshots throw rather
  than being silently clamped.
- Heights encode against a 64-step ceiling, so an eight-bit channel resolves
  a quarter of an elevation step. A setback tower reaches 36.
- Shadow reach is capped per frame; beyond it the field simply ends.

## Pixel-art rules

- Atlas textures stay nearest-neighbor and immutable.
- Illumination stays in discrete bands. No smooth gradients, no blur.
- Unpremultiply before color math, premultiply alpha before output.
- Emissive belongs in a mask or an authored render part, not in the color art.
- The graybox cuboid path stays as the fallback for assets without maps, and as
  the debug comparison.

## Authoring

Simple assets may still use `lighting.shadowMasses` to drive both the runtime
field and baked maps. Geometry-authored assets instead follow
[`ADR 0005`](architecture/decisions/0005-geometry-first-asset-pipeline.md): the
approved blockout exports per-pixel world Z, surface axis, and top-down caster
data before color art exists. The beauty pass registers to that export and does
not become an alternate source of height.

`pnpm generate:lighting-maps` remains the box-path fallback.
`pnpm audit:lighting-maps` reports art that no declared geometry describes,
which would otherwise read as street level.

What a box list cannot describe, the box baker cannot bake — an overhanging
cornice, a sloped roof, a railing. The detailed-building path now starts from an
orthographic geometry blockout rather than waiting to reverse-engineer one from
finished art.

The approved NW shophouse-v5 adds a paired-source variant for generated art.
One generation contains both the beauty and a geometry-identical technical
twin. The twin is flattened to a small exact semantic palette with no shading,
dithering, or material texture; explicit position/height rules convert those
IDs into the packed receiver and emissive maps. The beauty never supplies
height directly. This path is accepted only when silhouette registration and
the scale audit pass, and it does not authorize monocular-depth inference from
finished artwork.

## Acceptance

- `pnpm check` passes.
- Fixed camera and light state produce stable output.
- Source atlas bytes and texture ownership do not change when lights move.
- Non-authored dense fixtures hold their redraw and memory budgets.
- Redraw p95 stays inside the desktop frame budget, measured with
  `?benchmark=1`, never by hand.
