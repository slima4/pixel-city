import { type AssetManifest, ContentValidationError } from '@pixel-city/content';
import type { GrayboxChunk } from '@pixel-city/renderer';
import type { VisibleChunkSnapshot } from '@pixel-city/world';

export interface AssetManifestLookup {
  getAsset(assetId: string): AssetManifest | undefined;
}

export function createGrayboxChunks(
  snapshot: Readonly<VisibleChunkSnapshot>,
  assets: AssetManifestLookup,
): readonly GrayboxChunk[] {
  return snapshot.loaded.map(({ descriptor, chunk }) => ({
    x: descriptor.x,
    y: descriptor.y,
    placements: chunk.placements.map((placement) => {
      const manifest = assets.getAsset(placement.assetId);
      if (manifest === undefined) {
        throw new ContentValidationError(descriptor.source, [
          `placement ${placement.id} references missing asset ${placement.assetId}`,
        ]);
      }
      if (!descriptor.bundleIds.includes(manifest.bundleId)) {
        throw new ContentValidationError(descriptor.source, [
          `placement ${placement.id} uses undeclared bundle ${manifest.bundleId}`,
        ]);
      }
      if (!manifest.orientations.includes(placement.orientation)) {
        throw new ContentValidationError(descriptor.source, [
          `asset ${manifest.assetId} does not support orientation ${placement.orientation}`,
        ]);
      }
      if (placement.variant !== undefined && !manifest.variants.includes(placement.variant)) {
        throw new ContentValidationError(descriptor.source, [
          `asset ${manifest.assetId} does not define variant ${placement.variant}`,
        ]);
      }
      if (placement.renderLayerOverride !== undefined && manifest.allowLayerOverride !== true) {
        throw new ContentValidationError(descriptor.source, [
          `asset ${manifest.assetId} does not allow render layer overrides`,
        ]);
      }

      return {
        id: placement.id,
        assetId: placement.assetId,
        position: placement.position,
        kind: manifest.kind,
        renderLayer: placement.renderLayerOverride ?? manifest.defaultLayer,
        sortBias: placement.sortBias ?? 0,
        footprint: manifest.footprint,
        logicalSize: manifest.logicalSize,
        anchor: manifest.anchor,
        ...(manifest.visualBounds === undefined ? {} : { visualBounds: manifest.visualBounds }),
        ...(manifest.interactionBounds === undefined
          ? {}
          : { interactionBounds: manifest.interactionBounds }),
        tags: [...new Set([...(manifest.tags ?? []), ...(placement.tags ?? [])])],
      };
    }),
  }));
}
