import Ajv2020, { type ErrorObject } from 'ajv/dist/2020.js';

import chunkSchema from '../../../schemas/chunk.schema.json' with { type: 'json' };
import worldSchema from '../../../schemas/world.schema.json' with { type: 'json' };
import type { WorldChunk, WorldChunkDescriptor, WorldIndex } from './contracts.js';
import { ContentValidationError } from './errors.js';

const ajv = new Ajv2020({ allErrors: true, strict: true });
const validateWorldDocument = ajv.compile<WorldIndex>(worldSchema);
const validateChunkDocument = ajv.compile<WorldChunk>(chunkSchema);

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
