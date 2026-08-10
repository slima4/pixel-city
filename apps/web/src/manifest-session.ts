import {
  type AssetManifest,
  ContentValidationError,
  validateAssetManifest,
} from '@pixel-city/content';

import { MANIFEST_ENDPOINT } from '../manifest-contract.js';
import { renderManifestControls } from './manifest-controls.js';

/**
 * Holds what the inspector's manifest controls are editing: the asset's own
 * document, the edited copy, and the rules that decide whether an edit is
 * allowed to reach the scene.
 *
 * Every edit runs through the same validator the loader uses, so an edit that
 * could not have been loaded from a file never reaches the renderer either —
 * the panel refuses it and says why. The alternative is a scene drawn from a
 * document that would fail on the next reload, which is a worse lie than an
 * error message.
 */

export interface ManifestSessionOptions {
  /** The asset's document as loaded, before any editing. */
  readManifest(assetId: string): AssetManifest | undefined;
  /** Hand an accepted manifest to the scene. */
  applyManifest(assetId: string, manifest: AssetManifest | undefined): void;
}

export interface ManifestSession {
  /** The manifest the scene is drawing for `assetId`, edits included. */
  current(assetId: string): AssetManifest | undefined;
  /** The manifest section for the inspector, or undefined for a fixture. */
  buildSection(assetId: string): HTMLElement | undefined;
}

function issuesOf(error: unknown): readonly string[] {
  return error instanceof ContentValidationError
    ? error.issues
    : [error instanceof Error ? error.message : String(error)];
}

async function saveManifest(assetId: string, manifest: Readonly<AssetManifest>): Promise<string> {
  const response = await fetch(MANIFEST_ENDPOINT, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ assetId, manifest }),
  });
  const payload: unknown = await response.json().catch(() => ({}));
  const { path, error } = payload as { path?: string; error?: string };
  if (!response.ok) {
    throw new Error(error ?? `save failed with ${response.status}`);
  }
  return `saved → ${path ?? 'manifest'}`;
}

export function createManifestSession(options: ManifestSessionOptions): ManifestSession {
  /** Edits not yet written to the file. */
  const working = new Map<string, AssetManifest>();
  /**
   * What the file holds, once this session has written it. The registry behind
   * `readManifest` loads a manifest once and never hears about the write, so
   * without this a save would drop the session back to the document the page
   * started with — and the next edit would be computed on top of that, quietly
   * undoing everything already saved.
   */
  const saved = new Map<string, AssetManifest>();

  const baseline = (assetId: string): AssetManifest | undefined =>
    saved.get(assetId) ?? options.readManifest(assetId);

  const current = (assetId: string): AssetManifest | undefined =>
    working.get(assetId) ?? baseline(assetId);

  const massOverlayInput = (): HTMLInputElement | null =>
    document.querySelector<HTMLInputElement>('[data-debug-overlay="occluders"]');

  /**
   * The controls rebuild on every edit, so a per-build `addEventListener` would
   * pile listeners onto a checkbox that outlives all of them. One DOM listener
   * for the session calls whichever toggle is currently on screen instead.
   */
  let overlayListener: (() => void) | undefined;
  let overlayListenerAttached = false;
  const watchMassOverlay = (listener: () => void): void => {
    overlayListener = listener;
    if (overlayListenerAttached) {
      return;
    }
    const input = massOverlayInput();
    if (input === null) {
      return;
    }
    overlayListenerAttached = true;
    input.addEventListener('change', () => {
      overlayListener?.();
    });
  };

  const buildSection = (assetId: string): HTMLElement | undefined => {
    const loaded = options.readManifest(assetId);
    if (loaded === undefined) {
      return undefined;
    }

    const section = document.createElement('section');
    section.className = 'inspector-section manifest-editor';
    const heading = document.createElement('h3');
    heading.textContent = 'Manifest';
    const controls = document.createElement('div');
    const status = document.createElement('p');
    status.className = 'manifest-status';
    const actions = document.createElement('div');
    actions.className = 'manifest-actions';

    const saveButton = document.createElement('button');
    saveButton.type = 'button';
    saveButton.textContent = 'Save';
    saveButton.title = 'Write this manifest to its asset file';
    const resetButton = document.createElement('button');
    resetButton.type = 'button';
    resetButton.textContent = 'Reset';
    resetButton.title = 'Go back to the manifest on disk';
    const copyButton = document.createElement('button');
    copyButton.type = 'button';
    copyButton.textContent = 'Copy';
    copyButton.title = 'Copy this manifest as JSON';

    const setStatus = (message: string, state: 'clean' | 'edited' | 'invalid' | 'saved'): void => {
      status.textContent = message;
      status.dataset.state = state;
    };

    const syncButtons = (): void => {
      const edited = working.has(assetId);
      saveButton.disabled = !edited;
      resetButton.disabled = !edited && !saved.has(assetId);
    };

    const reportEdits = (): void => {
      const edited = working.has(assetId);
      syncButtons();
      setStatus(edited ? 'edited · not saved' : 'matches the file', edited ? 'edited' : 'clean');
    };

    const host = {
      current: (): Readonly<AssetManifest> => current(assetId) ?? loaded,
      edit: (next: AssetManifest): void => {
        try {
          validateAssetManifest(next, `asset ${assetId}`);
        } catch (error: unknown) {
          setStatus(issuesOf(error).join(' · '), 'invalid');
          return;
        }
        working.set(assetId, next);
        options.applyManifest(assetId, next);
        reportEdits();
      },
      massOverlay: {
        current: (): boolean => massOverlayInput()?.checked === true,
        set: (visible: boolean): void => {
          const input = massOverlayInput();
          if (input === null || input.checked === visible) {
            return;
          }
          input.checked = visible;
          input.dispatchEvent(new Event('change', { bubbles: true }));
        },
        // The `O` hotkey and the debug panel both write the same checkbox and
        // dispatch `change` on it, so one listener there covers every writer.
        subscribe: watchMassOverlay,
      },
    };

    saveButton.addEventListener('click', () => {
      const manifest = current(assetId);
      if (manifest === undefined) {
        return;
      }
      saveButton.disabled = true;
      setStatus('saving…', 'edited');
      void saveManifest(assetId, manifest)
        .then((message) => {
          // The file now says this, so it becomes what an edit is measured
          // against — and what the next edit is built on.
          saved.set(assetId, manifest);
          working.delete(assetId);
          // The buttons follow the new state; the status keeps the path it
          // wrote, which is the one thing this click had to report.
          syncButtons();
          setStatus(message, 'saved');
        })
        .catch((error: unknown) => {
          setStatus(issuesOf(error).join(' · '), 'invalid');
          saveButton.disabled = false;
        });
    });

    resetButton.addEventListener('click', () => {
      // Back to the file — which is what this session last wrote, if it wrote
      // anything, and otherwise the document the page loaded.
      working.delete(assetId);
      options.applyManifest(assetId, saved.get(assetId));
      renderManifestControls(controls, host);
      reportEdits();
    });

    copyButton.addEventListener('click', () => {
      const manifest = current(assetId);
      if (manifest === undefined) {
        return;
      }
      void navigator.clipboard
        .writeText(`${JSON.stringify(manifest, undefined, 2)}\n`)
        .then(() => {
          setStatus('copied as JSON', 'saved');
        })
        .catch(() => {
          setStatus('clipboard refused the copy', 'invalid');
        });
    });

    actions.append(saveButton, resetButton, copyButton);
    renderManifestControls(controls, host);
    reportEdits();
    // Editing a pair of tall mass blocks pushes a footer toolbar below the
    // viewport precisely when it is needed. Keep the scene toggle and file
    // actions above the controls; CSS pins them while the inspector scrolls.
    section.append(heading, actions, status, controls);
    return section;
  };

  return { current, buildSection };
}
