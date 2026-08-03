/**
 * Pure day/night cycle model: samples sun placement and ambient mood for a
 * time of day. The sun rises in the east (azimuth 0°), passes overhead at
 * noon, and sets in the west (azimuth 180°); outside daylight hours the sun
 * is below the horizon and only the ambient night base remains.
 */

export const DAY_CYCLE_SUNRISE_HOUR = 6;
export const DAY_CYCLE_SUNSET_HOUR = 18;

export interface DayCycleSample {
  readonly timeHours: number;
  readonly sunAboveHorizon: boolean;
  readonly sunAzimuthDegrees: number;
  /** Sun altitude above the horizon for a directional light, 0-60 degrees. */
  readonly sunElevationDegrees: number;
  readonly sunIntensity: number;
  readonly sunColor: string;
  readonly ambientColor: string;
  readonly ambientIntensity: number;
}

interface AmbientKeyframe {
  readonly hour: number;
  readonly color: string;
  readonly intensity: number;
}

// Keyframes wrap around midnight; hours must stay ascending. Daytime ambient
// plus peak sun intensity stays at ~1.0 so the light map never clips —
// clipped light hides face shading and flattens shadow contrast.
const ambientKeyframes: readonly AmbientKeyframe[] = [
  { hour: 5, color: '#263451', intensity: 0.22 },
  { hour: 6.5, color: '#f0b183', intensity: 0.32 },
  { hour: 9, color: '#fff0cf', intensity: 0.4 },
  { hour: 15, color: '#fff0cf', intensity: 0.4 },
  { hour: 17.5, color: '#d98262', intensity: 0.36 },
  { hour: 19, color: '#263451', intensity: 0.22 },
];

const SUN_HORIZON_COLOR = '#ff9566';
const SUN_NOON_COLOR = '#ffe9b8';
const SUN_NOON_ELEVATION_DEGREES = 60;
const SUN_PEAK_INTENSITY = 0.6;

function hexChannel(color: string, index: number): number {
  return Number.parseInt(color.slice(1 + index * 2, 3 + index * 2), 16);
}

function mixHexColors(from: string, to: string, ratio: number): string {
  const mixed = [0, 1, 2].map((index) => {
    const channel = Math.round(
      hexChannel(from, index) + (hexChannel(to, index) - hexChannel(from, index)) * ratio,
    );
    return Math.min(255, Math.max(0, channel)).toString(16).padStart(2, '0');
  });
  return `#${mixed.join('')}`;
}

function wrapHours(timeHours: number): number {
  const wrapped = timeHours % 24;
  return wrapped < 0 ? wrapped + 24 : wrapped;
}

function ambientAt(timeHours: number): { color: string; intensity: number } {
  const first = ambientKeyframes[0];
  const last = ambientKeyframes[ambientKeyframes.length - 1];
  if (first === undefined || last === undefined) {
    return { color: '#ffffff', intensity: 1 };
  }
  // Before the first or after the last keyframe the cycle crosses midnight,
  // so interpolate across the wrap from the last keyframe back to the first.
  if (timeHours <= first.hour || timeHours >= last.hour) {
    const span = first.hour + 24 - last.hour;
    const elapsed = timeHours >= last.hour ? timeHours - last.hour : timeHours + 24 - last.hour;
    const ratio = span === 0 ? 0 : elapsed / span;
    return {
      color: mixHexColors(last.color, first.color, ratio),
      intensity: last.intensity + (first.intensity - last.intensity) * ratio,
    };
  }
  for (let index = 1; index < ambientKeyframes.length; index += 1) {
    const previous = ambientKeyframes[index - 1];
    const next = ambientKeyframes[index];
    if (previous === undefined || next === undefined || timeHours > next.hour) {
      continue;
    }
    const ratio = (timeHours - previous.hour) / (next.hour - previous.hour);
    return {
      color: mixHexColors(previous.color, next.color, ratio),
      intensity: previous.intensity + (next.intensity - previous.intensity) * ratio,
    };
  }
  return { color: last.color, intensity: last.intensity };
}

export function sampleDayCycle(timeHours: number): DayCycleSample {
  if (!Number.isFinite(timeHours)) {
    throw new RangeError('Day cycle time must be a finite number of hours.');
  }
  const time = wrapHours(timeHours);
  const ambient = ambientAt(time);
  const dayRatio =
    (time - DAY_CYCLE_SUNRISE_HOUR) / (DAY_CYCLE_SUNSET_HOUR - DAY_CYCLE_SUNRISE_HOUR);
  const arc = Math.sin(Math.max(0, Math.min(1, dayRatio)) * Math.PI);
  const sunAboveHorizon = dayRatio > 0 && dayRatio < 1 && arc > 0.02;

  return {
    timeHours: time,
    sunAboveHorizon,
    sunAzimuthDegrees: Math.max(0, Math.min(1, dayRatio)) * 180,
    sunElevationDegrees: arc * SUN_NOON_ELEVATION_DEGREES,
    sunIntensity: Math.min(1, arc * SUN_PEAK_INTENSITY),
    sunColor: mixHexColors(SUN_HORIZON_COLOR, SUN_NOON_COLOR, arc),
    ambientColor: ambient.color,
    ambientIntensity: ambient.intensity,
  };
}
