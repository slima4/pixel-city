import type {
  GrayboxChunk,
  GrayboxFootprintCell,
  GrayboxPlacement,
  GrayboxShadowHeightGrid,
} from './graybox-contracts.js';

// Both authored sprites are ~2 cells wide, so each stands on a 2×2 block.
const blockFootprint: readonly GrayboxFootprintCell[] = [
  { x: 0, y: 0, occupancy: 'solid' },
  { x: 1, y: 0, occupancy: 'solid' },
  { x: 0, y: 1, occupancy: 'solid' },
  { x: 1, y: 1, occupancy: 'solid' },
];

/**
 * Caster heights per quarter cell over a 2×2 block, measured off the sprites.
 *
 * Depth and height trade off exactly under this projection — a patch moved half
 * a cell away from the camera and raised one step lands on the same pixels — so
 * nothing drawn above the ground can fix both at once, and a grid that is too
 * far forward and too tall still sits perfectly on the roof.
 *
 * Ground contact is the one unambiguous read, because z is known to be zero
 * there. Walking up each art column to where the building meets its drawn
 * pavement gives the two visible wall lines, and those pin the plan position;
 * the silhouette's side vertices give the roof's size; the roof's own vertex
 * then gives the height. Both sprites stand well inside their block, with a
 * pavement strip in front:
 *
 *   store   walls at local 1.77 / 1.78, roof 1.70 cells, 4.2 steps tall
 *   tower   walls at local 1.32 / 1.32, roof 1.17 cells, 9.1 steps tall
 *
 * Roof clutter keeps the ambiguity, since a tank stands above the ground: its
 * silhouette fixes its diameter and its art column, not how far back it sits.
 * Resolving it against the measured roof height puts both tanks where drawn.
 *
 * Rows run +y (screen left-down), columns +x (screen right-down), both from
 * the block's minimum corner — so the camera-facing corner is the last row's
 * last column.
 */
function shadowHeightGrid(rows: readonly (readonly number[])[]): GrayboxShadowHeightGrid {
  return { samplesPerCell: 4, heightSteps: rows.flat() };
}

// The store nearly fills its block: four storeys out to local 1.77, then the
// pavement strip its awnings hang over. Its water tank stands by the right
// corner, hard against the parapet.
const cornerStoreShadow = shadowHeightGrid([
  [4, 4, 4, 4, 4, 4, 4, 1],
  [4, 4, 4, 4, 4, 4, 4, 1],
  [4, 4, 4, 4, 4, 5.5, 4, 1],
  [4, 4, 4, 4, 4, 4, 4, 1],
  [4, 4, 4, 4, 4, 4, 4, 1],
  [4, 4, 4, 4, 4, 4, 4, 1],
  [4, 4, 4, 4, 4, 4, 4, 1],
  [1, 1, 1, 1, 1, 1, 1, 1],
]);

// The tower's mass covers barely a third of its block, with the storefront
// annex along its +x side and pavement in front of both. A flat 10-step box
// cast nine storeys of shadow from ground the tower does not stand on.
const apartmentTowerShadow = shadowHeightGrid([
  [9, 9, 9, 9, 9, 0, 0, 0],
  [9, 9, 9, 9, 9, 2, 2, 2],
  [9, 9, 10.5, 9, 9, 2, 2, 2],
  [9, 9, 9, 9, 9, 2, 2, 2],
  [9, 9, 9, 9, 9, 2, 2, 2],
  [0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0],
]);

function cornerStore(
  id: string,
  x: number,
  y: number,
  tags: readonly string[] = [],
): GrayboxPlacement {
  return {
    id,
    assetId: 'prototype.corner-store.v1',
    position: { x, y, z: 0 },
    kind: 'building',
    renderLayer: 'structure',
    sortBias: 100,
    // 126px-wide art spans a 2×2 cell block (2 cells × 64px tile width).
    footprint: blockFootprint,
    logicalSize: { width: 126, height: 128 },
    // Anchor = art pixel over the 2×2 block center: base tip 126 minus
    // the 32px half-height of a 2×2 iso diamond.
    anchor: { x: 63, y: 94 },
    visualBounds: { x: 0, y: 0, width: 126, height: 128 },
    interactionBounds: { x: 0, y: 0, width: 126, height: 128 },
    frame: { atlasId: 'prototype.pixelart.v1', regionId: 'corner_store' },
    heightFrame: { atlasId: 'prototype.pixelart.v1.height', regionId: 'corner_store' },
    emissiveFrame: { atlasId: 'prototype.pixelart.v1.emissive', regionId: 'corner_store' },
    lighting: {
      castsShadow: true,
      shadowHeightSteps: 4,
      shadowHeightGrid: cornerStoreShadow,
      emissive: { color: '#ffb347', intensity: 0.28 },
    },
    tags: ['prototype', 'pixel-art', 'debug-scene', ...tags],
  };
}

function apartmentTower(
  id: string,
  x: number,
  y: number,
  tags: readonly string[] = [],
): GrayboxPlacement {
  return {
    id,
    assetId: 'prototype.apartment-tower.v1',
    position: { x, y, z: 0 },
    kind: 'building',
    renderLayer: 'structure',
    sortBias: 110,
    // Tower art is ~1.7 cells wide; authored as 2×2 until the sprite is
    // redrawn to the exact 128px block width.
    footprint: blockFootprint,
    logicalSize: { width: 107, height: 220 },
    anchor: { x: 53, y: 186 },
    visualBounds: { x: 0, y: 0, width: 107, height: 220 },
    interactionBounds: { x: 0, y: 0, width: 107, height: 220 },
    frame: { atlasId: 'prototype.pixelart.tower.v1', regionId: 'apartment_tower' },
    heightFrame: { atlasId: 'prototype.pixelart.tower.v1.height', regionId: 'apartment_tower' },
    emissiveFrame: {
      atlasId: 'prototype.pixelart.tower.v1.emissive',
      regionId: 'apartment_tower',
    },
    lighting: {
      castsShadow: true,
      shadowHeightSteps: 9,
      shadowHeightGrid: apartmentTowerShadow,
      emissive: { color: '#ffb347', intensity: 0.16 },
    },
    tags: ['prototype', 'pixel-art', 'debug-scene', 'tall', ...tags],
  };
}

/**
 * A six-building block, two terraces of three. Neighbours touch along +x so
 * cast shadows still have to climb a wall standing right against them, but the
 * terraces are a cell apart along +y, because a shadow needs open ground to
 * fall on before it reaches the next building — with the terraces flush there
 * was nowhere to see its shape, only where it crossed a facade.
 *
 * Towers and stores alternate so every short roof sits beside a tall wall.
 */
function neighborhoodBlock(originX: number, originY: number): readonly GrayboxPlacement[] {
  const placements: GrayboxPlacement[] = [];
  for (let row = 0; row < 2; row += 1) {
    for (let column = 0; column < 3; column += 1) {
      const x = originX + column * 2;
      const y = originY + row * 3;
      const id = `pixel-art.neighborhood.${row}.${column}`;
      placements.push(
        (row + column) % 2 === 0
          ? apartmentTower(id, x, y, ['neighborhood'])
          : cornerStore(id, x, y, ['neighborhood']),
      );
    }
  }
  return placements;
}

/**
 * One flat paved area, sized in cells. Ground is authored as a few large
 * areas rather than a tile each: every fallback placement costs its own
 * Graphics, and a cell-by-cell floor spent more time rebuilding the scene
 * than the buildings standing on it.
 */
function groundArea(
  id: string,
  x: number,
  y: number,
  widthCells: number,
  heightCells: number,
  road: boolean,
): GrayboxPlacement {
  const footprint: GrayboxFootprintCell[] = [];
  for (let row = 0; row < heightCells; row += 1) {
    for (let column = 0; column < widthCells; column += 1) {
      footprint.push({ x: column, y: row, occupancy: road ? 'road' : 'walkable' });
    }
  }
  // The block's iso diamond: (w + h) tile-halves across, the same in height.
  const span = widthCells + heightCells;
  return {
    id,
    assetId: road ? 'prototype.road.v1' : 'prototype.pavement.v1',
    position: { x, y, z: 0 },
    kind: 'terrain',
    renderLayer: 'ground',
    sortBias: 0,
    footprint,
    logicalSize: { width: span * 32, height: span * 16 },
    anchor: { x: span * 16, y: span * 8 },
    tags: road
      ? ['prototype', 'debug-scene', 'ground', 'road']
      : ['prototype', 'debug-scene', 'ground'],
  };
}

/**
 * Flat paving under the sprites. Without it a cast shadow falls on empty
 * background and only the fraction that happens to cross a neighbouring wall
 * is visible, which hides exactly the ground footprint the occluder field
 * exists to get right. Two-cell road lanes cross the block so a tower's
 * shadow runs over a colour change and its edge stays readable.
 */
function groundTiles(): readonly GrayboxPlacement[] {
  return [
    groundArea('pixel-art.ground.nw', 66, 71, 12, 7, false),
    groundArea('pixel-art.ground.ne', 80, 71, 6, 7, false),
    groundArea('pixel-art.ground.sw-upper', 66, 80, 12, 2, false),
    groundArea('pixel-art.ground.se-upper', 80, 80, 6, 2, false),
    groundArea('pixel-art.ground.sw-lower', 66, 83, 12, 8, false),
    groundArea('pixel-art.ground.se-lower', 80, 83, 6, 8, false),
    groundArea('pixel-art.road.cross', 66, 78, 20, 2, true),
    groundArea('pixel-art.road.north', 78, 71, 2, 7, true),
    groundArea('pixel-art.road.mid', 78, 80, 2, 2, true),
    groundArea('pixel-art.road.south', 78, 83, 2, 8, true),
    // The alley the two terraces stand either side of.
    groundArea('pixel-art.road.alley', 66, 82, 20, 1, true),
  ];
}

/** A small authored sprite block used to validate real atlas rendering. */
export function createPixelArtLightingFixture(): readonly GrayboxChunk[] {
  return [
    {
      x: 2,
      y: 2,
      placements: [
        ...groundTiles(),
        // Reserved foreground cells: keep the authored sprites clear of the
        // stress grid the debug scene draws behind them.
        cornerStore('pixel-art.corner-store', 71, 75),
        apartmentTower('pixel-art.apartment-tower', 75, 75),
        ...neighborhoodBlock(70, 80),
      ],
    },
  ];
}
