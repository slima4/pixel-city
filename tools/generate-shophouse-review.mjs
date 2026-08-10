/**
 * Writes a quiet review chunk containing every authored shophouse direction.
 * Origins share one isometric depth line, so differences in scale, anchor,
 * silhouette, and lighting read as asset differences rather than staging.
 *
 * Run: pnpm generate:shophouse-review
 */
import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const chunk = { x: 5, y: 2 };
const output = resolve(import.meta.dirname, '../worlds/prototype/chunks/5_2.chunk.json');
const placements = [
  ['nw', 163, 91],
  ['sw', 168, 86],
  ['ne', 173, 81],
  ['se', 178, 76],
].map(([orientation, x, y]) => ({
  id: `shophouse-review.${orientation}`,
  assetId: `prototype.shophouse-${orientation}.v4`,
  position: { x, y, z: 0 },
  orientation,
  tags: ['shophouse-review', `orientation-${orientation}`],
}));

const minimumX = chunk.x * 32;
const minimumY = chunk.y * 32;
for (const placement of placements) {
  if (
    placement.position.x < minimumX ||
    placement.position.x >= minimumX + 32 ||
    placement.position.y < minimumY ||
    placement.position.y >= minimumY + 32
  ) {
    throw new RangeError(`${placement.id} falls outside chunk ${chunk.x},${chunk.y}`);
  }
}

const json = JSON.stringify(
  { schemaVersion: 1, worldId: 'pixme.prototype', chunk, placements },
  undefined,
  2,
).replace(/\[\n\s+("(?:[^"\\]|\\.)*"(?:,\n\s+"(?:[^"\\]|\\.)*")*)\n\s+\]/g, (match, body) => {
  const collapsed = `[${body.split(/,\n\s+/).join(', ')}]`;
  return collapsed.length <= 100 ? collapsed : match;
});

await writeFile(output, `${json}\n`);
console.log(`Generated ${output} (${placements.length} placements)`);
