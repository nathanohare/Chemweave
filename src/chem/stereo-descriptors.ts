// The letters of a bracketed set of stereodescriptors that are printed in italics: (2S), (1R,3aS),
// (2E,4Z), (R*,S*), and the pseudoasymmetric r and s after a locant, as in (1r,4r) (IUPAC 2013
// Recommendations, P-91.2.1.1: CIP stereodescriptors are written in italics). One reader for
// every place that italicizes a name: names made by the namer, SI titles and typed text.

/**
 * The places, in `inner` (the text between a set's brackets), of its descriptor letters: the last
 * letter of each comma-separated item, past any `*` (a letter before it is part of the locant, as
 * the a of 3aS), or both of a racemate's RS and SR (P-91.2.1.1). A lower-case r or s counts only after a locant ((1r), not (s), which is a state
 * symbol in typed text), unless `bareLower` (names the namer writes, which have no state symbols).
 */
export function descriptorLetters(inner: string, bareLower = false): number[] {
  const out: number[] = [];
  let from = 0;
  for (const item of inner.split(',')) {
    const t = item.trimEnd();
    let i = t.length - 1;
    if (t[i] === '*') i--;
    const c = t[i] ?? '';
    // (a racemate's pair, 1RS and 2SR: both letters)
    if (/^\s*(?:\d+[a-z]?[′″']*)?(?:RS|SR)$/.test(t)) { out.push(from + i - 1, from + i); from += item.length + 1; continue; }
    const locant = t.slice(0, i).trim();
    if (/^[RSEZ]$/.test(c) && /^(?:\d+[a-z]?[′″']*)?$/.test(locant)) out.push(from + i);
    else if (/^[rs]$/.test(c) && (/^\d+[a-z]?[′″']*$/.test(locant) || (bareLower && !locant))) out.push(from + i);
    from += item.length + 1;
  }
  return out;
}
