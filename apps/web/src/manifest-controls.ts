import type { AssetManifest } from '@pixel-city/content';

import {
  applyManifestAction,
  type ManifestAction,
  type ManifestControl,
  type ManifestControlGroup,
  type ManifestPath,
  manifestControlGroups,
  writeManifestPath,
} from './manifest-editor.js';

/**
 * Turns the control descriptors into the widgets in the inspector. Everything
 * here is one loop over the groups: what a manifest offers is decided in
 * `manifest-editor`, so adding a field to the schema is a descriptor rather
 * than another branch of DOM building.
 */

export interface ManifestControlsHost {
  /**
   * The manifest as it stands. Read per edit rather than closed over: a slider
   * drag does not rebuild the controls, so the widgets a moment later are still
   * the ones built against an older manifest and would otherwise write their
   * neighbours' edits away.
   */
  current(): Readonly<AssetManifest>;
  /** Applies the edit; may reject it, leaving `current` where it was. */
  edit(next: AssetManifest): void;
  /** Scene-only visibility for the geometry being authored. */
  massOverlay?: {
    current(): boolean;
    set(visible: boolean): void;
    /**
     * Reports changes made anywhere else — the overlay checkbox in the debug
     * panel, or its `O` hotkey. Without this the panel's own box prints a stale
     * state right beside the key legend that just changed it.
     */
    subscribe(listener: () => void): void;
  };
}

/**
 * Whether the controls are rebuilt after the edit. The dragged ones — numbers,
 * colours, text — say no, because rebuilding under a held pointer ends the
 * drag. The clicked ones say yes, since a click is over before the rebuild and
 * the controls on offer may have changed with it: a spot emitter grows an aim
 * and a cone, a removed mass takes its block with it.
 */
type Commit = (value: unknown, path: ManifestPath, rebuild: boolean) => void;

function labelledRow(label: string): { row: HTMLElement; caption: HTMLElement } {
  const row = document.createElement('label');
  row.className = 'manifest-row';
  const caption = document.createElement('span');
  caption.textContent = label;
  row.append(caption);
  return { row, caption };
}

function numberInput(
  control: Extract<ManifestControl, { kind: 'number' }>,
  type: 'range' | 'number' = control.slider === true ? 'range' : 'number',
): HTMLInputElement {
  const input = document.createElement('input');
  input.type = type;
  input.step = String(control.step);
  if (control.min !== undefined) {
    input.min = String(control.min);
  }
  if (control.max !== undefined) {
    input.max = String(control.max);
  }
  input.value = String(control.value);
  return input;
}

function chipList(values: readonly string[], path: ManifestPath, commit: Commit): HTMLElement {
  const wrapper = document.createElement('span');
  wrapper.className = 'manifest-chips';

  values.forEach((value, index) => {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'manifest-chip';
    chip.textContent = `${value} ×`;
    chip.title = `Remove ${value}`;
    chip.addEventListener('click', () => {
      commit(values.toSpliced(index, 1), path, true);
    });
    wrapper.append(chip);
  });

  const entry = document.createElement('input');
  entry.type = 'text';
  entry.className = 'manifest-chip-entry';
  entry.placeholder = '+ add';
  entry.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter') {
      return;
    }
    event.preventDefault();
    const value = entry.value.trim();
    if (value.length === 0 || values.includes(value)) {
      return;
    }
    commit([...values, value], path, true);
  });
  wrapper.append(entry);
  return wrapper;
}

function flagList(
  control: Extract<ManifestControl, { kind: 'flags' }>,
  commit: Commit,
): HTMLElement {
  const wrapper = document.createElement('span');
  wrapper.className = 'manifest-chips';
  for (const option of control.options) {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'manifest-chip';
    const selected = control.value.includes(option);
    chip.dataset.selected = String(selected);
    chip.textContent = option;
    chip.addEventListener('click', () => {
      // The last flag standing has to stay: the schema wants at least one, and
      // an asset with no orientation cannot be placed at all.
      const next = selected
        ? control.value.filter((value) => value !== option)
        : [...control.value, option];
      if (next.length > 0) {
        commit(next, control.path, true);
      }
    });
    wrapper.append(chip);
  }
  return wrapper;
}

function controlElement(control: ManifestControl, commit: Commit): HTMLElement {
  const { row } = labelledRow(control.label);

  switch (control.kind) {
    case 'number': {
      const input = numberInput(control);
      if (control.slider !== true) {
        input.addEventListener('input', () => {
          const value = Number.parseFloat(input.value);
          if (Number.isFinite(value)) {
            commit(value, control.path, false);
          }
        });
        row.append(input);
        return row;
      }

      // A range is fast for visual fitting; a number box beside it is exact
      // and gives keyboard users arrow-key nudging. Keeping both avoids making
      // authors choose between a friendly control and a precise one.
      const pair = document.createElement('span');
      pair.className = 'manifest-number-pair';
      const exact = numberInput(control, 'number');
      exact.setAttribute('aria-label', `${control.label} exact value`);
      exact.title = `Exact value · arrow keys move by ${control.step}`;
      input.addEventListener('input', () => {
        const value = Number.parseFloat(input.value);
        if (Number.isFinite(value)) {
          exact.value = input.value;
          commit(value, control.path, false);
        }
      });
      input.addEventListener('change', () => {
        const value = Number.parseFloat(input.value);
        if (Number.isFinite(value)) {
          // Position and size limits depend on one another. Rebuild only after
          // the held pointer is released, then the neighbouring slider gets
          // its new legal range without interrupting this drag.
          commit(value, control.path, true);
        }
      });
      // A value outside the control's own range cannot be committed, but going
      // quiet about it reads as a dead input. Mark the box instead, so a typed
      // number that the footprint will not allow says so while it is typed.
      const acceptExact = (rebuild: boolean): void => {
        const value = Number.parseFloat(exact.value);
        const usable = Number.isFinite(value) && exact.validity.valid;
        exact.dataset.invalid = String(!usable && exact.value.trim().length > 0);
        if (!usable) {
          return;
        }
        input.value = exact.value;
        commit(value, control.path, rebuild);
      };
      exact.addEventListener('input', () => {
        acceptExact(false);
      });
      exact.addEventListener('change', () => {
        acceptExact(true);
      });
      pair.append(input, exact);
      row.append(pair);
      return row;
    }
    case 'text': {
      const input = document.createElement('input');
      input.type = 'text';
      input.value = control.value;
      input.addEventListener('change', () => {
        commit(input.value, control.path, false);
      });
      row.append(input);
      return row;
    }
    case 'color': {
      const input = document.createElement('input');
      input.type = 'color';
      input.value = control.value;
      input.addEventListener('input', () => {
        commit(input.value, control.path, false);
      });
      row.append(input);
      return row;
    }
    case 'checkbox': {
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.checked = control.value;
      input.addEventListener('change', () => {
        commit(input.checked, control.path, true);
      });
      row.append(input);
      return row;
    }
    case 'select': {
      const select = document.createElement('select');
      for (const option of control.options) {
        const item = document.createElement('option');
        item.value = option;
        item.textContent = option;
        select.append(item);
      }
      select.value = control.value;
      select.addEventListener('change', () => {
        commit(select.value, control.path, true);
      });
      row.append(select);
      return row;
    }
    case 'options': {
      const select = document.createElement('select');
      for (const option of control.options) {
        const item = document.createElement('option');
        item.value = option.label;
        item.textContent = option.label;
        select.append(item);
      }
      select.value = control.value;
      select.addEventListener('change', () => {
        const chosen = control.options.find(({ label }) => label === select.value);
        if (chosen !== undefined) {
          commit(chosen.value, control.path, true);
        }
      });
      row.append(select);
      return row;
    }
    case 'flags':
      row.append(flagList(control, commit));
      return row;
    case 'chips':
      row.append(chipList(control.value, control.path, commit));
      return row;
  }
}

function buttonRow(
  group: ManifestControlGroup,
  run: (action: ManifestAction) => void,
): HTMLElement | undefined {
  if (group.buttons === undefined || group.buttons.length === 0) {
    return undefined;
  }
  const row = document.createElement('div');
  row.className = 'manifest-buttons';
  for (const { label, title, action } of group.buttons) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = label;
    button.title = title;
    button.addEventListener('click', () => {
      run(action);
    });
    row.append(button);
  }
  return row;
}

function groupElement(
  group: ManifestControlGroup,
  commit: Commit,
  run: (action: ManifestAction) => void,
  host: ManifestControlsHost,
  nested: boolean,
): HTMLElement {
  const section = document.createElement('details');
  section.className = nested ? 'manifest-block' : 'manifest-group';
  const heading = document.createElement('summary');
  heading.textContent = group.title;
  section.append(heading);
  section.open = nested ? group.open !== false : true;

  if (group.hint !== undefined) {
    const hint = document.createElement('p');
    hint.className = 'manifest-hint';
    hint.textContent = group.hint;
    section.append(hint);
  }

  if (group.role === 'shadow-masses' && host.massOverlay !== undefined) {
    const massOverlay = host.massOverlay;
    const overlay = document.createElement('label');
    overlay.className = 'manifest-overlay-toggle';
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.checked = massOverlay.current();
    input.addEventListener('change', () => {
      massOverlay.set(input.checked);
    });
    massOverlay.subscribe(() => {
      input.checked = massOverlay.current();
    });
    const label = document.createElement('span');
    label.textContent = 'Show masses in scene';
    const key = document.createElement('kbd');
    key.textContent = 'O';
    overlay.append(input, label, key);
    section.append(overlay);
  }

  if (group.readouts !== undefined) {
    const list = document.createElement('dl');
    for (const [term, value] of group.readouts) {
      const entry = document.createElement('div');
      const key = document.createElement('dt');
      key.textContent = term;
      const detail = document.createElement('dd');
      detail.textContent = value;
      entry.append(key, detail);
      list.append(entry);
    }
    section.append(list);
  }

  for (const control of group.controls ?? []) {
    section.append(controlElement(control, commit));
  }

  const buttons = buttonRow(group, run);
  for (const block of group.blocks ?? []) {
    section.append(groupElement(block, commit, run, host, true));
  }
  if (buttons !== undefined) {
    section.append(buttons);
  }
  return section;
}

/**
 * Renders the host's current manifest into `container`. A structural edit
 * re-renders from whatever the host accepted, so an edit it rejects leaves the
 * widgets showing what the scene is drawing rather than what was typed at it.
 */
export function renderManifestControls(container: HTMLElement, host: ManifestControlsHost): void {
  const commit: Commit = (value, path, rebuild) => {
    host.edit(writeManifestPath(host.current(), path, value));
    if (rebuild) {
      renderManifestControls(container, host);
    }
  };
  const run = (action: ManifestAction): void => {
    host.edit(applyManifestAction(host.current(), action));
    renderManifestControls(container, host);
  };

  container.replaceChildren(
    ...manifestControlGroups(host.current()).map((group) =>
      groupElement(group, commit, run, host, false),
    ),
  );
}
