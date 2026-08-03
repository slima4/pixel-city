# Pixel Lighting Pipeline

Status: Phase 2B foundation accepted.

## Runtime path

Source PNGs are immutable. Authored sprites tagged `pixel-art` receive a shared PixiJS shader material; graybox and fallback placements continue using the geometry overlay path.

```text
immutable nearest-neighbor sprite
  -> sprite-local quantized lighting filter
  -> emissive silhouette pass
  -> coarse shadow/debug geometry
```

The shader currently evaluates the two strongest visible lights for each authored sprite. It receives ambient color/intensity, quantization bands, light positions in sprite-local pixels, color, radius, intensity, and enabled state as uniforms. Light movement updates uniforms; it never rewrites or re-uploads a texture.

## Pixel-art rules

- Keep atlas textures nearest-neighbor and immutable.
- Keep illumination bands discrete; do not introduce smooth gradients or blur.
- Unpremultiply before color math and premultiply alpha before output.
- Keep emissive windows/signs in a separate mask or authored render part when the asset graduates from the current silhouette fallback.
- Use the overlay path as a debug comparison and low-end fallback.

## Scaling plan

The per-sprite filter is intentionally limited to authored/hero sprites because Pixi filters introduce a render-target pass per filtered object. When the authored count grows, move the same uniform model to a shared quarter-resolution light-field render texture sampled by one scene material. The shader contract should remain unchanged.

## Acceptance

- `pnpm check` passes.
- Fixed camera/light state produces stable output.
- Source atlas bytes and texture ownership do not change when lights move.
- Non-authored dense fixtures retain the existing redraw and memory budgets.
