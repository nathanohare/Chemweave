// Text typed or pasted as a structure: a molfile, or a SMILES string (one word, or a CXSMILES:
// the SMILES and its |…| extras). Anything else
// may be a name, which is read elsewhere (main.ts, nameToMolfile).

import { cxSmiles } from './reaction-io';

/** The molfile for a molfile or SMILES string, or null when the text is neither. */
export async function molfileOrSmiles(text: string, smilesToMol: (smiles: string) => Promise<string | null>): Promise<string | null> {
  // a molfile keeps its first lines (its name line may be blank), so it is not trimmed
  if (text.includes('M  END')) return text;
  const t = text.trim();
  // (a CXSMILES is the SMILES, a space and its |…| extras: enhanced stereo, coordinates)
  const cx = cxSmiles(t);
  if (cx) return smilesToMol(`${cx.smiles} |${cx.extras}|`).catch(() => null);
  if (!t || /[\s|]/.test(t)) return null;
  return smilesToMol(t).catch(() => null);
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
