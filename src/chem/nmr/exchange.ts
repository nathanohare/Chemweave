// Where OH, NH and SH protons usually appear. Their shifts move with concentration, water, temperature
// and hydrogen bonding, so the panel does not predict them; Check Data uses these ranges to match
// a measured OH/NH/SH peak to its group. Usual textbook ranges (Structure Determination of Organic
// Compounds; Spectrometric Identification of Organic Compounds).

import type { JGraph } from './coupling';

export type ExchangeKind =
  | 'acid' | 'phenol' | 'alcohol' | 'oxime'
  | 'amide' | 'imide' | 'carbamate' | 'sulfonamide' | 'azole' | 'arylamine' | 'amine' | 'ammonium'
  | 'arylthiol' | 'thiol';

const NAME: Record<ExchangeKind, string> = {
  acid: 'carboxylic acid OH', phenol: 'phenol OH', alcohol: 'alcohol OH', oxime: 'oxime OH',
  amide: 'amide NH', imide: 'imide NH', carbamate: 'carbamate NH', sulfonamide: 'sulfonamide NH', azole: 'pyrrole/indole-type NH',
  arylamine: 'aryl amine NH', amine: 'alkyl amine NH', ammonium: 'ammonium NH', arylthiol: 'aryl thiol SH', thiol: 'alkyl thiol SH',
};

/** Usual ranges (ppm): in CDCl3 and similar, and in DMSO-d6 (hydrogen bonds to the solvent move them up). */
const RANGE: Record<ExchangeKind, { cdcl3: [number, number]; dmso: [number, number] }> = {
  acid: { cdcl3: [10, 13], dmso: [11.5, 13] },
  phenol: { cdcl3: [4.5, 7], dmso: [8.5, 10] },
  alcohol: { cdcl3: [1, 4], dmso: [4, 5.5] },
  oxime: { cdcl3: [8, 10], dmso: [10.5, 11.5] },
  amide: { cdcl3: [5.5, 8.5], dmso: [7.5, 10.5] },
  imide: { cdcl3: [7.5, 9], dmso: [10.5, 11.5] },
  carbamate: { cdcl3: [4.5, 5.5], dmso: [6.5, 7.5] },
  sulfonamide: { cdcl3: [4.5, 7], dmso: [7, 10] },
  azole: { cdcl3: [7.5, 9], dmso: [10.5, 11.5] },
  arylamine: { cdcl3: [3, 5], dmso: [4.5, 5.5] },
  amine: { cdcl3: [0.5, 2.5], dmso: [1, 3] },
  ammonium: { cdcl3: [7, 9], dmso: [7.5, 9] },
  arylthiol: { cdcl3: [3, 4], dmso: [5, 6] },
  thiol: { cdcl3: [1, 2], dmso: [2, 3] },
};

export interface ExchangeRange { kind: ExchangeKind; name: string; lo: number; hi: number; /** Exchanged with the solvent's deuterium: not seen. */ gone: boolean }

/** The kind of group an O, N or S hydrogen belongs to. */
export function exchangeKind(g: JGraph, i: number): ExchangeKind | null {
  const a = g.atoms[i];
  if (!(a.h > 0) || !['O', 'N', 'S'].includes(a.el)) return null;
  const nb = g.bonds.filter((b) => b.u === i || b.v === i).map((b) => ({ n: b.u === i ? b.v : b.u, o: b.o }));
  const doubleTo = (c: number, el: string) => g.bonds.some((b) => (b.u === c || b.v === c) && b.o === 2 && g.atoms[b.u === c ? b.v : b.u].el === el);
  const carbonyl = nb.filter((x) => g.atoms[x.n].el === 'C' && doubleTo(x.n, 'O'));
  if (a.el === 'O') {
    if (carbonyl.length) return 'acid';
    if (nb.some((x) => g.atoms[x.n].el === 'N' && doubleTo(x.n, 'C'))) return 'oxime';
    if (nb.some((x) => g.atoms[x.n].arom)) return 'phenol';
    return 'alcohol';
  }
  if (a.el === 'S') return nb.some((x) => g.atoms[x.n].arom) ? 'arylthiol' : 'thiol';
  if ((a.q ?? 0) > 0) return 'ammonium';
  if (a.arom) return 'azole';
  if (carbonyl.length >= 2) return 'imide';
  if (carbonyl.length) {
    const c = carbonyl[0].n;
    const ester = g.bonds.some((b) => (b.u === c || b.v === c) && b.o === 1 && g.atoms[b.u === c ? b.v : b.u].el === 'O');
    return ester ? 'carbamate' : 'amide';
  }
  if (nb.some((x) => g.atoms[x.n].el === 'S' && doubleTo(x.n, 'O'))) return 'sulfonamide';
  if (nb.some((x) => g.atoms[x.n].arom)) return 'arylamine';
  return 'amine';
}

/** "Deuterated water" and "heavy water" in a header are D2O. */
const heavyWater = (header: string): string => header.replace(/(?:deuterated|heavy)[ \u00a0-]water/gi, 'D2O');

/** Whether a header's D2O is mixed with as much water or more: by a percent, "10% D2O in H2O", or a ratio, "D2O/H2O 1:9"; with
 *  neither, "H2O/D2O" is the usual water with a little D2O for the lock, and "D2O/H2O" and "H2O in D2O", where the D2O is named as the solvent, are not. Water only named, "D2O, water suppressed", is no solvent. */
export function mostlyWater(written: string): boolean {
  const header = ratioAsOrder(heavyWater(written));
  const light = /^(?:H2O|water)$/i;
  const mix = /(?:^|[^A-Za-z\d])(D2O|H2O|deuterium oxide|water)\s{0,3}(?:[([]\s{0,2}\d{1,3}(?:\.\d{1,2})?\s{0,2}%\s{0,2}[)\]]\s{0,3})?([/:+–-]|,|and\b|in\b|with\b|containing\b)?\s{0,3}[([]?\s{0,2}(?:\d{1,3}(?:\.\d{1,2})?\s{0,2}%\s{0,3}(?:v\/v\s{0,3})?)?(D2O|H2O|deuterium oxide|water)(?![A-Za-z\d])/i.exec(header);
  if (!mix || light.test(mix[1]) === light.test(mix[3])) return false;
  // ("H2O (90%) and D2O (10%)")
  const after = /(?:^|[^A-Za-z\d])(D2O|H2O|deuterium oxide|water)\s{0,3}[([]\s{0,2}(\d{1,3}(?:\.\d{1,2})?)\s{0,2}%\s{0,2}[)\]]/i.exec(header);
  if (after) return light.test(after[1]) ? Number(after[2]) >= 50 : Number(after[2]) <= 50;
  const percent = /(\d{1,3}(?:\.\d{1,2})?)\s{0,2}%\s{0,3}(?:v\/v\s{0,3})?(D2O|H2O|deuterium oxide|water)(?![A-Za-z\d])/i.exec(header);
  if (percent) return light.test(percent[2]) ? Number(percent[1]) >= 50 : Number(percent[1]) <= 50;
  // (only one right beside the waters is theirs: "dr 1:4, H2O/D2O", "1:4 dr in H2O/D2O" and "rotamers (ratio 1:9) in H2O/D2O" have another's)
  const ratio = /^[\s,;()=]{0,4}(\d{1,3}(?:\.\d{1,2})?)\s{0,2}%?\s{0,2}[:/]\s{0,2}(\d{1,3}(?:\.\d{1,2})?)(?![\d.]|:\d)/.exec(header.slice(mix.index + mix[0].length))
    ?? /(?:^|[^\d.:])(\d{1,3}(?:\.\d{1,2})?)\s{0,2}%?\s{0,2}[:/]\s{0,2}(\d{1,3}(?:\.\d{1,2})?)\)?\s{0,3}(?:\(?v\/v\)?\s{0,3})?(?:mixture\s{1,3}of\s{1,3})?$/.exec(header.slice(Math.max(0, mix.index - 60), mix.index + (/^[A-Za-z]/.test(mix[0]) ? 0 : 1)));
  if (ratio) { const [a, b] = [Number(ratio[1]), Number(ratio[2])]; return light.test(mix[1]) ? a >= b : b >= a; }
  if (!mix[2] || mix[2] === ',') return false;
  return light.test(mix[2].toLowerCase() === 'in' ? mix[3] : mix[1]);
}

/** A ratio before a mixture of D2O and water, "1:9 D2O/H2O", "1:9 (v/v) D2O/H2O", and one after it, "H2O/D2O 0.5:9.5". */
const RATIO_THEN_WATERS = /(^|[^\w.,:/])(\d{1,3}(?:[.,]\d{1,2})?)\s{0,2}[:/]\s{0,2}(\d{1,3}(?:[.,]\d{1,2})?)\)?\s{0,3}(?:\(?v\/v\)?\s{0,3})?(?:mixture\s{1,3}of\s{1,3})?(D[2₂]O|H[2₂]O|deuterium oxide|water)(?:\s{0,3}[/:+‒–—−-]\s{0,3}|\s{1,3}(?:and|with)\s{1,3})(D[2₂]O|H[2₂]O|deuterium oxide|water)(?![A-Za-z\d])/gi;
const WATERS_THEN_RATIO = /(^|[^\w.,:/])(D[2₂]O|H[2₂]O|deuterium oxide|water)(?:\s{0,3}[/:+‒–—−-]\s{0,3}|\s{1,3}(?:and|with)\s{1,3})(D[2₂]O|H[2₂]O|deuterium oxide|water)(?![A-Za-z\d])[\s,(=]{0,4}(\d{1,3}(?:[.,]\d{1,2})?)\s{0,2}[:/]\s{0,2}(\d{1,3}(?:[.,]\d{1,2})?)(?![\d.]|:\d|\s{0,3}\((?!v\/v)|\s{0,3}(?:ppm|MHz))(?:(?:\s{0,2}v\/v)?\s{0,2}\))?/gi;
/** "9:1 in H2O/D2O" and "9:1, H2O/D2O" with nothing before the ratio that it could be of ("dr 1:4 in H2O/D2O", "rotamers (1:9) in H2O/D2O"), only the heading, the frequency or the temperature, and no ratio after the waters. */
const RATIO_IN_WATERS = /(^\s{0,3}|(?:NMR|MHz|°C|\dK|\d K)[\s,;(]{0,4})(\d{1,3}(?:[.,]\d{1,2})?)\s{0,2}[:/]\s{0,2}(\d{1,3}(?:[.,]\d{1,2})?)(?:\s{1,3}in\s{1,3}|,\s{0,3})(D[2₂]O|H[2₂]O)\s{0,3}[/:+‒–—−-]\s{0,3}(D[2₂]O|H[2₂]O)(?![A-Za-z\d]|[\s,(=]{0,4}\d{1,3}(?:[.,]\d{1,2})?\s{0,2}[:/])/gi;
/** The text with each ratio of D2O and water told by their order, the larger part first, as mostlyWater reads a mixture with no
 *  numbers: "1:9 D2O/H2O" is "H2O/D2O". A ratio's numbers are taken out of a report later, as they are no shifts. */
export function ratioAsOrder(text: string): string {
  const order = (first: string, second: string, m: string, n: string): string | null => {
    const heavy = (w: string) => /^d/i.test(w), [a, b] = [m, n].map((x) => Number(x.replace(',', '.')));
    // (a pair of shifts, "D2O/H2O 4.79/3.61", makes no whole number of parts; past 100 they are volumes, "540/60", where one is past any shift)
    if (heavy(first) === heavy(second) || Math.abs(a + b - Math.round(a + b)) > 0.005 || (a + b > 100.005 && !(Number.isInteger(a) && Number.isInteger(b) && Math.max(a, b) > 250))) return null;
    const water = heavy(first) ? b >= a : a >= b;
    return water ? 'H2O/D2O' : 'D2O/H2O';
  };
  // (a bracket opened or closed in what is taken out stays: "(D2O/H2O (9:1), 400 MHz)", "(D2O/H2O (9:1, v/v), 400 MHz)")
  const put = (all: string, lead: string, o: string | null, after: boolean): string => {
    if (!o) return all;
    let open = 0, shut = 0;
    for (const ch of all.slice(lead.length)) { if (ch === '(') open++; else if (ch === ')') { if (open) open--; else shut++; } }
    return `${lead}${after ? '' : ')'.repeat(shut)}${o}${after ? ')'.repeat(shut) : ''}${open ? ' ' : ''}${'('.repeat(open)}`;
  };
  return text
    .replace(RATIO_IN_WATERS, (all: string, lead: string, m: string, n: string, p: string, q: string) => put(all, lead, order(p, q, m, n), false))
    .replace(RATIO_THEN_WATERS, (all: string, lead: string, m: string, n: string, p: string, q: string) => put(all, lead, order(p, q, m, n), false))
    .replace(WATERS_THEN_RATIO, (all: string, lead: string, p: string, q: string, m: string, n: string) => put(all, lead, order(p, q, m, n), true));
}

/** The usual range for an O, N or S hydrogen in a solvent, or null for other atoms. */
export function exchangeRange(g: JGraph, i: number, solvent: string): ExchangeRange | null {
  const kind = exchangeKind(g, i);
  if (!kind) return null;
  const s = heavyWater(solvent).toLowerCase();
  // (not in water with a little D2O for the lock, "H2O/D2O 9:1", where they are seen)
  const gone = /d2o|cd3od|methanol|deuterium/.test(s) && !mostlyWater(solvent);
  const dmsoLike = /dmso|acetone|cd3cn|acetonitrile|dmf/.test(s);
  const [lo, hi] = RANGE[kind][dmsoLike ? 'dmso' : 'cdcl3'];
  return { kind, name: NAME[kind], lo, hi, gone };
}
