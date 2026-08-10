# Art Direction and Acceptance Rules

Status: Phase 2 baseline. Changes require review in the mixed scale district.

This document is deliberately narrower than a city style guide. It establishes the shared color and lighting constraints needed to make the scale kit comparable. It does not approve a production district, brand language, or final texture density.

## 1. Visual baseline

- Readable pixel clusters take priority over gradients, antialiasing, and subpixel detail.
- Materials share a muted 1987 urban register. Saturated colors are accents, not the default surface of a whole scene.
- Silhouettes must remain legible at zoom 1 beside the standard person.
- Texture and wear may break a flat surface, but may not obscure doors, windows, kerbs, vehicle roofs, or other scale references.
- New kit assets are reviewed together in `?scene=scale`, never only as isolated sprites.
- Structures and other geometry-sensitive assets begin with the measured blockout and registration gates in ADR 0005. Beauty art does not establish scale.

## 2. Working palette

These are role colors, not a restriction to one global indexed palette. A sprite may use nearby ramps when a material needs them, but each ramp should remain compact and should reuse these roles where practical.

| Role | Hex | Use |
|---|---|---|
| Ink | `#2f292b` | Deep outlines, recesses, tyre and frame separation |
| Asphalt | `#36383d` | Road and dark neutral surfaces |
| Cool shadow | `#485660` | Glass, metal shadow, cool ambient separation |
| Masonry shadow | `#705045` | Brick and warm wall shadow |
| Masonry mid | `#946a5a` | Primary warm facade |
| Masonry light | `#a6826f` | Sunward edge and trim |
| Concrete | `#968b82` | Pavement, coping, pale stone |
| Foliage dark | `#344d3c` | Tree shadow and dense vegetation |
| Foliage mid | `#4f714d` | Primary vegetation |
| Foliage light | `#78915d` | Leaf clusters facing sky |
| Vehicle ochre | `#b77b32` | Era-appropriate high-visibility vehicle accent |
| Warm emissive | `#e6aa50` | Lit windows and practical lamps |
| Signal red | `#a94b46` | Small signs, lamps, and safety accents |

Alpha is binary in authored color art unless a renderer effect explicitly requires otherwise. Do not use transparent edge smoothing.

## 3. Baked light direction

- Color art assumes soft ambient light plus a restrained key from screen upper-left.
- The two visible isometric walls differ by one compact value step; neither wall may be crushed to black.
- Roofs and upward-facing surfaces use the lightest value in their material ramp.
- Runtime lighting supplies time of day, cast shadows, and local lights. Do not paint long directional shadows into a sprite.
- Baked contrast must remain readable at day ambient and must not prevent the night light map from changing the material.

## 4. Emissive material

- Emissive contribution belongs in a dedicated mask referenced by `emissiveFrame`; color alone is not the runtime contract.
- Generated blockouts may derive that mask deterministically from the reserved warm-emissive source color. Production art authors the mask explicitly when color-threshold extraction is ambiguous.
- The color sprite must still read when emissive contribution is disabled.
- Emissive masks cover the source opening or lamp, not the halo around it.
- A practical emitter is declared separately when the source should illuminate nearby geometry.
- Warm emissive uses the shared warm role by default. Another hue needs a concrete semantic reason such as a signal or sign.

## 5. Scale-kit acceptance

Every authored kit asset must:

1. State its footprint, elevation, openings, and orientation against `world/ASSET_SPEC.md` section 5.
2. For geometry-sensitive assets, pass blockout approval before the beauty pass and preserve its registered structural silhouette in every orientation.
3. Pass `pnpm audit:asset-scale` and `pnpm audit:lighting-maps` where lighting maps apply.
4. Generate receiver, face, caster, anchor, footprint, and bounds data together; never repair one derived output by hand.
5. Render beside the standard person and at least two unlike materials in the scale district.
6. Remain identifiable at zoom 1 in east-sun, west-sun, and night states.
7. Carry no real brand, copied building identity, or detail that contradicts the fictional 1987 setting.
8. Regenerate without hand-editing derived atlases or lighting maps.

The intersection kit exits this gate only when one vehicle, one tree, lane and sidewalk modules, a door and floor module, and the shophouse read as one scene in every supported sun state.
