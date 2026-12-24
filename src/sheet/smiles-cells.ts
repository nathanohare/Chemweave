// SMILES typed or pasted into a spreadsheet cell is drawn there as the structure (its SMILES
// shows in the formula bar, as for a structure drawn in the cell). Settings ▸ Preferences ▸
// Spreadsheets turns it off; Undo straight after puts the text back.

import { looksLikeSmiles } from '../kb/tables';

/** The choice in Settings ▸ Preferences (set by the program when settings load or change). */
export const smilesPrefs: { draw: boolean } = { draw: true };

/**
 * Is this cell text worth reading as SMILES? Only text with ring numbers, bonds or brackets
 * (COc1ccccc1, C=O, OB(O)c1ccccc1); words, numbers, formulas such as K2CO3 and compound codes
 * such as 1a pass this test only when they are also valid SMILES, which is checked after.
 */
export function smilesCandidate(text: string): boolean {
  const t = text.trim();
  return smilesPrefs.draw && t.length > 1 && !t.startsWith('=') && !t.startsWith("'") && looksLikeSmiles(t);
}

/** Headings in capitals that would also read as a plain chain of atoms ("CONC", "ION", "NO"). */
const HEADINGS = new Set(['NO', 'NOS', 'ION', 'IONS', 'CONC', 'CONCN', 'POS', 'ICON', 'ISO', 'BIO', 'SPIN', 'SNP']);

/**
 * Is this text a SMILES string rather than a heading? As looksLikeSmiles, and also a plain chain
 * of atoms (CCO, ClCCl), which that leaves out because a word can look like one: not a word used as
 * a heading (CONC), nor one with a halogen inside it, which has only one bond (INFO). In a cell under others (`below`), NO is hydroxylamine.
 */
export function writtenAsSmiles(text: string, below = false): boolean {
  const t = text.trim();
  return looksLikeSmiles(t) || (t.length > 1 && (below || !HEADINGS.has(t)) && /^(?:Cl|Br|[FI])?[BCNOPS]*(?:Cl|Br|[FI])?$/.test(t));
}
