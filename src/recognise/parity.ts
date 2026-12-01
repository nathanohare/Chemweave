// Whether two reads of one picture (the native model and the WebAssembly one, in the desktop
// app's self-test) agree: the same atoms (the reader's SMILES and symbols) and the same bonds
// between each pair, wedges and hashes included. The SMILES alone is only the atoms the decoder
// wrote down; the bonds, and with them the stereochemistry, come from the bond reader after it.

import type { ReadGraph } from './molscribe';

export function sameReading(a: ReadGraph, b: ReadGraph): boolean {
  if (!a.smiles || a.smiles !== b.smiles) return false;
  if (a.symbols.length !== b.symbols.length || a.symbols.some((s, i) => s !== b.symbols[i])) return false;
  if (a.edges.length !== b.edges.length) return false;
  return a.edges.every((row, i) => row.length === b.edges[i].length && row.every((t, j) => t === b.edges[i][j]));
}
