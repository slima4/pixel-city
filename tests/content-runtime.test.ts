import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

import {
  AssetRegistry,
  ContentValidationError,
  HttpAssetRepository,
  HttpWorldRepository,
  validateAssetManifest,
  validateWorldChunk,
  validateWorldIndex,
} from '@pixel-city/content';
import { describe, expect, it } from 'vitest';

const root = resolve(import.meta.dirname, '..');

async function readJson(relativePath: string): Promise<unknown> {
  return JSON.parse(await readFile(resolve(root, relativePath), 'utf8')) as unknown;
}

describe('prototype content runtime contracts', () => {
  it('invokes an injected fetch adapter without changing its receiver', async () => {
    const document = await readJson('worlds/prototype/world.json');
    const fetchImplementation: typeof fetch = async function (this: unknown) {
      expect(this).toBeUndefined();
      return new Response(JSON.stringify(document), {
        headers: { 'content-type': 'application/json' },
        status: 200,
      });
    };
    const repository = new HttpWorldRepository(fetchImplementation);

    const loaded = await repository.loadWorld(new URL('https://example.test/world.json'));

    expect(loaded.index.worldId).toBe('pixme.prototype');
  });

  it('validates the prototype world and every referenced chunk', async () => {
    const world = validateWorldIndex(
      await readJson('worlds/prototype/world.json'),
      'worlds/prototype/world.json',
    );

    const chunks = await Promise.all(
      world.chunks.map(async (descriptor) =>
        validateWorldChunk(
          await readJson(`worlds/prototype/${descriptor.source}`),
          descriptor.source,
          world,
          descriptor,
        ),
      ),
    );

    expect(chunks).toHaveLength(12);
    // Twenty-one placeholder markers across the nine graybox chunks; the
    // lighting district's 400 paving and road tiles under ten buildings, ten
    // streetlamps and three scale references; and the scale district's 605
    // modular surface and street-detail placements under four buildings, four
    // pedestrians and five streetlamps. Vehicle and vegetation art are absent
    // until their replacement direction is approved. The kit review chunk
    // adds the four directional shophouse placements on a shared depth line.
    expect(chunks.flatMap(({ placements }) => placements)).toHaveLength(1066);
  });

  it('resolves and caches only requested asset bundles', async () => {
    const requests: string[] = [];
    const fetchImplementation: typeof fetch = async function (this: unknown, input) {
      expect(this).toBeUndefined();
      const url = new URL(
        typeof input === 'string' ? input : input instanceof URL ? input.href : input.url,
      );
      requests.push(url.pathname);
      const document = await readJson(`worlds${url.pathname}`);
      return new Response(JSON.stringify(document), {
        headers: { 'content-type': 'application/json' },
        status: 200,
      });
    };
    const registry = new AssetRegistry(
      new HttpAssetRepository(fetchImplementation),
      new URL('https://example.test/prototype/assets/catalog.json'),
    );

    registry.updateBundleOwner('visible-world', ['prototype.placeholders.v1']);
    await Promise.all([
      registry.ensureBundles(['prototype.placeholders.v1']),
      registry.ensureBundles(['prototype.placeholders.v1']),
    ]);

    expect(registry.loadedBundleIds).toEqual(['prototype.placeholders.v1']);
    expect(registry.getBundleReferenceCount('prototype.placeholders.v1')).toBe(1);
    expect(registry.getAsset('prototype.building.marker.v1')?.defaultLayer).toBe('structure');
    expect(registry.getAsset('prototype.building.marker.v1')?.renderParts).toHaveLength(2);
    expect(registry.getAsset('prototype.building.marker.v1')?.lighting).toEqual({
      castsShadow: true,
      shadowHeightSteps: 6,
    });
    expect(requests).toEqual([
      '/prototype/assets/catalog.json',
      '/prototype/assets/bundles/prototype.placeholders.v1.bundle.json',
      '/prototype/assets/manifests/prototype.actor.marker.v1.asset.json',
      '/prototype/assets/manifests/prototype.building.marker.v1.asset.json',
      '/prototype/assets/manifests/prototype.prop.marker.v1.asset.json',
      '/prototype/assets/manifests/prototype.vegetation.marker.v1.asset.json',
      '/prototype/assets/manifests/prototype.vehicle.marker.v1.asset.json',
      '/prototype/assets/atlases/prototype.placeholders.v1.atlas.json',
    ]);

    registry.updateBundleOwner('inspector', ['prototype.placeholders.v1']);
    registry.releaseBundleOwner('visible-world');
    expect(registry.loadedBundleIds).toEqual(['prototype.placeholders.v1']);
    expect(registry.getBundleReferenceCount('prototype.placeholders.v1')).toBe(1);

    registry.releaseBundleOwner('inspector');
    expect(registry.loadedBundleIds).toEqual([]);
    expect(registry.getAsset('prototype.building.marker.v1')).toBeUndefined();

    await expect(
      registry.synchronizeBundleOwner('visible-world', ['prototype.placeholders.v1']),
    ).resolves.toBe(true);
    expect(registry.loadedBundleIds).toEqual(['prototype.placeholders.v1']);
    registry.releaseBundleOwner('visible-world');
  });

  it('resolves the pixel-art bundle, including paving that has no sprite yet', async () => {
    const fetchImplementation: typeof fetch = async (input) => {
      const url = new URL(
        typeof input === 'string' ? input : input instanceof URL ? input.href : input.url,
      );
      return new Response(JSON.stringify(await readJson(`worlds${url.pathname}`)), { status: 200 });
    };
    const registry = new AssetRegistry(
      new HttpAssetRepository(fetchImplementation),
      new URL('https://example.test/prototype/assets/catalog.json'),
    );

    await registry.ensureBundles(['prototype.pixelart.v1']);

    // Flat paving stays untextured on purpose: a lighting scene reads shadow
    // edges against an unpatterned floor, and untextured ground batches into a
    // single draw. Bundle consistency must not demand a frame it will not get.
    const pavement = registry.getAsset('prototype.pavement.v1');
    expect(pavement?.frame).toBeUndefined();
    expect(pavement?.defaultLayer).toBe('ground');
    expect(registry.getAsset('prototype.road.v1')?.footprint).toEqual([
      { x: 0, y: 0, occupancy: 'road' },
    ]);
    expect(registry.getAsset('prototype.apartment-tower.v1')?.lighting?.shadowMasses).toHaveLength(
      3,
    );
  });

  it('loads shophouse orientations independently instead of uploading the whole kit', async () => {
    const fetchImplementation: typeof fetch = async (input) => {
      const url = new URL(
        typeof input === 'string' ? input : input instanceof URL ? input.href : input.url,
      );
      return new Response(JSON.stringify(await readJson(`worlds${url.pathname}`)), { status: 200 });
    };
    const registry = new AssetRegistry(
      new HttpAssetRepository(fetchImplementation),
      new URL('https://example.test/prototype/assets/catalog.json'),
    );

    await registry.ensureBundles(['prototype.shophouse-ne.v4']);

    expect(registry.loadedBundleIds).toEqual(['prototype.shophouse-ne.v4']);
    expect(registry.getAsset('prototype.shophouse-ne.v4')?.orientations).toEqual(['ne']);
    expect(registry.getAsset('prototype.shophouse-nw.v5')).toBeUndefined();

    await registry.ensureBundles([
      'prototype.shophouse-nw.v5',
      'prototype.shophouse-se.v4',
      'prototype.shophouse-sw.v4',
    ]);
    expect(registry.getAsset('prototype.shophouse-nw.v5')?.orientations).toEqual(['nw']);
    for (const orientation of ['se', 'sw'] as const)
      expect(registry.getAsset(`prototype.shophouse-${orientation}.v4`)?.orientations).toEqual([
        orientation,
      ]);
    expect(registry.loadedBundleIds).not.toContain('prototype.pixelart.v1');
  });

  it('rejects a chunk request for an unknown asset bundle', async () => {
    const fetchImplementation: typeof fetch = async (input) => {
      const url = new URL(
        typeof input === 'string' ? input : input instanceof URL ? input.href : input.url,
      );
      return new Response(JSON.stringify(await readJson(`worlds${url.pathname}`)), { status: 200 });
    };
    const registry = new AssetRegistry(
      new HttpAssetRepository(fetchImplementation),
      new URL('https://example.test/prototype/assets/catalog.json'),
    );

    await expect(registry.ensureBundles(['missing.bundle.v1'])).rejects.toThrow(
      ContentValidationError,
    );
  });

  it('rejects semantic duplicate chunk coordinates', async () => {
    const document = (await readJson('worlds/prototype/world.json')) as {
      chunks: unknown[];
    };
    document.chunks.push(document.chunks[0]);

    expect(() => validateWorldIndex(document, 'duplicate-world.json')).toThrow(
      ContentValidationError,
    );
  });

  it('rejects duplicate authored render-part IDs', async () => {
    const document = (await readJson(
      'worlds/prototype/assets/manifests/prototype.building.marker.v1.asset.json',
    )) as { renderParts: unknown[] };
    document.renderParts.push(document.renderParts[0]);

    expect(() => validateAssetManifest(document, 'duplicate-render-parts.json')).toThrow(
      ContentValidationError,
    );
  });

  it('rejects a shadow-casting asset without semantic height', async () => {
    const document = (await readJson(
      'worlds/prototype/assets/manifests/prototype.building.marker.v1.asset.json',
    )) as { lighting: { castsShadow: boolean; shadowHeightSteps?: number } };
    delete document.lighting.shadowHeightSteps;

    expect(() => validateAssetManifest(document, 'missing-shadow-height.json')).toThrow(
      ContentValidationError,
    );
  });

  it('rejects a placement owned by the wrong chunk', async () => {
    const world = validateWorldIndex(
      await readJson('worlds/prototype/world.json'),
      'worlds/prototype/world.json',
    );
    const descriptor = world.chunks.find(({ x, y }) => x === 0 && y === 0);
    const document = (await readJson('worlds/prototype/chunks/0_0.chunk.json')) as {
      placements: Array<{ position: { x: number } }>;
    };

    expect(descriptor).toBeDefined();
    if (descriptor === undefined) {
      return;
    }

    const placement = document.placements[0];
    expect(placement).toBeDefined();
    if (placement === undefined) {
      return;
    }
    placement.position.x = 32;

    expect(() => validateWorldChunk(document, '0_0.chunk.json', world, descriptor)).toThrow(
      ContentValidationError,
    );
  });
});
