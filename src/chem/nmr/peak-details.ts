export const MULT_WORD = /^(?:(br\.?|broad|app\.?|apparent|ap)\s*)?(s|d|t|q|p|quint|quin|pent|sext|sex|sept|hept|oct|non|m|(?:sext|sept|oct|non|[dtqp]){2,5})(?![a-z])/i;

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
