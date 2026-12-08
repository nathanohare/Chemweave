// Pasted text that is cells copied from a table (Excel, a Chemweave table) rather than one cell's
// worth of text, for the grids that take a block of cells and the boxes that take one.

/**
 * Whether plain pasted text is a block of cells: a tab or a line break inside it. The spaces and
 * line breaks round it are dropped first (one cell copied from Excel comes with a line break
 * after it), but not a tab it starts or ends with: a row that starts with an empty cell starts
 * with a tab, and one that ends with an empty cell (Me, then nothing) ends with one, which still
 * makes it cells.
 */
export function isCellBlock(text: string): boolean {
  return /[\t\n]/.test(text.replace(/^[^\S\t]+/, '').replace(/[ \r\n]+$/, ''));
}
