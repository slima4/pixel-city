import {
  type AssetManifest,
  ContentValidationError,
  type ResolvedAssetBundle,
} from '@pixel-city/content';
import {
  assetPlanOrientation,
  footprintBlock,
  orientFootprint,
  orientPointInBlock,
  orientRectangleInBlock,
  orientVector,
} from '@pixel-city/domain';
import type { GrayboxChunk, GrayboxTextureBundle } from '@pixel-city/renderer';
import type { VisibleChunkSnapshot } from '@pixel-city/world';

export interface AssetManifestLookup {
  getAsset(assetId: string): AssetManifest | undefined;
}

export interface AssetBundleLookup {
  getBundle(bundleId: string): ResolvedAssetBundle | undefined;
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

      // The turn comes from the manifest, not the placement. The two agree for
      // a single-view asset — the check above enforces it — and a multi-view
      // asset draws identical pixels at every orientation, so turning its plan
      // would slide shadows and part offsets off art that never moved. The
      // lighting bakers and the scale audit read the same rule.
      const planOrientation = assetPlanOrientation(manifest.orientations);
      const block = footprintBlock(manifest.footprint);
      const footprint = orientFootprint(manifest.footprint, planOrientation);
      const renderParts = manifest.renderParts?.map((part) => {
        const offset = orientVector(part.sortOffset, planOrientation);
        return { ...part, sortOffset: { ...offset, z: part.sortOffset.z } };
      });
      const lighting =
        manifest.lighting === undefined
          ? undefined
          : {
              ...manifest.lighting,
              ...(manifest.lighting.shadowMasses === undefined
                ? {}
                : {
                    shadowMasses: manifest.lighting.shadowMasses.map((mass) =>
                      orientRectangleInBlock(mass, block, planOrientation),
                    ),
                  }),
              ...(manifest.lighting.emitters === undefined
                ? {}
                : {
                    emitters: manifest.lighting.emitters.map((emitter) => {
                      const offset = orientPointInBlock(emitter.offset, block, planOrientation);
                      const direction =
                        emitter.direction === undefined
                          ? undefined
                          : orientVector(emitter.direction, planOrientation);
                      return {
                        ...emitter,
                        offset: { ...offset, z: emitter.offset.z },
                        ...(direction === undefined ? {} : { direction }),
                      };
                    }),
                  }),
            };

      return {
        id: placement.id,
        assetId: placement.assetId,
        position: placement.position,
        kind: manifest.kind,
        renderLayer: placement.renderLayerOverride ?? manifest.defaultLayer,
        sortBias: placement.sortBias ?? 0,
        footprint,
        logicalSize: manifest.logicalSize,
        anchor: manifest.anchor,
        ...(manifest.visualBounds === undefined ? {} : { visualBounds: manifest.visualBounds }),
        ...(manifest.interactionBounds === undefined
          ? {}
          : { interactionBounds: manifest.interactionBounds }),
        ...(renderParts === undefined ? {} : { renderParts }),
        ...(lighting === undefined ? {} : { lighting }),
        ...(manifest.frame === undefined ? {} : { frame: manifest.frame }),
        ...(manifest.tint === undefined ? {} : { tint: manifest.tint }),
        ...(manifest.heightFrame === undefined ? {} : { heightFrame: manifest.heightFrame }),
        ...(manifest.emissiveFrame === undefined ? {} : { emissiveFrame: manifest.emissiveFrame }),
        tags: [...new Set([...(manifest.tags ?? []), ...(placement.tags ?? [])])],
      };
    }),
  }));
}

export function createGrayboxTextureBundles(
  bundleIds: readonly string[],
  assets: AssetBundleLookup,
): readonly GrayboxTextureBundle[] {
  return [...new Set(bundleIds)].map((bundleId) => {
    const resolved = assets.getBundle(bundleId);
    if (resolved === undefined) {
      throw new ContentValidationError('asset registry', [`bundle ${bundleId} is not resolved`]);
    }

    return {
      bundleId,
      atlases: resolved.atlases.map((atlas, index) => {
        const source = resolved.bundle.atlasSources[index];
        if (source === undefined) {
          throw new ContentValidationError(resolved.url.href, [
            `atlas ${atlas.atlasId} has no source entry`,
          ]);
        }
        return {
          atlasId: atlas.atlasId,
          imageUrl: new URL(atlas.image, new URL(source, resolved.url)).href,
          size: atlas.size,
          pixelRatio: atlas.pixelRatio,
          regions: atlas.regions,
        };
      }),
    };
  });
}
