import type {
  AssetBundleDescriptor,
  LoadedAssetCatalog,
  ResolvedAssetBundle,
} from './contracts.js';
import { ContentLoadError } from './errors.js';
import {
  validateAssetBundle,
  validateAssetCatalog,
  validateAssetManifest,
  validateResolvedAssetBundle,
  validateTextureAtlas,
} from './validation.js';

export interface AssetRepository {
  loadCatalog(url: URL): Promise<LoadedAssetCatalog>;
  loadBundle(
    catalog: Readonly<LoadedAssetCatalog>,
    descriptor: Readonly<AssetBundleDescriptor>,
  ): Promise<ResolvedAssetBundle>;
}

export class HttpAssetRepository implements AssetRepository {
  readonly #fetch: typeof fetch;

  constructor(fetchImplementation: typeof fetch = globalThis.fetch) {
    this.#fetch = (input, init) => fetchImplementation(input, init);
  }

  async loadCatalog(url: URL): Promise<LoadedAssetCatalog> {
    const document = await this.#loadJson(url);
    return { url, catalog: validateAssetCatalog(document, url.href) };
  }

  async loadBundle(
    catalog: Readonly<LoadedAssetCatalog>,
    descriptor: Readonly<AssetBundleDescriptor>,
  ): Promise<ResolvedAssetBundle> {
    const url = new URL(descriptor.source, catalog.url);
    const bundle = validateAssetBundle(await this.#loadJson(url), url.href, descriptor);
    const [manifests, atlases] = await Promise.all([
      Promise.all(
        bundle.manifestSources.map(async (source) => {
          const manifestUrl = new URL(source, url);
          return validateAssetManifest(await this.#loadJson(manifestUrl), manifestUrl.href);
        }),
      ),
      Promise.all(
        bundle.atlasSources.map(async (source) => {
          const atlasUrl = new URL(source, url);
          return validateTextureAtlas(await this.#loadJson(atlasUrl), atlasUrl.href);
        }),
      ),
    ]);

    validateResolvedAssetBundle(bundle, manifests, atlases, url.href);
    return { url, bundle, manifests, atlases };
  }

  async #loadJson(url: URL): Promise<unknown> {
    let response: Response;

    try {
      response = await this.#fetch(url);
    } catch (error: unknown) {
      throw new ContentLoadError(`Unable to load ${url.href}.`, url.href, { cause: error });
    }

    if (!response.ok) {
      throw new ContentLoadError(`Unable to load ${url.href}: HTTP ${response.status}.`, url.href);
    }

    try {
      return (await response.json()) as unknown;
    } catch (error: unknown) {
      throw new ContentLoadError(`Invalid JSON at ${url.href}.`, url.href, { cause: error });
    }
  }
}
