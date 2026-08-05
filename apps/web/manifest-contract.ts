/**
 * What the inspector and the dev server agree on when a manifest is saved.
 * Shared rather than restated at both ends, so the route cannot drift on one
 * side and fail as a 404 on the other.
 *
 * Nothing here touches the DOM or Node: the browser bundle and the Vite plugin
 * both import it.
 */

export const MANIFEST_ENDPOINT = '/__manifest';

/** How large a manifest is allowed to be, which is far larger than any real one. */
export const MANIFEST_MAXIMUM_BYTES = 512 * 1024;

export interface ManifestWriteRequest {
  readonly assetId: string;
  readonly manifest: unknown;
}

/**
 * The body a save may carry. The asset ID decides which file is written, and
 * the document has to agree with it — a manifest that names a different asset
 * would otherwise be filed under this one and load as the wrong thing.
 */
export function parseManifestWriteRequest(body: string): ManifestWriteRequest {
  const parsed: unknown = JSON.parse(body);
  if (typeof parsed !== 'object' || parsed === null) {
    throw new TypeError('Manifest write body must be an object.');
  }
  const { assetId, manifest } = parsed as { assetId?: unknown; manifest?: unknown };
  if (typeof assetId !== 'string' || assetId.length === 0) {
    throw new TypeError('Manifest write body needs an assetId.');
  }
  if (typeof manifest !== 'object' || manifest === null) {
    throw new TypeError('Manifest write body needs a manifest object.');
  }
  if ((manifest as { assetId?: unknown }).assetId !== assetId) {
    throw new TypeError('Manifest assetId does not match the asset being written.');
  }
  return { assetId, manifest };
}
