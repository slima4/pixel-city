import type { WorldPoint } from '@pixel-city/domain';
import type { GrayboxRenderLayer } from './graybox-contracts.js';

export interface GrayboxRenderOrderItem {
  readonly id: string;
  readonly position: WorldPoint;
  readonly renderLayer: GrayboxRenderLayer;
  readonly sortBias: number;
}

const renderLayerOrder: Readonly<Record<GrayboxRenderLayer, number>> = {
  ground: 0,
  ground_detail: 10,
  infrastructure: 20,
  ground_prop: 30,
  structure: 40,
  vehicle: 50,
  actor: 60,
  overhead: 70,
  effect: 80,
  annotation: 90,
};

const renderPhaseOrder: Readonly<Record<GrayboxRenderLayer, number>> = {
  ground: 0,
  ground_detail: 10,
  infrastructure: 20,
  ground_prop: 30,
  structure: 30,
  vehicle: 30,
  actor: 30,
  overhead: 70,
  effect: 80,
  annotation: 90,
};

export function compareRenderOrder(
  left: Readonly<GrayboxRenderOrderItem>,
  right: Readonly<GrayboxRenderOrderItem>,
): number {
  return (
    renderPhaseOrder[left.renderLayer] - renderPhaseOrder[right.renderLayer] ||
    left.position.x + left.position.y - (right.position.x + right.position.y) ||
    left.position.z - right.position.z ||
    left.position.y - right.position.y ||
    left.sortBias - right.sortBias ||
    renderLayerOrder[left.renderLayer] - renderLayerOrder[right.renderLayer] ||
    left.id.localeCompare(right.id)
  );
}
