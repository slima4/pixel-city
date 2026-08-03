import type { LoadedWorldIndex, WorldChunk, WorldChunkDescriptor } from './contracts.js';
import { ContentLoadError } from './errors.js';
import { validateWorldChunk, validateWorldIndex } from './validation.js';

export interface WorldRepository {
  loadWorld(url: URL): Promise<LoadedWorldIndex>;
  loadChunk(
    world: Readonly<LoadedWorldIndex>,
    descriptor: Readonly<WorldChunkDescriptor>,
  ): Promise<WorldChunk>;
}

export class HttpWorldRepository implements WorldRepository {
  readonly #fetch: typeof fetch;

  constructor(fetchImplementation: typeof fetch = globalThis.fetch) {
    this.#fetch = (input, init) => fetchImplementation(input, init);
  }

  async loadWorld(url: URL): Promise<LoadedWorldIndex> {
    const document = await this.#loadJson(url);
    return { url, index: validateWorldIndex(document, url.href) };
  }

  async loadChunk(
    world: Readonly<LoadedWorldIndex>,
    descriptor: Readonly<WorldChunkDescriptor>,
  ): Promise<WorldChunk> {
    const url = new URL(descriptor.source, world.url);
    const document = await this.#loadJson(url);
    return validateWorldChunk(document, url.href, world.index, descriptor);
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
