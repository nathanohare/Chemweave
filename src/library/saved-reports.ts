// The measured peak reports kept with a compound in the library (NMR ▸ Check Data ▸ From Library).

import { compoundsBySmiles } from './library';
import type { Library } from './library-store';

/**
 * The measured peak reports saved with the compound of this SMILES (and drawn as this molfile's isomer), newest first. When there are none
 * and the library couldn't be read, it may hold one all the same: that is thrown, saying why, rather
 * than taken for none saved. A save that failed doesn't matter here: what was read is known.
 */
export function measuredReports(lib: Pick<Library, 'now' | 'unreadWhy'>, smiles: string, molfile = ''): string[] {
  // (a compound kept twice may hold one report twice: it is listed once)
  const got = [...new Set(compoundsBySmiles(lib.now, smiles, molfile).flatMap((c) => c.spectra ?? []).filter((x) => x.kind === 'measured').sort((a, b) => b.saved - a.saved).map((x) => x.text))];
  if (!got.length && lib.unreadWhy) throw new Error(lib.unreadWhy);
  return got;
}
