// The Physical Constants table and the compound records behind it and the pKa in Water table, made
// from compounds-data.json (built by scripts/kb/build-compounds.mjs from public-domain US
// government records via PubChem).

import data from './compounds-data.json';
import type { Cell, KbSource, KbTable } from './tables';
import { guardedAt } from '../regex-behind';

/** A value as its source gives it, with the source's short name. */
export interface Sourced { text: string; source: string }

/** One compound's physical data, each value with the source it came from. */
export interface CompoundRecord {
  name: string;
  cid: number;
  formula: string | null;
  mw: number | null;
  smiles: string | null;
  vp: Sourced | null;
  bp: Sourced | null;
  mp: Sourced | null;
  density: Sourced | null;
  flash: Sourced | null;
  /** pKa in water, as the source gives it. */
  pka?: Sourced | null;
}

export const COMPOUND_RECORDS = (data as unknown as { compounds: CompoundRecord[] }).compounds;

/** Vapour pressure in mmHg from texts like "0.677 mm Hg at 25 °C", "65 Pa", "1.2 kPa", "1 atm". */
export function vpMmHg(text: string): number | null {
  const m = /(\d[\d,]*(?:\.\d+)?(?:\s*[xX×]\s*10\s*[-+−]?\d+|e[-+]?\d+)?)\s*(mm ?Hg|mmHg|torr|kPa|Pa|atm|bar|psi)\b/i.exec(text);
  if (!m) return null;
  const s = m[1].replace(/,/g, '').replace(/\s/g, '');
  const sci = /^([\d.]+)[xX×]10([-+−]?\d+)$/.exec(s);
  const v = sci ? Number(sci[1]) * 10 ** Number(sci[2].replace('−', '-')) : Number(s);
  const u = m[2].toLowerCase().replace(/\s/g, '');
  const f = u === 'mmhg' || u === 'torr' ? 1 : u === 'kpa' ? 7.50062 : u === 'pa' ? 0.00750062 : u === 'atm' ? 760 : u === 'bar' ? 750.062 : 51.7149;
  return Number.isFinite(v) ? v * f : null;
}

/** A number with sensible significant figures: 0.0012, 0.68, 7.3, 162, 90,000; below 0.001 as 9.8 × 10⁻¹¹ (it was rounded to 0). */
export function sig(n: number): string {
  if (n === 0 || !Number.isFinite(n)) return String(n);
  const a = Math.abs(n);
  if (a < 1e-3) {
    // (from toExponential, which carries 9.96 × 10⁻⁵ to 1.0e-4 and never makes a power of ten too small to hold, as 10 ** −324 is)
    const [mant, pow] = a.toExponential(1).split('e');
    // (0.000996 rounds to 1.0e-3: written as 0.001 is, not 1 × 10⁻³)
    if (pow === '-3') return `${n < 0 ? '−' : ''}0.001`;
    const raised = pow.replace(/^\+/, '').replace(/[-\d]/g, (c) => (c === '-' ? '⁻' : '⁰¹²³⁴⁵⁶⁷⁸⁹'[Number(c)]));
    return `${n < 0 ? '−' : ''}${Number(mant)} × 10${raised}`;
  }
  const d = a >= 100 ? 0 : a >= 10 ? 1 : a >= 1 ? 2 : Math.min(6, 1 - Math.floor(Math.log10(a)));
  const r = a >= 1000 ? Math.round(n / 10 ** (Math.floor(Math.log10(a)) - 1)) * 10 ** (Math.floor(Math.log10(a)) - 1) : Number(n.toFixed(d));
  return r.toLocaleString('en-US', { maximumFractionDigits: d });
}

/** "−95 °C" style text cut to its first value, with any note dropped. */
export function short(text: string | undefined): string | null {
  if (!text) return null;
  const t = text.replace(/\s+/g, ' ').trim();
  const cut = t.split(guardedAt(/[;(,]/, (at, s) => /(?:°C|°F|g\/cu cm|g\/mL|g\/cm3)$/.test(s.slice(Math.max(0, at - 8), at))))[0].trim();
  return cut.length > 48 ? cut.slice(0, 46).trimEnd() + '…' : cut;
}

function links(r: CompoundRecord): KbSource[] {
  return [
    { label: 'PubChem', url: `https://pubchem.ncbi.nlm.nih.gov/compound/${r.cid}` },
    { label: 'EROS', url: `https://onlinelibrary.wiley.com/action/doSearch?AllField=${encodeURIComponent(r.name)}&SeriesKey=10.1002%2F047084289X` },
  ];
}

const byCid = new Map(COMPOUND_RECORDS.map((r) => [r.cid, r]));
/** Records loaded later (the big table) get their row links too. */
export function registerRecords(records: CompoundRecord[]): void {
  for (const r of records) if (!byCid.has(r.cid)) byCid.set(r.cid, r);
}
const rowLinks = (row: Record<string, Cell>): KbSource[] => {
  const r = byCid.get(Number(row.cid));
  return r ? links(r) : [];
};

/** A Physical Constants row. */
export function constantsRow(r: CompoundRecord): Record<string, Cell> {
  const vp = r.vp ? vpMmHg(r.vp.text) : null;
  const src = [['mp', r.mp], ['bp', r.bp], ['density', r.density], ['flash point', r.flash], ['VP', r.vp]].filter(([, v]) => v).map(([k, v]) => `${k} ${(v as { source: string }).source}`).join('; ');
  return {
    cid: r.cid, name: r.name, formula: r.formula, mw: r.mw === null ? null : Number(r.mw.toFixed(2)),
    mp: short(r.mp?.text), bp: short(r.bp?.text), density: short(r.density?.text), flash: short(r.flash?.text),
    vp: vp === null ? null : vp > 760 ? 'gas' : sig(vp), smiles: r.smiles, sources: src || null,
  };
}

/** Molar mass, melting and boiling points, density, flash point and vapour pressure. */
export const PHYSICAL_CONSTANTS: KbTable = {
  id: 'physical-constants',
  title: 'Physical Constants',
  about: 'Melting and boiling points, density, flash point and vapor pressure of common reagents and solvents, each from the source named in the last column.',
  columns: [
    { key: 'name', label: 'Compound' },
    { key: 'formula', label: 'Formula' },
    { key: 'mw', label: 'MW (g/mol)', numeric: true },
    { key: 'mp', label: 'mp', numeric: true },
    { key: 'bp', label: 'bp', numeric: true },
    { key: 'density', label: 'Density', numeric: true },
    { key: 'flash', label: 'Flash point', numeric: true },
    { key: 'vp', label: 'VP (mmHg, ~25 °C)', numeric: true },
    { key: 'sources', label: 'Sources' },
  ],
  rows: COMPOUND_RECORDS.map(constantsRow).sort((a, b) => String(a.name).localeCompare(String(b.name))),
  sources: [
    { label: 'Hazardous Substances Data Bank, NIOSH, NOAA CAMEO and OSHA, via PubChem', url: 'https://pubchem.ncbi.nlm.nih.gov/' },
    { label: 'Formula and molar mass computed by PubChem' },
  ],
  links: rowLinks,
};
