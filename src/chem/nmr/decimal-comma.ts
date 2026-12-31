// A peak list written with decimal commas, "7,05 (d, J = 8,0 Hz, 2H), 2,10 (s, 3H)" or "170,5, 128,4", read as the
// same list with points. One reader for Check NMR Data and the SI Project.

import { pushAll } from '../../io/min-max';
import { MULTIPLET_LETTER, PEAK_DETAILS_START } from './frequency';
import { plainDelta } from './peak-details';

/** What stands after a number that is a coupling, a frequency, a temperature or an amount, or the start of a compound's name ("2,3-dimethyl"). */
const NO_SHIFT_AFTER = /^\s{0,3}(?:-?\s{0,3}[kMG]?Hz(?![A-Za-z])|[°º˚℃%]|(?:K|mm?ol|[mµ]?g|[mµ]?L|m?M|h|min|equiv|scans?)(?![A-Za-z])|-[A-Za-z(])/i;
/** A multiplet's letter, "7,20 m (5H)", "7,20 m, 2,10 s": no molar, which is a capital. */
const MULTIPLET_AFTER = /^\s{0,3}m\s{0,3}(?:[,;(]|\d{1,3}\s?H|$)/;
/** What stands before a number that belongs to a label or a name: a letter ("H2,6"), a letter and a hyphen ("C-2,6"), but not a δ, δH or δC. */
const LABEL_BEFORE = /[\p{L}_]-?$/u;
const SHIFT_NAME_BEFORE = /δ[HC]?$/;
/** A proton peak's details: those of PEAK_DETAILS_START but a count of carbons, "(2C)". */
const PROTON_DETAILS = { test: (s: string): boolean => PEAK_DETAILS_START.test(s) && !/^\s{0,3}\d{1,3}\s{0,3}C/.test(s) };

/** Mass numbers written raised, "¹³C NMR", as plain digits. */
const RAISED = '⁰¹²³⁴⁵⁶⁷⁸⁹';
const plainRaised = (t: string): string => t.replace(/[⁰¹²³⁴-⁹]/g, (c) => String(RAISED.indexOf(c)));
/** An optical rotation whose [α] the SI Project's reader has blanked: "D = +12.5", "20 D −8.1", "D 12.5 (c 1.0", but not an atom's label, "D-2: 58,35" or "ring D: 128,4". */
const ROTATION = /(?:^|[^\p{L}\d])(?:\d{2}\s{0,3})?D\s{0,3}(?:\d{2}\s{0,3})?(?:=\s{0,3}[+\-−–]?|(?::\s{0,3})?\+|(?=(?::\s{0,3})?[+\-−–]?\s?\d{1,4}(?:[.,]\d{1,3})?\s?(?:°|\(c\b))(?::\s{0,3})?[+\-−–]?|[\-−–](?=\s?\d{1,4}\.\d))\s?\d/gu;
/** Only a dash between two numbers, "7,26–7,20", "7,26 ppm – 7,20 ppm", "−0,05–−0,10" or "7,26 to 7,20": they are the ends of one range. */
const RANGE_DASH = /^\s{0,3}(?:ppm\s{0,3})?(?:[-‐-―−~]|to\s)\s{0,3}[-−–]?$/;

/** The shift at the start of a label's bracket, "(170,5)", "(170,5 ppm, C=O", "(128,4, 2×C", "(7,26–7,20, 2H, m": never one of several, "(170,5, 128,4)". */
const LABELED_SHIFT = /^\(\s?[-−–]?\d+,\d+(?:\s?[-‒–—−]\s?\d+,\d+)?(?=\s{0,3}(?:ppm\s{0,3})?(?:\)|,\s{0,3}(?:\d{1,2}\s?(?:[x×]\s?)?(?!Hz)[A-Z]|[^()\s\d])))/;

/** The places inside a pair of brackets of any kind (one never closed doesn't count), but for a label's own shift, "C1 (170,5)" or "C1 (170,5 ppm)". */
function insideBrackets(t: string): Uint8Array {
  const inside = new Uint8Array(t.length), change = new Int32Array(t.length + 1);
  const open: { at: number; ch: string }[] = [];
  const closes: Record<string, string> = { ')': '(', ']': '[', '}': '{' };
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (ch === '(' || ch === '[' || ch === '{') { open.push({ at: i, ch }); continue; }
    if (!closes[ch] || open[open.length - 1]?.ch !== closes[ch]) continue;
    const from = open.pop()!.at;
    // (a label before it, "C1" or "C-1": the shift its bracket starts with is the list's, with nothing, its group, its count or a peak's
    // details after it, "C1 (170,5 ppm, C=O)", "C2 (128,4, 2×C)", "H-2 (7,26, 2H, d, J = 8,0 Hz)")
    const head = ch === ')' && /(?:[A-Za-z][23]?[-‐‑]?\d{0,3}['′″]?|[①-⑳])\s?$/.test(t.slice(Math.max(0, from - 8), from)) ? LABELED_SHIFT.exec(t.slice(from, Math.min(i + 1, from + 40))) : null;
    change[head ? from + head[0].length : from]++;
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
 * (HRMS, MS, an m/z or exact mass, an ion with its mass of four decimals, "[M+H]+ 123.0441" or "123.0441 [M+H]+", never one that names a peak, "54.0 [C4H9N]+, 21.0", IR, a melting point, an optical rotation, Rf, an elemental analysis).
 */
// (Anal. and Rƒ end in a character that is no word character, so no \b after them: "Anal. Calcd";
// an elemental analysis also starts "anal. calcd", "Elemental analysis", "EA calcd" or a bare "Calcd for")
export const LIST_END = /\b(\d{1,3}[A-Z][a-z]?)(?:\s{0,8}\{[^{}]{0,40}\})?\s{0,8}(?:[-‐-―]\s{0,3})?NMR\b|\b(?:HRMS|HR-?MS|LRMS|ESI-?MS|MS|FT-?IR|IR|UV|Rf|R_f)\b|\b(?:[Aa]nal\.|Rƒ)|\b[Rr]etention(?:\s{1,3}(?:times?|volume|factor)\b|\s{0,3}[:=]?\s{0,3}\d)|\b[Ee]lemental\s+[Aa]nalysis\b|\bEA\s+[Cc]alc|\b[Cc]alcd\.?\s+for\b|\b[Ff]ound\s{0,3}(?:[:=]\s{0,3}C\b|(?:[:=]\s{0,3})?\d{2,4}[.,]\d{4})|\b[Mm]\.?[Pp]\.?\s{0,8}(?:[:=]\s{0,8})?-?\d|\[[αa]\](?=\s?[_^]?\s?(?:[D\d]|[⁰¹²³⁴-⁹]))|\b[Ss]pecific\s{1,3}rotation\b(?=[^\d\n;.]{0,20}\d)|α\s?(?:\^\{?\d{2}\}?\s?)?[_^]\{?D|α\s?[⁰¹²³⁴-⁹]{2}\s?[₀-₉]{3}|α\s?\(\s?\d{2}\s?°C|\(\d?M\s?[+\-−]\s?[A-Z][A-Za-z\d]{0,8}\)\s?[+\-−⁺⁻](?=\s{0,3}(?:[:=]\s{0,3})?\d{2,4}[.,]\d{4}(?!\d))|\b(?:M|ESI)\s?[+⁺•·]{1,2}(?=\s{0,3}(?:[:=]\s{0,3})?\d{2,4}[.,]\d{4}(?!\d))|\bm\/z\b|\b[Ee]xact\s{1,3}[Mm]ass\b|ν(?:̃|~)?\s?(?:_?\{?max\}?)?\s?(?:\([^()]{1,12}\)\s?|\/\s?cm\s?(?:[−–-]\s?1|⁻¹)\s?)?[=:]?\s?(?=\d{3,4}(?![\d.]|\s{0,3}[kMG]?Hz))|α\s?(?:_?\d\d|[⁰¹²³⁴-⁹]{2})?[\s_]?D(?=\s?(?:[\d=:+]|[-−–]\s?\d|[⁰¹²³⁴-⁹]))|α\s?_?(?:\d\d|[⁰¹²³⁴-⁹]{2})\s?_?(?:589|578|546|436|405|365|₄₀₅|₅₈₉|₅₇₈|₅₄₆|₄₃₆|₃₆₅)(?!\d|\s?nm)|\[(?:\d?M(?:H?\](?=\s?[+\-−•·⁺⁻])|\s?[+\-−][^[\]]{0,14}\])|C\d{1,3}H\d{1,3}[A-Za-z\d]{0,30}\](?=\s?[+\-−⁺⁻]))(?=[^\n;]{0,40}?[^\d.]\d{2,4}\.\d{4}(?!\d))|\b(?:\d{2,4}\.\d{4,5}|(?:2[6-9]\d|[3-9]\d\d|\d{4})\.\d{1,3})(?=\s{0,3}(?:\(\s{0,3})?\[(?:\d?M(?:H?\](?=\s?[+\-−•·⁺⁻])|\s?[+\-−][^[\]]{0,14}\])|C\d{1,3}H\d{1,3}[A-Za-z\d]{0,30}\](?=\s?[+\-−⁺⁻])))/g;

/**
 * A report with the decimal commas of its shifts as points (and an italic δ as a plain one), each of its lists on its own: what comes before or after a
 * list ("Rf = 0.35", "HRMS … 137.0961", another nucleus's list) says nothing about how its shifts are written. A list is unchanged when its
 * commas are not plainly decimal ones: when a run such as "171,60,21" is a list of whole numbers, or when the numbers with one
 * comma don't outnumber the whole ones. One with a proton shift's size and a peak's details, "7,26 (s, 1H)", is a decimal in any list, and so is the other end of its range, "7,26–7,20 (m, 5H)"; a
 * single one of a carbon's size needs one decimal, "ppm" or a range, as "171,60" may be two carbons. Couplings, frequencies and what is in
 * brackets are left as written.
 */
export function decimalCommas(textIn: string): string {
  if (!/\d,\d/.test(textIn)) return textIn;
  const text = plainDelta(textIn);
  const inside = insideBrackets(text);
  // ([α]D and (M+H)+ are brackets themselves: it counts when what stands before it is outside one)
  const ends = [...plainRaised(text).matchAll(LIST_END)].filter((m) => !(/^[[(]/.test(m[0]) ? inside[m.index - 1] && !/[)\]}]/.test(text[m.index - 1]) : inside[m.index])).map((m) => m.index);
  for (const m of plainRaised(text).matchAll(ROTATION)) if (!inside[m.index]) ends.push(m.index);
  const cuts = [0, ...ends.filter((i) => i > 0).sort((x, y) => x - y), text.length];
  const at: number[] = [];
  for (let k = 0; k + 1 < cuts.length; k++) pushAll(at, listCommas(text, inside, cuts[k], cuts[k + 1]));
  if (!at.length) return textIn;
  const out = at.map((i, k) => text.slice(k ? at[k - 1] + 1 : 0, i));
  return `${out.join('.')}.${text.slice(at[at.length - 1] + 1)}`;
}

/** Whether what follows a number is a proton peak's details in brackets, "(s, 1H)" or "ppm (s, 1H)". */
const peakDetails = (after: string): boolean => {
  const open = /^\s{0,3}(?:ppm\s{0,3})?\(/.exec(after);
  return !!open && PROTON_DETAILS.test(after.slice(open[0].length));
};

const decimal = (t: string): number => Number(t.replace(',', '.'));

/** The places of the decimal commas of the list from `from` to `to`. */
function listCommas(text: string, inside: Uint8Array, from: number, to: number): number[] {
  const at: number[] = [], certain: number[] = [];
  let whole = 0, sure = false, points = false;
  // the number before this one, when it may be a shift: where it ends, and its comma (-1 for none)
  let last = { start: -1, end: -1, comma: -1 };
  for (const m of text.slice(from, to).matchAll(/\d+(?:[.,]\d+)*/g)) {
    const i = from + m.index, end = i + m[0].length;
    if (inside[i]) continue;
    const comma = m[0].indexOf(',');
    const before = text.slice(Math.max(0, i - 3), i), after = text.slice(end, end + 40);
    // (the solvents' ratio, "CDCl3/CD3OD 9:1")
    if (comma < 0 && (/^\s?:\s?\d{1,3}(?![.,]?\d)/.test(after) || /(?:^|[^\p{L}\d.,-])\d{1,3}\s?:\s?$/u.test(text.slice(Math.max(0, i - 8), i)))) continue;
    // (nor the number of a label with a space before it, "C 1: 93,70")
    if (comma < 0 && /(?:^|[^\p{L}])[CH]\s{1,2}$/u.test(text.slice(Math.max(0, i - 4), i)) && /^[a-z'′″]{0,2}\s{0,3}(?:[:=(]|[–—-]\s)/.test(after)) continue;
    // (a temperature in a heading with no brackets, "13C NMR, 100.6 MHz, 25.0 C: 140,2" or "25.0 C, 140,2")
    if (m[0].includes('.') && /^\s{0,2}(?:deg\.?\s{0,2})?C\s{0,3}(?:$|[:;)δ]|\.(?!\d)|,\s{0,3}(?:δ|[A-Z(]|\d{1,3},\d))/.test(after)) continue;
    // (nor a reference's shift, "; referenced to 77.16 ppm")
    if (m[0].includes('.') && /(?:referenced?|relative|calibrated|set)\s(?:to|at|against)\s(?:[^\s,;]{1,20}\s){0,4}(?:(?:to|at|=)\s)?\(?(?:δ\s{0,3}[HC]?\s{0,3}=?\s{0,3})?$/i.test(text.slice(Math.max(0, i - 70), i))) continue;
    const previous = last, start = last.comma >= 0 && RANGE_DASH.test(text.slice(last.end, i)) ? last.comma : -1;
    last = { start: i, end, comma: -1 };
    if ((NO_SHIFT_AFTER.test(after) && !MULTIPLET_AFTER.test(after)) || (LABEL_BEFORE.test(before) && !SHIFT_NAME_BEFORE.test(before))) continue;
    // (shifts with one decimal each and no spaces, "170,0,128,4,55,3": every second number has one digit, and the others are none of theirs)
    const run = comma > 1 && !m[0].includes('.') ? m[0].split(',') : [];
    if (run.length > 3 && run.length % 2 === 0 && run.every((n, k) => (k % 2 ? n.length === 1 : n.length > 1 && n.length < 4))) {
      let place = i;
      run.forEach((n, k) => { place += n.length; if (k % 2 === 0) at.push(place); place++; });
      sure = true;
      continue;
    }
    // (a number with a point, and a run with a second comma, "171,60,21")
    if (m[0].includes('.') || (comma >= 0 && m[0].includes(',', comma + 1))) {
      points = true;
      // (a range whose other end has a point, "7,26–7.20 (m, 5H)", is one of decimals)
      if (start >= 0 && Number.parseFloat(m[0]) <= 20 && peakDetails(after)) certain.push(start);
      continue;
    }
    if (comma < 0) {
      if (!/^[A-Za-z]/.test(after)) whole++;
      continue;
    }
    // (a unit or a multiplicity's letter may be glued to it, "7,26ppm", "128,4d"; any other letter makes it no shift)
    if (/^[A-Za-z]/.test(after) && !/^ppm/.test(after) && !MULTIPLET_LETTER.test(after)) continue;
    const digits = m[0].length - comma - 1, proton = Number(m[0].slice(0, comma)) <= 20;
    // (a range of a proton multiplet with no details in brackets after it, "7,26–7,20" or "7,26–7,20 m (5H)": both ends have two
    // decimals or more and lie within 1 ppm, so they are no list of whole numbers)
    if (start >= 0 && proton && digits >= 2 && digits <= 3 && previous.end - start > 2 && previous.end - start < 5 && Math.abs(decimal(text.slice(previous.start, previous.end)) - decimal(m[0])) <= 1) certain.push(start, i + comma);
    // (nine digits or more after a comma are decimals, in any list, as is what follows a number padded with zeros, "0000128,4" or "000128,400", but not another padded one, "0000170,0000128", "000000170,000000128": shortenLongNumbers rounds them)
    if ((digits > 8 && !(m[0].startsWith('0000') && /^0{4,20}[1-9]\d{0,2}$/.test(m[0].slice(comma + 1)))) || (comma > 3 && m[0].startsWith('000') && !m[0].startsWith('00', comma + 1))) { at.push(i + comma); certain.push(i + comma); last.comma = i + comma; sure = true; continue; }
    // (three decimals only on a 1H shift, "7,263": "128,127" is two carbons)
    if (comma > 3 || digits > 3 || (digits === 3 && !proton)) { whole += 2; continue; }
    at.push(i + comma);
    last.comma = i + comma;
    // (the shift a numbered label's bracket starts with, "H-2 (7,26, 2H, d)", "C-1 (140,2)": insideBrackets leaves only that one of it outside)
    if (/[A-Za-z][23]?[-‐‑]?\d{1,3}['′″]{0,2}\s?\(\s?$/.test(text.slice(Math.max(0, i - 12), i))) certain.push(i + comma);
    if (proton && peakDetails(after)) { if (start >= 0) certain.push(start); certain.push(i + comma); }
    sure ||= (!proton && digits === 1) || /^\s{0,3}ppm/.test(after) || /^\s{0,3}[-‒–—−]\s{0,3}-?\d/.test(after);
  }
  return !points && at.length > whole && (at.length > 1 || sure) ? at : [...new Set(certain)].sort((x, y) => x - y);
}
