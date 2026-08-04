import { WORLD_CHUNK_SIZE_CELLS } from '@pixel-city/domain';

import type {
  GrayboxAssetKind,
  GrayboxChunk,
  GrayboxPlacement,
  GrayboxRenderLayer,
} from './graybox-contracts.js';

const kinds: readonly GrayboxAssetKind[] = ['building', 'vegetation', 'vehicle', 'actor', 'prop'];

/**
 * The graybox palette, declared rather than inferred. Every marker draws the
 * same near-white sprite, so the tint is the only thing telling the kinds
 * apart; authored art carries its own colour and takes none.
 */
const tints: Readonly<Record<GrayboxAssetKind, string>> = {
  terrain: '#55605c',
  infrastructure: '#6ca8c7',
  prop: '#6ca8c7',
  building: '#d46b55',
  vehicle: '#e0b94f',
  actor: '#b889d6',
  vegetation: '#70a66b',
  effect: '#6ca8c7',
};

const layers: Readonly<Record<GrayboxAssetKind, GrayboxRenderLayer>> = {
  terrain: 'ground',
  infrastructure: 'infrastructure',
  prop: 'ground_prop',
  building: 'structure',
  vehicle: 'vehicle',
  actor: 'actor',
  vegetation: 'ground_prop',
  effect: 'effect',
};

export interface DenseFixtureOptions {
  readonly radius?: number;
  readonly columns?: number;
  readonly rows?: number;
  readonly lighting?: boolean;
}

export function createDenseGrayboxFixture(
  options: Readonly<DenseFixtureOptions> = {},
): readonly GrayboxChunk[] {
  const radius = options.radius ?? 2;
  const columns = options.columns ?? 16;
  const rows = options.rows ?? 16;
  const lighting = options.lighting ?? false;

  if (!Number.isInteger(radius) || radius < 0) {
    throw new RangeError('Dense fixture radius must be a non-negative integer.');
  }
  if (!Number.isInteger(columns) || columns < 1 || columns > 16) {
    throw new RangeError('Dense fixture columns must be an integer from 1 through 16.');
  }
  if (!Number.isInteger(rows) || rows < 1 || rows > 16) {
    throw new RangeError('Dense fixture rows must be an integer from 1 through 16.');
  }

  const chunks: GrayboxChunk[] = [];

  for (let chunkX = -radius; chunkX <= radius; chunkX += 1) {
    for (let chunkY = -radius; chunkY <= radius; chunkY += 1) {
      const placements: GrayboxPlacement[] = [];
      for (let row = 0; row < rows; row += 1) {
        for (let column = 0; column < columns; column += 1) {
          const kindIndex =
            (((column + row + chunkX - chunkY) % kinds.length) + kinds.length) % kinds.length;
          const kind = kinds[kindIndex];
          if (kind === undefined) {
            continue;
          }
          const id = `dense.${chunkX}.${chunkY}.${column}.${row}`;
          const castsShadow = kind === 'building' || kind === 'vegetation';
          placements.push({
            id,
            assetId: `fixture.${kind}.v1`,
            position: {
              x: chunkX * WORLD_CHUNK_SIZE_CELLS + column * 2,
              y: chunkY * WORLD_CHUNK_SIZE_CELLS + row * 2,
              z: 0,
            },
            kind,
            renderLayer: layers[kind],
            sortBias: 0,
            footprint: [{ x: 0, y: 0, occupancy: 'solid' }],
            logicalSize: { width: 64, height: 128 },
            anchor: { x: 32, y: 112 },
            visualBounds: { x: 0, y: 0, width: 64, height: 128 },
            interactionBounds: { x: 0, y: 0, width: 64, height: 128 },
            frame: {
              atlasId: 'prototype.placeholders.v1',
              regionId: 'block_marker',
            },
            tint: tints[kind],
            ...(lighting
              ? {
                  lighting: {
                    // Every kind draws the same 6-step marker cube, so casters
                    // must all claim that height: a shorter declared height
                    // reads as a shadow that stops halfway up an identical
                    // neighbour.
                    ...(castsShadow ? { castsShadow: true, shadowHeightSteps: 6 } : {}),
                    ...(kind === 'vehicle'
                      ? { emissive: { color: '#ffd36a', intensity: 0.45 } }
                      : {}),
                  },
                }
              : {}),
            tags: ['dense-fixture', kind],
          });
        }
      }
      chunks.push({ x: chunkX, y: chunkY, placements });
    }
  }

  return chunks;
}
