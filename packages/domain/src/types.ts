export interface Point2D {
  readonly x: number;
  readonly y: number;
}

export interface WorldPoint extends Point2D {
  readonly z: number;
}

export interface ViewportSize {
  readonly width: number;
  readonly height: number;
}

export interface ProjectionConfig {
  readonly tileWidthPixels: number;
  readonly tileHeightPixels: number;
  readonly elevationStepPixels: number;
}

export interface CameraState {
  readonly target: WorldPoint;
  readonly zoom: number;
}

export interface CameraConstraints {
  readonly minZoom: number;
  readonly maxZoom: number;
}

export interface WorldBounds {
  readonly minimumX: number;
  readonly minimumY: number;
  readonly maximumX: number;
  readonly maximumY: number;
}
