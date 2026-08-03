import { describe, expect, it } from 'vitest';

import {
  DAY_CYCLE_SUNRISE_HOUR,
  DAY_CYCLE_SUNSET_HOUR,
  sampleDayCycle,
} from '../packages/renderer/src/day-cycle.js';

const hexColor = /^#[0-9a-f]{6}$/;

describe('sampleDayCycle', () => {
  it('keeps the sun below the horizon at night', () => {
    for (const hour of [0, 3, DAY_CYCLE_SUNRISE_HOUR, DAY_CYCLE_SUNSET_HOUR, 22]) {
      const sample = sampleDayCycle(hour);
      expect(sample.sunAboveHorizon).toBe(false);
      expect(sample.sunIntensity).toBeLessThanOrEqual(0.02);
    }
    expect(sampleDayCycle(0).ambientIntensity).toBeCloseTo(0.22, 2);
  });

  it('peaks at noon with an overhead south-bound sun', () => {
    const noon = sampleDayCycle(12);
    expect(noon.sunAboveHorizon).toBe(true);
    expect(noon.sunAzimuthDegrees).toBeCloseTo(90, 5);
    expect(noon.sunElevationDegrees).toBeCloseTo(60, 5);
    expect(noon.sunIntensity).toBeCloseTo(0.85, 5);
    expect(noon.ambientIntensity).toBeCloseTo(0.62, 2);
  });

  it('keeps sun elevation low near the horizon and symmetric across noon', () => {
    const morning = sampleDayCycle(8);
    const afternoon = sampleDayCycle(16);
    expect(morning.sunElevationDegrees).toBeCloseTo(afternoon.sunElevationDegrees, 5);
    expect(morning.sunElevationDegrees).toBeLessThan(60);
    expect(sampleDayCycle(6.2).sunElevationDegrees).toBeLessThan(10);
  });

  it('sweeps azimuth east to west across daylight hours', () => {
    const morning = sampleDayCycle(8);
    const afternoon = sampleDayCycle(16);
    expect(morning.sunAboveHorizon).toBe(true);
    expect(afternoon.sunAboveHorizon).toBe(true);
    expect(morning.sunAzimuthDegrees).toBeLessThan(90);
    expect(afternoon.sunAzimuthDegrees).toBeGreaterThan(90);
    expect(morning.sunAzimuthDegrees).toBeCloseTo(180 - afternoon.sunAzimuthDegrees, 5);
  });

  it('wraps time past midnight and rejects non-finite hours', () => {
    expect(sampleDayCycle(26).timeHours).toBeCloseTo(2, 5);
    expect(sampleDayCycle(-2).timeHours).toBeCloseTo(22, 5);
    expect(sampleDayCycle(24.5).sunAboveHorizon).toBe(false);
    expect(() => sampleDayCycle(Number.NaN)).toThrow(RangeError);
  });

  it('produces valid lighting colors and bounded intensities all day', () => {
    for (let hour = 0; hour < 24; hour += 0.25) {
      const sample = sampleDayCycle(hour);
      expect(sample.sunColor).toMatch(hexColor);
      expect(sample.ambientColor).toMatch(hexColor);
      expect(sample.sunIntensity).toBeGreaterThanOrEqual(0);
      expect(sample.sunIntensity).toBeLessThanOrEqual(1);
      expect(sample.ambientIntensity).toBeGreaterThanOrEqual(0);
      expect(sample.ambientIntensity).toBeLessThanOrEqual(1);
    }
  });
});
