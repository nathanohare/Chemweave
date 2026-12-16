// Reading NMR peak reports (as pasted from MestReNova) for the checks, the ways a report writes
// its solvent, and the solvent and impurity peaks a reported peak may be. The same rules as Chem
// SI Assistant (core/nmr_parse.py, solvents.py, impurities.py), so both give the same warnings.
//
//   "1H NMR (400 MHz, CDCl3) δ 7.36 – 7.29 (m, 5H), 6.52 (d, J = 7.9 Hz, 1H), 2.08 (s, 3H)"
//   "13C NMR (101 MHz, CDCl3) δ 171.2, 138.6, 128.9 (2C), 162.3 (d, J = 247 Hz)"
//
// Best-effort readings: anything unexpected is simply not counted, and the checks that use
// them say they are approximate.
//
// Solvent and impurity shifts: "NMR Chemical Shifts of Trace Impurities:
// Common Laboratory Solvents, Organics, and Gases in Deuterated Solvents Relevant to the
// Organometallic Chemist", Organometallics 2010, 29, 2176–2179. Only ¹H singlets are listed (a
// reported singlet at exactly one of these shifts is suspicious) and only distinctive ¹³C peaks.

// ---------------------------------------------------------------- solvents
import { markFloat } from './pyjson';
import { after, notAfter } from '../regex-behind';
import { peakCount, peakMultiplicity, plainJSpaces } from '../chem/nmr/peak-details';
import { J_LABEL, J_SPACE, J_VALUE } from '../chem/nmr/j-label';
import { reportFrequency, reportHeader, withoutFrequencies } from '../chem/nmr/frequency';
import { reportSolvent } from '../chem/nmr/known-peaks';

/** Each solvent's usual name, with the ways a report may write it (compared after `plainSolvent`). */
export const SOLVENT_NAMES: Record<string, string[]> = {
  CDCl3: ['cdcl3', 'chloroform-d', 'chloroform-d1', 'deuterochloroform', 'd-chloroform', 'cdcl3-d'],
  'DMSO-d6': ['dmso-d6', 'd6-dmso', '(cd3)2so', 'cd3socd3', 'dimethylsulfoxide-d6', 'dimethylsulphoxide-d6', 'dmso', '[d6]dmso'],
  CD3OD: ['cd3od', 'methanol-d4', 'd4-methanol', 'meod', 'meod-d4', 'd4-meoh', 'meoh-d4', 'd4-meod', 'cd3od-d4', '[d4]methanol'],
  'acetone-d6': ['acetone-d6', 'd6-acetone', '(cd3)2co', 'cd3cocd3', '[d6]acetone'],
  C6D6: ['c6d6', 'benzene-d6', 'd6-benzene', '[d6]benzene'],
  CD2Cl2: ['cd2cl2', 'dichloromethane-d2', 'd2-dichloromethane', 'methylenechloride-d2', 'dcm-d2', 'd2-dcm', '[d2]dichloromethane'],
  CD3CN: ['cd3cn', 'acetonitrile-d3', 'd3-acetonitrile', 'mecn-d3', 'd3-mecn', '[d3]acetonitrile'],
  D2O: ['d2o', 'deuteriumoxide'],
  'THF-d8': ['thf-d8', 'd8-thf', 'tetrahydrofuran-d8', 'c4d8o', '[d8]thf'],
  'toluene-d8': ['toluene-d8', 'd8-toluene', 'c7d8', 'c6d5cd3', '[d8]toluene'],
  CD3NO2: ['cd3no2', 'nitromethane-d3'],
  'pyridine-d5': ['pyridine-d5', 'd5-pyridine', 'c5d5n', '[d5]pyridine'],
};
/** Every spelling → its solvent's usual name ("meod" → "CD3OD"). */
const ALIASES = new Map<string, string>(Object.entries(SOLVENT_NAMES).flatMap(([name, list]) => list.map((a) => [a, name] as [string, string])));

/** Subscript digits made plain and any dash made "-". */
const plainChars = (t: string): string => t.replace(/[₀-₉]/g, (c) => String(c.charCodeAt(0) - 0x2080)).replace(/[‐‑‒–—−]/g, '-');
/** How spellings are compared: "CD₃ OD" → "cd3od". */
export const plainSolvent = (t: string): string => plainChars(t).toLowerCase().replace(/\s+/g, '');

const ALNUM = /[\p{L}\p{N}]/u;

/** The first NMR solvent a text names (the longest spelling where two start at the same place). */
export function findSolvent(text: string): { name: string; written: string; start: number; end: number } | null {
  // (one UTF-16 unit for each of the text's, so the places found are the text's places: a character
  // outside the Basic Multilingual Plane, such as 𝛿 pasted from a PDF, keeps its two)
  const low = [...plainChars(text)].map((c) => { const l = c.toLowerCase(); return c.length === 1 ? l.slice(0, 1) || c : l.length === c.length ? l : c; }).join('');
  const chars: string[] = [], where: number[] = [];
  for (let i = 0; i < low.length; i++) if (!/\s/.test(low[i])) { chars.push(low[i]); where.push(i); }
  const squeezed = chars.join('');
  let best: [number, number, string] | null = null;
  for (const alias of ALIASES.keys()) {
    let i = squeezed.indexOf(alias);
    while (i !== -1) {
      const begin = where[i], end = where[i + alias.length - 1] + 1;
      const before = begin > 0 ? String.fromCodePoint(low.codePointAt(begin - 2 >= 0 && /[\uDC00-\uDFFF]/.test(low[begin - 1]) ? begin - 2 : begin - 1)!) : '';
      const after = end < low.length ? String.fromCodePoint(low.codePointAt(end)!) : '';
      if (!(ALNUM.test(before) || ALNUM.test(after))) {
        const key: [number, number, string] = [i, -alias.length, alias];
        if (!best || key[0] < best[0] || (key[0] === best[0] && (key[1] < best[1] || (key[1] === best[1] && key[2] < best[2])))) best = key;
        break;
      }
      i = squeezed.indexOf(alias, i + 1);
    }
  }
  if (!best) return null;
  const [start, negLen, alias] = best;
  const begin = where[start], end = where[start - negLen - 1] + 1;
  return { name: ALIASES.get(alias)!, written: plainChars(text.slice(begin, end)).replace(/\s+/g, ' ').trim(), start: begin, end };
}

/** The usual name of a solvent typed on its own ("cdcl3" → "CDCl3"); the text (trimmed) if it isn't one. */
export function canonicalSolvent(t: string): string {
  // (remembered per text, as SI Assistant's lru_cache: the check asks for every table row at every peak)
  let got = canonicalSeen.get(t);
  if (got === undefined) {
    got = ALIASES.get(plainSolvent(t)) ?? t.trim();
    if (canonicalSeen.size >= 1024) canonicalSeen.clear();
    canonicalSeen.set(t, got);
  }
  return got;
}
const canonicalSeen = new Map<string, string>();

/** "CDCl3" → "CDCl₃" for messages. */
export const prettySolvent = (name: string): string => name.replace(after(/(\d+)/g, /[A-Za-z]/), (d) => [...d].map((c) => String.fromCharCode(0x2080 + Number(c))).join(''));

// ---------------------------------------------------------------- peak reports

export interface Peak {
  /** δ, or the start of a range. */
  shift: number;
  /** The end of a range ("7.36 – 7.29"), else null. */
  end: number | null;
  /** What was in the brackets: "m, 5H" / "d, J = 8.3 Hz, 1H" / "2C". */
  details: string;
}
// (the part that is a multiplicity wherever it stands, as Check NMR Data reads it: "(9H, s)", "(2H, d,
// J = 8 Hz)", "(1H, broad s)" is "br s"; with none, '')
export const multiplicity = (p: Peak): string => peakMultiplicity(p.details);
export const integration = (p: Peak): number | null => peakCount(p.details, 'H');

const num = (t: string): number => Number(t.replace('−', '-'));

/** The spectrometer frequency a report gives ("400 MHz"), or null: its header's, else one written before the
 *  first shift, never a later one ("(cf. lit. 300 MHz, acetone)"). */
export function frequency(text: string): number | null {
  const f = reportFrequency(text);
  return f === null ? null : Number(f);
}

/** The usual name of the solvent a report names, or '': the header's ("(400 MHz, acetone)", read as
 *  Check NMR Data reads it, plain names too) first, else the first one named anywhere in the text. */
export const solventOf = (text: string): string => headerSolvent(text)?.name ?? findSolvent(text)?.name ?? '';

/** The solvent the report's header names, "(400 MHz, CDCl3)" or "(acetone, 400MHz)", read as Check NMR Data
 *  reads it (`reportSolvent`: only the header before the first shift, or a solvent on its own before it): `name`,
 *  the deuterated solvent's usual name; `written`, the solvent as the author wrote it; `plain`, whether the
 *  deuteration was left out or wrong, so `name` is the reading; and the note for a name that leaves out the
 *  deuteration of acetone or gives methanol one D (the maintainer's decision, 2026-12); null when the header
 *  names none. The plain names (chloroform, benzene) read as their deuterated solvent only here, where the
 *  header names the solvent: elsewhere in a report acetone or benzene is more likely an impurity. */
export function headerSolvent(text: string): { name: string; written: string; plain: boolean; note: string | null } | null {
  const found = reportSolvent(plainChars(text));
  return found ? { name: found.solvent, written: found.written, plain: found.plain, note: found.note } : null;
}
/** The first part of the report's header that is none of its frequency, shift unit or temperature, as written
 *  ("CHCl3" in "(61 MHz, CHCl3)"), whether it is a known solvent or not; '' when there is none. For a report
 *  of a nucleus run in a protiated solvent, whose solvent is not read as a deuterated one. */
export function headerWritten(text: string): string {
  const head = reportHeader(plainChars(text));
  if (!head) return '';
  const part = `${head.before},${head.after}`.split(/[,;]/).map((x) => x.trim().replace(/^[\s:.=]+|[\s:.=]+$/g, '')).find((x) => x && !/^(?:δ|𝛿|ppm|δ\s*\/?\s*ppm|[-+]?\d+(?:[.,]\d+)?\s*(?:°\s*[CK]|K))$/i.test(x) && !/NMR/i.test(x));
  return part ?? '';
}
/** The note for a report whose header gives acetone with no deuteration, or methanol-d; null otherwise. */
export const solventAssumption = (text: string): string | null => headerSolvent(text)?.note ?? null;

/** The peak list: everything after "δ" (or after the "(400 MHz, CDCl3)" header). */
export function dataPart(text: string): string {
  // (square-bracketed notes, such as "[MISSING: 13C NMR peak list]", are never peaks)
  text = text.replace(/\[[^\]]*\]/g, ' ');
  const d = text.indexOf('δ');
  const m = /^[^()]*NMR\s*\([^)]*\)\s*:?/.exec(text);
  const data = d >= 0 ? text.slice(d + 1) : m ? text.slice(m[0].length) : text;
  // (a frequency outside brackets, "13C NMR, 100.6 MHz, 170.5", is no shift, as in Check NMR Data)
  return unlabelled(withoutFrequencies(data), d >= 0);
}

/**
 * The peak list without the headings and atom labels Check NMR Data reads past too (chem/nmr/check.ts
 * parseBlock): a δH or δC heading, glued to the first shift or not ("δH7.26", "δC 170.5"; though not
 * the C of a label, "δC1 (170.5)", "δH-2 7.26"), and written again before later shifts; an atom label
 * with its shift in brackets ("C1 (170.5)", "C-2 (77.2)"), read as the shift; a hyphenated label
 * before a shift ("C-1 170.5", "H-2 7.26", "Cq-4 128.4"); and "ppm" between a shift and its brackets
 * ("7.26 ppm (s, 1H)"). Labels are taken only where a peak starts (at the start, after a comma or
 * semicolon, or after a δ) and outside any brackets, so "H-2 and H-6" in a peak's details and "C12
 * (144.0000)" in an HRMS line after the list stay as written, and "T1 (2.50)" is not read as a shift.
 */
function unlabelled(data: string, afterDelta: boolean): string {
  const outside = (text: string, at: number) => { const b = text.slice(0, at); return b.split('(').length === b.split(')').length; };
  if (afterDelta) data = data.replace(/^\s*[HC](?=[−-]?\d)(?![−-]?\d{1,3}[a-z']*\s*\(\s*[−-]?\d+\.\d)(?![−-]\d+[a-z']*\s)/, '');
  return data
    // (a whole-number shift with its count, "δC128 (2C)", "δH0 (s, 9H)", too: only a label has a
    // decimal shift in its brackets, "δC1 (170.5)")
    .replace(/δ\s*[HC]?(?=\s*[−-]?\d+\.\d|\s*[−-]?\d+\s*\((?!\s*[−-]?\d+\.\d))/g, ' ')
    .replace(/δ\s*(?=[HC][−-]?\d)/g, ', ')
    // (a carbon's or hydrogen's label, "C1", "Cq-4", "Ha-2", "Ar-2", gives its shift, of at most three
    // decimals, so an HRMS "C12 (144.0000)" stays as written; any other label, "T1 (2.50)", "F-2
    // (141.2)", is dropped with its brackets, neither it nor its number a shift)
    .replace(/(^\s*|[,;]\s*)([A-Z][a-z]?)-?\d+[a-z']*\s*\(\s*([−-]?\d+(?:\.\d{1,3})?)\s*\)/g, (w, pre: string, label: string, v: string, at: number, all: string) => (!outside(all, at) ? w : /^(?:[CH][a-z]?|Ar|Ph)$/.test(label) ? pre + v : pre))
    .replace(/(^\s*|[,;]\s*)[A-Z][a-z]?-\d+[a-z']*(?=\s+[−-]?\d)/g, (w, pre: string, at: number, all: string) => (outside(all, at) ? pre : w))
    .replace(/(\d)\s*ppm\s*(?=\()/g, '$1 ');
}

const NUMBER = '[−-]?\\d+(?:\\.\\d+)?';

/** Every peak in a report, with the bracketed details after it (which may hold brackets of their own). */
export function peaks(text: string): Peak[] {
  const data = dataPart(text);
  const out: Peak[] = [];
  // (a number run into letters or other digits, as in "13C" or "400MHz", is not a shift)
  const pattern = notAfter(new RegExp(`(${NUMBER})(?:\\s*[–—−-]\\s*(${NUMBER}))?(?!\\w|\\.\\d)\\s*`, 'g'), /[\w.]/);
  let pos = 0;
  for (;;) {
    pattern.lastIndex = pos;
    const m = pattern.exec(data);
    if (!m) break;
    const mEnd = m.index + m[0].length;
    pos = mEnd;
    // numbers inside brackets (J values, "2C") are part of the details
    const before = data.slice(0, m.index);
    if (before.split('(').length - 1 > before.split(')').length - 1) continue;
    let details = '';
    if (data.startsWith('(', mEnd)) {
      let depth = 0;
      for (let i = mEnd; i < data.length; i++) {
        if (data[i] === '(') depth++;
        else if (data[i] === ')') {
          depth--;
          if (depth === 0) { details = data.slice(mEnd + 1, i).trim(); pos = i + 1; break; }
        }
      }
    }
    out.push({ shift: num(m[1]), end: m[2] ? num(m[2]) : null, details });
  }
  return out;
}

// A coupling constant: "J = 8.3 Hz", "J = 8.3, 2.0 Hz", "2J = 14.0 Hz", "JH–F = 47.6 Hz",
// "J(H,F) = 47.6 Hz", decimal commas (each value as J_VALUE reads it). Before "=" the label may be
// any short one ("Jgem", "Jcis", "JAB"); before a colon, ≈ or ~ only a position or nuclei label, as
// Check NMR Data reads ("JH–F: 47.6 Hz", "JHF ≈ 47.6 Hz"), so "dr: 95:5" after a peak is none.
// A value followed by ":" and a digit is a ratio ("30:1"), not a coupling.
// (J_LABEL, J_SPACE and J_VALUE are literals: this joins their fixed sources, nothing from text)
const [LABEL, SP, VALUE] = [J_LABEL.source, J_SPACE.source, J_VALUE.source];
const COUPLING = notAfter(new RegExp(`J(?:([^=:≈~;\\n]{0,15}?)\\s*=|(${LABEL})${SP}[:≈~])${SP}(${VALUE}(?:\\s*[Hh][Zz])?(?:\\s*(?:,|and|&)\\s*${VALUE}(?:\\s*[Hh][Zz])?)*)(?!${SP}:${SP}\\d)`, 'g'), /[A-Za-z]/);

export interface Coupling {
  /** Hz. */
  value: number;
  /** As in the report: "8.3" or "8,3". */
  written: string;
  /** What names the coupling: "" / "H–F" / "(H,F)" / "1". */
  which: string;
}

/** Every coupling constant in a report, in order. */
export function couplings(text: string): Coupling[] {
  const out: Coupling[] = [];
  // (read as Check NMR Data reads it: thin and narrow no-break spaces are spaces, and every hyphen and minus a "-")
  // (the label is given as typed: the plain text has the same length, so its place is the text's)
  for (const m of plainJSpaces(text).matchAll(COUPLING)) {
    const plain = m[1] ?? m[2], at = m.index! + m[0].indexOf(plain);
    const which = text.slice(at, at + plain.length).trim();
    const read = plain.trim();
    if (read.length > 12 || /[A-Za-z]{4,}/.test(read)) continue;
    // (a label that closes a bracket it never opened, or holds an integration, runs on past the
    // peak's details: "(d, J 8, 2H), dr = 95")
    // (a nucleus's mass number, "1H-19F", "13C,1H" or "F-1H", is no integration)
    // (a label written J_1H-19F or J_{1H-19F}: its nuclei read without the _ and braces)
    const bare = read.replace(/^_?\{?|\}$/g, '').replace(/\([^()]*\)/g, '')
      .replace(/(?:^|\b)(\d{0,3})([A-Z][a-z]?)\s*[-–—−‐‑,]\s*(\d{0,3})([A-Z][a-z]?)\b/g, (w: string, a: string, x: string, b: string, y: string) => (a || b ? `${x}-${y}` : w));
    if (/[()]/.test(bare) || /\d\s*H(?![a-z])/.test(bare)) continue;
    for (const v of m[3].matchAll(J_VALUE)) out.push({ value: Number(v[0].replace(',', '.')), written: v[0], which });
  }
  return out;
}

/** Listed ¹³C signals (a "(2C)" note still counts as one). */
export const carbonSignalCount = (text: string): number => peaks(text).length;
/** Sum of the integrations: "(m, 5H)" + "(d, 1H)" = 6. */
export const protonCount = (text: string): number => peaks(text).reduce((n, p) => n + (integration(p) ?? 0), 0);

// ---------------------------------------------------------------- solvent and impurity peaks

/** ¹H singlets, by solvent. (The CD₃OD and CD₂Cl₂ rows checked against Table 1 of "NMR Chemical Shifts of Trace
 * Impurities…Relevant to the Organometallic Chemist", Organometallics 2010, 29, 2176:
 * chloroform CH 7.90 in CD₃OD and 7.32 in CD₂Cl₂; in CD₂Cl₂ water 1.52, acetone 2.12, ethyl acetate CH₃CO 2.00,
 * methanol CH₃ 3.42.) */
const PROTON_SINGLETS: Record<string, [number, string][]> = {
  CDCl3: [[7.26, 'residual CHCl₃'], [1.56, 'water'], [2.17, 'acetone'], [2.10, 'acetonitrile or acetic acid'], [7.36, 'benzene'], [5.30, 'CH₂Cl₂'], [2.62, 'DMSO'], [3.71, '1,4-dioxane'], [2.05, 'ethyl acetate'], [3.49, 'methanol'], [2.36, 'toluene (CH₃)'], [8.02, 'DMF'], [2.96, 'DMF'], [2.88, 'DMF'], [0.07, 'silicone grease'], [1.28, 'tert-butanol'], [4.33, 'nitromethane']],
  'DMSO-d6': [[2.50, 'residual DMSO'], [3.33, 'water'], [2.09, 'acetone'], [2.07, 'acetonitrile'], [7.37, 'benzene'], [5.76, 'CH₂Cl₂'], [8.32, 'chloroform'], [1.99, 'ethyl acetate'], [3.16, 'methanol'], [2.30, 'toluene (CH₃)'], [7.95, 'DMF'], [2.89, 'DMF'], [2.73, 'DMF'], [3.57, '1,4-dioxane']],
  CD3OD: [[3.31, 'residual CHD₂OD'], [4.87, 'water'], [2.15, 'acetone'], [2.03, 'acetonitrile'], [5.49, 'CH₂Cl₂'], [7.90, 'chloroform'], [2.01, 'ethyl acetate'], [3.34, 'methanol'], [2.32, 'toluene (CH₃)']],
  'acetone-d6': [[2.05, 'residual acetone-d₅'], [2.84, 'water'], [5.63, 'CH₂Cl₂'], [8.02, 'chloroform'], [1.97, 'ethyl acetate'], [3.31, 'methanol'], [2.32, 'toluene (CH₃)'], [2.52, 'DMSO']],
  C6D6: [[7.16, 'residual C₆HD₅'], [0.40, 'water'], [1.55, 'acetone'], [4.27, 'CH₂Cl₂'], [6.15, 'chloroform'], [1.65, 'ethyl acetate'], [3.07, 'methanol'], [2.11, 'toluene (CH₃)']],
  CD2Cl2: [[5.32, 'residual CHDCl₂'], [1.52, 'water'], [2.12, 'acetone'], [7.32, 'chloroform'], [2.00, 'ethyl acetate'], [3.42, 'methanol']],
  CD3CN: [[1.94, 'residual CHD₂CN'], [2.13, 'water'], [2.08, 'acetone'], [5.44, 'CH₂Cl₂'], [7.58, 'chloroform'], [1.97, 'ethyl acetate'], [3.28, 'methanol']],
  D2O: [[4.79, 'residual HDO'], [2.22, 'acetone'], [2.06, 'acetonitrile'], [3.34, 'methanol'], [2.71, 'DMSO']],
};
/** Distinctive ¹³C peaks, by solvent. */
const CARBON_PEAKS: Record<string, [number, string][]> = {
  CDCl3: [[77.16, 'CDCl₃ (solvent)'], [207.07, 'acetone'], [30.92, 'acetone'], [53.52, 'CH₂Cl₂'], [40.76, 'DMSO'], [50.41, 'methanol'], [116.43, 'acetonitrile'], [1.89, 'acetonitrile'], [128.37, 'benzene'], [67.14, '1,4-dioxane']],
  'DMSO-d6': [[39.52, 'DMSO-d₆ (solvent)'], [206.31, 'acetone'], [54.84, 'CH₂Cl₂'], [79.16, 'chloroform'], [48.59, 'methanol'], [117.91, 'acetonitrile']],
  CD3OD: [[49.00, 'CD₃OD (solvent)'], [209.67, 'acetone'], [54.78, 'CH₂Cl₂'], [79.44, 'chloroform']],
  'acetone-d6': [[29.84, 'acetone-d₆ (solvent)'], [206.26, 'acetone-d₆ (solvent)'], [54.95, 'CH₂Cl₂'], [79.19, 'chloroform'], [49.77, 'methanol']],
  C6D6: [[128.06, 'C₆D₆ (solvent)'], [204.43, 'acetone'], [53.46, 'CH₂Cl₂'], [77.79, 'chloroform'], [49.97, 'methanol']],
  CD2Cl2: [[53.84, 'CD₂Cl₂ (solvent)'], [206.78, 'acetone'], [77.99, 'chloroform'], [50.45, 'methanol']],
  CD3CN: [[1.32, 'CD₃CN (solvent)'], [118.26, 'CD₃CN (solvent)'], [207.43, 'acetone'], [54.24, 'CH₂Cl₂'], [79.17, 'chloroform']],
};

export interface ImpurityRow { solvent: string; nucleus: string; shift: number | string; what: string; on: boolean }

/** The built-in table as rows. */
export function defaultImpurityTable(): ImpurityRow[] {
  const rows: ImpurityRow[] = [];
  for (const [nucleus, table] of [['1H', PROTON_SINGLETS], ['13C', CARBON_PEAKS]] as const) {
    for (const [solvent, list] of Object.entries(table)) for (const [shift, what] of list) rows.push({ solvent, nucleus, shift, what, on: true });
  }
  return rows;
}

/** The project's own table if it was edited (Project settings ▸ NMR impurities in SI Assistant), else the built-in one. */
export function projectImpurityTable(settings: Record<string, unknown>): ImpurityRow[] {
  const t = settings.impurity_table;
  if (!Array.isArray(t)) return defaultImpurityTable();
  return t.filter((r): r is ImpurityRow => !!r && typeof r === 'object' && !Array.isArray(r));
}

const PROTON_TOLERANCE = 0.010, CARBON_TOLERANCE = 0.050;
const OLD_DEFAULTS = [0.005, 0.03];
const nonNeg = (v: unknown): number | null => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN;
  return Number.isFinite(n) && n >= 0 ? n : null;
};

/** (¹H, ¹³C) match tolerances in ppm: the project's own, else the defaults. */
export function impurityTolerances(settings: Record<string, unknown>): [number, number] {
  const keys = ['impurity_tolerance_1H_ppm', 'impurity_tolerance_13C_ppm'], old = ['impurity_tolerance_1H', 'impurity_tolerance_13C'];
  const defaults = [PROTON_TOLERANCE, CARBON_TOLERANCE];
  const out = keys.map((k, i) => {
    let v = nonNeg(settings[k]);
    if (v === null) {
      v = nonNeg(settings[old[i]]);
      if (v !== null && Math.abs(v - OLD_DEFAULTS[i]) < 1e-9) v = null;
    }
    return v ?? defaults[i];
  });
  return [out[0], out[1]];
}

/** What an observed peak may be ('' when it matches no known impurity). ¹H peaks match only as singlets. */
export function impurityMatch(solvent: string, nucleus: string, shift: number, singlet: boolean, table: ImpurityRow[], tolH = PROTON_TOLERANCE, tolC = CARBON_TOLERANCE): string {
  let tol: number;
  if (nucleus === '1H') { if (!singlet) return ''; tol = tolH; } else if (nucleus === '13C') tol = tolC;
  else return '';
  const hits: string[] = [];
  for (const row of table) {
    if (!(row.on === undefined ? true : row.on) || row.nucleus !== nucleus) continue;
    if (canonicalSolvent(String(row.solvent ?? '')) !== solvent) continue;
    const v = typeof row.shift === 'number' ? row.shift : Number(row.shift);
    if (typeof row.shift === 'string' ? !row.shift.trim() : typeof row.shift !== 'number' || !Number.isFinite(v)) continue;
    if (Math.abs(v - shift) <= tol + 1e-9) hits.push(String(row.what ?? '') || 'a listed impurity');
  }
  return [...new Set(hits)].join(' / ');
}

// ---------------------------------------------------------------- editing the table (Project Settings ▸ NMR Impurities)

export const DEFAULT_TOLERANCES: readonly [number, number] = [PROTON_TOLERANCE, CARBON_TOLERANCE];
const NUCLEUS_NAMES: Record<string, string> = { '1h': '1H', '¹h': '1H', h: '1H', '13c': '13C', '¹³c': '13C', c: '13C' };

/** A row as typed in the table: the solvent by its usual name, the nucleus as 1H or 13C, the shift a number (null when it isn't one: the row is left out). */
export function impurityRowFrom(on: boolean, solvent: string, nucleus: string, shift: string, what: string): ImpurityRow | null {
  const v = Number(shift.trim().replace('−', '-'));
  if (!shift.trim() || !Number.isFinite(v)) return null;
  const n = nucleus.trim();
  return { solvent: canonicalSolvent(solvent) || solvent.trim(), nucleus: NUCLEUS_NAMES[n.toLowerCase().replace(/\s/g, '')] ?? n, shift: v, what, on };
}

const sameRow = (a: ImpurityRow, b: ImpurityRow): boolean =>
  a.solvent === b.solvent && a.nucleus === b.nucleus && Number(a.shift) === Number(b.shift) && a.what === b.what && !!a.on === !!b.on;

/** Keep the table in the project's settings, as SI Assistant does: an unedited table is not stored, so the project follows the built-in one. */
export function storeImpurityTable(settings: Record<string, unknown>, rows: ImpurityRow[]): void {
  const def = defaultImpurityTable();
  if (rows.length === def.length && rows.every((r, i) => sameRow(r, def[i]))) { delete settings.impurity_table; return; }
  settings.impurity_table = rows.map((r) => {
    const out = { solvent: r.solvent, nucleus: r.nucleus, shift: Number(r.shift), what: r.what, on: !!r.on };
    markFloat(out, 'shift');
    return out;
  });
}

/** Keep the match tolerances: a value equal to the default is not stored (the project then follows the default); the older keys go. */
export function storeImpurityTolerances(settings: Record<string, unknown>, proton: number, carbon: number): void {
  const keys = ['impurity_tolerance_1H_ppm', 'impurity_tolerance_13C_ppm'], old = ['impurity_tolerance_1H', 'impurity_tolerance_13C'];
  [proton, carbon].forEach((v, i) => {
    delete settings[old[i]];
    if (Math.abs(v - DEFAULT_TOLERANCES[i]) < 1e-9) delete settings[keys[i]];
    else { settings[keys[i]] = v; markFloat(settings, keys[i]); }
  });
}
