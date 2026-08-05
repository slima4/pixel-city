/**
 * A 3 x 5 pixel font, enough to label a generated reference image.
 *
 * Drawing text into a PNG needs either a font dependency or a small table of
 * glyphs. The table is smaller than the dependency and it renders on the pixel
 * grid by construction, which is what a sheet of exact pixel measurements
 * wants — an antialiased label beside a 56-pixel bar invites the reader to
 * doubt whether the bar is exact either.
 *
 * Uppercase, digits, and the punctuation labels actually use. Unknown
 * characters draw as blank rather than throwing, so a label can never break the
 * build over a stray character.
 */
const GLYPHS = {
  A: '111101111101101',
  B: '110101110101110',
  C: '111100100100111',
  D: '110101101101110',
  E: '111100110100111',
  F: '111100110100100',
  G: '111100101101111',
  H: '101101111101101',
  I: '111010010010111',
  J: '001001001101111',
  K: '101101110101101',
  L: '100100100100111',
  M: '101111111101101',
  N: '101111111111101',
  O: '111101101101111',
  P: '111101111100100',
  Q: '111101101111001',
  R: '111101110101101',
  S: '111100111001111',
  T: '111010010010010',
  U: '101101101101111',
  V: '101101101101010',
  W: '101101111111101',
  X: '101101010101101',
  Y: '101101010010010',
  Z: '111001010100111',
  0: '111101101101111',
  1: '010110010010111',
  2: '111001111100111',
  3: '111001111001111',
  4: '101101111001001',
  5: '111100111001111',
  6: '111100111101111',
  7: '111001001001001',
  8: '111101111101111',
  9: '111101111001111',
  '.': '000000000000010',
  '-': '000000111000000',
  '/': '001001010100100',
  ' ': '000000000000000',
};

export const GLYPH_WIDTH = 3;
export const GLYPH_HEIGHT = 5;
/** One blank column between glyphs, so a cell of text is four pixels wide. */
export const GLYPH_ADVANCE = GLYPH_WIDTH + 1;

/** Width in pixels a string occupies at the given scale. */
export function textWidth(text, scale = 1) {
  return text.length === 0 ? 0 : (text.length * GLYPH_ADVANCE - 1) * scale;
}

/**
 * Draws text with its top-left at (x, y) through a caller-supplied plot
 * function, so this stays independent of any particular canvas representation.
 */
export function drawText(plot, x, y, text, scale = 1) {
  for (const [index, character] of [...text.toUpperCase()].entries()) {
    const glyph = GLYPHS[character];
    if (glyph === undefined) {
      continue;
    }
    const originX = x + index * GLYPH_ADVANCE * scale;
    for (let row = 0; row < GLYPH_HEIGHT; row += 1) {
      for (let column = 0; column < GLYPH_WIDTH; column += 1) {
        if (glyph[row * GLYPH_WIDTH + column] !== '1') {
          continue;
        }
        for (let dy = 0; dy < scale; dy += 1) {
          for (let dx = 0; dx < scale; dx += 1) {
            plot(originX + column * scale + dx, y + row * scale + dy);
          }
        }
      }
    }
  }
}
