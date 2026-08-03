import type { AssetRepository } from './asset-repository.js';
import type { AssetManifest, LoadedAssetCatalog, ResolvedAssetBundle } from './contracts.js';
import { ContentValidationError } from './errors.js';

export class AssetRegistry {
  readonly #repository: AssetRepository;
  readonly #catalogPromise: Promise<LoadedAssetCatalog>;
  readonly #assets = new Map<string, AssetManifest>();
  readonly #bundles = new Map<string, ResolvedAssetBundle>();
  readonly #inFlight = new Map<string, Promise<void>>();

  constructor(repository: AssetRepository, catalogUrl: URL) {
    this.#repository = repository;
    this.#catalogPromise = repository.loadCatalog(catalogUrl);
  }

  get loadedBundleIds(): readonly string[] {
    return [...this.#bundles.keys()].sort();
  }

  getAsset(assetId: string): AssetManifest | undefined {
    return this.#assets.get(assetId);
  }

  async ensureBundles(bundleIds: readonly string[]): Promise<void> {
    const catalog = await this.#catalogPromise;
    const descriptorsById = new Map(
      catalog.catalog.bundles.map((descriptor) => [descriptor.bundleId, descriptor]),
    );

    await Promise.all(
      [...new Set(bundleIds)].map((bundleId) => {
        const descriptor = descriptorsById.get(bundleId);
        if (descriptor === undefined) {
          throw new ContentValidationError(catalog.url.href, [
            `chunk references unknown asset bundle ${bundleId}`,
          ]);
        }
        return this.#ensureBundle(catalog, descriptor.bundleId);
      }),
    );
  }

  async #ensureBundle(catalog: LoadedAssetCatalog, bundleId: string): Promise<void> {
    if (this.#bundles.has(bundleId)) {
      return;
    }

    const existing = this.#inFlight.get(bundleId);
    if (existing !== undefined) {
      return existing;
    }

    const descriptor = catalog.catalog.bundles.find((candidate) => candidate.bundleId === bundleId);
    if (descriptor === undefined) {
      throw new ContentValidationError(catalog.url.href, [`missing asset bundle ${bundleId}`]);
    }

    const task = this.#repository
      .loadBundle(catalog, descriptor)
      .then((resolved) => this.#registerBundle(resolved))
      .finally(() => this.#inFlight.delete(bundleId));
    this.#inFlight.set(bundleId, task);
    return task;
  }

  #registerBundle(resolved: ResolvedAssetBundle): void {
    const issues = resolved.manifests
      .filter(({ assetId }) => this.#assets.has(assetId))
      .map(({ assetId }) => `asset ID ${assetId} is already registered`);
    if (issues.length > 0) {
      throw new ContentValidationError(resolved.url.href, issues);
    }

    this.#bundles.set(resolved.bundle.bundleId, resolved);
    for (const manifest of resolved.manifests) {
      this.#assets.set(manifest.assetId, manifest);
    }
  }
}
