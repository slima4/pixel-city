import type { AssetManifest } from '@pixel-city/content';

/**
 * The inspector used to print an asset manifest as JSON, which is the shape the
 * file has and not the shape the work has: fitting a shadow mass means nudging
 * six numbers and looking, and reading them out of a dump meant editing the
 * file, reloading, and losing the camera. These controls describe the same
 * document as widgets, so the loop is drag and look.
 *
 * The descriptors here are data, not DOM. A control names the path it reads and
 * writes; every edit is an action applied to a copy of the manifest, which is
 * what lets the same edit be validated before anything sees it and replayed in
 * a test without a browser.
 */

export type ManifestPathSegment = string | number;
export type ManifestPath = readonly ManifestPathSegment[];

export type ManifestAction =
  | { readonly type: 'set'; readonly path: ManifestPath; readonly value: unknown }
  | { readonly type: 'remove'; readonly path: ManifestPath };

interface ControlBase {
  readonly label: string;
  readonly path: ManifestPath;
}

export type ManifestControl =
  | ({ readonly kind: 'text'; readonly value: string; readonly pattern?: string } & ControlBase)
  | ({
      readonly kind: 'number';
      readonly value: number;
      readonly min?: number;
      readonly max?: number;
      readonly step: number;
      /** Shown as a slider rather than a spinner; needs both bounds. */
      readonly slider?: boolean;
    } & ControlBase)
  | ({ readonly kind: 'color'; readonly value: string } & ControlBase)
  | ({ readonly kind: 'checkbox'; readonly value: boolean } & ControlBase)
  | ({
      readonly kind: 'select';
      readonly value: string;
      readonly options: readonly string[];
    } & ControlBase)
  | ({
      readonly kind: 'flags';
      readonly value: readonly string[];
      readonly options: readonly string[];
    } & ControlBase)
  | ({ readonly kind: 'chips'; readonly value: readonly string[] } & ControlBase)
  /**
   * A choice between whole values rather than between strings, for a field
   * whose setting drags others with it. `value` names the option in force.
   */
  | ({
      readonly kind: 'options';
      readonly value: string;
      readonly options: readonly { readonly label: string; readonly value: unknown }[];
    } & ControlBase);

export interface ManifestButton {
  readonly label: string;
  readonly title: string;
  readonly action: ManifestAction;
}

export interface ManifestControlGroup {
  readonly title: string;
  /** Short workflow guidance shown below the heading. */
  readonly hint?: string;
  /** Opens a nested collapsible block initially. Top-level groups always open. */
  readonly open?: boolean;
  /** Connects a group to editor chrome that is not manifest data. */
  readonly role?: 'shadow-masses';
  /** Rows of static text: what the manifest says but this panel will not edit. */
  readonly readouts?: readonly (readonly [string, string])[];
  readonly controls?: readonly ManifestControl[];
  readonly buttons?: readonly ManifestButton[];
  /** Nested blocks — one per shadow mass, emitter, or footprint cell. */
  readonly blocks?: readonly ManifestControlGroup[];
}

const RENDER_LAYERS = [
  'ground',
  'ground_detail',
  'infrastructure',
  'ground_prop',
  'structure',
  'vehicle',
  'actor',
  'overhead',
  'effect',
  'annotation',
] as const;

const ORIENTATIONS = ['ne', 'se', 'sw', 'nw'] as const;

const OCCUPANCIES = ['solid', 'walkable', 'road', 'decorative', 'overhang'] as const;

const EMITTER_KINDS = ['point', 'spot'] as const;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function withoutKeys(
  value: Record<string, unknown>,
  keys: readonly string[],
): Record<string, unknown> {
  return Object.fromEntries(Object.entries(value).filter(([key]) => !keys.includes(key)));
}

/**
 * Dropping the last shadow mass or emitter takes the list with it. The schema
 * asks for at least one of each wherever the list is declared, so splicing out
 * the only entry leaves an empty array no loader would accept — the edit would
 * be refused and the block would spring back, with the × button the only thing
 * offered for the job.
 */
function removeListItem(listPath: ManifestPath, index: number, count: number): ManifestAction {
  return { type: 'remove', path: count > 1 ? [...listPath, index] : listPath };
}

export function readManifestPath(root: unknown, path: ManifestPath): unknown {
  let node: unknown = root;
  for (const segment of path) {
    if (typeof segment === 'number') {
      node = Array.isArray(node) ? node[segment] : undefined;
      continue;
    }
    node = isPlainObject(node) ? node[segment] : undefined;
  }
  return node;
}

/**
 * A copy of `root` with `path` set, cloning only the containers along the way.
 * The manifest types are deeply readonly because nothing else in the app may
 * write them; this is the one place that produces a new one.
 */
export function writeManifestPath<T>(root: T, path: ManifestPath, value: unknown): T {
  const [segment, ...rest] = path;
  if (segment === undefined) {
    return value as T;
  }

  const child = writeManifestPath(readManifestPath(root, [segment]), rest, value);
  if (typeof segment === 'number') {
    const items = Array.isArray(root) ? [...(root as readonly unknown[])] : [];
    items[segment] = child;
    return items as unknown as T;
  }

  const entries: Record<string, unknown> = isPlainObject(root) ? { ...root } : {};
  entries[segment] = child;
  return entries as unknown as T;
}

/** A copy of `root` with `path` gone: an array item spliced out, a key deleted. */
export function removeManifestPath<T>(root: T, path: ManifestPath): T {
  const parentPath = path.slice(0, -1);
  const segment = path.at(-1);
  if (segment === undefined) {
    return root;
  }

  const parent = readManifestPath(root, parentPath);
  if (typeof segment === 'number') {
    if (!Array.isArray(parent)) {
      return root;
    }
    const items = [...(parent as readonly unknown[])];
    items.splice(segment, 1);
    return writeManifestPath(root, parentPath, items);
  }

  if (!isPlainObject(parent)) {
    return root;
  }
  const { [segment]: _removed, ...rest } = parent;
  return writeManifestPath(root, parentPath, rest);
}

export function applyManifestAction(
  manifest: Readonly<AssetManifest>,
  action: ManifestAction,
): AssetManifest {
  return action.type === 'remove'
    ? removeManifestPath(manifest, action.path)
    : writeManifestPath(manifest, action.path, action.value);
}

export function defaultShadowMass(): Record<string, number> {
  return { minX: 0, minY: 0, widthCells: 1, heightCells: 1, baseSteps: 0, heightSteps: 1 };
}

export function defaultLightEmitter(index: number): Record<string, unknown> {
  return {
    id: `emitter-${index + 1}`,
    kind: 'point',
    offset: { x: 0.5, y: 0.5, z: 1 },
    color: '#ffb347',
    intensity: 0.6,
    radiusCells: 4,
  };
}

function rectangleControls(
  label: string,
  path: ManifestPath,
  rectangle: Readonly<{ x: number; y: number; width: number; height: number }>,
): readonly ManifestControl[] {
  return (['x', 'y', 'width', 'height'] as const).map((key) => ({
    kind: 'number' as const,
    label: `${label} ${key}`,
    path: [...path, key],
    value: rectangle[key],
    min: 0,
    step: 1,
  }));
}

function numberControl(
  label: string,
  path: ManifestPath,
  value: number,
  options: { min?: number; max?: number; step: number; slider?: boolean },
): ManifestControl {
  return { kind: 'number', label, path, value, ...options };
}

function hundredth(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * The room a mass has left, but never below what it already holds. A manifest
 * can arrive with a mass reaching past its footprint — hand-edited, or written
 * before the footprint shrank. A slider whose max sat under that value would
 * park its thumb at the limit and print a number the manifest never said,
 * leaving no way to drag the mass back inside.
 */
function sliderCeiling(room: number, value: number, floor: number): number {
  return hundredth(Math.max(floor, room, value));
}

function presentationGroup(manifest: Readonly<AssetManifest>): ManifestControlGroup {
  return {
    title: 'Presentation',
    controls: [
      {
        kind: 'select',
        label: 'Layer',
        path: ['defaultLayer'],
        value: manifest.defaultLayer,
        options: RENDER_LAYERS,
      },
      {
        kind: 'checkbox',
        label: 'Layer override',
        path: ['allowLayerOverride'],
        value: manifest.allowLayerOverride ?? false,
      },
      {
        kind: 'checkbox',
        label: 'Mirror safe',
        path: ['mirrorSafe'],
        value: manifest.mirrorSafe ?? false,
      },
      ...(manifest.tint === undefined
        ? []
        : [{ kind: 'color' as const, label: 'Tint', path: ['tint'], value: manifest.tint }]),
      {
        kind: 'flags',
        label: 'Orientations',
        path: ['orientations'],
        value: manifest.orientations,
        options: ORIENTATIONS,
      },
      { kind: 'chips', label: 'Variants', path: ['variants'], value: manifest.variants },
      { kind: 'chips', label: 'Tags', path: ['tags'], value: manifest.tags ?? [] },
    ],
    buttons:
      manifest.tint === undefined
        ? [
            {
              label: '+ tint',
              title: 'Add a tint',
              action: { type: 'set', path: ['tint'], value: '#ffffff' },
            },
          ]
        : [
            {
              label: '− tint',
              title: 'Remove the tint',
              action: { type: 'remove', path: ['tint'] },
            },
          ],
  };
}

function geometryGroup(manifest: Readonly<AssetManifest>): ManifestControlGroup {
  const bounds = (
    [
      ['Visual', 'visualBounds', manifest.visualBounds],
      ['Interaction', 'interactionBounds', manifest.interactionBounds],
    ] as const
  ).flatMap(([label, key, value]) =>
    value === undefined ? [] : rectangleControls(label, [key], value),
  );

  return {
    title: 'Geometry',
    controls: [
      numberControl('Anchor x', ['anchor', 'x'], manifest.anchor.x, { min: 0, step: 1 }),
      numberControl('Anchor y', ['anchor', 'y'], manifest.anchor.y, { min: 0, step: 1 }),
      numberControl('Frame width', ['logicalSize', 'width'], manifest.logicalSize.width, {
        min: 1,
        step: 1,
      }),
      numberControl('Frame height', ['logicalSize', 'height'], manifest.logicalSize.height, {
        min: 1,
        step: 1,
      }),
      ...bounds,
    ],
    buttons: (
      [
        ['visual bounds', 'visualBounds', manifest.visualBounds],
        ['interaction bounds', 'interactionBounds', manifest.interactionBounds],
      ] as const
    ).map(([label, key, value]) =>
      value === undefined
        ? {
            label: `+ ${label}`,
            title: `Add ${label} covering the whole frame`,
            action: {
              type: 'set' as const,
              path: [key],
              value: { x: 0, y: 0, ...manifest.logicalSize },
            },
          }
        : {
            label: `− ${label}`,
            title: `Remove ${label}`,
            action: { type: 'remove' as const, path: [key] },
          },
    ),
  };
}

function footprintGroup(manifest: Readonly<AssetManifest>): ManifestControlGroup {
  const nextX = Math.max(...manifest.footprint.map(({ x }) => x)) + 1;
  return {
    title: 'Footprint',
    blocks: manifest.footprint.map((cell, index) => ({
      title: `Cell ${cell.x}, ${cell.y}`,
      controls: [
        numberControl(`x`, ['footprint', index, 'x'], cell.x, { step: 1 }),
        numberControl(`y`, ['footprint', index, 'y'], cell.y, { step: 1 }),
        {
          kind: 'select',
          label: 'Occupancy',
          path: ['footprint', index, 'occupancy'],
          value: cell.occupancy,
          options: OCCUPANCIES,
        },
      ],
      // A manifest needs one cell; the last one has no remove button.
      buttons:
        manifest.footprint.length > 1
          ? [
              {
                label: '×',
                title: `Remove cell ${cell.x}, ${cell.y}`,
                action: { type: 'remove', path: ['footprint', index] },
              },
            ]
          : [],
    })),
    buttons: [
      {
        label: '+ cell',
        title: 'Add a footprint cell',
        action: {
          type: 'set',
          path: ['footprint', manifest.footprint.length],
          value: { x: nextX, y: 0, occupancy: 'solid' },
        },
      },
    ],
  };
}

function renderPartBlock(manifest: Readonly<AssetManifest>, index: number): ManifestControlGroup {
  const parts = manifest.renderParts ?? [];
  const part = parts[index];
  if (part === undefined) {
    throw new RangeError(`Missing render part ${index}.`);
  }
  const path = ['renderParts', index] as const;
  return {
    title: part.partId,
    readouts: [['Frame', frameReadout(part.frame)]],
    controls: [
      { kind: 'text', label: 'Part ID', path: [...path, 'partId'], value: part.partId },
      numberControl('Frame width', [...path, 'logicalSize', 'width'], part.logicalSize.width, {
        min: 1,
        step: 1,
      }),
      numberControl('Frame height', [...path, 'logicalSize', 'height'], part.logicalSize.height, {
        min: 1,
        step: 1,
      }),
      numberControl('Anchor x', [...path, 'anchor', 'x'], part.anchor.x, { min: 0, step: 1 }),
      numberControl('Anchor y', [...path, 'anchor', 'y'], part.anchor.y, { min: 0, step: 1 }),
      ...(part.visualBounds === undefined
        ? []
        : rectangleControls('Visual', [...path, 'visualBounds'], part.visualBounds)),
      numberControl('Sort offset · X', [...path, 'sortOffset', 'x'], part.sortOffset.x, {
        step: 1,
      }),
      numberControl('Sort offset · Y', [...path, 'sortOffset', 'y'], part.sortOffset.y, {
        step: 1,
      }),
      numberControl('Sort offset · Z', [...path, 'sortOffset', 'z'], part.sortOffset.z, {
        step: 1,
      }),
      ...(part.renderLayer === undefined
        ? []
        : [
            {
              kind: 'select' as const,
              label: 'Layer',
              path: [...path, 'renderLayer'],
              value: part.renderLayer,
              options: RENDER_LAYERS,
            },
          ]),
      ...(part.sortBias === undefined
        ? []
        : [
            numberControl('Sort bias', [...path, 'sortBias'], part.sortBias, {
              min: -100,
              max: 100,
              step: 1,
            }),
          ]),
    ],
    buttons: [
      part.visualBounds === undefined
        ? {
            label: '+ visual bounds',
            title: 'Add visual bounds covering the complete part frame',
            action: {
              type: 'set' as const,
              path: [...path, 'visualBounds'],
              value: { x: 0, y: 0, ...part.logicalSize },
            },
          }
        : {
            label: '− visual bounds',
            title: 'Remove visual bounds from this part',
            action: { type: 'remove' as const, path: [...path, 'visualBounds'] },
          },
      part.renderLayer === undefined
        ? {
            label: '+ layer',
            title: 'Override the asset layer for this part',
            action: {
              type: 'set' as const,
              path: [...path, 'renderLayer'],
              value: manifest.defaultLayer,
            },
          }
        : {
            label: '− layer',
            title: 'Use the asset layer for this part',
            action: { type: 'remove' as const, path: [...path, 'renderLayer'] },
          },
      part.sortBias === undefined
        ? {
            label: '+ sort bias',
            title: 'Add a render-order bias to this part',
            action: { type: 'set' as const, path: [...path, 'sortBias'], value: 0 },
          }
        : {
            label: '− sort bias',
            title: 'Remove the render-order bias from this part',
            action: { type: 'remove' as const, path: [...path, 'sortBias'] },
          },
      {
        label: '×',
        title: `Remove render part ${part.partId}`,
        action: removeListItem(['renderParts'], index, parts.length),
      },
    ],
  };
}

function renderPartsGroup(manifest: Readonly<AssetManifest>): ManifestControlGroup {
  const parts = manifest.renderParts ?? [];
  return {
    title: `Render parts · ${parts.length}`,
    hint:
      parts.length === 0
        ? 'No split render geometry is declared.'
        : 'Split sprites with independent depth offsets and optional layer ordering.',
    blocks: parts.map((_part, index) => ({ ...renderPartBlock(manifest, index), open: true })),
  };
}

function shadowMassBlock(manifest: Readonly<AssetManifest>, index: number): ManifestControlGroup {
  const path = ['lighting', 'shadowMasses', index] as const;
  const mass = manifest.lighting?.shadowMasses?.[index];
  const massCount = manifest.lighting?.shadowMasses?.length ?? 0;
  const footprintWidth = Math.max(...manifest.footprint.map(({ x }) => x)) + 1;
  const footprintHeight = Math.max(...manifest.footprint.map(({ y }) => y)) + 1;
  const minX = mass?.minX ?? 0;
  const minY = mass?.minY ?? 0;
  const widthCells = mass?.widthCells ?? 1;
  const heightCells = mass?.heightCells ?? 1;
  const baseSteps = mass?.baseSteps ?? 0;
  const heightSteps = mass?.heightSteps ?? 1;
  return {
    title: `Mass ${index}`,
    readouts: [
      [
        'Plan',
        `X ${minX.toFixed(2)}–${(minX + widthCells).toFixed(2)} · Y ${minY.toFixed(2)}–${(minY + heightCells).toFixed(2)}`,
      ],
      ['Vertical', `Z ${baseSteps.toFixed(2)}–${(baseSteps + heightSteps).toFixed(2)} steps`],
    ],
    controls: [
      {
        kind: 'checkbox',
        label: 'Occludes',
        path: [...path, 'occludes'],
        value: mass?.occludes ?? true,
      },
      // Bounded by the footprint block, which is what the manifest validator
      // measures a mass against.
      numberControl('Left · X', [...path, 'minX'], minX, {
        min: 0,
        max: sliderCeiling(footprintWidth - widthCells, minX, 0),
        step: 0.01,
        slider: true,
      }),
      numberControl('Back · Y', [...path, 'minY'], minY, {
        min: 0,
        max: sliderCeiling(footprintHeight - heightCells, minY, 0),
        step: 0.01,
        slider: true,
      }),
      numberControl('Width · X', [...path, 'widthCells'], widthCells, {
        min: 0.01,
        max: sliderCeiling(footprintWidth - minX, widthCells, 0.01),
        step: 0.01,
        slider: true,
      }),
      numberControl('Depth · Y', [...path, 'heightCells'], heightCells, {
        min: 0.01,
        max: sliderCeiling(footprintHeight - minY, heightCells, 0.01),
        step: 0.01,
        slider: true,
      }),
      numberControl('Base · Z', [...path, 'baseSteps'], baseSteps, {
        min: 0,
        max: 64,
        step: 0.25,
        slider: true,
      }),
      numberControl('Height · Z', [...path, 'heightSteps'], heightSteps, {
        min: 0,
        max: 64,
        step: 0.25,
        slider: true,
      }),
    ],
    buttons: [
      {
        label: 'Fit footprint',
        title: `Make mass ${index} cover the complete ${footprintWidth} × ${footprintHeight} footprint`,
        action: {
          type: 'set',
          path,
          value: {
            ...mass,
            minX: 0,
            minY: 0,
            widthCells: footprintWidth,
            heightCells: footprintHeight,
          },
        },
      },
      {
        label: '×',
        title: `Remove mass ${index}`,
        action: removeListItem(['lighting', 'shadowMasses'], index, massCount),
      },
    ],
  };
}

function emitterBlock(manifest: Readonly<AssetManifest>, index: number): ManifestControlGroup {
  const path = ['lighting', 'emitters', index] as const;
  const emitter = manifest.lighting?.emitters?.[index];
  const emitterCount = manifest.lighting?.emitters?.length ?? 0;
  const isSpot = emitter?.kind === 'spot';
  return {
    title: emitter?.id ?? `Emitter ${index}`,
    controls: [
      { kind: 'text', label: 'ID', path: [...path, 'id'], value: emitter?.id ?? '' },
      // Kind is not a field that can be set on its own: the schema requires an
      // aim and a cone the moment an emitter becomes a spot, and forbids
      // neither for a point. Writing the whole emitter carries its dependants
      // with it, so the switch lands in one valid step rather than none.
      {
        kind: 'options',
        label: 'Kind',
        path: [...path],
        value: emitter?.kind ?? 'point',
        options: EMITTER_KINDS.map((kind) => ({
          label: kind,
          value:
            kind === 'spot'
              ? {
                  ...emitter,
                  kind,
                  direction: emitter?.direction ?? { x: 1, y: 0 },
                  coneAngleDegrees: emitter?.coneAngleDegrees ?? 60,
                }
              : withoutKeys({ ...emitter, kind }, ['direction', 'coneAngleDegrees']),
        })),
      },
      numberControl('offset x', [...path, 'offset', 'x'], emitter?.offset.x ?? 0, { step: 0.05 }),
      numberControl('offset y', [...path, 'offset', 'y'], emitter?.offset.y ?? 0, { step: 0.05 }),
      numberControl('offset z', [...path, 'offset', 'z'], emitter?.offset.z ?? 0, { step: 0.05 }),
      {
        kind: 'color',
        label: 'Color',
        path: [...path, 'color'],
        value: emitter?.color ?? '#ffffff',
      },
      numberControl('intensity', [...path, 'intensity'], emitter?.intensity ?? 0.5, {
        min: 0.01,
        max: 1,
        step: 0.01,
        slider: true,
      }),
      numberControl('radius', [...path, 'radiusCells'], emitter?.radiusCells ?? 4, {
        min: 0.5,
        max: 64,
        step: 0.5,
        slider: true,
      }),
      {
        kind: 'checkbox',
        label: 'Casts shadows',
        path: [...path, 'castsShadows'],
        value: emitter?.castsShadows ?? false,
      },
      ...(isSpot
        ? [
            numberControl('aim x', [...path, 'direction', 'x'], emitter?.direction?.x ?? 1, {
              min: -1,
              max: 1,
              step: 0.05,
              slider: true,
            }),
            numberControl('aim y', [...path, 'direction', 'y'], emitter?.direction?.y ?? 0, {
              min: -1,
              max: 1,
              step: 0.05,
              slider: true,
            }),
            numberControl('cone', [...path, 'coneAngleDegrees'], emitter?.coneAngleDegrees ?? 60, {
              min: 10,
              max: 170,
              step: 1,
              slider: true,
            }),
          ]
        : []),
      ...(emitter?.activeBelowAmbient === undefined
        ? []
        : [
            numberControl(
              'burns below',
              [...path, 'activeBelowAmbient'],
              emitter.activeBelowAmbient,
              { min: 0, max: 1, step: 0.01, slider: true },
            ),
          ]),
    ],
    buttons: [
      ...(emitter?.activeBelowAmbient === undefined
        ? [
            {
              label: '+ ambient gate',
              title: 'Burn only below an ambient level',
              action: {
                type: 'set' as const,
                path: [...path, 'activeBelowAmbient'],
                value: 0.5,
              },
            },
          ]
        : [
            {
              label: '− ambient gate',
              title: 'Burn at any ambient level',
              action: { type: 'remove' as const, path: [...path, 'activeBelowAmbient'] },
            },
          ]),
      {
        label: '×',
        title: `Remove emitter ${index}`,
        action: removeListItem(['lighting', 'emitters'], index, emitterCount),
      },
    ],
  };
}

function lightingGroup(manifest: Readonly<AssetManifest>): ManifestControlGroup {
  const lighting = manifest.lighting;
  if (lighting === undefined) {
    return {
      title: 'Lighting',
      readouts: [['Lighting', 'none declared']],
      buttons: [
        {
          label: '+ lighting',
          title: 'Give this asset a lighting block',
          action: { type: 'set', path: ['lighting'], value: { castsShadow: false } },
        },
      ],
    };
  }

  const masses = lighting.shadowMasses ?? [];
  const emitters = lighting.emitters ?? [];
  const flatHeight = lighting.shadowHeightSteps;
  const emissive = lighting.emissive;
  return {
    title: 'Lighting',
    controls: [
      {
        kind: 'checkbox',
        label: 'Casts shadow',
        path: ['lighting', 'castsShadow'],
        value: lighting.castsShadow ?? false,
      },
    ],
    blocks: [
      {
        title: `Shadow masses · ${masses.length}`,
        role: 'shadow-masses',
        open: true,
        hint:
          masses.length > 0
            ? `Fit boxes to the visible volume. X/Y cover the footprint; Z is measured in elevation steps.${flatHeight === undefined ? '' : ` The ${flatHeight}-step flat fallback is inactive while masses exist.`}`
            : 'No boxes are defined. The flat fallback covers the complete footprint.',
        readouts:
          flatHeight === undefined
            ? []
            : [
                [
                  'Fallback status',
                  masses.length > 0
                    ? 'Inactive · shadow masses take priority'
                    : 'Active · covers the complete footprint',
                ],
              ],
        controls:
          flatHeight !== undefined
            ? [
                numberControl(
                  'Fallback height · Z',
                  ['lighting', 'shadowHeightSteps'],
                  flatHeight,
                  {
                    min: 0,
                    max: 64,
                    step: 1,
                    slider: true,
                  },
                ),
              ]
            : [],
        blocks: masses.map((_mass, index) => ({
          ...shadowMassBlock(manifest, index),
          open: true,
        })),
        buttons: [
          {
            label: '+ mass',
            title: 'Add a shadow mass',
            action: {
              type: 'set',
              path: ['lighting', 'shadowMasses', masses.length],
              value: defaultShadowMass(),
            },
          },
          ...(flatHeight === undefined
            ? [
                {
                  label: '+ flat fallback',
                  title: 'Add a simple full-footprint shadow for assets without masses',
                  action: {
                    type: 'set' as const,
                    path: ['lighting', 'shadowHeightSteps'],
                    value: 4,
                  },
                },
              ]
            : [
                {
                  label: '− flat fallback',
                  title: 'Remove the inactive flat fallback height',
                  action: {
                    type: 'remove' as const,
                    path: ['lighting', 'shadowHeightSteps'],
                  },
                },
              ]),
        ],
      },
      {
        title: 'Emissive glow',
        open: false,
        hint: 'A material glow visible at night. This does not illuminate nearby cells.',
        controls:
          emissive === undefined
            ? []
            : [
                {
                  kind: 'color' as const,
                  label: 'Color',
                  path: ['lighting', 'emissive', 'color'],
                  value: emissive.color,
                },
                numberControl(
                  'Intensity',
                  ['lighting', 'emissive', 'intensity'],
                  emissive.intensity,
                  {
                    min: 0,
                    max: 1,
                    step: 0.01,
                    slider: true,
                  },
                ),
              ],
        buttons: [
          emissive === undefined
            ? {
                label: '+ emissive glow',
                title: 'Make this asset glow',
                action: {
                  type: 'set' as const,
                  path: ['lighting', 'emissive'],
                  value: { color: '#ffb347', intensity: 0.3 },
                },
              }
            : {
                label: '− emissive glow',
                title: 'Stop this asset glowing',
                action: { type: 'remove' as const, path: ['lighting', 'emissive'] },
              },
        ],
      },
      {
        title: `Light emitters · ${emitters.length}`,
        open: false,
        hint: 'Point and spot lights that illuminate nearby cells.',
        blocks: emitters.map((_emitter, index) => ({
          ...emitterBlock(manifest, index),
          open: true,
        })),
        buttons: [
          {
            label: '+ emitter',
            title: 'Add a light emitter',
            action: {
              type: 'set',
              path: ['lighting', 'emitters', emitters.length],
              value: defaultLightEmitter(emitters.length),
            },
          },
        ],
      },
    ],
  };
}

function frameReadout(frame: { atlasId: string; regionId: string } | undefined): string {
  return frame === undefined ? '—' : `${frame.atlasId} : ${frame.regionId}`;
}

/**
 * The whole document as groups. Identity and frame references stay readouts:
 * an asset ID is what a chunk refers to and a frame reference is what an atlas
 * has to carry, so neither is a thing to discover by dragging.
 */
export function manifestControlGroups(
  manifest: Readonly<AssetManifest>,
): readonly ManifestControlGroup[] {
  return [
    {
      title: 'Identity',
      readouts: [
        ['Asset', manifest.assetId],
        ['Bundle', manifest.bundleId],
        ['Kind', manifest.kind],
        ['Schema', String(manifest.schemaVersion)],
        ['Frame', frameReadout(manifest.frame)],
        ['Height map', frameReadout(manifest.heightFrame)],
        ['Emissive map', frameReadout(manifest.emissiveFrame)],
      ],
    },
    presentationGroup(manifest),
    geometryGroup(manifest),
    renderPartsGroup(manifest),
    footprintGroup(manifest),
    lightingGroup(manifest),
  ];
}
