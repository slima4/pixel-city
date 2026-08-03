import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

import Ajv2020, { type AnySchema } from 'ajv/dist/2020.js';
import { describe, expect, it } from 'vitest';

const root = resolve(import.meta.dirname, '..');

async function readJson(relativePath: string): Promise<unknown> {
  const source = await readFile(resolve(root, relativePath), 'utf8');
  return JSON.parse(source) as unknown;
}

async function expectExampleToMatch(schemaPath: string, examplePath: string): Promise<void> {
  const [schema, example] = await Promise.all([
    readJson(schemaPath) as Promise<AnySchema>,
    readJson(examplePath),
  ]);
  const ajv = new Ajv2020({ allErrors: true, strict: true });
  const validate = ajv.compile(schema);

  expect(validate(example), JSON.stringify(validate.errors, null, 2)).toBe(true);
}

describe('content contracts', () => {
  it('accepts the example world index', async () => {
    await expectExampleToMatch('schemas/world.schema.json', 'examples/world/example.world.json');
  });

  it('accepts the example world chunk', async () => {
    await expectExampleToMatch('schemas/chunk.schema.json', 'examples/world/0_0.chunk.json');
  });

  it('accepts the example asset manifest', async () => {
    await expectExampleToMatch(
      'schemas/asset-manifest.schema.json',
      'examples/assets/example.asset.json',
    );
  });

  it('accepts the example asset catalog', async () => {
    await expectExampleToMatch(
      'schemas/asset-catalog.schema.json',
      'examples/assets/example.catalog.json',
    );
  });

  it('accepts the example asset bundle', async () => {
    await expectExampleToMatch(
      'schemas/asset-bundle.schema.json',
      'examples/assets/example.bundle.json',
    );
  });

  it('accepts the example texture atlas', async () => {
    await expectExampleToMatch(
      'schemas/texture-atlas.schema.json',
      'examples/assets/example.atlas.json',
    );
  });
});
