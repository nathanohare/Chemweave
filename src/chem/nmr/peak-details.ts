export const MULT_WORD = /^(?:(br\.?|broad|app\.?|apparent|ap)\s*)?(s|d|t|q|p|quint|quin|pent|sext|sex|sept|hept|m|[dtq]{2,5})(?![a-z])/i;

/** A leading lowercase multiplicity glued to an atom count, as in "s3H". */
export function compactMultiplicity(details: string): string {
  const token = MULT_WORD.exec(details)?.[0] ?? '';
  return /[a-z]$/.test(token) && /^\d+(?:\.\d+)?\s*[HC]\b/.test(details.slice(token.length)) ? token : '';
}

/** Read a count on its own, after a compact multiplicity, or after x in "2x1H". */
export function peakCount(details: string, unit: 'H' | 'C'): number | null {
  const text = details.trimStart();
  const count = text.slice(compactMultiplicity(text).length);
  const m = unit === 'H' ? /(?:^|[^A-WYZa-wyz\d.])(\d+(?:\.\d+)?)\s*H\b/.exec(count) : /(?:^|[^A-WYZa-wyz\d.])(\d+)\s*C\b/.exec(count);
  return m ? Number(m[1]) : null;
}
