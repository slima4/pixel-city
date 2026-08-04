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

function frameGeometryIssues(
  label: string,
  logicalSize: Readonly<{ width: number; height: number }>,
  anchor: Readonly<{ x: number; y: number }>,
  bounds: Readonly<{ x: number; y: number; width: number; height: number }> | undefined,
): readonly string[] {
  const issues: string[] = [];
  if (anchor.x > logicalSize.width || anchor.y > logicalSize.height) {
    issues.push(`${label} anchor exceeds its logical frame`);
  }
  if (
    bounds !== undefined &&
    (bounds.x + bounds.width > logicalSize.width || bounds.y + bounds.height > logicalSize.height)
  ) {
    issues.push(`${label} bounds exceed its logical frame`);
  }
  return issues;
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

/**
 * Shadow masses are read in the footprint block's own cell space, so a mass
 * reaching outside it describes geometry the occluder field and the height-map
 * baker would place differently — the field stamps it where it says, the baker
 * clips it to the sprite.
 */
function shadowMassIssues(document: Readonly<AssetManifest>): readonly string[] {
  const masses = document.lighting?.shadowMasses;
  if (masses === undefined) {
    return [];
  }
  const widthCells = Math.max(...document.footprint.map(({ x }) => x)) + 1;
  const heightCells = Math.max(...document.footprint.map(({ y }) => y)) + 1;
  return masses.flatMap((mass, index) => {
    const label = `asset ${document.assetId} shadow mass ${index}`;
    const issues: string[] = [];
    if (mass.widthCells <= 0 || mass.heightCells <= 0) {
      issues.push(`${label} must be wider and deeper than zero cells`);
    }
    if (mass.baseSteps < 0 || mass.heightSteps < 0) {
      issues.push(`${label} heights must be non-negative`);
    }
    if (
      mass.minX < 0 ||
      mass.minY < 0 ||
      mass.minX + mass.widthCells > widthCells ||
      mass.minY + mass.heightCells > heightCells
    ) {
      issues.push(`${label} reaches outside its ${widthCells}x${heightCells} footprint block`);
    }
    return issues;
  });
}

/**
 * An emitter's own limits, beyond what the schema shapes. A spot pointing
 * nowhere has no cone axis to aim, and two emitters sharing an ID would collide
 * in the light IDs the renderer builds from `placement:emitter`, silently
 * dropping one wherever lights are keyed.
 */
function lightEmitterIssues(document: Readonly<AssetManifest>): readonly string[] {
  const emitters = document.lighting?.emitters;
  if (emitters === undefined) {
    return [];
  }
  const issues = findDuplicates(emitters.map(({ id }) => id)).map(
    (id) => `asset ${document.assetId} declares duplicate light emitter ${id}`,
  );
  for (const emitter of emitters) {
    const label = `asset ${document.assetId} light emitter ${emitter.id}`;
    if (emitter.kind === 'spot') {
      const { x, y } = emitter.direction ?? { x: 0, y: 0 };
      if (x === 0 && y === 0) {
        issues.push(`${label} is a spot with no direction to aim`);
      }
    }
    if (!Number.isFinite(emitter.offset.x + emitter.offset.y + emitter.offset.z)) {
      issues.push(`${label} offset must be finite`);
    }
  }
  return issues;
}

export function validateAssetManifest(document: unknown, source: string): AssetManifest {
  if (!validateAssetManifestDocument(document)) {
    throw new ContentValidationError(source, formatIssues(validateAssetManifestDocument.errors));
  }

  const duplicateFootprintCells = findDuplicates(document.footprint.map(({ x, y }) => `${x},${y}`));
  const duplicatePartIds = findDuplicates(document.renderParts?.map(({ partId }) => partId) ?? []);
  const issues = [
    ...duplicateFootprintCells.map((coordinate) => `duplicate footprint cell ${coordinate}`),
    ...duplicatePartIds.map((partId) => `duplicate render part ID ${partId}`),
    ...frameGeometryIssues(
      `asset ${document.assetId}`,
      document.logicalSize,
      document.anchor,
      document.visualBounds,
    ),
    ...(document.interactionBounds !== undefined &&
    (document.interactionBounds.x + document.interactionBounds.width > document.logicalSize.width ||
      document.interactionBounds.y + document.interactionBounds.height >
        document.logicalSize.height)
      ? [`asset ${document.assetId} interaction bounds exceed its logical frame`]
      : []),
    ...shadowMassIssues(document),
    ...lightEmitterIssues(document),
  ];
  const overallBounds = document.visualBounds ?? { x: 0, y: 0, ...document.logicalSize };
  const overallFrame = {
    left: overallBounds.x - document.anchor.x,
    top: overallBounds.y - document.anchor.y,
    right: overallBounds.x - document.anchor.x + overallBounds.width,
    bottom: overallBounds.y - document.anchor.y + overallBounds.height,
  };
  for (const part of document.renderParts ?? []) {
    const partLabel = `asset ${document.assetId} render part ${part.partId}`;
    issues.push(
      ...frameGeometryIssues(partLabel, part.logicalSize, part.anchor, part.visualBounds),
    );
    const partBounds = part.visualBounds ?? { x: 0, y: 0, ...part.logicalSize };
    const partFrame = {
      left: partBounds.x - part.anchor.x,
      top: partBounds.y - part.anchor.y,
      right: partBounds.x - part.anchor.x + partBounds.width,
      bottom: partBounds.y - part.anchor.y + partBounds.height,
    };
    if (
      partFrame.left < overallFrame.left ||
      partFrame.top < overallFrame.top ||
      partFrame.right > overallFrame.right ||
      partFrame.bottom > overallFrame.bottom
    ) {
      issues.push(`${partLabel} visual bounds exceed the asset's overall visual bounds`);
    }
  }
  if (issues.length > 0) {
    throw new ContentValidationError(source, issues);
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
    const frames = [
      ...(manifest.frame === undefined
        ? []
        : [
            {
              label: `asset ${manifest.assetId}`,
              frame: manifest.frame,
              logicalSize: manifest.logicalSize,
            },
          ]),
      ...(manifest.renderParts ?? []).map((part) => ({
        label: `asset ${manifest.assetId} render part ${part.partId}`,
        frame: part.frame,
        logicalSize: part.logicalSize,
      })),
    ];
    for (const { label, frame, logicalSize } of frames) {
      const atlas = atlasesById.get(frame.atlasId);
      if (atlas === undefined) {
        issues.push(`${label} references missing atlas ${frame.atlasId}`);
        continue;
      }
      const region = atlas.regions[frame.regionId];
      if (region === undefined) {
        issues.push(`${label} references missing region ${frame.regionId} in ${atlas.atlasId}`);
        continue;
      }
      if (
        logicalSize.width !== region.logicalSize.width ||
        logicalSize.height !== region.logicalSize.height
      ) {
        issues.push(`${label} logical size does not match its atlas region`);
      }
    }
  }

  if (issues.length > 0) {
    throw new ContentValidationError(source, issues);
  }
}
