/** Derive receiver/emissive maps directly from an approved paired semantic map. */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

import { decodePng, encodePng } from './lib/png.mjs';

const [
  ,
  ,
  beautyArgument,
  semanticArgument,
  rulesArgument,
  outputDirectoryArgument,
  version = 'v1',
] = process.argv;
if (
  [beautyArgument, semanticArgument, rulesArgument, outputDirectoryArgument].includes(undefined)
) {
  throw new Error('Expected <beauty.png> <semantic.png> <rules.json> <output-directory>.');
}

const beauty = decodePng(await readFile(resolve(beautyArgument)));
const semantic = decodePng(await readFile(resolve(semanticArgument)));
const rules = JSON.parse(await readFile(resolve(rulesArgument), 'utf8'));
if (beauty.width !== semantic.width || beauty.height !== semantic.height) {
  throw new RangeError('Beauty and semantic map dimensions must match.');
}

const receiverPixels = Buffer.alloc(beauty.pixels.length);
const emissivePixels = Buffer.alloc(beauty.pixels.length);
const emissiveMask = new Uint8Array(beauty.width * beauty.height);
const clamp = (minimum, maximum, value) => Math.min(maximum, Math.max(minimum, value));
const lineY = (x, start, end) => start.y + ((x - start.x) / (end.x - start.x)) * (end.y - start.y);
const inBox = (x, y, box) => x >= box.x && x <= box.right && y >= box.y && y <= box.bottom;
// In the fixed isometric projection, the screen-left wall faces world +Y and
// the screen-right wall faces world +X. Keeping these names here prevents a
// visual "left/right" label from being mistaken for the packed world normal.
const FACE_X = 128;
const FACE_Y = 255;

function encodedReceiver(x, y, offset) {
  const shell = rules.shell;
  let steps;
  let face = 0;

  if (x <= shell.frontRoof.x && x >= shell.leftRoof.x) {
    const top = lineY(x, shell.leftRoof, shell.frontRoof);
    if (y >= top) {
      steps = clamp(0, shell.roofSteps, shell.roofSteps - (y - top) / rules.elevationStepPixels);
      face = FACE_Y;
    }
  }
  if (steps === undefined && x >= shell.frontRoof.x && x <= shell.rightRoof.x) {
    const top = lineY(x, shell.frontRoof, shell.rightRoof);
    if (y >= top) {
      steps = clamp(0, shell.roofSteps, shell.roofSteps - (y - top) / rules.elevationStepPixels);
      face = FACE_X;
    }
  }

  const r = semantic.pixels[offset];
  const g = semantic.pixels[offset + 1];
  const b = semantic.pixels[offset + 2];
  const mockOpaque = semantic.pixels[offset + 3] >= 128;
  const tankTop = r === 208 && g === 235 && b === 181;
  const tankLeft = r === 62 && g === 186 && b === 69;
  const tankRight = r === 36 && g === 140 && b === 48;
  const equipment = r === 0 && g === 220 && b === 255;
  const parapet = r === 255 && g === 246 && b === 207;

  if (inBox(x, y, rules.tank.box) && (tankTop || tankLeft || tankRight)) {
    if (tankTop) {
      steps = rules.tank.topSteps;
    } else if (y <= rules.tank.bodyBottomY) {
      const top =
        x <= rules.tank.frontTop.x
          ? lineY(x, rules.tank.leftTop, rules.tank.frontTop)
          : lineY(x, rules.tank.frontTop, rules.tank.rightTop);
      steps =
        y < top
          ? rules.tank.topSteps
          : clamp(
              rules.tank.bodyBaseSteps,
              rules.tank.topSteps,
              rules.tank.topSteps - (y - top) / rules.elevationStepPixels,
            );
    } else {
      steps = clamp(
        shell.roofSteps,
        rules.tank.bodyBaseSteps,
        rules.tank.bodyBaseSteps - (y - rules.tank.bodyBottomY) / rules.elevationStepPixels,
      );
    }
    face = tankTop ? 0 : tankLeft ? FACE_Y : FACE_X;
  } else if (inBox(x, y, rules.tank.box) && equipment) {
    steps = clamp(
      shell.roofSteps,
      rules.tank.bodyBaseSteps,
      rules.tank.bodyBaseSteps -
        Math.max(0, y - rules.tank.bodyBottomY) / rules.elevationStepPixels,
    );
    face = x < rules.tank.frontTop.x ? FACE_Y : FACE_X;
  } else if (inBox(x, y, rules.pipe.box) && equipment) {
    steps = clamp(
      rules.pipe.baseSteps,
      rules.pipe.topSteps,
      rules.pipe.topSteps - (y - rules.pipe.box.y) / rules.elevationStepPixels,
    );
    face = x < (rules.pipe.box.x + rules.pipe.box.right) / 2 ? FACE_Y : FACE_X;
  } else if (inBox(x, y, rules.rearVent.box) && equipment) {
    steps = rules.rearVent.topSteps;
    face = y < rules.rearVent.topFaceBottomY ? 0 : x < rules.rearVent.centerX ? FACE_Y : FACE_X;
  } else if (inBox(x, y, rules.frontVent.box) && equipment) {
    steps = rules.frontVent.topSteps;
    face = y < rules.frontVent.topFaceBottomY ? 0 : x < rules.frontVent.centerX ? FACE_Y : FACE_X;
  } else if (steps === undefined) {
    steps = mockOpaque && parapet ? shell.parapetTopSteps : shell.roofSteps;
    face = 0;
  }

  return [Math.round((steps / rules.maximumHeightSteps) * 255), 255, face, 255];
}

for (let y = 0; y < beauty.height; y += 1) {
  for (let x = 0; x < beauty.width; x += 1) {
    const offset = (y * beauty.width + x) * 4;
    if (beauty.pixels[offset + 3] < 128) continue;
    receiverPixels.set(encodedReceiver(x, y, offset), offset);

    const r = semantic.pixels[offset];
    const g = semantic.pixels[offset + 1];
    const b = semantic.pixels[offset + 2];
    if (r === 255 && g === 245 && b === 0) {
      emissiveMask[y * beauty.width + x] = 1;
    }
  }
}

let emissivePixelCount = 0;
const visited = new Uint8Array(emissiveMask.length);
for (let start = 0; start < emissiveMask.length; start += 1) {
  if (emissiveMask[start] === 0 || visited[start] === 1) continue;
  const component = [];
  const pending = [start];
  visited[start] = 1;
  while (pending.length > 0) {
    const index = pending.pop();
    component.push(index);
    const x = index % beauty.width;
    for (const near of [index - 1, index + 1, index - beauty.width, index + beauty.width]) {
      const nearX = near % beauty.width;
      if (
        near < 0 ||
        near >= emissiveMask.length ||
        (nearX === beauty.width - 1 && x === 0) ||
        (nearX === 0 && x === beauty.width - 1) ||
        emissiveMask[near] === 0 ||
        visited[near] === 1
      )
        continue;
      visited[near] = 1;
      pending.push(near);
    }
  }
  if (component.length < 64) continue;
  for (const index of component) {
    emissivePixels.set([255, 179, 71, 255], index * 4);
    emissivePixelCount += 1;
  }
}

const outputDirectory = resolve(outputDirectoryArgument);
await mkdir(outputDirectory, { recursive: true });
await writeFile(
  resolve(outputDirectory, `receiver-nw.paired.${version}.png`),
  encodePng(beauty.width, beauty.height, receiverPixels),
);
await writeFile(
  resolve(outputDirectory, `emissive-nw.paired.${version}.png`),
  encodePng(beauty.width, beauty.height, emissivePixels),
);
const report = {
  schemaVersion: 2,
  logicalSize: { width: beauty.width, height: beauty.height },
  receiver: {
    source: 'approved paired semantic map plus explicit height rules',
    blenderProxyUsed: false,
    maximumHeightSteps: rules.maximumHeightSteps,
  },
  emissive: {
    source: 'paired semantic map yellow windows',
    pixels: emissivePixelCount,
    color: '#ffb347',
  },
};
await writeFile(
  resolve(outputDirectory, 'technical-generation-report.json'),
  `${JSON.stringify(report, null, 2)}\n`,
);
console.log(JSON.stringify(report, null, 2));
