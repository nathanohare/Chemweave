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
  // (the end trimmed by a loop, not an end-anchored pattern, which retries from each space of a long run)
  let end = text.length;
  while (end > 0 && (text[end - 1] === ' ' || text[end - 1] === '\r' || text[end - 1] === '\n')) end--;
  return /[\t\n]/.test(text.slice(0, end).replace(/^[^\S\t]+/, ''));
}

/**
 * A pasted block as rows of cells, with a single row's empty cells at its end left out: a row that
 * ends in a tab (Me, then nothing) from somewhere that isn't a spreadsheet, or a lone tab, must not
 * write an empty cell over the one after it. Empty cells inside a row, and at the end of one of
 * several rows, are kept (a block copied from a table keeps its blanks, as Excel's own paste does).
 * `blank` says whether a cell is empty; the rows are not changed.
 */
export function withoutTrailingBlanks<T>(rows: readonly (readonly T[])[], blank: (cell: T) => boolean): T[][] {
  if (rows.length !== 1) return rows.map((r) => [...r]);
  const row = [...rows[0]];
  while (row.length && blank(row[row.length - 1])) row.pop();
  return row.length ? [row] : [];
}
