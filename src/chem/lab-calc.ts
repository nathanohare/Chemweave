// The sums of a bench calculator: mass, moles and volume of a compound (neat or as a solution),
// how much to weigh out to make a solution, and dilutions (c1·V1 = c2·V2). Pure arithmetic, so the
// window and the tests share it. Units inside are mg, mmol, mL, mol/L (M) and g/mL.

import { after } from '../regex-behind';

export type Given = 'mass' | 'mmol' | 'volume' | 'solution';

export interface AmountInput {
  /** Molecular weight, g/mol. */
  mw: number;
  /** Density of the neat liquid, g/mL (for the volume to measure out). */
  density?: number;
  /** Concentration of a solution of it, mol/L (for the volume of solution). */
  molarity?: number;
  /** Purity or weight percent, 1–100 (100 when left out): a 95 % reagent needs 1/0.95 the mass. */
  purity?: number;
  /** Which quantity was typed, and its value (mg, mmol, mL neat or mL of solution). */
  given: Given;
  value: number;
  /** Equivalents relative to a limiting reagent (with limitingMmol, gives the mmol). */
  equiv?: number;
}

export interface Amounts {
  /** Mass to weigh, mg (of the reagent as bought, so purity included). */
  massMg: number;
  mmol: number;
  /** Volume of the neat liquid, mL, when a density is known. */
  neatMl?: number;
  /** Volume of the solution, mL, when a molarity is known. */
  solutionMl?: number;
}

const ok = (x: number | undefined): x is number => x !== undefined && Number.isFinite(x) && x > 0;

/** Every quantity from the one typed. Null when it can't be worked out (no MW for a mass, say, or a
 *  purity of 0 % or less, which no amount makes up; a purity left out is 100 %). */
export function amounts(a: AmountInput): Amounts | null {
  if (a.purity !== undefined && !ok(a.purity)) return null;
  const purity = a.purity !== undefined ? Math.min(a.purity, 100) / 100 : 1;
  if (!Number.isFinite(a.value) || a.value < 0) return null;
  let mmol: number;
  switch (a.given) {
    case 'mmol': mmol = a.value; break;
    case 'mass': if (!ok(a.mw)) return null; mmol = (a.value * purity) / a.mw; break;
    case 'volume': if (!ok(a.mw) || !ok(a.density)) return null; mmol = (a.value * a.density * 1000 * purity) / a.mw; break;
    case 'solution': if (!ok(a.molarity)) return null; mmol = a.value * a.molarity; break;
  }
  const out: Amounts = { massMg: ok(a.mw) ? (mmol * a.mw) / purity : NaN, mmol };
  if (ok(a.density) && ok(a.mw)) out.neatMl = out.massMg / 1000 / a.density;
  if (ok(a.molarity)) out.solutionMl = mmol / a.molarity;
  return out;
}

/** Millimoles of a reagent used at these equivalents of a limiting reagent. */
export const equivMmol = (limitingMmol: number, equiv: number): number => limitingMmol * equiv;

/** Mass (mg) to weigh out for this volume (mL) of a solution at this molarity (M); NaN when any of them is zero or less, which is no solution. */
export function solutionMass(molarity: number, volumeMl: number, mw: number, purity = 100): number {
  if (!ok(molarity) || !ok(volumeMl) || !ok(mw) || !ok(purity)) return NaN;
  return (molarity * volumeMl * mw) / (Math.min(purity, 100) / 100);
}

export interface Dilution { c1?: number; v1?: number; c2?: number; v2?: number }

/**
 * c1·V1 = c2·V2 with one of the four left out: returns all four, or null when not exactly one is
 * missing, a value given is not positive, or the result is not positive. Any units, as long as
 * each pair matches. A value typed as 0 is a value given, not the one to work out.
 */
export function dilution(d: Dilution): Required<Dilution> | null {
  const keys = ['c1', 'v1', 'c2', 'v2'] as const;
  const missing = keys.filter((k) => d[k] === undefined || Number.isNaN(d[k]));
  if (missing.length !== 1) return null;
  if (keys.some((k) => k !== missing[0] && !ok(d[k]))) return null;
  const { c1, v1, c2, v2 } = d;
  const solved: Required<Dilution> = { c1: c1 ?? 0, v1: v1 ?? 0, c2: c2 ?? 0, v2: v2 ?? 0 };
  switch (missing[0]) {
    case 'c1': solved.c1 = (c2! * v2!) / v1!; break;
    case 'v1': solved.v1 = (c2! * v2!) / c1!; break;
    case 'c2': solved.c2 = (c1! * v1!) / v2!; break;
    case 'v2': solved.v2 = (c1! * v1!) / c2!; break;
  }
  return Number.isFinite(solved[missing[0]]) && solved[missing[0]] > 0 ? solved : null;
}

/** A number for a box: 4 significant figures, without trailing zeros or exponent for lab sizes. */
export function show(x: number | undefined): string {
  if (x === undefined || !Number.isFinite(x)) return '';
  if (x === 0) return '0';
  const digits = Math.max(0, 3 - Math.floor(Math.log10(Math.abs(x))));
  // (four figures however small: a 2 nM concentration is 2e-9 mol/L, not 0)
  return String(Number(x.toFixed(Math.min(digits, 100))));
}

/** Lower plain formula digits to Unicode subscripts: C7H6O -> C₇H₆O. */
export function subscriptFormula(label: string): string {
  return label.replace(after(/(\d+)/g, /[A-Za-z)]/), (d) => [...d].map((c) => '₀₁₂₃₄₅₆₇₈₉'[Number(c)]).join(''));
}

/** One calculation kept in the Lab Calculator's history, to copy or print with others. */
export interface CalcHistoryItem {
  id: number;
  kind: 'amounts' | 'solution' | 'dilution';
  /** Compound formula/name or calculation heading (already formatted with subscripts). */
  heading: string;
  /** Main bench readout (such as "2 mmol → 212.2 mg · 0.2033 mL neat"). */
  summary: string;
  /** Optional extra context (such as "MW 106.12 g/mol · 95% purity · 1.2 equiv"). */
  detail?: string;
  /** Optional SVG data URL of the 2-D chemical structure, for hover tooltips and printing. */
  picture?: string;
}

/** Plain-text bench notes for one or more saved calculations (for clipboard copy). */
export function formatHistoryText(items: readonly CalcHistoryItem[]): string {
  return items
    .map((it, i) => `${i + 1}. ${it.heading}: ${it.summary}${it.detail ? ` (${it.detail})` : ''}`)
    .join('\n');
}

const escHtml = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

const PRINT_TABLE_MAX_PT = 620;

function estimatePrintRowPt(it: CalcHistoryItem): number {
  const hasPic = Boolean(it.picture && it.picture.startsWith('data:image/svg+xml'));
  // the heading wraps at about 28 characters in its 160 pt column
  const headPt = Math.max(1, Math.ceil(it.heading.length / 28)) * 14 + (hasPic ? 38 : 0);
  const sumLines = Math.max(1, Math.ceil(it.summary.length / 52));
  const detLines = it.detail ? Math.max(1, Math.ceil(it.detail.length / 62)) : 0;
  const bodyPt = sumLines * 16 + (detLines ? 2 + detLines * 13 : 0);
  return 12 + Math.max(headPt, bodyPt);
}

/** Letter-size (612 × 792 pt) printable HTML pages for saved Lab Calculator calculations. */
export function formatHistoryPrintPages(items: readonly CalcHistoryItem[], perPage?: number): string[] {
  if (!items.length) return [];
  const maxRows = perPage !== undefined ? Math.max(1, Math.floor(perPage)) : 16;
  const chunks: { it: CalcHistoryItem; n: number }[][] = [];
  let cur: { it: CalcHistoryItem; n: number }[] = [];
  let usedPt = 0;
  items.forEach((it, i) => {
    const rowPt = estimatePrintRowPt(it);
    if (cur.length >= maxRows || (cur.length > 0 && usedPt + rowPt > PRINT_TABLE_MAX_PT)) {
      chunks.push(cur);
      cur = [];
      usedPt = 0;
    }
    cur.push({ it, n: i + 1 });
    usedPt += rowPt;
  });
  if (cur.length) chunks.push(cur);
  const pages: string[] = [];
  const total = chunks.length;
  for (let p = 0; p < total; p++) {
    const rows = chunks[p].map(({ it, n }) => {
      const picCell = it.picture && it.picture.startsWith('data:image/svg+xml')
        ? `<img src="${escHtml(it.picture)}" alt="" style="display:block;max-width:54pt;max-height:34pt;margin-top:2pt;" />`
        : '';
      return `<tr>
        <td style="padding:6pt 8pt 6pt 0;color:#555;vertical-align:top;white-space:nowrap;">${n}.</td>
        <td style="padding:6pt 10pt 6pt 0;font-weight:600;vertical-align:top;width:160pt;overflow-wrap:anywhere;">${escHtml(it.heading)}${picCell}</td>
        <td style="padding:6pt 0;vertical-align:top;">
          <div style="font-weight:500;">${escHtml(it.summary)}</div>
          ${it.detail ? `<div style="font-size:8.5pt;color:#555;margin-top:1.5pt;">${escHtml(it.detail)}</div>` : ''}
        </td>
      </tr>`;
    }).join('');
    pages.push(`<div style="box-sizing:border-box;width:612pt;height:792pt;padding:48pt 54pt;background:#fff;color:#111;font:10pt/1.4 'IBM Plex Sans',Segoe UI,Arial,sans-serif;">
      <div style="display:flex;justify-content:space-between;align-items:baseline;border-bottom:1.2pt solid #111;padding-bottom:6pt;margin-bottom:12pt;">
        <strong style="font-size:13pt;">Lab Calculator Notes</strong>
        <span style="font-size:8.5pt;color:#555;">${total > 1 ? `Page ${p + 1} of ${total}` : `${items.length} calculation${items.length === 1 ? '' : 's'}`}</span>
      </div>
      <table style="width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums;">
        <tbody>${rows}</tbody>
      </table>
    </div>`);
  }
  return pages;
}
