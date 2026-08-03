import type {
  LoadedWorldIndex,
  WorldChunk,
  WorldChunkDescriptor,
  WorldRepository,
} from '@pixel-city/content';
import type { WorldBounds } from '@pixel-city/domain';

export interface ChunkLoadFailure {
  readonly key: string;
  readonly error: Error;
}

export interface VisibleChunk {
  readonly descriptor: WorldChunkDescriptor;
  readonly chunk: WorldChunk;
}

export interface VisibleChunkSnapshot {
  readonly loaded: readonly VisibleChunk[];
  readonly loadingKeys: readonly string[];
  readonly failures: readonly ChunkLoadFailure[];
}

export type VisibleChunkListener = (snapshot: Readonly<VisibleChunkSnapshot>) => void;

function chunkKey(coordinate: Readonly<{ x: number; y: number }>): string {
  return `${coordinate.x},${coordinate.y}`;
}

function normalizeError(error: unknown): Error {
  return error instanceof Error ? error : new Error(String(error));
}

export class VisibleChunkRuntime {
  readonly #repository: WorldRepository;
  readonly #world: Readonly<LoadedWorldIndex>;
  readonly #preloadMarginCells: number;
  readonly #descriptors = new Map<string, WorldChunkDescriptor>();
  readonly #desiredKeys = new Set<string>();
  readonly #loaded = new Map<string, VisibleChunk>();
  readonly #inFlight = new Map<string, Promise<void>>();
  readonly #failures = new Map<string, Error>();
  readonly #listeners = new Set<VisibleChunkListener>();

  constructor(
    repository: WorldRepository,
    world: Readonly<LoadedWorldIndex>,
    preloadMarginCells = 4,
  ) {
    if (!Number.isInteger(preloadMarginCells) || preloadMarginCells < 0) {
      throw new RangeError('preloadMarginCells must be a non-negative integer.');
    }

    this.#repository = repository;
    this.#world = world;
    this.#preloadMarginCells = preloadMarginCells;

    for (const descriptor of world.index.chunks) {
      this.#descriptors.set(chunkKey(descriptor), descriptor);
    }
  }

  get snapshot(): VisibleChunkSnapshot {
    return {
      loaded: [...this.#loaded.values()].sort(
        (left, right) =>
          left.descriptor.x - right.descriptor.x || left.descriptor.y - right.descriptor.y,
      ),
      loadingKeys: [...this.#inFlight.keys()].sort(),
      failures: [...this.#failures.entries()]
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([key, error]) => ({ key, error })),
    };
  }

  subscribe(listener: VisibleChunkListener): () => void {
    this.#listeners.add(listener);
    listener(this.snapshot);
    return () => this.#listeners.delete(listener);
  }

  async synchronize(bounds: Readonly<WorldBounds>): Promise<void> {
    const descriptors = this.#descriptorsWithin(bounds);
    const nextDesiredKeys = new Set(descriptors.map(chunkKey));

    this.#desiredKeys.clear();
    for (const key of nextDesiredKeys) {
      this.#desiredKeys.add(key);
    }

    let unloaded = false;
    for (const key of this.#loaded.keys()) {
      if (!nextDesiredKeys.has(key)) {
        this.#loaded.delete(key);
        unloaded = true;
      }
    }
    for (const key of this.#failures.keys()) {
      if (!nextDesiredKeys.has(key)) {
        this.#failures.delete(key);
        unloaded = true;
      }
    }

    if (unloaded) {
      this.#emit();
    }

    await Promise.all(descriptors.map((descriptor) => this.#ensureLoaded(descriptor)));
  }

  #descriptorsWithin(bounds: Readonly<WorldBounds>): readonly WorldChunkDescriptor[] {
    const chunkSize = this.#world.index.chunkSizeCells;
    const minimumChunkX = Math.floor((bounds.minimumX - this.#preloadMarginCells) / chunkSize);
    const minimumChunkY = Math.floor((bounds.minimumY - this.#preloadMarginCells) / chunkSize);
    const maximumChunkX = Math.floor((bounds.maximumX + this.#preloadMarginCells) / chunkSize);
    const maximumChunkY = Math.floor((bounds.maximumY + this.#preloadMarginCells) / chunkSize);
    const descriptors: WorldChunkDescriptor[] = [];

    for (let x = minimumChunkX; x <= maximumChunkX; x += 1) {
      for (let y = minimumChunkY; y <= maximumChunkY; y += 1) {
        const descriptor = this.#descriptors.get(chunkKey({ x, y }));
        if (descriptor !== undefined) {
          descriptors.push(descriptor);
        }
      }
    }

    return descriptors;
  }

  #ensureLoaded(descriptor: Readonly<WorldChunkDescriptor>): Promise<void> {
    const key = chunkKey(descriptor);

    if (this.#loaded.has(key)) {
      return Promise.resolve();
    }

    const existing = this.#inFlight.get(key);
    if (existing !== undefined) {
      return existing;
    }

    const task = this.#repository
      .loadChunk(this.#world, descriptor)
      .then((chunk) => {
        if (this.#desiredKeys.has(key)) {
          this.#loaded.set(key, { descriptor, chunk });
          this.#failures.delete(key);
        }
      })
      .catch((error: unknown) => {
        if (this.#desiredKeys.has(key)) {
          this.#failures.set(key, normalizeError(error));
        }
      })
      .finally(() => {
        this.#inFlight.delete(key);
        this.#emit();
      });

    this.#inFlight.set(key, task);
    this.#emit();
    return task;
  }

  #emit(): void {
    const snapshot = this.snapshot;
    for (const listener of this.#listeners) {
      listener(snapshot);
    }
  }
}
