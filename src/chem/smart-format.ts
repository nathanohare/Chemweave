// A Smart Scheme's own look, set from the gear on its species list: the font and sizes of its
// text (the species typed as text, and the conditions on its arrows), its arrows (line width,
// head and shortest length) and its spacing (arrow to species, arrow to text). Kept on the
// scheme's frame, so species and conditions added later take the same look, and the scheme is
// laid out with its own spacing each time. Anything not set follows the drawing style.

import { newArrowSizes } from '../style';
import type { Arrow, Doc, TextRun } from '../model';
import type { SchemePrefs } from './scheme-layout';
import { prefsOf, SPACING } from './scheme-layout';

export interface SmartFormat {
  /** Font of the species typed as text and of the conditions. */
  font?: string;
  /** Size of the species typed as text, in points. */
  speciesSize?: number;
  /** Size of the conditions above, below and beside the arrows, in points. */
  textSize?: number;
  /** Arrow line width, in points. */
  arrowWidth?: number;
  headType?: Arrow['headType'];
  /** Arrowhead length, in points (its width follows). */
  headLength?: number;
  /** Shortest arrow (in a line, rows, snake or down the page), in points. */
  arrowLength?: number;
  /** Between an arrow's ends and the species. */
  structGap?: number;
  /** Between an arrow and its conditions. */
  textGap?: number;
  // Spacing the format window doesn't show, written when the scheme is resized so the next
  // layout keeps it at the new size (the drawing style's own, scaled):
  /** Between an arrow and the text below it, when the drawing style has its own (else as textGap). */
  textGapBelow?: number;
  /** Either side of a + sign. */
  plusGap?: number;
  /** Between the text below an arrow and its Results line. */
  resultsGap?: number;
  /** Arrow before its text starts, and between the text's end and the head. */
  lead?: number;
  headGap?: number;
  /** Size of the Results text, when a resize kept it apart from the conditions' size (else as textSize). */
  resultsSize?: number;
  /** The sizes a resize wrote out: for what is added later, so one set by hand since then is kept. */
  byResize?: ResizedSize[];
}

/** The sizes a resized scheme writes out (scaled), so what is added later matches what was resized. */
export const SIZE_FORMAT = ['speciesSize', 'textSize', 'resultsSize', 'arrowWidth', 'headLength'] as const;
export type ResizedSize = (typeof SIZE_FORMAT)[number];

// duplicate-ok: the numbers kept in a scheme's format, where settings-previews.ts lists the parts a preview points out
const NUMS = ['speciesSize', 'textSize', 'resultsSize', 'arrowWidth', 'headLength', 'arrowLength', 'structGap', 'textGap', 'textGapBelow', 'plusGap', 'resultsGap', 'lead', 'headGap'] as const;
/** The spacing a resized scheme writes out (scaled), so the next layout doesn't snap it back. */
export const SPACING_FORMAT = ['arrowLength', 'structGap', 'textGap', 'textGapBelow', 'plusGap', 'resultsGap', 'lead', 'headGap'] as const;
/** Sizes that can't be nothing (text of size 0, a line no width, an arrow or its head no length), unlike a gap. */
export const NONZERO_FORMAT = new Set<keyof SmartFormat>(['speciesSize', 'textSize', 'resultsSize', 'arrowWidth', 'headLength', 'arrowLength']);
const HEADS = new Set(['solid', 'hollow', 'angle']);

/** A scheme format from a file: only what makes sense, or undefined when nothing is set. */
export function cleanFormat(raw: unknown): SmartFormat | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  const out: SmartFormat = {};
  if (typeof r.font === 'string' && r.font.trim() && r.font.length < 120) out.font = r.font.trim();
  for (const k of NUMS) {
    const v = r[k];
    if (typeof v === 'number' && isFinite(v) && (NONZERO_FORMAT.has(k) ? v > 0 : v >= 0) && v <= 500) out[k] = v;
  }
  if (typeof r.headType === 'string' && HEADS.has(r.headType)) out.headType = r.headType as Arrow['headType'];
  // (it only says how the Results text differs from the conditions)
  if (out.textSize === undefined) delete out.resultsSize;
  const by = Array.isArray(r.byResize) ? SIZE_FORMAT.filter((k) => out[k] !== undefined && (r.byResize as unknown[]).includes(k)) : [];
  if (by.length) out.byResize = by;
  return Object.keys(out).length ? out : undefined;
}

/** The scheme settings this format changes (its spacing), over the drawing's own. */
export function formatPrefs(doc: Doc, f: SmartFormat | undefined): SchemePrefs | null {
  if (!f || SPACING_FORMAT.every((k) => f[k] === undefined)) return null;
  return {
    ...prefsOf(doc),
    ...(f.structGap !== undefined ? { structGap: f.structGap } : {}),
    // (the format's one arrow-to-text gap is for the text above and below: a drawing style's own
    // gap below would otherwise stay under the arrows; a resize keeps that own gap, scaled)
    ...(f.textGap !== undefined ? { textGap: f.textGap, textGapBelow: f.textGap } : {}),
    ...(f.textGapBelow !== undefined ? { textGapBelow: f.textGapBelow } : {}),
    ...(f.arrowLength !== undefined ? { arrowLength: f.arrowLength } : {}),
    ...(f.plusGap !== undefined ? { plusGap: f.plusGap } : {}),
    ...(f.resultsGap !== undefined ? { resultsGap: f.resultsGap } : {}),
    ...(f.lead !== undefined ? { lead: f.lead } : {}),
    ...(f.headGap !== undefined ? { headGap: f.headGap } : {}),
  };
}

/** Runs in this font and size (sub- and superscripts keep their own scaling, made from the size). */
export function styledRuns(runs: TextRun[], font: string | undefined, size: number | undefined): TextRun[] {
  if (font === undefined && size === undefined) return runs;
  return runs.map((r) => ({ ...r, ...(font !== undefined ? { font } : {}), ...(size !== undefined ? { size } : {}) }));
}

const same = (a: TextRun[], b: TextRun[]) => a.length === b.length && a.every((r, i) => r.font === b[i].font && r.size === b[i].size);

/** The scheme's text and arrows as its format asks: species text, conditions, and every arrow in its frame. Call inside an edit. */
export function restyleSmart(
  doc: Doc,
  frameId: number,
  f: SmartFormat | undefined,
  parts: { species: number[]; conditions: number[] },
  resultsSize = f?.resultsSize ?? f?.textSize,
): void {
  if (!f) return;
  const fr = doc.shapes.get(frameId)?.frame;
  if (!fr) return;
  // (a size that a resize wrote out is for what is still at the drawing's own size, added since: any other was set by hand)
  const d = f.byResize ? formatDefaults(doc) : null;
  const near = (a: number, b: number): boolean => Math.abs(a - b) <= 0.005 * Math.max(a, b);
  const plain = { headLength: newArrowSizes(doc.style).headLength, arrowWidth: doc.style.lineWidth, speciesSize: doc.style.captionSize, textSize: doc.style.captionSize, resultsSize: doc.style.captionSize };
  const kept = (key: ResizedSize, now: number): boolean => !!d && f.byResize!.includes(key) && !near(now, d[key]) && !near(now, plain[key]) && !near(now, f[key]!);
  const text = (ids: number[], key: 'speciesSize' | 'textSize', size: number | undefined, sizeForResults = size) => {
    for (const id of ids) {
      const c = doc.captions.get(id);
      if (!c) continue;
      const own: ResizedSize = c.results && f.resultsSize !== undefined ? 'resultsSize' : key;
      const runs = c.runs.flatMap((r) => styledRuns([r], f.font, kept(own, r.size ?? doc.style.captionSize) ? undefined : c.results ? sizeForResults : size));
      if (!same(runs, c.runs)) doc.updateCaption(id, { runs });
    }
  };
  text(parts.species, 'speciesSize', f.speciesSize);
  text(parts.conditions, 'textSize', f.textSize, resultsSize);
  for (const id of fr.arrows) {
    const r = doc.arrows.get(id);
    if (!r) continue;
    const patch: Partial<Arrow> = {};
    if (f.arrowWidth !== undefined && r.lineWidth !== f.arrowWidth && !kept('arrowWidth', r.lineWidth ?? doc.style.lineWidth)) patch.lineWidth = f.arrowWidth;
    if (f.headType && r.headType !== f.headType) patch.headType = f.headType;
    if (f.headLength !== undefined && r.headLength !== f.headLength && !kept('headLength', r.headLength)) {
      // the head keeps its shape: its width goes with its length
      patch.headLength = f.headLength;
      patch.headWidth = r.headLength > 0 ? r.headWidth * (f.headLength / r.headLength) : f.headLength / 4;
    }
    if (Object.keys(patch).length) doc.updateArrow(id, patch);
  }
}

/** What the format window shows when nothing is set: the drawing's own values. */
export function formatDefaults(doc: Doc): Required<Omit<SmartFormat, 'byResize'>> {
  const st = doc.style;
  const p = prefsOf(doc);
  const L = st.bondLength;
  return {
    font: st.captionFont,
    speciesSize: st.captionSize,
    textSize: st.arrowTextSize ?? p.textSize ?? st.captionSize,
    resultsSize: st.resultsTextSize ?? st.arrowTextSize ?? p.textSize ?? st.captionSize,
    arrowWidth: st.arrowWidth ?? st.lineWidth,
    headType: 'solid',
    headLength: Math.round(newArrowSizes(st).headLength * 10) / 10,
    arrowLength: Math.round((p.arrowLength ?? SPACING.minArrow * L) * 10) / 10,
    structGap: Math.round((p.structGap ?? SPACING.gap * L) * 10) / 10,
    textGap: Math.round((p.textGap ?? SPACING.conditions * L) * 10) / 10,
    textGapBelow: Math.round((p.textGapBelow ?? p.textGap ?? SPACING.conditions * L) * 10) / 10,
    plusGap: Math.round((p.plusGap ?? SPACING.plus * L) * 10) / 10,
    resultsGap: Math.round((p.resultsGap ?? SPACING.results * L) * 10) / 10,
    lead: Math.round((p.lead ?? SPACING.overhang * L) * 10) / 10,
    headGap: Math.round((p.headGap ?? SPACING.overhang * L) * 10) / 10,
  };
}
