// Resizing a drawing read from elsewhere (the clipboard, a ChemDraw object in a PowerPoint file)
// for the document it goes into.

import { nudgeOver } from '../chem/atom-place';
import { Doc, type Bond, type Contents, type ParaStyle, type Pin, type TableData, type TextRun, scaleInBox } from '../model';
import { bondWidths, scaleOwnLabels, scaleOwnWidths, type DocStyle } from '../style';
import { TINY_BOND, typicalLength, type Vec } from '../geom';
import { NOTE_SCALE } from '../table';
import { scaleShapeData } from '../deck/deck';
import { soundLengths } from './far-places';

/** The usual bond length in a drawing (the median), or null when it has no bonds of any length. */
export function typicalBondLength(doc: Doc): number | null {
  const ls: number[] = [];
  for (const b of doc.bonds.values()) {
    const p = doc.atoms.get(b.a1), q = doc.atoms.get(b.a2);
    if (p && q) ls.push(Math.hypot(p.x - q.x, p.y - q.y));
  }
  // (a bond between atoms drawn on top of each other, or all but, has no length to go by)
  return typicalLength(soundLengths(ls), TINY_BOND * doc.style.bondLength);
}

/** A paragraph's room above, below and at the sides, its tab stops and any line spacing in points, `k` times as big. */
export function scalePara(p: ParaStyle, k: number): ParaStyle {
  const len = (v: number | undefined) => (v === undefined ? undefined : v * k);
  return {
    ...p, spaceBefore: len(p.spaceBefore), spaceAfter: len(p.spaceAfter), indent: len(p.indent),
    ...(p.indentRight !== undefined ? { indentRight: p.indentRight * k } : {}), ...(p.firstLine !== undefined ? { firstLine: p.firstLine * k } : {}),
    ...(p.linePt !== undefined ? { linePt: p.linePt * k } : {}), ...(p.tabs ? { tabs: p.tabs.map((t) => ({ ...t, pos: t.pos * k })) } : {}),
  };
}

/** A run's character spacing, `k` times as big (nothing for a run with none). */
export const scaleSpacing = (r: TextRun, k: number): Pick<TextRun, 'spacing'> => (r.spacing !== undefined ? { spacing: r.spacing * k } : {});

/**
 * Get a pasted drawing ready for a document drawn in the style `to`. Sizes in a drawing are
 * relative to its own style, so they are converted: labels, lines and text keep the look they
 * had where they came from. With `bondLength`, the drawing is first resized so its bonds are
 * that long (structures pasted on slides take the slide master's bond length); its text and
 * arrowheads grow or shrink with it. `toText`: the text styles of the slide it goes on (the
 * document's textStyles), so shape text with no size of its own, which is in the body text's size
 * there, goes on following it when that is the size it had. Changes `src`, a drawing just read
 * from the clipboard, which then has the style `to` and those text styles.
 */
export function fitPasted(src: Doc, to: DocStyle, bondLength?: number, toText: Doc['textStyles'] = null): void {
  const L = typicalBondLength(src);
  scalePasted(src, to, bondLength && L ? bondLength / L : 1, toText);
}

/** fitPasted, with the drawing resized `k` times: for one with no bonds to go by too (text and arrows only). */
export function scalePasted(src: Doc, to: DocStyle, k: number, toText: Doc['textStyles'] = null): void {
  const from = src.style;
  // (shape text with no size of its own is in the slide master's body size on a slide, else in the caption size)
  const bodyFrom = src.textStyles?.body?.size ?? from.captionSize, bodyTo = toText?.body?.size ?? to.captionSize;
  // labels keep their own look (ChemDraw's bold labels stay bold in a drawing whose labels are
  // plain), and bonds their wedge, hash and margin widths where the drawing's own differ
  const differs = (x: number, y: number) => Math.abs(x - y) > 1e-3;
  // (an atom's size goes by its label size and a bond's by its line width, below: a width that
  // follows the size is kept as its own wherever the target's, so scaled, isn't the source's, as
  // when only the line width or the label size differs)
  const atomK = from.labelSize / to.labelSize, bondK = from.lineWidth / to.lineWidth;
  src.bulk(() => {
    for (const a of [...src.atoms.values()]) {
      const face = a.face ?? from.labelFace ?? 0;
      const own = (face & 1) !== ((to.labelFace ?? 0) & 1) ? face : undefined;
      const margin = a.marginWidth === undefined && differs(from.marginWidth, to.marginWidth * atomK) ? { marginWidth: from.marginWidth * (a.s ?? 1) } : {};
      if (own !== a.face || 'marginWidth' in margin) src.updateAtom(a.id, { face: own, ...margin });
    }
    for (const b of [...src.bonds.values()]) {
      const w = bondWidths(from, b), mine: Partial<Bond> = {};
      if (b.boldWidth === undefined && differs(from.boldWidth, to.boldWidth * bondK)) mine.boldWidth = w.boldWidth;
      if (b.hashSpacing === undefined && differs(from.hashSpacing, to.hashSpacing * bondK)) mine.hashSpacing = w.hashSpacing;
      if (b.marginWidth === undefined && differs(from.marginWidth, to.marginWidth * bondK)) mine.marginWidth = w.marginWidth;
      if (Object.keys(mine).length) src.updateBond(b.id, mine);
    }
  });
  const ka = (k * from.labelSize) / to.labelSize, kb = (k * from.lineWidth) / to.lineWidth;
  const near = (a: number, b: number) => Math.abs(a - b) < 1e-3;
  // (nothing to resize; shape text of a drawing that isn't from a slide goes on having no size of its own)
  if (near(k, 1) && near(ka, 1) && near(kb, 1) && near(from.captionSize, to.captionSize) && (src.textStyles?.body?.size === undefined || near(bodyFrom, bodyTo))) { src.textStyles = toText; return; }
  const at = (p: Vec): Vec => ({ x: p.x * k, y: p.y * k });
  const rel = (s: number | undefined, f: number) => (near((s ?? 1) * f, 1) ? undefined : (s ?? 1) * f);
  const run = (r: TextRun): TextRun => {
    const size = (r.size ?? from.captionSize) * k;
    const out: TextRun = { ...r, size, ...scaleSpacing(r, k) };
    if (Math.abs(size - to.captionSize) < 0.01) delete out.size;
    return out;
  };
  // (a shape's text keeps a size of its own as its own: with none it takes the slide master's body
  // size on a slide, not the caption size, so a size dropped for being the caption size would
  // change it; coordinators #1133, from #1094. Text with no size of its own keeps the size it showed
  // at, left to the target's own when that is the same)
  const shapeRun = (r: TextRun): TextRun => {
    const { size: _s, ...rest } = r;
    const own = r.size === undefined && near(bodyFrom * k, bodyTo) ? {} : { size: (r.size ?? bodyFrom) * k };
    return { ...rest, ...own, ...scaleSpacing(r, k) };
  };
  const len = (v: number | undefined) => (v === undefined ? undefined : v * k);
  const para = (p: ParaStyle): ParaStyle => scalePara(p, k);
  // what is stuck to a structure stays stuck: where it was put and the lengths it is measured in grow with it
  const scalePin = (p: Pin): Pin => ({
    ...p, was: at(p.was),
    ...(p.len !== undefined ? { len: p.len * k } : {}),
    // (a point on an atom with nothing to measure by is held in points)
    ...(p.on === 'atom' && p.ref.length < 2 ? { at: at(p.at) } : {}),
  });
  // a table's columns, rows, cell margins and text grow or shrink with it (its lines keep their width, as outlines do);
  // as with run(), a size that comes out the one it would take anyway is left to that
  const scaleTable = (t: TableData): TableData => {
    const size = (t.size ?? from.captionSize) * k, own = Math.abs(size - to.captionSize) < 0.01 ? undefined : size;
    // (a note's text takes the table's size made smaller, NOTE_SCALE: a note's own size equal to
    // the table's is not that one, so it is kept)
    const cellRun = (r: TextRun, base = size): TextRun => {
      if (r.size === undefined) return r.spacing === undefined ? r : { ...r, ...scaleSpacing(r, k) };
      const out: TextRun = { ...r, size: r.size * k, ...scaleSpacing(r, k) };
      if (Math.abs(r.size * k - base) < 0.01) delete out.size;
      return out;
    };
    const out: TableData = {
      ...t, cols: t.cols.map((w) => w * k),
      rows: t.rows.map((row) => row.map((c) => ({
        ...c, runs: c.runs.map((r) => cellRun(r)), ...(c.paras ? { paras: c.paras.map(para) } : {}),
        ...(c.fig ? { fig: { w: c.fig.w * k, h: c.fig.h * k } } : {}),
        ...(c.pad ? { pad: Object.fromEntries(Object.entries(c.pad).map(([side, v]) => [side, v * k])) } : {}),
      }))),
      ...(t.title ? { title: t.title.map((r) => cellRun(r)) } : {}),
      ...(t.notes ? { notes: t.notes.map((r) => cellRun(r, size * NOTE_SCALE)) } : {}),
      ...(t.pad ? { pad: { top: t.pad.top * k, bottom: t.pad.bottom * k, left: t.pad.left * k, right: t.pad.right * k } } : {}),
      ...(t.rowH ? { rowH: t.rowH.map((h) => (h ? { ...h, h: h.h * k } : h)) } : {}),
      ...(t.indent !== undefined ? { indent: t.indent * k } : {}),
    };
    if (own === undefined) delete out.size; else out.size = own;
    return out;
  };
  // (the structures an energy diagram keeps, as they are on the page, so they are found there again)
  const kept = (c: Contents): Contents => {
    const t = new Doc();
    t.restoreContents(c);
    t.style = { ...from };
    t.textStyles = src.textStyles;
    scalePasted(t, to, k, toText);
    return t.contents();
  };
  const line = (w: number) => (Math.abs(w - to.lineWidth) < 1e-3 ? undefined : w);
  src.bulk(() => {
    for (const a of [...src.atoms.values()]) {
      src.updateAtom(a.id, {
        ...at(a), s: rel(a.s, ka), ...(a.marginWidth !== undefined ? { marginWidth: a.marginWidth * k } : {}),
        // a kept 3-D place and depth grow or shrink with it, as Scale does
        ...(a.xyz ? { xyz: [a.xyz[0] * k, a.xyz[1] * k, a.xyz[2] * k] as [number, number, number] } : {}),
        ...(a.depth !== undefined ? { depth: a.depth * k } : {}), ...nudgeOver(a, at),
        // (its R/S label and number where they have a place of their own; the bonds' E/Z labels below)
        ...scaleOwnLabels(a, k),
      });
    }
    for (const b of [...src.bonds.values()]) src.updateBond(b.id, { s: rel(b.s, kb), ...scaleOwnWidths(b, k), ...scaleOwnLabels(b, k) });
    for (const c of [...src.captions.values()]) {
      src.updateCaption(c.id, {
        ...at(c), runs: c.runs.map(run), width: len(c.width), wrap: len(c.wrap), lineHeight: len(c.lineHeight), boxH: len(c.boxH), ...(c.colGap !== undefined ? { colGap: c.colGap * k } : {}), ...(c.inBox ? { inBox: scaleInBox(c.inBox, k) } : {}),
        paras: c.paras?.map(para),
      });
    }
    for (const r of [...src.arrows.values()]) {
      src.updateArrow(r.id, {
        tail: at(r.tail), head: at(r.head), headLength: r.headLength * k, headWidth: r.headWidth * k,
        shaftSpacing: len(r.shaftSpacing), lineWidth: line((r.lineWidth ?? from.lineWidth) * k),
        // (its own bold width and dash length too, kept from ChemDraw; review F576)
        boldWidth: len(r.boldWidth), hashSpacing: len(r.hashSpacing),
        ...(r.pin ? { pin: { ...(r.pin.tail ? { tail: scalePin(r.pin.tail) } : {}), ...(r.pin.head ? { head: scalePin(r.pin.head) } : {}) } } : {}),
      });
    }
    for (const s of [...src.shapes.values()]) {
      const p1 = at({ x: s.x1, y: s.y1 }), p2 = at({ x: s.x2, y: s.y2 });
      // outlines keep the width they had (a ChemDraw frame drawn at its drawing's line width stays that wide),
      // and one of their own grows or shrinks with the drawing
      const outlined = s.kind !== 'picture' && s.kind !== 'table' && s.kind !== 'ring';
      const lw = s.lineWidth !== undefined ? s.lineWidth * k : s.bold ? from.lineWidth * 2.5 * k : line(from.lineWidth * k);
      src.updateShape(s.id, {
        x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y, radius: len(s.radius), shadowSize: len(s.shadowSize), hashSpacing: len(s.hashSpacing),
        ...(s.poly ? { poly: s.poly.map(at) } : {}),
        ...(outlined || s.lineWidth !== undefined ? { lineWidth: lw } : {}),
        // its text as captions' text is, keeping its size as its own (shapeRun)
        ...(s.text ? { text: { ...s.text, runs: s.text.runs.map(shapeRun), ...(s.text.paras ? { paras: s.text.paras.map(para) } : {}) } } : {}),
        ...(s.pin ? { pin: scalePin(s.pin) } : {}),
        // a bracket's repeat label in a size of its own
        ...(s.repeatLook?.size !== undefined ? { repeatLook: { ...s.repeatLook, size: s.repeatLook.size * k } } : {}),
        // its effects and pattern, measured in points, grow or shrink with it as its box does
        shadowBlur: len(s.shadowBlur), softEdge: len(s.softEdge), patternSize: len(s.patternSize),
        ...(s.glow ? { glow: { ...s.glow, size: s.glow.size * k } } : {}),
        ...(s.bevel ? { bevel: { ...s.bevel, w: s.bevel.w * k, h: s.bevel.h * k } } : {}),
        ...(s.reflection ? { reflection: { ...s.reflection, dist: s.reflection.dist * k, blur: len(s.reflection.blur) } } : {}),
        // a frame's room round what it holds
        ...(s.frame ? { frame: { ...s.frame, padX: s.frame.padX * k, padY: s.frame.padY * k } } : {}),
        // what it keeps of its drawing: a diagram's, plate's or chart's plot and margins
        ...scaleShapeData(s, k, kept, true),
        ...(s.table ? { table: scaleTable(s.table) } : {}),
      });
    }
  });
  src.style = { ...to };
  src.textStyles = toText;
}
