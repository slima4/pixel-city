import type { CameraState } from '@pixel-city/domain';
import type { GrayboxLightingState, GrayboxRenderer } from '@pixel-city/renderer';

export interface RendererBenchmarkSummary {
  readonly samples: number;
  readonly medianMs: number;
  readonly p95Ms: number;
  readonly maximumMs: number;
}

export function summarizeDurations(durations: readonly number[]): RendererBenchmarkSummary {
  if (durations.length === 0 || durations.some((duration) => !Number.isFinite(duration))) {
    throw new RangeError('Renderer benchmark requires at least one finite duration.');
  }

  const sorted = durations.toSorted((left, right) => left - right);
  const medianIndex = Math.floor((sorted.length - 1) * 0.5);
  const p95Index = Math.ceil(sorted.length * 0.95) - 1;

  return {
    samples: sorted.length,
    medianMs: sorted[medianIndex] ?? 0,
    p95Ms: sorted[p95Index] ?? 0,
    maximumMs: sorted.at(-1) ?? 0,
  };
}

function nextAnimationFrame(): Promise<void> {
  return new Promise((resolve) => requestAnimationFrame(() => resolve()));
}

export async function runRendererBenchmark(
  renderer: GrayboxRenderer,
  origin: Readonly<CameraState>,
  sampleCount = 30,
): Promise<RendererBenchmarkSummary> {
  if (!Number.isInteger(sampleCount) || sampleCount < 1) {
    throw new RangeError('Renderer benchmark sample count must be a positive integer.');
  }

  const durations: number[] = [];
  for (let index = 0; index < sampleCount; index += 1) {
    await nextAnimationFrame();
    renderer.setCamera({
      target: {
        ...origin.target,
        x: origin.target.x + ((index % 7) - 3) * 0.25,
        y: origin.target.y + (((index * 3) % 7) - 3) * 0.25,
      },
      zoom: origin.zoom,
    });
    durations.push(renderer.stats.redrawDurationMs);
  }

  renderer.setCamera(origin);
  return summarizeDurations(durations);
}

export async function runLightingRendererBenchmark(
  renderer: GrayboxRenderer,
  stateAtPhase: (phase: number) => Readonly<GrayboxLightingState>,
  sampleCount = 30,
  warmupCount = 5,
): Promise<RendererBenchmarkSummary> {
  if (!Number.isInteger(sampleCount) || sampleCount < 1) {
    throw new RangeError('Lighting benchmark sample count must be a positive integer.');
  }

  // Cold-start work (shader compilation, render-target allocation, first
  // height-map build) happens once per session, not per animation frame, so
  // it stays out of the sampled frame budget.
  for (let index = 0; index < warmupCount; index += 1) {
    await nextAnimationFrame();
    renderer.setLighting(stateAtPhase(-(index + 1) * 0.12));
  }

  const durations: number[] = [];
  for (let index = 0; index < sampleCount; index += 1) {
    await nextAnimationFrame();
    renderer.setLighting(stateAtPhase(index * 0.12));
    durations.push(renderer.stats.redrawDurationMs);
  }

  renderer.setLighting(stateAtPhase(0));
  return summarizeDurations(durations);
}
