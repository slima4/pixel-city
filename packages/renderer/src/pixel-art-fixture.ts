import type {
  GrayboxChunk,
  GrayboxFootprintCell,
  GrayboxPlacement,
  GrayboxShadowMass,
} from './graybox-contracts.js';

// Both authored sprites are ~2 cells wide, so each stands on a 2×2 block.
const blockFootprint: readonly GrayboxFootprintCell[] = [
  { x: 0, y: 0, occupancy: 'solid' },
  { x: 1, y: 0, occupancy: 'solid' },
  { x: 0, y: 1, occupancy: 'solid' },
  { x: 1, y: 1, occupancy: 'solid' },
];

/**
 * The solid parts of each sprite, measured off the art.
 *
 * Depth and height trade off exactly under this projection — a box moved half a
 * cell away from the camera and raised one step lands on the same pixels — so
 * nothing drawn above the ground can fix both at once, and a mass that is too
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
 * These repeat the manifests, which the fixture cannot read; the height-map
 * baker takes the same numbers from there.
 */
const cornerStoreMasses: readonly GrayboxShadowMass[] = [
  { minX: 0.07, minY: 0.08, widthCells: 1.7, heightCells: 1.7, baseSteps: 0, heightSteps: 4 },
  // Water tank by the right corner, hard against the parapet.
  { minX: 1.14, minY: 0.39, widthCells: 0.3, heightCells: 0.3, baseSteps: 4, heightSteps: 1.5 },
];

const apartmentTowerMasses: readonly GrayboxShadowMass[] = [
  { minX: 0.15, minY: 0.15, widthCells: 1.17, heightCells: 1.17, baseSteps: 0, heightSteps: 9 },
  // Storefront podium along the tower's +x side, its wall meeting the pavement
  // at local x 1.84 from y 0.41 through 1.25.
  { minX: 1.32, minY: 0.41, widthCells: 0.52, heightCells: 0.84, baseSteps: 0, heightSteps: 2 },
  { minX: 0.4125, minY: 0.4125, widthCells: 0.3, heightCells: 0.3, baseSteps: 9, heightSteps: 1.5 },
];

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
      shadowMasses: cornerStoreMasses,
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
      shadowMasses: apartmentTowerMasses,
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
 * One flat paved area, sized in cells.
 *
 * Ground is authored as a few large areas rather than a tile each. Batching the
 * layer into one Graphics removed the per-placement object cost, but a tile a
 * cell still re-tessellates every quad on every pan, because geometry is built
 * in screen space: 400 tiles measured a median 10 ms a redraw against a 16.7 ms
 * budget. Per-chunk ground geometry built in projected space and moved by the
 * camera is what makes tiles affordable, and that is a change to how the
 * renderer draws everything, not to this fixture.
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
 * exists to get right. Road lanes cross the block so a tower's shadow runs
 * over a colour change and its edge stays readable.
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
