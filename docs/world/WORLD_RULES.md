# World Rules

Status: Accepted for Phase 1, with projection/scale in [`ADR 0002`](../architecture/decisions/0002-projection-scale-and-camera.md) and depth ordering in [`ADR 0003`](../architecture/decisions/0003-world-object-depth-and-occlusion-parts.md)

## 1. Coordinate spaces

Keep coordinate spaces explicit and never mix them implicitly.

| Space | Unit | Purpose |
|---|---:|---|
| World cell | integer cell | Placement, navigation, chunk ownership |
| World subcell | fractional cell | Smooth actor and vehicle movement |
| Elevation | integer step | Bridges, curbs, floors, and render sorting |
| Texture pixel | pixel | Sprite source rectangles and anchors |
| Screen | CSS/device pixel | Camera, pointer input, and UI |

Each transform between spaces belongs in one tested projection module.

## 2. Accepted grid and projection

- Logical cell size: one authored ground unit.
- Isometric tile ratio: 2:1.
- Prototype display size: 64 × 32 texture pixels per ground cell at zoom 1.
- World axes: `+x` southeast on screen, `+y` southwest on screen, `+z` upward.
- Cell positions are integers for placed static objects; moving actors may use fractional coordinates.
- Elevation is separate from `x` and `y`.

For a world point `(x, y, z)` and configured tile dimensions `(tileWidth, tileHeight)`:

```text
screenX = (x - y) * tileWidth / 2
screenY = (x + y) * tileHeight / 2 - z * elevationStepPixels
```

Camera translation and zoom are applied after projection. The prototype must verify these values before art production.

## 3. Chunks

- Default proposal: 32 × 32 world cells.
- Chunk file name: `<chunk-x>_<chunk-y>.chunk.json`; negatives retain the minus sign.
- Every static placement has exactly one owner chunk determined by its origin cell.
- Objects may overlap chunk boundaries when their manifest footprint allows it.
- A chunk declares its schema version and coordinates.
- Cross-chunk relationships use stable entity IDs, never array indexes.
- Loading a chunk must not require loading every neighboring chunk.

## 4. Render layers

Use this global layer vocabulary. New layers require an architecture decision because inconsistent local layers create overlap bugs.

| Order | Layer ID | Typical content |
|---:|---|---|
| 0 | `ground` | Grass, soil, base terrain |
| 10 | `ground_detail` | Markings, cracks, stains |
| 20 | `infrastructure` | Roads, rails, sidewalks, curbs |
| 30 | `ground_prop` | Drains, litter, low planters |
| 40 | `structure` | Buildings, walls, large trees |
| 50 | `vehicle` | Cars, buses, bicycles |
| 60 | `actor` | People and animals |
| 70 | `overhead` | Canopies, elevated tracks, tree canopy overlays |
| 80 | `effect` | Smoke, steam, weather, temporary effects |
| 90 | `annotation` | In-world highlights used by UI/debugging |

An asset declares its default layer. A placement may override it only when the asset explicitly allows an override.

Layers are grouped into ordered render phases. `ground`, `ground_detail`, and `infrastructure` retain separate early phases. `ground_prop`, `structure`, `vehicle`, and `actor` share one world-object phase and compare depth before layer, allowing a person or car to pass behind a structure. `overhead`, `effect`, and `annotation` retain separate late phases.

The accepted stable tuple is:

```text
(renderPhase, x + y, z, y, sortBias, renderLayer, stableRenderId)
```

Manifest-authored render parts may add integer sort offsets for tall or multi-cell assets. They align to the same placement origin and do not create extra world entities.

## 5. Placement model

A placement references an asset manifest entry and provides world position. It does not repeat texture geometry.

```json
{
  "id": "prop.newsstand.001",
  "assetId": "street.newsstand.red.v1",
  "position": { "x": 12, "y": 8, "z": 0 },
  "orientation": "se",
  "variant": "open",
  "sortBias": 0,
  "tags": ["commercial", "interactive"]
}
```

Rules:

- Placement IDs are unique within a world and should remain stable after release.
- Asset IDs are semantic and versioned only for breaking visual/placement changes.
- `position` locates the asset's world origin, not the top-left texture pixel.
- Texture anchor maps the texture to that world origin.
- Footprint lists occupied cells relative to the origin.
- Orientation must be supported by the asset manifest.
- Variants must be declared by the asset manifest.
- `sortBias` is a narrow escape hatch, not the primary ordering mechanism.

## 6. Roads and pedestrian space

Road networks should be semantic, not only painted tiles.

- Roads declare lanes, direction, allowed traffic, speed class, and connections.
- Sidewalks declare walkable polygons/cells and crossing connections.
- Crosswalks join pedestrian graphs and reference traffic control where applicable.
- Building entrances connect a lot/building to pedestrian space.
- Service alleys and loading zones have explicit access rules.
- Visual road markings are derived from or validated against the semantic network.

## 7. Lots and buildings

- Every building belongs to a lot.
- A lot has street frontage, access points, land-use tags, and occupied cells.
- A building declares ground footprint, height/elevation range, entrances, and optional interior portals.
- Facade art and collision/navigation data are separate.
- Mixed-use buildings may expose multiple venue IDs.
- Repeated buildings should support controlled variants to prevent obvious cloning.

## 8. Venues and institutions

Cafes, restaurants, offices, schools, and kindergartens use the same venue contract with specialized tags and schedules.

A venue may declare:

- Public name and localized description
- Category and era notes
- Entrances and service entrances
- Opening schedule
- Staff/customer capacity bands
- Ambient scenes and sound zone
- Inspection points

Schools and kindergartens require deliberate safeguarding in storytelling: no exploitative interactions, and children remain contextual background characters rather than trackable personal profiles.

## 9. Micro-stories

A micro-story is authored separately from physical placement and references participants/locations by stable IDs or tags.

- It has trigger conditions, duration, cooldown, and priority.
- It must define safe interruption behavior when a chunk unloads.
- It may reserve participants temporarily but cannot permanently block base schedules.
- Repetition should be controlled by cooldowns and variant selection.
- Essential place identity must not depend on a rare random event.

## 10. City grammar

Districts should feel different through constraints, not only different colors. Each district definition should specify:

- Street/block scale and dominant circulation pattern
- Land-use mix and building height range
- Density and income presentation without caricature
- Vegetation and public-space language
- Signage, materials, and street-furniture families
- Traffic and pedestrian intensity by time band
- Signature landmarks and recurring ordinary details

## 11. Validation invariants

The content build must fail when:

- An ID or reference is missing/duplicated.
- A required asset orientation or variant does not exist.
- A footprint conflicts with an exclusive occupied cell.
- A placement falls outside declared world/chunk bounds without an explicit exception.
- A navigation entrance connects to no valid path.
- A texture rectangle exceeds its atlas bounds.
- An anchor is outside an asset's permitted anchor policy.
- A file uses an unsupported schema version.
