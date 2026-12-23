// Physical diagram dimensions in inches, millimeters, points, or pixels
// (1 in = 72 pt = 25.4 mm = 96 px; 1 px = 0.75 pt),
// shared across the Energy Diagram, Diagram, TLC Plate, Gel, and Smart Scheme controls.

import { lengthUnit } from './length-unit';

export type SizeUnit = 'in' | 'mm' | 'pt' | 'px';

const PT_PER_IN = 72;
const MM_PER_IN = 25.4;
const PX_PER_IN = 96;
const STORAGE_KEY = 'chemweave.diagramSizeUnit';

/** As last picked in one of these windows (none yet: the unit of Settings ▸ Canvas Page and Navigation). */
let memUnit: SizeUnit | null = null;

function isSizeUnit(v: string | null | undefined): v is SizeUnit {
  return v === 'in' || v === 'mm' || v === 'pt' || v === 'px';
}

/** Preferred physical unit remembered across diagram dialogs (until one is picked, inches or millimeters as the Units setting says). */
export function getSizeUnit(): SizeUnit {
  try {
    const stored = typeof localStorage !== 'undefined' ? localStorage.getItem(STORAGE_KEY) : null;
    if (isSizeUnit(stored)) {
      memUnit = stored;
      return stored;
    }
  } catch {
    // localStorage may be unavailable in restricted contexts
  }
  return memUnit ?? (lengthUnit() === 'cm' ? 'mm' : 'in');
}

/** Save the preferred physical unit in module state and localStorage. */
export function setSizeUnit(unit: SizeUnit): void {
  memUnit = unit;
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(STORAGE_KEY, unit);
  } catch {
    // ignore storage errors
  }
}

/** Convert points (1/72 in) to `unit`. */
export function ptToUnit(pt: number, unit: SizeUnit): number {
  if (unit === 'in') return pt / PT_PER_IN;
  if (unit === 'mm') return (pt * MM_PER_IN) / PT_PER_IN;
  if (unit === 'px') return (pt * PX_PER_IN) / PT_PER_IN;
  return pt;
}

/** Convert a value in `unit` back to points (1/72 in). */
export function unitToPt(val: number, unit: SizeUnit): number {
  if (unit === 'in') return val * PT_PER_IN;
  if (unit === 'mm') return (val * PT_PER_IN) / MM_PER_IN;
  if (unit === 'px') return (val * PT_PER_IN) / PX_PER_IN;
  return val;
}

/** The longest side of a page or figure typed in a window: 200 inches, the most a PDF page has (ISO 32000-1, Annex C). */
export const MAX_SIDE_PT = 14400;

/** Format a point dimension cleanly for display in `unit`. */
export function formatSizeVal(pt: number, unit: SizeUnit): string {
  if (unit === 'pt') return String(Math.round(pt));
  if (unit === 'px') return String(Math.round(ptToUnit(pt, 'px')));
  if (unit === 'mm') return (Math.round(ptToUnit(pt, 'mm') * 10) / 10).toString();
  return (Math.round(ptToUnit(pt, 'in') * 100) / 100).toString();
}

function stepFor(unit: SizeUnit): string {
  return unit === 'in' ? '0.05' : unit === 'mm' || unit === 'px' ? '1' : 'any';
}

function parsePositive(raw: string): number | null {
  const s = raw.trim().replace(/[−–]/g, '-').replace(',', '.');
  const v = Number(s);
  return s !== '' && Number.isFinite(v) && v > 0 ? v : null;
}

export interface BindSizeOptions {
  /** Include CSS pixels (`px`, 96 DPI: 1 px = 0.75 pt) in the unit selector. */
  includePx?: boolean;
  /** Explicit ordered list of units to expose in the selector (overrides `includePx`). */
  units?: readonly SizeUnit[];
}

/**
 * Bind width/height inputs and a unit `<select>` (`in` / `mm` / `pt`, plus optional `px`) to an exact internal `{ wPt, hPt }` pair.
 * Switching units reformats the displayed numbers without rounding drift or destructive size changes.
 */
export function bindSizeInputs(
  wInput: HTMLInputElement,
  hInput: HTMLInputElement,
  unitSelect: HTMLSelectElement,
  initialW: number,
  initialH: number,
  minPt: { w: number; h: number },
  onChange: () => void,
  opts?: boolean | BindSizeOptions,
): { getPt(): { w: number; h: number }; setPt(w: number, h: number): void } {
  const includePx = typeof opts === 'boolean' ? opts : !!opts?.includePx;
  const units: readonly SizeUnit[] = typeof opts === 'object' && opts?.units?.length
    ? opts.units
    : includePx
      ? ['in', 'mm', 'pt', 'px']
      : ['in', 'mm', 'pt'];
  unitSelect.innerHTML = '';
  for (const u of units) unitSelect.append(new Option(u, u));
  if (!unitSelect.getAttribute('aria-label')) unitSelect.setAttribute('aria-label', 'Size unit');
  // Prevent fractional converted values (e.g. 4.17 in with step 0.05) from blocking form.requestSubmit().
  if (wInput.form) wInput.form.noValidate = true;

  const preferred = getSizeUnit();
  let unit: SizeUnit = units.includes(preferred) ? preferred : units[0];
  let wPt = Math.max(minPt.w, initialW);
  let hPt = Math.max(minPt.h, initialH);

  const sync = (): void => {
    unitSelect.value = unit;
    const step = stepFor(unit);
    wInput.step = step;
    hInput.step = step;
    wInput.min = formatSizeVal(minPt.w, unit);
    hInput.min = formatSizeVal(minPt.h, unit);
    wInput.value = formatSizeVal(wPt, unit);
    hInput.value = formatSizeVal(hPt, unit);
  };

  sync();

  unitSelect.addEventListener('change', (e) => {
    e.stopPropagation();
    const next = unitSelect.value;
    if (!isSizeUnit(next) || !units.includes(next)) return;
    unit = next;
    setSizeUnit(unit);
    sync();
  });

  wInput.addEventListener('input', () => {
    const v = parsePositive(wInput.value);
    if (v !== null) wPt = Math.min(MAX_SIDE_PT, Math.max(minPt.w, unitToPt(v, unit)));
    onChange();
  });

  hInput.addEventListener('input', () => {
    const v = parsePositive(hInput.value);
    if (v !== null) hPt = Math.min(MAX_SIDE_PT, Math.max(minPt.h, unitToPt(v, unit)));
    onChange();
  });

  // (a size out of range, or what is no size, is shown as the one used, once it is typed)
  for (const [el, least] of [[wInput, minPt.w], [hInput, minPt.h]] as const) el.addEventListener('change', () => {
    const v = parsePositive(el.value), pt = v === null ? null : unitToPt(v, unit);
    if (pt === null || pt > MAX_SIDE_PT || pt < least) el.value = formatSizeVal(el === wInput ? wPt : hPt, unit);
  });

  return {
    getPt: () => ({ w: Math.max(minPt.w, wPt), h: Math.max(minPt.h, hPt) }),
    setPt: (w: number, h: number) => {
      wPt = Math.max(minPt.w, w);
      hPt = Math.max(minPt.h, h);
      sync();
    },
  };
}
