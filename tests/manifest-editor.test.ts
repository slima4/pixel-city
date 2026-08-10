import { mkdtemp, readdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import type { AssetManifest } from '@pixel-city/content';
import { ContentValidationError, validateAssetManifest } from '@pixel-city/content';
import { describe, expect, it } from 'vitest';

import { parseManifestWriteRequest } from '../apps/web/manifest-contract.js';
import { formatManifestJson, MANIFEST_LINE_WIDTH } from '../apps/web/manifest-json.js';
import { findManifestFile } from '../apps/web/manifest-writer-plugin.js';
import {
  applyManifestAction,
  defaultLightEmitter,
  defaultShadowMass,
  type ManifestAction,
  manifestControlGroups,
  readManifestPath,
  removeManifestPath,
  writeManifestPath,
} from '../apps/web/src/manifest-editor.js';

const manifest: AssetManifest = {
  schemaVersion: 1,
  assetId: 'fixture.corner-store.v1',
  bundleId: 'fixture.block.v1',
  kind: 'building',
  defaultLayer: 'structure',
  frame: { atlasId: 'fixture.atlas.v1', regionId: 'corner_store' },
  logicalSize: { width: 126, height: 128 },
  anchor: { x: 63, y: 94 },
  footprint: [
    { x: 0, y: 0, occupancy: 'solid' },
    { x: 1, y: 0, occupancy: 'solid' },
    { x: 0, y: 1, occupancy: 'solid' },
    { x: 1, y: 1, occupancy: 'solid' },
  ],
  orientations: ['ne'],
  variants: [],
  lighting: {
    castsShadow: true,
    shadowHeightSteps: 4,
    shadowMasses: [
      { minX: 0.07, minY: 0.08, widthCells: 1.7, heightCells: 1.7, baseSteps: 0, heightSteps: 4 },
      { minX: 1.14, minY: 0.39, widthCells: 0.3, heightCells: 0.3, baseSteps: 4, heightSteps: 1.5 },
    ],
    emissive: { color: '#ffb347', intensity: 0.28 },
  },
  tags: ['prototype'],
};

function groupTitles(document: Readonly<AssetManifest>): readonly string[] {
  return manifestControlGroups(document).map(({ title }) => title);
}

function lightingPanel(document: Readonly<AssetManifest>, title: string) {
  return manifestControlGroups(document)
    .at(-1)
    ?.blocks?.find((block) => block.title.startsWith(title));
}

function massBlock(document: Readonly<AssetManifest>, index: number) {
  return lightingPanel(document, 'Shadow masses')?.blocks?.[index];
}

function emitterEditorBlock(document: Readonly<AssetManifest>, index: number) {
  return lightingPanel(document, 'Light emitters')?.blocks?.[index];
}

/** The action the emitter's Kind control commits for the named option. */
function emitterKindAction(document: Readonly<AssetManifest>, kind: string): ManifestAction {
  const control = emitterEditorBlock(document, 0)?.controls?.find(
    (candidate) => candidate.label === 'Kind',
  );
  if (control?.kind !== 'options') {
    throw new Error('emitter kind is not an options control');
  }
  const option = control.options.find(({ label }) => label === kind);
  if (option === undefined) {
    throw new Error(`no ${kind} option`);
  }
  return { type: 'set', path: control.path, value: option.value };
}

describe('manifest path editing', () => {
  it('writes a nested value without touching its siblings', () => {
    const next = writeManifestPath(manifest, ['lighting', 'shadowMasses', 1, 'heightSteps'], 2.5);

    expect(next.lighting?.shadowMasses?.[1]?.heightSteps).toBe(2.5);
    expect(next.lighting?.shadowMasses?.[0]).toEqual(manifest.lighting?.shadowMasses?.[0]);
    expect(next.lighting?.emissive).toEqual(manifest.lighting?.emissive);
    expect(next.anchor).toEqual(manifest.anchor);
  });

  it('leaves the manifest it was given alone', () => {
    writeManifestPath(manifest, ['anchor', 'x'], 1);

    expect(manifest.anchor.x).toBe(63);
  });

  it('creates the containers a new path needs', () => {
    const bare: AssetManifest = removeManifestPath(manifest, ['lighting']);
    const next = writeManifestPath(bare, ['lighting', 'emitters', 0], defaultLightEmitter(0));

    expect(next.lighting?.emitters).toHaveLength(1);
    expect(next.lighting?.emitters?.[0]?.id).toBe('emitter-1');
  });

  it('splices an array item out rather than leaving a hole', () => {
    const next = removeManifestPath(manifest, ['lighting', 'shadowMasses', 0]);

    expect(next.lighting?.shadowMasses).toHaveLength(1);
    expect(next.lighting?.shadowMasses?.[0]?.minX).toBe(1.14);
  });

  it('deletes an optional key', () => {
    const next = removeManifestPath(manifest, ['lighting', 'emissive']);

    expect(next.lighting?.emissive).toBeUndefined();
    expect('emissive' in (next.lighting ?? {})).toBe(false);
  });

  it('reads back what it wrote', () => {
    const next = writeManifestPath(manifest, ['footprint', 2, 'occupancy'], 'walkable');

    expect(readManifestPath(next, ['footprint', 2, 'occupancy'])).toBe('walkable');
  });

  it('reports a path that runs off the document as undefined', () => {
    expect(readManifestPath(manifest, ['lighting', 'shadowMasses', 9, 'minX'])).toBeUndefined();
  });
});

describe('manifest actions', () => {
  it('appends a mass at the end of the list', () => {
    const next = applyManifestAction(manifest, {
      type: 'set',
      path: ['lighting', 'shadowMasses', 2],
      value: defaultShadowMass(),
    });

    expect(next.lighting?.shadowMasses).toHaveLength(3);
    expect(() => validateAssetManifest(next, 'test')).not.toThrow();
  });

  /**
   * The editor validates every edit before the scene sees it, and this is the
   * kind it has to catch: a mass reaching outside its footprint block loads as
   * one thing and bakes as another.
   */
  it('produces a manifest the loader rejects when a mass leaves the footprint', () => {
    const next = writeManifestPath(manifest, ['lighting', 'shadowMasses', 0, 'widthCells'], 4);

    expect(() => validateAssetManifest(next, 'test')).toThrow(ContentValidationError);
  });
});

describe('manifest control groups', () => {
  it('offers a group per part of the document', () => {
    expect(groupTitles(manifest)).toEqual([
      'Identity',
      'Presentation',
      'Geometry',
      'Render parts · 0',
      'Footprint',
      'Lighting',
    ]);
  });

  it('shows every declared render-part field', () => {
    const withPart = writeManifestPath(
      manifest,
      ['renderParts'],
      [
        {
          partId: 'front',
          frame: { atlasId: 'fixture.atlas.v1', regionId: 'front' },
          logicalSize: { width: 64, height: 96 },
          anchor: { x: 32, y: 80 },
          visualBounds: { x: 1, y: 2, width: 60, height: 90 },
          sortOffset: { x: 0, y: 1, z: 2 },
          renderLayer: 'overhead',
          sortBias: 3,
        },
      ],
    );
    const group = manifestControlGroups(withPart).find(({ title }) =>
      title.startsWith('Render parts'),
    );
    const part = group?.blocks?.[0];

    expect(part?.readouts).toEqual([['Frame', 'fixture.atlas.v1 : front']]);
    expect(part?.controls?.map(({ label }) => label)).toEqual([
      'Part ID',
      'Frame width',
      'Frame height',
      'Anchor x',
      'Anchor y',
      'Visual x',
      'Visual y',
      'Visual width',
      'Visual height',
      'Sort offset · X',
      'Sort offset · Y',
      'Sort offset · Z',
      'Layer',
      'Sort bias',
    ]);
  });

  it('groups shadow masses, emissive glow, and emitters by workflow', () => {
    const withEmitter = writeManifestPath(
      manifest,
      ['lighting', 'emitters', 0],
      defaultLightEmitter(0),
    );
    const lighting = manifestControlGroups(withEmitter).at(-1);

    expect(lighting?.blocks?.map(({ title }) => title)).toEqual([
      'Shadow masses · 2',
      'Emissive glow',
      'Light emitters · 1',
    ]);
    expect(lightingPanel(withEmitter, 'Shadow masses')?.blocks?.map(({ title }) => title)).toEqual([
      'Mass 0',
      'Mass 1',
    ]);
    expect(lightingPanel(withEmitter, 'Light emitters')?.blocks?.map(({ title }) => title)).toEqual(
      ['emitter-1'],
    );
  });

  it('shows the declared flat fallback and explains when masses supersede it', () => {
    const shadows = lightingPanel(manifest, 'Shadow masses');

    expect(shadows?.role).toBe('shadow-masses');
    expect(shadows?.hint).toContain('flat fallback is inactive');
    expect(shadows?.readouts).toEqual([
      ['Fallback status', 'Inactive · shadow masses take priority'],
    ]);
    expect(shadows?.controls).toContainEqual(
      expect.objectContaining({
        kind: 'number',
        label: 'Fallback height · Z',
        path: ['lighting', 'shadowHeightSteps'],
        value: 4,
      }),
    );
    expect(shadows?.buttons?.map(({ label }) => label)).toEqual(['+ mass', '− flat fallback']);
  });

  it('bounds a mass control by the footprint the validator measures it against', () => {
    const width = massBlock(manifest, 0)?.controls?.find(({ label }) => label === 'Width · X');

    expect(width).toMatchObject({ kind: 'number', min: 0.01, max: 1.93 });
  });

  it('keeps mass position sliders inside the remaining footprint space', () => {
    const left = massBlock(manifest, 0)?.controls?.find(({ label }) => label === 'Left · X');
    const back = massBlock(manifest, 0)?.controls?.find(({ label }) => label === 'Back · Y');

    expect(left).toMatchObject({ kind: 'number', min: 0, max: 0.3 });
    expect(back).toMatchObject({ kind: 'number', min: 0, max: 0.3 });
  });

  it('offers a valid one-click fit to the complete footprint', () => {
    const fit = massBlock(manifest, 1)?.buttons?.find(
      ({ label }) => label === 'Fit footprint',
    )?.action;
    if (fit === undefined) {
      throw new Error('no fit footprint action');
    }

    const next = applyManifestAction(manifest, fit);
    expect(next.lighting?.shadowMasses?.[1]).toMatchObject({
      minX: 0,
      minY: 0,
      widthCells: 2,
      heightCells: 2,
      baseSteps: 4,
      heightSteps: 1.5,
    });
    expect(() => validateAssetManifest(next, 'test')).not.toThrow();
  });

  it('offers to add a lighting block to an asset that has none', () => {
    const bare: AssetManifest = removeManifestPath(manifest, ['lighting']);
    const lighting = manifestControlGroups(bare).at(-1);

    expect(lighting?.controls).toBeUndefined();
    expect(lighting?.buttons?.map(({ label }) => label)).toEqual(['+ lighting']);
  });

  it('keeps the aim controls for spot emitters only', () => {
    const point = writeManifestPath(manifest, ['lighting', 'emitters', 0], defaultLightEmitter(0));
    const spot = applyManifestAction(point, emitterKindAction(point, 'spot'));
    const labelsOf = (document: AssetManifest): readonly string[] =>
      emitterEditorBlock(document, 0)?.controls?.map(({ label }) => label) ?? [];

    expect(labelsOf(point)).not.toContain('cone');
    expect(labelsOf(spot)).toContain('cone');
  });

  /**
   * The schema wants an aim and a cone the moment an emitter becomes a spot,
   * so setting the kind on its own produces a document no loader would take —
   * and the panel, which validates before it applies, would refuse every
   * attempt. Switching kind has to carry the fields the kind requires.
   */
  it('switches an emitter between kinds in one valid step', () => {
    const point = writeManifestPath(manifest, ['lighting', 'emitters', 0], defaultLightEmitter(0));

    const spot = applyManifestAction(point, emitterKindAction(point, 'spot'));
    expect(spot.lighting?.emitters?.[0]).toMatchObject({
      kind: 'spot',
      direction: { x: 1, y: 0 },
      coneAngleDegrees: 60,
    });
    expect(() => validateAssetManifest(spot, 'test')).not.toThrow();

    const backToPoint = applyManifestAction(spot, emitterKindAction(spot, 'point'));
    expect(backToPoint.lighting?.emitters?.[0]?.kind).toBe('point');
    expect(backToPoint.lighting?.emitters?.[0]?.direction).toBeUndefined();
    expect(backToPoint.lighting?.emitters?.[0]?.coneAngleDegrees).toBeUndefined();
    expect(() => validateAssetManifest(backToPoint, 'test')).not.toThrow();
  });

  /**
   * The list keys carry `minItems: 1`, so splicing out the only entry leaves an
   * empty array the loader rejects. Removing the last one drops the key.
   */
  it('drops the whole list when its last entry is removed', () => {
    const single = writeManifestPath(manifest, ['lighting', 'shadowMasses'], [defaultShadowMass()]);
    const removeButton = (document: AssetManifest, block: number): ManifestAction => {
      const action = massBlock(document, block)?.buttons?.at(-1)?.action;
      if (action === undefined) {
        throw new Error('no remove button');
      }
      return action;
    };

    const emptied = applyManifestAction(single, removeButton(single, 0));
    expect(emptied.lighting?.shadowMasses).toBeUndefined();
    expect(() => validateAssetManifest(emptied, 'test')).not.toThrow();

    // With more than one, the button still removes just that entry.
    const trimmed = applyManifestAction(manifest, removeButton(manifest, 0));
    expect(trimmed.lighting?.shadowMasses).toHaveLength(1);
    expect(() => validateAssetManifest(trimmed, 'test')).not.toThrow();
  });
});

describe('manifest serialization', () => {
  /**
   * The point of the printer: a save has to leave the file looking like the
   * file, or every edit arrives as a whole-document diff and nobody can see
   * which two numbers moved. Every shipped manifest is the fixture.
   *
   * Byte-for-byte is not the bar, because it cannot be: the formatter leaves a
   * hand-split object split, so these files carry expansions no width rule
   * derives. What is asserted is that nothing overflows the formatter's width —
   * a saved file has to stay lint-clean — and that the data survives the trip.
   */
  it('keeps every shipped manifest within the formatter width and intact', async () => {
    const directory = resolve(import.meta.dirname, '../worlds/prototype/assets/manifests');
    const entries = (await readdir(directory)).filter((entry) => entry.endsWith('.asset.json'));

    expect(entries.length).toBeGreaterThan(0);
    for (const entry of entries) {
      const document: unknown = JSON.parse(await readFile(join(directory, entry), 'utf8'));
      const printed = formatManifestJson(document);
      const longest = Math.max(...printed.split('\n').map((line) => line.length));

      expect(longest, entry).toBeLessThanOrEqual(MANIFEST_LINE_WIDTH);
      expect(JSON.parse(printed), entry).toEqual(document);
    }
  });

  it('is idempotent: printing what it printed changes nothing', async () => {
    const path = resolve(
      import.meta.dirname,
      '../worlds/prototype/assets/manifests/prototype.corner-store.v1.asset.json',
    );
    const once = formatManifestJson(JSON.parse(await readFile(path, 'utf8')));

    expect(formatManifestJson(JSON.parse(once))).toBe(once);
  });

  it('keeps a short object on one line and breaks a long one', () => {
    const printed = formatManifestJson({
      frame: { atlasId: 'a.v1', regionId: 'shop' },
      long: { atlasId: 'a'.repeat(80), regionId: 'shop' },
    });

    expect(printed).toContain('"frame": { "atlasId": "a.v1", "regionId": "shop" }');
    expect(printed).toContain('"long": {\n');
  });

  it('ends with exactly one newline', () => {
    expect(formatManifestJson({ a: 1 })).toBe('{ "a": 1 }\n');
  });
});

describe('manifest write requests', () => {
  it('rejects a body whose manifest is for another asset', () => {
    const body = JSON.stringify({
      assetId: 'fixture.corner-store.v1',
      manifest: { ...manifest, assetId: 'fixture.tower.v1' },
    });

    expect(() => parseManifestWriteRequest(body)).toThrow(/does not match/);
  });

  it('rejects a body with no manifest', () => {
    expect(() => parseManifestWriteRequest(JSON.stringify({ assetId: 'a.b' }))).toThrow(TypeError);
  });

  it('finds the file by the asset it declares rather than by its name', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'pixel-city-manifests-'));
    await writeFile(
      join(directory, 'renamed.asset.json'),
      JSON.stringify({ assetId: 'fixture.corner-store.v1' }),
      'utf8',
    );
    await writeFile(join(directory, 'notes.txt'), 'not a manifest', 'utf8');

    await expect(findManifestFile(directory, 'fixture.corner-store.v1')).resolves.toBe(
      join(directory, 'renamed.asset.json'),
    );
    await expect(findManifestFile(directory, 'fixture.absent.v1')).resolves.toBeUndefined();
  });

  it('reports a missing directory as no file rather than throwing', async () => {
    await expect(findManifestFile(join(tmpdir(), 'no-such-dir'), 'a.b')).resolves.toBeUndefined();
  });
});
