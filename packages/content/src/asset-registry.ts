import type { AssetRepository } from './asset-repository.js';
import type { AssetManifest, LoadedAssetCatalog, ResolvedAssetBundle } from './contracts.js';
import { ContentValidationError } from './errors.js';

export class AssetRegistry {
  readonly #repository: AssetRepository;
  readonly #catalogPromise: Promise<LoadedAssetCatalog>;
  readonly #assets = new Map<string, AssetManifest>();
  readonly #bundles = new Map<string, ResolvedAssetBundle>();
  readonly #inFlight = new Map<string, Promise<void>>();
  readonly #bundleOwners = new Map<string, ReadonlySet<string>>();
  readonly #pendingBundleOwners = new Map<string, ReadonlySet<string>>();
  readonly #bundleOwnerRevisions = new Map<string, number>();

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

  getBundle(bundleId: string): ResolvedAssetBundle | undefined {
    return this.#bundles.get(bundleId);
  }

  getBundleReferenceCount(bundleId: string): number {
    let references = 0;
    for (const bundleIds of this.#bundleOwners.values()) {
      if (bundleIds.has(bundleId)) {
        references += 1;
      }
    }
    return references;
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

  async synchronizeBundleOwner(ownerId: string, bundleIds: readonly string[]): Promise<boolean> {
    if (ownerId.length === 0) {
      throw new TypeError('Asset bundle owner ID cannot be empty.');
    }

    const revision = (this.#bundleOwnerRevisions.get(ownerId) ?? 0) + 1;
    const desiredBundleIds = new Set(bundleIds);
    this.#bundleOwnerRevisions.set(ownerId, revision);
    this.#pendingBundleOwners.set(ownerId, desiredBundleIds);

    try {
      await this.ensureBundles([...desiredBundleIds]);
    } catch (error: unknown) {
      if (this.#bundleOwnerRevisions.get(ownerId) === revision) {
        this.#pendingBundleOwners.delete(ownerId);
      }
      this.pruneUnownedBundles();
      throw error;
    }

    if (this.#bundleOwnerRevisions.get(ownerId) !== revision) {
      this.pruneUnownedBundles();
      return false;
    }

    this.#pendingBundleOwners.delete(ownerId);
    this.#setBundleOwner(ownerId, desiredBundleIds);
    return true;
  }

  updateBundleOwner(ownerId: string, bundleIds: readonly string[]): void {
    if (ownerId.length === 0) {
      throw new TypeError('Asset bundle owner ID cannot be empty.');
    }

    this.#bundleOwnerRevisions.set(ownerId, (this.#bundleOwnerRevisions.get(ownerId) ?? 0) + 1);
    this.#pendingBundleOwners.delete(ownerId);
    this.#setBundleOwner(ownerId, new Set(bundleIds));
  }

  #setBundleOwner(ownerId: string, nextBundleIds: ReadonlySet<string>): void {
    if (nextBundleIds.size === 0) {
      this.#bundleOwners.delete(ownerId);
    } else {
      this.#bundleOwners.set(ownerId, nextBundleIds);
    }
    this.pruneUnownedBundles();
  }

  releaseBundleOwner(ownerId: string): void {
    this.#bundleOwnerRevisions.set(ownerId, (this.#bundleOwnerRevisions.get(ownerId) ?? 0) + 1);
    this.#pendingBundleOwners.delete(ownerId);
    this.#bundleOwners.delete(ownerId);
    this.pruneUnownedBundles();
  }

  pruneUnownedBundles(): void {
    for (const [bundleId, resolved] of this.#bundles) {
      const pending = [...this.#pendingBundleOwners.values()].some((bundleIds) =>
        bundleIds.has(bundleId),
      );
      if (this.getBundleReferenceCount(bundleId) > 0 || pending) {
        continue;
      }
      this.#bundles.delete(bundleId);
      for (const manifest of resolved.manifests) {
        this.#assets.delete(manifest.assetId);
      }
    }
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
