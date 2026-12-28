// Formatting on part of a cell's text (issue #503): a word or two bold, italic or underlined, as
// Excel keeps it when part of the text is selected while typing and made bold. The text is kept
// as runs, each with its own look on top of the cell's; only typed text has them (a formula's or
// a number's answer has one look throughout, as in Excel).

import { readTyped } from './values';
import { chemPieces } from './cell-text';

/**
 * How a run differs from the rest of its cell: bold: true on a plain cell, or bold: false for
 * a word left plain in a bold cell. Unset parts are the cell's.
 */
export interface RunLook {
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  /** The underline's kind, by Excel's name (double, singleAccounting, doubleAccounting; 'single' over a cell underlined otherwise). */
  ukind?: string;
  strike?: boolean;
  /** Text colour, "#rrggbb". */
  color?: string;
  /** Lowered or raised (Format Cells > Font > Subscript, Superscript); 'base' is on the line in a
   *  cell that is lowered or raised, as Excel keeps a run written without vertAlign. */
  pos?: 'sub' | 'sup' | 'base';
  font?: string;
  /** Font size in points. */
  size?: number;
  /**
   * The run's formatting as an Excel file had it, when it had more than is shown here (a theme
   * colour, a character set, an outline...): JSON of the rPr and the look it went with, written
   * back while the run still looks so (io/xlsx.ts).
   */
  xr?: string;
}

export interface TextRun extends RunLook {
  text: string;
}

/** The looks a selection can be given while typing, with a key. */
export type ToggleLook = 'bold' | 'italic' | 'underline' | 'strike';

const KEYS: (keyof RunLook)[] = ['bold', 'italic', 'underline', 'ukind', 'strike', 'color', 'pos', 'font', 'size', 'xr'];

/** A look without its unset parts. */
export function cleanLook(l: RunLook | undefined): RunLook {
  const out: RunLook = {};
  if (!l) return out;
  for (const k of KEYS) {
    const v = l[k];
    if (v === undefined || v === null || v === '') continue;
    (out as Record<string, unknown>)[k] = v;
  }
  return out;
}

const unset = (v: unknown) => (v === '' || v === null ? undefined : v);

export function sameLook(a: RunLook | undefined, b: RunLook | undefined): boolean {
  for (const k of KEYS) if (unset(a?.[k]) !== unset(b?.[k])) return false;
  return true;
}

const plain = (l: RunLook | undefined) => !l || KEYS.every((k) => unset(l[k]) === undefined);

/** A run's look over its cell's: what shows (bold where either says so, unless the run says not). */
export function lookOver<T extends { bold?: boolean; italic?: boolean; underline?: boolean; color?: string; font?: string; size?: number }>(cell: T | undefined, run: RunLook | undefined): T & { strike?: boolean; pos?: 'sub' | 'sup'; ukind?: string } {
  const out = { ...(cell ?? {}) } as T & { strike?: boolean; pos?: 'sub' | 'sup'; ukind?: string };
  if (!run) return out;
  for (const k of KEYS) {
    const v = unset(run[k]);
    if (v !== undefined) (out as Record<string, unknown>)[k] = v;
  }
  if ((out.pos as string | undefined) === 'base') delete out.pos;
  return out;
}

/**
 * Text in pieces of one look each, as the grid shows it: its chemistry (C9H8O4, when `style.chem`)
 * and its runs' looks (a bold word, one per character in `looks`) over the cell's own. Shared by
 * the grid and by copying cells as HTML, so a paste shows what the grid shows.
 */
export function lookPieces<T extends { bold?: boolean; italic?: boolean; underline?: boolean; color?: string; font?: string; size?: number; chem?: boolean }>(text: string, style: T | undefined, looks: RunLook[]): { text: string; look: ReturnType<typeof lookOver<T>> }[] {
  const chem: { pos?: 'sub' | 'sup'; italic?: boolean }[] = [];
  if (style?.chem) for (const p of chemPieces(text)) for (let i = 0; i < p.text.length; i++) chem.push({ ...(p.pos !== 'base' ? { pos: p.pos } : {}), ...(p.italic ? { italic: true } : {}) });
  const out: { text: string; look: ReturnType<typeof lookOver<T>>; key: string }[] = [];
  for (let i = 0; i < text.length; i++) {
    const look = lookOver<T>({ ...style, ...(chem[i]?.italic ? { italic: true } : {}), ...(chem[i]?.pos ? { pos: chem[i].pos } : {}) } as T, looks[i]);
    const key = JSON.stringify([look.bold, look.italic, look.underline, look.ukind, look.strike, look.color, look.pos, look.font, look.size]);
    const last = out[out.length - 1];
    if (last && last.key === key) last.text += text[i];
    else out.push({ text: text[i], look, key });
  }
  return out;
}

/** The text a cell shows for what was typed: without the apostrophe that keeps 0123 as text. */
export function typedText(input: string): string {
  return input.startsWith("'") ? input.slice(1) : input;
}

/** The runs with only what is raised or lowered in them, which is part of what a text says and not of its look; undefined with nothing so. */
export function raisedOnly(runs: readonly TextRun[] | undefined): TextRun[] | undefined {
  return runs?.some((r) => r.pos) ? runs.map((r) => ({ text: r.text, ...(r.pos ? { pos: r.pos } : {}) })) : undefined;
}

/** Can typing like this keep formatting on part of it? Only text does: not a formula, number, date or TRUE. */
export function canHoldRuns(input: string | undefined): boolean {
  if (!input || input.startsWith('=')) return false;
  return typeof readTyped(input).value === 'string';
}

/** A cell's runs when they still fit its text (undefined for a cell with one look throughout). */
export function runsOf(cell: { input?: string; runs?: TextRun[] } | undefined): TextRun[] | undefined {
  const runs = cell?.runs;
  if (!runs?.length || !cell?.input || !canHoldRuns(cell.input)) return undefined;
  let joined = '';
  for (const r of runs) joined += r.text;
  return joined === typedText(cell.input) ? runs : undefined;
}

/** One look for each character (UTF-16 unit) of the text. */
export function looksOf(text: string, runs: TextRun[] | undefined): RunLook[] {
  const out: RunLook[] = [];
  if (runs) for (const r of runs) { const l = cleanLook(r); for (let i = 0; i < r.text.length; i++) out.push(l); }
  while (out.length < text.length) out.push({});
  out.length = text.length;
  return out;
}

/** Runs from a look for each character: undefined when nothing differs from the cell's own look. */
export function runsFrom(text: string, looks: RunLook[]): TextRun[] | undefined {
  if (!text || looks.slice(0, text.length).every(plain)) return undefined;
  const out: TextRun[] = [];
  for (let i = 0; i < text.length; i++) {
    const l = cleanLook(looks[i]);
    const last = out[out.length - 1];
    // never split a surrogate pair between runs
    const low = i > 0 && /[\uDC00-\uDFFF]/.test(text[i]) && /[\uD800-\uDBFF]/.test(text[i - 1]);
    if (last && (low || sameLook(last, l))) last.text += text[i];
    else out.push({ ...l, text: text[i] });
  }
  return out;
}

/** Runs with those of one look beside each other joined (what runsFrom gives for them): undefined when nothing differs from the cell's own look. */
export function joinedRuns(runs: readonly TextRun[]): TextRun[] | undefined {
  const out: TextRun[] = [];
  for (const { text, ...look } of runs) {
    if (!text) continue;
    const l = cleanLook(look), last = out[out.length - 1];
    // never split a surrogate pair between runs
    const low = !!last && /^[\uDC00-\uDFFF]/.test(text) && /[\uD800-\uDBFF]$/.test(last.text);
    if (low) last.text += text[0];
    const rest = low ? text.slice(1) : text;
    if (!rest) continue;
    if (last && sameLook(last, l)) last.text += rest; else out.push({ ...l, text: rest });
  }
  return out.every(plain) ? undefined : out;
}

/**
 * The looks after the text changed from `before` to `after`: what stayed keeps its look, and
 * typed characters take the look of the one before them (as in Excel), or `typing` when set
 * (Bold pressed with nothing selected, then typing).
 */
export function spliceLooks(before: string, after: string, looks: RunLook[], typing?: RunLook | null, caret?: number): RunLook[] {
  // (`caret`: where the caret is in `after` once the change is made, the end of what was typed or
  // where text was taken out. It says which of two alike characters changed: deleting the first a
  // of "aa" leaves the second's look, not the first's)
  // The caret only breaks a tie: when limiting the shared start and end by it keeps as many
  // characters as the plain diff does. A change away from the caret (autocorrect of an earlier
  // word) keeps the plain diff, so text between the change and the caret keeps its looks.
  const grew = Math.max(0, after.length - before.length);
  const at = caret === undefined || !Number.isInteger(caret) ? null : Math.max(0, Math.min(after.length, caret));
  const max = Math.min(before.length, after.length);
  const shared = (pMax: number, sLimit: (p: number) => number): [number, number] => {
    let p = 0;
    while (p < pMax && before[p] === after[p]) p++;
    const sMax = sLimit(p);
    let s = 0;
    while (s < sMax && before[before.length - 1 - s] === after[after.length - 1 - s]) s++;
    return [p, s];
  };
  let [p, s] = shared(max, (p0) => max - p0);
  if (at !== null) {
    const [pc, sc] = shared(Math.min(max, Math.max(0, at - grew)), (p0) => Math.min(max - p0, after.length - at));
    if (pc + sc === p + s) [p, s] = [pc, sc];
  }
  const added = after.length - p - s;
  const like = typing ?? looks[p - 1] ?? looks[p + (before.length - p - s)] ?? {};
  return [...looks.slice(0, p), ...Array.from({ length: added }, () => ({ ...like })), ...looks.slice(before.length - s)];
}

/**
 * Turn a look on for the characters from `start` to `end`, or off when all of them have it
 * (`base`: whether the cell itself has it, as a bold cell does; `ukind`: its underline's kind).
 */
export function toggleLooks(looks: RunLook[], start: number, end: number, key: ToggleLook, base = false, ukind?: string): RunLook[] {
  const on = !looks.slice(start, end).every((l) => l[key] ?? base);
  return looks.map((l, i) => (i >= start && i < end ? lookToggled(l, key, on, base, ukind) : l));
}

/** A look with one of them on or off (`base`: the cell's own); an underline taken off takes its kind (double) with it, and one put on is plain, also over a cell's double one (`kind`). */
const lookToggled = (l: RunLook, key: ToggleLook, on: boolean, base: boolean, kind?: string): RunLook =>
  cleanLook({ ...l, [key]: on === base ? undefined : on, ...(key === 'underline' ? (on && base && kind && kind !== 'single' ? { underline: true, ukind: 'single' } : { ukind: undefined }) : {}) });

/** The look Bold, Italic… give what is typed next, when pressed with nothing selected. */
export function toggledLook(look: RunLook, key: ToggleLook, base = false, ukind?: string): RunLook {
  const on = !(look[key] ?? base);
  return lookToggled(look, key, on, base, ukind);
}

/** The runs written over a cell's typed text (without its leading apostrophe), from the typing box's looks. */
export function runsForInput(input: string, looks: RunLook[]): TextRun[] | undefined {
  if (!canHoldRuns(input)) return undefined;
  const skip = input.startsWith("'") ? 1 : 0;
  return runsFrom(input.slice(skip), looks.slice(skip));
}

/** The typing box's looks for a cell's typed text (the apostrophe, if any, plain). */
export function looksForInput(input: string, runs: TextRun[] | undefined): RunLook[] {
  const skip = input.startsWith("'") ? 1 : 0;
  return [...(skip ? [{}] : []), ...looksOf(input.slice(skip), runs)];
}

export function sameRuns(a: TextRun[] | undefined, b: TextRun[] | undefined): boolean {
  if (!a?.length || !b?.length) return !a?.length && !b?.length;
  if (a.length !== b.length) return false;
  return a.every((r, i) => r.text === b[i].text && sameLook(r, b[i]));
}
