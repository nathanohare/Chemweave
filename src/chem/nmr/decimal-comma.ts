// A peak list written with decimal commas, "7,05 (d, J = 8,0 Hz, 2H), 2,10 (s, 3H)" or "170,5, 128,4", read as the
// same list with points. One reader for Check NMR Data and the SI Project.

import { pushAll } from '../../io/min-max';
import { MULTIPLET_LETTER, PEAK_DETAILS_START } from './frequency';
import { plainDelta } from './peak-details';

/** What stands after a number that is a coupling, a frequency, a temperature or an amount, or the start of a compound's name ("2,3-dimethyl"). */
const NO_SHIFT_AFTER = /^\s{0,3}(?:-?\s{0,3}[kMG]?Hz(?![A-Za-z])|[°º˚℃%]|(?:K|mm?ol|[mµ]?g|[mµ]?L|m?M|h|min|equiv|scans?)(?![A-Za-z])|-[A-Za-z(])/i;
/** What stands before a number that belongs to a label or a name: a letter ("H2,6"), a letter and a hyphen ("C-2,6"), but not a δ, δH or δC. */
const LABEL_BEFORE = /[\p{L}_]-?$/u;
const SHIFT_NAME_BEFORE = /δ[HC]?$/;
/** A proton peak's details: those of PEAK_DETAILS_START but a count of carbons, "(2C)". */
const PROTON_DETAILS = { test: (s: string): boolean => PEAK_DETAILS_START.test(s) && !/^\s{0,3}\d{1,3}\s{0,3}C/.test(s) };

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
 * What ends a peak list: another nucleus's NMR list, or the data an SI paragraph goes on with
 * (HRMS, MS, IR, a melting point, an optical rotation, Rf, an elemental analysis).
 */
// (Anal. and Rƒ end in a character that is no word character, so no \b after them: "Anal. Calcd";
// an elemental analysis also starts "anal. calcd", "Elemental analysis", "EA calcd" or a bare "Calcd for")
export const LIST_END = /\b(\d{1,3}[A-Z][a-z]?)(?:\s{0,8}\{[^{}]{0,40}\})?\s{0,8}NMR\b|\b(?:HRMS|HR-?MS|LRMS|ESI-?MS|MS|FT-?IR|IR|UV|Rf|R_f)\b|\b(?:[Aa]nal\.|Rƒ)|\b[Ee]lemental\s+[Aa]nalysis\b|\bEA\s+[Cc]alc|\b[Cc]alcd\.?\s+for\b|\b[Mm]\.?[Pp]\.?\s{0,8}(?:[:=]\s{0,8})?-?\d|\[α\]/g;

/**
 * A report with the decimal commas of its shifts as points, of the same length, each of its lists on its own: what comes before or after a
 * list ("Rf = 0.35", "HRMS … 137.0961", another nucleus's list) says nothing about how its shifts are written. A list is unchanged when its
 * commas are not plainly decimal ones: when a run such as "171,60,21" is a list of whole numbers, or when the numbers with one
 * comma don't outnumber the whole ones. One with a proton shift's size and a peak's details, "7,26 (s, 1H)", is a decimal in any list; a
 * single one of a carbon's size needs one decimal, "ppm" or a range, as "171,60" may be two carbons. Couplings, frequencies and what is in
 * brackets are left as written.
 */
export function decimalCommas(textIn: string): string {
  if (!/\d,\d/.test(textIn)) return textIn;
  const text = plainDelta(textIn);
  const inside = insideBrackets(text);
  const cuts = [0, ...[...text.matchAll(LIST_END)].map((m) => m.index).filter((i) => i > 0 && !inside[i]), text.length];
  const at: number[] = [];
  for (let k = 0; k + 1 < cuts.length; k++) pushAll(at, listCommas(text, inside, cuts[k], cuts[k + 1]));
  if (!at.length) return textIn;
  const out = at.map((i, k) => text.slice(k ? at[k - 1] + 1 : 0, i));
  return `${out.join('.')}.${text.slice(at[at.length - 1] + 1)}`;
}

/** The places of the decimal commas of the list from `from` to `to`. */
function listCommas(text: string, inside: Uint8Array, from: number, to: number): number[] {
  const at: number[] = [], certain: number[] = [];
  let whole = 0, sure = false, points = false;
  for (const m of text.slice(from, to).matchAll(/\d+(?:[.,]\d+)*/g)) {
    const i = from + m.index, end = i + m[0].length;
    if (inside[i]) continue;
    const before = text.slice(Math.max(0, i - 3), i), after = text.slice(end, end + 40);
    if (NO_SHIFT_AFTER.test(after) || (LABEL_BEFORE.test(before) && !SHIFT_NAME_BEFORE.test(before))) continue;
    const comma = m[0].indexOf(',');
    // (a number with a point, and a run with a second comma, "171,60,21")
    if (m[0].includes('.') || (comma >= 0 && m[0].includes(',', comma + 1))) { points = true; continue; }
    if (comma < 0) {
      if (!/^[A-Za-z]/.test(after)) whole++;
      continue;
    }
    // (a unit or a multiplicity's letter may be glued to it, "7,26ppm", "128,4d"; any other letter makes it no shift)
    if (/^[A-Za-z]/.test(after) && !/^ppm/.test(after) && !MULTIPLET_LETTER.test(after)) continue;
    const digits = m[0].length - comma - 1, proton = Number(m[0].slice(0, comma)) <= 20;
    // (three decimals only on a 1H shift, "7,263": "128,127" is two carbons)
    if (comma > 3 || digits > 3 || (digits === 3 && !proton)) { whole += 2; continue; }
    at.push(i + comma);
    const details = /^\s{0,3}\(/.exec(after);
    if (proton && details && PROTON_DETAILS.test(after.slice(details[0].length))) certain.push(i + comma);
    sure ||= (!proton && digits === 1) || /^\s{0,3}ppm/.test(after) || /^\s{0,3}[-‒–—−]\s{0,3}-?\d/.test(after);
  }
  return !points && at.length > whole && (at.length > 1 || sure) ? at : certain;
}
