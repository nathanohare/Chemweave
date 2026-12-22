// A peak list written with decimal commas, "7,05 (d, J = 8,0 Hz, 2H), 2,10 (s, 3H)" or "170,5, 128,4", read as the
// same list with points. One reader for Check NMR Data and the SI Project.

import { MULTIPLET_LETTER, PEAK_DETAILS_START } from './frequency';
import { plainDelta } from './peak-details';

/** What stands after a number that is a coupling, a frequency or a temperature, or the start of a compound's name ("2,3-dimethyl"). */
const NO_SHIFT_AFTER = /^\s{0,3}(?:-?\s{0,3}[kMG]?Hz(?![A-Za-z])|[°º˚℃]|K(?![A-Za-z])|-[A-Za-z(])/i;
/** What stands before a number that belongs to a label or a name: a letter ("H2,6"), a letter and a hyphen ("C-2,6"), but not a δ, δH or δC. */
const LABEL_BEFORE = /[\p{L}_]-?$/u;
const SHIFT_NAME_BEFORE = /δ[HC]?$/;

/** The places inside a pair of brackets of any kind (one never closed doesn't count), but for a label's own shift, "C1 (170,5)". */
function insideBrackets(t: string): Uint8Array {
  const inside = new Uint8Array(t.length), change = new Int32Array(t.length + 1);
  const open: { at: number; ch: string }[] = [];
  const closes: Record<string, string> = { ')': '(', ']': '[', '}': '{' };
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (ch === '(' || ch === '[' || ch === '{') { open.push({ at: i, ch }); continue; }
    if (!closes[ch] || open[open.length - 1]?.ch !== closes[ch]) continue;
    const from = open.pop()!.at;
    // (a label before it, and nothing but one number in it)
    if (ch === ')' && i - from < 16 && /[A-Za-z]\d{0,3}'?\s?$/.test(t.slice(Math.max(0, from - 6), from)) && /^\(\s?-?\d+,\d+\s?$/.test(t.slice(from, i))) continue;
    change[from]++;
    change[i + 1]--;
  }
  for (let i = 0, depth = 0; i < t.length; i++) {
    depth += change[i];
    if (depth) inside[i] = 1;
  }
  return inside;
}

/**
 * One peak list with its shifts' decimal commas as points, of the same length; unchanged when its commas are not plainly
 * decimal ones: when a shift is written with a point, when a run such as "171,60,21" is a list of whole numbers, or
 * when the numbers with one comma don't outnumber the whole ones. A single one, "7,26 (s, 1H)", needs a peak's details, "ppm"
 * or a range after it, as "171,60" may be two carbons. Couplings, frequencies and what is in brackets are left as written.
 */
export function decimalCommas(textIn: string): string {
  if (!/\d,\d/.test(textIn)) return textIn;
  const text = plainDelta(textIn);
  const inside = insideBrackets(text);
  const at: number[] = [];
  let whole = 0, sure = false;
  for (const m of text.matchAll(/\d+(?:[.,]\d+)*/g)) {
    const i = m.index, end = i + m[0].length;
    if (inside[i]) continue;
    const before = text.slice(Math.max(0, i - 3), i), after = text.slice(end, end + 40);
    if (NO_SHIFT_AFTER.test(after) || (LABEL_BEFORE.test(before) && !SHIFT_NAME_BEFORE.test(before))) continue;
    const comma = m[0].indexOf(',');
    if (comma < 0) {
      if (m[0].includes('.')) return textIn;
      if (!/^[A-Za-z]/.test(after)) whole++;
      continue;
    }
    // (a second comma, "171,60,21", or a comma and a point)
    if (/[.,]/.test(m[0].slice(comma + 1))) return textIn;
    // (a unit or a multiplicity's letter may be glued to it, "7,26ppm", "128,4d"; any other letter makes it no shift)
    if (/^[A-Za-z]/.test(after) && !/^ppm/.test(after) && !MULTIPLET_LETTER.test(after)) continue;
    const digits = m[0].length - comma - 1;
    // (three decimals only on a 1H shift, "7,263": "128,127" is two carbons)
    if (comma > 3 || digits > 3 || (digits === 3 && Number(m[0].slice(0, comma)) > 20)) { whole += 2; continue; }
    at.push(i + comma);
    const details = /^\s{0,3}\(/.exec(after);
    sure ||= /^\s{0,3}ppm/.test(after) || /^\s{0,3}[-‒–—−]\s{0,3}-?\d/.test(after) || (!!details && PEAK_DETAILS_START.test(after.slice(details[0].length)));
  }
  if (!at.length || at.length <= whole || (at.length === 1 && !sure)) return textIn;
  const out = [...at.keys()].map((k) => text.slice(k ? at[k - 1] + 1 : 0, at[k]));
  return `${out.join('.')}.${text.slice(at[at.length - 1] + 1)}`;
}
