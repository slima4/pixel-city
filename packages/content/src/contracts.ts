export type Orientation = 'ne' | 'se' | 'sw' | 'nw';

export type RenderLayer =
  | 'ground'
  | 'ground_detail'
  | 'infrastructure'
  | 'ground_prop'
  | 'structure'
  | 'vehicle'
  | 'actor'
  | 'overhead'
  | 'effect'
  | 'annotation';

export interface WorldPosition {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface WorldChunkDescriptor {
  readonly x: number;
  readonly y: number;
  readonly source: string;
  readonly bundleIds: readonly string[];
}

export interface WorldIndex {
  readonly schemaVersion: 1;
  readonly worldId: string;
  readonly projection: {
    readonly kind: 'isometric-2to1';
    readonly tileWidthPixels: number;
    readonly tileHeightPixels: number;
    readonly elevationStepPixels: number;
  };
  readonly chunkSizeCells: number;
  readonly initialView: {
    readonly position: WorldPosition;
    readonly zoom: number;
  };
  readonly chunks: readonly WorldChunkDescriptor[];
}

export interface WorldPlacement {
  readonly id: string;
  readonly assetId: string;
  readonly position: WorldPosition;
  readonly orientation: Orientation;
  readonly variant?: string;
  readonly renderLayerOverride?: RenderLayer;
  readonly sortBias?: number;
  readonly tags?: readonly string[];
}

export interface WorldChunk {
  readonly schemaVersion: 1;
  readonly worldId: string;
  readonly chunk: {
    readonly x: number;
    readonly y: number;
  };
  readonly placements: readonly WorldPlacement[];
}

export interface LoadedWorldIndex {
  readonly url: URL;
  readonly index: WorldIndex;
}
