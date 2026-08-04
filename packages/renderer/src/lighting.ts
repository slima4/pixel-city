import type { Point2D, WorldPoint } from '@pixel-city/domain';

import type {
  GrayboxDynamicLight,
  GrayboxFootprintCell,
  GrayboxLightingState,
} from './graybox-contracts.js';

export const MAX_VISIBLE_LIGHTS = 32;
export const MAX_SHADOW_CASTING_LIGHTS = 8;

/**
 * Height-map normalization: world heights (in elevation steps) are encoded
 * into the red channel of the height and shadow-ceiling textures as
 * `steps / MAX_LIGHTING_HEIGHT_STEPS`.
 */
export const MAX_LIGHTING_HEIGHT_STEPS = 32;

/** Encodes a world height in elevation steps as a red-channel color. */
export function encodeHeightColor(heightSteps: number): number {
  const normalized = Math.min(1, Math.max(0, heightSteps / MAX_LIGHTING_HEIGHT_STEPS));
  return Math.round(normalized * 255) << 16;
}

/**
 * Surface orientation tags for the height map's blue channel. Walls receive a
 * cast shadow only when they face the light; the camera-visible wall of a
 * building whose shadow arrives from behind must stay untouched.
 */
export type LightingSurfaceFace = 'flat' | 'wallX' | 'wallY';

const faceChannel: Readonly<Record<LightingSurfaceFace, number>> = {
  flat: 0x00,
  wallX: 0x80,
  wallY: 0xff,
};

/**
 * Encodes a visible surface for the height map: world height in red, an
 * owner tag in green, and the face orientation in blue. The shadow shader
 * skips pixels whose owner matches the shadow's caster (replacing per-caster
 * inverse masks) and skips walls that face away from the light. Owner tags
 * cycle through 1-254 (0 is reserved for ground), so scenes beyond 254
 * visible casters may rarely alias two owners.
 */
export function encodeSurfaceColor(
  heightSteps: number,
  ownerId: number,
  face: LightingSurfaceFace,
): number {
  return encodeHeightColor(heightSteps) | ((ownerId & 0xff) << 8) | faceChannel[face];
}

/**
 * Encodes a shadow-ceiling slice: ceiling height in red, the caster's owner
 * tag in green, and the shadow's ground-plane travel-direction sign bits in
 * blue (bit 0: x positive, bit 1: y positive), quantized to 0, 1/3, 2/3, 1.
 */
export function encodeCeilingColor(
  heightSteps: number,
  ownerId: number,
  directionX: number,
  directionY: number,
): number {
  const directionBits = (directionX > 0 ? 1 : 0) | (directionY > 0 ? 2 : 0);
  return (
    encodeHeightColor(heightSteps) | ((ownerId & 0xff) << 8) | Math.round((directionBits * 255) / 3)
  );
}

/**
 * How strongly emissive surfaces (lit windows) glow for a given ambient
 * brightness: fully on at night ambient (~0.25 and below), fully off in
 * daylight (~0.6 and above), linear through dusk and dawn between.
 */
export function emissiveDayNightFactor(ambientIntensity: number): number {
  const daylight = 0.4;
  const night = 0.24;
  return Math.min(1, Math.max(0, (daylight - ambientIntensity) / (daylight - night)));
}

const colorPattern = /^#[0-9a-fA-F]{6}$/;

function isFinitePoint(point: Readonly<WorldPoint>): boolean {
  return Number.isFinite(point.x) && Number.isFinite(point.y) && Number.isFinite(point.z);
}

export function validateLightingState(state: Readonly<GrayboxLightingState>): void {
  const issues: string[] = [];
  if (!colorPattern.test(state.ambient.color)) {
    issues.push('ambient color must be a six-digit hex color');
  }
  if (
    !Number.isFinite(state.ambient.intensity) ||
    state.ambient.intensity < 0 ||
    state.ambient.intensity > 1
  ) {
    issues.push('ambient intensity must be between 0 and 1');
  }
  if (
    !Number.isInteger(state.quantizationBands) ||
    state.quantizationBands < 2 ||
    state.quantizationBands > 12
  ) {
    issues.push('quantization bands must be an integer from 2 through 12');
  }
  if (state.lights.length > MAX_VISIBLE_LIGHTS) {
    issues.push(`lighting state exceeds ${MAX_VISIBLE_LIGHTS} lights`);
  }
  if (state.lights.filter(({ castsShadows }) => castsShadows).length > MAX_SHADOW_CASTING_LIGHTS) {
    issues.push(`lighting state exceeds ${MAX_SHADOW_CASTING_LIGHTS} shadow-casting lights`);
  }

  const ids = new Set<string>();
  for (const light of state.lights) {
    if (ids.has(light.id)) {
      issues.push(`duplicate light ID ${light.id}`);
    }
    ids.add(light.id);
    if (!isFinitePoint(light.position)) {
      issues.push(`light ${light.id} has a non-finite position`);
    }
    if (!colorPattern.test(light.color)) {
      issues.push(`light ${light.id} color must be a six-digit hex color`);
    }
    if (!Number.isFinite(light.intensity) || light.intensity < 0 || light.intensity > 1) {
      issues.push(`light ${light.id} intensity must be between 0 and 1`);
    }
    if (
      light.kind !== 'directional' &&
      (!Number.isFinite(light.radiusCells) || light.radiusCells <= 0 || light.radiusCells > 64)
    ) {
      issues.push(`light ${light.id} radius must be greater than 0 and at most 64 cells`);
    }
    if (light.kind === 'directional') {
      if (
        light.direction === undefined ||
        !Number.isFinite(light.direction.x) ||
        !Number.isFinite(light.direction.y) ||
        Math.hypot(light.direction.x, light.direction.y) === 0
      ) {
        issues.push(`directional light ${light.id} requires a finite non-zero direction`);
      }
      if (
        light.elevationDegrees !== undefined &&
        (!Number.isFinite(light.elevationDegrees) ||
          light.elevationDegrees < 1 ||
          light.elevationDegrees > 90)
      ) {
        issues.push(`directional light ${light.id} elevation must be between 1 and 90 degrees`);
      }
    }
    if (light.kind === 'spot') {
      if (
        light.direction === undefined ||
        !Number.isFinite(light.direction.x) ||
        !Number.isFinite(light.direction.y) ||
        Math.hypot(light.direction.x, light.direction.y) === 0
      ) {
        issues.push(`spot light ${light.id} requires a finite non-zero direction`);
      }
      if (
        light.coneAngleDegrees === undefined ||
        !Number.isFinite(light.coneAngleDegrees) ||
        light.coneAngleDegrees < 10 ||
        light.coneAngleDegrees > 170
      ) {
        issues.push(`spot light ${light.id} cone angle must be between 10 and 170 degrees`);
      }
    }
  }

  if (issues.length > 0) {
    throw new RangeError(`Invalid lighting state: ${issues.join('; ')}.`);
  }
}

export function lightWorldPolygon(
  light: Readonly<GrayboxDynamicLight>,
  radiusCells = light.radiusCells,
  segments = 16,
): readonly WorldPoint[] {
  if (light.kind === 'directional') {
    // A directional light covers the whole world; it has no influence polygon.
    return [];
  }
  // The polygon is the patch of ground the light reaches, so it stays on the
  // ground plane below the light. Building it at the light's own elevation
  // would project it up the screen by one tile per elevation step, sliding
  // the glow off the spot it is meant to light.
  const groundZ = 0;
  if (light.kind === 'spot') {
    const direction = light.direction ?? { x: 1, y: 0 };
    const centerAngle = Math.atan2(direction.y, direction.x);
    const halfCone = (((light.coneAngleDegrees ?? 60) / 2) * Math.PI) / 180;
    const arc = Array.from({ length: segments + 1 }, (_, index) => {
      const angle = centerAngle - halfCone + (index / segments) * halfCone * 2;
      return {
        x: light.position.x + Math.cos(angle) * radiusCells,
        y: light.position.y + Math.sin(angle) * radiusCells,
        z: groundZ,
      };
    });
    return [{ x: light.position.x, y: light.position.y, z: groundZ }, ...arc];
  }

  return Array.from({ length: segments }, (_, index) => {
    const angle = (index / segments) * Math.PI * 2;
    return {
      x: light.position.x + Math.cos(angle) * radiusCells,
      y: light.position.y + Math.sin(angle) * radiusCells,
      z: groundZ,
    };
  });
}

export interface ShadowProjection {
  /** World-space footprint centroid on the ground plane. */
  readonly center: Point2D;
  readonly directionX: number;
  readonly directionY: number;
  readonly lengthCells: number;
}

export function shadowProjection(
  origin: Readonly<WorldPoint>,
  footprint: readonly GrayboxFootprintCell[],
  shadowHeightSteps: number,
  light: Readonly<GrayboxDynamicLight>,
): ShadowProjection {
  const center = footprint.reduce(
    (total, cell) => ({ x: total.x + cell.x + 0.5, y: total.y + cell.y + 0.5 }),
    { x: 0, y: 0 },
  );
  center.x = origin.x + center.x / footprint.length;
  center.y = origin.y + center.y / footprint.length;

  if (light.kind === 'directional') {
    // Parallel rays: same direction for every caster, length driven by the
    // sun's altitude (long at the horizon, short overhead), clamped so dawn
    // shadows stay bounded and noon shadows never vanish entirely.
    const direction = light.direction ?? { x: Math.SQRT1_2, y: Math.SQRT1_2 };
    const magnitude = Math.hypot(direction.x, direction.y) || 1;
    const elevationRadians = ((light.elevationDegrees ?? 45) * Math.PI) / 180;
    const cotangent = Math.cos(elevationRadians) / Math.max(Math.sin(elevationRadians), 1e-3);
    return {
      center,
      directionX: direction.x / magnitude,
      directionY: direction.y / magnitude,
      lengthCells: Math.min(
        shadowHeightSteps * 1.6,
        Math.max(0.4, shadowHeightSteps * 0.5 * cotangent),
      ),
    };
  }

  const deltaX = center.x - light.position.x;
  const deltaY = center.y - light.position.y;
  const distance = Math.hypot(deltaX, deltaY);
  return {
    center,
    directionX: distance === 0 ? Math.SQRT1_2 : deltaX / distance,
    directionY: distance === 0 ? Math.SQRT1_2 : deltaY / distance,
    lengthCells: Math.min(light.radiusCells * 0.75, shadowHeightSteps * 0.8),
  };
}

/**
 * Footprint corner points swept along a shadow direction between two
 * distances, in world space. The convex hull of the result is the shadow
 * slab covering that distance range.
 */
export function shadowSlicePoints(
  origin: Readonly<WorldPoint>,
  footprint: readonly GrayboxFootprintCell[],
  directionX: number,
  directionY: number,
  fromCells: number,
  toCells: number,
): readonly WorldPoint[] {
  return footprint.flatMap((cell) => {
    const x = origin.x + cell.x;
    const y = origin.y + cell.y;
    const base = [
      { x, y, z: origin.z },
      { x: x + 1, y, z: origin.z },
      { x: x + 1, y: y + 1, z: origin.z },
      { x, y: y + 1, z: origin.z },
    ];
    return base.flatMap((point) => [
      { x: point.x + directionX * fromCells, y: point.y + directionY * fromCells, z: point.z },
      { x: point.x + directionX * toCells, y: point.y + directionY * toCells, z: point.z },
    ]);
  });
}

export function shadowWorldPoints(
  origin: Readonly<WorldPoint>,
  footprint: readonly GrayboxFootprintCell[],
  shadowHeightSteps: number,
  light: Readonly<GrayboxDynamicLight>,
): readonly WorldPoint[] {
  const {
    directionX,
    directionY,
    lengthCells: length,
  } = shadowProjection(origin, footprint, shadowHeightSteps, light);
  return shadowSlicePoints(origin, footprint, directionX, directionY, 0, length);
}

function cross(
  origin: Readonly<Point2D>,
  left: Readonly<Point2D>,
  right: Readonly<Point2D>,
): number {
  return (left.x - origin.x) * (right.y - origin.y) - (left.y - origin.y) * (right.x - origin.x);
}

export function convexHull(points: readonly Point2D[]): readonly Point2D[] {
  if (points.length <= 2) {
    return points;
  }
  const sorted = points.toSorted((left, right) => left.x - right.x || left.y - right.y);
  const lower: Point2D[] = [];
  for (const point of sorted) {
    while (lower.length >= 2 && cross(lower.at(-2) ?? point, lower.at(-1) ?? point, point) <= 0) {
      lower.pop();
    }
    lower.push(point);
  }
  const upper: Point2D[] = [];
  for (const point of sorted.toReversed()) {
    while (upper.length >= 2 && cross(upper.at(-2) ?? point, upper.at(-1) ?? point, point) <= 0) {
      upper.pop();
    }
    upper.push(point);
  }
  lower.pop();
  upper.pop();
  return [...lower, ...upper];
}
