import Ajv2020, { type ErrorObject } from 'ajv/dist/2020.js';

import assetBundleSchema from '../../../schemas/asset-bundle.schema.json' with { type: 'json' };
import assetCatalogSchema from '../../../schemas/asset-catalog.schema.json' with { type: 'json' };
import assetManifestSchema from '../../../schemas/asset-manifest.schema.json' with { type: 'json' };
import chunkSchema from '../../../schemas/chunk.schema.json' with { type: 'json' };
import textureAtlasSchema from '../../../schemas/texture-atlas.schema.json' with { type: 'json' };
import worldSchema from '../../../schemas/world.schema.json' with { type: 'json' };
import type {
  AssetBundle,
  AssetBundleDescriptor,
  AssetCatalog,
  AssetManifest,
  TextureAtlas,
  WorldChunk,
  WorldChunkDescriptor,
  WorldIndex,
} from './contracts.js';
import { ContentValidationError } from './errors.js';

const ajv = new Ajv2020({ allErrors: true, strict: true });
const validateWorldDocument = ajv.compile<WorldIndex>(worldSchema);
const validateChunkDocument = ajv.compile<WorldChunk>(chunkSchema);
const validateAssetCatalogDocument = ajv.compile<AssetCatalog>(assetCatalogSchema);
const validateAssetBundleDocument = ajv.compile<AssetBundle>(assetBundleSchema);
const validateAssetManifestDocument = ajv.compile<AssetManifest>(assetManifestSchema);
const validateTextureAtlasDocument = ajv.compile<TextureAtlas>(textureAtlasSchema);

function formatIssues(errors: readonly ErrorObject[] | null | undefined): readonly string[] {
  if (errors === null || errors === undefined || errors.length === 0) {
    return ['document failed validation'];
  }

  return errors.map((error) => `${error.instancePath || '/'} ${error.message ?? 'is invalid'}`);
}

function findDuplicates(values: readonly string[]): readonly string[] {
  const seen = new Set<string>();
  const duplicates = new Set<string>();

  for (const value of values) {
    if (seen.has(value)) {
      duplicates.add(value);
    }
    seen.add(value);
  }

  return [...duplicates];
}

export function validateWorldIndex(document: unknown, source: string): WorldIndex {
  if (!validateWorldDocument(document)) {
    throw new ContentValidationError(source, formatIssues(validateWorldDocument.errors));
  }

  const duplicateCoordinates = findDuplicates(document.chunks.map(({ x, y }) => `${x},${y}`));
  const duplicateSources = findDuplicates(document.chunks.map(({ source: path }) => path));
  const issues = [
    ...duplicateCoordinates.map((coordinate) => `duplicate chunk coordinate ${coordinate}`),
    ...duplicateSources.map((path) => `duplicate chunk source ${path}`),
  ];

  if (issues.length > 0) {
    throw new ContentValidationError(source, issues);
  }

  return document;
}

export function validateWorldChunk(
  document: unknown,
  source: string,
  world: Readonly<WorldIndex>,
  descriptor: Readonly<WorldChunkDescriptor>,
): WorldChunk {
  if (!validateChunkDocument(document)) {
    throw new ContentValidationError(source, formatIssues(validateChunkDocument.errors));
  }

  const issues: string[] = [];

  if (document.worldId !== world.worldId) {
    issues.push(`worldId ${document.worldId} does not match ${world.worldId}`);
  }
  if (document.chunk.x !== descriptor.x || document.chunk.y !== descriptor.y) {
    issues.push(
      `chunk coordinate ${document.chunk.x},${document.chunk.y} does not match ${descriptor.x},${descriptor.y}`,
    );
  }

  const duplicatePlacementIds = findDuplicates(document.placements.map(({ id }) => id));
  issues.push(...duplicatePlacementIds.map((id) => `duplicate placement ID ${id}`));

  const minimumX = descriptor.x * world.chunkSizeCells;
  const minimumY = descriptor.y * world.chunkSizeCells;
  const maximumX = minimumX + world.chunkSizeCells;
  const maximumY = minimumY + world.chunkSizeCells;

  for (const placement of document.placements) {
    if (
      placement.position.x < minimumX ||
      placement.position.x >= maximumX ||
      placement.position.y < minimumY ||
      placement.position.y >= maximumY
    ) {
      issues.push(`placement ${placement.id} origin is outside its owner chunk`);
    }
  }

  if (issues.length > 0) {
    throw new ContentValidationError(source, issues);
  }

  return document;
}

export function validateAssetCatalog(document: unknown, source: string): AssetCatalog {
  if (!validateAssetCatalogDocument(document)) {
    throw new ContentValidationError(source, formatIssues(validateAssetCatalogDocument.errors));
  }

  const duplicateIds = findDuplicates(document.bundles.map(({ bundleId }) => bundleId));
  const duplicateSources = findDuplicates(document.bundles.map(({ source: path }) => path));
  const issues = [
    ...duplicateIds.map((bundleId) => `duplicate bundle ID ${bundleId}`),
    ...duplicateSources.map((path) => `duplicate bundle source ${path}`),
  ];

  if (issues.length > 0) {
    throw new ContentValidationError(source, issues);
  }

  return document;
}

export function validateAssetBundle(
  document: unknown,
  source: string,
  descriptor: Readonly<AssetBundleDescriptor>,
): AssetBundle {
  if (!validateAssetBundleDocument(document)) {
    throw new ContentValidationError(source, formatIssues(validateAssetBundleDocument.errors));
  }

  if (document.bundleId !== descriptor.bundleId) {
    throw new ContentValidationError(source, [
      `bundleId ${document.bundleId} does not match ${descriptor.bundleId}`,
    ]);
  }

  return document;
}

export function validateAssetManifest(document: unknown, source: string): AssetManifest {
  if (!validateAssetManifestDocument(document)) {
    throw new ContentValidationError(source, formatIssues(validateAssetManifestDocument.errors));
  }

  const duplicateFootprintCells = findDuplicates(document.footprint.map(({ x, y }) => `${x},${y}`));
  if (duplicateFootprintCells.length > 0) {
    throw new ContentValidationError(
      source,
      duplicateFootprintCells.map((coordinate) => `duplicate footprint cell ${coordinate}`),
    );
  }

  return document;
}

export function validateTextureAtlas(document: unknown, source: string): TextureAtlas {
  if (!validateTextureAtlasDocument(document)) {
    throw new ContentValidationError(source, formatIssues(validateTextureAtlasDocument.errors));
  }

  const issues: string[] = [];
  for (const [regionId, region] of Object.entries(document.regions)) {
    if (
      region.atlasPosition.x + region.packedSize.width > document.size.width ||
      region.atlasPosition.y + region.packedSize.height > document.size.height
    ) {
      issues.push(`region ${regionId} exceeds atlas dimensions`);
    }
    if (
      region.sourceOffset.x + region.packedSize.width > region.logicalSize.width ||
      region.sourceOffset.y + region.packedSize.height > region.logicalSize.height
    ) {
      issues.push(`region ${regionId} exceeds its logical frame`);
    }
  }

  if (issues.length > 0) {
    throw new ContentValidationError(source, issues);
  }

  return document;
}

export function validateResolvedAssetBundle(
  bundle: Readonly<AssetBundle>,
  manifests: readonly AssetManifest[],
  atlases: readonly TextureAtlas[],
  source: string,
): void {
  const issues: string[] = [];
  const duplicateAssetIds = findDuplicates(manifests.map(({ assetId }) => assetId));
  const duplicateAtlasIds = findDuplicates(atlases.map(({ atlasId }) => atlasId));
  issues.push(...duplicateAssetIds.map((assetId) => `duplicate asset ID ${assetId}`));
  issues.push(...duplicateAtlasIds.map((atlasId) => `duplicate atlas ID ${atlasId}`));

  const atlasesById = new Map(atlases.map((atlas) => [atlas.atlasId, atlas]));
  for (const manifest of manifests) {
    if (manifest.bundleId !== bundle.bundleId) {
      issues.push(`asset ${manifest.assetId} belongs to bundle ${manifest.bundleId}`);
    }
    const atlas = atlasesById.get(manifest.frame.atlasId);
    if (atlas === undefined) {
      issues.push(`asset ${manifest.assetId} references missing atlas ${manifest.frame.atlasId}`);
      continue;
    }
    const region = atlas.regions[manifest.frame.regionId];
    if (region === undefined) {
      issues.push(
        `asset ${manifest.assetId} references missing region ${manifest.frame.regionId} in ${atlas.atlasId}`,
      );
      continue;
    }
    if (
      manifest.logicalSize.width !== region.logicalSize.width ||
      manifest.logicalSize.height !== region.logicalSize.height
    ) {
      issues.push(`asset ${manifest.assetId} logical size does not match its atlas region`);
    }
  }

  if (issues.length > 0) {
    throw new ContentValidationError(source, issues);
  }
}
