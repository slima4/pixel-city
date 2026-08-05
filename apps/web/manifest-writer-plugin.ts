import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';

import type { Plugin } from 'vite';

import {
  MANIFEST_ENDPOINT,
  MANIFEST_MAXIMUM_BYTES,
  parseManifestWriteRequest,
} from './manifest-contract.js';
import { formatManifestJson } from './manifest-json.js';

/**
 * Lets the inspector's manifest controls write what they are editing back to
 * the asset file. Without it the loop ends at "looks right" and the numbers
 * have to be copied into the file by hand, which is where they get transposed.
 *
 * It exists only while `vite` is serving. `apply: 'serve'` keeps the plugin out
 * of a build, and the middleware hangs off `configureServer`, which the preview
 * server never calls — so neither a built site nor `vite preview` carries a
 * write endpoint.
 *
 * The client sends an asset ID and a document, never a path. The file is found
 * by reading the manifests it is allowed to write and matching `assetId`, so
 * the only files reachable are ones that already exist in the world's own
 * manifest directory.
 */

/**
 * The manifest file declaring `assetId`, or undefined when no file does. Reads
 * rather than derives: a file name is a convention and `assetId` is the thing
 * chunks actually refer to, so the two are allowed to disagree.
 */
export async function findManifestFile(
  manifestsDirectory: string,
  assetId: string,
): Promise<string | undefined> {
  let entries: readonly string[];
  try {
    entries = await readdir(manifestsDirectory);
  } catch {
    return undefined;
  }

  for (const entry of entries) {
    if (!entry.endsWith('.asset.json')) {
      continue;
    }
    const path = join(manifestsDirectory, entry);
    try {
      const document: unknown = JSON.parse(await readFile(path, 'utf8'));
      if (
        typeof document === 'object' &&
        document !== null &&
        (document as { assetId?: unknown }).assetId === assetId
      ) {
        return path;
      }
    } catch {
      // A manifest that will not parse is not the one being saved.
    }
  }
  return undefined;
}

async function readBody(request: NodeJS.ReadableStream): Promise<string> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    const buffer = Buffer.from(chunk);
    size += buffer.byteLength;
    // Nothing hand-authored comes close; a body that does is not a manifest,
    // and reading it to the end would only hold the memory to prove it.
    if (size > MANIFEST_MAXIMUM_BYTES) {
      throw new TypeError('Manifest write body is too large.');
    }
    chunks.push(buffer);
  }
  return Buffer.concat(chunks).toString('utf8');
}

export function manifestWriterPlugin(worldsDirectory: string): Plugin {
  return {
    name: 'pixel-city-manifest-writer',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use(MANIFEST_ENDPOINT, (request, response, next) => {
        if (request.method !== 'PUT') {
          next();
          return;
        }

        void (async () => {
          const send = (status: number, payload: Record<string, unknown>): void => {
            response.statusCode = status;
            response.setHeader('content-type', 'application/json');
            response.end(JSON.stringify(payload));
          };

          // Vite's own CORS rule admits any origin on localhost, whatever port,
          // so every other dev server on the machine can reach this one. That is
          // a fine default for reading a page and a poor one for writing files:
          // only the page this server served has business saving a manifest.
          const origin = request.headers.origin;
          if (origin !== undefined && origin !== `http://${request.headers.host}`) {
            send(403, { error: 'Manifest writes are for this dev server’s own page.' });
            return;
          }

          try {
            const { assetId, manifest } = parseManifestWriteRequest(await readBody(request));
            // Every world's manifests, so a second world is reachable without
            // teaching the client where anything lives.
            const worlds = await readdir(worldsDirectory, { withFileTypes: true });
            let path: string | undefined;
            for (const world of worlds) {
              if (!world.isDirectory()) {
                continue;
              }
              path = await findManifestFile(
                join(worldsDirectory, world.name, 'assets', 'manifests'),
                assetId,
              );
              if (path !== undefined) {
                break;
              }
            }

            if (path === undefined) {
              send(404, { error: `No manifest file declares asset ${assetId}.` });
              return;
            }

            await writeFile(path, formatManifestJson(manifest), 'utf8');
            send(200, { path: path.slice(resolve(worldsDirectory, '..').length + 1) });
          } catch (error: unknown) {
            send(400, { error: error instanceof Error ? error.message : String(error) });
          }
        })();
      });
    },
  };
}
