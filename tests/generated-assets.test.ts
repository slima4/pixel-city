import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

const root = resolve(import.meta.dirname, '..');

describe('generated technical assets', () => {
  it('keeps the placeholder PNG dimensions and content hash synchronized with atlas metadata', async () => {
    const [png, atlasSource] = await Promise.all([
      readFile(resolve(root, 'worlds/prototype/assets/atlases/prototype.placeholders.v1.png')),
      readFile(
        resolve(root, 'worlds/prototype/assets/atlases/prototype.placeholders.v1.atlas.json'),
        'utf8',
      ),
    ]);
    const atlas = JSON.parse(atlasSource) as {
      size: { width: number; height: number };
      contentHash: string;
      regions: Record<
        string,
        {
          packedSize: { width: number; height: number };
          logicalSize: { width: number; height: number };
          sourceOffset: { x: number; y: number };
        }
      >;
    };

    expect([...png.subarray(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
    expect(png.readUInt32BE(16)).toBe(atlas.size.width);
    expect(png.readUInt32BE(20)).toBe(atlas.size.height);
    expect(createHash('sha256').update(png).digest('hex')).toBe(atlas.contentHash);
    expect(Object.keys(atlas.regions)).toEqual([
      'block_marker',
      'block_marker_back',
      'block_marker_front',
    ]);
    expect(atlas.regions.block_marker).toMatchObject({
      packedSize: { width: 62, height: 127 },
      logicalSize: { width: 64, height: 128 },
      sourceOffset: { x: 1, y: 0 },
    });
    expect(atlas.regions.block_marker_front).toMatchObject({
      packedSize: { width: 31, height: 111 },
      logicalSize: { width: 64, height: 128 },
      sourceOffset: { x: 32, y: 16 },
    });
  });
});
