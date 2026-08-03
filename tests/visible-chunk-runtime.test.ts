import type {
  LoadedWorldIndex,
  WorldChunk,
  WorldChunkDescriptor,
  WorldRepository,
} from '@pixel-city/content';
import { VisibleChunkRuntime } from '@pixel-city/world';
import { describe, expect, it } from 'vitest';

function descriptor(x: number, y: number): WorldChunkDescriptor {
  return {
    x,
    y,
    source: `chunks/${x}_${y}.chunk.json`,
    bundleIds: ['prototype.placeholders.v1'],
  };
}

function chunk(x: number, y: number): WorldChunk {
  return {
    schemaVersion: 1,
    worldId: 'test.world',
    chunk: { x, y },
    placements: [],
  };
}

function world(descriptors: readonly WorldChunkDescriptor[]): LoadedWorldIndex {
  return {
    url: new URL('https://example.test/world.json'),
    index: {
      schemaVersion: 1,
      worldId: 'test.world',
      projection: {
        kind: 'isometric-2to1',
        tileWidthPixels: 64,
        tileHeightPixels: 32,
        elevationStepPixels: 16,
      },
      chunkSizeCells: 32,
      assetCatalogSource: 'assets/catalog.json',
      initialView: { position: { x: 0, y: 0, z: 0 }, zoom: 1 },
      chunks: descriptors,
    },
  };
}

class FakeRepository implements WorldRepository {
  readonly requested: string[] = [];

  async loadWorld(): Promise<LoadedWorldIndex> {
    throw new Error('Not used by this test.');
  }

  async loadChunk(
    _world: Readonly<LoadedWorldIndex>,
    chunkDescriptor: Readonly<WorldChunkDescriptor>,
  ): Promise<WorldChunk> {
    this.requested.push(`${chunkDescriptor.x},${chunkDescriptor.y}`);
    return chunk(chunkDescriptor.x, chunkDescriptor.y);
  }
}

describe('visible chunk runtime', () => {
  it('loads visible chunks and unloads chunks after traversal', async () => {
    const repository = new FakeRepository();
    const runtime = new VisibleChunkRuntime(
      repository,
      world([descriptor(0, 0), descriptor(1, 0)]),
      0,
    );

    await runtime.synchronize({ minimumX: 1, minimumY: 1, maximumX: 31, maximumY: 31 });
    expect(runtime.snapshot.loaded.map(({ chunk: { chunk: coordinate } }) => coordinate)).toEqual([
      { x: 0, y: 0 },
    ]);

    await runtime.synchronize({ minimumX: 33, minimumY: 1, maximumX: 63, maximumY: 31 });
    expect(runtime.snapshot.loaded.map(({ chunk: { chunk: coordinate } }) => coordinate)).toEqual([
      { x: 1, y: 0 },
    ]);
    expect(repository.requested).toEqual(['0,0', '1,0']);
  });

  it('does not mount a stale chunk that finishes after the camera leaves', async () => {
    let resolveFirstChunk: ((value: WorldChunk) => void) | undefined;
    const firstChunkPromise = new Promise<WorldChunk>((resolvePromise) => {
      resolveFirstChunk = resolvePromise;
    });
    const repository: WorldRepository = {
      async loadWorld() {
        throw new Error('Not used by this test.');
      },
      async loadChunk(_loadedWorld, chunkDescriptor) {
        return chunkDescriptor.x === 0
          ? firstChunkPromise
          : chunk(chunkDescriptor.x, chunkDescriptor.y);
      },
    };
    const runtime = new VisibleChunkRuntime(
      repository,
      world([descriptor(0, 0), descriptor(1, 0)]),
      0,
    );

    const staleSynchronization = runtime.synchronize({
      minimumX: 1,
      minimumY: 1,
      maximumX: 31,
      maximumY: 31,
    });
    await runtime.synchronize({ minimumX: 33, minimumY: 1, maximumX: 63, maximumY: 31 });
    resolveFirstChunk?.(chunk(0, 0));
    await staleSynchronization;

    expect(runtime.snapshot.loaded.map(({ chunk: { chunk: coordinate } }) => coordinate)).toEqual([
      { x: 1, y: 0 },
    ]);
  });

  it('reports load failures without rejecting the synchronization loop', async () => {
    const repository: WorldRepository = {
      async loadWorld() {
        throw new Error('Not used by this test.');
      },
      async loadChunk() {
        throw new Error('chunk unavailable');
      },
    };
    const runtime = new VisibleChunkRuntime(repository, world([descriptor(0, 0)]), 0);

    await expect(
      runtime.synchronize({ minimumX: 1, minimumY: 1, maximumX: 31, maximumY: 31 }),
    ).resolves.toBeUndefined();
    expect(runtime.snapshot.failures).toHaveLength(1);
    expect(runtime.snapshot.failures[0]?.error.message).toBe('chunk unavailable');

    await runtime.synchronize({ minimumX: 65, minimumY: 1, maximumX: 95, maximumY: 31 });
    expect(runtime.snapshot.failures).toHaveLength(0);
  });
});
