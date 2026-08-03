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
    };

    expect([...png.subarray(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
    expect(png.readUInt32BE(16)).toBe(atlas.size.width);
    expect(png.readUInt32BE(20)).toBe(atlas.size.height);
    expect(createHash('sha256').update(png).digest('hex')).toBe(atlas.contentHash);
  });
});
