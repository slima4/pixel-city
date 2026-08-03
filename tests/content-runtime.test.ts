import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

import {
  ContentValidationError,
  HttpWorldRepository,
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

    expect(chunks).toHaveLength(9);
    expect(chunks.flatMap(({ placements }) => placements)).toHaveLength(19);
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
