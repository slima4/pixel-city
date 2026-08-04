import type { WorldPoint } from '@pixel-city/domain';

import type { GrayboxDynamicLight, GrayboxLightingState } from './graybox-contracts.js';

export const MAX_VISIBLE_LIGHTS = 32;
export const MAX_SHADOW_CASTING_LIGHTS = 8;

/**
 * Height-map normalization: world heights (in elevation steps) are encoded
 * into the red channel of the height and shadow-ceiling textures as
 * `steps / MAX_LIGHTING_HEIGHT_STEPS`.
 */
export const MAX_LIGHTING_HEIGHT_STEPS = 64;

/** Encodes a world height in elevation steps as a red-channel color. */
export function encodeHeightColor(heightSteps: number): number {
  const normalized = Math.min(1, Math.max(0, heightSteps / MAX_LIGHTING_HEIGHT_STEPS));
  return Math.round(normalized * 255) << 16;
}

/** Surface orientation tags for the height map's blue channel. */
export type LightingSurfaceFace = 'flat' | 'wallX' | 'wallY';

/**
 * Encodes a visible surface for the height map: world height in red and the
 * face orientation in blue, which is what the light filter needs to unproject
 * the pixel and shade its wall.
 */
export function encodeSurfaceColor(heightSteps: number, face: LightingSurfaceFace): number {
  const height = Math.round(
    Math.min(1, Math.max(0, heightSteps / MAX_LIGHTING_HEIGHT_STEPS)) * 255,
  );
  const faceChannel = face === 'flat' ? 0x00 : face === 'wallX' ? 0x80 : 0xff;
  return (height << 16) | faceChannel;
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
