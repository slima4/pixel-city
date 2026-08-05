import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';
import { summarizeDurations } from '../apps/web/src/renderer-benchmark.js';
import { artHeightSteps } from '../packages/renderer/src/art-geometry.js';
import {
  artExtent,
  chunkIntersectsViewport,
  circleIntersectsBounds,
  polygonIntersectsViewport,
} from '../packages/renderer/src/culling.js';
import { createDenseGrayboxFixture } from '../packages/renderer/src/dense-fixture.js';
import {
  DEFAULT_GRAYBOX_LIGHTING,
  type GrayboxPlacement,
  type GrayboxShadowMass,
} from '../packages/renderer/src/graybox-contracts.js';
import { heightFieldBounds } from '../packages/renderer/src/height-field.js';
import { placementLightInfluences } from '../packages/renderer/src/inspection.js';
import {
  lightApplyFragment,
  SHADOW_SHADER_IDS,
} from '../packages/renderer/src/light-apply-filter.js';
import { emitterLights, withinLightBudget } from '../packages/renderer/src/light-emitters.js';
import {
  emissiveDayNightFactor,
  encodeHeightColor,
  encodeSurfaceColor,
  lightWorldPolygon,
  MAX_LIGHTING_HEIGHT_STEPS,
  MAX_SHADOW_CASTING_LIGHTS,
  MAX_VISIBLE_LIGHTS,
  validateLightingState,
} from '../packages/renderer/src/lighting.js';
import {
  createLightingFixtureState,
  createLightingGrayboxFixture,
} from '../packages/renderer/src/lighting-fixture.js';
import { createOcclusionGrayboxFixture } from '../packages/renderer/src/occlusion-fixture.js';
import { cuboidSilhouette, pointInPolygon } from '../packages/renderer/src/picking.js';
import { compareRenderOrder } from '../packages/renderer/src/render-order.js';
import {
  occluderStamps,
  occluderTexelRect,
  placementOccluderStamps,
  stampIntersectsBounds,
} from '../packages/renderer/src/shadow-masses.js';

function placement(id: string, overrides: Partial<GrayboxPlacement> = {}): GrayboxPlacement {
  return {
    id,
    assetId: 'fixture.object.v1',
    position: { x: 0, y: 0, z: 0 },
    kind: 'prop',
    renderLayer: 'structure',
    sortBias: 0,
    footprint: [{ x: 0, y: 0, occupancy: 'solid' }],
    logicalSize: { width: 64, height: 64 },
    anchor: { x: 32, y: 48 },
    ...overrides,
  };
}

describe('renderer runtime rules', () => {
  it('sorts one global placement list by phase, depth, bias, layer, and stable ID', () => {
    const placements = [
      placement('chunk-b.near', { position: { x: 1, y: 1, z: 0 } }),
      placement('chunk-a.far', { position: { x: 8, y: 8, z: 0 } }),
      placement('chunk-a.ground', {
        position: { x: 20, y: 20, z: 0 },
        renderLayer: 'ground',
      }),
      placement('chunk-b.bias-high', { sortBias: 2 }),
      placement('chunk-b.bias-low', { sortBias: -2 }),
    ];

    expect(placements.toSorted(compareRenderOrder).map(({ id }) => id)).toEqual([
      'chunk-a.ground',
      'chunk-b.bias-low',
      'chunk-b.bias-high',
      'chunk-b.near',
      'chunk-a.far',
    ]);
  });

  it('depth-sorts props, structures, vehicles, and actors as one world-object phase', () => {
    const placements = [
      placement('actor.behind', {
        kind: 'actor',
        renderLayer: 'actor',
        position: { x: 0, y: 0, z: 0 },
      }),
      placement('building.middle', {
        kind: 'building',
        renderLayer: 'structure',
        position: { x: 1, y: 0, z: 0 },
      }),
      placement('vehicle.ahead', {
        kind: 'vehicle',
        renderLayer: 'vehicle',
        position: { x: 1, y: 1, z: 0 },
      }),
    ];

    expect(placements.toSorted(compareRenderOrder).map(({ id }) => id)).toEqual([
      'actor.behind',
      'building.middle',
      'vehicle.ahead',
    ]);
  });

  it('detects points inside and outside a projected polygon', () => {
    const diamond = [
      { x: 0, y: 5 },
      { x: 10, y: 0 },
      { x: 20, y: 5 },
      { x: 10, y: 10 },
    ];

    expect(pointInPolygon({ x: 10, y: 5 }, diamond)).toBe(true);
    expect(pointInPolygon({ x: 19, y: 9 }, diamond)).toBe(false);
  });

  it('uses the outer cuboid perimeter for picking and selection', () => {
    const base = [
      { x: 10, y: 20 },
      { x: 20, y: 25 },
      { x: 10, y: 30 },
      { x: 0, y: 25 },
    ] as const;
    const top = [
      { x: 10, y: 0 },
      { x: 20, y: 5 },
      { x: 10, y: 10 },
      { x: 0, y: 5 },
    ] as const;

    expect(cuboidSilhouette(base, top)).toEqual([
      top[0],
      top[1],
      base[1],
      base[2],
      base[3],
      top[3],
    ]);
  });

  it('culls polygons that do not intersect the padded viewport', () => {
    const viewport = { width: 100, height: 80 };

    expect(
      polygonIntersectsViewport(
        [
          { x: 20, y: 20 },
          { x: 30, y: 30 },
        ],
        viewport,
      ),
    ).toBe(true);
    expect(
      polygonIntersectsViewport(
        [
          { x: 110, y: 20 },
          { x: 120, y: 30 },
        ],
        viewport,
      ),
    ).toBe(false);
    expect(
      polygonIntersectsViewport(
        [
          { x: 110, y: 20 },
          { x: 120, y: 30 },
        ],
        viewport,
        16,
      ),
    ).toBe(true);
  });

  it('keeps a circle whose rim just crosses a corner an inscribed polygon misses', () => {
    const bounds = { minX: 0, minY: 0, maxX: 100, maxY: 80 };

    expect(circleIntersectsBounds({ x: 50, y: 40 }, 1, bounds)).toBe(true);
    expect(circleIntersectsBounds({ x: 110, y: 40 }, 10, bounds)).toBe(true);
    expect(circleIntersectsBounds({ x: 111, y: 40 }, 10, bounds)).toBe(false);
    // Corner: centre 7,7 past the corner needs radius √98 ≈ 9.9; a 16-gon
    // inscribed in radius 10 falls short of the corner, the true circle does
    // not.
    expect(circleIntersectsBounds({ x: 107, y: 87 }, 10, bounds)).toBe(true);
    expect(circleIntersectsBounds({ x: 108, y: 88 }, 10, bounds)).toBe(false);
  });

  it('derives structure height from the anchor without the top half diamond', () => {
    // 64×128 marker cube on one cell: top face centered at y 16, anchor on the
    // base diamond center at y 112, so the solid is exactly six 16 px steps.
    expect(artHeightSteps({ x: 32, y: 112 })).toBe(6);
    expect(artHeightSteps({ x: 0, y: 0 })).toBe(1);
    // A 2×2 block's half diamond is twice as deep, so the same anchor leaves
    // one step less structure above it.
    expect(artHeightSteps({ x: 32, y: 112 }, 2, 2)).toBe(5);
    // Pixel-art corner store: 4.2 steps of wall by measurement, and its 2×2
    // block is what the anchor sits on.
    expect(artHeightSteps({ x: 63, y: 94 }, 2, 2)).toBe(4);
  });

  it('measures how far art reaches past its origin', () => {
    expect(
      artExtent([{ logicalSize: { width: 64, height: 64 }, anchor: { x: 32, y: 48 } }]),
    ).toEqual({ leftPixels: 32, rightPixels: 32, topPixels: 48, bottomPixels: 16 });
    expect(
      artExtent([
        {
          logicalSize: { width: 64, height: 64 },
          anchor: { x: 32, y: 48 },
          visualBounds: { x: 8, y: 4, width: 48, height: 40 },
        },
      ]),
    ).toEqual({ leftPixels: 24, rightPixels: 24, topPixels: 44, bottomPixels: 0 });
    expect(
      artExtent([{ logicalSize: { width: 16, height: 16 }, anchor: { x: 8, y: 8 } }], {
        leftPixels: 0,
        rightPixels: 0,
        topPixels: 128,
        bottomPixels: 0,
      }).topPixels,
    ).toBe(128);
  });

  it('culls chunks whose art overhang cannot reach the viewport', () => {
    const viewport = { width: 100, height: 100 };
    const corners = [
      { x: -200, y: 20 },
      { x: -100, y: 20 },
      { x: -100, y: 120 },
      { x: -200, y: 120 },
    ];
    const extent = { leftPixels: 0, rightPixels: 60, topPixels: 0, bottomPixels: 0 };

    expect(chunkIntersectsViewport(corners, extent, 1, viewport)).toBe(false);
    expect(chunkIntersectsViewport(corners, extent, 2, viewport)).toBe(true);
    expect(chunkIntersectsViewport(corners, extent, 1, viewport, 64)).toBe(true);
    expect(chunkIntersectsViewport([], extent, 4, viewport)).toBe(false);
  });

  it('summarizes deterministic benchmark percentiles', () => {
    expect(summarizeDurations([5, 1, 3, 2, 4])).toEqual({
      samples: 5,
      medianMs: 3,
      p95Ms: 5,
      maximumMs: 5,
    });
  });

  it('creates a deterministic 6,400-object dense fixture', () => {
    const first = createDenseGrayboxFixture();
    const second = createDenseGrayboxFixture();
    const firstPlacements = first.flatMap(({ placements }) => placements);

    expect(first).toEqual(second);
    expect(first).toHaveLength(25);
    expect(firstPlacements).toHaveLength(6_400);
    expect(new Set(firstPlacements.map(({ id }) => id))).toHaveProperty('size', 6_400);
  });

  it('creates a deterministic bounded dynamic-lighting fixture', () => {
    const chunks = createLightingGrayboxFixture();
    const state = createLightingFixtureState();

    expect(chunks).toHaveLength(1);
    expect(chunks[0]?.placements).toHaveLength(64);
    expect(state.lights).toHaveLength(8);
    expect(state.lights.filter(({ castsShadows }) => castsShadows)).toHaveLength(4);
    expect(() => validateLightingState(state)).not.toThrow();
    expect(createLightingFixtureState()).toEqual(state);
    expect(createLightingFixtureState(0, 8, 'day').ambient.intensity).toBe(0.92);
    expect(createLightingFixtureState(0, 8, 'sunset').ambient.color).toBe('#d98262');
    expect(createLightingGrayboxFixture({ stress: true })[0]?.placements).toHaveLength(256);
    expect(createLightingFixtureState(0, 32).lights).toHaveLength(32);
  });

  it('scales emissive glow by darkness', () => {
    expect(emissiveDayNightFactor(0.22)).toBe(1);
    expect(emissiveDayNightFactor(0)).toBe(1);
    expect(emissiveDayNightFactor(0.4)).toBe(0);
    expect(emissiveDayNightFactor(1)).toBe(0);
    expect(emissiveDayNightFactor(0.32)).toBeCloseTo(0.5, 5);
  });

  it('encodes heights and face orientation into height-map channels', () => {
    expect(encodeHeightColor(0)).toBe(0x000000);
    expect(encodeHeightColor(MAX_LIGHTING_HEIGHT_STEPS)).toBe(0xff0000);
    expect(encodeHeightColor(MAX_LIGHTING_HEIGHT_STEPS / 2)).toBe(0x800000);
    expect(encodeHeightColor(MAX_LIGHTING_HEIGHT_STEPS * 4)).toBe(0xff0000);
    expect(encodeSurfaceColor(MAX_LIGHTING_HEIGHT_STEPS, 'flat')).toBe(0xff0000);
    expect(encodeSurfaceColor(MAX_LIGHTING_HEIGHT_STEPS, 'wallX')).toBe(0xff0080);
    expect(encodeSurfaceColor(0, 'wallY')).toBe(0x0000ff);
  });

  it('builds a complete, distinct light-apply program for every shadow shader', () => {
    const fragments = SHADOW_SHADER_IDS.map((id) => lightApplyFragment(id));
    for (const source of fragments) {
      expect(source).toContain('float shadowFactor(vec2 world, float height)');
      expect(source).toContain('void main(');
    }
    expect(new Set(fragments).size).toBe(SHADOW_SHADER_IDS.length);
    // The variant is baked into the program, not carried by a uniform: the
    // hard grid walk folds the penumbra to a constant zero, and the disabled
    // variant never reads the occluder field at all.
    expect(lightApplyFragment('grid-soft')).toContain('float penumbraScale = uShadowBias.z;');
    expect(lightApplyFragment('grid-hard')).toContain('float penumbraScale = 0.0;');
    expect(lightApplyFragment('none')).not.toContain('texture(uHeightField');
  });

  it('fits the occluder field around the view with shadow-reach padding', () => {
    const corners = [
      { x: 10, y: 10 },
      { x: 30, y: 10 },
      { x: 30, y: 26 },
      { x: 10, y: 26 },
    ];
    const bounds = heightFieldBounds(corners, 4, 4, 1024);
    expect(bounds).toMatchObject({ originX: 6, originY: 6, widthCells: 28, heightCells: 24 });
    expect(bounds.widthTexels).toBe(112);
    expect(bounds.heightTexels).toBe(96);

    // Resolution halves rather than letting the texture grow past the cap.
    const wide = heightFieldBounds(
      [
        { x: 0, y: 0 },
        { x: 600, y: 400 },
      ],
      0,
      4,
      1024,
    );
    expect(wide.texelsPerCell).toBe(1);
    expect(wide.widthTexels).toBe(600);
    expect(() => heightFieldBounds([], 4, 4, 1024)).toThrow(RangeError);
    expect(() => heightFieldBounds(corners, -1, 4, 1024)).toThrow(RangeError);
  });

  it("places a caster's masses in the world, tallest patch last", () => {
    const stamps = occluderStamps({ x: 10, y: 20, z: 3 }, [
      { minX: 0.5, minY: 0, widthCells: 1.5, heightCells: 2, baseSteps: 0, heightSteps: 4 },
      { minX: 0, minY: 0.25, widthCells: 0.5, heightCells: 0.5, baseSteps: 0, heightSteps: 1 },
      // A tank standing on the taller mass, so its top clears everything.
      { minX: 1, minY: 1, widthCells: 0.3, heightCells: 0.3, baseSteps: 4, heightSteps: 1.5 },
    ]);

    expect(stamps).toEqual([
      { x: 10, y: 20.25, widthCells: 0.5, heightCells: 0.5, heightSteps: 4 },
      { x: 10.5, y: 20, widthCells: 1.5, heightCells: 2, heightSteps: 7 },
      { x: 11, y: 21, widthCells: 0.3, heightCells: 0.3, heightSteps: 8.5 },
    ]);
  });

  it('drops masses that cast nothing and rejects impossible ones', () => {
    const origin = { x: 0, y: 0, z: 0 };
    expect(
      occluderStamps(origin, [
        { minX: 0, minY: 0, widthCells: 1, heightCells: 1, baseSteps: 0, heightSteps: 0 },
      ]),
    ).toEqual([]);
    expect(() =>
      occluderStamps(origin, [
        { minX: 0, minY: 0, widthCells: 0, heightCells: 1, baseSteps: 0, heightSteps: 2 },
      ]),
    ).toThrow(RangeError);
    expect(() =>
      occluderStamps(origin, [
        { minX: 0, minY: 0, widthCells: 1, heightCells: 1, baseSteps: -1, heightSteps: 2 },
      ]),
    ).toThrow(RangeError);
    expect(() =>
      occluderStamps(origin, [
        {
          minX: Number.NaN,
          minY: 0,
          widthCells: 1,
          heightCells: 1,
          baseSteps: 0,
          heightSteps: 2,
        },
      ]),
    ).toThrow(RangeError);
  });

  it('gives the pixel-art casters the masses their sprites measure', async () => {
    // Read the authored manifest, not a copy: the runtime occluder field and
    // the offline height-map baker both take their masses from this file, and a
    // second set of numbers in a test would stop catching them drifting apart.
    const manifest = JSON.parse(
      await readFile(
        resolve(
          import.meta.dirname,
          '../worlds/prototype/assets/manifests/prototype.apartment-tower.v1.asset.json',
        ),
        'utf8',
      ),
    ) as { lighting?: { shadowMasses?: readonly GrayboxShadowMass[] } };
    const masses = manifest.lighting?.shadowMasses;
    expect(masses).toHaveLength(3);
    if (masses === undefined) {
      return;
    }

    const stamps = occluderStamps({ x: 0, y: 0, z: 0 }, masses);
    // Tower, storefront podium, water tank — the podium two steps, the tank
    // standing on the nine-step roof. A flat box covered all four cells at ten.
    expect(stamps.map(({ heightSteps }) => heightSteps)).toEqual([2, 9, 10.5]);
    // The tower's mass covers 1.17 of the block's 2 cells on each axis.
    const towerMass = stamps.find(({ heightSteps }) => heightSteps === 9);
    expect(towerMass).toMatchObject({ x: 0.15, y: 0.15, widthCells: 1.17, heightCells: 1.17 });
  });

  it('keeps a light out of its own shadow by not occluding with glass', () => {
    // The lamp head stands at the same cell the lamp lights from, and its top
    // is above the bulb. Stamped as an occluder it blocks the very rays that
    // converge on the light, which speckled the street with black dots.
    const post = {
      occludes: true,
      minX: 0.46,
      minY: 0.46,
      widthCells: 0.08,
      heightCells: 0.08,
      baseSteps: 0,
      heightSteps: 2.3,
    };
    const glass = {
      occludes: false,
      minX: 0.41,
      minY: 0.41,
      widthCells: 0.18,
      heightCells: 0.18,
      baseSteps: 2.3,
      heightSteps: 1.3,
    };

    const stamps = occluderStamps({ x: 7, y: 3, z: 0 }, [post, glass]);

    // Only the post reaches the field, and it stops below the bulb at 3 steps.
    expect(stamps).toHaveLength(1);
    expect(stamps[0]?.heightSteps).toBe(2.3);
  });

  it('gives a sub-texel occluder a whole texel rather than none', () => {
    // A lamp post is 0.08 cells across. At four texels per cell that is under a
    // third of a texel: drawn at its true size it covers no pixel centre and
    // the post stops casting entirely, which is how ten streetlamps came to
    // throw no shadow at all.
    const post = { x: 10.46, y: 4.46, widthCells: 0.08, heightCells: 0.08, heightSteps: 2.3 };
    const rect = occluderTexelRect(post, 0, 0, 4);

    expect(rect.width).toBe(1);
    expect(rect.height).toBe(1);
    // Widened around its own centre, so the shadow still falls where the post
    // stands. A unit-wide span always contains exactly one pixel centre.
    expect(rect.x + rect.width / 2).toBeCloseTo((post.x + post.widthCells / 2) * 4);
    expect(Math.floor(rect.x) + 0.5).toBeGreaterThanOrEqual(rect.x);
    expect(Math.floor(rect.x) + 0.5).toBeLessThan(rect.x + rect.width);

    // Anything the field can already resolve is left exactly where it is.
    const wall = { x: 8, y: 8, widthCells: 2, heightCells: 1.5, heightSteps: 9 };
    expect(occluderTexelRect(wall, 4, 4, 4)).toEqual({ x: 16, y: 16, width: 8, height: 6 });
  });

  it('stamps a placement from its masses at the block origin, or per footprint cell', () => {
    const authored = placement('tower', {
      position: { x: 10, y: 20, z: 0 },
      footprint: [
        { x: 1, y: 1, occupancy: 'solid' },
        { x: 2, y: 1, occupancy: 'solid' },
      ],
      lighting: {
        castsShadow: true,
        shadowMasses: [
          { minX: 0, minY: 0, widthCells: 2, heightCells: 1, baseSteps: 0, heightSteps: 6 },
        ],
      },
    });
    const [stamp] = placementOccluderStamps(authored);
    // The mass is relative to the footprint's bounding block, not the origin.
    expect(stamp).toEqual({ x: 11, y: 21, widthCells: 2, heightCells: 1, heightSteps: 6 });

    const flat = placement('shed', {
      position: { x: 5, y: 5, z: 1 },
      lighting: { castsShadow: true, shadowHeightSteps: 3 },
    });
    expect(placementOccluderStamps(flat)).toEqual([
      { x: 5, y: 5, widthCells: 1, heightCells: 1, heightSteps: 4 },
    ]);

    expect(placementOccluderStamps(placement('paving'))).toEqual([]);
    expect(
      placementOccluderStamps(placement('undeclared', { lighting: { castsShadow: true } })),
    ).toEqual([]);
  });

  it('intersects stamps with a world rect on their true extent', () => {
    const bounds = { minX: 0, minY: 0, maxX: 10, maxY: 10 };
    const inside = { x: 4, y: 4, widthCells: 1, heightCells: 1, heightSteps: 2 };
    const straddling = { x: 9.5, y: 4, widthCells: 2, heightCells: 1, heightSteps: 2 };
    const outside = { x: 10, y: 4, widthCells: 1, heightCells: 1, heightSteps: 2 };

    expect(stampIntersectsBounds(inside, bounds)).toBe(true);
    expect(stampIntersectsBounds(straddling, bounds)).toBe(true);
    expect(stampIntersectsBounds(outside, bounds)).toBe(false);
  });

  it('relates active lights to a placement, nearest first, with reach and cone', () => {
    const target = placement('shop', { position: { x: 10, y: 10, z: 0 } });
    const sun = {
      id: 'sun',
      kind: 'directional' as const,
      position: { x: 0, y: 0, z: 0 },
      direction: { x: 1, y: 1 },
      color: '#ffd27a',
      intensity: 0.4,
      radiusCells: 64,
      castsShadows: true,
    };
    const near = {
      id: 'near',
      kind: 'point' as const,
      position: { x: 12.5, y: 10.5, z: 3 },
      color: '#ffd9a0',
      intensity: 0.7,
      radiusCells: 5,
      castsShadows: true,
    };
    const far = { ...near, id: 'far', position: { x: 30, y: 10.5, z: 3 } };
    const aimedAway = {
      ...near,
      id: 'aimed-away',
      kind: 'spot' as const,
      direction: { x: 1, y: 0 },
      coneAngleDegrees: 60,
      position: { x: 13.5, y: 10.5, z: 3 },
    };

    const influences = placementLightInfluences(target, [far, near, aimedAway, sun]);
    expect(influences.map(({ light }) => light.id)).toEqual(['sun', 'near', 'aimed-away', 'far']);
    expect(influences[0]?.reaches).toBe(true);
    expect(influences[1]?.reaches).toBe(true);
    // The spot stands close enough but points east, away from the centroid.
    expect(influences[2]?.withinCone).toBe(false);
    expect(influences[2]?.reaches).toBe(false);
    expect(influences[3]?.reaches).toBe(false);
  });

  it('resolves asset emitters into world lights, and only after dark', () => {
    const lamp = placement('lamp', {
      position: { x: 10, y: 4, z: 0 },
      lighting: {
        emitters: [
          {
            id: 'head',
            kind: 'spot',
            offset: { x: 0.5, y: 0.5, z: 3 },
            direction: { x: 0, y: 1 },
            coneAngleDegrees: 120,
            color: '#ffd9a0',
            intensity: 0.7,
            radiusCells: 5,
            castsShadows: true,
            activeBelowAmbient: 0.32,
          },
        ],
      },
    });

    // Daylight ambient keeps the street dark, which is what stops a city of
    // lamps from costing anything at noon.
    expect(emitterLights([lamp], 0.4)).toEqual([]);

    const [light] = emitterLights([lamp], 0.2);
    expect(light).toBeDefined();
    // The offset rides the placement, so the head sits over the post wherever
    // a chunk puts it, and the ID stays unique per placement.
    expect(light?.id).toBe('lamp:head');
    expect(light?.position).toEqual({ x: 10.5, y: 4.5, z: 3 });
    expect(light?.kind).toBe('spot');
  });

  it('spends the light budget on the nearest lamps and dims the rest to no shadow', () => {
    const sun = {
      id: 'sun',
      kind: 'directional' as const,
      position: { x: 0, y: 0, z: 0 },
      direction: { x: 1, y: 1 },
      elevationDegrees: 20,
      color: '#ffd27a',
      intensity: 0.4,
      radiusCells: 64,
      castsShadows: true,
    };
    const lamps = Array.from({ length: 40 }, (_, index) => ({
      id: `lamp.${index}`,
      kind: 'point' as const,
      // Farther with every index, so nearest-first is visible in the result.
      position: { x: index + 1, y: 0, z: 3 },
      color: '#ffd9a0',
      intensity: 0.7,
      radiusCells: 5,
      castsShadows: true,
    }));

    const lights = withinLightBudget([sun], lamps, { x: 0, y: 0, z: 0 });

    expect(lights).toHaveLength(MAX_VISIBLE_LIGHTS);
    expect(lights[0]?.id).toBe('sun');
    expect(lights[1]?.id).toBe('lamp.0');
    expect(lights.at(-1)?.id).toBe(`lamp.${MAX_VISIBLE_LIGHTS - 2}`);
    // The sun holds one shadow slot; the seven nearest lamps take the rest.
    expect(lights.filter(({ castsShadows }) => castsShadows)).toHaveLength(
      MAX_SHADOW_CASTING_LIGHTS,
    );
    // A lamp past the limit still lights the street, it just stops casting —
    // dropping it would darken the road as the camera pans.
    expect(lights.at(-1)?.castsShadows).toBe(false);
    expect(() => validateLightingState({ ...DEFAULT_GRAYBOX_LIGHTING, lights })).not.toThrow();
  });

  it('validates lighting limits and constructs point and spot influence polygons', () => {
    const state = createLightingFixtureState(0, 32);
    const point = state.lights.find(({ kind }) => kind === 'point');
    const spot = state.lights.find(({ kind }) => kind === 'spot');

    expect(point).toBeDefined();
    expect(spot).toBeDefined();
    if (point === undefined || spot === undefined) {
      return;
    }
    expect(lightWorldPolygon(point)).toHaveLength(16);
    expect(lightWorldPolygon(spot)).toHaveLength(18);
    // Influence polygons stay on the ground below an elevated light, so the
    // lit patch lands under the light instead of projected up the screen.
    const raised = { ...point, position: { x: 4, y: 4, z: 6 } };
    expect(lightWorldPolygon(raised).every(({ z }) => z === 0)).toBe(true);
    expect(lightWorldPolygon({ ...spot, position: { x: 4, y: 4, z: 6 } })[0]).toEqual({
      x: 4,
      y: 4,
      z: 0,
    });
    expect(() => validateLightingState({ ...state, lights: [...state.lights, point] })).toThrow(
      RangeError,
    );
  });

  it('orders tall overlap cases across chunks, moving objects, equal depth, and bias', () => {
    const placements = createOcclusionGrayboxFixture()
      .flatMap(({ placements: chunkPlacements }) => chunkPlacements)
      .toSorted(compareRenderOrder);

    expect(placements.map(({ id }) => id)).toEqual([
      'occlusion.actor.behind',
      'occlusion.cross-chunk.far',
      'occlusion.vehicle.between',
      'occlusion.bias.behind',
      'occlusion.bias.ahead',
      'occlusion.cross-chunk.near',
      'occlusion.actor.between',
      'occlusion.equal-depth.north',
      'occlusion.equal-depth.south',
      'occlusion.vehicle.ahead',
    ]);
  });
});
