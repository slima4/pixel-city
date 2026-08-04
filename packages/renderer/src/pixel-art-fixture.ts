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
 * Caster heights per quarter cell over a 2×2 block, read off the sprites: each
 * art column's tallest pixel collapses onto one footprint-edge cell, so the
 * silhouette gives an exact height profile along the two visible edges.
 *
 * Rows run +y (screen left-down), columns +x (screen right-down), both from
 * the block's minimum corner — so the camera-facing corner is the last row's
 * last column.
 */
function shadowHeightGrid(rows: readonly (readonly number[])[]): GrayboxShadowHeightGrid {
  return { samplesPerCell: 4, heightSteps: rows.flat() };
}

// The store fills its block except for the awning strip along the two far
// edges, which stands about a storey tall.
const cornerStoreShadow = shadowHeightGrid([
  [1, 1, 1, 1, 1, 1, 1, 1],
  [1, 5, 5, 5, 5, 5, 5, 5],
  [1, 5, 5, 5, 5, 5, 5, 5],
  [1, 5, 5, 5, 5, 5, 5, 5],
  [1, 5, 5, 5, 5, 5, 5, 5],
  [1, 5, 5, 5, 5, 5, 5, 5],
  [1, 5, 5, 5, 5, 5, 5, 5],
  [1, 5, 5, 5, 5, 5, 5, 5],
]);

// The tower's mass covers only the camera-facing corner of its block. Behind
// it stands the storefront annex, two steps tall; the rest is sidewalk. A flat
// 10-step box over the whole block cast the tower's shadow from ground the
// tower does not stand on.
const apartmentTowerShadow = shadowHeightGrid([
  [0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 2, 2, 2, 2, 2],
  [0, 0, 0, 2, 2, 2, 2, 2],
  [0, 0, 0, 10, 10, 10, 10, 10],
  [0, 0, 0, 10, 10, 10, 10, 10],
  [0, 0, 0, 10, 10, 10, 10, 10],
  [0, 0, 0, 10, 10, 10, 10, 10],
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
      shadowHeightSteps: 5,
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
      shadowHeightSteps: 10,
      shadowHeightGrid: apartmentTowerShadow,
      emissive: { color: '#ffb347', intensity: 0.16 },
    },
    tags: ['prototype', 'pixel-art', 'debug-scene', 'tall', ...tags],
  };
}

/**
 * A tight six-building block, two rows of three with no gap between the 2×2
 * footprints. Towers and stores alternate so every short roof sits beside a
 * tall wall: the case where cast shadows have to climb neighbouring geometry
 * and stay behind whatever is drawn in front of them.
 */
function neighborhoodBlock(originX: number, originY: number): readonly GrayboxPlacement[] {
  const placements: GrayboxPlacement[] = [];
  for (let row = 0; row < 2; row += 1) {
    for (let column = 0; column < 3; column += 1) {
      const x = originX + column * 2;
      const y = originY + row * 2;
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

/** A small authored sprite block used to validate real atlas rendering. */
export function createPixelArtLightingFixture(): readonly GrayboxChunk[] {
  return [
    {
      x: 2,
      y: 2,
      placements: [
        // Reserved foreground cells: keep the authored sprites clear of the
        // stress grid the debug scene draws behind them.
        cornerStore('pixel-art.corner-store', 71, 75),
        apartmentTower('pixel-art.apartment-tower', 77, 75),
        ...neighborhoodBlock(70, 80),
      ],
    },
  ];
}
