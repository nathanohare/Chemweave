// Reading compound labels and values out of manuscript text (SI Assistant SPEC §13o): a port of
// Chem SI Assistant's core/ms_parse.py, itself ported from Nathan O'Hare's chem-vision skill
// (scripts/annotations.py, MIT License).
//
// Papers print compound IDs with their yields, ee/er and dr under the structures of a scope
// scheme ("3a" and, on the line below, "92%, 95% ee"; or "3a, 92%, 95% ee" on one line), in
// scope tables (Entry / Product / Yield / ee columns) and in the body text. This turns text with
// positions (from a PDF, a Word file or a ChemDraw file, see ms-read.ts) into labeled values,
// and reads the reaction conditions (times, temperatures, equivalents…) of a footnote to check
// them against the SI.
//
// Coordinates everywhere: points, x to the right, y DOWN (top of the page = 0).

import { formulaMatches } from './chemtext';
import { pyFloat } from './pyjson';
import { guarded, guardedAt, notAfter } from '../regex-behind';
import { oneSpace, trimChars, trimEndChars } from '../text/space-runs';
import { pushAll } from '../io/min-max';
import { goesOnAsSentence } from './caption-sentence';
import { CELL_NOTE, ER_GAP, aloneInBrackets, drBeforeLabel, drPattern, labelHasOwn, methodAside, outsideRatios, ratioAfterIsOwn, ratioPoints, slashErs, valuesFirst } from './dr';

const NORM: Record<string, string> = {
  '−': '-', '–': '-', '—': '-', '‐': '-', '‑': '-', '：': ':', '∶': ':',
  ' ': ' ', ' ': ' ', ' ': ' ', ' ': ' ', ' ': ' ', '′': "'", '’': "'", '‘': "'", 'º': '°', '˚': '°',
};
const NORM_RE = new RegExp(`[${Object.keys(NORM).join('')}]`, 'g');

export const normalize = (text: unknown): string => String(text ?? '').replace(NORM_RE, (c) => NORM[c]);

/**
 * A decimal comma in a number before a unit ("94,5% yield", "2,5 h", "-78,5 °C", "1,25 equiv"),
 * read as a decimal point; the text keeps its length. Up to two digits after the comma (one
 * before %: "85,95% ee" is two values), more after a 0: "1,250 mmol" may be 1250. Not after a
 * letter or a bracket, "S1,5% yield", "Pd(OAc)2,5 mol%". (Ratios are read
 * by ratioPoints, dr.ts.)
 */
const decimalCommas = (t: string): string => t.replace(
  /(^|[^\w,.)\]])(\d{1,3}),(\d{1,3})(?=(\s*)(%|(?:equiv|eq|equivalents?|mg|g|kg|mL|mmol|µmol|μmol|umol|mol|h|hrs?|hours?|min|mins|minutes?|d|days?|M)\b|°C))/gi,
  (all: string, before: string, int: string, dec: string, _gap: string, unit: string) => (dec.length === 1 || int === '0' || (unit !== '%' && dec.length === 2) ? `${before}${int}.${dec}` : all));

/** NMR as a method, with the nucleus it was run on: "NMR", "1H NMR", "¹⁹F NMR", "qNMR", "31P{1H} NMR". */
const NMR = String.raw`(?:[\d⁰¹²³⁴⁵⁶⁷⁸⁹]{1,3}\s?[A-Z][a-z]?(?:\s?\{[^{}]{0,20}\})?[\s-]{0,2})?q?NMR`;

const NUM = String.raw`\d{1,3}(?:\.\d+)?`;
export const RATIO = String.raw`(?:[<>≥≤]\s*)?${NUM}\s*:\s*${NUM}`;

/** A dr, of two diastereomers or more ("90:10", "90:5:5"). */
const DR = String.raw`(?:[<>≥≤]\s*)?${drPattern(NUM)}`;
/** The same in a table's cell. */
const CELL_DR = String.raw`(?:[<>≥≤]\s*)?${drPattern(NUM, true)}`;

/** After a percentage: it does not go on to a name of its own, "92% yield". */
const NOT_NAMED = String.raw`(?!\s*(?:(?:isolated|${NMR}|GC|HPLC)\s+)?(?:yield|conv|pur(?:e|ity)|[de]e\b))`;

/**
 * A text normalized for reading its values, where a true minus (U+2212) typed with a space before an ee's number is put against
 * it, "− 94% ee" and "ee − 94%": normalized, it is a hyphen, which there could be a list's mark or a dash between two values.
 */
const TRUE_MINUS_BEFORE = /−[^\S\n\r]+(?=\d{1,3}(?:[.,]\d+)?\s*%\s*(?:ee\b|e\.\s?e\.))/gi;
// (it ends with NOT_NAMED)
const TRUE_MINUS_AFTER = /(\b(?:ee|e\.\s?e\.|enantiomeric\s+excess)\s*(?:[<>≥≤]\s*)?)−[^\S\n\r]+(?=\d{1,3}(?:[.,]\d+)?\s*%(?!\s*(?:(?:isolated|(?:[\d⁰¹²³⁴⁵⁶⁷⁸⁹]{1,3}\s?[A-Z][a-z]?(?:\s?\{[^{}]{0,20}\})?[\s-]{0,2})?q?NMR|GC|HPLC)\s+)?(?:yield|conv|pur(?:e|ity)|[de]e\b)))/gi;
/** An ee's label, its brackets and a true minus, "ee (HPLC) −94%", "ee (by HPLC) of −94%": as a hyphen it could be taken for a dash, but not after "=". Not where the brackets name another material, "ee (starting material) = −94%": that ee is not the compound's. */
const MINUS_AFTER_NOTE = /(\b(?:ee|e\.\s?e\.|enantiomeric\sexcess)\s?(?:[:=]\s?)?(?:\((?!\s?(?:of\s)?(?:the\s)?(?:starting\s(?:material|alcohol|ketone|ester|amine)|SM|substrate|precursor|reactant|recovered)\b[^%()]{0,60}\))(?:[^()]|\([^()]{0,40}\)){1,160}\)|\[(?:chiral\s)?(?:HPLC|UPLC|SFC|GC)\b[^()[\]]{0,60}\])(?:\s?\[[a-h]\])?)(?:[,;](?=\s?−\s?\d{1,3}(?:[.,]\d+)?\s?%(?!\s?(?:isolated|yield|conv|pur|[de]e\b))))?\s?(?:of\s|is\s|was\s|[=:]\s?)?([<>≥≤]?)\s?−\s?(?=\d{1,3}(?:[.,]\d+)?\s?%)/gi;
/** Such an ee, as MINUS_AFTER_NOTE leaves it, with the major enantiomer's hand after it, "ee (HPLC)=-94% (R)", "(1R,2S)", "(major)" or "(S) enantiomer"; not of a compound's name, "(R)-3a". */
const HAND_AFTER = /([)\]](?:\s?\[[a-h]\])?=[<>≥≤]?-\d{1,3}(?:[.,]\d+)?\s?%)\s?(?:\((?:\d{0,2}[a-z]?[RS](?:,\s?\d{0,2}[a-z]?[RS]){0,9}|major|minor)\)(?:[\s-](?:enantiomer|isomer)\b|(?!-))|(?:major|minor)\s(?:enantiomer|isomer)\b)/g;
/** A hyphen or a dash against the number after how the ee was measured and a comma, "ee (HPLC), -94%": a minus. */
const HYPHEN_AFTER_NOTE = /(\b(?:ee|e\.\s?e\.)\s?[([](?:chiral\s)?(?:HPLC|UPLC|SFC|GC)\b[^()[\]]{0,40}[)\]][,;]\s?)[-–](?=\d{1,3}(?:[.,]\d+)?\s?%)/gi;
const normalizeValues = (text: unknown): string => normalize(String(text ?? '').replace(TRUE_MINUS_BEFORE, '-').replace(HYPHEN_AFTER_NOTE, '$1−').replace(TRUE_MINUS_AFTER, '$1-').replace(MINUS_AFTER_NOTE, '$1=$2-')).replace(HAND_AFTER, '$1');

// Order matters: specific patterns first, then the generic bare percentage. Units that collide
// with compound labels (3h, 8g, 1d) need a space before the unit: "24 h" is a time, "3h" a compound.
/** After a ratio, no two solvents: "rr 90:10 hexanes/iPrOH" gives an eluent's. */
const NOT_ELUENT = String.raw`(?!\.?\d)(?!\s*\(?(?:n-?|iso-?|cyclo)?(?:hexanes?|hex|heptanes?|pentanes?|pet(?:roleum)?\.?\s?ether|PE|toluene|PhMe|CO2|CH2Cl2|DCM|EtOAc|MeCN|H2O|water)\s?\/)`;
const EE = String.raw`(?:ee|e\.\s?e\.)`;
const PATTERNS: [string, string, true?][] = [
  ['ee', String.raw`(?<v>[<>≥≤]?\s*${NUM})\s*%\s*(?:ee\b|e\.\s?e\.)`],
  ['ee', String.raw`\b${EE}\s*(?:[=:]|of)?\s*(?<v>[<>≥≤]?\s*-?${NUM})\s*%`],
  // ("ee (HPLC, AD-H), −94% (S,S) major", as MINUS_AFTER_NOTE leaves it: whatever its brackets and what comes after it say)
  ['ee', String.raw`(?:\b${EE}|enantiomeric\s+excess)\s?(?:\((?!\s?(?:of\s)?(?:the\s)?(?:starting\s(?:material|alcohol|ketone|ester|amine)|SM|substrate|precursor|reactant|recovered)\b[^%()]{0,60}\))(?:[^()]|\([^()]{0,40}\)){1,160}\)|\[(?:chiral\s)?(?:HPLC|UPLC|SFC|GC)\b[^()[\]]{0,60}\])(?:\s?\[[a-h]\])?=(?<v>[<>≥≤]?-${NUM})\s*%${NOT_NAMED}`],
  ['ee', String.raw`enantiomeric\s+excess(?:\s+of|=)?\s*(?<v>[<>≥≤]?\s*-?${NUM})\s*%`],
  // (a minus with a space after it, "ee = − 94%", only after "=", ":" or "of": in "ee – 94%" it can be a dash)
  ['ee', String.raw`(?:\b${EE}\s*(?:[=:]|of)|enantiomeric\s+excess\s+of)\s*(?<v>[<>≥≤]?\s*-\s${NUM})\s*%`],
  // (after such a dash the number is the ee's still, never a yield; a true minus, U+2212, is one there too: normalizeValues)
  ['ee', String.raw`\b${EE}\s*-\s+(?<v>${NUM})\s*%${NOT_NAMED}`],
  ['de', String.raw`(?<v>[<>≥≤]?\s*${NUM})\s*%\s*de\b`],
  ['er', String.raw`(?<v>${RATIO})\s*(?:e\.?r\.?|er)\b`],
  // ("(97:3) er": all its brackets hold, compile)
  ['er', String.raw`(?<v>${RATIO})\s?[)\]]\s?(?:e\.?r\.?|er)\b(?!\()`],
  ['er', String.raw`\b(?:e\.?r\.?|er|enantiomeric\s+ratios?)(?![A-Za-z])${ER_GAP}(?<v>${RATIO})`],
  ['dr', String.raw`(?<v>${DR})\s*(?:d\.\s?r|dr)\.?\b`],
  ['dr', String.raw`\b(?:d\.\s?r|dr)\.?\s*(?:[=:]|of\b)?\s*\(?(?<v>${DR})`],
  ['rr', String.raw`(?<v>${RATIO})\s*(?:r\.?r\.?|rr)\b`],
  ['rr', String.raw`\b(?:r\.?r\.?|rr)\s*(?:[=:]|of\b|was\b|is\b)?\s*(?<v>${RATIO})${NOT_ELUENT}`],
  ['ez', String.raw`(?<v>${RATIO})\s*(?:E\s*[/:]\s*Z|Z\s*[/:]\s*E)\b`],
  ['ez', String.raw`\b(?:E\s*[/:]\s*Z|Z\s*[/:]\s*E)(?:\s+ratios?)?\s*(?:[=:]|of\b|was\b|is\b)?\s*(?<v>${RATIO})${NOT_ELUENT}`],
  ['conversion', String.raw`(?<v>${NUM})\s*%\s*conv(?:ersion|\.)?`],
  ['conversion', String.raw`\bconv(?:ersion|\.)?\s*(?:\(%\))?\s*[=:]?\s*(?<v>${NUM})\s*%`],
  // ("85% yield by NMR", "85% yield (19F NMR)": the yield of the reaction mixture, not the isolated one. "By HPLC" alone
  // is left: that can be how the product was purified. Whether a match is a yield at all: methodYield)
  ['yield_nmr', String.raw`(?<v>[<>≥≤]?\s*${NUM})\s*%\s*yield\s*(?:\(\s*(?:by\s+)?(?:${NMR}|GC|HPLC)\s*\)|[,(]?\s*(?:as\s+)?(?:(?:determined|measured|estimated)\s+by\s+(?:crude\s+)?(?:${NMR}|GC|HPLC)|by\s+(?:crude\s+)?(?:${NMR}|GC))\b)`],
  ['yield_nmr', String.raw`(?<v>${NUM})\s*%\s*(?:\(\s*)?(?:${NMR}|GC|HPLC)\s*(?:yield)?\)?`],
  // (what it is a yield of is a word of its own: never the first digits of the number, "NMR yield of 85%")
  ['yield_nmr', String.raw`\b(?:(?:${NMR}|GC|HPLC)[\s-]yield(?:\s+(?:of|for)\s+[^\s%=:<>≥≤~≈]{1,12}(?=[\s=:]))?\s*(?:[=:]|of|for|was|is)?|yield\s*\(\s*(?:by\s+)?(?:${NMR}|GC|HPLC)\s*\)\s*[=:]?)\s*[~≈]?\s*(?<v>[<>≥≤]?\s*${NUM})\s*%`],
  ['yield', String.raw`(?<v>[<>≥≤]?\s*${NUM})\s*%\s*(?:isolated\s+)?yield`],
  ['yield', String.raw`\byield\s*(?:[=:]|of)?\s*(?<v>${NUM})\s*%`],
  ['loading', String.raw`(?<v>\d+(?:\.\d+)?)\s*mol\s*%`],
  ['temperature', String.raw`(?<v>-?\d{1,3})\s*°\s*C\b`],
  // (no \b after the last "." of "r.t.": there is no word boundary between "." and a space)
  ['temperature', String.raw`\b(?<v>rt\b|r\.t\.(?!\w)|room temperature\b|reflux\b)`],
  ['time', String.raw`(?<v>\d+(?:\.\d+)?)\s*(?<u>min|hr|hrs)\b`, true],
  ['time', String.raw`(?<v>\d+(?:\.\d+)?)\s+(?<u>h|days?)\b`, true],
  ['scale', String.raw`(?<v>\d+(?:\.\d+)?)\s*(?<u>mmol|mg)\b`, true],
  ['scale', String.raw`(?<v>\d+(?:\.\d+)?)\s+(?<u>mol|g)\b(?!\s*%)`, true],
];
const CASE_SENSITIVE = new Set(['ez', 'time', 'scale', 'temperature']);
// (true: only where the number does not go on from a word, a point or a hyphen before it)
const compile = ([k, p, own]: (typeof PATTERNS)[number]): [string, RegExp] => {
  const re = new RegExp(p, CASE_SENSITIVE.has(k) ? 'g' : 'gi');
  if (k === 'dr' && p.startsWith('(?<v>')) return [k, guarded(re, (m, s) => drBeforeLabel(s, m.index, m.index + m[0].length, m.groups!.v))];
  // (a ratio between two labels is one's only: "10:1 dr 97:3 er", "d.r. 10:1 e.r. 97:3")
  if (['er', 'dr', 'rr', 'ez'].includes(k)) {
    return [k, guarded(re, (m, s) => (p.startsWith('(?<v>') ? !ratioAfterIsOwn(s, m.index + m[0].length) && (!p.includes('[)') || (aloneInBrackets(s, m.index, m.index + m.groups!.v.length) && !labelHasOwn(s, m.index + m.groups!.v.length)))
      : /[=:]\s*[([]?$/.test(m[0].slice(0, -m.groups!.v.length)) || ratioAfterIsOwn(s, m.index + m[0].length - m.groups!.v.length)))];
  }
  return [k, own ? notAfter(re, /[\w.-]/) : re];
};
const COMPILED = PATTERNS.map(compile);
/**
 * An ee as matched, with its minus as a table's is written ("−94", the other enantiomer). One before "94% ee" is a minus at the
 * start or after a bracket, a comma, "=" or "of", not where it can be a dash between two values ("10:1 dr –94% ee", "92 –94% ee").
 * A space may follow it ("− 94% ee"), but a hyphen or an en dash is the mark of a list's line where another line has one too
 * ("- 92% yield\n- 94% ee").
 */
function signedEe(t: string, m: RegExpExecArray): string {
  const v = m.groups!.v.replace(/\s+/g, '');
  if (v.includes('-')) return v.replace('-', '−');
  const near = t.slice(Math.max(0, m.index - 12), m.index);
  const before = /(?:^|[([=:,;/\n]\s?|(?:^|\s)(?:of|in|with|and|gave)\s)([<>≥≤]?)\s?-$/i.exec(near);
  if (!before || !/^[^\S\n\r]?\d/.test(m[0])) return v;
  // (with a space after it, "92%; - 94% ee", it is a dash there: a true minus is put against its number, normalizeValues)
  if (/^\s/.test(m[0]) && /[,:;/]\s?-$/.test(near)) return v;
  const listDash = /^\s/.test(m[0]) && /(?:^|\n)\s?-$/.test(near) && /(?:^|\n)\s?-\s[^]*?\n\s?-\s/.test(t);
  return listDash ? v : `${before[1]}−${v}`;
}
const PCT = () => new RegExp(String.raw`(?<v>[<>≥≤]?\s*${NUM})\s*%`, 'g');

// Footnote markers: "90%a", "8k[c]", "8k^c", "[a]" (a ring-fusion letter is not one: "benzo[b]thiophene")
const FOOT = () => guarded(/(?<f>[a-h])\b|\[(?<g>[a-h])\](?![A-Za-z])|\^(?<h>[a-h])(?![a-z])/g, (m, s) => m.groups!.f === undefined || s[m.index - 1] === '%');

// Compound labels: 3, 3a, 12b', S1, 4aa, (±)-5, ent-7, (R)-3b, (S,S)-3b, (1R,2S)-3b, cis-5a, trans-5h
// (and both hands of a center, the (1RS,2SR)-3 of a racemate: IUPAC Recommendations 2013, P-93.1.3)
// (a locant may have a letter or a prime, 3aR and 1'S; r and s after one are pseudoasymmetric centers, aR and Rp an axis and a plane: IUPAC 2013, P-31.1.4.3.4. A helix's M or P only before a number with a letter, (M)-3a: "(M)-15" is a mass spectrum's loss of 15)
const DESCRIPTOR = String.raw`(?:\d+[a-z]?['″]*(?:RS|SR|E/Z|Z/E|[RSEZrs])|RS|SR|R/S|S/R|E/Z|Z/E|[RSEZ]|[ap][RS]|[RS][ap])\*?`;
export const ID_PREFIX = String.raw`(?:\((?:[±+-]|${DESCRIPTOR}(?:,\s*${DESCRIPTOR}){0,11}|rac|rel|RS|DL|D,L)\)-|\([MP]\)-(?=S?\d{1,3}[a-z])(?![12][hd]|18o)|ent-|rac-|rel-|DL-|D,L-|cis-|trans-|meso-|syn-|anti-)`;
/** What says the same after an ID: "3-rac", "3a(rac)", "3(±)" (a habit of papers; IUPAC's own is the prefix, rac-: Recommendations 2013, P-93.1.3). */
const ID_SUFFIX = String.raw`(?:-(?:rac|rel)|\((?:rac|rel|RS|±)\))`;
export const ID_RE = new RegExp(String.raw`^${ID_PREFIX}?(?:S|SI-|[Ii]nt-)?\d{1,3}[a-z]{0,3}'*${ID_SUFFIX}?$`);
/** (its last part is ID_SUFFIX) */
const CAPITAL_ID = /^(\S{0,40}?)(\d{1,3})([A-Z]{1,2})'*(-(?:rac|rel)|\((?:rac|rel|RS|±)\))?$/;
/** An ID with capital letters after its number, "3A", "S4B", "(S)-3A": one only where capitalIdFits says so ("2H", "1M" and "4A MS" are none): what is before its number, the number, its letters and what is after them, the (rac) of 3A(rac). */
function capitalId(t: string): RegExpExecArray | null {
  const m = CAPITAL_ID.exec(t);
  return m && ID_RE.test(m[1] + m[2]) ? m : null;
}
/** What names a compound before its ID, "Compound 3A", "ketone 3A", or gives one, "afforded 3A". */
const COMPOUND_WORD = /^\(?(?:compounds?|cmpds?\.?|products?|substrates?|intermediates?|adducts?|\w{0,16}isomers?|\w{0,16}enantiomers?|derivatives?|analog(?:ue)?s?|precursors?|ligands?|catalysts?|\w{0,16}(?:alcohol|phenol|ketone|aldehyde|amine|amide|imine|ester|ether|lactone|lactam|alkene|alkyne|arene|olefin|epoxide|acid|salt|sulfide|sulfoxide|sulfone|nitrile|bromide|chloride|iodide|triflate|boronate|carbonate|carbamate|indole|pyrrole|pyridine|diol)s?|gave|give|giving|afford(?:ed|ing)?|furnish(?:ed|ing)?|provid(?:ed?|ing)|deliver(?:ed|ing)?|yield(?:ed|ing)|obtain(?:ed)?|isolated?)$/i;
/** The ones of these that never name a reagent ("acid 2M", "gave 2H"). */
const COMPOUND_NOUN = /^\(?(?:compounds?|cmpds?\.?|products?|substrates?|intermediates?|adducts?)$/i;
/** What stands after an ID that is the subject of its sentence: "3A was isolated". */
const ID_DOES = /^(?:was|were|is|are|has|had)$/i;
/** A value of an ID's label: "92%", ">99%". */
const LABEL_VALUE = /^[~≈<>≥≤]?\d{1,3}(?:\.\d+)?%/;
/** What is numbered or measured with a number and a capital letter and is no compound, up to three words round it. (NO_COMPOUND in si-import.ts is that of a heading.) */
const NO_COMPOUND_WORD = /^\(?(?:tables?|schemes?|figures?|figs?\.?|charts?|panels?|parts?|entry|entries|steps?|pages?|sections?|methods?|procedures?|protocols?|routes?|paths?|pathways?|conditions?|batch(?:es)?|samples?|runs?|lanes?|fractions?|buffers?|refs?\.?|sieves?|MS|M\.S\.|zeolites?|silica|grade|phase|group|current|at|HRMS|LRMS)$/i;
const NO_COMPOUND_AFTER = /^(?:MS|M\.S\.|mol\.?|molecular|sieves?|beads|zeolites?|silica|NMR|current|amperes?|columns?|pores?|filters?)\b/i;
/** Letters that stand for atoms, a nucleus, a unit or a dimension after a number, "4H", "13C", "2M", "10W", "2D"; and units of two letters. */
const NOT_ONLY_LETTER = /^[HCFNPMKVWD]$/, UNIT_LETTERS = /^(?:[MK]G|ML|[MN]M|HZ|EQ|MS|PM|AM|MM)$/;

/**
 * Whether the word `at` of a text, "3A", is a compound's ID: with a stereo prefix or an S, or where the words beside it say so: after what names a compound,
 * in a list after it ("compounds 3A, 3B and 3C"), as what a sentence is about ("3A was isolated"), or as a label, alone or before its value ("3A, 92%"). A
 * letter that can stand for atoms, a unit or a dimension ("4H", "2M", "2D") is an ID only right after such a word, or in a list after the letter before it.
 */
function capitalIdFits(toks: readonly string[], at: number): boolean {
  const bare = (t: string | undefined): string => trimChars(t ?? '', '()[].,;:');
  // (3A(rac) keeps its last bracket)
  const idIn = (t: string | undefined): string => { const own = bare(t).replace(/^(?=[^()]{0,30}\)-)/, '('); return /\((?:rac|rel|RS|±)$/.test(own) ? `${own})` : own; };
  const m = capitalId(idIn(toks[at]));
  if (!m || UNIT_LETTERS.test(m[3])) return false;
  // (up to three words after it, no mark between them: "4A activated molecular sieves")
  for (let n = 1; n <= 3 && at + n < toks.length && !/[.,;:)]$/.test(n === 1 && m[4] && toks[at].endsWith(m[4]) ? m[2] : toks[at + n - 1]); n++) if (NO_COMPOUND_AFTER.test(toks[at + n])) return false;
  let k = at - 1, next = false;
  // bounded: each pass goes one word back over the other IDs of the list, 30 at most
  while (k >= 0 && at - k < 30 && (/^(?:and|or|to|through|&|-)$/i.test(toks[k]) || ID_RE.test(bare(toks[k])) || capitalId(idIn(toks[k])))) {
    const other = capitalId(idIn(toks[k]));
    next ||= !!other && other[2] === m[2] && other[3].charCodeAt(0) === m[3].charCodeAt(0) - 1;
    k--;
  }
  const head = toks[k] ?? '', last = toks[at - 1] ?? '', risky = NOT_ONLY_LETTER.test(m[3]);
  if (NO_COMPOUND_WORD.test(head) || (!COMPOUND_WORD.test(head) && toks.slice(Math.max(0, k - 2), k + 1).some((t) => NO_COMPOUND_WORD.test(t)))) return false;
  // (13C(rac) or 1H-rac says no more than 13C and 1H do)
  if (m[1] || (m[4] && !risky)) return true;
  if (risky ? COMPOUND_NOUN.test(head) && !toks[at].startsWith('(') && (k === at - 1 || next) : COMPOUND_WORD.test(head)) return true;
  if (toks.length === 1) return !/^[HMKNVW]$/.test(m[3]) && !/^(?:[1-3]D|13C|1[57]N|19F|31P)$/.test(m[2] + m[3]);
  if (/^[HMNKVW]$/.test(m[3])) return next && LABEL_VALUE.test(toks[at + 1] ?? '');
  if (LABEL_VALUE.test(toks[at + 1] ?? '') || (toks[at + 1] === 'in' && LABEL_VALUE.test(toks[at + 2] ?? ''))) return !/^(?:of|a|in|with)$/i.test(last);
  return ID_DOES.test(toks[at + 1] ?? '') && (!!m[4] || !/[)]$/.test(toks[at])) && !/^(?:of|the|a)$/i.test(last) && !/^(?:[1-3]D|13C|19F|31P)$/.test(m[2] + m[3]);
}
/** Whether an ID has a letter after its number, "3c" or "3C": more of a label than a bare number. */
const LETTERED = /\d[A-Za-z]/;
const NOT_ID_BEFORE = /(table|scheme|figure|fig\.?|entry|entries|ref\.?|refs\.?|eq\.?|equiv\.?|step|chart|page|ca\.?|n\s*=|section|sections)$/i;

const all = (re: RegExp, text: string): RegExpExecArray[] => { re.lastIndex = 0; const out: RegExpExecArray[] = []; let m; while ((m = re.exec(text))) { out.push(m); if (!m[0].length) re.lastIndex++; } return out; };
const uniq = <T>(xs: T[]): T[] => [...new Set(xs)];

// What a percentage or a ratio measured by NMR, GC or HPLC can be: a yield, or something else
const VALUE_NAME = /(?:^|[^A-Za-z])(yields?|ee|e\.e\.|er|e\.r\.|de|d\.e\.|dr|d\.\s?r\.|rr|r\.r\.|\w{0,8}(?:enantio|diastereo|regio)\w{0,14}|pur(?:e|ity)|conv(?:ersions?|\.)?|converted|ratios?|selectiv\w{0,5}|area|isomers?)(?![A-Za-z])/gi;
const isYield = (m: RegExpExecArray): boolean => /^yield/i.test(m[1]);
/** Whether a text names a value other than a yield. */
const namesOther = (text: string): boolean => all(VALUE_NAME, text).some((m) => !isYield(m));
/** Whether it starts with one: "ee", "chemical purity" or "in purity" after "94% (HPLC)". */
const startsWithOther = (text: string): boolean => {
  const m = all(VALUE_NAME, text.replace(/^\s?(?:(?:HPLC|GC|NMR|chemical|optical|isomeric|of|in|for|the|a)\s){0,3}/i, '').slice(0, 40))[0];
  return !!m && m.index === 0 && !isYield(m);
};

/** Whether the words before a yield say it was isolated: "isolated in", but not "Isolated aldehyde 2a gave ketone 3a in". */
function isolatedSo(before: string): boolean {
  const m = all(/(?:^|[^A-Za-z])((?:was|were|is|are|be|been|and|then|not)\s)?isolated(?![A-Za-z])/gi, before).pop();
  if (!m || /^not/i.test(m[1] ?? '')) return false;
  return !!m[1] || !/(?:^|[^A-Za-z])(?:gave|afforded|furnished|provided|delivered|yielded|converted|transformed|formed|produced|obtained)(?![A-Za-z])/i.test(before.slice(m.index + m[0].length));
}

/**
 * Whether a percentage with NMR, GC or HPLC beside it (`m`, a yield_nmr match in `t`) is a yield. An
 * ee, a purity or a conversion is given the same way ("The ee of 3a was determined to be 94% (HPLC)"),
 * and the method after a yield can be another value's ("85% yield, determined by HPLC to be 94% ee").
 * 'yield' when it is one; 'other' when the percentage is something else; 'isolated' when it is a yield
 * the method says nothing of. `labelish`: `t` is short, as a label is.
 */
function methodYield(t: string, m: RegExpExecArray, labelish: boolean): 'yield' | 'other' | 'isolated' {
  const end = m.index + m[0].length;
  const before = t.slice(Math.max(0, m.index - 200), m.index);
  const after = t.slice(end, end + 200).split(/[;]|\.\s/)[0];
  if (/^[^%]*%\s*yield/i.test(m[0])) {
    // ("isolated in 85% yield (HPLC)": how the product was purified or its purity checked)
    if (isolatedSo(before.split(/[%;]|\.\s/).pop()!)) return 'isolated';
    if (m[0].endsWith(')')) return 'yield';
    const rest = after.replace(/^(?:[-/]\s?(?:MS|FID)\b)?\s?(?:analys[ie]s|spectroscopy|integration|assay)?/i, '');
    // (the method goes on to its own value: "to be 94% ee", "by GC the conversion was 99%", "by NMR 95% purity")
    if (/^\s?(?:to be|of the crude to be|the|showed|shows|indicated|revealed|confirmed|gave)(?![A-Za-z])|^\s?[<>≥≤~≈]?\s?\d/i.test(rest) || startsWithOther(rest)) return 'isolated';
    // (an ee or a purity after it, with no method of its own, is what HPLC or GC measured: "…, determined by HPLC, with 94% ee".
    // A conversion or a dr is given beside an NMR or GC yield. NMR gives no ee, and a purity only when a comma sets it off from the yield)
    const nmr = /NMR$/i.test(m[0]);
    if ((!nmr || /yield\s*,/i.test(m[0])) && (/^\s?as (?:a|the) single/i.test(rest) || (nmr ? /pur(?:e|ity)(?![A-Za-z])/i : /(?:^|[^A-Za-z])(?:ee|e\.e\.|er|e\.r\.|\w{0,8}enantio\w{0,14}|\w{0,8}pur(?:e|ity))(?![A-Za-z])/i).test(rest)) && !/(?:^|[^A-Za-z])(?:q?NMR|GC|HPLC|SFC)(?![A-Za-z])/i.test(rest)) return 'isolated';
    return 'yield';
  }
  if (/yield/i.test(m[0]) || /^\s?(?:isolated\s)?yield/i.test(after)) return 'yield';
  if (startsWithOther(after)) return 'other';
  // (what was named last before it, unless that has a percentage of its own)
  const named = all(VALUE_NAME, before).filter((x) => {
    const at = x.index + x[0].length - x[1].length;
    return !/\d\s?%\s?(?:\([^()%]{0,20}\)\s?)?(?:(?:isolated|overall|HPLC|GC|NMR|chemical|optical)\s){0,2}$/i.test(before.slice(Math.max(0, at - 60), at))
      && !/^\s?(?:[=:]|of)?\s?\d{1,3}(?:\.\d{1,3})?\s?%/.test(before.slice(at + x[1].length, at + x[1].length + 20));
  }).pop();
  if (named && !before.slice(named.index).includes('%')) return isYield(named) ? 'yield' : 'other';
  // (nothing says what it is: "3a, 85% (NMR)" is a yield, and "formed in 64% (GC)"; "85% yield, 94% (HPLC)" is a purity or an ee)
  if (/NMR/i.test(m[0]) || /(?:^|\s)in\s?[~≈>]?\s?$/i.test(before)) return 'yield';
  // ("compound 3a (98% HPLC) was used" too)
  return /yield/i.test(before) || !labelish || /^[\s)]{0,3}[a-z]{2}/i.test(after) ? 'other' : 'yield';
}

/** How compound IDs are compared: capitals, spaces and the kind of prime don't count ("3A" = "3a"); a stereo prefix does. */
export const idKey = (label: string): string => normalize(label).replace(/\s+/g, '').toLowerCase();

/** The ID without a stereo prefix ("(±)-5" → "5", "(S,S)-3b" → "3b"): used only when no SI compound has the full ID. */
export const idBase = (label: string): string => idKey(label).replace(new RegExp(`^${ID_PREFIX}|${ID_SUFFIX}$`, 'gi'), '');

/** The ID key without a prefix that only says racemic or "the enantiomer": "(±)-5", "rac-5", "ent-5" → "5". */
export const idWithoutRac = (label: string): string => idKey(label).replace(/^(?:\((?:±|\+\/-|rac|rs|dl|d,l|\d*(?:rs|sr)(?:,\d*(?:rs|sr)){0,20})\)-|rac-|ent-|dl-|d,l-)|(?:-rac|\((?:rac|rs|±)\))$/g, '');

/**
 * Which hands go together in the descriptors of a racemate's ID with two centers or more: the same for (1RS,2SR)-5 and (1SR,2RS)-5, another for
 * (1RS,2RS)-5, its diastereomer. '' for an ID that doesn't say.
 */
export function racemateHands(label: string): string {
  const m = /^\(((?:\d{0,3}(?:rs|sr),){1,20}\d{0,3}(?:rs|sr))\)-/.exec(idKey(label));
  if (!m) return '';
  const each = m[1].split(','), first = each[0].slice(-2);
  return each.map((d) => `${d.slice(0, -2)}${d.slice(-2) === first ? '=' : '!'}`).join();
}

/** What a stereo prefix says, by its kind: its centers, double bonds, axes and planes, each with its locant, or its word, cis or syn. */
function stereoParts(label: string): Map<string, string[]> {
  const out = new Map<string, string[]>(), key = idKey(label), prefix = key.slice(0, Math.max(0, key.lastIndexOf(idBase(label))));
  const add = (kind: string, what: string): void => { if (!out.has(kind)) out.set(kind, []); out.get(kind)!.push(what); };
  if (/^(?:cis|trans|syn|anti)-$/.test(prefix)) add(/^(?:cis|trans)/.test(prefix) ? 'cis' : 'syn', ` ${prefix}`);
  if (/^\((?!rac|rel|dl|d,l|rs\))/.test(prefix)) for (const d of prefix.slice(1, -2).split(',')) {
    const p = /^(\d+[a-z]?'*)?(e\/z|z\/e|a[rs]|[rs]a|p[rs]|[rs]p|[rsezmp])\*?$/.exec(d.trim());
    if (p) add(/[ez]/.test(p[2]) ? 'bond' : p[2].includes('a') ? 'axis' : /^(?:p[rs]|[rs]p)$/.test(p[2]) ? 'plane' : /[mp]/.test(p[2]) ? 'helix' : 'center', `${p[1] ?? ''} ${p[2] === 'z/e' ? 'e/z' : p[2]}`);
  }
  return out;
}

/** Whether the stereo prefixes of two IDs say different things, (aR)-3a and (aS)-3a, or (3aS,7aR)-6a and (3aR,7aS)-6a: two compounds. Not where one says less, or leaves its locants out. */
export function stereoDiffers(a: string, b: string): boolean {
  const x = stereoParts(a), y = stereoParts(b);
  for (const [kind, p] of x) {
    const q = y.get(kind);
    if (!q || p.length !== q.length) continue;
    const said = (d: readonly string[]) => d.map((s) => s.slice(s.indexOf(' ') + 1));
    const placed = [...p, ...q].every((s) => /^\d/.test(s));
    if (placed ? [...p].sort().join() !== [...q].sort().join() : said(p).join() !== said(q).join()) return true;
  }
  return false;
}

/** Remove footnote markers: [clean text, markers]. */
export function splitFootnotes(text: string): [string, string[]] {
  const notes: string[] = [];
  const clean = text.replace(FOOT(), (...a) => { const g = a[a.length - 1] as Record<string, string | undefined>; notes.push((g.f ?? g.g ?? g.h)!); return ''; });
  return [clean, notes];
}

/** A record of labeled values (and, for a label, its IDs and text). */
export interface Rec {
  ids: string[];
  text: string;
  footnotes?: string[];
  [k: string]: unknown;
}
export type Values = Record<string, unknown>;

/** A value as Python writes it (str() of it), for the numbers in values. */
function pyStr(v: unknown): string {
  if (typeof v === 'number') return pyFloat(v);
  if (typeof v === 'boolean') return v ? 'True' : 'False';
  if (Array.isArray(v)) return `[${v.map((x) => `'${String(x)}'`).join(', ')}]`;
  return String(v);
}

/**
 * Labelled values from a snippet like "3a, 92%, 95:5 er". A percentage with no qualifier is
 * taken as the yield (the usual convention in scope schemes) and flagged, but only in short
 * label-like snippets: in running text a bare % is too ambiguous.
 */
export const parseValues = (text: string): Values => valuesWithPlaces(text).found;

/** A bracket that gives an isolated yield and nothing else. */
export const ISOLATED_ONLY = /^\s?(\d+(?:\.\d+)?)\s?%\s?(?:isolated(?:\syield)?|isol\.)\s?$|^\s?(?:isolated(?:\syield)?|isol\.)[\s:=]{1,3}(\d+(?:\.\d+)?)\s?%\s?$/i;

/** parseValues, with the text it read (normalized) and the places in it that its values take up. */
function valuesWithPlaces(text: string): { found: Values; t: string; spans: [number, number][] } {
  // (runs of spaces read as one: the patterns below would retry from each space of a long run)
  const t = oneSpace(methodAside(ratioPoints(slashErs(valuesFirst(decimalCommas(oneSpace(normalizeValues(text))), true))), true));
  const found: Values = {};
  const spans: [number, number][] = [];
  // (each character that a value has, so that a text with thousands of values isn't read again for each)
  const used = new Uint8Array(t.length);
  const take = (a: number, b: number): void => { spans.push([a, b]); used.fill(1, a, b); };
  const taken = (a: number, b: number): boolean => { for (let k = a; k < b; k++) if (used[k]) return true; return false; };
  /** The isolated yields in brackets by where they start, as they are kept among the other results; and the one right after an NMR yield. */
  const isolated = new Map<number, { v: string; inner: string }>();
  let own: { v: string; inner: string } | undefined;
  // a bracketed second result ("97% (58%: Pd = 3 mol %)") is kept whole as an alternative
  for (const m of all(/\((?=[^()]*%)[^()]*\)/g, t)) {
    const inner = m[0].slice(1, -1);
    const before = t.slice(0, m.index);
    if (new RegExp(String.raw`^\s*${NUM}\s*%\s*$`).test(inner) && !PCT().test(before)) continue; // "(77%)" alone is the value itself
    if (onlySelectivity(inner)) continue; // "92% (95% ee)": the ee of this same result
    if (PCT().test(before)) {
      ((found.alternative_results ??= []) as string[]).push(inner.trim());
      take(m.index, m.index + m[0].length);
      const is = ISOLATED_ONLY.exec(inner);
      if (is) isolated.set(m.index, { v: is[1] ?? is[2], inner: inner.trim() });
    }
  }
  const labelish = t.split(/\s+/).filter(Boolean).length <= 8;
  // (NMR yields in the order of the text, however each is written: the first is the one kept, one of a trace, "<5%", only where there is no other)
  const trace = (m: RegExpMatchArray): number => (/^\s*[<≤]/.test(m[0]) || /^\s*[<≤]/.test(m.groups?.v ?? '') || /[<≤]\s*$/.test(t.slice(Math.max(0, m.index! - 4), m.index)) ? 1 : 0);
  const nmr = COMPILED.filter(([k]) => k === 'yield_nmr'), inOrder = nmr.flatMap(([, rx]) => all(rx, t)).sort((a, b) => trace(a) - trace(b) || a.index - b.index);
  for (const [n, [key, rx]] of COMPILED.entries()) {
    if (key === 'yield_nmr' && COMPILED[n - 1]?.[0] === key) continue;
    for (const m of key === 'yield_nmr' ? inOrder : all(rx, t)) {
      if (taken(m.index, m.index + m[0].length)) continue;
      let v = m.groups!.v.replace(/\s+/g, '');
      if (key === 'ee') v = signedEe(t, m);
      if (key === 'yield_nmr') {
        const is = methodYield(t, m, labelish);
        if (is === 'isolated') continue;
        if (is === 'other') { ((found.other_percent ??= []) as string[]).push(v); take(m.index, m.index + m[0].length); continue; }
      }
      if (m.groups!.u) v = `${v} ${m.groups!.u}`;
      else if (key === 'temperature' && /\d$/.test(v)) v = `${v} °C`;
      else if (key === 'loading') v = `${v} mol%`;
      const end = m.index + m[0].length;
      // (only after the first NMR yield, the one kept: a later one, and its bracket, is another product's)
      if (key === 'yield_nmr' && !('yield_nmr' in found)) own = isolated.get(/\s/.test(t[end] ?? '') ? end + 1 : end);
      if (!(key in found)) found[key] = v;
      // (what the brackets between an ee's label and its number say is read too: "ee (10 mg scale, 85% yield), −94%")
      const noted = key === 'ee' ? m[0].lastIndexOf(')=') + 1 : 0;
      take(m.index + noted, m.index + m[0].length);
    }
  }
  // ("95% NMR yield (85% isolated)": the bracket is the yield, where no other is given)
  if (own && !('yield' in found)) {
    const { v, inner } = own;
    found.yield = v;
    const others = (found.alternative_results as string[]).filter((_, i, l) => i !== l.indexOf(inner));
    if (others.length) found.alternative_results = others; else delete found.alternative_results;
  }
  for (const m of all(PCT(), t)) {
    if (taken(m.index, m.index + m[0].length)) continue;
    const v = m.groups!.v.replace(/\s+/g, '');
    // ("3a, 85% yield by NMR, 98% purity": the purity is no yield)
    const purity = /^\s?(?:(?:HPLC|GC|NMR|chemical|isomeric)\s)?(?:pur(?:e|ity)|conv(?:erted|ersion))(?![A-Za-z])/i.test(t.slice(m.index + m[0].length, m.index + m[0].length + 40));
    // (or named before it, "94% ee. Purity 98% by GC")
    const named = /(?:^|[^A-Za-z])(?:(?:im)?purity|conversion)(?:\s?\([^()]{1,30}\)|\s(?:determined\s|measured\s)?by\s(?:(?:chiral|quantitative|analytical|reversed?[- ]phase)\s)?(?:[\d⁰¹²³⁴⁵⁶⁷⁸⁹]{1,3}(?:[HBCFNP]|S[ein]|Pt)(?:\s?\{[1¹]H\})?\s)?[\w/-]{1,10}(?:\s?\([^()]{1,30}\))?|\sof\s\d{1,3}[a-z]?(?=\s?[=:]))?\s?(?:(?:of|was|is|[=:])\s?)?(?:[<>≥≤~≈]\s?)?$/i.test(t.slice(Math.max(0, m.index - 100), m.index));
    if (!('yield' in found) && labelish && !purity && !named) { found.yield = v; found.yield_assumed = true; }
    else ((found.other_percent ??= []) as string[]).push(v);
    take(m.index, m.index + m[0].length);
  }
  if ('er' in found && !('ee' in found)) {
    const ee = erToEe(String(found.er));
    if (ee !== null) found.ee_from_er = ee;
  }
  return { found, t, spans };
}

const SELECTIVITY = COMPILED.filter(([k]) => ['ee', 'de', 'er', 'dr', 'rr', 'ez'].includes(k)).map(([, rx]) => rx);

/** Does a bracket hold only an ee/er/dr ("95% ee", "90% ee, 10:1 dr")? */
function onlySelectivity(inner: string): boolean {
  let rest = inner;
  for (const rx of SELECTIVITY) { rx.lastIndex = 0; rest = rest.replace(rx, ' '); }
  return rest !== inner && !/[\d%]/.test(rest);
}

/** "97:3" → 94.0 (the ee of the major enantiomer); null if it isn't a ratio. */
export function erToEe(ratio: string): number | null {
  const parts = normalize(ratio).replace(/[<>≥≤\s]/g, '').split(':');
  if (parts.length !== 2) return null;
  const [a, b] = parts.map((x) => (/^[+-]?(\d+\.?\d*|\.\d+)$/.test(x) ? Number(x) : NaN));
  if (!Number.isFinite(a) || !Number.isFinite(b) || a + b <= 0) return null;
  return Math.round((Math.abs(a - b) / (a + b)) * 1000) / 10;
}

/** Candidate compound labels in free text (tokens shaped like 3a, 12, S4). */
export function findIds(text: string): string[] {
  const out: string[] = [];
  // (commas inside a stereo prefix such as "(S,S)-3b", or the slash of "(E/Z)-3b", don't split it)
  const t = normalize(text).replace(new RegExp(String.raw`\((?:${DESCRIPTOR}(?:\s*,\s*${DESCRIPTOR})*|D,L)\)-|\bD,L-(?=S?\d)`, 'g'), (m) => m.replace(/\s*,\s*/g, '\x00').replace(/\//g, '\x01'))
    // (nor do those of a name after one: (2R,3S)-2,3-dibromobutane is no compound 2)
    .replace(/\)-\d{1,2}[a-z]?'{0,3}(?:,\d{1,2}[a-z]?'{0,3}){1,12}(?=-(?:[a-z(]|[A-Z][a-z]))/g, (m) => m.replace(/,/g, '\x00'));
  const toks = t.split(/[\s,;/]+/).filter(Boolean).map((x) => x.replace(/\x00/g, ',').replace(/\x01/g, '/'));
  toks.forEach((raw, n) => {
    if (n && NOT_ID_BEFORE.test(toks[n - 1])) return;
    if (/^\(\d+\)$/.test(raw)) return; // "(4)": an equation number
    if (/^\d+\.$/.test(raw)) return; // "2. H2O": a numbered step
    let tok = trimEndChars(raw, '.,;:');
    if (!(tok.startsWith('(') && tok.includes(')-'))) tok = trimChars(/\d(?:[a-z]{0,3}|[A-Z]{1,2})'*\((?:rac|rel|RS|±)\)$/.test(tok) ? `${tok})` : tok, '()[]').replace(/(\((?:rac|rel|RS|±))$/, '$1)');
    if (tok && ((ID_RE.test(tok) && !/^\d{4}$/.test(tok)) || (capitalId(tok) && capitalIdFits(toks, n)))) out.push(tok);
  });
  return out;
}

/** Most label-like first: bold, then letter-suffixed (3c), then bare. */
export function rankIds(ids: string[], bold: readonly string[] = []): string[] {
  const u = uniq(ids);
  const score = (i: string): number[] => [bold.includes(i) ? 0 : 1, LETTERED.test(i) ? 0 : 1, u.indexOf(i)];
  return [...u].sort((a, b) => { const x = score(a), y = score(b); return x[0] - y[0] || x[1] - y[1] || x[2] - y[2]; });
}

const words = (s: string): string[] => s.split(/\s+/).filter(Boolean);

/** {text, ids, values…, footnotes} for one snippet. */
export function annotateText(text: string): Rec {
  // (runs of spaces read as one: the patterns below would retry from each space of a long run)
  // (before the compound numbers are read: the 94 of "94,5%" is not one)
  const [clean, notes] = splitFootnotes(decimalCommas(oneSpace(normalizeValues(text))));
  const { found: vals, t, spans } = valuesWithPlaces(clean);
  let idText = clean;
  if ('alternative_results' in vals) idText = clean.replace(/\((?=[^()]*%)[^()]*\)/g, ' '); // IDs inside "(40% recovered 8c)" aren't the label
  let ids = findIds(idText);
  // drop tokens that are really numbers inside values ("95" of "95:5 er")
  const valueNums = new Set(Object.entries(vals).filter(([k]) => k !== 'yield_assumed').map(([, v]) => pyStr(v)).join(' ').match(/\d+(?:\.\d+)?/g) ?? []);
  // (unless it stands before them all: the label 1 of "1, 85%, 10:1 dr", not the count of "92%, 10:1 dr, 1 equiv")
  const lead = t.slice(0, Math.min(t.length, ...spans.map(([a]) => a)));
  const own = new Set(findIds(lead.replace(/\(?\b\d+(?:\.\d+)?\s?(?:equiv|eq\b|steps?\b|examples?\b|h\b|min\b|mL\b|mm?ol\b|m?g\b)[^,;()]{0,40}\)?/gi, ' ')));
  ids = ids.filter((i) => !valueNums.has(i) || own.has(i));
  if (words(clean).length > 8) ids = ids.filter((i) => !/^\d+$/.test(i)); // running text: bare numbers are rarely labels
  const rec: Rec = { text, ids: rankIds(ids), ...vals };
  if (notes.length) rec.footnotes = notes;
  return rec;
}

/** The one compound label of a label line that also holds other numbers ("3a, n = 2", "3a (from 1b)"); '' if it can't be told. */
export function singleLabel(text: string, ids: string[]): string {
  const clean = splitFootnotes(normalize(text))[0];
  const outside = findIds(clean.replace(/\([^()]*\)/g, ' ')).filter((i) => ids.includes(i));
  for (const pool of [outside, ids]) {
    const lettered = uniq(pool).filter((i) => LETTERED.test(i));
    if (lettered.length === 1) return lettered[0];
  }
  return '';
}

export const VALUE_KEYS = ['yield', 'yield_nmr', 'ee', 'er', 'dr', 'conversion', 'de', 'rr', 'ez'];
export const hasValues = (rec: Values): boolean => VALUE_KEYS.some((k) => k in rec);

// ---------------------------------------------------------------- spans and lines

/** A piece of text with its box (y down). */
export interface Span { text: string; x0: number; y0: number; x1: number; y1: number; size: number; bold?: boolean; script?: boolean; italic?: boolean }

/** A line of text: its words, box and size, what was bold, and how it was marked (in a table, a footnote, body text). */
export interface Line {
  text: string;
  bbox: [number, number, number, number];
  size: number;
  bold_parts: string[];
  starts_with_marker: boolean;
  in_table?: boolean;
  footnote?: boolean;
  body?: boolean;
  [k: string]: unknown;
}

const MARKER_TEXT = /^\[?([a-h](?:\s*,\s*[a-h])*)\]?$/;

/** "b" → ["b"], "a,b" → ["a", "b"], "[c]" → ["c"]; [] for anything else. */
export function markerLetters(text: string): string[] {
  const m = MARKER_TEXT.exec(text.trim());
  return m ? m[1].match(/[a-h]/g) ?? [] : [];
}

/** Flag spans set smaller than the text beside them as scripts (superscript footnote letters, subscript digits). */
export function markScripts(spans: Span[]): Span[] {
  const buckets = new Map<number, Span[]>();
  const cyOf = (s: Span): number => (s.y0 + s.y1) / 2;
  for (const s of spans) { const k = Math.floor(cyOf(s) / 4); buckets.set(k, [...(buckets.get(k) ?? []), s]); }
  for (const s of spans) {
    const cy = cyOf(s), b = Math.floor(cy / 4);
    let big = s.size;
    for (let k = b - 2; k <= b + 2; k++) {
      for (const o of buckets.get(k) ?? []) {
        if (o === s || Math.abs(cyOf(o) - cy) >= 0.7 * Math.max(o.size, s.size)) continue;
        if (Math.min(Math.abs(o.x0 - s.x1), Math.abs(s.x0 - o.x1)) < 1.5 * Math.max(o.size, s.size)) big = Math.max(big, o.size);
      }
    }
    if (s.size < 0.8 * big) s.script = true;
  }
  return spans;
}

const round1 = (v: number): number => Math.round(v * 10) / 10;

/**
 * Merge spans on the same baseline into lines (ChemDraw text often arrives as one span per run).
 * Sub/superscripts join the text they belong to without a space (BF3K, 90%^a); a superscript
 * footnote letter becomes "^a". A gap wider than about one character height starts a new line,
 * so table columns and labels side by side stay apart.
 */
export function groupLines(spansIn: Span[], ygap = 2.5): Line[] {
  const spans = spansIn.filter((s) => s.text.trim());
  if (!spans.length) return [];
  type G = { spans: Span[]; bbox: [number, number, number, number]; size: number };
  const groups: G[] = [];
  const plain = spans.filter((s) => !s.script).sort((a, b) => round1(a.y1) - round1(b.y1) || a.x0 - b.x0);
  for (const s of plain) {
    let home: G | null = null;
    for (let i = groups.length - 1; i >= 0; i--) {
      const g = groups[i], b = g.bbox, last = g.spans[g.spans.length - 1];
      if (Math.abs(b[3] - s.y1) < ygap && s.x0 - b[2] < 1.0 * Math.max(s.size, g.size) && (s.x0 - b[2] >= -1.5 || s.x0 >= last.x0 + 0.6 * (last.x1 - last.x0))) { home = g; break; }
      if (b[3] < s.y1 - 3 * Math.max(s.size, 1)) break;
    }
    if (!home) groups.push({ spans: [s], bbox: [s.x0, s.y0, s.x1, s.y1], size: s.size });
    else {
      const b = home.bbox;
      home.spans.push(s);
      b[2] = Math.max(b[2], s.x1);
      b[1] = Math.min(b[1], s.y0); b[3] = Math.max(b[3], s.y1);
    }
  }
  for (const s of spans.filter((x) => x.script)) {
    const mid = (s.y0 + s.y1) / 2;
    let best: G | null = null;
    for (const g of groups) {
      const b = g.bbox;
      if (b[1] - 1.5 <= mid && mid <= b[3] + 1.5 && b[0] - g.size <= s.x0 && s.x0 <= b[2] + 0.6 * g.size) {
        if (!best || b[0] > best.bbox[0]) best = g;
      }
    }
    if (!best) groups.push({ spans: [s], bbox: [s.x0, s.y0, s.x1, s.y1], size: s.size });
    else { best.spans.push(s); best.bbox[0] = Math.min(best.bbox[0], s.x0); best.bbox[2] = Math.max(best.bbox[2], s.x1); }
  }
  const lines: Line[] = [];
  for (const g of groups) {
    let text = '', first = true, prev: Span | null = null, startsMarker = false;
    const bold: string[] = [];
    for (const s of [...g.spans].sort((a, b) => a.x0 - b.x0)) {
      let piece = s.text.trim();
      const letters = s.script ? markerLetters(piece) : [];
      if (letters.length) piece = letters.map((x) => `^${x}`).join('');
      if (first) { startsMarker = letters.length > 0; text = piece; }
      else {
        const gap = s.x0 - prev!.x1;
        let glue = s.script || /[(\-/^]$/.test(text) || (gap < 0.12 * s.size && !/^\s/.test(s.text)) || /^[,.;:)%]/.test(piece) ? '' : ' ';
        if (prev!.script && !s.script && /^[\p{L}\p{N}]/u.test(piece) && !(prev!.text.trim() && markerLetters(prev!.text).length)) glue = '';
        text += glue + piece;
      }
      if (s.bold && !s.script) bold.push(s.text.trim());
      first = false;
      prev = s;
    }
    lines.push({ text: text.replace(/\s+/g, ' ').trim(), bbox: [...g.bbox], size: g.size, bold_parts: bold, starts_with_marker: startsMarker });
  }
  lines.sort((a, b) => a.bbox[1] - b.bbox[1] || a.bbox[0] - b.bbox[0]);
  return lines;
}

// ---------------------------------------------------------------- tables

const HEADER_KW = /^(entry|run|%\s*(?:yield|conv|ee|de|er|dr)\b|%\s*(?:ee|er|dr)[a-h]\b|yield|ee|er|dr|d\.\s?r\.|e\.r\.|conv|time|t\s*\(|temp|solvent|catalyst|cat\.|ligand|base|additive|substrate|product|selectivity|ratio|aryl|alkyne|alkene|amine|ketone|aldehyde|.*\(%\)|.*mol\s*%|[A-Z]?\d?\s*\/\s*\d)/i;
const FIELD: [string, RegExp][] = [
  ['entry', /^(entry|run)/i], ['product_id', /^product/i],
  ['substrate_id', /^(aryl|substrate|starting|alkyne|alkene|amine|ketone|aldehyde|reactant|sm\b)/i],
  // (which yield, isolated or by NMR, GC or HPLC: yieldKinds)
  // (a quantum yield is a dye's, not the product's)
  ['yield', /^(?![^]*quantum)[^]*yield/i], ['ee', /^(?:\(?%\)?\s*)?ee[a-h]?\b|\bee[a-h]?\s*\(|e\.e\./i],
  ['er', /^(?:\(?%\)?\s*)?er[a-h]?\b|\ber[a-h]?\s*\(|e\.r\./i],
  ['dr', /^(?:\(?%\)?\s*)?dr[a-h]?\b|\bdr[a-h]?\s*\(|d\.\s?r\./i],
  ['conversion', /conv/i], ['time', /^time|^t\s*\((h|min)/i],
  ['temperature', /^temp|^T\s*\(°/i], ['loading', /mol\s*%/i],
];

// "NMR yield", "GC-MS yield": a method and the yield it gives
const METHOD_YIELD = /\b(?:q?nmr|gc|u?hplc|u?plc|lc)(?:[-/\s](?:ms|fid))?(?:\s{1,3}|-)yield/i;
// "NMR (isolated) yield" and "Isolated (NMR) yield"
const METHOD_ISOLATED = /\b(?:q?nmr|gc|u?hplc|u?plc|lc)(?:[-/\s](?:ms|fid))?\s{0,3}[[(]\s?isol(?:ated|\.)?\s?[\])]\s{0,3}yield/i;
const ISOLATED_METHOD = /\bisol(?:ated|\.)?\s{0,3}[[(][^()[\]]{0,12}\b(?:q?nmr|gc|u?hplc|u?plc|lc)(?:[-/\s](?:ms|fid))?\s?[\])]\s{0,3}yield/i;
const A_METHOD = /(?:^|[^a-z])(?:q?nmr|gc|u?hplc|u?plc|lc)(?:[-/\s](?:ms|fid))?(?![a-z])/i;
// What a header may hold between "yield" and the method it was found with: the unit (with a footnote's letter), what it is a
// yield of, and how the method is brought in ("Yield of product 3a (%)b, determined by crude ¹H NMR")
const YIELD_UNIT = /[[(]\s{0,2}%\s{0,2}[\])](?:[a-h](?![a-z]))?|(?:\bin\s)?%(?:[a-h](?![a-z]))?/gi;
const YIELD_OF = /\bof\s(?:the\s)?(?:(?:crude|desired|product|compound|ketone|alcohol|amide|amine|ester|adduct)s?\s){0,2}[^\s()[\],;/]{1,12}(?:\/\d[^\s()[\],;/]{0,8})?/i;
const BY_METHOD = /\b(?:as|determined|measured|estimated|calculated|by|via|from|using|crude|quantitative|the)\b/gi;
const NUCLEUS_BEFORE = /[\d⁰¹²³⁴⁵⁶⁷⁸⁹]{1,3}\s?(?:h|c|f|p|b|n|si|se|sn|pt|li|o|al)(?:\s?\{[^{}]{0,20}\})?[\s-]{0,3}$/i;

/** Where in a header the method its yield was found with ends ("Yield (GC)", "Yield (%) by NMR", "Yield (%, NMR)"); -1 for none, as when the method is another value's: "Yield (%) / ee (HPLC)", "Yield (%), HPLC % ee", "Yield (%) by HPLC (ee)". */
function yieldMethodEnd(h: string): number {
  const y = /yields?/i.exec(h);
  if (!y) return -1;
  const from = y.index + y[0].length;
  const m = A_METHOD.exec(h.slice(from));
  if (!m) return -1;
  const gap = h.slice(from, from + m.index + 1).replace(/[a-z]$/i, '').replace(NUCLEUS_BEFORE, '').replace(YIELD_UNIT, ' ').replace(YIELD_OF, ' ').replace(BY_METHOD, ' ');
  if (/[^\s,;:([\-]/.test(gap)) return -1;
  const end = from + m.index + m[0].length;
  const rest = h.slice(end);
  if (!namesOther(rest) && !/\bt\s?_?\{?R\b|\bret(?:ention|\.)|\btime\b/.test(rest)) return end;
  // (another value after it: the method is the yield's only when it is in the yield's brackets or comes with "by", and a sign sets the other value off)
  const bound = /[([][^)\]]*$/.test(h.slice(from, end)) || /\b(?:by|via|using)\b/i.test(h.slice(from, end));
  // (NMR gives no ee, purity or retention time: "Yield (NMR) (ee)")
  if (bound && /nmr$/i.test(m[0]) && !/(?:^|[^a-z])(?:d\.?\s?r\.?|r\.?r\.?|diastereo\w*|regio\w*|ratio|conv\w*|selectiv\w*|isomers?)(?![a-z])/i.test(rest)) return end;
  // (and a value in brackets after "by NMR" or "(GC)" is a second one: "Yield (%) by NMR (dr)". HPLC may be how that one was measured)
  if (bound && /nmr|gc/i.test(m[0]) && /^\s?(?:%\s?)?[)\]]?\s?(?:[[(]?%[\])]?\s?)?[[(]/.test(rest)) return end;
  return bound && /^\s?(?:%\s?)?[)\]]?\s?(?:[[(]?%[\])]?\s?)?(?:[,;/|&+]|and\b)/i.test(rest) ? end : -1;
}

/**
 * Which yields a column headed so holds: its first number's, and the one of a second number beside
 * it ("85 (90)" under "Isolated yield (NMR yield)"), '' for none. An NMR, GC or HPLC yield is not
 * the isolated yield, which is the one compared with the SI's.
 */
export function yieldKinds(h0: string): ['yield' | 'yield_nmr', 'yield' | 'yield_nmr' | ''] {
  const h = normalize(h0);
  if (METHOD_ISOLATED.test(h)) return ['yield_nmr', 'yield'];
  if (ISOLATED_METHOD.test(h)) return ['yield', 'yield_nmr'];
  const own = METHOD_YIELD.exec(h);
  const start = own ? own.index : 0, end = own ? own.index + own[0].length : yieldMethodEnd(h);
  if (end < 0) return ['yield', ''];
  // (the isolated yield, or a yield with no method, named first: "Isolated yield (NMR yield)", "Yield (%) (NMR yield)",
  // "Isolated yield (%) (NMR)"; but "Isolated yield (%) by HPLC" holds one yield, of a product purified so)
  if (!own && /\bisol(?:ated|\b)/i.test(h.slice(0, end))) return ['yield', /[([/][^)\]]*$/.test(h.slice(0, end)) ? 'yield_nmr' : ''];
  if (own && (/\bisol(?:ated|\b)/i.test(h.slice(0, start)) || /yield/i.test(h.slice(0, start)))) return ['yield', 'yield_nmr'];
  const rest = h.slice(end);
  return ['yield_nmr', /\bisol(?:ated|\b)/i.test(rest) && !namesOther(rest) ? 'yield' : ''];
}

/** A column header without its footnote letters. */
const headerText = (h0: string): string => splitFootnotes(h0.trim())[0].trim().replace(/([)%])[a-h]$/, '$1');

/** What a title says of the starting material left over, whose ee and yield are not the product's: "ee (recovered SM)", "ee of remaining 1a". */
export const NOT_THE_PRODUCTS = /\b(?:recov(?:ered|ery|\.)|remaining|unreacted|unconsumed|residual|reisolated)|\bof\s(?:the\s)?rec(?:ov)?\b|\bof\s(?:the\s)?(?:SM|s\.\s?m\.|starting\s+material|substrate)(?![a-z])|[([]\s?(?:SM|s\.\s?m\.|starting\s+material|substrate)\s?[)\]]/i;

/** The same beside an ee, where the substrate is named for no other reason: "ee (%), SM", "ee of starting alcohol". */
const LEFT_OVER = /\b(?:SM|s\.\s?m\.|starting)(?![a-z])|[([]\s?substrate\b/i;

export function headerField(h0: string): string {
  const h = headerText(h0);
  const left = NOT_THE_PRODUCTS.test(h);
  for (const [name, rx] of FIELD) {
    if (!rx.test(h)) continue;
    const field = name === 'yield' ? yieldKinds(h)[0] : name;
    if (['ee', 'er', 'dr'].includes(field) ? !left && !LEFT_OVER.test(h) : !left || field !== 'yield') return field;
  }
  return h;
}

/** A number alone, as a yield is given: "90", ">95%", "~90", "quant.". */
const ONE_YIELD = /^(?:[<>≥≤~≈]?\s?\d{1,3}(?:\.\d{1,2})?\s?%?|quant(?:\.|itative)?)$/i;
/**
 * A yield cell's two values, "85 (90)" or "85/90": the one outside the brackets or before the slash, and the other. Only a
 * number (or "quant.") alone there is a second yield: in "85 (99% ee)", "85 (1.2 g)" or "85 (5:1)" the cell is one yield.
 */
function twoYields(cell: string): [string, string] {
  const m = /^([^()[\]/]{0,40})[([]([^()[\]]{1,20})[)\]]([^()[\]/]{0,40})$/.exec(cell);
  if (m && ONE_YIELD.test(m[2].trim())) return [m[1].trim() || m[3].trim(), m[2].trim()];
  const [a, b, more] = cell.split('/').map((x) => x.trim());
  return b && more === undefined && ONE_YIELD.test(b) && (ONE_YIELD.test(a) || /^(?:-|n\.?d\.?|trace)$/i.test(a)) ? [a, b] : [cell, ''];
}

/** A header for a yield and the ee beside it, "Yield (ee) (%)", "Yield (%)/ee (%)"; one that names a method or a third value is none. */
const YIELD_AND_EE = /^(?:isolated\s)?yield\s?(?:[([]%[)\]]\s?)?[([/,]\s?(?:%\s?)?(?:ee|e\.\s?e\.)[a-h]?(?:,?\s?%)?\s?[)\]]?(?:[a-h](?![a-z]))?\s?(?:[([]?%[)\]]?)?$/i;
/** The ee in brackets at the end of such a column's cell: the 97 of "85 (97)" and "85 (97% ee)", "quant. (−96)", "85 (98,5)". */
const BRACKETED_EE = /[([]\s?([<>≥≤]?)\s?([-−–]?)(\d{1,3}(?:[.,]\d{1,2})?)\s?%?\s?(?:ee|e\.\s?e\.)?\s?[)\]]$/i;

type Row = { cy: number; lines: Line[] };
function rowsByY(lines: Line[], tol = 3.0): Row[] {
  const rows: Row[] = [];
  for (const L of [...lines].sort((a, b) => a.bbox[1] - b.bbox[1])) {
    const cy = (L.bbox[1] + L.bbox[3]) / 2;
    if (rows.length && Math.abs(cy - rows[rows.length - 1].cy) < tol) rows[rows.length - 1].lines.push(L);
    else rows.push({ cy, lines: [L] });
  }
  return rows;
}

/**
 * The columns of each of a table's halves set side by side ("Entry, Product, Yield, Entry, Product, Yield"), as their
 * numbers; all of them as one when it has no halves. A half starts at each repeat of the entry's or the product's column,
 * with the columns that come before it in each half;
 * a half can lack a column that the other has.
 */
export function columnBlocks(titles: readonly string[]): number[][] {
  const fields = titles.map((t) => headerField(normalize(t)).replace(/\s+/g, ' ').trim().toLowerCase());
  const all = fields.map((_, k) => k);
  const first = all.find((k) => ['entry', 'product_id'].includes(fields[k]) && fields.indexOf(fields[k], k + 1) > 0);
  if (first === undefined) return [all];
  const repeats = all.filter((k) => fields[k] === fields[first]);
  // (what stands before it in every half is the half's too: "Yield, Product, ee, Yield, Product, ee", "Substrate, Product, Yield, Substrate, …")
  const gap = Math.min(first, ...repeats.slice(1).map((s, i) => s - repeats[i] - 1));
  let lead = 0;
  while (lead < gap && fields[first - lead - 1] && repeats.every((s) => fields[s - lead - 1] === fields[first - lead - 1])) lead++; // bounded: up to the columns between two halves
  const starts = repeats.map((s) => s - lead);
  const blocks = starts.map((s, i) => all.slice(i ? s : 0, starts[i + 1] ?? all.length));
  const sets = blocks.map((b, i) => new Set(b.filter((k) => k >= starts[i] && fields[k]).map((k) => fields[k])));
  const within = (a: Set<string>, b: Set<string>): boolean => [...a].every((x) => b.has(x));
  // (each half has a result of its own beside what both have: "Product, Yield, ee, Product, Yield, dr")
  const sharesMore = (a: Set<string>, b: Set<string>): boolean => [...a].filter((x) => b.has(x)).length > 1;
  const results = (x: Set<string>): number => ['yield', 'yield_nmr', 'ee', 'er', 'dr', 'conversion'].filter((f) => x.has(f)).length;
  // (or each half starts with its product and has two results or more, which are that one's: "Product, Yield, ee, Product, Conversion, dr")
  // (what only names the row may stand before the first: "Entry, Product, Yield, ee, Product, Conversion, dr")
  const ownResults = fields.slice(0, starts[0]).every((f) => !['yield', 'yield_nmr', 'ee', 'er', 'dr', 'conversion'].includes(f)) && sets.every((x) => results(x) > 1);
  return sets.every((x) => results(x) > 0 && (ownResults || within(x, sets[0]) || within(sets[0], x) || sharesMore(x, sets[0]))) ? blocks : [all];
}

export interface TableRow { cells: Record<string, string>; fields: Values; bbox: [number, number, number, number] }
export interface Table { columns: string[]; rows: TableRow[]; bbox: [number, number, number, number] }

/**
 * Text-layer tables: a header row with at least three column titles, at least two of them
 * results/condition keywords, then body rows anchored on the first column (usually Entry).
 * Marks the lines used (in_table).
 */
/** The short line right over a title, or ''; a table's caption and a line across it are none. */
function lineOver(above: Row | undefined, c: Line): string {
  const over = above?.lines.find((L) => L.bbox[0] < c.bbox[2] && c.bbox[0] < L.bbox[2] && c.bbox[1] - L.bbox[3] < 1.5 * c.size)?.text.trim() ?? '';
  return over.length < 40 && !/^(?:table|scheme)\b/i.test(over) ? over : '';
}
const RESULT_FIELDS = ['yield', 'yield_nmr', 'ee', 'er', 'dr', 'conversion'];
/** A product cell's first label, without what follows it: "3a" of "3a (Me)", "3a, R = Me" and "3a + 3a′"; its hyphens plain. */
const firstLabel = (cell: string): string => /^(?:\([^()\s]{1,6}\)-?)?[^\s,(+]+(?=\s?[(,+]|$)/.exec(cell.trim().replace(/[\u2010\u2011]/g, '-'))?.[0] ?? cell.trim();
/** Whether a cell in the row under a header makes it a row of values, not a second line of the heading: a compound's number under Product, "3a", "(S)-3a", not "(product 3)" or "No.". */
export const isValueUnder = (title: string, cell: string): boolean => ['product_id', 'substrate_id'].includes(headerField(title)) && /^(?:\([^()\s]{1,6}\)-?)?(?:[A-Za-z]{1,6}-)?[A-Z]?\d{1,3}[A-Za-z]{0,2}['′]?(?:[·∙⋅•][A-Za-z\d]{1,8}|-[a-z]\d{0,2})?$/.test(splitFootnotes(firstLabel(cell))[0].trim());
/** Whether a number is that of a series the next label is of: "3" or "(S)-3" over "3a". */
const isSeriesOf = (number: string, label: string): boolean => { const n = /(\d{1,3})['′]?$/.exec(number.trim())?.[1]; return !!n && (/(\d{1,3})[a-z]/.exec(label)?.[1] ?? '') === n; };
/** Whether the row under a header is a compound's own: it has something in its product's (or substrate's) column, other than that title again (a cell merged down). */
const isOwnRow = (titles: readonly string[], cells: readonly string[]): boolean => titles.some((t, k) => ['product_id', 'substrate_id'].includes(headerField(t)) && !!cells[k]?.trim() && cells[k].trim() !== t.trim());
/**
 * A table's titles with the words over them, and those in the row under the heading where that row is a second line of it ("(recovered SM)" below "ee (%)"): not
 * where it has an entry or a product, whose own note it is. Where the column is then not clear, no value is read from it: of two with one title, one of which has
 * such a note, neither; nor an ee, er or dr with one beside what can be a heading's number, "3" over "3a", "No.".
 */
export function titlesWithNotes(titles: readonly string[], over: readonly string[], cells: readonly string[], next: readonly string[]): string[] {
  if (!isOwnRow(titles, cells)) return titles.map((t, k) => withWordsOver(over[k], t, cells[k]));
  const fields = titles.map(headerField), isNote = (k: number): boolean => RESULT_FIELDS.includes(fields[k]) && !!cells[k] && isLeftOver(cells[k]);
  const isNumber = titles.some((t, k) => isValueUnder(t, cells[k] ?? '') && !isSeriesOf(cells[k] ?? '', next[k] ?? ''));
  const isUnclear = (k: number): boolean => RESULT_FIELDS.includes(fields[k]) && titles.some((t, n) => t === titles[k] && isNote(n) && (n !== k || titles.some((x, m) => m !== k && x === t) || (!isNumber && ['ee', 'er', 'dr'].includes(fields[k]))));
  return titles.map((t, k) => (isUnclear(k) ? `${t} (recovered)` : withWordsOver(over[k], t)));
}
/** A result's title with the words over it, or right under it, that say it is not the product's yield or ee: "Quantum" over "yield (%)", "Recovered 1" over "ee (%)". */
function withWordsOver(over: string, title: string, under = ''): string {
  if (!['yield', 'yield_nmr', 'ee', 'er', 'dr'].includes(headerField(title))) return title;
  if (/quantum/i.test(over)) return `Quantum ${title}`;
  return [over, /^(?:\W?\d|n\.?\s?[rd]\b|trace|quant|[-–—])/i.test(under.trim()) ? '' : under].some((x) => NOT_THE_PRODUCTS.test(x) || LEFT_OVER.test(x)) || /^substrate$/i.test(over) ? `${title} (recovered)` : title;
}
export function findTables(lines: Line[]): Table[] {
  const tables: Table[] = [];
  const ys = rowsByY(lines);
  const usedRows = new Set<number>();
  ys.forEach((hdr, i) => {
    if (usedRows.has(i)) return;
    const cells = hdr.lines.filter((L) => !markerLetters(L.text).length).sort((a, b) => a.bbox[0] - b.bbox[0]);
    const plain = cells.map((c) => c.text);
    // (the words over a title, and those under it: "(recovered SM)" below "ee (%)")
const shared = (L: Line, c: Line): number => Math.min(L.bbox[2], c.bbox[2]) - Math.max(L.bbox[0], c.bbox[0]);
// (in a row with nothing in the first column: in one with an entry, "n.r. (SM recovered)" is a value)
    const left = cells[0], nextRow = ys[i + 1];
    const below = cells.map((cell) => nextRow?.lines.find((L) => shared(L, cell) > 0 && cells.every((x) => x === cell || shared(L, x) < shared(L, cell)))?.text ?? '');
    const after = cells.map((cell) => ys[i + 2]?.lines.find((L) => shared(L, cell) > 0 && cells.every((x) => x === cell || shared(L, x) < shared(L, cell)))?.text ?? '');
    const noteRow = nextRow?.lines.some((L) => shared(L, left) > 0 || L.bbox[0] < left.bbox[2]) ? undefined : nextRow;
    const under = noteRow ? below : cells.map(() => '');
    // (not in a table of two halves, which are told by their titles)
    const names = columnBlocks(plain).length > 1 ? plain : titlesWithNotes(plain, cells.map((c) => lineOver(ys[i - 1], c)), under, after);
    if (cells.length < 3 || names.filter((t) => HEADER_KW.test(splitFootnotes(t)[0])).length < 2) return;
    if (!names.some((t) => ['yield', 'yield_nmr', 'ee', 'er', 'dr', 'conversion', 'entry'].includes(headerField(t)))) return;
    const xStarts = cells.map((c) => c.bbox[0]);
    const xEnd = Math.max(...cells.map((c) => c.bbox[2])) + 40;
    const centered = (L: Line): number => cells.findIndex((c) => Math.abs(L.bbox[0] + L.bbox[2] - c.bbox[0] - c.bbox[2]) < 4);
    // (a long cell centered under its title starts left of it)
    const colOf = (L: Line): number => { if (centered(L) >= 0 && !xStarts.some((x) => Math.abs(x - L.bbox[0]) < 3)) return centered(L); const ks = xStarts.map((x, k) => (x <= L.bbox[0] + 4 ? k : -1)).filter((k) => k >= 0); return ks.length ? Math.max(...ks) : 0; };
    const body: [number, Row][] = [];
    // (a row of notes under the results' titles, "(product 3)" and "(recovered 1)", is none of the values)
    const result = (L: Line): boolean => RESULT_FIELDS.includes(headerField(plain[colOf(L)]));
    const notes = noteRow && noteRow.lines.length > 0 && noteRow.lines.every((L) => /^\([^\d%]/.test(L.text.trim()) && result(L)) ? i + 1 : -1;
    let lastY = hdr.cy;
    for (let j = i + 1; j < ys.length; j++) {
      const row = ys[j];
      if (row.cy - lastY > 45) break;
      const wide = row.lines.filter((L) => L.bbox[2] - L.bbox[0] > 0.6 * (xEnd - xStarts[0]));
      if (wide.length || row.lines.some((L) => /^(table|scheme|figure)\b/i.test(L.text))) break;
      if (row.lines.filter((c) => HEADER_KW.test(c.text)).length >= 3) break; // the next table's header
      if (j !== notes) body.push([j, row]);
      lastY = row.cy;
    }
    const entryCol = headerField(names[0]) === 'entry';
    const kept: [number, Row][] = [];
    for (const [j, row] of body) {
      const first = row.lines.filter((L) => colOf(L) === 0 && xStarts[0] - 10 <= L.bbox[0]);
      if (entryCol && first.length && !/^\d{1,3}[a-h]?$/.test(splitFootnotes(first[0].text.trim())[0].trim())) break; // a footnote or body text ends the table
      kept.push([j, row]);
    }
    const cellsIn = kept.flatMap(([, row]) => row.lines).filter((L) => xStarts[0] - 10 <= L.bbox[0] && L.bbox[0] <= xEnd);
    const inOrder = [...cellsIn].sort((a, b) => a.bbox[1] - b.bbox[1] || a.bbox[0] - b.bbox[0]);
    // (each half of a table set in two halves side by side has rows of its own)
    const outRows = columnBlocks(names).flatMap((cols) => {
      const anchors = cellsIn.filter((L) => colOf(L) === cols[0]).sort((a, b) => a.bbox[1] - b.bbox[1]);
      const middle = (L: Line): number => (L.bbox[1] + L.bbox[3]) / 2;
      // (two compounds at one entry, or one in a row with no entry, are a row each: a value goes to the nearer one, not to the first)
      const idCol = ['product_id', 'substrate_id'].map((f) => cols.find((k) => headerField(names[k]) === f)).find((k) => k !== undefined && k !== cols[0]);
      const numbers = idCol === undefined ? [] : inOrder.filter((L) => colOf(L) === idCol && isValueUnder(names[idCol], L.text));
      const mine = anchors.flatMap((L) => {
        const own = numbers.filter((n) => anchors.every((a) => a === L || Math.abs(middle(a) - middle(n)) > Math.abs(middle(L) - middle(n)) || (Math.abs(middle(a) - middle(n)) === Math.abs(middle(L) - middle(n)) && anchors.indexOf(a) > anchors.indexOf(L))));
        // (the entry's number stands by the one nearest to it)
        const nearest = own.reduce((m, n) => (Math.abs(middle(n) - middle(L)) < Math.abs(middle(m) - middle(L)) ? n : m), own[0]);
        // (one result for both, "3a" and "3a′" beside one 85, is one row)
        const results = cellsIn.filter((x) => cols.includes(colOf(x)) && result(x)), nearer = (x: Line): Line => own.reduce((m, n) => (Math.abs(middle(n) - middle(x)) < Math.abs(middle(m) - middle(x)) ? n : m));
        const isEach = own.length > 1 && own.every((n) => results.some((x) => anchors.every((a) => Math.abs(middle(a) - middle(x)) >= Math.abs(middle(L) - middle(x)) || Math.abs(middle(n) - middle(x)) < 3) && nearer(x) === n));
        // (two compounds beside one result: whose it is, no line says, so neither gets it; "3a" and "3a′" are one)
        const isShared = own.length > 1 && !isEach && new Set(own.map((n) => n.text.trim().replace(/['′]$/, ''))).size > 1;
        return (isEach || isShared ? own : [L]).map((n) => ({ cells: { [names[cols[0]]]: n === L || n === nearest ? L.text : '' } as Record<string, string>, bbox: [...L.bbox] as [number, number, number, number], cy: middle(n), fields: {} as Values, isShared }));
      });
      for (const L of inOrder) {
        const j = colOf(L);
        if (j === cols[0] || !cols.includes(j) || !mine.length) continue;
        const cy = middle(L);
        const r = mine.reduce((m, x) => (Math.abs(x.cy - cy) < Math.abs(m.cy - cy) ? x : m));
        if (r.isShared && result(L)) continue;
        const key = names[j];
        r.cells[key] = key in r.cells ? `${r.cells[key]} ${L.text}` : L.text;
        r.bbox = [Math.min(r.bbox[0], L.bbox[0]), Math.min(r.bbox[1], L.bbox[1]), Math.max(r.bbox[2], L.bbox[2]), Math.max(r.bbox[3], L.bbox[3])];
      }
      return mine;
    });
    const rows: TableRow[] = outRows.map((r) => ({ cells: r.cells, bbox: r.bbox, fields: rowFields(r.cells) }));
    if (rows.length) {
      for (const c of hdr.lines) c.in_table = true;
      for (const L of cellsIn) L.in_table = true;
      for (const [j] of kept) usedRows.add(j);
      const bottom = Math.max(...rows.map((r) => r.bbox[3]));
      tables.push({ columns: names, rows, bbox: [xStarts[0], Math.min(...cells.map((c) => c.bbox[1])), xEnd, bottom] });
    }
  });
  return tables;
}

/** Any ratio in a cell, with a dr label before or after it ("dr 10:1", "10:1 d.r.") and its footnote's letter: CELL_DR, labelled. */
const [, ANY_RATIO] = compile(['any ratio', String.raw`(?:\b(?:d\.\s?r|dr)\.?\s*[=:]?\s*)?${CELL_DR}(?:${CELL_NOTE})?(?:\s*(?:d\.\s?r|dr)\.?(?![a-z]))?`]);

/** An er labelled as one in a cell ("97:3 er", "er = 97:3"): the prose patterns' own. */
function labelledEr(text: string): RegExpExecArray | null {
  for (const [k, re] of COMPILED) {
    if (k !== 'er') continue;
    re.lastIndex = 0;
    const m = re.exec(text);
    if (m) return m;
  }
  return null;
}

/** Whether a header names the er (as "ee / er" does), and no dr beside it. */
const namesEr = (h: string): boolean => /\b(?:er|e\.r\.)(?![a-z])/i.test(h) && !/\b(?:dr|d\.\s?r\.)(?![a-z])/i.test(h);

/** A name beside a ratio that makes it no er: "3:1 E/Z", "rr 10:1", "b:l 10:1", "10:1 regioisomers" ("R:S" and "R/S" are an er's). */
const NOT_ER = /(?:^|[^a-z])(?:(?!r\s?[:/]\s?s(?![a-z])|s\s?[:/]\s?r(?![a-z]))[a-zαβ]\s?[:/]\s?[a-zαβ]|[bdfr]\.?\s?r\.?|syn|anti|cis|trans|endo|exo|mono|di|branched|linear|regio\w*|diastereo\w*|isomer\w*|ratio|conv\w*|d\.?\s?e\.?)(?![a-z])/i;
/** The er in a cell that holds something beside it ("97:3 (S)", "94, 97:3"): two numbers of about 100 together, with no other ratio's name; '' for none. */
function unlabelledEr(cell: string): string {
  if (NOT_ER.test(cell.replace(ANY_RATIO, ' '))) return '';
  for (const m of all(ANY_RATIO, cell)) {
    // (of two numbers, not "97:3:1")
    if (/^\s?:/.test(cell.slice(m.index + m[0].length))) return '';
    const r = m[0], parts = r.replace(/[<>≥≤\s]/g, '').split(':').map(Number);
    if (parts.length === 2 && Math.abs(parts[0] + parts[1] - 100) <= 1) return r.replace(/\s+/g, '');
  }
  return '';
}

// (a number with an amount's unit after it, as the scale in "quant. (1 mmol)" or a mass "85 mg",
// is no yield; "92% yield" is one, and so is "85a" or "85 b" with a footnote letter)
const AMOUNT_UNIT = /^\s*(?:[kmµμun]?mol|[kmµμu]?g|[mµμu]?l|equiv|eq)\.?(?![\p{L}\p{N}])/iu;

/** A cell's numbers, with their sign, a decimal comma or point and the % sign. */
export const CELL_NUMBER = /(?:[<>≥≤]\s*)?\d+(?:[.,]\d+)?(?:\s*%)?/g;
/** What a number is when it is another value than the yield: an ee, a ratio, a conversion, a temperature or a time, said after it ("95% ee", "24 h", "95 (ee)") or before it ("ee 95%"). */
const OTHER_AFTER = /^\s*(?:[([]\s*)?(?:e\.?\s?e|[ed]\.?\s?r|r\.?\s?r|d\.?\s?e|(?:enantio|diastereo|regio)\w*|ratio|selectivity|conv\w*|recover\w*|b?rsm|purity|pure|h(?:rs?|ours?)|min(?:utes?)?|sec(?:onds?)?|days?|weeks?|steps?|runs?|cycles?|[°º]\s?[CFK]|℃|[mμµ]M|nm|wt|k?bar|atm|psi|:)\.?(?![\p{L}\p{N}])/iu;
/** What may stand beside a number in brackets that is a yield: "quant. (95)", "n.d. (95% isolated yield)", "trace (95% by NMR)". Beside any other word it is another value: "(95% HPLC purity)", "(300 W)", "(pH 7)". */
const YIELD_NOTE = new Set('ca approx isolated isol yield yields of by from crude nmr gc hplc lc assay overall combined average avg total chemical determined'.split(' '));
const isYieldNote = (words: string): boolean => words.toLowerCase().split(/[\s,.:=%~-]/).every((w) => !w || YIELD_NOTE.has(w));
const OTHER_BEFORE = /(?:^|[^\p{L}])(?:e\.?\s?e|[ed]\.?\s?r|r\.?\s?r|d\.?\s?e|(?:enantio|diastereo|regio)\w*|ratio|conv\w*|brsm|purity|pH|entry|run|step)\.?\s?(?:of\s|[:=])?\s*$/iu;

const NAMES_BRACKET = /(?:^|[^\p{L}])(?:e\.?\s?e|[ed]\.?\s?r|r\.?\s?r|d\.?\s?e|(?:enantiomeric|diastereomeric|regioisomeric)\s(?:excess|ratio)|conv\w*|brsm|purity|pH)\.?\s?[:=]?\s?[([]\s?$/iu;
/** Where a bracket has another thing to say, "(24 h, 95%)", "(95%; 2 steps)", not a decimal comma. */
const BRACKET_PARTS = /[;,](?!\d)/;
/** What stands beside a number in its bracket: the rest of its own part, and the next ones up to one with a number of its own. */
function partBeside(parts: string[]): string {
  const end = parts.findIndex((x, k) => k > 0 && /\d/.test(x));
  return (end < 0 ? parts : parts.slice(0, end)).join(' ');
}
/** What a yield's cell says for no number: "n.d.", "trace", "quant.", "–". */
const NO_NUMBER = /^(?:n\.?\s?[adr]\.?(?![\p{L}\p{N}])|traces?(?!\p{L})|quant\w*\.?|not? \p{L}+|[-–—<]+(?=$|\s?[([]))/iu;

/** Whether the number at a place of a cell's text is no yield: an amount with its unit, or another value of the reaction. */
export function noYield(text: string, start: number, end: number): boolean {
  // ("n.d.; ee (95%)": the value named right before a bracket is what is in it)
  if (NAMES_BRACKET.test(text.slice(0, start))) return true;
  const before = text.slice(0, start), after = text.slice(end), pct = text.slice(start, end).endsWith('%');
  const open = Math.max(before.lastIndexOf('('), before.lastIndexOf('['), before.lastIndexOf(')'), before.lastIndexOf(']'));
  if (open >= 0 && /[([]/.test(before[open])) return !isYieldNote(partBeside(before.slice(open + 1).split(BRACKET_PARTS).reverse())) || !isYieldNote(partBeside(after.split(/[)\]]/, 1)[0].split(BRACKET_PARTS))) || OTHER_AFTER.test(after.replace(/^[^)\]]*[)\]]?/, ''));
  return OTHER_AFTER.test(after) || OTHER_BEFORE.test(before) || (!pct && (AMOUNT_UNIT.test(after) || /^\s+h(?![\p{L}\p{N}])/u.test(after)));
}

/** The locants of a name, which are no compound numbers: the "1,4-" of 1,4-dimethoxybenzene, the "2-" of 2-(4-tolyl)pyridine; not "3-(S)". */
const LOCANTS = /(^|[^\p{L}\d])\d{1,2}[′'″]?(?:,\d{1,2}[′'″]?){0,9}-(?=[a-z]{2}|[A-Z]|\((?![RSEZ]\)))/gu;

/** A yield that is the product's though the starting material is named after it, "85% based on recovered SM". */
const BASED_ON_IT = /^[^\p{L}\d]{0,3}\d{1,3}(?:[.,]\d{1,3})?\s?%?\s?[([]?\s?(?:(?:based\s(?:up)?on|corrected\sfor)\s(?:the\s)?(?:recovered|unreacted|consumed|converted)\s|b\.?\s?r\.?\s?s\.?\s?m\b)/iu;
const LEFT_LABEL = String.raw`(?:SM|s\.\s?m\.|starting\smaterial|substrate|(?:\([^()]{1,8}\)-)?\d{1,3}[a-z]?)`;
/** A cell with one number that is the starting material's. */
const ONLY_LEFT_OVER = new RegExp(String.raw`^[^\p{L}\d]{0,3}(?:(?:ca|about|approx)\.?\s?)?\d{1,3}(?:[.,]\d{1,3})?\s?%?\s?(?:ee\s?)?[([]?(?:of\s)?(?:the\s)?(?:(?:recovered|unreacted|remaining)\s${LEFT_LABEL}|${LEFT_LABEL}\s(?:was\s)?recovered)[)\]]?\W{0,2}$`, 'iu');

/** A table row's cells by meaning: {entry, product_id, yield, ee, …, footnotes}. */
/**
 * Whether a result's cell tells only of the starting material: "unreacted 1a", "SM recovered (90%)", "90% SM". One that starts with a result of its own and has the
 * starting material after it, "45 (50 SM)", "45 + 50 SM", "quant. (no SM left)", doesn't.
 */
function isLeftOver(cell: string): boolean {
  // ("90% (recovered 12a)", "ca. 90% SM recovered", "90% ee of recovered 1a": one number, and whose it is)
  if (ONLY_LEFT_OVER.test(cell)) return true;
  // ("90% (recovered SM)": a bracket of its words alone says whose the value is; not "85 (95 brsm)", "quant. (no SM left)")
  const inside = /^[^()[\]]*[([]([^()[\]%]*)[)\]]\W*$/.exec(cell)?.[1] ?? '';
  if ([NOT_THE_PRODUCTS, LEFT_OVER].some((re) => re.test(`(${inside})`)) && !/^\s*no\b|\bbrsm\b|\d{2}/i.test(inside)) return true;
  const at = [NOT_THE_PRODUCTS, LEFT_OVER].map((re) => re.exec(cell)?.index ?? Infinity), before = cell.slice(0, Math.min(...at)).replace(/^[^A-Za-z\d]+/, '');
  return Math.min(...at) < Infinity && !/^(?:quant|(?:ca\.?\s?)?\d[^A-Za-z]*(?:[A-Za-z%][^([,;/|{]*)?(?:[([,;/|{]|\d))/i.test(before.replace(/^(\d+(?:[.,]\d+)?)\s?%?\s?$/, 'x'));
}
export function rowFields(cells: Record<string, string>): Values {
  const parsed: Values = {};
  for (const [k, v] of Object.entries(cells)) {
    const f = headerField(k);
    const [clean, notes] = splitFootnotes(normalize(v));
    let vv = clean.trim();
    // (decimal commas, "97,5:2,5", and an er with a slash, "97/3")
    if (['ee', 'er', 'dr'].includes(f)) vv = ratioPoints(f === 'dr' ? outsideRatios(vv, true) : slashErs(vv, true), f === 'dr' ? 'dr' : true);
    // ("85% (based on recovered SM)", "85 (b.r.s.m.)": the product's own yield)
    if (RESULT_FIELDS.includes(f) && !(/^yield/.test(f) && BASED_ON_IT.test(vv)) && isLeftOver(vv)) continue;
    const ratio = ['ee', 'er', 'dr'].includes(f) ? new RegExp(f === 'dr' ? CELL_DR : RATIO).exec(vv) : null;
    // (an er under an "ee / er" column, 97:3, is the er: its first number alone isn't the ee. Only a
    // ratio that is the whole cell or is labelled er is; a dr beside an ee, "92 (dr 10:1)", is not,
    // and an ee typed beside its er, "94 (97:3 er)", is kept)
    if (f === 'ee' && ratio) {
      const labelled = labelledEr(vv);
      const whole = (ratio.index === 0 && ratio[0].length === vv.length) || (labelled !== null && labelled.index === 0 && labelled[0].length === vv.length);
      const er = labelled?.groups?.v ?? (whole ? ratio[0] : undefined);
      if (er && !('er' in parsed)) parsed.er = er.replace(/\s+/g, '');
      if (whole) { if (notes.length) pushAll((parsed.footnotes ??= []) as string[], notes); continue; }
      // (the ee read from what is left once a labelled er is taken out, and any other ratio, such as a
      // dr beside it: "97:3 er (dr 10:1)" has no ee of 10)
      if (labelled) vv = (vv.slice(0, labelled.index) + vv.slice(labelled.index + labelled[0].length)).trim();
      // (under a header that names the er, a ratio with something beside it, "97:3 (S)" or "94, 97:3", is the er too)
      if (!labelled && !('er' in parsed) && namesEr(headerText(k))) {
        const own = unlabelledEr(vv);
        if (own) parsed.er = own;
      }
      // (a third number left of "97:3:1" is no ee either; the ee of "dr 10:1: 92% ee" is)
      // (but not the number of a label's own colon: "ee:76 (97:3)")
      vv = vv.replace(ANY_RATIO, ' ').replace(/([A-Za-z.]\s?)?:\d{1,3}(?:\.\d{1,3})?(?![\d.]|\s?%)/g, (m, label?: string) => (label ? m : ' ')).trim();
      if (!/\d/.test(vv)) { if (notes.length) pushAll((parsed.footnotes ??= []) as string[], notes); continue; }
    }
    // (a header naming two yields, "Isolated yield (NMR yield)": the second kept as what it is, never in place of a column of its own)
    const second = f === 'yield' || f === 'yield_nmr' ? yieldKinds(headerText(k))[1] : '';
    if (second) {
      const [a, b] = twoYields(vv);
      const other = /[<>≥≤]?\s*\d+(?:\.\d+)?/.exec(b)?.[0].replace(/\s+/g, '') ?? (isQuant(b) ? b : '');
      if (other && !parsed[second]) parsed[second] = other;
      vv = a;
    }
    // ("85 (97)" and "85/97" under "Yield (ee) (%)": the ee beside the yield)
    if (f === 'yield' && !second && YIELD_AND_EE.test(headerText(k))) {
      // (only after one yield: of "45 (96) / 40 (92)" the second is another product's)
      const last = BRACKETED_EE.exec(vv.trim());
      const own = last && ONE_YIELD.test(vv.trim().slice(0, last.index).trim().replace(/%[a-h]$/, '%')) ? last : null;
      const [a, b] = own ? [vv.trim().slice(0, own.index).trim(), ''] : twoYields(vv);
      const ee = own ? own[1] + (own[2] && '−') + own[3].replace(',', '.') : /^[<>≥≤]?\s?\d{1,3}(?:\.\d{1,2})?/.exec(a ? b : '')?.[0].replace(/\s+/g, '');
      // (two such columns, "Yield (ee) (%)" of two methods: the yield kept is the last one's, so neither ee is)
      if ('yield' in parsed) delete parsed.ee;
      else if (ee && Number(ee.replace(/^\D+/, '')) <= 100 && !('ee' in parsed)) parsed.ee = ee;
      if (ee) vv = a;
    }
    const none = NO_NUMBER.exec(vv)?.[0].trim();
    if ((f === 'yield' || f === 'yield_nmr') && none && /[([]/.test(vv)) {
      // (the first number that is a yield: of "n.d. (24 h) (95%)" the 95; "n.d. (24 h)" and "quant. (95% ee)" have none, and say what stands before the brackets)
      const own = [...vv.matchAll(CELL_NUMBER)].find((m) => !noYield(vv, m.index, m.index + m[0].length));
      vv = own ? own[0] : none;
    }
    if (['yield', 'yield_nmr', 'ee', 'conversion'].includes(f)) {
      // (with a decimal comma, "95,6", and an ee's minus, "−95", for the other enantiomer: a dash inside the cell is no sign)
      const m = (f === 'ee' ? /[<>≥≤]?\s*\d+(?:,\d{1,2}(?!\d)|\.\d+)?/ : /[<>≥≤]?\s*\d+(?:,\d(?!\d)|\.\d+)?/).exec(vv);
      // (after a bare "ee" a spaced hyphen is a dash, "ee - 94%", as in a text; a true minus is not)
      const minus = f === 'ee' && m && (/^[^\d]{0,3}\s/.test(m[0]) && !v.includes('−') ? /(?:^|[=:]|of)[<>≥≤]?[-−–]$/i : /(?:^|[=:([,;]|ee|e\.e\.|of)[<>≥≤]?[-−–]$/i).test(vv.slice(0, m.index).replace(/\s/g, ''));
      if (m) vv = (minus ? (/([<>≥≤])\s*[-−–]$/.exec(vv.slice(0, m.index))?.[1] ?? '') + '−' : '') + m[0].replace(/\s+/g, '').replace(',', '.');
    }
    if (['er', 'dr'].includes(f)) vv = ratio ? ratio[0].replace(/\s+/g, '') : vv;
    if (['product_id', 'substrate_id'].includes(f)) { const ids = rankIds(findIds(`product ${vv.replace(LOCANTS, '$1')}`)); vv = ids.length ? ids[0] : vv; }
    parsed[f] = vv;
    if (notes.length) pushAll((parsed.footnotes ??= []) as string[], notes);
  }
  return parsed;
}

export const QUANT = 'quant.';
export const RACEMIC = 'rac';
export const isQuant = (text: unknown): boolean => /^quant(?:\.|itative)?$/i.test(normalize(String(text ?? '')).trim());
export const isRacemic = (text: unknown): boolean => /^rac(?:\.|emic)?$/i.test(normalize(String(text ?? '')).trim());

/** A yield/ee/er/dr/conversion cell as a value ('' for a cell with none: "–", "n.d.", "trace"). */
function cellValue(kind: string, text0: unknown): string {
  const text = String(text0 ?? '').trim();
  if (/\d/.test(text)) return text;
  if ((kind === 'yield' || kind === 'yield_nmr' || kind === 'conversion') && isQuant(text)) return QUANT;
  if ((kind === 'ee' || kind === 'er') && isRacemic(text)) return RACEMIC;
  return '';
}

/** One record per row with a product ID; rows whose product ID is repeated in the table (an optimization table) only count as mentions. */
export function tableRecords(table: Table): Rec[] {
  const rows = table.rows.map((r) => r.fields);
  const ids = rows.map((f) => String(f.product_id ?? ''));
  const out: Rec[] = [];
  for (const f of rows) {
    const pid = String(f.product_id ?? '');
    if (!pid || !(ID_RE.test(pid) || findIds(`product ${pid}`).includes(pid))) continue;
    const rec: Rec = { ids: [pid], text: Object.entries(f).filter(([k]) => k !== 'footnotes').map(([k, v]) => `${k}: ${String(v)}`).join(' | '), entry: f.entry ?? '' };
    if (ids.filter((x) => x === pid).length === 1) {
      for (const k of ['yield', 'yield_nmr', 'ee', 'er', 'dr', 'conversion']) {
        const v = cellValue(k, f[k]);
        if (v === RACEMIC && k === 'er') { if (!('ee' in rec)) rec.ee = v; }
        else if (v) rec[k] = v;
      }
      if (rec.er && !rec.ee) { const ee = erToEe(String(rec.er)); if (ee !== null) rec.ee_from_er = ee; }
    } else rec.repeated = true;
    if (Array.isArray(f.footnotes) && f.footnotes.length) rec.footnotes = uniq(f.footnotes as string[]);
    out.push(rec);
  }
  return out;
}

// ---------------------------------------------------------------- labels under structures

type Box = readonly number[];
const overlapX = (a: Box, b: Box): number => Math.min(a[2], b[2]) - Math.max(a[0], b[0]);
const centreInside = (inner: Box, outer: Box, slack = 0): boolean => { const cx = (inner[0] + inner[2]) / 2; return outer[0] - slack <= cx && cx <= outer[2] + slack; };
const CAPTION_START = /^(?:scheme|table|figure|fig\.|chart)\s*S?\d+/i;
/** Whether a line is a caption, not a sentence about the figure (as ms-read.ts tells them apart). */
const startsCaption = (text: string): boolean => { const m = CAPTION_START.exec(text); return !!m && !goesOnAsSentence(text.slice(m[0].length)); };

/** Mark the lines of body-text paragraphs (body) so that they are not taken for figure labels. */
export function markBody(lines: Line[]): void {
  const cy = (L: Line): number => (L.bbox[1] + L.bbox[3]) / 2;
  const skip = (L: Line): boolean => !!L.footnote || !!L.in_table || startsCaption(L.text);
  const nextRow = (L: Line, B: Line): boolean => { const size = Math.max(B.size ?? 10, 1); const d = Math.abs(cy(L) - cy(B)); return 0.5 * size <= d && d <= 2.0 * size && overlapX(L.bbox, B.bbox) > 0; };
  const sameRow = (L: Line, B: Line): boolean => { const size = Math.max(B.size ?? 10, 1); return Math.abs(cy(L) - cy(B)) < 0.5 * size && Math.min(Math.abs(L.bbox[0] - B.bbox[2]), Math.abs(B.bbox[0] - L.bbox[2])) < 2 * size; };
  const free = lines.filter((L) => !skip(L));
  const todo = free.filter((L) => words(L.text).length >= 9);
  const wordy = free.filter((L) => words(L.text).length >= 4);
  const seen = new Set<Line>();
  for (const L of wordy) {
    if (seen.has(L)) continue;
    const group: Line[] = [], stack = [L];
    seen.add(L);
    while (stack.length) {
      const A = stack.pop()!;
      group.push(A);
      for (const B of wordy) if (!seen.has(B) && nextRow(B, A)) { seen.add(B); stack.push(B); }
    }
    if (group.length >= 3) pushAll(todo, group);
  }
  for (const L of todo) L.body = true;
  while (todo.length) {
    const B = todo.pop()!;
    for (const L of free) if (!L.body && (sameRow(L, B) || nextRow(L, B))) { L.body = true; todo.push(L); }
  }
}

/** Merge a value line's values into a label's record (the first of each kind; footnotes added). */
function mergeInto(rec: Rec, a: Rec, skip: string[]): void {
  for (const [k, v] of Object.entries(a)) {
    if (skip.includes(k)) continue;
    if (k === 'footnotes') pushAll(rec.footnotes ??= [], v as string[]);
    else if (!(k in rec)) rec[k] = v;
  }
}

/**
 * Figure labels without structure boxes (a PDF page, a Word figure): an ID line and the value
 * lines straight under it, which overlap it left to right and follow within about two line
 * heights. A value line goes to the nearest such line above it, never past another label.
 */
export function labelRecords(lines: Line[]): (Rec & { bbox: number[] })[] {
  type C = Rec & { bbox: number[]; size: number; bold_ids: string[] };
  const cands: C[] = [];
  for (const L of lines) {
    if (L.in_table || L.footnote || L.body || words(L.text).length > 10) continue;
    const a = annotateText(L.text) as C;
    const boldIds = (L.bold_parts ?? []).flatMap((p) => findIds(splitFootnotes(p)[0]));
    if (boldIds.length) a.ids = rankIds([...a.ids, ...boldIds], boldIds);
    else if (a.ids.length > 1) { const one = singleLabel(L.text, a.ids); if (one) a.ids = [one]; }
    if (!a.ids.length && !hasValues(a)) continue;
    a.bbox = [...L.bbox];
    a.size = L.size ?? 10;
    a.bold_ids = boldIds;
    cands.push(a);
  }
  cands.sort((a, b) => a.bbox[1] - b.bbox[1] || a.bbox[0] - b.bbox[0]);
  type A = Rec & { bbox: number[]; lines: string[] };
  const anchors: A[] = [];
  const attached: [number[], A][] = [];
  for (const a of cands) {
    if (a.ids.length && (a.ids.length === 1 || a.bold_ids.length) && (words(a.text).length <= 8 || hasValues(a))) {
      const rec = Object.fromEntries(Object.entries(a).filter(([k]) => !['bbox', 'size', 'bold_ids'].includes(k))) as A;
      rec.ids = rec.ids.slice(0, 1);
      rec.bbox = [...a.bbox];
      rec.lines = [a.text];
      anchors.push(rec);
      attached.push([a.bbox, rec]);
      continue;
    }
    if (a.ids.length || !hasValues(a)) continue;
    let best: A | null = null, bestGap: number | null = null;
    for (const [box, rec] of attached) {
      const gap = a.bbox[1] - box[3];
      if (gap < -0.5 * a.size || gap > 1.6 * a.size) continue;
      if (overlapX(box, a.bbox) <= 0 && !centreInside(box, a.bbox)) continue;
      if (bestGap === null || gap < bestGap) { best = rec; bestGap = gap; }
    }
    if (!best) continue;
    mergeInto(best, a, ['text', 'ids', 'bbox', 'size', 'bold_ids']);
    best.lines.push(a.text);
    best.bbox[3] = Math.max(best.bbox[3], a.bbox[3]);
    attached.push([a.bbox, best]);
  }
  return anchors.map((rec) => { const { lines: ls, ...rest } = rec; return { ...rest, text: ls.join(' / ') } as Rec & { bbox: number[] }; });
}

/** Is a text box written along a reaction arrow (above or below it, within its length)? */
function alongArrow(bb: Box, arrow: Box): boolean {
  const ax0 = Math.min(arrow[0], arrow[2]), ay0 = Math.min(arrow[1], arrow[3]), ax1 = Math.max(arrow[0], arrow[2]), ay1 = Math.max(arrow[1], arrow[3]);
  const cx = (bb[0] + bb[2]) / 2, cy = (bb[1] + bb[3]) / 2;
  if (ax1 - ax0 >= ay1 - ay0) return ax0 - 10 <= cx && cx <= ax1 + 10 && ay0 - 45 <= cy && cy <= ay1 + 45;
  return ay0 - 10 <= cy && cy <= ay1 + 10 && ax0 - 60 <= cx && cx <= ax1 + 60;
}

export interface Block { text: string; bbox: number[]; fallback?: boolean; bold_ids?: string[] }

/**
 * Tie text blocks to structures (boxes), as ChemDraw scope schemes are drawn: the label and
 * values sit UNDER a structure, between its bottom edge and the next structure below. A block
 * under no structure goes to the nearest one if it is close and looks like a label, but not if it
 * is written along a reaction arrow or only gives conditions (marked fallback). Per structure,
 * its blocks top to bottom.
 */
export function assignToStructures(boxes: Box[], blocks: Block[], arrows: Box[] = []): Block[][] {
  const out: Block[][] = boxes.map(() => []);
  if (!boxes.length) return out;
  for (const blk of blocks) {
    const bb = blk.bbox;
    let best: number | null = null, bestGap: number | null = null;
    boxes.forEach((b, j) => {
      if (bb[1] < b[3] - 0.25 * (b[3] - b[1])) return; // not below this structure
      const width = bb[2] - bb[0];
      const ov = overlapX(b, bb);
      if (ov < 0.3 * Math.min(width, b[2] - b[0]) && !centreInside(bb, b, 4)) return;
      const gap = bb[1] - b[3];
      const blocked = boxes.some((o, k) => k !== j && overlapX(o, bb) > 0 && b[3] <= o[1] && o[1] <= bb[1]);
      if (blocked) return;
      if (bestGap === null || gap < bestGap) { best = j; bestGap = gap; }
    });
    if (best !== null && bestGap !== null && bestGap <= Math.max(60, 1.2 * (boxes[best][3] - boxes[best][1]))) { out[best].push(blk); continue; }
    const a = annotateText(blk.text);
    if (!(a.ids.length || hasValues(a))) continue;
    if (arrows.some((arrow) => alongArrow(bb, arrow))) continue;
    if (!hasValues(a) && quantities(blk.text, false).length) continue;
    blk.fallback = true;
    const dists = boxes.map((b) => dist(b, bb));
    let j = 0;
    dists.forEach((d, k) => { if (d < dists[j]) j = k; });
    const h = boxes[j][3] - boxes[j][1];
    if (dists[j] <= 0.6 * h + 12) out[j].push(blk);
  }
  for (const bs of out) bs.sort((a, b) => Number(!!a.fallback) - Number(!!b.fallback) || a.bbox[1] - b.bbox[1] || a.bbox[0] - b.bbox[0]);
  return out;
}

function dist(box: Box, bb: Box): number {
  const [x0, y0, x1, y1] = box;
  const cx = (bb[0] + bb[2]) / 2, cy = (bb[1] + bb[3]) / 2;
  const dx = x0 <= cx && cx <= x1 ? 0 : Math.min(Math.abs(cx - x0), Math.abs(cx - x1));
  let dy = y0 <= cy && cy <= y1 ? 0 : Math.min(Math.abs(cy - y0), Math.abs(cy - y1));
  if (cy < y0) dy *= 1.6;
  return Math.hypot(dx, dy);
}

/** One structure's label from its text lines, top to bottom: the ID from the first line that has one (bold IDs first), values from all of them. */
export function mergeBlocks(texts: string[], boldIds: readonly string[] = []): Rec {
  const rec: Rec = { ids: [], text: texts.join(' / ') };
  for (const text of texts) {
    const a = annotateText(text);
    if (a.ids.length && !rec.ids.length) rec.ids = boldIds.length ? rankIds([...a.ids, ...boldIds], boldIds).slice(0, 1) : [singleLabel(text, a.ids) || a.ids[0]];
    mergeInto(rec, a, ['text', 'ids']);
  }
  return rec;
}

// ---------------------------------------------------------------- footnotes

const FOOTNOTE_START = /^(?:\^([a-h])|\[([a-h])\]|\(([a-h])\)|([a-h])(?=\s*[A-Z0-9]))\s*/;

export type FootEntry = [string, string, number];

/**
 * Footnotes printed under a table or scheme: lines starting with a marker ("^a Isolated
 * yield.", "[b] 48 h.", "(b) …" or "b Reaction run at 60 °C."). A plain letter only starts a
 * footnote when `plain` is true, or (`plain` null: a page) when the line sits right under a
 * scheme's or table's text or another footnote. [[marker, text, y], …]; marks the lines used.
 */
export function footnoteEntries(lines: Line[], plain: boolean | null = null): FootEntry[] {
  const entries: FootEntry[] = [];
  const ordered = [...lines].sort((a, b) => a.bbox[1] - b.bbox[1] || a.bbox[0] - b.bbox[0]);
  let current: FootEntry | null = null, last: Line | null = null;
  ordered.forEach((L, n) => {
    const text = L.text;
    const m = FOOTNOTE_START.exec(text);
    let starts: boolean = m !== null && !!(L.starts_with_marker || m[1] || m[2] || m[3]);
    if (m !== null && !starts && plainFootnote(text)) starts = plain !== null ? plain : underFigure(L, ordered.slice(0, n));
    if (starts) {
      for (const [marker, body] of splitInline(text)) { current = [marker, body, L.bbox[1]]; entries.push(current); }
      L.footnote = true;
      last = L;
      return;
    }
    if (current && last) {
      const prevLine: Line = last;
      const gap = L.bbox[1] - prevLine.bbox[3];
      if (gap >= 0 && gap < 0.8 * (L.size ?? 10) && Math.abs(L.bbox[0] - prevLine.bbox[0]) < 3 && words(text).length > 2) {
        current[1] = joinWrapped(current[1], text);
        L.footnote = true;
        last = L;
        return;
      }
    }
    current = null;
  });
  return entries;
}

/** {marker: text} of the footnotes among `lines` (the first of each marker). */
export function footnoteLines(lines: Line[], plain: boolean | null = null): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [marker, text] of footnoteEntries(lines, plain)) if (!(marker in out)) out[marker] = text;
  return out;
}

/** The footnotes that apply to a label at height y: for each marker the nearest one below it, else the nearest above. */
export function footnotesFor(entries: FootEntry[], y: number): Record<string, string> {
  const out: Record<string, string> = {};
  const sorted = [...entries].sort((a, b) => Number(a[2] < y) - Number(b[2] < y) || Math.abs(a[2] - y) - Math.abs(b[2] - y));
  for (const [marker, text] of sorted) if (!(marker in out)) out[marker] = text;
  return out;
}

function underFigure(L: Line, above: Line[]): boolean {
  const size = Math.max(L.size ?? 10, 1);
  const near = above.filter((o) => o !== L && overlapX(o.bbox, L.bbox) > 0 && -0.3 * size <= L.bbox[1] - o.bbox[3] && L.bbox[1] - o.bbox[3] <= 3 * size);
  if (!near.length) return false;
  const o = near.reduce((m, x) => (x.bbox[3] > m.bbox[3] ? x : m));
  if (o.footnote || o.in_table || startsCaption(o.text)) return true;
  if (words(o.text).length > 10) return false;
  const a = annotateText(o.text);
  return !!(a.ids.length || hasValues(a));
}

const plainFootnote = (text: string): boolean => /^[a-h]\s+[A-Z][a-z]/.test(text) || /^[a-h][A-Z][a-z]/.test(text);

function splitInline(text: string): [string, string][] {
  const marks = all(guardedAt(/(?:\^([a-h])|\[([a-h])\])\s*/g, (at, s) => at === 0 || /[\s.;)]/.test(s[at - 1])), text);
  if (marks.length && marks[0].index === 0) {
    return marks.map((m, i) => [m[1] ?? m[2], text.slice(m.index + m[0].length, i + 1 < marks.length ? marks[i + 1].index : text.length).trim()]);
  }
  const m = FOOTNOTE_START.exec(text);
  if (m) return [[(m[1] ?? m[2] ?? m[3] ?? m[4])!, text.slice(m[0].length).trim()]];
  return [];
}

const joinWrapped = (a: string, b: string): string => (a.endsWith('-') && !a.endsWith(' -') ? a + b : `${a} ${b}`);

// ---------------------------------------------------------------- body text

const NAME_WORDS = new Set(['methyl', 'ethyl', 'propyl', 'isopropyl', 'butyl', 'tert-butyl', 't-butyl', 'benzyl', 'phenyl', 'allyl', 'vinyl', 'cyclohexyl', 'pentyl', 'hexyl', 'octyl', 'dimethyl', 'diethyl', 'dibenzyl', 'di-tert-butyl', 'trimethylsilyl']);
const NAME_TAILS = new Set(['acid', 'ester', 'oxide', 'chloride', 'bromide', 'iodide', 'fluoride', 'anhydride', 'amide', 'hydrochloride', 'salt', 'acetate', 'triflate', 'carbonate', 'sulfate', 'ether']);
const CHEM_SUFFIX = /(ane|ene|yne|ol|one|al|ate|ide|ine|amine|oate|ile|ium|ole|ane|ose|yl|ate|ite|one|oic|ic)$/i;
const NOT_NAME = new Set(['compound', 'compounds', 'product', 'products', 'substrate', 'substrates', 'adduct', 'derivative', 'ester', 'alcohol', 'amine', 'ketone', 'aldehyde', 'alkene', 'alkyne', 'table', 'scheme', 'figure', 'entry', 'the', 'and', 'of', 'to', 'in', 'from', 'with', 'intermediate', 'analogue', 'analog']);
const NOT_A_NAME = /(?:yl|ic)$|\belectron-|-(?:poor|rich|substituted|based|derived|containing|bearing|type|like|protected|free|deficient|donating|withdrawing|functionali[sz]ed)$/i;

const stripChars = (s: string, chars: string): string => { let a = 0, b = s.length; while (a < b && chars.includes(s[a])) a++; while (b > a && chars.includes(s[b - 1])) b--; return s.slice(a, b); };

/** Whether "3A" in brackets after these words can be a compound's ID: not atoms, a unit or a nucleus, nor beside what NO_COMPOUND_WORD has. */
const namedId = (before: string, label: string): boolean => {
  const m = capitalId(label);
  return !!m && !UNIT_LETTERS.test(m[3]) && !NOT_ONLY_LETTER.test(m[3]) && !before.trim().split(/\s+/).slice(-3).some((w) => NO_COMPOUND_WORD.test(trimChars(w, '()[].,;:')));
};

/** [name, ID] for every "name (ID)" in running text that looks like a chemical name. */
export function namesWithIds(text: string): [string, string][] {
  const t = normalize(text);
  const out: [string, string][] = [];
  for (const m of all(/\(\s*([^()\s,;]{1,14})\s*\)/g, t)) {
    const label = m[1];
    if (!(ID_RE.test(label) || (capitalId(label) && namedId(t.slice(Math.max(0, m.index - 80), m.index), label))) || (/^\d+$/.test(label) && label.length > 2)) continue;
    // (a name's words are looked for no farther back: all the text before each ID would take too long with thousands)
    const before = t.slice(Math.max(0, m.index - 1000), m.index).trimEnd();
    const ws = before.split(' ');
    if (!ws.length || !ws[ws.length - 1]) continue;
    const core = ws[ws.length - 1];
    if (NOT_NAME.has(stripChars(core.toLowerCase(), ',.;:')) || !/[A-Za-z]{3}/.test(core)) continue;
    const nameWords = [core];
    let i = ws.length - 2;
    if (NAME_TAILS.has(core.toLowerCase()) && i >= 0) { nameWords.unshift(ws[i]); i--; }
    while (i >= 0 && NAME_WORDS.has(ws[i].toLowerCase())) { nameWords.unshift(ws[i]); i--; }
    let name = stripChars(nameWords.join(' '), ',.;: ');
    name = name.replace(/^[([]+(?![^()]*\))/, '');
    if (NOT_A_NAME.test(name)) continue;
    const chemLike = /[-,\d[\]]/.test(name) || (CHEM_SUFFIX.test(name) && name.length >= 8);
    if (chemLike && name.length >= 5) out.push([name, label]);
  }
  return out;
}

const NOT_SCOPE_SENTENCE = /\b(?:without|controls?|scale[ds]?|scale-up|mmol|grams?|gram-scale|entry|entries)\b|\d\s*g\s+scale/i;

/** Brackets left open at the end of a piece, and their end soon after it with no value before it: "(Dr. | J. Example)", "(Example et al. | Tetrahedron)". */
const LEFT_OPEN = /\([^()%]*$/, SOON_CLOSED = /^[^()%]*\)/;
/** A title, an initial or another short word that a point shortens, before that point: "(Prof. Dr", "(J", "J. Am", "et al"; not the end of a sentence in brackets, "(3a was obtained in 90% yield", "(See SI". */
const SHORTENED = /(?:^|[^A-Za-z\d])(?:[A-Z][a-z]{0,5}|al|cf|etc|approx|ca|[eE]\.\s?g|[iI]\.\s?e|refs?|no|vs|figs?|eqs?|vol|pp?|eds?)$/;

/** The end of a sentence that gave a yield, ee, er or dr. */
const ENDS_RESULT = /(?:%|[\d\s](?:ee|er|dr|e\.[er]|d\.r|yield)|\d\s?:\s?\d{1,3})(?:\s?\([^()]{0,40}\))?$/;
/** A compound's number, or more of them, and a verb: the start of a sentence of its own. */
const STARTS_RESULT = /^\d{1,3}[a-z]{1,2}(?:(?:, and|,| and|,? or) \d{1,3}[a-z]{1,2}){0,6} (?:was|were|is|are|gave|had|has|showed|formed|could|afforded|furnished|provided)\b/;
/** A text's sentences, and the parts of one after a semicolon. A point inside short brackets ("(Dr. Example)") ends none. */
function sentencesOf(t: string): string[] {
  const out: string[] = [];
  let from = 0, inBrackets = false;
  for (const m of t.matchAll(/([.;])\s+(?=[A-Z(]|\d{1,3}[a-z]{1,2}[\s,])/g)) {
    const next = m.index + m[0].length;
    // (a compound's number starts a sentence after one with such brackets; elsewhere it isn't known to, "cf. 3b")
    // (and after a result, "… 94% ee. 3b was …")
    if (/\d/.test(t[next]) && !inBrackets && !(ENDS_RESULT.test(t.slice(Math.max(from, m.index - 60), m.index)) && STARTS_RESULT.test(t.slice(next, next + 80)))) continue;
    if (m[1] === '.' && SHORTENED.test(t.slice(Math.max(from, m.index - 8), m.index)) && LEFT_OPEN.test(t.slice(Math.max(from, m.index - 60), m.index)) && SOON_CLOSED.test(t.slice(next, next + 60))) { inBrackets = true; continue; }
    out.push(t.slice(from, m.index + 1));
    from = next;
    inBrackets = false;
  }
  out.push(t.slice(from));
  return out;
}

/** Yields, ee and dr stated in running text: a sentence with exactly one letter-suffixed ID and an explicit "92% yield", "95% ee"… */
export function sentenceRecords(text: string): Rec[] {
  const out: Rec[] = [];
  const t = normalizeValues(text);
  for (const sentence of sentencesOf(t)) {
    if (NOT_SCOPE_SENTENCE.test(sentence)) continue;
    const [clean, notes] = splitFootnotes(sentence);
    // (not one with a capital letter: whose the value is can't be told from the other compounds of the sentence yet, "3A was converted in 90% yield into compound 4")
    const ids = new Set(findIds(clean).filter((i) => LETTERED.test(i) && ID_RE.test(i)));
    if (ids.size !== 1) continue;
    const vals = parseValues(clean);
    delete vals.yield_assumed;
    if (!['yield', 'yield_nmr', 'ee', 'er', 'dr'].some((k) => k in vals)) continue;
    const rec: Rec = { ids: [[...ids][0]], text: sentence.trim().slice(0, 300) };
    for (const [k, v] of Object.entries(vals)) if (['yield', 'yield_nmr', 'ee', 'er', 'dr', 'ee_from_er'].includes(k)) rec[k] = v;
    if (notes.length) rec.footnotes = notes;
    out.push(rec);
  }
  return out;
}

/** IDs mentioned in running text in a way that is clearly a compound: "(3a)", "compound 3h", "products 3a–3f" (the first). */
export function mentionedIds(text: string): Set<string> {
  const t = normalize(text);
  return new Set(all(/(?:\b[Cc]ompounds?\s+|\b[Pp]roducts?\s+|\()((?:S|SI-)?\d{1,3}(?:[a-z]{1,3}|[A-Z]{1,2})'*)(?=[\s),;.:]|$)/g, t)
    // ("(2R,3S)-butane-2,3-diol" and "(1r,4r)-cyclohexane-1,4-diol" have descriptors there)
    .filter((m) => !(m[0].startsWith('(') && /^\d+[rs]$/.test(m[1]) && /^(?:,\s{0,2}\d{1,3}[RSrs]){1,20}\)-/.test(t.slice(m.index + m[0].length, m.index + m[0].length + 140))))
    .filter((m) => ID_RE.test(m[1]) || (m[0].startsWith('(') && /^\d+(?:RS|SR|[RSEZ])$/.test(m[1]) && /^(?:,\s?\d*(?:RS|SR|[RSEZ])\b|\)-)/.test(t.slice(m.index + m[0].length, m.index + m[0].length + 8)) ? false : m[0].startsWith('(') ? namedId(t.slice(Math.max(0, m.index - 80), m.index), m[1]) : findIds(m[0]).includes(m[1]))).map((m) => m[1]));
}

/** Every word of a text as an ID key (for "is this ID anywhere in the manuscript?"). */
export function allTokens(text: string): Set<string> {
  return new Set(normalize(text).split(/[\s,;/–]+/).filter(Boolean).map((w) => idKey(stripChars(w, '()[].,;:'))));
}

// ---------------------------------------------------------------- conditions

/** A condition written in a text: a number (°C, minutes, equiv, mol%, mmol, M) or a word ("rt", "reflux", a name). */
export interface Quantity { kind: string; value: number | string; text: string }

// What a word stands for, as a range (°C; minutes).
const RANGES: Record<string, [number, number]> = { 'temperature:rt': [20, 25], 'time:overnight': [720, 1080] };

/** Equal, counting wordings that mean the same: "rt" = 20–25 °C, "overnight" = 12–18 h. */
export function sameQuantity(a: Quantity, b: Quantity): boolean {
  if (a.kind !== b.kind) return false;
  const x = a.value, y = b.value;
  if (typeof x === 'number' && typeof y === 'number') return Math.abs(x - y) <= 1e-6 * Math.max(1, Math.abs(x));
  if (typeof x === 'number' || typeof y === 'number') {
    const [word, number] = typeof x === 'number' ? [y, x] : [x, y as number];
    const r = RANGES[`${a.kind}:${String(word)}`];
    return !!r && r[0] <= number && number <= r[1];
  }
  // (air and pure oxygen have one name, as in SI Assistant, but are two atmospheres)
  return String(x) === String(y) && (x !== 'O2' || isAir(a) === isAir(b));
}
const isAir = (q: Quantity): boolean => q.text.toLowerCase() === 'air';

// Reaction solvents and common reagents, with the other ways they are written (lower case).
export const REAGENT_SYNONYMS: Record<string, string[]> = {
  THF: ['thf', 'tetrahydrofuran'], '2-MeTHF': ['2-methf', '2-methyltetrahydrofuran'],
  DCM: ['dcm', 'ch2cl2', 'dichloromethane', 'methylene chloride'],
  DCE: ['dce', '1,2-dichloroethane', 'dichloroethane', '(ch2cl)2'],
  MeCN: ['mecn', 'ch3cn', 'acetonitrile'], toluene: ['toluene', 'phme', 'phch3'],
  benzene: ['benzene', 'c6h6'], DMF: ['dmf', 'n,n-dimethylformamide', 'dimethylformamide'],
  DMA: ['dma', 'dmac', 'n,n-dimethylacetamide', 'dimethylacetamide'],
  DMSO: ['dmso', 'dimethyl sulfoxide', 'dimethylsulfoxide'], NMP: ['nmp'],
  dioxane: ['dioxane', '1,4-dioxane'], Et2O: ['et2o', 'diethyl ether', 'ether'],
  MTBE: ['mtbe', 'tbme'], CPME: ['cpme'], MeOH: ['meoh', 'methanol'],
  EtOH: ['etoh', 'ethanol'], iPrOH: ['iproh', 'i-proh', 'ipa', '2-propanol', 'isopropanol', 'isopropyl alcohol'],
  tBuOH: ['tbuoh', 't-buoh', 'tert-butanol', 'tert-butyl alcohol'],
  HFIP: ['hfip', 'hexafluoroisopropanol', '1,1,1,3,3,3-hexafluoro-2-propanol'],
  TFE: ['tfe', '2,2,2-trifluoroethanol', 'trifluoroethanol'], AcOH: ['acoh', 'acetic acid'],
  TFA: ['tfa', 'trifluoroacetic acid'], EtOAc: ['etoac', 'ethyl acetate'],
  hexane: ['hexane', 'hexanes', 'n-hexane'], pentane: ['pentane', 'n-pentane'],
  heptane: ['heptane', 'n-heptane'], xylene: ['xylene', 'xylenes', 'o-xylene', 'p-xylene', 'm-xylene'],
  mesitylene: ['mesitylene'], PhCl: ['phcl', 'chlorobenzene'],
  PhCF3: ['phcf3', 'trifluorotoluene', 'benzotrifluoride'], water: ['water', 'h2o'],
  acetone: ['acetone'], CHCl3: ['chcl3', 'chloroform'], CCl4: ['ccl4'],
  MeNO2: ['meno2', 'ch3no2', 'nitromethane'], pyridine: ['pyridine'],
  DBU: ['dbu'], DIPEA: ['dipea', "hünig's base", 'ipr2net', 'i-pr2net'],
  Et3N: ['et3n', 'triethylamine', 'net3'], DMAP: ['dmap'], NBS: ['nbs'],
  NIS: ['nis'], NCS: ['ncs'], TBAF: ['tbaf'], LDA: ['lda'],
  LiHMDS: ['lihmds'], NaHMDS: ['nahmds'], KHMDS: ['khmds'],
  'DIBAL-H': ['dibal-h', 'dibal'], mCPBA: ['mcpba', 'm-cpba'], TEMPO: ['tempo'],
  DDQ: ['ddq'], AIBN: ['aibn'], Xantphos: ['xantphos'], BINAP: ['binap'],
  XPhos: ['xphos'], SPhos: ['sphos'], RuPhos: ['ruphos'], dppf: ['dppf'],
  'Pd/C': ['pd/c'], TMSCl: ['tmscl'], TMSCN: ['tmscn'], HBpin: ['hbpin'],
  B2pin2: ['b2pin2'], TsOH: ['tsoh', 'p-tsoh'], CSA: ['csa'],
  // atmospheres ("Ar" alone is too often the aryl group: see ATMOSPHERE)
  N2: ['n2', 'nitrogen'], Ar: ['argon'], O2: ['o2', 'oxygen', 'air'],
};
/** The solvents among them (for the check of SI procedures against their general procedure). */
export const SOLVENTS = new Set(['THF', '2-MeTHF', 'DCM', 'DCE', 'MeCN', 'toluene', 'benzene', 'DMF', 'DMA', 'DMSO', 'NMP', 'dioxane', 'Et2O', 'MTBE', 'CPME', 'MeOH', 'EtOH', 'iPrOH', 'tBuOH', 'HFIP', 'TFE', 'AcOH', 'EtOAc', 'hexane', 'pentane', 'heptane', 'xylene', 'mesitylene', 'PhCl', 'PhCF3', 'water', 'acetone', 'CHCl3', 'CCl4', 'MeNO2', 'pyridine']);
const ATMOSPHERE = /\b(?:under|an?|of|with|in)\s+(?:an?\s+|dry\s+)?(Ar)\b|\b(Ar)\s+(?:atmosphere|balloon|gas|\(1\s*atm\))/g;
const REAGENT_ALIASES = new Map<string, string>(Object.entries(REAGENT_SYNONYMS).flatMap(([name, aliases]) => aliases.map((a): [string, string] => [a, name])));
const escapeRe = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const REAGENT_RE = notAfter(new RegExp(`(${[...REAGENT_ALIASES.keys()].sort((a, b) => b.length - a.length).map(escapeRe).join('|')})(?![\\w-])`, 'gi'), /[\w-]/);

const TEMP = notAfter(/(-?\d{1,3}(?:\.\d+)?)\s*°\s*C\b|(-?\d{1,3})\s*(?:o|º)C\b/g, /[\w.]/);
const TEMP_WORD = /\b(rt\b|r\.\s?t\.(?!\w)|room temperature\b|ambient temperature\b|reflux(?:ing)?\b)/gi;
const TIME = notAfter(/(\d+(?:\.\d+)?)\s*(min|mins|minutes?|hrs?|hours?|days?|d|h)\b(?!\s*%)/g, /[\w.-]/);
const EQUIV = notAfter(/(\d+(?:\.\d+)?)\s*(?:equiv\.?|eq\.?|equivalents?)(?![\w])/gi, /[\w.-]/);
const LOADING = notAfter(/(\d+(?:\.\d+)?)\s*mol\s*%/gi, /[\w.-]/);
const SCALE = notAfter(/(\d+(?:\.\d+)?)\s*(mmol|µmol|μmol|umol)\b/g, /[\w.-]/);
const CONC = notAfter(/(\d+(?:\.\d+)?)\s*M\b(?!\s*%)/g, /[\w.-]/);
const TIME_TO_MIN: Record<string, number> = { min: 1, mins: 1, minute: 1, minutes: 1, h: 60, hr: 60, hrs: 60, hour: 60, hours: 60, d: 1440, day: 1440, days: 1440 };

/** The reaction conditions written in a text: temperatures, times ("3 h" but not "3h"), equivalents, mol%, scale, concentrations and named solvents/reagents. */
export function quantities(text: string, reagentsToo = true): Quantity[] {
  const t = decimalCommas(normalize(text).replace(/�C/g, '°C'));
  const out: Quantity[] = [];
  for (const m of all(TEMP, t)) out.push({ kind: 'temperature', value: Number(m[1] ?? m[2]), text: m[0].trim() });
  for (const m of all(TEMP_WORD, t)) {
    const word = m[1].toLowerCase().replace(/ /g, '');
    out.push({ kind: 'temperature', value: word.startsWith('reflux') ? 'reflux' : 'rt', text: m[0] });
  }
  for (const m of all(TIME, t)) {
    const unit = m[2].toLowerCase();
    if ((unit === 'h' || unit === 'd') && !/^\d+(?:\.\d+)?\s+[hd]\b/.test(m[0])) continue; // "3h", "4d": compound IDs
    out.push({ kind: 'time', value: Number(m[1]) * TIME_TO_MIN[unit], text: m[0] });
  }
  for (const m of all(/\bovernight\b/gi, t)) out.push({ kind: 'time', value: 'overnight', text: m[0] });
  for (const m of all(EQUIV, t)) out.push({ kind: 'equiv', value: Number(m[1]), text: m[0] });
  for (const m of all(LOADING, t)) out.push({ kind: 'loading', value: Number(m[1]), text: m[0] });
  for (const m of all(SCALE, t)) out.push({ kind: 'scale', value: Number(m[1]) * (m[2] === 'mmol' ? 1 : 0.001), text: m[0] });
  for (const m of all(CONC, t)) out.push({ kind: 'conc', value: Number(m[1]), text: m[0] });
  if (reagentsToo) pushAll(out, reagents(t));
  return out;
}

/** Named solvents and reagents in a text (THF = tetrahydrofuran, CH2Cl2 = DCM…) and any other chemical formula (K3PO4, Pd(OAc)2). */
export function reagents(text: string): Quantity[] {
  const t = normalize(text);
  const out: Quantity[] = [];
  const seen = new Set<string>();
  for (const m of all(REAGENT_RE, t)) {
    const name = REAGENT_ALIASES.get(m[1].toLowerCase())!;
    // (air beside oxygen is named too: sameQuantity)
    const key = m[1].toLowerCase() === 'air' ? 'air' : name;
    if (!seen.has(key)) { seen.add(key); out.push({ kind: 'reagent', value: name, text: m[1] }); }
  }
  for (const m of all(ATMOSPHERE, t)) {
    if (!seen.has('Ar')) { seen.add('Ar'); out.push({ kind: 'reagent', value: 'Ar', text: m[1] ?? m[2] }); }
  }
  for (const f of formulaMatches(t)) {
    const word = t.slice(f.start, f.end);
    const name = REAGENT_ALIASES.get(word.toLowerCase()) ?? word;
    if (!seen.has(name)) { seen.add(name); out.push({ kind: 'reagent', value: name, text: word }); }
  }
  return out;
}

const WORKUP = /\b(?:quench(?:ed|ing)?|extract(?:ed|ion|ions)?|wash(?:ed|ing)?|dried|drying|concentrat(?:ed|ion)|evaporat(?:ed|ion)|purif(?:ied|ication|y)|chromatograph\w*|column|filter(?:ed|ing)?|filtration|dilut(?:ed|ion)|work-?up|poured|recrystalli[sz]\w*|separated|brine|TLC|Rf|eluent|eluting|silica)\b/i;

const COOLED = /\bcool(?:ed|ing)?\b/i;
// glassware dried before use ("an oven-dried 25 mL vial", "a flask was dried in an oven and charged with"), and dried
// solvents: no work-up; a product that is "vacuum-dried at 60 °C" is
const DRIED_BEFORE = [
  /\b(?:(?:oven|flame|furnace|heat[- ]gun|vacuum|pre)[- ]?|freshly )?dried (?!(?:over|with|in|under|and|by|at|for|to|on) )(?:(?!and )[^\s,.;]+ ){0,5}?(?:flasks?|vials?|tubes?|vessels?|glassware|apparatus|Schlenk|reactors?|autoclave)\b/gi,
  /\b(?:flasks?|vials?|tubes?|vessels?|glassware|apparatus|Schlenk|reactors?|autoclave)\b (?:was|were) (?:(?:oven|flame|furnace|vacuum|pre)[- ]?)?dried\b(?=[^.;]{0,120}\b(?:charged|added|cooled|evacuated|purged|equipped|filled)\b)/gi,
  /\bdried (?:THF|DCM|CH2Cl2|dichloromethane|toluene|DMF|DMSO|MeCN|acetonitrile|Et2O|diethyl ether|dioxane|MeOH|EtOH|solvents?)\b/gi,
];
const ADDS = /\b(?:add(?:ed|ition)|charged|treated)\b/i;
const DOSE = /\b(?:equiv\.?|mol\s*%|mmol)/i;
const AQUEOUS = /\b(?:water|H2O|aq\.?|aqueous|sat\.?|saturated|brine|ice|NH4Cl|NaHCO3|Na2S2O3|NaHSO4|Rochelle|NaOH|KOH|LiOH|HCl|EtOAc|ethyl acetate|hexanes?|Et2O|(?:diethyl )?ether|internal standard)\b/i;
// what only cools the mixture, or holds the reagent added: "in an ice bath", "(dry ice/acetone)", "2.5 M in hexanes", "HCl in dioxane"
const NOT_ADDED = /\b(?:dry[- ])?ice(?:[-/ ](?:water|acetone|salt|NaCl))?(?:[- ]water)?[- ](?:bath|cooled|cold)\b|\bdry[- ]ice\b|\bHCl (?:\([^()]{0,20})?in (?:1,4-)?(?:dioxane|Et2O|ether|MeOH)\b|\bin (?:hexanes?|Et2O|(?:diethyl )?ether)\b/gi;
// what ends a reaction, whatever its amount
const QUENCH = /\b(?:(?:aq\.?|aqueous|sat\.?|saturated)(?=\s)|brine|NH4Cl|NaHCO3|Na2S2O3|NaHSO4|Rochelle)/i;
// a cooling bath, whose solvent is not the reaction's: "(dry ice/acetone)", "in an ice/water bath"
const BATH = /\(?\b(?:dry[- ])?ice[-/ ](?:water|acetone|salt|NaCl|MeOH|EtOH|i-?PrOH|MeCN)\b(?:[- ](?:bath|cooled|cold)\b)?\)?/gi;
const ICE = /\bice\b|\bcooled (?:solution|mixture|suspension|flask|slurry)\b/i;

/** Whether a sentence names a temperature below about 15 °C, or a cooling bath. */
const isCold = (s: string): boolean => ICE.test(s) || [...s.matchAll(/([-−–]?)\s?(\d{1,3})\s?°/g)].some((m) => !!m[1] || Number(m[2]) < 15);

/**
 * Whether a sentence is about the work-up. One that cools the mixture and then adds a reagent is the reaction: with its
 * amount ("n-BuLi (1.5 equiv) was added"), or in the cold with nothing that ends a reaction.
 */
function isWorkup(sentence: string): boolean {
  const s = DRIED_BEFORE.reduce((t, re) => t.replace(re, ' '), oneSpace(sentence));
  if (WORKUP.test(s)) return true;
  if (!COOLED.test(s)) return false;
  if (QUENCH.test(s) && ADDS.test(s)) return true;
  return !(ADDS.test(s) && (DOSE.test(s) ? !/\binternal standard\b/i.test(s) : isCold(s) && !AQUEOUS.test(s.replace(NOT_ADDED, ' '))));
}

/** The sentences of a procedure that describe the reaction itself, without the work-up. */
export function reactionPart(text: string): string {
  return normalize(text).replace(/([.;])\s+/g, '$1\u0000').split(/\u0000|\n+/).filter((s) => s.trim() && !isWorkup(s)).join(' ').replace(BATH, ' ');
}
