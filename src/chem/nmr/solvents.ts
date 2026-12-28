// The NMR solvents and the ways a report writes them: one table for Check NMR Data, the Knowledge Base's
// known peaks and the SI Project checks, so the three read a spelling the same way. Each solvent
// is listed by its usual name (the key of the solvent peak tables) with
//  - `names`: spellings that say the solvent is deuterated (CDCl3, chloroform-d, [D6]acetone);
//  - `plain`: plain names (acetone, DMSO, THF) that a column or cell may use for the deuterated solvent;
//  - `plainImpurity`: plain names that are also common impurities (chloroform, benzene, methanol): the
//    solvent only where a header or a Solvent cell names it, never in a shift column's label;
//  - `headerOnly`: short plain spellings (MeOH, DCM) that name the solvent only inside a bracketed
//    spectrometer header ("(400 MHz, MeOH)"): elsewhere they are an eluent or a protiated solvent, so
//    no preamble, column or Solvent cell of the Knowledge Base reads them. CHCl3, the protiated formula, is
//    not in this table: the header readers alone read it, in a bracketed header only, as CDCl3 with a note
//    (the maintainer's decision, 2026-12-16; known-peaks.ts, assumedDeuteration).
// A plain name stands for the fully deuterated solvent (the maintainer's decision, 2026-12); the header
// readers add a note for acetone, acetone-d, DMSO-d, methanol-d and CHCl3 (known-peaks.ts, assumedDeuteration).
// Spellings are compared in lower case with no spaces, subscripts as digits.

export interface SolventRow { key: string; names: string[]; plain: string[]; plainImpurity: string[]; headerOnly?: string[] }

export const SOLVENTS: SolventRow[] = [
  { key: 'CDCl3', names: ['CDCl3', 'chloroform-d', 'chloroform-d1', 'deuterochloroform', 'd-chloroform', 'CDCl3-d', '[D]chloroform', '[D]-chloroform'], plain: [], plainImpurity: ['chloroform'] },
  { key: 'DMSO-d6', names: ['DMSO-d6', 'd6-DMSO', '(CD3)2SO', 'CD3SOCD3', '[D6]DMSO', '[D6]-DMSO', 'dimethyl sulfoxide-d6', 'dimethylsulphoxide-d6'], plain: ['DMSO'], plainImpurity: [] },
  { key: 'CD3OD', names: ['CD3OD', 'methanol-d4', 'd4-methanol', 'MeOD', 'MeOD-d4', 'd4-MeOH', 'MeOH-d4', 'd4-MeOD', 'CD3OD-d4', '[D4]methanol', '[D4]-methanol'], plain: [], plainImpurity: ['methanol'], headerOnly: ['MeOH'] },
  { key: 'acetone-d6', names: ['acetone-d6', 'd6-acetone', '(CD3)2CO', 'CD3COCD3', '[D6]acetone', '[D6]-acetone'], plain: ['acetone'], plainImpurity: [] },
  { key: 'C6D6', names: ['C6D6', 'benzene-d6', 'd6-benzene', '[D6]benzene', '[D6]-benzene'], plain: [], plainImpurity: ['benzene'] },
  { key: 'CD2Cl2', names: ['CD2Cl2', 'dichloromethane-d2', 'd2-dichloromethane', 'methylene chloride-d2', 'DCM-d2', 'd2-DCM', '[D2]dichloromethane', '[D2]-dichloromethane'], plain: [], plainImpurity: ['dichloromethane'], headerOnly: ['DCM'] },
  { key: 'CD3CN', names: ['CD3CN', 'acetonitrile-d3', 'd3-acetonitrile', 'MeCN-d3', 'd3-MeCN', '[D3]acetonitrile', '[D3]-acetonitrile'], plain: [], plainImpurity: ['acetonitrile'] },
  { key: 'D2O', names: ['D2O', 'deuterium oxide', 'deuterated water', 'heavy water'], plain: [], plainImpurity: [] },
  { key: 'THF-d8', names: ['THF-d8', 'd8-THF', 'tetrahydrofuran-d8', 'C4D8O', '[D8]THF', '[D8]-THF'], plain: ['THF'], plainImpurity: ['tetrahydrofuran'] },
  { key: 'toluene-d8', names: ['toluene-d8', 'd8-toluene', 'C6D5CD3', 'C7D8', '[D8]toluene', '[D8]-toluene'], plain: ['toluene'], plainImpurity: [] },
  { key: 'CD3NO2', names: ['CD3NO2', 'nitromethane-d3'], plain: [], plainImpurity: [] },
  { key: 'pyridine-d5', names: ['pyridine-d5', 'd5-pyridine', 'C5D5N', '[D5]pyridine', '[D5]-pyridine'], plain: ['pyridine'], plainImpurity: [] },
];

/** Plain names a report's text may name its solvent by anywhere, since they are no impurity there ("DMSO"). */
const IN_TEXT_PLAIN = new Set(['DMSO']);

/** Each solvent's key → the spellings a column label or a solvent cell may use (deuterated and plain names, not the impurity ones). */
export const columnNames = (): Record<string, string[]> => Object.fromEntries(SOLVENTS.map((s) => [s.key, [...s.names, ...s.plain]]));
/** Each solvent's key → the plain names that are also impurities. */
export const impurityPlainNames = (): Record<string, string[]> => Object.fromEntries(SOLVENTS.filter((s) => s.plainImpurity.length).map((s) => [s.key, s.plainImpurity]));
/** Each solvent's key → the spellings the SI Project finds anywhere in a text (deuterated names, and "DMSO"). */
export const textNames = (): Record<string, string[]> => Object.fromEntries(SOLVENTS.map((s) => [s.key, [...s.names, ...s.plain.filter((p) => IN_TEXT_PLAIN.has(p))]]));
/** Each solvent's key → the short plain spellings only a bracketed spectrometer header reads (MeOH, DCM). */
export const headerOnlyNames = (): Record<string, string[]> => Object.fromEntries(SOLVENTS.filter((s) => s.headerOnly?.length).map((s) => [s.key, s.headerOnly!]));
/** The solvents' keys, in table order. */
export const SOLVENT_KEYS: string[] = SOLVENTS.map((s) => s.key);

/** Subscript digits made plain and any dash made "-". */
export const plainChars = (t: string): string => t.replace(/[₀-₉]/g, (c) => String(c.charCodeAt(0) - 0x2080)).replace(/[‐‑‒–—−]/g, '-');
/** How spellings are compared: "CD₃ OD" → "cd3od". */
export const plainSolvent = (t: string): string => plainChars(t).toLowerCase().replace(/\s+/g, '');

/** Each solvent's usual name, with the ways a report may write it (compared after `plainSolvent`): from the table above. */
export const SOLVENT_NAMES: Record<string, string[]> = Object.fromEntries(Object.entries(textNames()).map(([k, list]) => [k, list.map((n) => plainSolvent(n))]));

/** Every spelling → its solvent's usual name ("meod" → "CD3OD"). */
export const ALIASES = new Map<string, string>(Object.entries(SOLVENT_NAMES).flatMap(([name, list]) => list.map((a) => [a, name] as [string, string])));

/** Common solvents that are no NMR solvent of the table, by their full names. */
const OTHER_SOLVENTS = new Set(['acetic acid', 'dichloroethane', 'diethyl ether', 'dioxane', 'ethanol', 'ether', 'ethyl acetate', 'heptane', 'hexane', 'hexanes', 'isopropanol', 'pentane', 'water']);
const PLAIN_NAMES = new Set(SOLVENTS.flatMap((s) => [...s.plain, ...s.plainImpurity, ...(s.headerOnly ?? [])]).map(plainSolvent));
/** Whether a whole label is a plain solvent's name, "Acetone", "Hexanes". */
export const isSolventName = (label: string): boolean => PLAIN_NAMES.has(plainSolvent(label)) || OTHER_SOLVENTS.has(label.trim().toLowerCase());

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

/** The spellings that leave the deuteration out ("DMSO"), compared as `plainSolvent` does. */
const PLAIN_SPELLINGS = new Set(SOLVENTS.flatMap((r) => r.plain.filter((p) => IN_TEXT_PLAIN.has(p))).map(plainSolvent));

/**
 * The NMR solvent a header names when it names several ("10% [D4]-methanol in CDCl3", "5% DMSO in D2O",
 * "DMSO/CDCl3"): the one after "in", else the first with a deuterated spelling, else the first named.
 * Both readers use it, so they agree. `afterIn` false: no "in" rule, for text that is no header ("… exchanges in
 * D2O" is no solvent of the spectrum).
 */
export function preferredSolvent(text: string, afterIn = true): { name: string; written: string; start: number; end: number } | null {
  const all: { name: string; written: string; start: number; end: number }[] = [];
  for (let from = 0; all.length < 12 && from < text.length;) {
    const f = findSolvent(text.slice(from));
    if (!f) break;
    all.push({ ...f, start: f.start + from, end: f.end + from });
    from += Math.max(f.end, 1);
  }
  const after = !afterIn ? undefined : all.find((f) => /(?:^|[^A-Za-z])in\s*$/i.test(text.slice(Math.max(0, f.start - 8), f.start)));
  return after ?? all.find((f) => !PLAIN_SPELLINGS.has(plainSolvent(f.written))) ?? all[0] ?? null;
}

/** Every spelling that says a solvent is deuterated, compared as `plainSolvent` does. */
const DEUTERATED = SOLVENTS.flatMap((r) => r.names).map(plainSolvent);
/** Whether a text ends in a deuterated solvent's name, a word of its own ("sample in CDCl3", "(CD3)2CO", "DMSO-d6"); only
 *  its last 40 characters are read. */
export function endsInDeuterated(text: string): boolean {
  const tail = text.slice(-40);
  if (!/d/i.test(tail)) return false;
  const low = plainSolvent(tail);
  return DEUTERATED.some((n) => low.endsWith(n) && !/[\p{L}\p{N}]/u.test(charBeforeName(tail, n.length)));
}
/** The character before the name of `length` characters (no spaces counted) that a text ends in, '' at its start or a space. */
function charBeforeName(text: string, length: number): string {
  let i = text.length;
  // bounded: `i` goes back one character each turn
  for (let n = length; i > 0 && n > 0; i--) if (!/\s/.test(text[i - 1])) n--;
  return text[i - 1] ?? '';
}
