// Import SI, spectra (SPEC §13u.8): which compound each spectrum of an imported SI belongs to and
// what it is (¹H, ¹³C, …), from a Word file's embedded MestReNova spectra or a PDF's spectrum
// pages (SI Assistant's si_import_spectra.py).
//
// * Word: an Mnova object is stored with the picture Word shows of it (an EMF, converted like a
//   pasted Mnova spectrum). Its compound is, in this order: the one whose peak report its printed
//   peak labels clearly fit; the one a header picture next to it names (Mnova's structure + ID +
//   title); the one whose ID labels a ChemDraw drawing grouped with it, else whose structure is
//   drawn there, else the compound whose text the group is in (not when its peaks contradict it).
// * PDF: each spectrum page is cut at its headers ("2a — ¹H NMR (500 MHz, CDCl₃)", "¹H NMR of 2"),
//   one picture per spectrum; the compound is the ID in the header, else the only compound label
//   on the page.
// * The nucleus comes from a header or title naming it, else from the ppm axis (its range).
//
// What can't be matched is listed (cid "") for the user to assign in the review window.

import { maxOf, minOf } from '../io/min-max';
import { readChemdrawObject } from '../io/chemdraw-object';
import type { MolFacts } from './chem';
import { peaks as reportPeaks } from './nmr';
import { plainMinus } from '../chem/nmr/peak-details';
import { reportNucleus } from './fields';
import { headerEnd } from './blocks';
import { capitalSeries, type ImportedCompound, type ImportPlan } from './si-import';
import type { ImportedSpectrum } from './si-import-apply';
import { drawingLabels, drawingStructures, type StructureTools } from './si-import-structures';
import { isAxis, linePlain, numberLine, PAGE_NUMBER, stripDigits, toLines, type DocObject, type Line } from './si-import-read';
import type { PdfPages } from './si-import-pdf';
import { guarded } from '../regex-behind';
import { twoD } from './spectrum-2d';

// a nucleus or another spectrum type named in a header or title
// (the mass number in plain or superscript digits: "1H NMR" or "¹H NMR"; decoupled nuclei and dashes as si-import.ts NMR_HEAD)
const NUCLEUS_SRC = String.raw`(?<mass>[\d⁰¹²³⁴⁵⁶⁷⁸⁹]{1,3})\s*(?<el>[A-Z][a-z]?)(?:\s*\{\s*(?:[\d⁰¹²³⁴⁵⁶⁷⁸⁹]{1,3}\s*)?[A-Z][a-z]?(?:\s*,\s*(?:[\d⁰¹²³⁴⁵⁶⁷⁸⁹]{1,3}\s*)?[A-Z][a-z]?)*\s*\})?(?:\s*(?:[-‐‑−]\s*)?|[–—]\s?|\s[–—]\s?(?=(?:NMR|nmr|Nmr)\s?[(:]))(?:NMR|nmr|Nmr)\b`;
// (the experiments twoD knows, with what is written on to them: gHSQC, edHSQC, HSQCAD)
const TWO_D_SRC = String.raw`\b(?:2D\s+NMR|(?:g|ed|me|dqf)?(?:COSY|HSQC(?:AD)?|HMBC|HMQC|NOESY|ROESY|TOCSY|HOESY|HETCOR|DOSY|EXSY|INADEQUATE))\b`;
/** Not the word "inadequate" of a sentence. */
const noWord = (m: RegExpExecArray): boolean => !/inadequate$/i.test(m[0]) || m[0].endsWith('INADEQUATE');
const HPLC_SRC = String.raw`\b(?:HPLC|SFC|chromatogram)\b`;
const IR_SRC = String.raw`\bIR\s+spectrum\b|\bFT-?IR\b`;
// (a nucleus does not start inside a word or a brace)
// (with a small "nmr" only as one word, "1H nmr": "Table 2 No nmr data" is prose)
const NUCLEUS = guarded(new RegExp(NUCLEUS_SRC), (m, s) => (m.index === 0 || !/[\w{]/.test(s[m.index - 1])) && (m[0].endsWith('NMR') || /^\S{1,3}[A-Z]/.test(m[0])));
// (a lowercase "cosy" or "ir spectrum" too, as HEADER finds them; "2d NMR" is compound 2d's)
const TWO_D = guarded(new RegExp(TWO_D_SRC, 'i'), (m) => !m[0].startsWith('2d') && noWord(m));
const HPLC = new RegExp(HPLC_SRC, 'i');
const IR = new RegExp(IR_SRC, 'i');
/** A spectrum's header line (any of the above). */
export const HEADER = guarded(new RegExp(`${TWO_D_SRC}|${NUCLEUS_SRC}|${HPLC_SRC}|${IR_SRC}`, 'i'),
  (m, s) => noWord(m) && (m.groups!.mass === undefined || m.index === 0 || !/[\w{]/.test(s[m.index - 1])));
const OWN_TYPES = ['1H', '13C', '19F', '31P', '11B'];
const SUPERSCRIPT_DIGITS = '⁰¹²³⁴⁵⁶⁷⁸⁹';
const plainDigits = (s: string): string => s.replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹]/g, (c) => String(SUPERSCRIPT_DIGITS.indexOf(c)));

export const newSpectrum = (kind: ImportedSpectrum['kind'], data: Uint8Array, type: string, extra: Partial<ImportedSpectrum> = {}): ImportedSpectrum =>
  ({ kind, data, type, cid: '', where: '', title: '', how: '', keep: true, shows_structure: false, ...extra });

/** The spectrum type a header or title names ('' if none). */
export function typeFromText(text: string): string {
  // ("1D NOESY" is a 1-D proton experiment: the file-name guess's list, twoD)
  const m = NUCLEUS.exec(text);
  if (m) {
    // (the first nucleus named wins; "2D NMR" read as one is not deuterium but a 2-D spectrum, and "2d NMR" is compound 2d's)
    if (plainDigits(m.groups!.mass) === '2' && m.groups!.el === 'D' && twoD(text.slice(m.index))) return '2D NMR';
    const nucleus = `${plainDigits(m.groups!.mass)}${m.groups!.el}`;
    return OWN_TYPES.includes(nucleus) ? nucleus : 'Other NMR';
  }
  if (TWO_D.test(text)) {
    if (twoD(text)) return '2D NMR';
    // (a 1-D experiment of another nucleus named with no "NMR", "19F 1D NOESY": its nucleus; else a proton's)
    // (the first of the nuclei it names that has a type of its own: "400 MHz 19F 1D NOESY" is 19F, not "400M"; one decoupled in square brackets before it, "[1H]19F", is not the one seen)
    for (const m of text.matchAll(/(?:^|[^\w{])([\d⁰¹²³⁴⁵⁶⁷⁸⁹]{1,3})\s*([A-CE-Z][a-z]?)(?![a-z]|(?:,\s?[\d⁰¹²³⁴⁵⁶⁷⁸⁹]{1,3}[A-Z][a-z]?)?\][\s-]{0,2}(?:1H|13C|19F|31P|11B|¹H|¹³C|¹⁹F|³¹P|¹¹B)(?![A-Za-z]))/g)) {
      const nucleus = `${plainDigits(m[1])}${m[2]}`;
      if (OWN_TYPES.includes(nucleus)) return nucleus;
    }
    return '1H';
  }
  if (HPLC.test(text)) return 'HPLC/SFC';
  if (IR.test(text)) return 'IR';
  return '';
}

/**
 * ¹H, ¹³C or ¹⁹F from the numbers on a ppm axis: their range, where it is one that only spectra of that
 * nucleus are drawn over; '' where another's are too (−20 to 120 can be ³¹P or ¹³C, −100 to 0 ¹¹B or ²⁹Si).
 */
export function typeFromAxis(numbers: number[]): string {
  if (numbers.length < 3) return '';
  const lo = Math.min(...numbers), hi = Math.max(...numbers);
  if (lo >= -3 && hi <= 16) return '1H';
  if (lo >= -20 && hi >= 160 && hi <= 260) return '13C';
  if (lo <= -150 && hi <= 20) return '19F';
  return '';
}

const utf16 = new TextDecoder('utf-16le');

/** Each EMF record: [type, offset, size]. */
function* records(data: Uint8Array): Generator<[number, number, number, DataView]> {
  const v = new DataView(data.buffer, data.byteOffset, data.byteLength);
  for (let pos = 0; pos + 8 <= data.length;) {
    const kind = v.getUint32(pos, true), size = v.getUint32(pos + 4, true);
    if (size < 8 || pos + size > data.length) return;
    yield [kind, pos, size, v];
    pos += size;
  }
}

/** The text of an EMR_EXTTEXTOUTW record (null if it holds none). */
function recordText(data: Uint8Array, v: DataView, pos: number, size: number): string | null {
  const chars = v.getUint32(pos + 44, true), off = v.getUint32(pos + 48, true);
  if (!(chars > 0 && chars < 4096 && off + 2 * chars <= size)) return null;
  return utf16.decode(data.subarray(pos + off, pos + off + 2 * chars));
}

/** The texts an EMF draws (its EMR_EXTTEXTOUTW records), in order. */
export function emfTexts(data: Uint8Array): string[] {
  const out: string[] = [];
  for (const [kind, pos, size, v] of records(data)) {
    if (kind === 84 && size >= 76) { const t = recordText(data, v, pos, size); if (t !== null) out.push(t); }
  }
  return out;
}

/**
 * The peak positions printed on a spectrum picture (EMF): Mnova and most NMR programs write them
 * above the peaks, turned by 90°, a character at a time. Characters standing one above the other
 * form one label ("39.52"), read upwards (or downwards for text turned the other way).
 */
export function emfPeaks(data: Uint8Array): number[] {
  const fonts = new Map<number, [number, number]>();
  let current: [number, number] = [0, 10];
  const chars: [number, number, number, string][] = [];
  for (const [kind, pos, size, v] of records(data)) {
    if (kind === 82 && size >= 32) {                 // EMR_EXTCREATEFONTINDIRECTW
      const handle = v.getUint32(pos + 8, true), height = v.getInt32(pos + 12, true), escapement = v.getInt32(pos + 20, true);
      fonts.set(handle, [escapement, Math.abs(height) || 10]);
    } else if (kind === 37 && size >= 12) {          // EMR_SELECTOBJECT
      const f = fonts.get(v.getUint32(pos + 8, true));
      if (f) current = f;
    } else if (kind === 84 && size >= 76 && (current[0] === 900 || current[0] === 2700)) {   // EMR_EXTTEXTOUTW
      const t = recordText(data, v, pos, size);
      if (t !== null) chars.push([v.getInt32(pos + 36, true), v.getInt32(pos + 40, true), current[0], t]);
    }
  }
  if (!chars.length) return [];
  const height = fonts.size ? Math.max(...[...fonts.values()].map((f) => f[1])) : 10;
  chars.sort((a, b) => a[0] - b[0]);
  const columns: (typeof chars)[] = [];
  for (const c of chars) {
    const last = columns[columns.length - 1];
    if (last && Math.abs(c[0] - last[last.length - 1][0]) <= height * 0.4) last.push(c);
    else columns.push([c]);
  }
  const out: number[] = [];
  for (const col of columns) {
    const upward = col[0][2] === 900;
    const text = [...col].sort((a, b) => (upward ? b[1] - a[1] : a[1] - b[1])).map((c) => c[3]).join('');
    const m = /^\s*(-?\d{1,3}\.\d{1,3})/.exec(plainMinus(text.trim()));
    if (m) out.push(Number(m[1]));
  }
  return out;
}

/**
 * How well a spectrum's peaks fit a peak report (0–1): mostly the share of the report's peaks
 * found in the spectrum (a range "7.38 – 7.29" counts if any peak is in it), a little the share
 * of the spectrum's peaks the report explains.
 */
export function matchScore(peaks: number[], report: string, kind: string): number {
  if (peaks.length < 3) return 0;
  const reported = parsedReport(report);
  if (!reported.length) return 0;
  const tol = kind === '13C' ? 0.06 : kind === '19F' ? 0.15 : 0.02;
  const spans = reported.map((p) => {
    const [lo, hi] = p.end !== null ? [p.shift, p.end] : [p.shift, p.shift];
    return [Math.min(lo, hi) - tol, Math.max(lo, hi) + tol] as const;
  });
  const found = spans.filter(([lo, hi]) => peaks.some((x) => lo <= x && x <= hi)).length;
  const explained = peaks.filter((x) => spans.some(([lo, hi]) => lo <= x && x <= hi)).length;
  return 0.75 * found / spans.length + 0.25 * explained / peaks.length;
}

const reportsOf = (c: ImportedCompound | undefined, kind: string): string[] =>
  ((c?.values.nmr ?? []) as { nucleus?: string; text?: string }[]).filter((r) => typeof r.nucleus === 'string' && reportNucleus(r.nucleus) === kind).map((r) => r.text ?? '');

/** Each report's peaks, read once (every spectrum of an import is matched against every report). */
const parsedReports = new Map<string, ReturnType<typeof reportPeaks>>();
function parsedReport(report: string): ReturnType<typeof reportPeaks> {
  let got = parsedReports.get(report);
  if (!got) {
    if (parsedReports.size >= 5000) parsedReports.clear();
    got = reportPeaks(report);
    parsedReports.set(report, got);
  }
  return got;
}

/** [the compound whose report of this nucleus the peaks fit clearly best, its score]; ['', 0] when none fits well or two fit about as well. */
export function bestByPeaks(peaks: number[], kind: string, compounds: ImportedCompound[]): [string, number] {
  const scored: [number, string][] = [];
  for (const c of compounds) {
    const reports = reportsOf(c, kind);
    if (reports.length) scored.push([Math.max(...reports.map((t) => matchScore(peaks, t, kind))), c.cid]);
  }
  scored.sort((a, b) => b[0] - a[0] || (a[1] < b[1] ? 1 : a[1] > b[1] ? -1 : 0));
  if (!scored.length || scored[0][0] < 0.6) return ['', 0];
  if (scored.length > 1 && scored[0][0] - scored[1][0] < 0.1) return ['', 0];
  return [scored[0][1], scored[0][0]];
}

function axisNumbers(texts: string[]): number[] {
  const out: number[] = [];
  for (let t of texts) {
    t = plainMinus(t.trim());
    if (/^-?\d{1,3}(?:\.\d{1,2})?$/.test(t)) out.push(Number(t));
  }
  return out;
}

const AXIS_WORDS = new Set(['ppm', 'f1 (ppm)', 'δ (ppm)', 'min', 'time (min)']);

/** Whether a picture (EMF) is a spectrum: it has an axis (in ppm, or several numbers in a row along it, as a chromatogram's minutes). */
export function isSpectrumPicture(data: Uint8Array): boolean {
  const texts = emfTexts(data);
  if (texts.some((t) => AXIS_WORDS.has(t.trim().toLowerCase()))) return true;
  return axisNumbers(texts).length >= 5;
}

/** [type, title] of a MestReNova picture: a title naming the nucleus, else its axis. */
export function typeOfEmf(data: Uint8Array): [string, string] {
  const texts = emfTexts(data);
  for (const t of texts) {
    const found = typeFromText(t);
    if (found) return [found, t.trim()];
  }
  const found = typeFromText(texts.join(' '));
  if (found) return [found, ''];
  // the axis: the tick labels are the numbers printed before "ppm"
  const at = texts.indexOf('ppm');
  return [typeFromAxis(axisNumbers(at >= 0 ? texts.slice(0, at) : texts)) || 'Other NMR', ''];
}

// ---------------------------------------------------------------------- Word

/**
 * What tells two structures apart, as keys that match when the structures are the same: the
 * InChIKey, else its pieces' SMILES. Its first block (the connectivity) matches too when either side
 * has no stereo or isotope layer, so a drawing without wedges matches its compound drawn with them
 * and the other way round, while two drawings with stereo must have the same full key, so an
 * enantiomer never matches the other. (The InChIKey's second block holds the stereo and isotope
 * layers, UHFFFAOY when there are none: IUPAC InChI Technical Manual, InChIKey.) `drawn`: the keys
 * of a drawing, looked up among those of the compounds (drawn false).
 */
function structureKeys(f: MolFacts | null, drawn: boolean): string[] {
  if (!f) return [];
  if (f.inchikey) {
    const first = f.inchikey.slice(0, 14), flat = f.inchikey.slice(15, 23) === 'UHFFFAOY';
    // a compound gives "any:" (found by a flat drawing) and, when flat, "flat:" (found by any drawing)
    if (!drawn) return [f.inchikey, `any:${first}`, ...(flat ? [`flat:${first}`] : [])];
    return [f.inchikey, flat ? `any:${first}` : `flat:${first}`];
  }
  const smiles = f.pieces.map((p) => p.smiles).sort().join('.');
  return smiles ? [smiles] : [];
}

/** The MestReNova spectra of a Word SI (the plan's objects), each with its compound if it could be told. */
export async function wordSpectra(plan: ImportPlan, tools: StructureTools): Promise<ImportedSpectrum[]> {
  const objects = plan.objects;
  const known = new Set(plan.compounds.map((c) => c.cid)), series = capitalSeries(known);
  const owner = new Map<DocObject, string>();
  plan.compounds.forEach((c, k) => { for (const o of plan.own_objects[k] ?? []) owner.set(o, c.cid); });
  const withStructure = plan.compounds.filter((c) => c.structure);
  const compoundFacts = withStructure.length ? await tools.facts(withStructure.map((c) => c.structure)) : [];
  const byStructure = new Map<string, Set<string>>();
  withStructure.forEach((c, i) => { for (const k of structureKeys(compoundFacts[i] ?? null, false)) { if (!byStructure.has(k)) byStructure.set(k, new Set()); byStructure.get(k)!.add(c.cid); } });
  const headers = pairedHeaders(objects, known);
  const groups = new Map<number | DocObject, DocObject[]>();
  for (const o of objects) {
    const key = o.group ?? o;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(o);
  }
  const out: ImportedSpectrum[] = [];
  let number = 0;
  for (const members of groups.values()) {
    number++;
    // (an Mnova page can hold just a molecule: without an axis it is no spectrum)
    const spectra = members.filter((o) => o.kind === 'mnova' && o.picture && isSpectrumPicture(o.picture));
    if (!spectra.length) continue;
    let cid = '', how = '';
    const labels = new Set<string>();
    const mols: string[] = [];
    for (const d of members) {
      if (d.kind !== 'chemdraw' || !d.cdx) continue;
      let cdxml: string;
      try { cdxml = readChemdrawObject(d.cdx, undefined, { pictures: false }).text; } catch { continue; }
      for (const l of drawingLabels(cdxml, series)) if (known.has(l)) labels.add(l);
      for (const s of drawingStructures(cdxml, tools)) if (s.atoms > 1 && !s.listed) mols.push(s.molblock);
    }
    const drawnKeys = new Set<string>();
    if (mols.length) (await tools.facts(mols)).forEach((f) => { for (const k of structureKeys(f ?? null, true)) drawnKeys.add(k); });
    const types = spectra.map((o) => typeOfEmf(o.picture!)[0]);
    const unambiguous = types.length === new Set(types).size;       // (at most one spectrum per nucleus)
    const labeled = labels.size === 1 && unambiguous;
    if (labeled) {
      [cid, how] = [[...labels][0], 'by the ID under the structure next to it'];
    } else {
      // (the same structure first; only when none has it, the same connectivity with one side drawn without stereo)
      const found = (partial: boolean): Set<string> => new Set([...drawnKeys].filter((k) => /^(?:any|flat):/.test(k) === partial).flatMap((k) => [...(byStructure.get(k) ?? [])]));
      let matches = found(false);
      if (!matches.size) matches = found(true);
      if (matches.size === 1) [cid, how] = [[...matches][0], 'by the structure drawn next to it'];
      else {
        const owners = new Set(members.filter((o) => owner.has(o)).map((o) => owner.get(o)!));
        if (owners.size === 1) [cid, how] = [[...owners][0], 'because it is in the compound’s text'];
      }
    }
    for (const o of spectra) {
      let [kind, title] = typeOfEmf(o.picture!);
      // The peaks decide when they clearly fit one compound's report; the drawing next to it
      // only when they can't tell (no peaks printed, no such report).
      const peaks = emfPeaks(o.picture!);
      const [byPeaks, score] = bestByPeaks(peaks, kind, plan.compounds);
      let head = headers.get(o) ?? null;
      if (head && !head.sameGroup && cid && labeled && head.cid !== cid) head = null;   // (the ID in its own group beats a neighbor's header)
      if (head && !title) title = head.title;
      let ownCid: string, ownHow: string;
      if (byPeaks) {
        ownCid = byPeaks;
        ownHow = `its peaks fit the ${kind} NMR report of ${byPeaks} (${Math.round(score * 100)}%)`;
        if (head && head.cid !== byPeaks) ownHow += `; the header next to it says ${head.cid}: check it`;
      } else if (head) {
        [ownCid, ownHow] = [head.cid, `by the header next to it (${head.cid})`];
      } else {
        [ownCid, ownHow] = [cid, how];
        // A drawing next to it is weaker evidence than peaks: not when its compound has a
        // report of this nucleus that the peaks don't fit.
        const reports = reportsOf(plan.compounds.find((c) => c.cid === cid), kind);
        if (cid && peaks.length >= 3 && reports.length && Math.max(...reports.map((t) => matchScore(peaks, t, kind))) < 0.5) [ownCid, ownHow] = ['', ''];
      }
      if (!kind) kind = 'Other NMR';
      out.push(newSpectrum('emf', o.picture!, kind, { cid: ownCid, where: `spectrum group ${number}`, title, how: ownHow }));
    }
  }
  settle(out);
  return out;
}

interface Header { cid: string; type: string; title: string; sameGroup: boolean }

/**
 * {spectrum object: its header} from the header pictures next to the spectra: a picture that is
 * no spectrum but writes a compound's ID (and usually a title, "¹H NMR (CDCl3, 500 MHz)"), e.g.
 * an Mnova page holding the structure, the ID and the title above the spectrum. Each header goes
 * to the nearest spectrum of its type within three objects of it (in the same group first), each
 * spectrum to one header.
 */
function pairedHeaders(objects: DocObject[], known: Set<string>): Map<DocObject, Header> {
  const spectraAt: number[] = [];
  const heads: [number, string, string, string][] = [];
  objects.forEach((o, i) => {
    if ((o.kind !== 'mnova' && o.kind !== 'other') || !o.picture) return;
    if (isSpectrumPicture(o.picture)) { spectraAt.push(i); return; }
    const raw = emfTexts(o.picture);
    const texts = raw.map((t) => t.trim());
    const ids = texts.filter((t) => known.has(t));
    if (new Set(ids).size !== 1) return;
    heads.push([i, ids[0], typeFromText(texts.join(' ').replace(/(\d)\s+([A-Z])/g, '$1$2')), titleOf(raw)]);
  });
  const pairs: [boolean, number, number, number, string, string, string][] = [];
  for (const [hi, cid, kind, title] of heads) {
    for (const si of spectraAt) {
      if (Math.abs(si - hi) > 3) continue;
      const skind = typeOfEmf(objects[si].picture!)[0];
      if (kind && skind && kind !== skind) continue;
      pairs.push([objects[si].group !== objects[hi].group, Math.abs(si - hi), hi, si, cid, kind, title]);
    }
  }
  pairs.sort((a, b) => Number(a[0]) - Number(b[0]) || a[1] - b[1] || a[2] - b[2] || a[3] - b[3]);
  const out = new Map<DocObject, Header>();
  const usedH = new Set<number>(), usedS = new Set<number>();
  for (const [otherGroup, , hi, si, cid, kind, title] of pairs) {
    if (usedH.has(hi) || usedS.has(si)) continue;
    usedH.add(hi);
    usedS.add(si);
    out.set(objects[si], { cid, type: kind, title, sameGroup: !otherGroup });
  }
  return out;
}

/** "1H NMR (CDCl3, 500 MHz)" from a header's pieces of text (as drawn: their own spaces kept). */
function titleOf(texts: string[]): string {
  const all = texts.join('');
  const m = /[\d⁰¹²³⁴⁵⁶⁷⁸⁹]{1,3}\s*[A-Z][a-z]?(?:\{[^}]*\})?[\s\-‐‑–—−]*(?:NMR|nmr|Nmr)\s*\([^)]*\)/.exec(all);
  if (!m) return '';
  // (to the bracket that closes the header's, after a solvent with brackets of its own: "((CD3)2SO, 500 MHz)")
  const from = m[0].indexOf('('), header = all.slice(m.index, m.index + from + 200), close = headerEnd(header, from);
  return (close >= 0 ? header.slice(0, close + 1) : m[0]).replace(/\s+/g, ' ').trim();
}

/**
 * A compound that has a spectrum matched by its peaks for a nucleus doesn't also get one of that
 * nucleus by a drawing next to it only (that one is someone else's). Two matched by their peaks
 * are both kept, with a note (the SI may hold it twice).
 */
function settle(spectra: ImportedSpectrum[]): void {
  const byPeaks = new Set(spectra.filter((s) => s.cid && (s.how ?? '').startsWith('its peaks')).map((s) => `${s.cid}\n${s.type}`));
  for (const s of spectra) if (s.cid && !(s.how ?? '').startsWith('its peaks') && byPeaks.has(`${s.cid}\n${s.type}`)) { s.cid = ''; s.how = ''; }
  const count = new Map<string, number>();
  for (const s of spectra) if (s.cid) count.set(`${s.cid}\n${s.type}`, (count.get(`${s.cid}\n${s.type}`) ?? 0) + 1);
  for (const s of spectra) {
    const n = s.cid ? count.get(`${s.cid}\n${s.type}`)! : 0;
    if (n > 1) s.how += ` (${s.cid} has ${n} ${s.type} spectra: uncheck the ones you don't want)`;
  }
}

// ---------------------------------------------------------------------- PDF

// STEREO (si-import.ts) without its "?", ending the text before the ID, itself not inside a word
const STEREO_BEFORE = /(?:^|[^\w-])(?:\((?:(?:\d{1,2}[a-z]?[′″']{0,2}(?:RS|SR|E\/Z|Z\/E|[RSEZrs])|RS|SR|[RSEZ]|[ap][RS]|[RS][ap]|[MP]|E\/Z|Z\/E|R\/S|S\/R)\*?(?:,\s*(?:\d{1,2}[a-z]?[′″']{0,2}(?:RS|SR|E\/Z|Z\/E|[RSEZrs])|RS|SR|[RSEZ]|[ap][RS]|[RS][ap]|[MP]|E\/Z|Z\/E|R\/S|S\/R)\*?)*|rac|DL|D,L|rel|ent|±|[+−–-])\)[-‐‑–—−]|(?:rac|rel|ent|DL|D,L)[-‐‑–—−]){1,2}$/;
// what follows such a prefix's number where it is a name's own locant: "(2R)-2,3-dihydroxypropanal"
const NAME_AFTER = /^(?:,\s?\d{1,2}[a-z]?[′']?){1,9}-[A-Za-z([]/;
const WORDLIKE = /[\w-]/;
// What says the ID's structure is racemic, written after it (STEREO_AFTER in si-import.ts)
const STEREO_AFTER_ID = /^(?:[-\s]?\((?:rac|rel|RS|±)\)|-(?:rac|rel))(?![\w-])/;
const ID_THEN_NUCLEUS = /^\d{1,3}[A-Z]/;
// (after an ID that is a number only a nucleus that is measured, so that the "3C" of 13C NMR after a 1, or the "00M" of 500 MHz after a 5, is none)
const NUMBER_THEN_NUCLEUS = /^(?:[123]H|[67]Li|9Be|1[01]B|13C|1[45]N|17O|19F|23Na|27Al|29Si|31P|33S|3[57]Cl|45Sc|51V|55Mn|57Fe|59Co|6[35]Cu|77Se|79Br|81Br|89Y|9[35](?:Nb|Mo)|103Rh|10[79]Ag|11[13]Cd|11[79]Sn|125Te|127I|129Xe|133Cs|183W|195Pt|199Hg|20[357](?:Tl|Pb))(?![a-z])/;
// a figure's, scheme's, table's or page's number written before the place ("Figure S1", "Fig. 2", "page S5"): not an ID
const NUMBERED_BEFORE = /(?:^|[^\w])(?:Figures?|Figs?\.?|Schemes?|Tables?|Charts?|Pages?|pp?\.)\s*$/i;
// a nucleus after a number ID, perhaps with a space ("1H NMR", "1 H NMR", "13 C{1H} NMR"): the number is its mass, not an ID
const NUCLEUS_AFTER = /^\s?[A-Z][a-z]?(?:\s*\{[^}]*\})?[\s\-‐‑–—−]*(?:NMR|nmr|Nmr)\b/;

/**
 * Whether what is at `at`…`end` of a header, a compound's ID written as a nucleus is ("1H" of compounds 1A to 1H, "13C"),
 * is the nucleus there: in braces ("13C{1H}"), before "NMR" or another experiment's name ("1H COSY", "13C DEPT-135"), or one
 * of two nuclei ("1H–13C HSQC", "1H, 13C HMBC"). A dash with spaces sets an ID off instead ("1H — 13C NMR"), but for a 2D
 * experiment's pair. (2H and 3H are compounds but before "NMR", "spectrum" and in braces: hardly anyone measures their COSY.)
 */
function isNucleus(text: string, at: number, end: number): boolean {
  const cid = text.slice(at, end);
  // (a compound 2D, and "2D NMR of 3A" or "2D 1H–13C HSQC of 3A": two-dimensional)
  if (/^[1-3]D$/.test(cid) && (DIMENSIONS_AFTER.test(text.slice(end, end + 80)) || DIMENSIONS_OF.test(text.slice(end, end + 80)))) return true;
  if (NUMBER_THEN_NUCLEUS.exec(cid)?.[0] !== cid) return false;
  const before = text.slice(Math.max(0, at - 40), at), after = text.slice(end, end + 60);
  if (/\{[^{}]*$/.test(before) || NMR_AFTER.test(after) || SPECTRUM_AFTER.test(after)) return true;
  if (/^[23]H$/.test(cid)) return false;
  if (EXPERIMENT_AFTER.test(after)) return true;
  const next = PAIR_AFTER.exec(after), last = PAIR_BEFORE.exec(before);
  if (next && NUMBER_THEN_NUCLEUS.test(next[2]) && (EXPERIMENT_AFTER.test(after.slice(next[0].length)) || (!SPACED_DASH.test(next[1]) && (next[2] !== cid || DASH.test(next[1]))))) return true;
  return !!last && NUMBER_THEN_NUCLEUS.test(last[1]) && !SPACED_DASH.test(last[2]) && (last[1] !== cid || DASH.test(last[2]));
}
/** After "2D", what says that it is two-dimensional: an experiment's name; and, where "of 3A" comes after it too, a comma, two nuclei or DEPT, which a compound 2D has as well ("2D, NMR (400 MHz)", "2D DEPT-135"). */
const DIMENSIONS_AFTER = /^[\s-](?:NMR|[Ss]pectr|(?:[a-z]{1,3}|DQF-?)?(?:COSY|HSQC|HMBC|HMQC|NOESY|ROESY|TOCSY|HOESY|DOSY|INADEQUATE|NOE)(?![A-Za-z]))|^\s(?:\d{1,3}[A-Z][^.;]{0,30}|[a-z]{4,14}\s)(?:NMR|COSY|HSQC|HMBC|HMQC|NOESY|ROESY|TOCSY|HOESY|DOSY|INADEQUATE)[^.;]{0,20}\s(?:of|for)\s/;
const DIMENSIONS_OF = /^,?[\s-]\s?(?:[([]\s?)?(?:(?:\d{1,3}|[¹³⁵⁹]{1,2})?\s?[HCNFP][\s]?[-‐‑–−,\/]\s?(?:\d{1,3}|[¹³⁵⁹]{1,2})?\s?[HCNFP]\s?[)\]]?[\s-])?(?:NMR|[Ss]pectr|(?:[a-z]{1,3}|DQF-?)?(?:DEPT|COSY|HSQC|HMBC|HMQC|NOESY|ROESY|TOCSY|DOSY|INADEQUATE|NOE|HETCOR|HOESY|EXSY)(?![A-Za-z]))[^.;]{0,30}\s(?:of|for)\s(?:compounds?\s)?\(?\d/;
// (each starts past a decoupling in braces, 13C{1H})
const NMR_AFTER = /^(?:\s*\{[^}]*\})?[\s\-‐‑–—−]*(?:NMR|nmr|Nmr)\b/;
const SPECTRUM_AFTER = /^(?:\s*\{[^}]*\})?(?:\s*[-‐‑−]\s*|\s+)[Ss]pectr(?:um|a)\b/;
const EXPERIMENT_AFTER = /^(?:\s*\{[^}]*\})?(?:[-‐‑–−]|\s+)?(?:[a-z]{1,3}|DQF-?)?(?:COSY|HSQC|HMBC|HMQC|NOESY|ROESY|TOCSY|HOESY|DOSY|INADEQUATE|NOE|DEPT|APT)(?![A-Za-z])/;
const PAIR_AFTER = /^(?:\{[^}]*\})?(\s*(?:[-‐‑–—−,/×&]|\band\b)\s*)(\d{1,3}[A-Z][a-z]?)(?!\w)/;
const PAIR_BEFORE = /(?:^|[^\w])(\d{1,3}[A-Z][a-z]?)(?:\{[^}]*\})?(\s*(?:[-‐‑–—−,/×&]|\band\b)\s*)$/;
const DASH = /[-‐‑–—−×]/;
const SPACED_DASH = /\s[-‐‑–—−]\s/;

/** The minus of a stereo prefix, "(–)-4a" or "(−)‑4a", as the hyphen an ID is kept with. */
const plainSign = (text: string): string => text.replace(/\(\s?[-‐‑−–]\s?\)\s?[-‐‑−–]\s?(?=[\w])/g, '(-)-');

/**
 * Where compound ID `cid` is written in `text` on its own (found by a plain text search, not a
 * pattern made from the ID): not inside a word, or after its stereo prefix ("(±)-3", "(S)-2a",
 * "rac-5", which is not part of the ID), and followed by the end, a character not of a word, or a
 * nucleus run on ("9a13C NMR").
 */
function idPlaces(text: string, cid: string): number[] {
  const out: number[] = [], number = /^\d+$/.test(cid);
  for (let at = text.indexOf(cid); at >= 0; at = text.indexOf(cid, at + 1)) {
    const end = at + cid.length;
    const after = end >= text.length || !WORDLIKE.test(text[end]) || (number ? NUMBER_THEN_NUCLEUS : ID_THEN_NUCLEUS).test(text.slice(end)) || STEREO_AFTER_ID.test(text.slice(end));
    const before = at === 0 || !WORDLIKE.test(text[at - 1]) || STEREO_BEFORE.test(text.slice(Math.max(0, at - 40), at)) && !NAME_AFTER.test(text.slice(end, end + 60));
    if (after && before && !NUMBERED_BEFORE.test(text.slice(Math.max(0, at - 12), at))) out.push(at);
  }
  return out;
}

/** What follows a number that is a spectrometer's frequency, or one of several for its nuclei; and one that is a temperature. */
const FREQUENCY_REST = /^(?:\.\d{1,4})?(?:\s?\/\s?\d{1,4}(?:\.\d{1,4})?){0,4}\s{0,3}M\s?Hz\b/i, TEMPERATURE_REST = /^(?:\.\d{1,3})?\s{0,2}(?:K\b(?!-)|[°º]\s?C\b|℃)/;
/** A potassium salt's name after a number ("18 K salt", "18 K⁺ salt"), and what comes before a temperature all the same ("at 298 K salt 2", "400 MHz, 298 K complex 2"; the 15 of "298.15 K salt 2"). */
const K_SALT = /^\s{0,2}K[+⁺]?\s{1,2}(?:salts?|complex(?:es)?|adducts?|enolates?|alkoxides?|phenoxides?|carboxylates?)\b/i, BEFORE_TEMPERATURE = /(?:\bat|=|M\s?Hz\W{0,3})\s*$|\d[.,]$/i;

/** The first compound ID in a header ("2a — 1H NMR…", "1H NMR of 2", "9a13C NMR"). */
export function findId(textIn: string, ids: string[]): string {
  const text = plainSign(textIn);
  let best: [number, string] | null = null;
  for (const cid of ids) {
    if (!cid) continue;
    for (const index of idPlaces(text, cid)) {
      const end = index + cid.length;
      // not the nucleus itself ("1H", "13C": an ID "1" or "13" must not match there)
      if ((/^[A-Z][a-z]?\b/.test(text.slice(end)) || NUCLEUS_AFTER.test(text.slice(end))) && /^\d+$/.test(cid)) continue;
      if (isNucleus(text, index, end)) continue;
      // (nor the spectrometer's frequency, "400 MHz", "100.6 MHz" or "400/101/376 MHz", or a temperature, "298 K", "298.15 K" or "25 °C", in an SI with that many compounds; "18 K salt" is a compound's)
      if (/^\d+$/.test(cid) && (FREQUENCY_REST.test(text.slice(end, end + 60)) || (cid.length > 1 && TEMPERATURE_REST.test(text.slice(end, end + 12)) && !(K_SALT.test(text.slice(end, end + 24)) && !BEFORE_TEMPERATURE.test(text.slice(Math.max(0, index - 12), index)))))) continue;
      if (!best || index < best[0] || (index === best[0] && cid.length > best[1].length)) best = [index, cid];
    }
  }
  return best ? best[1] : '';
}

/** A line of a spectrum's axis: its numbers, or the name of what they are ("f1 (ppm)", "min"). */
const isAxisLine = (text: string): boolean => numberLine(text).length > 1 || AXIS_WORDS.has(text.toLowerCase()) || /\bppm\b/.test(text);

/** The compound a short line of a spectrum's page names ("2a", "(S)-3", "3 in CDCl3"), '' for none: a plain number only on its own, and never in an axis. */
function idOfLine(L: Line, ids: string[]): string {
  const text = plainSign(linePlain(L));
  if (!/^[\w′'\-\s()±+−,]{1,40}$/.test(text) || isAxisLine(text)) return '';
  const cid = findId(text, ids);
  // (a number with anything but a stereo prefix or a solvent beside it is an integral, a coupling constant or an atom's number)
  const beside = /^\d+$/.test(cid) ? text.replace(cid, '').replace(/\b(?:rac|rel|ent|RS|DL|D,L|compound|product|in|CDCl3|CD2Cl2|CD3OD|CD3CN|D2O|C6D6|THF|DMSO|acetone|d\d{1,2}|[RSEZ])\b/gi, '') : '';
  return /[\p{L}\p{N}]/u.test(beside) ? '' : cid;
}

/**
 * The numbers of a vertical axis among a page's lines: three or more, each alone on its line, one under another (their
 * right ends, left ends or middles at one place) and as far apart as their values are, which labels are not.
 */
function verticalAxis(lines: Line[]): Set<Line> {
  const out = new Set<Line>();
  const alone = lines.filter((L) => /^[-−]?\d+(?:\.\d+)?$/.test(linePlain(L))).slice(0, 1000).map((L) => {
    const x0 = Math.min(...L.spans.map((s) => s.x0)), x1 = Math.max(...L.spans.map((s) => s.x1));
    return { L, v: Number(linePlain(L).replace('−', '-')), y: L.base, x0, x1, mid: (x0 + x1) / 2 };
  });
  for (const side of ['x0', 'x1', 'mid'] as const) {
    const sorted = [...alone].sort((a, b) => a[side] - b[side]);
    for (let from = 0, i = 1; i <= sorted.length; i++) {
      if (i < sorted.length && sorted[i][side] - sorted[i - 1][side] <= 2) continue;
      const column = sorted.slice(from, i).sort((a, b) => a.y - b.y);
      from = i;
      // (the scale two neighbors make, or two with one other number between them, and the others on it)
      column.forEach((a, k) => {
        for (const b of column.slice(k + 1, k + 3)) {
          if (a.v === b.v || b.y - a.y < 4) continue;
          const on = column.filter((c) => Math.abs(a.y + ((c.v - a.v) * (b.y - a.y)) / (b.v - a.v) - c.y) <= 1.5);
          if (on.length >= 3) for (const { L } of on) out.add(L);
        }
      });
    }
  }
  return out;
}

/** Whether two lines stand one under another: their left ends, right ends or middles at one place. */
function inColumn(a: Line, b: Line): boolean {
  const ends = (L: Line): [number, number] => [minOf(L.spans.map((s) => s.x0)), maxOf(L.spans.map((s) => s.x1))];
  const [a0, a1] = ends(a), [b0, b1] = ends(b);
  return Math.abs(a0 - b0) <= 2 || Math.abs(a1 - b1) <= 2 || Math.abs(a0 + a1 - b0 - b1) <= 4;
}

/**
 * Whether the only compound a page still names once an axis's numbers are left out may be one more of the same series:
 * compounds' labels 1, 2 and 3 as far apart as an axis's numbers, and the 4 beside them. The page then names none.
 * More than four numbers are an axis (a 2D spectrum's 1 to 8 ppm), and the label beside them names the spectrum.
 */
function inSeries(cid: string, ticks: Set<Line>, ids: string[], own: Line[]): boolean {
  const values = [...new Set([...ticks].map(linePlain))];
  // ("4a", "4aa", "4A" and "4a′" go on after 1, 2 and 3 too, where they stand under them)
  const label = /^(\d+)([a-z]{0,3}['’′″]{0,2})$/i.exec(cid);
  if (label?.[2] && !own.some((L) => [...ticks].some((t) => inColumn(L, t)))) return false;
  if (!label || !values.length || values.length > 4 || !values.every((v) => ids.includes(v))) return false;
  const all = values.map(Number).sort((a, b) => a - b);
  const step = Math.min(...all.slice(1).map((v, i) => v - all[i]));
  return !all.includes(Number(label[1])) && all.some((v) => Math.abs(v - Number(label[1])) === step);
}

interface PageLines { lines: Line[]; height: number }

/**
 * A page's number among its lines: at the foot (with no axis below it, as a tick of the other axis can have), or
 * near the head or the foot when it goes up with the pages before and after it. "S3" at the head of a page can be
 * a compound: with a page number at the foot, or no page to compare with, it is.
 */
function pageNumbers({ lines, height }: PageLines, prev: PageLines | null, next: PageLines | null): Set<Line> {
  const plain = (L: Line): string => linePlain(L);
  const isNumber = (t: string): boolean => PAGE_NUMBER.test(t) || /^(?=[ivxl])x{0,3}(?:ix|iv|v?i{0,3})$/.test(t);
  const lowestAxis = Math.max(0, ...lines.filter((L) => isAxisLine(plain(L))).map((L) => L.base));
  const foot = lines.filter((L) => L.base > 0.9 * height && L.base > lowestAxis && isNumber(plain(L)));
  if (foot.length) return new Set(foot);
  const value = (t: string): number => Number(/\d+/.exec(t)?.[0] ?? NaN);
  const inStep = (L: Line, page: PageLines | null, by: number): boolean => !!page && page.lines.some((o) => Math.abs(o.base / page.height - L.base / height) < 0.02
    && stripDigits(plain(o)) === stripDigits(plain(L)) && value(plain(o)) === value(plain(L)) + by);
  return new Set(lines.filter((L) => (L.base < 0.12 * height || L.base > 0.85 * height) && PAGE_NUMBER.test(plain(L)) && (inStep(L, prev, -1) || inStep(L, next, 1))));
}

/** The type the ppm axis between `top` and `end` of a page tells ('' when there is none, or it is no axis in ppm). */
function typeOnPage(lines: Line[], top: number, end: number): string {
  const under = lines.filter((L) => L.base > top && L.base < end), own = under.map(linePlain);
  // (a second axis, f2: a 2D spectrum's, which the numbers of one axis don't tell)
  if (!own.some((t) => /\bppm\b/i.test(t)) || own.some((t) => /\bf2\b/i.test(t))) return '';
  // (the lowest evenly spaced numbers: not the peaks' own above the spectrum, however many)
  const axis = under.filter((L) => isAxis(linePlain(L))).reduce<Line | null>((a, b) => (a && a.base > b.base ? a : b), null);
  return axis ? typeFromAxis(numberLine(linePlain(axis))) : '';
}

/** The spectra on a PDF SI's spectrum pages: each page cut at its headers (one picture per spectrum, trimmed to its ink), with the compound the header names. */
export async function pdfSpectra(pdf: PdfPages, plan: ImportPlan, pages: number[], progress?: (done: number, total: number) => boolean | void): Promise<ImportedSpectrum[]> {
  const ids = plan.compounds.map((c) => c.cid).sort((a, b) => b.length - a.length);
  const out: ImportedSpectrum[] = [];
  // the lines and height of a page, a spectrum's or not (null: there is none, or it can't be read)
  const read = async (n: number): Promise<PageLines | null> => { try { return n < 1 ? null : { lines: toLines(await pdf.spans(n)), height: (await pdf.size(n))[1] }; } catch { return null; } };
  let last: [number, PageLines | null] = [-1, null];
  for (let k = 0; k < pages.length; k++) {
    const n = pages[k];
    if (progress?.(k, pages.length) === false) return out;      // (stopped)
    let spans, size;
    try { spans = await pdf.spans(n); size = await pdf.size(n); } catch { continue; }
    const [width, height, pageLeft = 0] = size;
    const lines = toLines(spans);
    const headers = lines.filter((L) => { const t = linePlain(L); return HEADER.test(t) && t.length < 160; });
    // (the pages before and after it in the SI tell its page number and its running foot)
    const before = last[0] === n - 1 ? last[1] : await read(n - 1);
    const after = await read(n + 1);
    last = [n, { lines, height }];
    const numbers = pageNumbers({ lines, height }, before, after);
    // (nor is a number of a vertical axis a compound's)
    const ticks = verticalAxis(lines);
    const pageIds = new Set(lines.filter((L) => !numbers.has(L) && !ticks.has(L)).map((L) => idOfLine(L, ids)).filter(Boolean));
    // ("Compound 4" or "4 in CDCl3" is a label for certain, a bare 4 may be one of the row)
    const [only] = pageIds;
    if (pageIds.size === 1 && inSeries(only, ticks, ids, lines.filter((L) => !numbers.has(L) && !ticks.has(L) && idOfLine(L, ids) === only)) && lines.every((L) => numbers.has(L) || ticks.has(L) || idOfLine(L, ids) !== only || linePlain(L) === only)) pageIds.clear();
    // (page numbers and footers, not the spectrum's own axis, which on a full-page spectrum is as low)
    const around = new Set([before, after].flatMap((p) => (p ? p.lines.filter((L) => L.base > 0.9 * p.height).map((L) => stripDigits(linePlain(L))) : [])));
    const bottomText = lines.filter((L) => L.base > 0.9 * height);
    const footers = bottomText.filter((L) => { const t = linePlain(L); return numbers.has(L) || (!isAxisLine(t) && !PAGE_NUMBER.test(t) && around.has(stripDigits(t))); });
    const own = bottomText.filter((L) => !footers.includes(L)).map((L) => Math.min(height, L.base + 0.4 * L.size + 2));
    const pageBottom = footers.length ? Math.min(...footers.map((L) => L.base - L.size)) : Math.max(height - 20, ...own);
    const heads = headers.length ? headers : [null];
    for (let h = 0; h < heads.length; h++) {
      const head = heads[h];
      const title = head ? linePlain(head).replace(/(\([—–]\)[—–]?)|\s*([—–])\s*/g, (_all, sign: string | undefined, dash: string) => sign ?? ` ${dash} `) : '';   // ("2a — ¹H NMR": a superscript's space is easily lost; not the sign of "(–)-4a")
      const top = head ? head.base + 0.3 * head.size : 20;
      const next = heads[h + 1];
      const end = next ? next.base - next.size - 2 : pageBottom - 2;
      if (end - top < 60) continue;
      let cut = null;
      // (the page's whole width, trimmed to the ink: a spectrum that is a picture or lines is wider than the page's text)
      try { cut = await pdf.cut(n, [pageLeft, top, pageLeft + width, end]); } catch { cut = null; }
      if (!cut) continue;
      let cid = title ? findId(title, ids) : '';
      let how = cid ? 'by the ID in its header' : '';
      if (!cid && pageIds.size === 1) [cid, how] = [[...pageIds][0], 'by the compound label on its page'];
      out.push(newSpectrum('pdf', cut.data, typeFromText(title) || typeOnPage(lines, top, end) || 'Other NMR', { cid, where: `page ${n}`, title, how, shows_structure: true, ext: cut.ext }));
    }
  }
  progress?.(pages.length, pages.length);
  return out;
}
