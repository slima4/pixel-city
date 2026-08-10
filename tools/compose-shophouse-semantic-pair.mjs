/** Preserve the approved beauty half while accepting a semantic edit on the right. */
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

import { decodePng, encodePng } from './lib/png.mjs';

const [, , approvedArgument, editArgument, outputArgument] = process.argv;
if ([approvedArgument, editArgument, outputArgument].includes(undefined)) {
  throw new Error('Expected <approved-pair.png> <semantic-edit.png> <output.png>.');
}
const approved = decodePng(await readFile(resolve(approvedArgument)));
const edit = decodePng(await readFile(resolve(editArgument)));
if (approved.width !== edit.width || approved.height !== edit.height) {
  throw new RangeError('Approved pair and semantic edit dimensions must match.');
}
const pixels = Buffer.from(edit.pixels);
const midpoint = Math.floor(edit.width / 2);
for (let y = 0; y < edit.height; y += 1) {
  const start = y * edit.width * 4;
  approved.pixels.copy(pixels, start, start, start + midpoint * 4);
}
await writeFile(resolve(outputArgument), encodePng(edit.width, edit.height, pixels));
console.log(`wrote ${resolve(outputArgument)} · approved left + semantic right`);
