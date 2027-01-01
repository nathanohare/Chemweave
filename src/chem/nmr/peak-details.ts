import { ATOM_LABEL, PEAK_DETAILS_START } from './frequency';

/** Multiplicities as written in any case: s, d, dd, ddt, quint, sept, m … */
const MULT_ANY = /^(?:(br\.?|broad|app\.?|apparent|ap(?!p))\s*)?(s|d|t|q|p|quint|quin|pent|sext|sex|sept|hept|m|[dtq]{2,5})(?![a-z])/i;
/** Octets, nonets and compound multiplicities with a p, sext, sept, oct or non part (dsept, dp, dquint,
 *  quintd, as the predicted table writes them) and h, a sextet ("hextet"), alone or with a d (dh, hd; not "ph", a phenyl): lower case only, so a label in a peak's brackets, such
 *  as "Oct", "Non", "Pd" or "Pt", is not read as one. */
const MULT_LOWER = /^(?:([Bb][Rr]\.?|[Bb]road|[Aa]pp\.?|[Aa]pparent|[Aa]p(?!p))\s*)?(oct|non|h|d{1,2}h|hd{1,2}|(?:sext|sept|oct|non|quint|quin|pent|hept|sex|[dtqp]){2,5})(?![A-Za-z])/;

/** A multiplicity spelled out: "septet", "broad singlet", "doublet of doublets", "doublet-of-doublets",
 *  "doublet of multiplets", "double doublet", "septuplet" (each part's word, singular or plural). */
const MULT_SPELLED = /^(?:(br\.?|broad|app\.?|apparent)\s+)?((?:double[\s-]+)?(?:singlet|doublet|triplet|quartet|quint(?:et|uplet)|pentet|sext(?:et|uplet)|hextet|sept(?:et|uplet)|heptet|octet|nonet|multiplet)s?(?:[\s-]+of[\s-]+(?:doublet|triplet|quartet|quint(?:et|uplet)|pentet|sext(?:et|uplet)|hextet|sept(?:et|uplet)|heptet|octet|nonet|multiplet)s?){0,4})(?![a-z])/i;
/** Each spelled-out part's letters, in the predicted table's spelling ("double" in "double doublet" is a d). */
const SPELLED: Record<string, string> = {
  double: 'd', singlet: 's', doublet: 'd', triplet: 't', quartet: 'q', quintet: 'p', quintuplet: 'p', pentet: 'p', sextet: 'sext', sextuplet: 'sext', hextet: 'sext',
  septet: 'sept', septuplet: 'sept', heptet: 'sept', octet: 'oct', nonet: 'non', multiplet: 'm',
};

/** A spelled-out multiplicity read as its letters: [2] is "dd" for "doublet of doublets". */
function spelled(s: string): RegExpExecArray | null {
  const m = MULT_SPELLED.exec(s);
  if (!m) return null;
  // (an "of" the words after it don't finish, "doublet of signals", is not read at all, and a
  // multiplet is only ever the last part)
  if (/^[\s-]+of\b/i.test(s.slice(m[0].length))) return null;
  const words = m[2].toLowerCase().match(/double(?=[\s-])|[a-z]+(?:let|tet|net)/g) ?? [];
  if (words.slice(0, -1).includes('multiplet')) return null;
  const letters = words.map((w) => SPELLED[w] ?? '').join('');
  // (the whole as written, so what follows it is read from its end)
  const out = [m[0], m[1], letters] as unknown as RegExpExecArray;
  out.index = m.index;
  out.input = s;
  return out;
}

/** A multiplicity at the start of a peak's details: [0] the whole, [1] br/app, [2] the multiplicity
 *  (a spelled-out one, "septet" or "doublet of doublets", as its letters: sept, dd). */
export const MULT_WORD = { exec: (s: string): RegExpExecArray | null => spelled(s) ?? abbreviated(s) ?? MULT_ANY.exec(s) ?? MULT_LOWER.exec(s) };

/** "bs", the common abbreviation of "br s" (a broad singlet), as the same match MULT_WORD gives for "br s". */
function abbreviated(s: string): RegExpExecArray | null {
  const m = /^bs(?![A-Za-z])/i.exec(s);
  if (!m) return null;
  const out = [m[0], 'br', 's'] as unknown as RegExpExecArray;
  out.index = 0;
  out.input = s;
  return out;
}

/** The parts of a multiplicity, each in the predicted table's spelling: "dquint" is d then p, "sex" and "h" are sext. */
export function multParts(w: string): string[] {
  const same: Record<string, string> = { quint: 'p', quin: 'p', pent: 'p', hept: 'sept', sex: 'sext', h: 'sext' };
  return (w.toLowerCase().match(/sext|sept|oct|non|quint|quin|pent|hept|sex|[a-z]/g) ?? []).map((x) => same[x] ?? x);
}

/**
 * Whether one comma part of a peak's brackets is its multiplicity (Check NMR Data and the SI Project
 * checks read it the same way): a letter before a hyphen or dash is a name, so "t-Bu" (or "t‑Bu"
 * with a non-breaking hyphen) is no triplet; nor one before a number and a letter other than a
 * count, so "D2O exchangeable" is no doublet, while "s2H" is a singlet of two H.
 */
export function isMultiplicityPart(x: string): boolean {
  const m = MULT_WORD.exec(x);
  if (!m) return /^br\b/i.test(x);
  const after = x.slice(m[0].length);
  // (two signals joined, "s + d", "d & t", "s / d", "s or d": no one multiplicity)
  if (/^\s*(?:[+&/±]|(?:and|or|plus|overlapping|overlapped)\b)/i.test(after)) return false;
  return !/^[-–—‐‑]/.test(after) && !(/^\d+[-–—‐‑A-IK-Za-z]/.test(after) && !/^\d+(?:\.\d+)?\s*[HC]\b/.test(after));
}

/** Text cut at its commas and semicolons that stand outside round, square and curly brackets ("J(H,P)", "J[H,P]",
 *  "J_{H,P}"). Only a bracket that closes counts: one never closed cuts nothing, so its own commas are cut, while a
 *  closed one before it keeps its commas ("2H, J(H,P) = 12.0 Hz, s (broad"; outside review of PR #1244). */
function commaParts(text: string): string[] {
  // (how many closed pairs each place lies in, from where each opens to where it closes: one pass with a stack for
  // each kind of bracket, so the text is read in linear time)
  const depth = new Int32Array(text.length + 1);
  const open: Record<string, number[]> = { '(': [], '[': [], '{': [] };
  const opener: Record<string, string> = { ')': '(', ']': '[', '}': '{' };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (open[ch]) open[ch].push(i);
    else if (opener[ch] && open[opener[ch]].length) { depth[open[opener[ch]].pop()!]++; depth[i + 1]--; }
  }
  const parts: string[] = [];
  let from = 0, inside = 0;
  for (let i = 0; i < text.length; i++) {
    inside += depth[i];
    const ch = text[i];
    if ((ch === ',' || ch === ';') && !inside) { parts.push(text.slice(from, i)); from = i + 1; }
  }
  parts.push(text.slice(from));
  return parts;
}

/**
 * The multiplicity of a peak as Check NMR Data and the SI Project checks both read it, from what is in
 * the peak's brackets: the first comma part that is one, wherever it comes ("(d, J = 8.0 Hz, 2H)",
 * "(2H, d, J = 8.0 Hz)", "(9H, singlet)", "(1H, broad s)", "(2H, bs)"), in the predicted table's
 * spelling with "br " or "app " before a broad or apparent one ("br s", "app t", "dp"; "br" alone for
 * a broad peak with none). With no part a multiplicity, '' ("(t-Bu, 9H)" has none).
 */
export function peakMultiplicity(details: string): string {
  // (read as Check NMR Data reads the text: plain spaces, hyphens and digits, so "S−CH2" and "D₂O" are names;
  // and not across a comma inside round brackets, "J(H,P) = 12 Hz": its P is no multiplicity)
  const first = commaParts(plainDigits(plainJSpaces(details))).map((x) => x.trim()).find(isMultiplicityPart) ?? '';
  const mm = MULT_WORD.exec(first);
  if (mm) {
    const br = mm[1] && /^br|broad/i.test(mm[1]) ? 'br ' : mm[1] ? 'app ' : '';
    // (each part in the predicted table's spelling: quint is p, hept is sept, dquint is dp)
    return br + multParts(mm[2]).join('');
  }
  return /^br\b/i.test(first) ? 'br' : '';
}

const SUPER_DIGITS = '⁰¹²³⁴⁵⁶⁷⁸⁹';
/** Superscript and subscript digits as plain ones: "¹³C NMR (101 MHz, CDCl₃)" → "13C NMR (101 MHz,
 *  CDCl3)", as Copy as SI Text in the NMR pane writes it (src/si/nmr.ts plainChars reads
 *  subscripts the same way). */
export const plainDigits = (t: string): string => (!/[⁰¹²³⁴-⁹₀-₉]/.test(t) ? t : t
  // (only a mass number before an element (¹³C, ³¹P, ²H) and a count after a letter or a bracket
  // (CDCl₃, d₆, (CD₃)₂SO, [D₆]DMSO): a superscript footnote mark after a shift, as in "7.26¹", must not run
  // into the number)
  // (each run matched once and the character after it looked at here, not by a lookahead tried again from every
  // digit of a long run that no capital follows; outside review of PR #1244)
  .replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹]+/g, (r: string, at: number, all: string) => (/[A-Z]/.test(all[at + r.length] ?? '') ? [...r].map((c) => String(SUPER_DIGITS.indexOf(c))).join('') : r))
  .replace(/([A-Za-z)\]-])([₀-₉]+)/g, (_match, prefix: string, digits: string) => prefix + [...digits].map((c) => String(c.charCodeAt(0) - 0x2080)).join('')));

/**
 * A peak's brackets with the spaces and hyphens of a J label as plain ones, so the label is read the
 * same wherever it comes from: a no-break, thin or narrow no-break space is a space, and a hyphen,
 * non-breaking hyphen, minus sign (U+2212), full-width or small hyphen-minus is "-".
 */
export function plainJSpaces(text: string): string {
  return plainSpaces(text).replace(/[\u2010-\u2015\u2212\uFE63\uFF0D]/g, '-');
}

/** Every Unicode space as a plain one (no-break, en, em, thin, hair, figure, narrow no-break, ideographic …), and a zero-width
 *  space or word joiner as a space too, so the text keeps its length. */
export function plainSpaces(text: string): string {
  // (Unicode's own line and paragraph separators are line breaks; only the unusual spaces are matched, as a long report is
  // mostly plain ones)
  return text.replace(/[\u2028\u2029]/g, '\n').replace(/[^\S \n\r\t]|[\u200b\u2060]/g, ' ');
}

/** A shift's name, with the nucleus it is of or none, at the end of a text: "δ", "δF", "δ19F", "δ_{P}". */
const DELTA_AT_END = /[δ𝛿]\s?_?\{?[\d⁰¹²³⁴⁵⁶⁷⁸⁹]{0,3}(?:[A-Z][a-z]?)?\}?$/u;
/** The deltas a PDF or a word processor writes for a shift's name, the math bold and italic ones (𝛅 𝛿 𝜹 𝝳 𝞭) and ẟ, as a plain δ, so one glued to its shift ("𝛿7.26") is read. */
export const plainDelta = (text: string): string => text.replace(/[\u{1D6C5}\u{1D6FF}\u{1D739}\u{1D773}\u{1D7AD}\u1E9F]/gu, 'δ');
/** The unit of a number before it, "7.40 ppm" (only its last characters are looked at). */
const NUMBER_WITH_UNIT = /\d\s{0,3}(?:ppm|[kMG]?Hz|°C)$/i;

/** A negative number and the dash after it, "–62.1–", which a second dash can follow as the next number's minus. */
const NEGATIVE_AND_DASH = /(?:^|\D)[‐-―−-]\s{0,3}[\d.]{1,12}\s{0,3}[‐-―−-]$/;

/**
 * Whether what stands before a dash at `at` can't be the first number of a range, so the dash is the minus of the number
 * after it: nothing, a separator ("170.5, –5.3"), a bracket ("(400 MHz, CDCl3) –62.1", "(s, 3F) –113.4"), the dash
 * after a negative number ("–62.1––62.4"; "7.40––7.28" is a dash typed twice), δ with its nucleus or none ("δF –62.1"),
 * the end of a sentence, or a word or label ("δ ppm –62.1", "and –63.0"). After a number, "7.40 –7.28" and "7.40 ppm –7.28 ppm", it is a range's dash; so it is in a name, "C–3".
 */
function minusAt(text: string, at: number): boolean {
  let end = at;
  while (end > 0 && /\s/.test(text[end - 1])) end--;
  if (!end) return true;
  const last = text[end - 1], spaced = end < at;
  if (/[,;:=<>~≈|/()[\]{}]/.test(last)) return true;
  const before = text.slice(Math.max(0, end - 24), end);
  if (/[‐-―−-]/.test(last)) return !/\d\s{0,3}.$/.test(before) || NEGATIVE_AND_DASH.test(before);
  if (DELTA_AT_END.test(before)) return true;
  if (last === '.') return spaced || /[A-Za-z]\.$/.test(before);
  if (NUMBER_WITH_UNIT.test(before)) return false;
  // ("δ ppm–62.1")
  if (/ppm$/i.test(before)) return true;
  if (!spaced) return false;
  // (a word, "and", "ppm", or a label, "CF3", "CDCl3"; not a number, also with something typed before it, "ca.7.40", "ca.128", "δH7.40")
  const word = before.split(/[\s,;:=()[\]]/).pop()!.replace(/^δ_?\{?(?:\d{0,3}[A-Z][a-z]?)?\}?/, '');
  return /^[A-Za-z]/.test(word) && !/[.,]\d+$/.test(word);
}

/**
 * A report with every minus as "-", of the same length: the hyphens and minus signs, and an en dash or figure dash
 * right before a number where no range can be (minusAt), which word processors type for a minus. Any other en dash is a
 * range's, "7.40–7.28", and stays. One reader for Check NMR Data and the SI Project.
 */
export function plainMinus(text: string): string {
  // (the spaces before a dash are walked once, so a long text is read in linear time)
  return text.replace(/[\u2010\u2011\u2212\uFF0D\uFE63]/g, '-')
    .replace(/[‒–](?=\.?\d)/g, (dash, at: number, all: string) => (minusAt(all, at) ? '-' : dash));
}

/** A leading multiplicity glued to an atom count, as in "s3H" or "S3H". */
export function compactMultiplicity(details: string): string {
  details = plainDigits(plainJSpaces(details));
  const token = MULT_WORD.exec(details)?.[0] ?? '';
  return /[a-z]$/i.test(token) && /^\d+(?:\.\d+)?\s*[HC]\b/.test(details.slice(token.length)) ? token : '';
}

/** Read a count on its own, after a compact multiplicity, or after x in "2x1H". */
export function peakCount(details: string, unit: 'H' | 'C'): number | null {
  const text = plainDigits(plainJSpaces(details)).trimStart();
  // (the nuclei a coupling is between, J(13C,19F) or J(1H,1H), name no count of atoms)
  // (nor do mass numbers in a J's label, J1H-1H, J13C–19F or JF-1H)
  // (a label in square brackets, J[13C,19F], as in round ones; outside review of PR #1244)
  const count = text.slice(compactMultiplicity(text).length).replace(/J\s*\([^()]*\)/g, 'J').replace(/J\s*\[[^[\]]*\]/g, 'J')
    .replace(/J_?\{?(?:(?:\d{1,3}|[⁰¹²³⁴-⁹]{1,3})?[A-Z][a-z]?[ \t\u00a0]{0,3}[-–—−‐‑‒\/,;][ \t\u00a0]{0,3})?(?:\d{1,3}|[⁰¹²³⁴-⁹]{1,3})[A-Z][a-z]?\}?/g, 'J')
    // (and a label written after a space, "J 1H–19F = 47.4 Hz", "J 1H–F 7.5 Hz", "J F/1H 7.5 Hz", "J {1H-19F} = 47.4 Hz", when a
    // dash or slash is between the nuclei and one of them has its mass number: "J 7Hz, 2H" and "J 2H" keep their counts;
    // outside review of PR #1269)
    .replace(/J[ \t\u00a0]{0,3}_?\{?(?:(?:\d{1,3}|[⁰¹²³⁴-⁹]{1,3})(?!Hz)[A-Z][a-z]?[ \t\u00a0]{0,3}[-–—−‐‑‒\/][ \t\u00a0]{0,3}(?:\d{1,3}|[⁰¹²³⁴-⁹]{1,3})?[A-Z][a-z]?|[A-Z][a-z]?[ \t\u00a0]{0,3}[-–—−‐‑‒\/][ \t\u00a0]{0,3}(?:\d{1,3}|[⁰¹²³⁴-⁹]{1,3})(?!Hz)[A-Z][a-z]?)(?![a-z])\}?/g, 'J')
    // (and one with a comma or semicolon between two nuclei, with a mass number on either or both, "J 1H,19F = 47.4 Hz",
    // "J 1H,F = 47.4 Hz, 2H", "J 13C,F = 245 Hz, 1C", "J {1H;19F} = 47 Hz" (also written with superscripts, read as plain
    // digits above), when a sign or a number follows it: "J 7.5, 2H", "J 7Hz, 2H" and "J 2H, 3H" keep their counts;
    // outside review of PR #1244)
    .replace(/J[ \t\u00a0]{0,3}_?\{?(?:\d{1,3}(?!Hz)[A-Z][a-z]?[ \t\u00a0]{0,3}[,;][ \t\u00a0]{0,3}(?:\d{1,3})?|[A-Z][a-z]?[ \t\u00a0]{0,3}[,;][ \t\u00a0]{0,3}\d{1,3})[A-Z][a-z]?(?![a-z])\}?(?=[ \t\u00a0]{0,3}(?:[=:≈~]|\d))/g, 'J');
  // (an integration with a decimal comma, "0,5H", "2,97H" or "1,000H", in details that write no number with a point: no 5H. Two positions,
  // "3,5H", beside a count of its own, "(d, 2H, 3,5H)", are none, nor is a coupling with no Hz, "J 7, 2,2H")
  const comma = unit === 'H' && !/\d\.\d/.test(count) ? /(?:^|[\s(;]|[a-z],)(\d{1,3}),(\d{1,3})\s{0,3}H\b/.exec(count) : null;
  const lead = comma ? count.slice(0, comma.index + 1) : '';
  if (comma && !/(?:^|[^A-WYZa-wyz\d.,]|[^\d],)\d{1,3}\s{0,3}H\b/.test(count) && lead.lastIndexOf('J') <= Math.max(lead.lastIndexOf('z'), lead.lastIndexOf('Z'), -1)) return Number(`${comma[1]}.${comma[2]}`);
  const m = unit === 'H' ? /(?:^|[^A-WYZa-wyz\d.])(\d+(?:\.\d+)?)\s*H\b/.exec(count) : /(?:^|[^A-WYZa-wyz\d.])(\d+)\s*C\b/.exec(count);
  if (m) return Number(m[1]);
  // (a count written as a product, "128.5 (2 × C)", also with the carbon's hydrogens, "129.0 (2 × CH)", "21.0 (2 × CH3)", and such
  // a carbon counted with no sign, "21.0 (2CH3)", as a whole part of the brackets: not the number of "C-2 CH" or "3 CH2", nor 13CH3's;
  // and one after its O, N, S, = or Ar, "(2 × OCH3)", "(2 × ArC)")
  const times = unit === 'H' ? /(?:^|[^\w.])(\d+)\s*[×x]\s*H\b/.exec(count)
    : /(?:^|[^\w.])(\d+)\s*[×x]\s*(?:[ONS=]|Ar-?)?C(?:[HDF][23]?|q)?\b/.exec(count) ?? /(?:^|[,;])\s{0,3}([2-9])C(?:H[23]?|q)\s{0,3}(?=[,;]|$)/.exec(count);
  // (a carbon's count with the sign alone, "128.5 (2×)", "128.5 (CH, ×2)", as a whole part of the brackets)
  const sign = times || unit === 'H' ? null : /(?:^|[,;(])\s{0,3}(?:C(?:q|H[23]?)?\s{1,3})?(?:([2-9])\s?[×x]|[×x]\s?([2-9]))\s{0,3}(?=[,;)]|$)/.exec(count);
  return times ? Number(times[1]) : sign ? Number(sign[1] ?? sign[2]) : null;
}

/** Where the next peak starts inside or after a bracket never closed (sticky, at the separator): after a comma or semicolon, a full
 *  stop and a space, or a space alone, "…, 1.2 (s, 3H)", "2H. 1.2 (s, 3H)", "2H 1.2 (s, 3H)": a number or range with brackets. */
export const NEXT_PEAK = /(?:[,;]\s{0,3}|\.\s{1,3}|\s{1,3})-?\d+(?:\.\d+)?(?:\s{0,3}[-‒–—−]\s{0,3}-?\d+(?:\.\d+)?)?\s{0,3}\(/y;

/** Where a bracket never closed ends before a bare decimal, ", 128.5" (sticky, at the comma or semicolon): not a J value of its own,
 *  whose Hz may come only after the values that follow it ("J = 245.0 Hz, 21.0, 8.5 Hz"), nor a count ("0.5 H") or a number with
 *  the peak's count after it ("J = 8.0 Hz, 2.0, 2H"), or its uncertainty and Hz ("2.0(1) Hz", "2.0(1), 1.5(1) Hz"). */
export const NEXT_BARE_SHIFT = /[,;]\s{0,3}-?\d+\.\d+(?!\d)(?!(?:\(\d{1,2}\))?(?:\s{0,3}(?:,(?:\s{0,3}(?:and|AND))?|and|AND|&)\s{0,3}\d{1,4}(?:\.\d{1,4})?(?![\d.])(?:\(\d{1,2}\))?){0,6}\s{0,3}[Hh][Zz])(?!\s{0,3}H(?![a-z])|\s{0,3},\s{0,3}\d{1,3}\s{0,3}H\b)/y;
/** After a coupling's Hz, more couplings with no Hz of their own and then the count, ", 2.0, 2.0, 1H" (sticky, at the comma): no shifts. */
const MORE_COUPLINGS = /(?:,\s{0,3}\d{1,2}\.\d{1,3}\s{0,3}){2,5},\s{0,3}\d{1,3}\s{0,3}H\b/y;

/** A value's uncertainty in its last digit, "8.0(2)", from the "(" on (sticky): no peak's details. */
const UNCERTAINTY = /\(\d{1,2}\)/y;
/** A multiplicity (no name's letter, "t-Bu") whose couplings may follow it with no J, "dd, 8.0, 2.0", at the start of a peak's details or after its count, "1H, dd, 8.0". */
const COUPLED = /^\s{0,3}(?:\d{1,3}\s{0,3}H\s{0,3}[,;]\s{0,3})?(?:(?:br|app)\.?\s{0,3})?[dtqph](?![-‐‑‒–—])/;
/** Whether what follows a number's "(" inside a closed bracket shows that the number is a peak of its own: a peak's details, or for a
 *  decimal its atom's label, also before a count of H (LABEL_FIRST). */
const LABEL_FIRST = /^[^()]{1,60}[,;]\s{0,3}\d{1,3}\s{0,3}H\s{0,3}[),;]/;
const peakInside = (text: string, at: number, open: number): boolean => {
  const details = text.slice(open, open + 80);
  return PEAK_DETAILS_START.test(details) || ((ATOM_LABEL.test(details) || LABEL_FIRST.test(details)) && text.slice(at, open).includes('.', 1));
};

/** The place of the ")" that closes the "(" at a place of the text, -1 for one never closed: every bracket paired in one pass, so
 *  a long list of brackets never closed is read in linear time. */
export function bracketCloses(text: string): (open: number) => number {
  const close = new Map<number, number>();
  const open: number[] = [];
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '(') open.push(i);
    else if (text[i] === ')' && open.length) close.set(open.pop()!, i);
  }
  return (at) => close.get(at) ?? -1;
}

/**
 * Where a peak's bracket, from `from` to `to` in `text`, stops short of what follows it (-1 for none): at the
 * next peak, "7.26 (d, J = 8 Hz, 2H, 1.25 (s, 3H)", at any depth of brackets inside it, or, with `unclosed`, at a bare
 * decimal after its Hz, "162.3 (d, J(C,P) = 245.0 Hz, 128.5, 77.2", or with no coupling in it, "162.3 (2C, 128.5, 77.2". A bracket
 * that is closed holds what is written in it, "J = 8.0(2) Hz", "3 (minor)": it stops only at a number with a
 * peak's details of its own (peakInside), the list being in a bracket itself, "(δ 7.26 (d, 2H, 1.25 (s, 3H))". One reader for Check NMR Data and the SI Project checks.
 */
export function bracketStop(text: string, from: number, to: number, unclosed: boolean): number {
  let hz = false, coupling = COUPLED.test(text.slice(from, from + 16));
  for (let i = from; i < to; i++) {
    const ch = text[i];
    if (ch === 'J') coupling ||= !/[A-Za-z]/.test(text[i - 1] ?? '');
    else if ((ch === 'z' || ch === 'Z') && i > from && /[Hh]/.test(text[i - 1])) hz = true;
    const comma = ch === ',' || ch === ';';
    if (comma || ch === '.' || /\s/.test(ch)) {
      NEXT_PEAK.lastIndex = i;
      if (NEXT_PEAK.test(text)) {
        const open = NEXT_PEAK.lastIndex;
        UNCERTAINTY.lastIndex = open - 1;
        if (!UNCERTAINTY.test(text) && (unclosed || peakInside(text, i, open))) return i;
      }
    }
    if (unclosed && comma && (hz || !coupling)) {
      NEXT_BARE_SHIFT.lastIndex = MORE_COUPLINGS.lastIndex = i;
      if (hz && MORE_COUPLINGS.test(text)) { i = MORE_COUPLINGS.lastIndex - 1; continue; }
      if (NEXT_BARE_SHIFT.test(text)) return i;
    }
  }
  return -1;
}
