// Analysis ▸ NMR (predicted): a table of predicted 13C and 1H shifts for each structure in the
// Analysis panel, with numbered markers on the drawing that match the table's atom numbers.
// The shifts come from the lookup in src/chem/nmr (public/nmr/nmr-hose.dat), loaded on first use.

import { trimEndChars } from '../text/space-runs';
import type { NamerGraph } from '../chem/namer-graph';
import { MULT_OPTS, isVinylCH2, multiplet, predictCouplings, protonGroups, protonPartners, type JGraph } from '../chem/nmr/coupling';
import { envCodes, groupKeys } from '../chem/nmr/env';
import { averagedClasses, signalClasses } from '../chem/symmetry-classes';
import { hasC13Signal, ShiftTable, type AtomShifts, type ShiftHit } from '../chem/nmr/lookup';
import { MeasuredStore } from '../chem/nmr/measured';
import { blendNet, ShiftNet, type NetBlend, type NetShift } from '../chem/nmr/net';
import { netInBackground } from '../chem/nmr/net-client';
import { diastereotopicGaps, gemSp3, MIN_GAP, ch2Gap, predictSpectrum, predictedGaps, type NmrQuality, type PredictedSpectrum } from '../chem/nmr/spectrum';
import { exchangeRange, type ExchangeKind, type ExchangeRange } from '../chem/nmr/exchange';
import { spectrumInBackground } from '../chem/nmr/spectrum-client';
import { graphCouplings3d, type ProtonJ } from '../chem/nmr/karplus';
import { ch2Splits, type Ch2SplitTrees } from '../chem/nmr/proton3d';
import { withPopulations } from '../chem/conformer-rank';
import type { Model3d } from '../chem/model3d-build';
import { checkData, measuredLines, parsePeakLists, parsePeakReport, type CheckNucleus, type CheckResult, type KnownPeak, type MeasuredList, type PredictedRow } from '../chem/nmr/check';
import { importedForCheck, knownPeaks } from '../chem/nmr/known-peaks';
import { nmrAutoPredict } from './nmr-settings';
import { autoRange, pngBlob, rowAt, spectrumSvg, SpectrumWindow, nmrQuality, nmrSpectrumMhz, type MeasuredOverlay, type SpectrumData } from './nmr-spectrum';
import { v2000Lines } from '../chem/engine-guard';
import type { LibraryForms } from '../library/structures';
import { fixedText, plainFixed } from './minus-text';
import { upgradeInfoIcons } from './info-tip';

export const NMR_SOLVENTS = ['CDCl3', 'DMSO-d6', 'CD3OD', 'C6D6', 'acetone-d6', 'CD2Cl2', 'CD3CN', 'D2O'] as const;
export type NmrSolvent = (typeof NMR_SOLVENTS)[number];
/** How each solvent is written on screen: its formula with real subscripts (the ids above stay as saved). */
export const NMR_SOLVENT_LABEL: Record<NmrSolvent, string> = {
  CDCl3: 'CDCl₃', 'DMSO-d6': 'DMSO-d₆', CD3OD: 'CD₃OD', C6D6: 'C₆D₆', 'acetone-d6': 'acetone-d₆', CD2Cl2: 'CD₂Cl₂', CD3CN: 'CD₃CN', D2O: 'D₂O',
};
/** A solvent's on-screen name (an unknown id is shown as it is). */
export const solventLabel = (id: string): string => (NMR_SOLVENT_LABEL as Record<string, string>)[id] ?? id;
/** Any solvent's name with its digits after a letter as subscripts (CD3NO2 is CD₃NO₂), for a message about one the prediction doesn't list. */
const subscripted = (id: string): string => solventLabel(id).replace(/([A-Za-z])(\d+)/g, (_w, l: string, d: string) => l + [...d].map((c) => String.fromCharCode(0x2080 + Number(c))).join(''));

/** What the paste box says it has read: each list's nucleus, number of peaks and solvent (with subscripts), or why none. */
export function peakReadNote(text: string): string {
  const report = parsePeakReport(text);
  const lists = report.lists.map((l) => `${nucLabel(l.nuc)} list · ${l.peaks.length} peak${l.peaks.length === 1 ? '' : 's'}${l.solvent ? ` · ${subscripted(l.solvent)}` : ''}`);
  return lists.length || report.leftOut.length ? [lists.join(', '), ...report.leftOut].filter(Boolean).join('. ') : text.trim() ? 'No peaks read yet' : 'Paste a ¹H or ¹³C peak or multiplet report';
}

/** What to tell when a pasted list's solvent is not the one the prediction is for (undefined when they match):
 *  to select it above only when it is one of the solvents the prediction can use. */
export function solventNote(listSolvent: string | undefined, predicted: string): string | undefined {
  if (!listSolvent || listSolvent.toLowerCase() === predicted.toLowerCase()) return undefined;
  const advice = (NMR_SOLVENTS as readonly string[]).includes(listSolvent) ? `Select ${solventLabel(listSolvent)} above so they match.` : `The prediction can't use ${subscripted(listSolvent)}.`;
  return `The list is in ${subscripted(listSolvent)}; the prediction is for ${solventLabel(predicted)}. ${advice}`;
}
const SUPS = '⁰¹²³⁴⁵⁶⁷⁸⁹';
/** A nucleus as written on screen, its mass number raised: 1H → ¹H, 13C → ¹³C. */
export const nucLabel = (n: string): string => n.replace(/^\d+/, (d) => [...d].map((c) => SUPS[Number(c)]).join(''));

const isCheckNuc = (n: Nucleus): n is CheckNucleus => n === '1H' || n === '13C';
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

/** One row of the table: a set of equivalent atoms (same surroundings). */
export interface NmrRow {
  /** Graph atom indices. */
  atoms: number[];
  /** What the Atom column shows: carbon numbers ("4, 6") or the heteroatom ("OH"). */
  label: string;
  /** Marker numbers on the drawing, one per atom (null for atoms not numbered). */
  numbers: (number | null)[];
  c13: ShiftHit | null;
  h1: ShiftHit | null;
  /** Hydrogens behind the δH value (all the set's atoms). */
  hCount: number;
  /** Predicted 1H multiplicity (s, d, dd, m, br s ...) and coupling constants (Hz, largest first). */
  mult?: string;
  j?: number[];
  /** OH, NH, SH: not predicted (their shifts move with concentration, water and temperature);
   *  Check Data still matches them within the usual range for their kind of group. */
  exch?: ExchangeRange | null;
  /** One of the two diastereotopic protons of a CH2 (Accurate): 'hi' the downfield row, 'lo' the
   *  upfield one; which proton is which is not predicted. lo: the upfield shift, on the 'hi' row. */
  pair?: 'hi' | 'lo';
  lo?: number;
  /** The carbons behind δC when not all of the row's atoms give a 13C signal (a [12C] grouped with
   *  natural carbons it is equivalent to); missing: all of them. See {@link c13Atoms}. */
  c13Atoms?: number[];
  /** F and P atoms: the 19F or 31P shift. */
  x?: ShiftHit | null;
  xNuc?: XNucleus;
}

/** Nuclei shown besides 1H and 13C, for the structures that have them. */
export type XNucleus = '19F' | '31P';
const X_EL: Record<XNucleus, string> = { '19F': 'F', '31P': 'P' };
/** Spectrometer frequency of each nucleus at a 1H frequency (MHz). */
export const NUC_MHZ = (nuc: Nucleus, mhz: number) => Math.round(mhz * { '1H': 1, '13C': 0.2515, '19F': 0.9408, '31P': 0.4048 }[nuc]);


const MULT_PARTS = /sext|sept|oct|non|[dtqp]/g;
const PART_N: Record<string, number> = { d: 1, t: 2, q: 3, p: 4, sext: 5, sept: 6, oct: 7, non: 8 };

/** A first-order multiplet's couplings with how many partners each has ('dt', [7.9, 1.6]: 7.9 Hz to one, 1.6 Hz to two); null when its letters don't say. */
function partnersOf(mult: string, j: number[]): [number, number][] | null {
  if (mult === 's') return [];
  const parts = mult.match(MULT_PARTS);
  if (!parts || parts.join('') !== mult || parts.length !== j.length) return null;
  return parts.map((x, k) => [j[k], PART_N[x]]);
}

/** One partner less for the coupling nearest `j` Hz (one within 1.5 Hz of it). */
function dropPartner(ps: [number, number][], j: number): void {
  let best = -1;
  ps.forEach(([x], k) => { if (Math.abs(x - j) <= 1.5 && (best < 0 || Math.abs(x - j) < Math.abs(ps[best][0] - j))) best = k; });
  if (best < 0) return;
  if (--ps[best][1] === 0) ps.splice(best, 1);
}

/**
 * The CH2 rows split in two where its protons are predicted apart (gap by atom, ppm); the 13C value
 * stays on the first. Each proton's multiplet is the row's, with:
 * - an sp3 CH2: its partner's geminal coupling, once: the one the couplings already give a
 *   diastereotopic CH2 (coupling.ts gem-sp3), else about 12.5 Hz, as the spectrum takes it;
 * - a terminal =CH2: no geminal coupling to speak of (2J of an sp2 CH2 is about 0 to 3 Hz,
 *   Structure Determination of Organic Compounds, 4th ed., 2009, 1H NMR alkenes),
 *   and only one of the two couplings across the double bond: the downfield proton the trans one
 *   and the upfield proton the cis one, as the spectrum simulates them (spectrum.ts).
 */
export function splitRows(rows: NmrRow[], gap: Record<number, number>, g: NamerGraph): NmrRow[] {
  const out: NmrRow[] = [];
  const cs = predictCouplings(g);
  for (const r of rows) {
    const i = r.atoms[0];
    // (the same test as the spectrum's groups, so each row is one signal there)
    const d = ch2Gap(g, r.atoms, gap);
    if (!r.h1 || r.exch || !d) { out.push(r); continue; }
    const sp2 = g.bonds.some((b) => (b.u === i || b.v === i) && b.o === 2);
    const gem = cs.some((c) => c.a === i && c.b === i && c.kind === 'gem-sp3');
    // across the double bond to a CH: proton 0 (downfield) trans, proton 1 cis
    const vinyl = sp2 ? cs.filter((c) => (c.kind === 'cis' || c.kind === 'trans') && (c.a === i || c.b === i) && g.atoms[c.a === i ? c.b : c.a].h === 1) : [];
    const vinylCH2 = sp2 && isVinylCH2(g, cs, i, new Set(r.atoms));
    const own = (k: 0 | 1): { mult?: string; j?: number[] } => {
      // a terminal =CH2's row is an 'm' (its two protons differ): each proton's own multiplet from
      // the couplings, the trans one for the downfield proton and the cis one for the upfield one
      if (vinylCH2 && r.mult && !r.mult.startsWith('br')) {
        const m = multiplet(protonPartners(g, cs, i, new Set(r.atoms), k === 0 ? 'trans' : 'cis'), MULT_OPTS.merge, MULT_OPTS.min);
        return { mult: m.mult, j: m.mult === 'm' ? [] : m.j };
      }
      // (a multiplet with its partner's coupling is still a multiplet, and a broad row shows no
      // couplings to add one to: either stays as it is, with or without a geminal partner)
      if (!r.mult || r.mult === 'm' || r.mult.startsWith('br')) return { mult: r.mult, j: r.mult === 'm' ? [] : r.j };
      const ps = partnersOf(r.mult, r.j ?? []);
      if (!ps) return { mult: 'm', j: [] };
      if (sp2) { for (const c of vinyl) if ((c.kind === 'cis') === (k === 0)) dropPartner(ps, Math.abs(c.j)); }
      else if (!gem) ps.push([Math.abs(gemSp3(g, i)), 1]);
      const m = multiplet(ps, MULT_OPTS.merge, MULT_OPTS.min);
      return { mult: m.mult, j: m.mult === 'm' ? [] : m.j };
    };
    const hi = r.h1.value + d / 2, lo = r.h1.value - d / 2;
    out.push({ ...r, h1: { ...r.h1, value: hi }, hCount: r.hCount / 2, ...own(0), pair: 'hi', lo });
    out.push({ ...r, c13: null, h1: { ...r.h1, value: lo }, hCount: r.hCount / 2, ...own(1), pair: 'lo' });
  }
  return out;
}

/** The list row of each of the spectrum's proton groups (-1 when none): the upfield proton of a
 *  CH2 drawn at two shifts goes with the table's upfield row when the table has split it too. */
export function groupRows(spec: PredictedSpectrum, rows: NmrRow[], rowOf: number[]): number[] {
  return spec.groups.map((g) => {
    const k = rowOf[g.atoms[0]] ?? -1;
    return g.pair === 'lo' && k >= 0 && rows[k + 1]?.pair === 'lo' && rows[k + 1].atoms[0] === g.atoms[0] ? k + 1 : k;
  });
}

/** Whether the hydrogens on an atom exchange with the solvent and are often not seen: an H on O, N,
 *  S, Se or Te (alcohols, amines, thiols, selenols, tellurols), or on a halogen, a hydrogen halide's
 *  acidic H (HF, HCl, HBr, HI; outside review of PR #1250). A hydrogen on Si, P or B (Si-H, P-H, B-H)
 *  does not, and Check Data judges it as a C-H. */
export function isExchangeableH(graph: JGraph, atom: number): boolean {
  const a = graph.atoms[atom];
  return a.h > 0 && ['O', 'N', 'S', 'Se', 'Te', 'F', 'Cl', 'Br', 'I'].includes(a.el);
}

/** N-H that exchanges slowly, so one may be listed in CD3OD: a peak in its usual range can be its. */
const SLOW: ReadonlySet<ExchangeKind> = new Set<ExchangeKind>(['amide', 'carbamate', 'sulfonamide', 'imide']);

/**
 * The rows Check Data compares a pasted peak list with: the predicted shifts of the structure's
 * hydrogens (1H) or carbons (13C), one per row of its list, and the index of the list row each came from.
 * `solvent`: the peak list's, when it names one: it says which hydrogens exchange with it.
 */
export function checkRows(s: { rows: NmrRow[]; graph: JGraph }, nuc: CheckNucleus, solvent?: string): { rowIdx: number[]; rows: PredictedRow[] } {
  const rowIdx: number[] = [], rows: PredictedRow[] = [];
  const own = nuc === '13C' ? signalClasses(s.graph) : null;
  s.rows.forEach((r, k) => {
    const a = s.graph.atoms[r.atoms[0]];
    const name = a.el === 'C' ? r.numbers.map((x) => `C${x}`).join(', ') : r.label;
    // (a hydrogen on Si, P or B has no predicted pattern, only the broad singlet put on every hydrogen not on a
    // carbon: no multiplicity or J is compared for it, so a P-H doublet is no mismatch; outside review of PR #1250)
    const exchangeable = isExchangeableH(s.graph, r.atoms[0]), patterned = a.el === 'C' || exchangeable;
    const exch = r.exch && solvent ? exchangeRange(s.graph, r.atoms[0], solvent) : r.exch;
    if (nuc === '1H' && r.h1 && r.hCount) { rowIdx.push(k); rows.push({ shift: r.h1.value, spread: r.h1.spread, n: r.hCount, ...(a.el === 'C' && a.h === 2 ? { pairs: true } : {}), ...(patterned ? { mult: r.mult, j: r.j } : {}), exchangeable, range: exch && (!exch.gone || SLOW.has(exch.kind)) ? [exch.lo, exch.hi] : undefined, ...(exch?.gone ? { gone: true } : {}), label: name }); }
    if (nuc === '13C' && r.c13) { rowIdx.push(k); rows.push({ shift: r.c13.value, spread: r.c13.spread, n: c13Atoms(r).length, label: c13Atoms(r).map((x) => `C${r.numbers[r.atoms.indexOf(x)]}`).join(', '), signals: new Set(c13Atoms(r).map((x) => own?.classes[x])).size, ...(c13Atoms(r).some((x) => own?.onDouble.has(x)) ? { onDouble: true } : {}) }); }
  });
  return { rowIdx, rows };
}

/**
 * The 13C rows with those that one exchange or one shared charge makes alike as one, at their mean (benzimidazole's C4 and C7, the two N–CH₃ of
 * 1,3-dimethylimidazolium; averagedForm in chem/symmetry-classes.ts), or null where there are none.
 */
function averagedRows(s: { rows: NmrRow[]; graph: JGraph }, of: { rowIdx: number[]; rows: PredictedRow[] }): { rowIdx: number[]; rows: PredictedRow[] } | null {
  const cls = averagedClasses(s.graph);
  if (!cls) return null;
  const atom = (k: number): number => c13Atoms(s.rows[of.rowIdx[k]])[0];
  const rowIdx: number[] = [], rows: PredictedRow[] = [], from: number[] = [];
  of.rows.forEach((r, k) => {
    const a = atom(k), at = from.findIndex((f) => cls.averaged[atom(f)] === cls.averaged[a] && cls.drawn[atom(f)] !== cls.drawn[a]);
    if (at < 0) { rowIdx.push(of.rowIdx[k]); rows.push(r); from.push(k); return; }
    const o = rows[at], n = o.n + r.n;
    rows[at] = { ...o, n, shift: (o.shift * o.n + r.shift * r.n) / n, spread: Math.max(o.spread, r.spread), label: `${o.label}, ${r.label}`, signals: Math.max(o.signals ?? 1, r.signals ?? 1) };
  });
  return rows.length < of.rows.length ? { rowIdx, rows } : null;
}

/**
 * A measured list compared with the structure's rows (checkData). Carbons that an NH azole's moving hydrogen or an amidinium's shared charge makes alike
 * are compared as one signal where the list fits better so, and as drawn otherwise: a slow exchange shows them apart.
 */
export function checkMeasured(s: { rows: NmrRow[]; graph: JGraph }, list: MeasuredList, solvent: string | undefined, known: KnownPeak[]): { res: CheckResult; pred: PredictedRow[]; rowIdx: number[] } {
  const drawn = checkRows(s, list.nuc, solvent), res = checkData(list, drawn.rows, known);
  const mean = list.nuc === '13C' ? averagedRows(s, drawn) : null;
  if (!mean) return { res, pred: drawn.rows, rowIdx: drawn.rowIdx };
  const averaged = checkData(list, mean.rows, known);
  const count = (r: CheckResult, ...sev: string[]): number => r.findings.filter((f) => sev.includes(f.severity)).length;
  const better = count(averaged, 'bad', 'warn') - count(res, 'bad', 'warn') || count(averaged, 'info') - count(res, 'info');
  if (better >= 0) return { res, pred: drawn.rows, rowIdx: drawn.rowIdx };
  averaged.findings.push({ severity: 'info', text: 'Carbons that differ only by which of two alike nitrogens has the hydrogen or charge are compared as one signal, at their mean.' });
  return { res: averaged, pred: mean.rows, rowIdx: mean.rowIdx };
}

/** "dd, J = 15.5, 6.8 Hz" as an SI writes it (empty without a multiplicity). */
export function multSi(r: { mult?: string; j?: number[] }): string {
  if (!r.mult) return '';
  return r.j?.length && r.mult !== 'm' ? `${r.mult}, J = ${r.j.map((x) => x.toFixed(1)).join(', ')} Hz` : r.mult;
}

/**
 * The key Check Data's pasted list is kept under: the structure's atoms on the drawing (`map`, their
 * ids), so two drawn copies of one molecule each keep their own, and the molfile without its header lines and atom
 * coordinates, so moving an atom (which changes only the coordinates) keeps the pasted report, while a change of
 * element, charge, bond or stereo mark starts a new one, and so does one of E- to Z-2-butene, which only the
 * coordinates tell (doubleBondSides).
 */
export function checkKey(molblock: string, map: readonly number[] = []): string {
  return `${map.join(',')}|${chemistryOf(molblock)}|${doubleBondSides(molblock)}`;
}

/** Which side of each double bond its ends' first neighbors are on, as drawn: "2-3c 5-6t" (c: the same side, t: opposite ones). A molfile marks no E or Z itself. */
function doubleBondSides(molblock: string): string {
  const lines = molblock.split(/\r?\n/);
  const xy: [number, number][] = [], elements: string[] = [], bonds: [number, number, number][] = [];
  // (a double bond drawn crossed says its sides are not known)
  const DOUBLE = 2, CROSSED = -2;
  const v3 = lines.findIndex((l) => l.includes('V30 BEGIN ATOM'));
  if (v3 >= 0) {
    const at = new Map<string, number>();
    let block = '';
    for (const l of lines.slice(v3)) {
      const t = l.trim().split(/\s+/).slice(2);
      if (t[0] === 'BEGIN' || t[0] === 'END') { block = t[0] === 'BEGIN' ? t[1] : ''; continue; }
      if (block === 'ATOM') { at.set(t[0], xy.length); xy.push([Number(t[2]), Number(t[3])]); elements.push([t[1], ...t.slice(6).filter((x) => /^(?:CHG|MASS|RAD)=/.test(x))].join(' ')); }
      if (block === 'BOND') bonds.push([at.get(t[2]) ?? -1, at.get(t[3]) ?? -1, Number(t[1]) === DOUBLE && t.includes('CFG=2') ? CROSSED : Number(t[1])]);
    }
  } else {
    const read = v2000Lines(lines);
    for (const l of read?.atoms ?? []) { xy.push([Number(l.slice(0, 10)), Number(l.slice(10, 20))]); elements.push(l.slice(31, 39)); }
    for (const l of read?.bonds ?? []) bonds.push([Number(l.slice(0, 3)) - 1, Number(l.slice(3, 6)) - 1, Number(l.slice(6, 9)) === DOUBLE && Number(l.slice(9, 12)) === 3 ? CROSSED : Number(l.slice(6, 9))]);
    // (charges, isotopes and radicals: "M  CHG  1   3  -1")
    for (const l of lines) {
      const m = /^M {2}(CHG|ISO|RAD)\s/.exec(l);
      if (!m) continue;
      const n = l.slice(9).trim().split(/\s+/).map(Number);
      for (let k = 0; k + 1 < n.length; k += 2) if (elements[n[k] - 1] !== undefined) elements[n[k] - 1] += ` ${m[1]}${n[k + 1]}`;
    }
  }
  if (!bonds.some((b) => b[2] === DOUBLE)) return '';
  const near = xy.map(() => [] as number[]), order = xy.map(() => [] as number[]);
  for (const [u, v, o] of bonds) if (near[u] && near[v]) { near[u].push(v); near[v].push(u); order[u].push(Math.abs(o)); order[v].push(Math.abs(o)); }
  // (each atom's surroundings, by element and bonds: an end with two alike groups, as in 2-methylpropene, has no sides)
  let kind = elements;
  // bounded: a fixed 12 rounds
  for (let round = 0; round < 12; round++) {
    const seen = new Map<string, number>();
    const number = (t: string): number => { let k = seen.get(t); if (k === undefined) seen.set(t, k = seen.size); return k; };
    kind = kind.map((k, i) => String(number(`${k}|${near[i].map((x, n) => `${order[i][n]}:${kind[x]}`).sort().join(',')}`)));
  }
  const out: string[] = [];
  for (const [u, v, o] of bonds) {
    if (o !== DOUBLE || !near[u] || !near[v]) continue;
    const side = (i: number, other: number): number => {
      const [n, m] = near[i].filter((x) => x !== other).sort((x, y) => x - y);
      return n === undefined || (m !== undefined && kind[n] === kind[m]) ? 0 : Math.sign(Number(((xy[v][0] - xy[u][0]) * (xy[n][1] - xy[u][1]) - (xy[v][1] - xy[u][1]) * (xy[n][0] - xy[u][0])).toFixed(3)));
    };
    const both = side(u, v) * side(v, u);
    if (both) out.push(`${u + 1}-${v + 1}${both > 0 ? 'c' : 't'}`);
  }
  return out.join(' ');
}

/** A number for each drawing (Item.drawing), as another tab's atoms have the same ids. */
const drawingNumbers = new WeakMap<object, number>();
let drawingCount = 0;
/** Each structure's key, read from its molfile once. */
const itemKeys = new WeakMap<Item, string>();
/** The key of a structure's pasted list among those of every drawing. */
function itemKey(item: Item): string {
  const had = itemKeys.get(item);
  if (had !== undefined) return had;
  const of = item.owner ?? item.drawing;
  if (of && !drawingNumbers.has(of)) drawingNumbers.set(of, ++drawingCount);
  const key = `${of ? drawingNumbers.get(of) : ''}|${checkKey(item.molblock, item.map)}`;
  itemKeys.set(item, key);
  return key;
}

/** A molfile without its header lines and atom coordinates. */
function chemistryOf(molblock: string): string {
  const lines = molblock.split(/\r?\n/);
  const v3 = lines.findIndex((l) => l.includes('V30 BEGIN ATOM'));
  if (v3 >= 0) {
    const out = lines.slice(3);
    for (let k = v3 + 1; k < lines.length && !lines[k].includes('V30 END ATOM'); k++) {
      const t = lines[k].trim().split(/\s+/);
      t.splice(4, 3);
      out[k - 3] = t.join(' ');
    }
    return out.join('\n');
  }
  const n = v2000Lines(lines)?.atoms.length ?? 0;
  return lines.slice(3).map((l, k) => (k >= 1 && k <= n ? l.slice(30) : l)).join('\n');
}

/** Elements of the heavy atoms of a molfile, in file order (V2000 or V3000). */
export function molfileHeavyAtoms(molblock: string): number[] {
  const lines = molblock.split(/\r?\n/);
  const out: number[] = [];
  const v3 = lines.findIndex((l) => l.includes('V30 BEGIN ATOM'));
  if (v3 >= 0) {
    for (let k = v3 + 1, i = 0; k < lines.length && !lines[k].includes('V30 END ATOM'); k++, i++) {
      const el = lines[k].trim().split(/\s+/)[3];
      if (el !== 'H') out.push(i);
    }
    return out;
  }
  // (only the atom lines the file has, however many atoms its counts line claims)
  (v2000Lines(lines)?.atoms ?? []).forEach((l, i) => {
    if (l.slice(31, 34).trim() !== 'H') out.push(i);
  });
  return out;
}

/** Rows for a structure: one per set of equivalent carbons, then OH/NH/SH hydrogens. */
export function nmrRows(g: NamerGraph, shifts: AtomShifts[]): NmrRow[] {
  const codes = groupKeys(g, envCodes(g).map((c) => c[c.length - 1]));
  const sets = new Map<string, number[]>();
  g.atoms.forEach((a, i) => {
    if (a.el !== 'C' && a.el !== 'F' && a.el !== 'P' && !(a.h > 0)) return;
    const k = `${a.el}|${codes[i]}`;
    sets.set(k, [...(sets.get(k) ?? []), i]);
  });
  const cnum = new Map<number, number>();
  g.atoms.forEach((a, i) => { if (a.el === 'C') cnum.set(i, cnum.size + 1); });
  const xnum = new Map<number, number>();
  for (const el of ['F', 'P']) { let k = 0; g.atoms.forEach((a, i) => { if (a.el === el) xnum.set(i, ++k); }); }
  const rows: NmrRow[] = [];
  for (const atoms of sets.values()) {
    const s = shifts[atoms[0]];
    const a = g.atoms[atoms[0]];
    const xNuc = a.el === 'F' && (!a.iso || a.iso === 19) ? '19F'
      : a.el === 'P' && (!a.iso || a.iso === 31) ? '31P' : undefined;
    // (an 18F or 32P with no hydrogens has nothing to predict: no row, so a structure of only those says so)
    if ((a.el === 'F' || a.el === 'P') && !xNuc && !(a.h > 0)) continue;
    const numbers = atoms.map((i) => cnum.get(i) ?? null);
    // (a carbon labeled [12C] has no 13C signal but groups with its natural twins, whose hydrogens it
    // shares: the row's δC is theirs, and counts and lists only them)
    const live = a.el === 'C' ? atoms.filter((i) => hasC13Signal(g.atoms[i])) : atoms;
    rows.push({
      atoms, numbers,
      label: a.el === 'C' ? numbers.join(', ') : a.el === 'F' || a.el === 'P' ? atoms.map((i) => `${a.el}${xnum.get(i)}`).join(', ') : `${a.el}H${a.h > 1 ? a.h : ''}`,
      c13: live.map((i) => shifts[i].c13).find((c) => c) ?? null, h1: s.h1, hCount: a.h * atoms.length,
      ...(live.length < atoms.length ? { c13Atoms: live } : {}),
      ...(xNuc ? { xNuc, x: null } : {}),
    });
  }
  // carbons in number order, heteroatom hydrogens last
  const first = (r: NmrRow) => r.numbers[0] ?? (r.xNuc ? 2e9 : 1e9);
  return rows.sort((p, q) => first(p) - first(q));
}

/** The atoms of a row that its δC stands for: all of them, less any carbon with no 13C signal. */
export function c13Atoms(r: NmrRow): number[] { return r.c13Atoms ?? r.atoms; }
/** The Atoms column of a row's 13C line: the numbers of the carbons its δC stands for. */
export function c13Label(r: NmrRow): string {
  return r.c13Atoms ? r.c13Atoms.map((a) => r.numbers[r.atoms.indexOf(a)]).join(', ') : r.label;
}

/** The row's source chip: how many measured atoms back it, or ~ for a loose match. */
function chip(h: ShiftHit | null, wide: number): string {
  if (!h) return '';
  if (h.measured) {
    const where = h.measured.source.startsWith('PMC') ? `article ${h.measured.source}` : h.measured.source;
    return `<span class="nmr-src measured" title="${esc(`Measured for this structure (${where}${h.measured.solvent ? `, ${h.measured.solvent}` : ''})`)}">M</span>`;
  }
  // loose: a wide expected error, or no measured atom shares the surroundings
  const loose = h.spread > wide || h.n === 0;
  const pmv = h.spread.toFixed(wide > 1 ? 1 : 2);
  const tip = `Expected error ±${pmv} ppm. ` + (h.n
    ? `${h.n} measured atom${h.n === 1 ? '' : 's'} share${h.n === 1 ? 's' : ''} this atom's environment out to ${h.radius} bond${h.radius === 1 ? '' : 's'}.`
    : 'No measured atom has a matching environment.');
  return `<span class="nmr-src${loose ? ' loose' : ''}" title="${esc(tip)}">${loose ? '~' : h.n > 99 ? '99+' : h.n}</span>`;
}

export type Nucleus = '1H' | '13C' | XNucleus;

const pm = (h: ShiftHit, wide: number) => (h.measured ? '' : `<span class="muted">±${h.spread.toFixed(wide > 1 ? 1 : 2)}</span>`);

/** The list for one nucleus, highest shift first: shift, how many atoms, which atoms, source chip. */
export function nmrListHtml(rows: NmrRow[], nuc: Nucleus): string {
  if (nuc === '19F' || nuc === '31P') return xListHtml(rows, nuc);
  const c = nuc === '13C';
  const all = rows.map((r, k) => ({ r, k, h: c ? r.c13 : r.h1 })).filter((x) => x.h && (c || x.r.hCount));
  const left = c ? [] : [...new Set(all.filter((x) => x.r.exch).map((x) => `${trimEndChars(rows[x.k].label, '0123456789')}`))];
  const list = all.filter((x) => c || !x.r.exch).sort((a, b) => b.h!.value - a.h!.value);
  if (!list.length) return `<p class="muted small">No ${c ? 'carbons' : 'hydrogens'} to predict.${left.length ? ` ${left.join(', ')} shifts are not predicted.` : ''}</p>`;
  const tip = left.length ? ` <span class="info-icon" tabindex="0" role="img" aria-label="About ${left.join(', ')}" title="${esc(`${left.join(', ')} shifts are not predicted: they move with concentration, water and temperature, and the peak is often broad or not seen.`)}">i</span>` : '';
  const m = !c && list.some((x) => x.r.mult);
  const multCell = (r: NmrRow) => (m ? `<td class="nmr-mult">${esc(r.mult ?? '')}${r.j?.length && r.mult !== 'm' ? ` ${r.j.map((x) => x.toFixed(1)).join(', ')}` : ''}</td>` : '');
  const body = list.map(({ r, k, h }) => `<tr data-row="${k}"><td>${fixedText(h!.value, c ? 1 : 2)} ${pm(h!, c ? 3 : 0.3)}</td><td>${c ? (c13Atoms(r).length > 1 ? `${c13Atoms(r).length}C` : '') : `${r.hCount}H`}</td>${multCell(r)}<td>${esc(c ? c13Label(r) : r.label)}</td><td>${chip(h, c ? 3 : 0.3)}</td></tr>`).join('');
  return `<table class="nmr-table${m ? ' with-mult' : ''}"><thead><tr><th>δ (ppm)${tip}</th><th></th>${m ? '<th class="nmr-mult">Mult., <i>J</i> (Hz)</th>' : ''}<th>Atoms</th><th></th></tr></thead><tbody>${body}</tbody></table>`;
}

/** The 19F or 31P list: shift, how many atoms, which atoms, source chip. */
function xListHtml(rows: NmrRow[], nuc: XNucleus): string {
  const list = rows.map((r, k) => ({ r, k })).filter(({ r }) => r.xNuc === nuc && r.x).sort((a, b) => b.r.x!.value - a.r.x!.value);
  if (!list.length) return `<p class="muted small">No ${nuc === '19F' ? 'fluorine' : 'phosphorus'} shift could be predicted.</p>`;
  const body = list.map(({ r, k }) => `<tr data-row="${k}"><td>${fixedText(r.x!.value, 1)} ${pm(r.x!, 5)}</td><td>${r.atoms.length}${X_EL[nuc]}</td><td>${esc(r.label)}</td><td>${chip(r.x!, 5)}</td></tr>`).join('');
  return `<table class="nmr-table"><thead><tr><th>δ (ppm)</th><th></th><th>Atoms</th><th></th></tr></thead><tbody>${body}</tbody></table>`;
}

/** 19F and 31P shifts of a structure, highest first, by nucleus (only nuclei it has). */
function xShifts(rows: NmrRow[]): [XNucleus, { v: number; k: number }[]][] {
  return (['19F', '31P'] as const).map((n) => [n, [...rows.entries()].filter(([, r]) => r.xNuc === n && r.x).map(([k, r]) => ({ v: r.x!.value, k })).sort((a, b) => b.v - a.v)] as [XNucleus, { v: number; k: number }[]]).filter(([, l]) => l.length);
}

/** 1H signals highest first; equal shifts print once with their hydrogens added (and as m when their patterns differ). */
function mergedH(rows: NmrRow[]): { v: number; n: number; k: number[]; m: string }[] {
  const hs = [...rows.entries()].filter(([, r]) => r.h1 && r.hCount && !r.exch).map(([k, r]) => ({ v: r.h1!.value, n: r.hCount, k: [k], m: multSi(r) }));
  hs.sort((a, b) => b.v - a.v);
  const merged: typeof hs = [];
  for (const h of hs) {
    const last = merged[merged.length - 1];
    // (as printed: -0.004 and 0.004 both print 0.00, so they are one signal, not "-0.00" and "0.00")
    const shown = (x: number) => plainFixed(x, 2);
    if (last && shown(last.v) === shown(h.v)) { last.n += h.n; last.k.push(...h.k); if (last.m !== h.m) last.m = last.m || h.m ? 'm' : ''; } else merged.push({ ...h, k: [...h.k] });
  }
  return merged;
}

/** The peak report: the 1H and 13C lines as a journal prints them, each peak hoverable, at the spectrometer frequency chosen (the spectrum window's, 400 MHz until one is chosen). */
export function nmrReportHtml(rows: NmrRow[], solvent: string, mhz = nmrSpectrumMhz()): string {
  const sol = esc(solvent).replace(/(\d+)/g, '<sub>$1</sub>');
  const merged = mergedH(rows);
  const cs = [...rows.entries()].filter(([, r]) => r.c13).sort((a, b) => b[1].c13!.value - a[1].c13!.value);
  const h = merged.map((x) => `<span data-row="${x.k.join(',')}">${fixedText(x.v, 2)} (${x.m ? `${esc(x.m).replace(/J = /, '<i>J</i> = ')}, ` : ''}${x.n}H)</span>`).join(', ');
  const c = cs.map(([k, r]) => `<span data-row="${k}">${fixedText(r.c13!.value, 1)}</span>`).join(', ');
  const x = xShifts(rows).map(([n, l]) => `<p class="nmr-report"><sup>${n.slice(0, 2)}</sup>${n.slice(2)} NMR (${NUC_MHZ(n, mhz)} MHz, ${sol}) δ ${l.map((e) => `<span data-row="${e.k}">${fixedText(e.v, 1)}</span>`).join(', ')}.</p>`).join('');
  // (a nucleus with no signals is left out, as in siText)
  return `${h ? `<p class="nmr-report"><sup>1</sup>H NMR (${mhz} MHz, ${sol}) δ ${h}.</p>` : ''}${c ? `<p class="nmr-report"><sup>13</sup>C NMR (${NUC_MHZ('13C', mhz)} MHz, ${sol}) δ ${c}.</p>` : ''}${x}`;
}

const X_NUC_SUP: Record<XNucleus, string> = { '19F': '¹⁹F', '31P': '³¹P' };

/** The predicted spectra as an SI writes them (ACS style), highest shift first, at the spectrometer frequency chosen, as the Peak Report (copied, and kept in the library). A nucleus with no signals is left out; empty when none has any. */
export function siText(rows: NmrRow[], solvent: string, mhz = nmrSpectrumMhz()): string {
  const sol = solventLabel(solvent);
  const merged = mergedH(rows);
  const cs = rows.filter((r) => r.c13).map((r) => r.c13!.value).sort((a, b) => b - a);
  const c = NUC_MHZ('13C', mhz);
  const parts = [
    ...(merged.length ? [`¹H NMR (${mhz} MHz, ${sol}) δ ${merged.map((h) => `${plainFixed(h.v, 2)} (${h.m ? `${h.m}, ` : ''}${h.n}H)`).join(', ')}`] : []),
    ...(cs.length ? [`¹³C NMR (${c} MHz, ${sol}) δ ${cs.map((v) => plainFixed(v, 1)).join(', ')}`] : []),
    ...xShifts(rows).map(([n, l]) => `${X_NUC_SUP[n]} NMR (${NUC_MHZ(n, mhz)} MHz, ${sol}) δ ${l.map((e) => plainFixed(e.v, 1)).join(', ')}`),
  ];
  return parts.length ? `${parts.join('; ')}.` : '';
}

/** `map`: the drawing's atom of each molfile atom (below 0: none); `drawing`: which drawing they are in, as another tab's atoms have the same numbers (Doc.contentsKey); `owner`: what the pasted lists go with instead, for a structure drawn in a box over its document or sheet, a new drawing each time it is opened; `library`: the structure as the Compound Library keeps and finds it. */
interface Item { molblock: string; map: number[]; notes?: string[]; drawing?: object; owner?: object; library?: LibraryForms }

/** The drawing's atoms in a structure. */
const atomsOf = (item: Item): Set<number> => new Set(item.map.filter((id) => id >= 0));

const formsOf = (x: Item): LibraryForms => x.library ?? { molfile: x.molblock, engine: x.molblock, notes: [] };

/** Check Data for one structure: the pasted text, and the result per nucleus. */
/**
 * One nucleus's check: the measured list, how it matched, and the predicted rows it was matched
 * against (`pred`, with `rowIdx` their places in `basis`, the structure's rows at the time). The
 * rows can change after the check (CH2 protons split once the accurate gaps arrive, or the quality
 * changes), so the drawing uses `pred`, never the current rows by index (issue #546).
 */
export interface CheckEntry { list: MeasuredList; res: CheckResult; pred: PredictedRow[]; rowIdx: number[]; basis: readonly unknown[]; note?: string }

/** The measured list drawn against the prediction in the Spectrum window. */
export function measuredOverlay(r: CheckEntry, nuc: CheckNucleus, sf: number): MeasuredOverlay {
  const { list, res, pred } = r;
  // (a hydrogen that exchanges is not in the drawn spectrum: its measured peak is named, with no line to a place where nothing is)
  const undrawn = (row: number) => nuc === '1H' && !!(r.basis[r.rowIdx[row]] as { exch?: unknown } | undefined)?.exch;
  const named = (row: number) => (pred[row] && undrawn(row) ? `${pred[row].label}: ` : '');
  const links = res.rows.filter((m) => m.peak !== null && pred[m.row] && !undrawn(m.row)).map((m) => ({ m: list.peaks[m.peak!].value, p: pred[m.row].shift, sev: m.status === 'off' ? 'warn' as const : 'ok' as const }))
    .concat((res.second ?? []).map((x) => ({ m: list.peaks[x.peak].value, p: pred[x.row].shift, sev: 'ok' as const })));
  const marks = [
    ...res.extras.map((e) => {
      const solvent = e.maybe === 'Water' || e.maybe?.startsWith('Residual');
      return { ppm: list.peaks[e.peak].value, text: solvent ? (e.maybe === 'Water' ? 'water' : e.maybe!.replace('Residual ', '')) : e.maybe ? `${e.maybe}?` : `extra${nuc === '1H' ? ` ${e.n}H` : ''}`, sev: solvent ? 'info' as const : 'bad' as const };
    }),
    ...res.rows.filter((m) => m.status === 'off' && m.peak !== null).map((m) => ({ ppm: list.peaks[m.peak!].value, text: `${named(m.row)}Δ ${Math.abs(m.delta).toFixed(nuc === '1H' ? 2 : 1)}`, sev: 'warn' as const })),
    ...res.rows.filter((m) => m.pattern && m.status !== 'off' && m.peak !== null).map((m) => ({ ppm: list.peaks[m.peak!].value, text: `${named(m.row)}${list.peaks[m.peak!].mult} vs ${pred[m.row]?.mult ?? '?'}`, sev: 'info' as const })),
    ...res.rows.filter((m) => !m.pattern && m.status !== 'off' && m.peak !== null && pred[m.row] && undrawn(m.row)).map((m) => ({ ppm: list.peaks[m.peak!].value, text: pred[m.row].label, sev: 'info' as const })),
  ];
  return nuc === '1H'
    ? { spec: { sf, lines: measuredLines(list, sf, undefined, list.peaks.some((p) => p.n !== undefined) ? res.matched : undefined), groups: [] }, links, marks }
    : { sticks: list.peaks.map((p) => ({ shift: p.value, n: p.n ?? 1 })), links, marks };
}

interface CheckState {
  text: string;
  editing: boolean;
  results: Map<CheckNucleus, CheckEntry>;
  /** The list the results were made from (`text` holds changes to it while it is edited). */
  checked?: string;
  /** The solvent the prediction was for when the results were made. */
  solvent?: string;
  /** Counts the checks started, to know the last. */
  run?: number;
  /** The molfile the results were made for (an atom moved since: matched again). */
  mol?: string;
}

interface Shown {
  rows: NmrRow[]; /** doc atom id per graph atom */ ids: (number | null)[]; /** doc atom id pairs joined by a ring bond */ ring: Set<string>;
  /** For the spectrum: the graph, predicted 1H per atom, environment codes, list row per atom. */
  graph: NamerGraph; h1: number[]; codes: string[]; rowOf: number[];
  /** Simulated spectra by field and quality; pending: simulations running in the background. */
  specs: Map<string, PredictedSpectrum>; pending: Set<string>;
  /** The structure, and the molfile atom of each graph atom (for 3-D couplings). */
  molblock: string; heavy: number[];
  /** Vicinal couplings from 3-D conformers (Accurate), once asked for; empty when no model could be built. */
  pj?: Promise<ProtonJ[]>;
  /** The conformers (Accurate), once asked for; null when no model could be built. */
  model?: Promise<Model3d | null>;
  /** Diastereotopic CH2 gaps (ppm) by graph atom, once asked for: the networks' when they give them, else from conformers (Accurate). */
  gap?: Promise<Record<number, number>>;
  /** CH2 gaps (ppm) by graph atom from the shift networks, on every quality; empty when the networks give none. */
  netGap: Record<number, number>;
  /** The rows with each such CH2 as two rows, and the list row of each atom for them; set when the gaps are in. */
  baseRows: NmrRow[]; baseRowOf: number[]; splitRows?: NmrRow[]; splitRowOf?: number[];
  /** The solvent the rows were predicted for. */
  solvent: string;
}

export interface NmrHost {
  url: string;
  /** Set where prediction isn't offered (the browser and iPad versions): the section shows this
   *  note (HTML) instead, and none of the data is fetched. */
  unavailable?: string;
  /** The measured-shift store (whole structures); optional, predictions stand without it. */
  measuredUrl?: string;
  /** The shift networks; optional, the lookup stands alone without them. */
  netUrl?: string;
  /** Trees for the gap between diastereotopic CH2 protons (Accurate); optional. */
  splitUrl?: string;
  /** The 19F and 31P shift lookup; optional. */
  fpUrl?: string;
  graph(molblock: string): Promise<{ graph: NamerGraph | null }>;
  /** Low-energy conformers of a structure (molfile) for Accurate spectra; optional. */
  conformers?(molblock: string): Promise<Model3d>;
  /** The Knowledge Base tables the user imported (JSON), for naming extra peaks in Check Data. */
  importedTables?(): Promise<string | null>;
  redraw(): void;
  copy(text: string): Promise<void>;
  flash(text: string, ms?: number): void;
  /** Copies a PNG picture; optional. */
  copyPicture?(png: Promise<Uint8Array>): Promise<void>;
  /** Puts a PNG picture on the drawing; optional. */
  placePicture?(png: Uint8Array): void;
  /** Keeps peak reports with the structure in the Compound Library; optional. */
  saveSpectra?(mol: LibraryForms, entries: { kind: 'predicted' | 'measured'; text: string; solvent: string; quality?: string }[]): Promise<void>;
  /** The measured peak reports kept with the structure in the Compound Library, newest first (rejects, saying why, when the library couldn't be read); optional. */
  savedReports?(mol: LibraryForms): Promise<string[]>;
  /** Opens Settings ▸ NMR Prediction (the Spectrum window's gear); optional. */
  openSettings?(): void;
  /** Shows the Analysis panel (Check Data… in the Spectrum window); optional. */
  showPanel?(): void;
}

/** The NMR section of the Analysis panel and its markers on the drawing. */
export class NmrPanel {
  private table: Promise<ShiftTable> | null = null;
  private fp: Promise<ShiftTable | null> | null = null;
  private store: Promise<MeasuredStore | null> | null = null;
  private net: Promise<ShiftNet | null> | null = null;
  private splitTrees: Promise<Ch2SplitTrees | null> | null = null;
  private shown = new Map<number, Shown>();
  private items: (Item | null)[] = [];
  private marks = false;
  private hot: number[] = [];
  /** The row last hovered, and from where (the list, the panel's strip or the Spectrum window). */
  private hovered: { i: number; row: number | null; from: 'list' | 'strip' | 'window' } = { i: -1, row: null, from: 'list' };
  private seq = 0;
  private win: SpectrumWindow | null = null;
  /** Check Data by structure (molfile), kept while the program runs. */
  private checks = new Map<string, CheckState>();
  /** The place in `items` of the structure the Spectrum window shows; -1 when it is not among them. */
  private winItem = 0;
  /** That structure, to find it again when the list changes: its drawing, its molfile, and its atoms when the window was opened and as last found. */
  private winOf: { drawing: object | undefined; molblock: string; ids: Set<number> } | null = null;
  /** The latest fill of each structure (an older one still running is dropped when it ends). */
  private fillTok = new Map<number, number>();
  /** Network shifts by structure and solvent: the Analysis panel is rebuilt on every selection
   *  change, and the wide networks take up to a second or so for a large structure. */
  private netCache = new Map<string, { net: NetShift[] | null; blend: NetBlend } | null>();

  constructor(private host: NmrHost) {}

  /** The networks' shifts for a structure (cached), in the background worker or here without one. */
  private async netShifts(graph: NamerGraph, solvent: string): Promise<{ net: NetShift[] | null; blend: NetBlend } | null> {
    const url = this.host.netUrl;
    if (!url) return null;
    const key = solvent + '|' + JSON.stringify([graph.atoms.map((a) => [a.el, a.q, a.arom, a.h, a.cip ?? '']), graph.bonds.map((b) => [b.u, b.v, b.o, b.ez ?? ''])]);
    if (this.netCache.has(key)) {
      const hit = this.netCache.get(key)!;
      this.netCache.delete(key); this.netCache.set(key, hit); // most recently used last
      return hit;
    }
    const bg = netInBackground(url, graph, solvent)?.catch(() => null);
    let r: { net: NetShift[] | null; blend: NetBlend } | null;
    if (bg) r = await bg;
    else {
      const net = await this.loadNet();
      r = net ? { net: net.predict(graph, solvent), blend: net.blend } : null;
    }
    if (r?.net) {
      this.netCache.set(key, r);
      while (this.netCache.size > 64) this.netCache.delete(this.netCache.keys().next().value!);
    }
    return r;
  }

  private get open(): boolean { try { return localStorage.getItem('ci-nmr-open') === '1'; } catch { return false; } }
  private set open(v: boolean) { try { localStorage.setItem('ci-nmr-open', v ? '1' : '0'); } catch { /* not remembered */ } }
  get solvent(): string { try { return localStorage.getItem('ci-nmr-solvent') || 'CDCl3'; } catch { return 'CDCl3'; } }
  set solvent(v: string) { try { localStorage.setItem('ci-nmr-solvent', v); } catch { /* not remembered */ } }
  /** Which nucleus the list shows. */
  get nuc(): Nucleus { try { const n = localStorage.getItem('ci-nmr-nuc'); return n === '13C' || n === '19F' || n === '31P' ? n : '1H'; } catch { return '1H'; } }
  set nuc(v: Nucleus) { try { localStorage.setItem('ci-nmr-nuc', v); } catch { /* not remembered */ } }
  /** The peak report (journal lines) instead of the list. */
  get report(): boolean { try { return localStorage.getItem('ci-nmr-view') === 'report'; } catch { return false; } }
  set report(v: boolean) { try { localStorage.setItem('ci-nmr-view', v ? 'report' : 'list'); } catch { /* not remembered */ } }

  private load(): Promise<ShiftTable> {
    this.table ??= fetch(this.host.url).then((r) => {
      if (!r.ok) throw new Error(`The NMR data did not load (${r.status}).`);
      return r.arrayBuffer();
    }).then((b) => new ShiftTable(b)).catch((e) => { this.table = null; throw e; });
    return this.table;
  }

  private loadFp(): Promise<ShiftTable | null> {
    const url = this.host.fpUrl;
    if (!url) return Promise.resolve(null);
    this.fp ??= fetch(url).then((r) => (r.ok ? r.arrayBuffer() : null)).then((b) => (b ? new ShiftTable(b) : null)).catch(() => null);
    return this.fp;
  }

  private loadStore(): Promise<MeasuredStore | null> {
    const url = this.host.measuredUrl;
    if (!url) return Promise.resolve(null);
    this.store ??= fetch(url).then((r) => (r.ok ? r.arrayBuffer() : null)).then((b) => (b ? new MeasuredStore(b) : null)).catch(() => null);
    return this.store;
  }

  private loadNet(): Promise<ShiftNet | null> {
    const url = this.host.netUrl;
    if (!url) return Promise.resolve(null);
    this.net ??= fetch(url).then((r) => (r.ok ? r.arrayBuffer() : null)).then((b) => (b ? new ShiftNet(b) : null)).catch(() => null);
    return this.net;
  }

  /** Predicts again for each section whose prediction is on screen: the open ones, and the Spectrum window's, its section open or not. */
  private fillShown(panel: HTMLElement): void {
    for (const el of panel.querySelectorAll<HTMLDetailsElement>('details.nmr:not(.nmr-off)')) if (el.open || this.inWindow(Number(el.dataset.item))) void this.fill(Number(el.dataset.item), el, this.seq);
  }

  /** Finds the Spectrum window's structure in a new list: the one with most of the atoms it had when the window was opened, on a tie
   *  the same molfile, then the same place. (Not by atoms it gained since: another compound's, joined to it for a while, would then pass
   *  for it.) With none it shows no spectrum and says why, never another compound's; selected again, or brought back by Undo, the
   *  structure is shown again. */
  private followWindow(items: (Item | null)[]): void {
    const w = this.winOf;
    let at = -1, best = 0;
    if (w) items.forEach((item, k) => {
      if (!item || item.drawing !== w.drawing) return;
      const common = [...atomsOf(item)].filter((id) => w.ids.has(id)).length;
      // (a structure with no atom of the drawing is known by its molfile alone)
      if (!common && (w.ids.size || item.molblock !== w.molblock)) return;
      const score = 4 * common + (item.molblock === w.molblock ? 2 : 0) + (k === this.winItem ? 1 : 0);
      if (score > best) { best = score; at = k; }
    });
    this.winItem = at;
    if (at < 0) { this.stopCheckWait(); this.win!.refresh(); return; }
    w!.molblock = items[at]!.molblock;
  }

  /** Whether structure i is the one the Spectrum window, now open, shows. */
  private inWindow(i: number): boolean { return !!this.win?.visible && this.winItem === i; }

  /** Adds an NMR section to each structure's block in the panel (after the panel is rebuilt). `none`: nothing is selected, so an empty list is no new one on its way. */
  attach(panel: HTMLElement, items: (Item | null)[], none = false): void {
    this.items = items;
    this.shown.clear();
    // (the Spectrum window lets go of the last selection's spectrum, so it can't be shown or exported
    // as this one's: it shows this one's once its prediction is made)
    this.win?.refresh();
    this.hot = [];
    this.hovered = { i: -1, row: null, from: 'list' };
    const seq = ++this.seq;
    // (the window goes on with its own structure, wherever it now is in the list; an empty list is a new one on its way, unless nothing is selected)
    if (this.win?.visible && (items.length || none)) this.followWindow(items);
    const frags = [...panel.querySelectorAll<HTMLElement>(':scope > .frag')];
    if (this.host.unavailable) {
      const note = this.host.unavailable;
      items.forEach((item, i) => {
        const frag = frags[i];
        if (!item || !frag) return;
        const d = document.createElement('details');
        d.className = 'nmr nmr-off';
        d.open = nmrAutoPredict() && this.open;
        d.innerHTML = `<summary>NMR (predicted)</summary><div class="nmr-body"><p class="muted small">${note}</p></div>`;
        d.addEventListener('toggle', () => { this.open = d.open; });
        frag.insertBefore(d, [...frag.querySelectorAll(':scope > .an-buttons')].pop() ?? null);
      });
      return;
    }
    items.forEach((item, i) => {
      const frag = frags[i];
      if (!item || !frag) return;
      const d = document.createElement('details');
      d.className = 'nmr';
      d.dataset.item = String(i);
      d.open = nmrAutoPredict() && this.open;
      d.innerHTML = `<summary>NMR (predicted) <span class="info-icon" tabindex="0" role="img" title="Predicted by neural networks trained on measured shifts, blended with shifts of atoms in the same environment (NMRShiftDB2 and CC BY journal data). ± is the expected error. The chip counts measured atoms with a matching environment; ~ marks a less certain prediction; M marks this structure's own measured shift. Marker numbers on the drawing match the Atoms column." aria-label="About predicted NMR">i</span>
        <span class="nmr-nuc" role="group" aria-label="Nucleus"${this.report ? ' hidden' : ''}>${(['1H', '13C', '19F', '31P'] as const).map((n) => `<button type="button" data-nuc="${n}" aria-pressed="${n === this.nuc}"${n === '19F' || n === '31P' ? ' hidden' : ''}><sup>${n.slice(0, -1)}</sup>${n.slice(-1)}</button>`).join('')}</span>
        <select class="nmr-solvent" title="Solvent">${NMR_SOLVENTS.map((s) => `<option value="${s}"${s === this.solvent ? ' selected' : ''}>${solventLabel(s)}</option>`).join('')}</select></summary>
        <div class="nmr-body"><p class="muted small">Loading…</p></div>
        <div class="an-buttons"><button type="button" class="nmr-check" aria-pressed="false" title="Compare a measured peak list (pasted in SI format) with the prediction">Check Data</button><button type="button" class="nmr-copy" title="Copy the predicted ¹H and ¹³C data in SI format">Copy as SI Text</button><button type="button" class="nmr-view" aria-pressed="${this.report}" title="Show the predicted ¹H and ¹³C data in journal format">Peak Report</button><button type="button" class="nmr-marks" aria-pressed="${this.marks}" title="Show the predictions on the drawing">Show on Drawing</button>${this.host.saveSpectra ? '<button type="button" class="nmr-save" title="Keep the predicted peak report, and a pasted measured one, with this compound in the Compound Library">Save to Library</button>' : ''}<select class="nmr-mode" title="What Show on Drawing shows: shifts by each atom, atom numbers matching the list, or confidence dots (green: small expected error; amber: larger; red: large, or no similar measured atoms)">${(['shifts', 'numbers', 'confidence'] as const).map((m) => `<option value="${m}"${m === this.mode ? ' selected' : ''}>${{ shifts: 'Shifts', numbers: 'Atom Numbers', confidence: 'Confidence' }[m]}</option>`).join('')}</select></div>`;
      upgradeInfoIcons(d);
      const buttons = [...frag.querySelectorAll(':scope > .an-buttons')].pop();
      frag.insertBefore(d, buttons ?? null);
      // (a section opened here is filled below: the toggle event this queues is not a second reason to fill it)
      let initial = d.open;
      d.addEventListener('toggle', () => {
        this.open = d.open;
        if (initial) { initial = false; if (d.open) return; }
        if (d.open) void this.fill(i, d, seq); else if (this.marks) this.host.redraw();
      });
      d.querySelector('select')!.addEventListener('click', (e) => e.stopPropagation());
      d.querySelector('select')!.addEventListener('change', (e) => {
        this.solvent = (e.target as HTMLSelectElement).value;
        for (const s of panel.querySelectorAll<HTMLSelectElement>('.nmr-solvent')) s.value = this.solvent;
        this.fillShown(panel);
        // (nothing of the solvent before to copy while the new prediction is made)
        this.win?.refresh();
      });
      for (const b of d.querySelectorAll<HTMLButtonElement>('.nmr-nuc button')) b.addEventListener('click', (e) => {
        e.preventDefault(); e.stopPropagation();
        this.nuc = b.dataset.nuc as Nucleus;
        this.restyle(panel);
      });
      d.querySelector('.nmr-view')!.addEventListener('click', () => { this.report = !this.report; this.restyle(panel); });
      d.querySelector('.nmr-check')!.addEventListener('click', () => {
        const st = this.checkState(i, true)!;
        if (!d.open) d.open = true;
        if (st.editing) { this.closeEditor(i, d); return; }
        st.editing = true;
        this.render(i, d);
        d.querySelector<HTMLTextAreaElement>('.ck-box textarea')?.focus();
      });
      d.querySelector('.nmr-copy')!.addEventListener('click', () => {
        const s = this.shown.get(i);
        if (!s) return;
        // (the solvent the rows are for: one just chosen may still be being predicted)
        const text = siText(s.rows, s.solvent);
        if (!text) { this.host.flash('No predicted signals to copy.'); return; }
        this.host.copy(text).then(() => this.host.flash('Copied the predicted NMR lines.'), () => this.host.flash('Copying was refused by the system.'));
      });
      d.querySelector('.nmr-save')?.addEventListener('click', () => void this.save(i));
      d.querySelector('.nmr-mode')!.addEventListener('change', (e) => {
        this.mode = (e.target as HTMLSelectElement).value as DrawMode;
        for (const m of panel.querySelectorAll<HTMLSelectElement>('.nmr-mode')) m.value = this.mode;
        if (!this.marks) { this.marks = true; for (const b of panel.querySelectorAll('.nmr-marks')) b.setAttribute('aria-pressed', 'true'); }
        this.host.redraw();
      });
      d.querySelector('.nmr-marks')!.addEventListener('click', () => {
        this.marks = !this.marks;
        for (const b of panel.querySelectorAll('.nmr-marks')) b.setAttribute('aria-pressed', String(this.marks));
        this.host.redraw();
      });
      const nb = d.querySelector<HTMLElement>('.nmr-body')!;
      nb.addEventListener('pointerover', (e) => {
        if ((e.target as HTMLElement).closest('.nmr-strip')) return;
        const el = (e.target as HTMLElement).closest<HTMLElement>('[data-row]');
        const s = this.shown.get(i);
        this.hot = el && s ? el.dataset.row!.split(',').flatMap((k) => s.rows[Number(k)].atoms).map((a) => s.ids[a]).filter((x): x is number => x !== null) : [];
        this.host.redraw();
        const row = el ? Number(el.dataset.row!.split(',')[0]) : null;
        this.hovered = { i, row, from: 'list' };
        this.drawStrip(i, d, row);
        if (this.win?.visible && this.winItem === i) this.win.highlight(row);
      });
      nb.addEventListener('pointermove', (e) => {
        const strip = (e.target as HTMLElement).closest<HTMLElement>('.nmr-strip');
        if (!strip || (e.target as HTMLElement).closest('.nmr-popout')) return;
        const data = this.dataFor(i, nmrSpectrumMhz(), this.quality, this.specNuc(i));
        if (!data) return;
        const r = autoRange(data), b = strip.getBoundingClientRect();
        const ppm = r.hi - ((e.clientX - b.left) / b.width) * (r.hi - r.lo);
        this.hoverRow(i, rowAt(data, ppm, (r.hi - r.lo) / 60), 'strip');
      });
      nb.addEventListener('pointerleave', () => { this.hoverRow(i, null, 'list'); for (const tr of nb.querySelectorAll('.hot')) tr.classList.remove('hot'); });
      nb.addEventListener('input', (e) => {
        const ta = (e.target as HTMLElement).closest('textarea');
        if (!ta) return;
        const st = this.checkState(i, true)!;
        st.text = ta.value;
        const note = nb.querySelector('.ck-read');
        if (note) note.textContent = this.readNote(st);
      });
      nb.addEventListener('click', (e) => {
        const t = e.target as HTMLElement;
        if (t.closest('.ck-run')) { void this.runCheck(i, d); return; }
        if (t.closest('.ck-lib')) { void this.fromLibrary(i, d); return; }
        if (t.closest('.ck-cancel')) { this.closeEditor(i, d); return; }
        if (t.closest('.ck-edit')) { const st = this.checkState(i, false); if (st) st.editing = true; this.render(i, d); return; }
        if (t.closest('.ck-clear')) { this.checks.delete(itemKey(item)); this.render(i, d); if (this.win?.visible && this.winItem === i) this.win.refresh(); return; }
        if (!t.closest('.nmr-popout')) return;
        this.popOut(i, document.querySelector('#analysis-section')?.getBoundingClientRect() ?? null);
      });
      // (a structure shown in the Spectrum window is predicted again even with its section closed, as every edit makes the
      // sections again, closed by default: the window goes on showing it; with the window closed nothing is worked out)
      if (d.open || this.inWindow(i)) void this.fill(i, d, seq);
    });
    if (this.marks) this.host.redraw();
  }

  private async fill(i: number, d: HTMLDetailsElement, seq: number): Promise<void> {
    const item = this.items[i];
    const body = d.querySelector<HTMLElement>('.nmr-body')!;
    if (!item) return;
    // a newer fill of the same structure (the solvent changed meanwhile) wins
    const tok = (this.fillTok.get(i) ?? 0) + 1;
    this.fillTok.set(i, tok);
    const stale = () => seq !== this.seq || this.fillTok.get(i) !== tok;
    try {
      const [table, store, { graph }] = await Promise.all([this.load(), this.loadStore(), this.host.graph(item.molblock)]);
      if (stale()) return;
      const heavy = molfileHeavyAtoms(item.molblock);
      if (!graph || graph.atoms.length !== heavy.length) { body.innerHTML = '<p class="muted small">No prediction for this structure.</p>'; return; }
      if (stale()) return;
      const solvent = this.solvent;
      const shifts = table.predictAll(graph, solvent);
      const r = await this.netShifts(graph, solvent);
      if (stale()) return;
      if (r?.net) blendNet(r.blend, graph, shifts, r.net);
      store?.apply(graph, shifts, solvent);
      const rows = nmrRows(graph, shifts);
      for (const r of rows) r.exch = exchangeRange(graph, r.atoms[0], solvent);
      if (rows.some((r) => r.xNuc)) {
        const fp = await this.loadFp();
        if (stale()) return;
        const all = envCodes(graph);
        for (const r of rows) if (r.xNuc) r.x = fp?.predict(r.xNuc, all[r.atoms[0]], solvent) ?? null;
      }
      const ids = heavy.map((k) => { const id = item.map[k]; return id !== undefined && id >= 0 ? id : null; });
      const ring = new Set<string>();
      for (const b of graph.bonds) {
        const u = ids[b.u], v = ids[b.v];
        if (b.ring && u !== null && v !== null) { ring.add(`${u},${v}`); ring.add(`${v},${u}`); }
      }
      // multiplicities from the predicted couplings (heteroatom H exchange, so broad singlets)
      const codes = envCodes(graph).map((c) => c[c.length - 1]);
      const h1 = graph.atoms.map(() => NaN);
      const rowOf = graph.atoms.map(() => -1);
      rows.forEach((r, k) => { for (const a of r.atoms) { rowOf[a] = k; if (r.h1 && r.hCount) h1[a] = r.h1.value; } });
      for (const gr of protonGroups(graph, h1, codes)) {
        const r = rows[rowOf[gr.atoms[0]]];
        if (!r) continue;
        if (graph.atoms[gr.atoms[0]].el === 'C') { r.mult = gr.mult; r.j = gr.j; } else { r.mult = 'br s'; r.j = []; }
      }
      for (const r of rows) if (r.exch) for (const a of r.atoms) h1[a] = NaN;
      const netGap = predictedGaps(graph, shifts, h1);
      this.shown.set(i, { rows, ids, ring, graph, h1, codes, rowOf, specs: new Map(), pending: new Set(), molblock: item.molblock, heavy, baseRows: rows, baseRowOf: rowOf, netGap, solvent });
      this.render(i, d);
      // a measured list checked before was compared with the last prediction (another solvent, say): check it again against this one
      const ck = this.checkState(i, false);
      if (ck?.results.size && !ck.editing && (ck.solvent !== solvent || ck.mol !== item.molblock)) void this.runCheck(i, d, true);
      if (this.win?.visible && this.winItem === i) this.win.refresh();
      if (this.marks) this.host.redraw();
    } catch (e) {
      if (stale()) return;
      body.innerHTML = `<p class="warn small">${esc(e instanceof Error ? e.message : String(e))}</p>`;
      // (the window lets go of a spectrum made for another solvent)
      if (this.win?.visible && this.winItem === i) this.win.refresh();
    }
  }

  /** Shows the list or the peak report for one structure from its predicted rows. */
  private render(i: number, d: HTMLElement): void {
    const s = this.shown.get(i);
    if (!s) return;
    this.useRows(i, s);
    // (the list is made again, without its marks: the next hover of the same peak marks it again)
    if (this.hovered.i === i) this.hovered = { i: -1, row: null, from: 'list' };
    const body = d.querySelector<HTMLElement>('.nmr-body')!;
    if (!s.rows.length) { body.innerHTML = '<p class="muted small">No carbons or hydrogens to predict.</p>'; return; }
    body.innerHTML = `<div class="nmr-strip" data-item="${i}"><button type="button" class="nmr-popout" title="Open the spectrum in a window (zoom, labels, field, Copy as Picture)" aria-label="Open the spectrum in a window">⤢</button></div>`
      + this.checkHtml(i)
      + (this.report ? nmrReportHtml(s.rows, s.solvent) : nmrListHtml(s.rows, this.nucOf(i)));
    upgradeInfoIcons(body);
    // 19F and 31P buttons only for structures with F or P; the button shown pressed is the list shown
    const shownNuc = this.nucOf(i);
    for (const b of d.querySelectorAll<HTMLButtonElement>('.nmr-nuc button')) {
      const n = b.dataset.nuc as Nucleus;
      if (n === '19F' || n === '31P') b.hidden = !s.rows.some((r) => r.xNuc === n);
      b.setAttribute('aria-pressed', String(n === shownNuc));
    }
    this.drawStrip(i, d, null);
  }

  /** Check Data state for a structure (made when asked). */
  private checkState(i: number, make: boolean): CheckState | null {
    const item = this.items[i];
    if (!item || (!make && !this.checks.size)) return null;
    const key = itemKey(item);
    let st = this.checks.get(key) ?? null;
    if (!st && make) this.checks.set(key, (st = { text: '', editing: false, results: new Map() }));
    return st;
  }

  /** The paste box, or the findings for the nucleus shown (both in the peak report). */
  private checkHtml(i: number): string {
    const st = this.checkState(i, false);
    const btn = document.querySelector<HTMLElement>(`details.nmr[data-item="${i}"] .nmr-check`);
    btn?.setAttribute('aria-pressed', String(!!st && (st.editing || st.results.size > 0)));
    if (!st) return '';
    if (st.editing) {
      return `<div class="ck-box"><textarea spellcheck="false" aria-label="Measured peak list" placeholder="Paste a peak list in SI format: 1H NMR (400 MHz, CDCl3) δ 7.30 (d, J = 8.7 Hz, 2H), …">${esc(st.text)}</textarea>`
        + `<div class="ck-row"><span class="ck-read">${esc(this.readNote(st))}</span><span class="sp">${this.host.savedReports ? '<button type="button" class="ck-lib" title="Load the measured peak report saved with this compound in the Compound Library">From Library</button>' : ''}<button type="button" class="ck-run primary">Check</button><button type="button" class="ck-cancel">Cancel</button></span></div></div>`;
    }
    // the nucleus this structure's list shows (1H for a structure without the 19F or 31P chosen
    // for another one), not the one last chosen
    const shownNuc = this.nucOf(i);
    const nucs: CheckNucleus[] = this.report ? ['1H', '13C'] : isCheckNuc(shownNuc) ? [shownNuc] : [];
    const sev = { ok: 'ck-ok', warn: 'ck-warn', bad: 'ck-bad', info: 'ck-info' } as const;
    let html = '', first = true;
    for (const n of nucs) {
      const r = st.results.get(n);
      if (!r) continue;
      for (const f of [...(r.note ? [{ severity: 'info' as const, text: r.note }] : []), ...r.res.findings]) {
        const row = 'row' in f && f.row !== undefined && r.basis === this.shown.get(i)?.rows ? ` data-row="${r.rowIdx[f.row]}"` : '';
        const tools = first ? '<span class="ck-tools"><button type="button" class="ck-edit" title="Change the peak list">Edit</button><button type="button" class="ck-clear" aria-label="Clear the comparison" title="Clear the check">×</button></span>' : '';
        html += `<li${row}><span class="ck-dot ${sev[f.severity]}"></span><span>${nucs.length > 1 && f === r.res.findings[0] ? `<sup>${n.slice(0, -1)}</sup>${n.slice(-1)}: ` : ''}${esc(f.text)}</span>${tools}</li>`;
        first = false;
      }
    }
    if (!html) return `<ul class="ck-list"><li><span class="ck-dot ck-info"></span><span>No ${nucLabel(shownNuc)} list was in the pasted text.</span><span class="ck-tools"><button type="button" class="ck-edit">Edit</button><button type="button" class="ck-clear" aria-label="Clear the comparison" title="Clear the check">×</button></span></li></ul>`;
    return `<ul class="ck-list">${html}</ul>`;
  }

  /** Saves the predicted peak report (and the pasted measured one, if any) with the compound in the library. */
  private async save(i: number): Promise<void> {
    const item = this.items[i], s = this.shown.get(i);
    if (!item || !this.host.saveSpectra) return;
    if (!s) { this.host.flash('Open the NMR section to predict the spectrum first.'); return; }
    const q = this.quality;
    // (the solvent the rows are for, as Copy as SI Text)
    const text = siText(s.rows, s.solvent);
    const entries: { kind: 'predicted' | 'measured'; text: string; solvent: string; quality?: string }[] = text
      ? [{ kind: 'predicted', text, solvent: s.solvent, quality: q[0].toUpperCase() + q.slice(1) }] : [];
    const st = this.checkState(i, false);
    if (st?.text.trim()) entries.push({ kind: 'measured', text: st.text.trim(), solvent: parsePeakLists(st.text).find((l) => l.solvent)?.solvent ?? '' });
    if (!entries.length) { this.host.flash('No predicted signals to save.'); return; }
    await this.host.saveSpectra(formsOf(item), entries);
  }

  /** Fills the paste box with the newest measured report saved with this compound. */
  private async fromLibrary(i: number, d: HTMLElement): Promise<void> {
    const item = this.items[i];
    if (!item || !this.host.savedReports) return;
    const st = this.checkState(i, true)!, typed = st.text, key = itemKey(item);
    let text: string | undefined;
    try { [text] = await this.host.savedReports(formsOf(item)); } catch (e) { this.host.flash(e instanceof Error ? e.message : String(e), 9000); return; }
    if (!text) { this.host.flash('No measured peak report is saved with this compound. Paste one, then use Save to Library.'); return; }
    // (another structure may have been picked meanwhile, or this one's list let go of or typed on: the report is this one's alone)
    if (this.checks.get(key) !== st || st.text !== typed || !st.editing) return;
    st.text = text;
    const now = this.items.findIndex((x) => !!x && itemKey(x) === key);
    const box = now === i && d.isConnected ? d : document.querySelector<HTMLElement>(`details.nmr[data-item="${now}"]`);
    const ta = box?.querySelector<HTMLTextAreaElement>('.ck-box textarea');
    if (ta) ta.value = text;
    const note = box?.querySelector('.ck-read');
    if (note) note.textContent = this.readNote(st);
  }

  /** What the paste box has: the lists read from the text. */
  private readNote(st: CheckState): string { return peakReadNote(st.text); }

  /** Closes the paste box and lets go of what was changed in it. A comparison made before is shown again, and made again, as the prediction can have changed meanwhile (another solvent). */
  private closeEditor(i: number, d: HTMLElement): void {
    const st = this.checkState(i, false), item = this.items[i];
    if (st) {
      st.editing = false;
      st.text = st.checked ?? st.text;
      if (!st.results.size && item) this.checks.delete(itemKey(item));
    }
    this.render(i, d);
    if (st?.results.size) void this.runCheck(i, d, true);
  }

  /**
   * Reads the pasted lists and compares each with the prediction.
   * @param again the list was checked before and the prediction changed (the solvent, or a CH2's two protons told apart): the same view stays, no word about an empty list
   */
  private async runCheck(i: number, d: HTMLElement, again = false): Promise<void> {
    const st = this.checkState(i, true)!, s = this.shown.get(i), was = st.checked;
    const ta = d.querySelector<HTMLTextAreaElement>('.ck-box textarea');
    if (ta) st.text = ta.value;
    if (!s) return;
    // (the paste box is open: what is in it is checked when Check is pressed or the box closed)
    if (again && st.editing) return;
    const text = st.text, { lists, leftOut, leftOutOf } = parsePeakReport(text);
    if (!lists.length) { if (!again) this.host.flash(leftOut.length ? `No peaks found. ${leftOut.join(' ')}` : 'No peaks found. Paste a list such as ¹H NMR (400 MHz, CDCl₃) δ 7.26 (s, 1H).'); return; }
    // (the last check started is the one that counts, whichever is ready first)
    const run = st.run = (st.run ?? 0) + 1;
    const made = new Map<CheckNucleus, CheckEntry>();
    const imported = await importedForCheck(this.host.importedTables?.bind(this.host));
    for (const list of lists) {
      if (made.has(list.nuc)) continue;
      const basis = s.rows;
      const solvent = list.solvent ?? s.solvent;
      const known = await knownPeaks(solvent, list.nuc, imported.json);
      const { res, pred, rowIdx } = checkMeasured(s, list, list.water ? 'H2O/D2O' : solvent, known);
      if (imported.note) res.findings.push({ severity: 'info', text: imported.note });
      const note = solventNote(list.solvent, s.solvent);
      made.set(list.nuc, { list, res, pred, rowIdx, basis, note });
    }
    // (what another list of the report left out, where that one had no peak to show it with)
    leftOut.forEach((note, k) => made.values().next().value?.res.findings.push({ severity: 'info', text: `${leftOutOf?.[k] === '1H' ? '¹H' : '¹³C'} list: ${note}` }));
    if (st.run !== run) return;
    // (Check was pressed, and the prediction or the list typed changed while it was compared: compared as they are now)
    const now = this.shown.get(i);
    if (!again && now && (now !== s || st.text !== text) && this.checkState(i, false) === st) return this.runCheck(i, d);
    // (a newer prediction of this structure came meanwhile: its own check follows)
    // (or the paste box was opened: it stays open, with what is typed in it; and a list checked since stays)
    if (again && (this.shown.get(i) !== s || st.editing || st.checked !== was)) return;
    st.results = made;
    st.checked = text;
    st.solvent = s.solvent;
    st.mol = s.molblock;
    st.editing = false;
    if (!again && !this.report && !st.results.has(this.nucOf(i) as CheckNucleus)) { this.nuc = st.results.keys().next().value!; this.restyle(d.closest<HTMLElement>('.frag')?.parentElement ?? document.body); }
    else this.render(i, d);
    if (this.win?.visible && this.winItem === i) this.win.refresh();
  }

  /** The measured list drawn against the prediction in the Spectrum window. */
  private overlayFor(i: number, nuc: Nucleus, sf: number): MeasuredOverlay | undefined {
    if (!isCheckNuc(nuc)) return undefined;
    const r = this.checkState(i, false)?.results.get(nuc);
    return r ? measuredOverlay(r, nuc, sf) : undefined;
  }

  /** Which nucleus the spectrum shows: the list's, or 1H beside the peak report. */
  private specNuc(i: number): Nucleus { return this.report ? '1H' : this.nucOf(i); }
  /** The nucleus the list of structure i shows: 19F or 31P only for a structure that has them. */
  private nucOf(i: number): Nucleus { const n = this.nuc; return n === '1H' || n === '13C' || this.shown.get(i)?.rows.some((r) => r.xNuc === n) ? n : '1H'; }

  /** The spectrum data for one structure (simulated once per field and quality). */
  private dataFor(i: number, sf: number, quality: NmrQuality, nuc: Nucleus): SpectrumData | null {
    const s = this.shown.get(i);
    if (!s) return null;
    this.useRows(i, s);
    const rowLabels = s.rows.map((r) => r.label);
    if (nuc === '13C') return { nuc, sticks: s.rows.flatMap((r, k) => (r.c13 ? [{ shift: r.c13.value, n: c13Atoms(r).length, row: k }] : [])), measured: this.overlayFor(i, nuc, sf), rowLabels: s.rows.map(c13Label) };
    if (nuc === '19F' || nuc === '31P') return { nuc, sticks: s.rows.flatMap((r, k) => (r.xNuc === nuc && r.x ? [{ shift: r.x.value, n: r.atoms.length, row: k }] : [])), rowLabels };
    const key = `${sf}|${quality}`;
    let spec = s.specs.get(key);
    if (!spec) {
      const job = quality === 'fast' || s.pending.has(key) ? null : quality === 'accurate' && this.host.conformers
        ? Promise.all([this.couplings3d(s), this.gaps(s)]).then(([pj, gap]) => spectrumInBackground(s.graph, s.h1, s.codes, sf, quality, pj, gap) ?? predictSpectrum(s.graph, s.h1, s.codes, sf, quality, undefined, pj, gap))
        : spectrumInBackground(s.graph, s.h1, s.codes, sf, quality, undefined, s.netGap);
      if (job) {
        // first-order lines straight away; the exact spectrum replaces them when it is ready
        s.pending.add(key);
        job.then((sp) => { s.specs.set(key, sp); s.pending.delete(key); this.specReady(i, s); }, () => { s.specs.set(key, predictSpectrum(s.graph, s.h1, s.codes, sf, 'fast', undefined, undefined, s.netGap)); s.pending.delete(key); this.specReady(i, s); });
      }
      if (s.pending.has(key)) {
        // (made once and kept: this runs on every pointer move over the list or the strip)
        const fast = `${sf}|fast`;
        spec = s.specs.get(fast);
        if (!spec) { spec = predictSpectrum(s.graph, s.h1, s.codes, sf, 'fast', undefined, undefined, s.netGap); s.specs.set(fast, spec); }
      }
      else { spec = predictSpectrum(s.graph, s.h1, s.codes, sf, quality, undefined, undefined, s.netGap); s.specs.set(key, spec); }
      if (quality === 'fast') s.specs.set(key, spec);
    }
    return { nuc, spec, groupRows: groupRows(spec, s.rows, s.rowOf), measured: this.overlayFor(i, nuc, sf), rowLabels };
  }

  /** Vicinal couplings from the structure's conformers (built once); none when no model can be built. */
  private couplings3d(s: Shown): Promise<ProtonJ[]> {
    s.pj ??= this.model3d(s).then((m) => (m ? graphCouplings3d(m, s.heavy, s.graph.atoms.map((a) => a.h)) : [])).catch(() => []);
    return s.pj;
  }

  /** The structure's conformers with their populations (built once); null when no model can be built. */
  private model3d(s: Shown): Promise<Model3d | null> {
    s.model ??= this.host.conformers!(s.molblock).then((m) => ({ ...m, conformers: withPopulations(m.conformers) }), () => null);
    return s.model;
  }

  private loadSplit(): Promise<Ch2SplitTrees | null> {
    const url = this.host.splitUrl;
    if (!url) return Promise.resolve(null);
    this.splitTrees ??= fetch(url).then((r) => (r.ok ? r.json() as Promise<Ch2SplitTrees> : null)).catch(() => null);
    return this.splitTrees;
  }

  /** Predicted gaps between the two protons of each diastereotopic CH2, by graph atom (once). */
  private gaps(s: Shown): Promise<Record<number, number>> {
    if (Object.keys(s.netGap).length) s.gap ??= Promise.resolve(s.netGap);
    s.gap ??= Promise.all([this.model3d(s), this.loadSplit()]).then(([m, trees]) => {
      const out: Record<number, number> = {};
      if (!m || !trees) return out;
      const byModel = ch2Splits(m, trees);
      s.heavy.forEach((ma, ga) => { const d = byModel.get(ma); if (d !== undefined && d >= MIN_GAP && s.graph.atoms[ga].h === 2) out[ga] = d; });
      // (the trees read one arrangement of the molecule and would show a gap for a CH2 whose two hydrogens a symmetry
      //  changes over, such as a phosphate diester's: the same test the networks' gaps go through)
      return diastereotopicGaps(s.graph, out);
    }).catch(() => ({}));
    return s.gap;
  }

  /** The rows for the quality setting: each diastereotopic CH2 as two rows once its gap is predicted (on every quality when the networks give gaps, else on Accurate). */
  private useRows(i: number, s: Shown): void {
    const gapped = Object.keys(s.netGap).length > 0 || (this.quality === 'accurate' && !!this.host.conformers && !!this.host.splitUrl);
    if (gapped && !s.gap) {
      void this.gaps(s).then((gap) => {
        if (this.shown.get(i) !== s || !Object.keys(gap).length) return;
        s.splitRows = splitRows(s.baseRows, gap, s.graph);
        s.splitRowOf = s.graph.atoms.map(() => -1);
        s.splitRows.forEach((r, k) => { for (const a of r.atoms) if (s.splitRowOf![a] < 0) s.splitRowOf![a] = k; });
        const d = document.querySelector<HTMLElement>(`details.nmr[data-item="${i}"]`);
        if (d && (this.quality === 'accurate' || Object.keys(s.netGap).length)) {
          this.render(i, d);
          // Check Data matched the old rows: match again (not while its list is being changed in the paste box)
          const ck = this.checkState(i, false);
          if (ck?.results.size && !ck.editing && d instanceof HTMLDetailsElement) void this.runCheck(i, d, true);
        }
        if (this.win?.visible && this.winItem === i) this.win.refresh();
        if (this.marks) this.host.redraw();
      });
    }
    const split = gapped && s.splitRows;
    s.rows = split ? s.splitRows! : s.baseRows;
    s.rowOf = split ? s.splitRowOf! : s.baseRowOf;
  }

  /** A background simulation finished: redraw the strip and the window if they still show it. */
  private specReady(i: number, s: Shown): void {
    if (this.shown.get(i) !== s) return;
    const d = document.querySelector<HTMLElement>(`details.nmr[data-item="${i}"]`);
    if (d) this.drawStrip(i, d, null);
    if (this.win?.visible && this.winItem === i) this.win.refresh();
  }

  /** Draws the panel's small spectrum (panel width, at the spectrum window's frequency). */
  private drawStrip(i: number, d: HTMLElement, hotRow: number | null): void {
    // (a closed section shows none, and has no width to draw it to: opening it fills it again)
    if (d instanceof HTMLDetailsElement && !d.open) return;
    const box = d.querySelector<HTMLElement>('.nmr-strip');
    const data = this.dataFor(i, nmrSpectrumMhz(), this.quality, this.specNuc(i));
    if (!box || !data) return;
    const w = Math.max(160, Math.round(box.clientWidth || d.clientWidth || 260)), r = autoRange(data);
    box.querySelector('svg')?.remove();
    box.insertAdjacentHTML('afterbegin', spectrumSvg(data, { w, h: 86, hi: r.hi, lo: r.lo, labels: false, hotRow }));
  }

  /** Quality of the 1H simulation (shared with the Spectrum window). */
  private get quality(): NmrQuality { return nmrQuality(); }

  /** Shows a quality setting changed elsewhere (Settings ▸ Preferences). */
  /** The NMR sections now in the Analysis panel (none in the browser and iPad versions). */
  private sections(): HTMLDetailsElement[] {
    return [...document.querySelectorAll<HTMLDetailsElement>('details.nmr:not(.nmr-off)')];
  }

  /** For the ribbon: what one of the NMR commands does to the first structure's section. False when there is none yet. */
  ribbon(act: 'predict' | 'window' | 'marks' | 'check' | '1H' | '13C' | { solvent: string }): boolean {
    const d = this.sections()[0];
    if (!d) return false;
    if (typeof act === 'object') {
      const sel = d.querySelector<HTMLSelectElement>('.nmr-solvent')!;
      sel.value = act.solvent;
      sel.dispatchEvent(new Event('change'));
    } else if (act === '1H' || act === '13C') {
      // (the peak report has both in it, and the spectrum beside it is ¹H: its list is shown again)
      this.report = false;
      d.querySelector<HTMLButtonElement>(`.nmr-nuc button[data-nuc="${act}"]`)?.click();
    } else if (act === 'marks') d.querySelector<HTMLButtonElement>('.nmr-marks')?.click();
    else if (act === 'check') d.querySelector<HTMLButtonElement>('.nmr-check')?.click();
    if (!d.open) d.open = true;
    d.scrollIntoView({ block: 'nearest' });
    if (act === 'window') this.popOut(Number(d.dataset.item), d.getBoundingClientRect());
    return true;
  }

  /** A solvent chosen with no NMR section yet (Chemistry ▸ NMR ▸ Solvent before a structure is
   *  picked): kept, and an open Spectrum window stops showing a prediction made for another solvent. */
  keepSolvent(v: string): void {
    this.solvent = v;
    this.win?.refresh();
  }

  /** A solvent chosen in the Spectrum window: as if chosen in the structure's NMR section. */
  private setSolvent(v: string): void {
    const sel = document.querySelector<HTMLSelectElement>(`details.nmr[data-item="${this.winItem}"] .nmr-solvent`);
    if (sel) { sel.value = v; sel.dispatchEvent(new Event('change')); }
    else this.keepSolvent(v);
  }

  /** Check Data… in the Spectrum window: the Analysis panel shown, and the paste box for a measured
   *  list open in the structure's NMR section (the panel may take a moment to draw it). */
  private openCheck(i: number, tries = 0, molblock = this.items[i]?.molblock): void {
    // one wait at a time: a second click starts again, and closing the window or another structure stops it
    if (!tries) { this.stopCheckWait(); this.host.showPanel?.(); }
    this.checkWait = 0;
    // (the window's structure is no longer selected: no section of it is on its way)
    if (i < 0) { this.host.flash('Select a structure to check its NMR data.'); return; }
    if (i !== this.winItem || !this.win?.visible || this.items[i]?.molblock !== molblock) return;
    const d = document.querySelector<HTMLDetailsElement>(`details.nmr[data-item="${i}"]`);
    if (!d || !d.getClientRects().length) {
      if (tries < 30) this.checkWait = window.setTimeout(() => this.openCheck(i, tries + 1, molblock), 100);
      else this.host.flash('Select a structure to check its NMR data.');
      return;
    }
    const st = this.checkState(i, true);
    if (!st) { this.host.flash('Select a structure to check its NMR data.'); return; }
    st.editing = true;
    if (!d.open) d.open = true;
    this.render(i, d);
    d.scrollIntoView({ block: 'nearest' });
    // (after the click that asked for it has finished, so the box keeps the focus)
    setTimeout(() => document.querySelector<HTMLTextAreaElement>(`details.nmr[data-item="${i}"] .ck-box textarea`)?.focus(), 0);
  }

  /** The wait for the Analysis panel's NMR section (Check Data… in the Spectrum window), 0 when none. */
  private checkWait = 0;
  private stopCheckWait(): void { if (this.checkWait) { clearTimeout(this.checkWait); this.checkWait = 0; } }

  /** Settings ▸ NMR Prediction was saved: draw the open sections and the window again. */
  settingsChanged(panel: HTMLElement | null): void {
    if (panel) {
      for (const sel of panel.querySelectorAll<HTMLSelectElement>('.nmr-solvent')) sel.value = this.solvent;
      this.fillShown(panel);
    }
    this.win?.refresh();
  }

  /** The quality was changed in the Spectrum window: each section's list is made again from the rows that quality gives. */
  private sectionsAgain(): void {
    for (const d of this.sections()) {
      const i = Number(d.dataset.item);
      this.render(i, d);
      // (Check Data was matched to the rows before: matched again, unless its list is being changed in the paste box)
      const st = this.checkState(i, false), rows = this.shown.get(i)?.rows;
      if (st?.results.size && !st.editing && [...st.results.values()].some((r) => r.basis !== rows)) void this.runCheck(i, d, true);
    }
  }

  qualityChanged(panel: HTMLElement | null): void {
    if (panel) this.restyle(panel); else this.win?.refresh();
  }

  /** Hovering a row or a peak: its atoms on the drawing, its row in the list, its peaks in both spectra. */
  private hoverRow(i: number, row: number | null, from: 'list' | 'strip' | 'window'): void {
    // the same row again from the same place (the pointer moving along one peak) changes nothing: the drawing isn't drawn again
    if (this.hovered.i === i && this.hovered.row === row && this.hovered.from === from) return;
    this.hovered = { i, row, from };
    const s = this.shown.get(i);
    this.hot = s && row !== null ? s.rows[row].atoms.map((a) => s.ids[a]).filter((x): x is number => x !== null) : [];
    this.host.redraw();
    const d = document.querySelector<HTMLElement>(`details.nmr[data-item="${i}"]`);
    if (d) {
      if (from !== 'list') for (const tr of d.querySelectorAll<HTMLElement>('.nmr-body [data-row]')) tr.classList.toggle('hot', row !== null && tr.dataset.row!.split(',').includes(String(row)));
      if (from !== 'strip') this.drawStrip(i, d, row);
    }
    if (from !== 'window' && this.win?.visible && this.winItem === i) this.win.highlight(row);
  }

  /** The popped-out Spectrum window, made on first use. */
  private popOut(i: number, near: DOMRect | null): void {
    if (this.win && this.winItem !== i) { this.win.forget(); this.stopCheckWait(); }
    this.winItem = i;
    const item = this.items[i];
    this.winOf = item ? { drawing: item.drawing, molblock: item.molblock, ids: atomsOf(item) } : null;
    this.win ??= new SpectrumWindow({
      emptyNote: () => (this.winItem < 0 ? 'The structure shown here is no longer selected, or was deleted. Select it again, or open another structure\'s spectrum from its NMR section.' : null),
      // a prediction made for another solvent is not shown (the solvent changed with no section to predict again)
      data: (sf, q) => (this.shown.get(this.winItem)?.solvent === this.solvent ? this.dataFor(this.winItem, sf, q, this.specNuc(this.winItem)) : null),
      hover: (row) => this.hoverRow(this.winItem, row, 'window'),
      copyPicture: (png) => (this.host.copyPicture ? this.host.copyPicture(png) : navigator.clipboard.write([new ClipboardItem({ 'image/png': pngBlob(png) })])),
      putOnCanvas: (png) => { if (this.host.placePicture) this.host.placePicture(png); else this.host.flash('Pictures can\'t be placed on this page.'); },
      flash: (t) => this.host.flash(t),
      closed: () => this.stopCheckWait(),
      solvent: { ids: NMR_SOLVENTS, label: solventLabel, get: () => this.solvent, set: (v) => this.setSolvent(v) },
      checkData: () => this.openCheck(this.winItem),
      qualityChanged: () => this.sectionsAgain(),
      // (the Peak Report writes the frequency chosen: shown again at the new one, as Copy and the SI text use it)
      mhzChanged: () => this.sectionsAgain(),
      ...this.host.openSettings ? { openSettings: () => this.host.openSettings!() } : {},
    });
    this.win.open(near);
  }

  /** Brings every NMR section in line with the nucleus and view settings. */
  private restyle(panel: HTMLElement): void {
    for (const d of panel.querySelectorAll<HTMLElement>('details.nmr')) {
      d.querySelector<HTMLElement>('.nmr-nuc')!.hidden = this.report;
      d.querySelector('.nmr-view')!.setAttribute('aria-pressed', String(this.report));
      this.render(Number(d.dataset.item), d);
    }
    this.win?.refresh();
  }

  /** What Show on Drawing puts on the structure. */
  get mode(): DrawMode { try { const m = localStorage.getItem('ci-nmr-draw'); return m === 'numbers' || m === 'confidence' ? m : 'shifts'; } catch { return 'shifts'; } }
  set mode(v: DrawMode) { try { localStorage.setItem('ci-nmr-draw', v); } catch { /* not remembered */ } }

  /** Whether structure i's own NMR section is open (the one flag kept says only how the last one was left). */
  private sectionOpen(i: number): boolean {
    return document.querySelector<HTMLDetailsElement>(`details.nmr[data-item="${i}"]`)?.open ?? this.open;
  }

  /** The predicted shifts, atom numbers or confidence dots on the drawing (overlay, drawing coordinates). */
  drawMarks(ctx: CanvasRenderingContext2D, scale: number, atom: (id: number) => { x: number; y: number } | undefined, neighbours: (id: number) => { id: number; x: number; y: number }[], accent: string): void {
    // (only for the structures whose own section is open)
    const open = [...this.shown].filter(([i]) => this.sectionOpen(i)).map(([, s]) => s);
    if (!open.length) return;
    if (!this.marks) {
      // hovering a row or a peak still finds its atoms on the drawing
      const hot = this.hot.filter((id) => open.some((s) => s.ids.includes(id)));
      if (!hot.length) return;
      ctx.save();
      ctx.strokeStyle = accent; ctx.lineWidth = 2 / scale;
      for (const id of hot) { const p = atom(id); if (p) { ctx.beginPath(); ctx.arc(p.x, p.y, 8 / scale, 0, Math.PI * 2); ctx.stroke(); } }
      ctx.restore();
      return;
    }
    const mode = this.mode;
    const px = 1 / scale;
    const r = 7.5 * px;
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const s of open) {
      // the structure's middle: of equally wide gaps, a label takes the one facing away from it
      const pts = s.ids.map((id) => (id !== null ? atom(id) : undefined)).filter((q): q is { x: number; y: number } => !!q);
      const cx = pts.reduce((t, q) => t + q.x, 0) / (pts.length || 1), cy = pts.reduce((t, q) => t + q.y, 0) / (pts.length || 1);
      for (const row of s.rows) {
        if (row.pair === 'lo') continue; // drawn with its partner: "2.62/2.53"
        row.atoms.forEach((a, k) => {
          const n = row.numbers[k];
          const id = s.ids[a];
          const p = id !== null ? atom(id) : undefined;
          if (id === null || !p) return;
          const hot = this.hot.includes(id);
          // (no δC by a carbon with no 13C signal, such as a [12C], even in a row with natural twins)
          const c13 = row.c13 && c13Atoms(row).includes(a) ? row.c13 : null;
          if (mode === 'confidence') {
            const mark = confidenceShift(c13, row.h1, row.x);
            if (!mark) return;
            ctx.fillStyle = confidenceColour(mark.h, mark.wide);
            if (hot) { ctx.strokeStyle = accent; ctx.lineWidth = 1.5 * px; ctx.beginPath(); ctx.arc(p.x, p.y, 7.5 * px, 0, Math.PI * 2); ctx.stroke(); }
            ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1 * px;
            ctx.beginPath(); ctx.arc(p.x, p.y, 4.5 * px, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
            return;
          }
          if (mode === 'numbers' && n === null) return;
          const dir = labelDirection(p, id, neighbours(id), s.ring, cx, cy);
          const ux = Math.cos(dir), uy = Math.sin(dir);
          if (mode === 'numbers') {
            const x = p.x + ux * 15 * px, y = p.y + uy * 15 * px;
            if (hot) { ctx.strokeStyle = accent; ctx.lineWidth = 1.5 * px; ctx.beginPath(); ctx.arc(x, y, r + 2.5 * px, 0, Math.PI * 2); ctx.stroke(); }
            ctx.font = `600 ${9.5 * px}px system-ui, sans-serif`;
            ctx.fillStyle = accent;
            ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
            ctx.fillStyle = '#ffffff';
            ctx.fillText(String(n), x, y + 0.5 * px);
            return;
          }
          // shifts: δC by the atom, δH beyond it (stacked under δC when the label points sideways)
          const labels: { text: string; colour: string; bold: boolean }[] = [];
          if (c13) labels.push({ text: fixedText(c13.value, 1), colour: '#555555', bold: false });
          if (row.x) labels.push({ text: fixedText(row.x.value, 1), colour: '#555555', bold: false });
          if (row.h1 && row.hCount && !row.exch) labels.push({ text: fixedText(row.h1.value, 2) + (row.pair === 'hi' && row.lo !== undefined ? `/${fixedText(row.lo, 2)}` : ''), colour: accent, bold: true });
          if (!labels.length) return;
          const side = Math.abs(ux) > 0.6;
          const at = labels.map((_, j) => side
            ? { x: p.x + ux * 22 * px, y: p.y + uy * 22 * px + (labels.length > 1 ? (j ? 6.5 : -6.5) : 0) * px }
            : { x: p.x + ux * (16 + 12 * j) * px, y: p.y + uy * (16 + 12 * j) * px });
          labels.forEach((l, j) => {
            ctx.font = `${l.bold ? 600 : 400} ${10.5 * px}px system-ui, sans-serif`;
            const w = ctx.measureText(l.text).width;
            // a paper-coloured backing keeps the number clear of bonds it crosses
            ctx.fillStyle = hot ? 'rgba(14,124,134,0.16)' : 'rgba(255,255,255,0.85)';
            ctx.fillRect(at[j].x - w / 2 - 1.5 * px, at[j].y - 6 * px, w + 3 * px, 12 * px);
            ctx.fillStyle = l.colour;
            ctx.fillText(l.text, at[j].x, at[j].y + 0.5 * px);
          });
        });
      }
    }
    ctx.restore();
  }
}

export type DrawMode = 'shifts' | 'numbers' | 'confidence';

/** The shift a confidence mark is judged on, and the spread (ppm) counted wide for its nucleus:
 *  the 13C shift, else the 1H shift, else the heteroatom's (31P, 19F), each with its own. */
export function confidenceShift(c13: ShiftHit | null | undefined, h1: ShiftHit | null | undefined, x: ShiftHit | null | undefined): { h: ShiftHit; wide: number } | null {
  if (c13) return { h: c13, wide: 3 };
  if (h1) return { h: h1, wide: 0.3 };
  return x ? { h: x, wide: 5 } : null;
}

/** Green for a small expected error (as the list's chip), amber for a loose one, red for a wide one or no similar measured atoms. */
export function confidenceColour(h: ShiftHit, wide: number): string {
  if (h.measured) return '#2e9d5b';
  if (h.n === 0 || h.spread > 2 * wide) return '#c8423b';
  return h.spread > wide ? '#d99a1e' : '#2e9d5b';
}

/** The direction for an atom's label: the widest gap between its bonds, never inside a ring, facing out. */
function labelDirection(p: { x: number; y: number }, id: number, nbrs: { id: number; x: number; y: number }[], ring: Set<string>, cx: number, cy: number): number {
  const nb = nbrs.map((q) => ({ a: Math.atan2(q.y - p.y, q.x - p.x), ring: ring.has(`${id},${q.id}`) })).sort((u, v) => u.a - v.a);
  const angles = nb.map((q) => q.a);
  if (!angles.length) return -Math.PI / 4;
  if (angles.length === 1) return angles[0] + Math.PI;
  const out = Math.atan2(p.y - cy, p.x - cx);
  let best = -Infinity, dir = -Math.PI / 4;
  angles.forEach((u, k) => {
    const v = k + 1 < angles.length ? angles[k + 1] : angles[0] + 2 * Math.PI;
    const mid = (u + v) / 2;
    // gap width first (within about 10°), never inside a ring, then facing outward
    const inRing = nb.length > 2 && nb[k].ring && nb[(k + 1) % nb.length].ring;
    const score = Math.round((v - u) / 0.17) - (inRing ? 100 : 0) + 0.5 * Math.cos(mid - out);
    if (score > best) { best = score; dir = mid; }
  });
  return dir;
}
