import type { WorldPoint } from '@pixel-city/domain';

import type { GrayboxDynamicLight, GrayboxPlacement } from './graybox-contracts.js';
import { MAX_SHADOW_CASTING_LIGHTS, MAX_VISIBLE_LIGHTS } from './lighting.js';

/**
 * Turns the emitters of the placements on screen into world lights.
 *
 * An emitter is authored on the asset, so a lamp lights the street wherever a
 * chunk puts it, with nothing to assemble per frame and nothing to keep in step
 * when it moves. Placements arrive already culled, so a lamp two districts away
 * costs nothing.
 *
 * Emitters below the ambient threshold they declare stay dark, which is what
 * makes a street come on at dusk without a switch anyone has to remember.
 */
export function emitterLights(
  placements: readonly Readonly<GrayboxPlacement>[],
  ambientIntensity: number,
): readonly GrayboxDynamicLight[] {
  const lights: GrayboxDynamicLight[] = [];
  for (const placement of placements) {
    for (const emitter of placement.lighting?.emitters ?? []) {
      if (
        emitter.activeBelowAmbient !== undefined &&
        ambientIntensity >= emitter.activeBelowAmbient
      ) {
        continue;
      }
      lights.push({
        id: `${placement.id}:${emitter.id}`,
        kind: emitter.kind,
        position: {
          x: placement.position.x + emitter.offset.x,
          y: placement.position.y + emitter.offset.y,
          z: placement.position.z + emitter.offset.z,
        },
        color: emitter.color,
        intensity: emitter.intensity,
        radiusCells: emitter.radiusCells,
        castsShadows: emitter.castsShadows ?? false,
        ...(emitter.direction === undefined ? {} : { direction: { ...emitter.direction } }),
        ...(emitter.coneAngleDegrees === undefined
          ? {}
          : { coneAngleDegrees: emitter.coneAngleDegrees }),
      });
    }
  }
  return lights;
}

/**
 * Fits the scene's lights inside the accepted limits, nearest to the camera
 * first.
 *
 * Snapshot lights — the sun, the cursor, anything a simulation owns — are kept
 * whole: they are already validated against the same limits, and dropping the
 * sun to make room for a lamp would be the wrong trade every time. Emitters
 * fill what is left.
 *
 * A lamp past the shadow limit still lights; it just stops casting. Dropping it
 * outright would make a street darken as the camera pans, which reads as a bug,
 * while a missing shadow reads as distance.
 */
export function withinLightBudget(
  snapshot: readonly Readonly<GrayboxDynamicLight>[],
  emitters: readonly Readonly<GrayboxDynamicLight>[],
  cameraTarget: Readonly<WorldPoint>,
): readonly GrayboxDynamicLight[] {
  const lights: GrayboxDynamicLight[] = snapshot.map((light) => ({ ...light }));
  let shadowCasters = lights.filter(({ castsShadows }) => castsShadows).length;

  const nearest = [...emitters].sort(
    (left, right) =>
      Math.hypot(left.position.x - cameraTarget.x, left.position.y - cameraTarget.y) -
      Math.hypot(right.position.x - cameraTarget.x, right.position.y - cameraTarget.y),
  );

  for (const light of nearest) {
    if (lights.length >= MAX_VISIBLE_LIGHTS) {
      break;
    }
    const castsShadows = light.castsShadows && shadowCasters < MAX_SHADOW_CASTING_LIGHTS;
    if (castsShadows) {
      shadowCasters += 1;
    }
    lights.push({ ...light, castsShadows });
  }

  return lights;
}
