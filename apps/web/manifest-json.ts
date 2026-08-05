/**
 * Serializes a manifest the way the checked-in manifests are written: an object
 * or array stays on one line while it fits the formatter's line width, and
 * breaks apart when it does not.
 *
 * `JSON.stringify(value, undefined, 2)` cannot do this — it expands every
 * object, turning a saved footprint cell into four lines and a two-number edit
 * into a hundred-line diff. The repo's formatter will not put them back either:
 * it keeps an object however it was handed one. So the shape has to be right
 * when it is written.
 */

/**
 * `formatter.lineWidth` in biome.json: what this prints is what the formatter
 * would leave alone, so a save never shows up as a lint failure.
 *
 * It is not what the checked-in manifests are, quite. The formatter breaks an
 * overflowing line but leaves a hand-split object split, so a manifest can
 * carry expansions nothing derives — one keeps a two-key emissive block across
 * four lines that measures 57 columns joined up. Those collapse the first time
 * their asset is saved, once.
 */
export const MANIFEST_LINE_WIDTH = 100;

const INDENT = '  ';

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** One line, however long: the candidate an inline decision is measured against. */
function inlineJson(value: unknown): string {
  if (Array.isArray(value)) {
    return value.length === 0 ? '[]' : `[${value.map(inlineJson).join(', ')}]`;
  }
  if (isPlainObject(value)) {
    const entries = Object.entries(value).filter(([, item]) => item !== undefined);
    return entries.length === 0
      ? '{}'
      : `{ ${entries.map(([key, item]) => `${JSON.stringify(key)}: ${inlineJson(item)}`).join(', ')} }`;
  }
  return JSON.stringify(value) ?? 'null';
}

/**
 * `column` is what has already been printed on this line — the indent plus the
 * key the value follows — because that is what decides whether the value's own
 * single-line form still fits.
 */
function printJson(value: unknown, depth: number, column: number): string {
  const inline = inlineJson(value);
  // The comma this value may be followed by is part of the line it lands on.
  if (column + inline.length + 1 <= MANIFEST_LINE_WIDTH) {
    return inline;
  }

  const indent = INDENT.repeat(depth + 1);
  const closingIndent = INDENT.repeat(depth);

  if (Array.isArray(value)) {
    const items = value.map((item) => `${indent}${printJson(item, depth + 1, indent.length)}`);
    return `[\n${items.join(',\n')}\n${closingIndent}]`;
  }

  if (isPlainObject(value)) {
    const items = Object.entries(value)
      .filter(([, item]) => item !== undefined)
      .map(([key, item]) => {
        const prefix = `${indent}${JSON.stringify(key)}: `;
        return `${prefix}${printJson(item, depth + 1, prefix.length)}`;
      });
    return `{\n${items.join(',\n')}\n${closingIndent}}`;
  }

  // A scalar too long for the line has nowhere to break; it goes as it is.
  return inline;
}

export function formatManifestJson(value: unknown): string {
  return `${printJson(value, 0, 0)}\n`;
}
