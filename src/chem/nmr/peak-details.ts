/** Multiplicities as written in any case: s, d, dd, ddt, quint, sept, m … */
const MULT_ANY = /^(?:(br\.?|broad|app\.?|apparent|ap)\s*)?(s|d|t|q|p|quint|quin|pent|sext|sex|sept|hept|m|[dtq]{2,5})(?![a-z])/i;
/** Octets, nonets and compound multiplicities with a p, sext, sept, oct or non part (dsept, dp, dquint,
 *  quintd, as the predicted table writes them): lower case only, so a label in a peak's brackets, such
 *  as "Oct", "Non", "Pd" or "Pt", is not read as one. */
const MULT_LOWER = /^(?:([Bb][Rr]\.?|[Bb]road|[Aa]pp\.?|[Aa]pparent|[Aa]p)\s*)?(oct|non|(?:sext|sept|oct|non|quint|quin|pent|hept|sex|[dtqp]){2,5})(?![A-Za-z])/;

/** A multiplicity at the start of a peak's details: [0] the whole, [1] br/app, [2] the multiplicity. */
export const MULT_WORD = { exec: (s: string): RegExpExecArray | null => MULT_ANY.exec(s) ?? MULT_LOWER.exec(s) };

/** The parts of a multiplicity, each in the predicted table's spelling: "dquint" is d then p, "sex" is sext. */
export function multParts(w: string): string[] {
  const same: Record<string, string> = { quint: 'p', quin: 'p', pent: 'p', hept: 'sept', sex: 'sext' };
  return (w.toLowerCase().match(/sext|sept|oct|non|quint|quin|pent|hept|sex|[a-z]/g) ?? []).map((x) => same[x] ?? x);
}

/** A leading multiplicity glued to an atom count, as in "s3H" or "S3H". */
export function compactMultiplicity(details: string): string {
  const token = MULT_WORD.exec(details)?.[0] ?? '';
  return /[a-z]$/i.test(token) && /^\d+(?:\.\d+)?\s*[HC]\b/.test(details.slice(token.length)) ? token : '';
}

/** Read a count on its own, after a compact multiplicity, or after x in "2x1H". */
export function peakCount(details: string, unit: 'H' | 'C'): number | null {
  const text = details.trimStart();
  // (the nuclei a coupling is between, J(13C,19F) or J(1H,1H), name no count of atoms)
  const count = text.slice(compactMultiplicity(text).length).replace(/J\s*\([^()]*\)/g, 'J');
  const m = unit === 'H' ? /(?:^|[^A-WYZa-wyz\d.])(\d+(?:\.\d+)?)\s*H\b/.exec(count) : /(?:^|[^A-WYZa-wyz\d.])(\d+)\s*C\b/.exec(count);
  if (m) return Number(m[1]);
  // (a count written as a product, "128.5 (2 × C)")
  const times = unit === 'H' ? /(?:^|[^\w.])(\d+)\s*[×x]\s*H\b/.exec(count) : /(?:^|[^\w.])(\d+)\s*[×x]\s*C\b/.exec(count);
  return times ? Number(times[1]) : null;
}
