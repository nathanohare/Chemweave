// Text typed or pasted as a structure: a molfile, or a SMILES string (one word, or a CXSMILES:
// the SMILES and its |…| extras). Anything else
// may be a name, which is read elsewhere (main.ts, nameToMolfile).

import { cxMatch } from './reaction-io';

/** The molfile for a molfile or SMILES string, or null when the text is neither. */
export async function molfileOrSmiles(text: string, smilesToMol: (smiles: string) => Promise<string | null>): Promise<string | null> {
  // a molfile keeps its first lines (its name line may be blank), so it is not trimmed
  if (text.includes('M  END')) return text;
  const t = text.trim();
  // (a CXSMILES is the SMILES, a space and its |…| extras: enhanced stereo, coordinates)
  const cx = cxMatch(t);
  if (cx && !cx[3]) return smilesToMol(`${cx[1]} |${cx[2]}|`).catch(() => null);
  if (!t || /\s/.test(t)) return null;
  return smilesToMol(t).catch(() => null);
}

/**
 * Whether the molfile for typed or pasted text is that text itself, a molfile someone has (not one
 * the engine wrote for a SMILES): its "either" double bonds are drawn crossed, as a molfile pasted
 * on the Canvas or opened draws them. Asked before a 3-D molfile is laid out flat, so the flat one
 * is read as the file it came from, as a Canvas paste reads it.
 */
export function ownMolfile(text: string, mb: string | null): boolean {
  return !!mb && mb === text && text.includes('M  END');
}

/**
 * Clipboard text ready to be read as a structure. A molfile keeps its leading lines (its title
 * line may be blank, and the lines after it are found by position), so only its end is trimmed;
 * anything else (a SMILES string) is trimmed all round.
 */
export function clipboardChemistryText(text: string): string {
  // (trimEnd, not an end-anchored pattern, which retries from each space of a long run)
  return text.includes('M  END') ? text.trimEnd() : text.trim();
}

/**
 * Text typed or pasted in a Name or SMILES box ready to be read: a molfile as clipboardChemistryText
 * keeps it; anything else trimmed, with its line breaks dropped as a one-line box drops them, so a
 * SMILES or name that wrapped where it was copied from is read as one line.
 */
export function typedChemistryText(text: string): string {
  return text.includes('M  END') ? clipboardChemistryText(text) : text.trim().replace(/\r\n|\r|\n/g, '');
}
