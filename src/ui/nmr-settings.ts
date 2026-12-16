// The NMR prediction settings (Settings ▸ NMR Prediction), kept in this computer's local storage
// like the panel's own choices (solvent, nucleus, quality).

export type RangeNucleus = '1H' | '13C';

/** Where a spectrum is drawn from and to (ppm) before any peak outside it widens it. */
export const DEFAULT_RANGE: Record<RangeNucleus, { lo: number; hi: number }> = { '1H': { lo: -0.5, hi: 10 }, '13C': { lo: -5, hi: 200 } };

const get = (k: string): string | null => { try { return localStorage.getItem(k); } catch { return null; } };
const put = (k: string, v: string | null): void => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* not remembered */ } };

/** Predict as soon as a structure is selected (off: the NMR section stays closed until it is opened). */
export function nmrAutoPredict(): boolean { return get('ci-nmr-auto') === '1'; }
export function setNmrAutoPredict(v: boolean): void { put('ci-nmr-auto', v ? '1' : '0'); }

/** Whether a typed or stored end of a range is a ppm number: no hexadecimal, octal or binary one ("0x10" is 16 to Number). */
const asPpm = (t: string | null): number => (t === null || t.trim() === '' || /^\s*[-+]?0[xXoObB]/.test(t) ? NaN : Number(t));

export function nmrRange(nuc: RangeNucleus): { lo: number; hi: number } {
  const lo = asPpm(get(`ci-nmr-${nuc}-lo`)), hi = asPpm(get(`ci-nmr-${nuc}-hi`));
  const d = DEFAULT_RANGE[nuc];
  const okLo = Number.isFinite(lo), okHi = Number.isFinite(hi);
  const r = { lo: okLo ? lo : d.lo, hi: okHi ? hi : d.hi };
  return r.hi > r.lo && Math.abs(r.lo) <= MAX_PPM && Math.abs(r.hi) <= MAX_PPM ? r : { ...d };
}
/** The farthest a range's end can be from 0 ppm (no 1H or 13C shift comes near; a typed 1e9 kept every redraw busy). */
export const MAX_PPM = 1000;
/** Everything wrong with a typed range ('number': an end that is empty or not a number; 'order': the
 *  first number isn't lower than the second; 'far': an end is more than MAX_PPM from 0, Infinity
 *  ("1e400") included), so a range with two problems says both. Empty when it can be kept. */
export function nmrRangeProblems(lo: string, hi: string): ('number' | 'order' | 'far')[] {
  // (an empty box is 0 to Number, so it is read as missing first, and so is "0x10" (16 to Number: a hexadecimal, octal or binary number is no ppm value); only NaN is no number)
  const ends = [lo, hi].map(asPpm);
  const out: ('number' | 'order' | 'far')[] = [];
  if (ends.some(Number.isNaN)) out.push('number');
  else if (ends[0] >= ends[1]) out.push('order');
  // (a far end counts even when the other end is missing)
  if (ends.some((x) => Math.abs(x) > MAX_PPM)) out.push('far');
  return out;
}
/** What NMR Settings says about the ranges it didn't keep (by nucleus, the lists of each kind of
 *  problem from nmrRangeProblems: `blank` 'number', `bad` 'order', `far`): one sentence for each
 *  nucleus that joins its reasons, so none hides another; '' for none. */
export function nmrRangeMessage(bad: readonly string[], far: readonly string[], blank: readonly string[] = []): string {
  const out: string[] = [];
  for (const nuc of ['1H', '13C']) {
    const reasons: string[] = [];
    if (blank.includes(nuc)) reasons.push('both ends must be numbers');
    if (bad.includes(nuc)) reasons.push('the first number must be lower than the second');
    if (far.includes(nuc)) reasons.push(`each end must be within ${MAX_PPM} ppm of 0`);
    if (reasons.length) out.push(`The ${nuc === '1H' ? '¹H' : '¹³C'} range wasn't changed: ${reasons.join(', and ')}.`);
  }
  return out.join(' ');
}
/** How long the note on ranges not kept stays up, in ms: longer when it says more than one sentence (one for each nucleus with a problem). */
export function nmrRangeNoteMs(bad: readonly string[], far: readonly string[], blank: readonly string[] = []): number {
  return ['1H', '13C'].filter((nuc) => bad.includes(nuc) || far.includes(nuc) || blank.includes(nuc)).length > 1 ? 9000 : 6000;
}
export function setNmrRange(nuc: RangeNucleus, lo: number, hi: number): void {
  const d = DEFAULT_RANGE[nuc];
  lo = Math.max(-MAX_PPM, Math.min(MAX_PPM, lo));
  hi = Math.max(-MAX_PPM, Math.min(MAX_PPM, hi));
  const same = lo === d.lo && hi === d.hi;
  put(`ci-nmr-${nuc}-lo`, same ? null : String(lo));
  put(`ci-nmr-${nuc}-hi`, same ? null : String(hi));
}

/** The range for a set of shifts: the setting, widened to take in any shift past either end. */
export function rangeFor(nuc: RangeNucleus, shifts: number[]): { lo: number; hi: number } {
  let { lo, hi } = nmrRange(nuc);
  const m = nuc === '1H' ? 0.5 : 10;
  for (const x of shifts) {
    if (!Number.isFinite(x)) continue;
    if (x + m / 2 > hi) hi = Math.ceil((x + m) / m) * m;
    if (x - m / 2 < lo) lo = Math.floor((x - m) / m) * m;
  }
  // (a shift far outside any 1H or 13C range, as from a mistyped measured peak, widens it no further than MAX_PPM)
  return { lo: Math.max(-MAX_PPM, lo), hi: Math.min(MAX_PPM, hi) };
}

/** What the Spectrum window writes over each predicted peak, and how. */
export interface PeakLabels {
  /** The atoms (as in the list's Atoms column), the shift (a range for "m"), the multiplicity, the number of H, the J values. */
  label: boolean; shift: boolean; mult: boolean; count: boolean; j: boolean;
  /** Font size, px. */
  size: number;
  /** Stacked over each peak; on one line along the top with a line down to the peak; or upright over each peak. */
  place: 'above' | 'top' | 'upright';
  /** Only the first part shows; hovering a peak shows the rest. */
  hover: boolean;
}

export const DEFAULT_PEAK_LABELS: PeakLabels = { label: false, shift: false, mult: true, count: true, j: false, size: 10, place: 'above', hover: false };

export function peakLabels(): PeakLabels {
  try {
    const v = JSON.parse(get('ci-nmr-peak-labels') ?? 'null') as Partial<PeakLabels> | null;
    if (!v || typeof v !== 'object') return { ...DEFAULT_PEAK_LABELS };
    const out = { ...DEFAULT_PEAK_LABELS, ...v };
    if (!(out.size >= 6 && out.size <= 24)) out.size = DEFAULT_PEAK_LABELS.size;
    if (!['above', 'top', 'upright'].includes(out.place)) out.place = 'above';
    return out;
  } catch { return { ...DEFAULT_PEAK_LABELS }; }
}
export function setPeakLabels(v: PeakLabels): void { put('ci-nmr-peak-labels', JSON.stringify(v)); }

/** The color of the spectrum trace (Settings ▸ NMR Prediction): maroon as in many NMR
 *  programs (as it comes), or dark blue. Each is a theme color (lighter in the dark theme); pictures use the paper color. */
export type TraceColor = 'blue' | 'maroon';
export function nmrTraceColor(): TraceColor { return get('ci-nmr-trace') === 'blue' ? 'blue' : 'maroon'; }
export function setNmrTraceColor(v: TraceColor): void { put('ci-nmr-trace', v === 'blue' ? 'blue' : null); }
/** The trace on white paper (Copy as Picture, Insert on Canvas). */
export const TRACE_ON_PAPER: Record<TraceColor, string> = { blue: '#1b3f9c', maroon: '#800000' };
