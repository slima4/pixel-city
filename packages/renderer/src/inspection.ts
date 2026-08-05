import { footprintCentroid } from './footprint.js';
import type {
  GrayboxAmbientLight,
  GrayboxDynamicLight,
  GrayboxPlacement,
} from './graybox-contracts.js';
import type { OccluderStamp } from './shadow-masses.js';

/** How one active light relates to a placement. */
export interface GrayboxLightInfluence {
  readonly light: GrayboxDynamicLight;
  /** Plan distance from the footprint centre; directional lights have none. */
  readonly distanceCells?: number;
  /** Spot only: whether the placement stands inside the cone's arc. */
  readonly withinCone?: boolean;
  /** Whether the light can put any light on this placement. */
  readonly reaches: boolean;
}

/**
 * Everything the renderer knows about one placement at the moment it is
 * inspected: the placement as the scene carries it, the occluder patches it
 * stamps, and how the frame's active lights relate to it.
 */
export interface GrayboxPlacementInspection {
  readonly placement: GrayboxPlacement;
  /** Whether the placement survived culling for the current frame. */
  readonly visibleOnScreen: boolean;
  /** Occluder patches the placement stamps into the field. */
  readonly occluderStamps: readonly OccluderStamp[];
  /** How many of those patches land inside the current field. */
  readonly stampsInField: number;
  readonly ambient: GrayboxAmbientLight;
  /** How strongly its emissive mask burns at the current ambient. */
  readonly emissiveFactor: number;
  /** Every active light, nearest first, with whether it reaches. */
  readonly lights: readonly GrayboxLightInfluence[];
}

/**
 * Relates every light to the placement, nearest first — the runtime side the
 * inspector shows beside the authored manifest. Directional lights reach
 * everything; a point or spot reaches within its radius, and a spot also
 * reports whether the placement stands inside its cone.
 */
export function placementLightInfluences(
  placement: Readonly<GrayboxPlacement>,
  lights: readonly Readonly<GrayboxDynamicLight>[],
): readonly GrayboxLightInfluence[] {
  const centroid = footprintCentroid(placement);
  return lights
    .map((light): GrayboxLightInfluence => {
      if (light.kind === 'directional') {
        return { light, reaches: true };
      }
      const distanceCells = Math.hypot(
        light.position.x - centroid.x,
        light.position.y - centroid.y,
      );
      const withinRadius = distanceCells <= light.radiusCells;
      if (light.kind !== 'spot') {
        return { light, distanceCells, reaches: withinRadius };
      }
      const direction = light.direction ?? { x: 1, y: 0 };
      const magnitude = Math.hypot(direction.x, direction.y) || 1;
      const cosHalfCone = Math.cos((((light.coneAngleDegrees ?? 60) / 2) * Math.PI) / 180);
      // A placement standing on the light's own cell is inside any cone.
      const aim =
        distanceCells < 0.0001
          ? 1
          : ((centroid.x - light.position.x) * direction.x +
              (centroid.y - light.position.y) * direction.y) /
            (magnitude * distanceCells);
      const withinCone = aim >= cosHalfCone;
      return { light, distanceCells, withinCone, reaches: withinRadius && withinCone };
    })
    .toSorted((left, right) => (left.distanceCells ?? -1) - (right.distanceCells ?? -1));
}
