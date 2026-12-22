// Things in a drawing k times as big as they are: every length measured in points that goes with
// them (text sizes, line and paragraph spacing, a table's rows and margins, widths, effects).
// A canvas slide's keyframes (canvas-export.ts) are drawn this way for PowerPoint and PDF. Where
// things go is the caller's; what a thing leaves to the drawing's style is left to it. A drawing
// pasted at another size (io/fit-drawing.ts) and a slide resized (deck.ts) have rules of their own.

import { scaleInBox, type Arrow, type Caption, type ParaStyle, type Shape, type TableData, type TextRun } from '../model';

/** The fields `keys` of `o` that are set, times k. */
function times<T extends object>(o: T, k: number, keys: readonly (keyof T)[]): Partial<T> {
  const out: Partial<T> = {};
  for (const f of keys) if (typeof o[f] === 'number') (out as Record<keyof T, unknown>)[f] = (o[f] as number) * k;
  return out;
}

/** A run with its size (`size` when it has none of its own; left to what it follows when neither is given) and its other lengths. */
const scaleRun = (r: TextRun, k: number, size?: number): TextRun => {
  const own = r.size ?? size;
  return { ...r, ...(own !== undefined ? { size: own * k } : {}), ...times(r, k, ['spacing', 'outlineW', 'raise']) };
};

/**
 * The margins a paragraph kept from PowerPoint (ParaStyle.ppx, io/pptx-keep.ts), in EMU, scaled
 * with the indent they were read with, so they still go with the paragraph's own settings.
 */
function scaleKept(ppx: string, k: number): string {
  try {
    const kept = JSON.parse(ppx) as { marL?: string; indent?: string; sig?: string };
    for (const f of ['marL', 'indent'] as const) if (kept[f] !== undefined) kept[f] = String(Math.round(Number(kept[f]) * k));
    if (kept.sig) {
      const sig = JSON.parse(kept.sig) as unknown[];
      if (typeof sig[2] === 'number') { sig[2] *= k; kept.sig = JSON.stringify(sig); }
    }
    return JSON.stringify(kept);
  } catch { return ppx; }
}

const scalePara = (p: ParaStyle, k: number): ParaStyle => ({
  ...p, ...times(p, k, ['spaceBefore', 'spaceAfter', 'indent', 'firstLine', 'indentRight', 'linePt']),
  ...(p.tabs ? { tabs: p.tabs.map((t) => ({ ...t, pos: t.pos * k })) } : {}),
  ...(p.ppx ? { ppx: scaleKept(p.ppx, k) } : {}),
});

const scaleParas = (paras: ParaStyle[] | undefined, k: number): { paras?: ParaStyle[] } => (paras ? { paras: paras.map((p) => scalePara(p, k)) } : {});

/** A text box's text and box, k times as big; `size`: the size of text with none of its own (not given: it is left to what it follows). */
export function scaleCaption(c: Caption, k: number, size?: number): Partial<Caption> {
  return { ...times(c, k, ['wrap', 'boxH', 'width', 'lineHeight', 'colGap']), ...(c.inBox ? { inBox: scaleInBox(c.inBox, k) } : {}), runs: c.runs.map((r) => scaleRun(r, k, size)), ...scaleParas(c.paras, k) };
}

/** An arrow's heads and the widths of its own, k times as big. */
export function scaleArrow(r: Arrow, k: number): Partial<Arrow> {
  // (the gap between a retrosynthetic arrow's shafts, a bold shaft and a dashed one's dashes go with it too)
  return times(r, k, ['headLength', 'headWidth', 'lineWidth', 'shaftSpacing', 'boldWidth', 'hashSpacing']);
}

/** What a shape has besides its box, k times as big; `size`: the size of text in it with none of its own. */
export function scaleShape(s: Shape, k: number, size: number): Partial<Shape> {
  return {
    ...times(s, k, ['lineWidth', 'radius', 'hashSpacing', 'shadowSize', 'shadowBlur', 'softEdge', 'patternSize']),
    ...(s.text ? { text: { ...s.text, runs: s.text.runs.map((r) => scaleRun(r, k, size)), ...scaleParas(s.text.paras, k) } } : {}),
    ...(s.glow ? { glow: { ...s.glow, size: s.glow.size * k } } : {}),
    ...(s.bevel ? { bevel: { ...s.bevel, w: s.bevel.w * k, h: s.bevel.h * k } } : {}),
    ...(s.reflection ? { reflection: { ...s.reflection, ...times(s.reflection, k, ['dist', 'blur']) } } : {}),
    ...(s.look?.line ? { look: { ...s.look, line: s.look.line * k } } : {}),
    ...(s.math ? { math: { ...s.math, size: s.math.size * k } } : {}),
    ...(s.repeatLook?.size !== undefined ? { repeatLook: { ...s.repeatLook, size: s.repeatLook.size * k } } : {}),
    ...(s.table ? { table: scaleTable(s.table, k) } : {}),
  };
}

/** A table k times as big: its columns, rows, cell margins, lines and text. `size`: its text's size when it has none of its own (not given: left to the drawing's). */
export function scaleTable(t: TableData, k: number, size?: number): TableData {
  const own = t.size ?? size;
  return {
    ...t, ...times(t, k, ['lineW', 'indent']),
    cols: t.cols.map((w) => w * k),
    rows: t.rows.map((row) => row.map((c) => ({
      ...c, runs: c.runs.map((r) => scaleRun(r, k)), ...scaleParas(c.paras, k),
      ...(c.fig ? { fig: { w: c.fig.w * k, h: c.fig.h * k } } : {}),
      ...(c.pad ? { pad: times(c.pad, k, ['top', 'bottom', 'left', 'right']) } : {}),
    }))),
    ...(own !== undefined ? { size: own * k } : {}),
    ...(t.pad ? { pad: { top: t.pad.top * k, bottom: t.pad.bottom * k, left: t.pad.left * k, right: t.pad.right * k } } : {}),
    ...(t.rowH ? { rowH: t.rowH.map((h) => h && { ...h, h: h.h * k }) } : {}),
    ...(t.edges ? { edges: t.edges.map((row) => row.map((e) => ({ left: e.left * k, top: e.top * k, bottom: e.bottom * k, right: e.right * k }))) } : {}),
    ...(t.title ? { title: t.title.map((r) => scaleRun(r, k)) } : {}),
    ...(t.notes ? { notes: t.notes.map((r) => scaleRun(r, k)) } : {}),
  };
}
