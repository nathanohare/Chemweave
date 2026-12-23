// The unit lengths are shown in: inches or centimeters, as Settings ▸ Canvas Page and Navigation ▸
// Units says. One choice for the rulers and every box that takes a length (Document mode's panels
// and ribbon, a spreadsheet's margins, the Print screen, an SI Project's page and tables). Any unit
// can be typed in a box that takes text; a bare number is in this one.

export type LengthUnit = 'in' | 'cm';

let unit: LengthUnit = 'in';
const watchers = new Set<() => void>();

/** The unit lengths are shown in now. */
export const lengthUnit = (): LengthUnit => unit;

/** Change it: the unit's name beside every field on the page changes, then what `onLengthUnit` was given runs. */
export function setLengthUnit(u: LengthUnit): void {
  if (u === unit) return;
  unit = u;
  if (typeof document !== 'undefined') showLengthUnits(document);
  for (const f of watchers) f();
}

/** Run `f` whenever the unit changes (fields that show a length show it again). */
export function onLengthUnit(f: () => void): void { watchers.add(f); }

/** The tips as written, for inches. */
const tips = new WeakMap<Element, string>();

/**
 * Name the unit in use in every `data-length-unit` part of `root`: one with "tip" in its tooltip
 * (written for inches, "0.75 in top and bottom" or "in inches (or type cm, mm or pt)"), any other
 * as its text. Ribbons built from HTML call it once built.
 */
export function showLengthUnits(root: ParentNode): void {
  for (const el of root.querySelectorAll<HTMLElement>('[data-length-unit]')) {
    if (el.dataset.lengthUnit !== 'tip') { el.textContent = unit; continue; }
    // (the ribbon's own tooltips keep the title in data-tip-title: tool-tip.ts)
    const at = el.hasAttribute('title') ? 'title' : 'data-tip-title';
    const own = tips.get(el) ?? el.getAttribute(at);
    if (!own) continue;
    tips.set(el, own);
    el.setAttribute(at, unit === 'in' ? own : own.replace('in inches (or type cm,', 'in centimeters (or type in,')
      .replace(/\b(\d+(?:\.\d+)?) in\b/g, (_all, n: string) => inchesText(Number(n))));
  }
}

/** A label that ends in "(in)" as nodes, its unit following the setting: "Width (cm)". Other labels as they are. */
export function unitLabel(label: string): (Node | string)[] {
  if (!label.endsWith(' (in)')) return [label];
  const s = document.createElement('span');
  s.setAttribute('data-length-unit', '');
  s.textContent = unit;
  return [label.slice(0, -3), s, ')'];
}

const PER_INCH: Record<LengthUnit, number> = { in: 1, cm: 2.54 };

/** A length kept in inches, as a number in the unit shown (to a hundredth). */
export const inchesShown = (inches: number): string => String(Math.round(inches * PER_INCH[unit] * 100) / 100);

/**
 * What a box made with inchesShown says, in inches. A box left as it was gives `was` itself (what is
 * shown is rounded, so reading it back would change the length); null when it holds no number.
 */
export function inchesRead(text: string, was: number): number | null {
  if (text.trim() === inchesShown(was)) return was;
  const v = text.trim() === '' ? NaN : Number(text.trim().replace(',', '.'));
  // (to a millionth of an inch: 5.08 cm is 2, not 2.0000000000000004)
  return Number.isFinite(v) ? Math.round((v / PER_INCH[unit]) * 1e6) / 1e6 : null;
}

/** The same for a length kept in centimeters (an SI Project's picture widths and gaps). */
export const cmShown = (cm: number): string => inchesShown(cm / 2.54);
export function cmRead(text: string, was: number): number | null {
  if (text.trim() === cmShown(was)) return was;
  const inches = inchesRead(text, NaN);
  return inches === null || !Number.isFinite(inches) ? null : Math.round(inches * 2.54 * 1e4) / 1e4;
}

/** A length kept in inches moved to the nearest step a drag stops at: 0.05 in, or 0.1 cm. */
export const inchesStep = (inches: number): number => (unit === 'in' ? Math.round(inches * 20) / 20 : Math.round((Math.round(inches * 25.4) / 25.4) * 1e6) / 1e6);

/** A length kept in inches with its unit, as in a sentence: "0.25 in", "0.64 cm". */
export const inchesText = (inches: number): string => `${inchesShown(inches)} ${unit}`;
