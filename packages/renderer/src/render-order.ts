import type { GrayboxPlacement, GrayboxRenderLayer } from './graybox-contracts.js';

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

export function compareRenderOrder(
  left: Readonly<GrayboxPlacement>,
  right: Readonly<GrayboxPlacement>,
): number {
  return (
    renderLayerOrder[left.renderLayer] - renderLayerOrder[right.renderLayer] ||
    left.position.x + left.position.y - (right.position.x + right.position.y) ||
    left.position.z - right.position.z ||
    left.position.y - right.position.y ||
    left.sortBias - right.sortBias ||
    left.id.localeCompare(right.id)
  );
}
