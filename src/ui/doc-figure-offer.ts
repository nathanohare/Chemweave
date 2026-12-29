// Opening a document whose structures aren't figures yet: a bar over the pages offers to make
// them figures. Preview Figures shows first how they would be grouped (structures side by side in
// one line make one figure), each figure's area drawn on the page: drag its edges or corners
// to change it, or click its label to leave it out. Nothing changes until Convert to Figures.

import type { Rect } from '../geom';
import type { DocFile } from '../document/doc-file';
import { emptyContents, objectOffsets, type DocObject, type DocText, type FigureFrame } from '../document/document';
import { figures } from '../document/doc-file';
import type { DocLayout } from '../document/doc-layout';
import { turnOf } from '../document/arrange';
import { structureDoc } from '../sheet/structure-doc';
import { paraAt } from '../text/paragraphs';
import * as rt from '../richtext';
import { sameData, type TextRun } from '../model';
import type { DocView } from './doc-view';

/** One figure to be: the structures in it (in the text's order) and its area on the page (the document's points). */
export interface Proposal { ids: number[]; rect: Rect; page: number; on: boolean; /** Its area can't be smaller than its structures. */ min: Rect }

/** Room left round structures in a new figure, in points. */
const PAD = 6;

/** Structures (not figures, tables or diagrams) that could be made figures, in the text's order. */
export function plainStructures(t: DocText): number[] {
  const at = objectOffsets(t.runs);
  return [...at.entries()].sort((a, b) => a[1] - b[1]).map(([id]) => id).filter((id) => {
    const o = t.objects[id];
    if (o?.kind !== 'drawing' || o.frame || turnOf(o) || emptyContents(o.contents)) return false;
    const c = o.contents;
    // tables and diagrams are kept as they are
    if (!c.atoms.length && !c.arrows.length && c.shapes.every((s) => s.kind === 'table' || s.diagram)) return false;
    return true;
  });
}

/** Whether a stretch of the text has another comment or link in one part of it than in another, or a tracked change (of its formatting too) at all: asked of stretches in the text's order. */
function marksApart(runs: TextRun[]): (from: number, to: number) => boolean {
  let i = 0, at = 0;
  return (from, to) => {
    // bounded: i only goes up, to the number of runs
    while (i < runs.length && at + runs[i].text.length <= from) at += runs[i++].text.length;
    const first = runs[i];
    // bounded: k goes up by one, to the number of runs
    for (let k = i, p = at; k < runs.length && p < to; p += runs[k++].text.length) if (runs[k].rev !== undefined || runs[k].fmt !== undefined || runs[k].link !== first.link || !sameData(runs[k].cmt, first.cmt)) return true;
    return false;
  };
}

/** How the structures would be grouped into figures: one figure for structures side by side in one line (with only spaces between, and on the same line of the page: one wrapped onto the next line is a figure of its own). */
export function proposeFigures(f: DocFile): Proposal[] {
  const t = f.t;
  const lay = f.layout();
  const at = objectOffsets(t.runs);
  const text = rt.plainText(t.runs);
  const markedApart = marksApart(t.runs);
  const out: Proposal[] = [];
  let last: { id: number; end: number; para: number; scale: number; line: number } | null = null;
  for (const id of plainStructures(t)) {
    const o = t.objects[id] as Extract<DocObject, { kind: 'drawing' }>;
    const placed = lay.objects.find((x) => x.id === id);
    const off = at.get(id);
    if (!placed || off === undefined) { last = null; continue; }
    const r = { x1: placed.x, y1: placed.y, x2: placed.x + placed.w, y2: placed.y + placed.h };
    const own = figures.size(o.contents, t.drawingStyle);
    const scale = placed.w / Math.max(1e-6, own.w);
    const para = paraAt(text, off);
    const prev = out[out.length - 1];
    // (one made from a picture is a figure of its own, which keeps that picture)
    const besides = last && prev && !o.fromPicture && !(t.objects[last.id] as typeof o).fromPicture && !o.float && !(t.objects[last.id] as { float?: unknown }).float && last.para === para
      && prev.page === placed.page && Math.abs(scale / last.scale - 1) < 0.02 && !text.slice(last.end, off).trim()
      // (side by side: on the same line of the page, so one wrapped onto the next line is not beside it)
      && placed.line === last.line
      // (a tracked change, a comment or a link, on one and not the other would be lost)
      && !markedApart(last.end - 1, off + 1);
    if (besides) {
      prev.ids.push(id);
      prev.min = union(prev.min, r);
      prev.rect = pad(prev.min);
    } else out.push({ ids: [id], rect: pad(r), min: r, page: placed.page, on: true });
    last = { id, end: off + 1, para, scale, line: placed.line };
  }
  return out;
}

const union = (a: Rect, b: Rect): Rect => ({ x1: Math.min(a.x1, b.x1), y1: Math.min(a.y1, b.y1), x2: Math.max(a.x2, b.x2), y2: Math.max(a.y2, b.y2) });
const pad = (r: Rect): Rect => ({ x1: r.x1 - PAD, y1: r.y1 - PAD, x2: r.x2 + PAD, y2: r.y2 + PAD });
const round = (x: number) => Math.round(x * 100) / 100;

/**
 * The document with the proposals taken (one step to undo): each a figure with its area, its
 * structures where they were on the page. Structures grouped together become one drawing, in
 * the first one's place; the others leave the text.
 */
export async function makeFigures(f: DocFile, ps: Proposal[]): Promise<DocText> {
  // (loaded first: the text is read after it, so what was typed while it loaded is in the figures' document)
  const { insertDrawing } = await import('../io/clipboard');
  return figuresMade(f, ps, insertDrawing);
}

/** The same with what it needs loaded: at once, so the text is the one the proposals were worked out for. */
function figuresMade(f: DocFile, ps: Proposal[], insertDrawing: typeof import('../io/clipboard').insertDrawing): DocText {
  const t = f.t;
  const lay = f.layout();
  const style = t.drawingStyle;
  const objects = { ...t.objects };
  const gone: number[] = [];
  for (const p of ps) {
    if (!p.on || !p.ids.length) continue;
    const first = objects[p.ids[0]];
    const placed = lay.objects.find((x) => x.id === p.ids[0]);
    const box = first?.kind === 'drawing' ? figures.record(first.contents, style).pic?.box : null;
    if (first?.kind !== 'drawing' || !placed || !box) continue;
    // drawing points to the page's
    const k = placed.w / Math.max(1e-6, box.x2 - box.x1);
    let contents = first.contents;
    if (p.ids.length > 1) {
      // the others in the first one's drawing, where they are beside it on the page
      const d = structureDoc(first.contents, style);
      for (const id of p.ids.slice(1)) {
        const o = objects[id];
        const pl = lay.objects.find((x) => x.id === id);
        if (o?.kind !== 'drawing' || !pl) continue;
        const centre = { x: box.x1 + (pl.x + pl.w / 2 - placed.x) / k, y: box.y1 + (pl.y + pl.h / 2 - placed.y) / k };
        // (insertDrawing centres its atoms' bounds; the page placed the drawn picture, labels and
        // all, so a label that reaches further on one side (CO2Et) moves the atoms by the difference)
        const src = structureDoc(o.contents, style);
        const own = figures.record(o.contents, style).pic?.box, b = src.bounds();
        if (own && b) { centre.x += (b.x1 + b.x2 - own.x1 - own.x2) / 2; centre.y += (b.y1 + b.y2 - own.y1 - own.y2) / 2; }
        insertDrawing(d, src, centre, 'Convert Structure to Figure');
        gone.push(id);
      }
      contents = d.contents();
    }
    const r = p.rect;
    const frame: FigureFrame = { x: round(box.x1 + (r.x1 - placed.x) / k), y: round(box.y1 + (r.y1 - placed.y) / k), w: round((r.x2 - r.x1) / k), h: round((r.y2 - r.y1) / k) };
    const next: DocObject = { ...first, contents, frame };
    // a floating one keeps its structures where they are: it starts where its area does
    if (first.float) next.float = { ...first.float, x: round(first.float.x + r.x1 - placed.x), y: round(first.float.y + r.y1 - placed.y) };
    objects[p.ids[0]] = next;
  }
  // the structures now in another's figure leave the text, with the spaces before them (last first, so the places stay right)
  let runs = t.runs;
  const at = objectOffsets(runs);
  const text = rt.plainText(runs);
  for (const id of gone.sort((a, b) => (at.get(b) ?? 0) - (at.get(a) ?? 0))) {
    const off = at.get(id);
    if (off === undefined) continue;
    let from = off;
    while (from > 0 && (text[from - 1] === ' ' || text[from - 1] === '\t')) from--;
    runs = rt.replaceRange(runs, from, off + 1, []);
    delete objects[id];
  }
  return { ...t, runs, objects };
}

/**
 * The bar over the pages and the preview on them. `apply` puts the document in (one step to
 * undo); `redraw` paints the pages again.
 */
export class FigureOffer {
  private bar: HTMLDivElement;
  private proposals: Proposal[] | null = null;
  private file: DocFile | null = null;
  /** The pages the proposals were worked out from. */
  private previewed: DocLayout | null = null;
  /** A figure's edges being dragged. */
  private drag: { i: number; l: boolean; t: boolean; r: boolean; b: boolean; from: { x: number; y: number }; rect: Rect } | null = null;
  /** Files already offered (once each). */
  private offered = new WeakSet<DocFile>();

  constructor(pane: HTMLElement, private hooks: {
    view(): DocView; /** Put the document in; false when its protection refused it. */ apply(t: DocText, kind: string): boolean | void; redraw(): void; flash(msg: string): void;
    /** Every pane showing the document (View ▸ Split: two), each of which shows the preview; the active one (view) when not given. */
    views?(): DocView[];
    /** Settings ▸ Preferences: offer on opening a document at all (true unless turned off). */
    allowed?(): boolean;
    /** The document shown now (apply changes it). */
    file?(): DocFile | null;
  }) {
    this.bar = document.createElement('div');
    this.bar.className = 'figure-offer';
    this.bar.setAttribute('role', 'status');
    this.bar.hidden = true;
    pane.append(this.bar);
  }

  /** Previewing: the pages take no other clicks. */
  get previewing(): boolean { return !!this.proposals; }

  /**
   * A file opened: offer once when it has structures that aren't figures, unless the offer is
   * turned off (Settings ▸ Preferences) or the file says not to ask (Don't Ask for This File).
   */
  opened(f: DocFile): void {
    if (this.offered.has(f)) return;
    this.offered.add(f);
    if (f.t.noFigureOffer || this.hooks.allowed?.() === false) return;
    const n = plainStructures(f.t).length;
    if (!n) return;
    this.file = f;
    this.show(`${n === 1 ? 'A structure in this document isn\'t a figure' : `${n} structures in this document aren't figures`}. A figure keeps its area on the page, so drawing in it never moves the text around it.`, [
      ['Preview Figures…', () => this.preview(f), true],
      ['Don\'t Ask for This File', () => this.dontAsk(f), false],
      ['Not Now', () => this.close(), false],
    ]);
  }

  /** Don't Ask for This File: the file keeps the answer (it is saved in the .docx), so opening it again doesn't offer. */
  private dontAsk(f: DocFile): void {
    this.close();
    if (!f.t.noFigureOffer && this.hooks.apply({ ...f.t, noFigureOffer: true }, 'Don\'t ask about figures') === false) return;
    this.hooks.flash('This file won\'t ask again (saved with it). Use All Structures to Figures on the Insert tab later, or turn the offer off for every file in Edit ▸ Settings ▸ Documents, Sheets and Export.');
  }

  /** Convert All Structures to Figures… (from the ribbon): the preview straight away. */
  start(f: DocFile): void {
    if (!plainStructures(f.t).length) { this.hooks.flash('Every structure here is a figure already (or there are none).'); return; }
    this.preview(f);
  }

  /** Leave the file (another tab, or it closed): the bar and preview go. */
  leave(): void { this.close(); }

  private preview(f: DocFile): void {
    this.file = f;
    this.previewed = f.layout();
    this.proposals = proposeFigures(f);
    this.showPreview();
  }

  /**
   * The pages may have changed while the preview shows (typing, Undo, another view): when they have, the figures are worked out again
   * where the structures are now, those left out and the edges dragged kept as they were. With no
   * structure left to make a figure of, the preview goes.
   */
  edited(): void {
    const f = this.file, was = this.proposals;
    if (!f || !was || f.layout() === this.previewed) return;
    this.previewed = f.layout();
    const same = (a: Proposal, b: Proposal) => a.ids.length === b.ids.length && a.ids.every((id, i) => id === b.ids[i]);
    this.drag = null;
    this.proposals = proposeFigures(f).map((p) => {
      const o = was.find((x) => same(x, p));
      if (!o) return p;
      const { min } = p;
      return { ...p, on: o.on, rect: { x1: min.x1 + o.rect.x1 - o.min.x1, y1: min.y1 + o.rect.y1 - o.min.y1, x2: min.x2 + o.rect.x2 - o.min.x2, y2: min.y2 + o.rect.y2 - o.min.y2 } };
    });
    if (this.proposals.length) this.showPreview(); else this.close();
  }

  private showPreview(): void {
    if (!this.proposals) return;
    this.paint();
    const n = this.proposals.length;
    this.show(`${n === 1 ? 'One figure' : `${n} figures`}, as shown. Drag a figure's edges or corners to resize it; click its label to exclude or include it.`, [
      ['Convert to Figures', () => void this.accept(), true],
      ['Cancel', () => this.close(), false],
    ]);
  }

  private async accept(): Promise<void> {
    const f = this.file;
    if (!f || !this.proposals) return;
    // (loaded first, and nothing waited for after it: the proposals and the text they go into are of one moment)
    const { insertDrawing } = await import('../io/clipboard');
    this.edited();
    const ps = this.proposals;
    if (!ps || this.file !== f) return;
    const n = ps.filter((p) => p.on).length;
    const t = figuresMade(f, ps, insertDrawing);
    this.close();
    // (another document shown while that loaded: not put into it)
    if (this.hooks.file && this.hooks.file() !== f) return;
    if (n) this.hooks.apply(t, n === 1 ? 'Convert Structure to Figure' : 'Convert Structures to Figures');
  }

  private close(): void {
    this.proposals = null;
    this.drag = null;
    this.bar.hidden = true;
    this.paint();
  }

  private show(text: string, buttons: [string, () => void, boolean][]): void {
    this.bar.replaceChildren();
    const span = document.createElement('span');
    span.textContent = text;
    this.bar.append(span);
    for (const [label, run, primary] of buttons) {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = label;
      if (primary) b.className = 'primary';
      b.addEventListener('click', run);
      this.bar.append(b);
    }
    this.bar.hidden = false;
  }

  /** The preview on the pages (each view draws it over everything): in every pane, so one clicked while it shows (View ▸ Split) shows it too, and closing it takes it off both. */
  private paint(): void {
    const shown = this.proposals?.map((p, i) => ({ rect: p.rect, on: p.on, label: `Figure ${i + 1}${p.ids.length > 1 ? ` · ${p.ids.length} structures` : ''}` })) ?? null;
    for (const v of new Set([...(this.hooks.views?.() ?? []), this.hooks.view()])) v.proposals = shown;
    this.hooks.redraw();
  }

  /** Which edges of which figure are under a point (the document's points), or its label. */
  private hit(p: { x: number; y: number }): { i: number; l: boolean; t: boolean; r: boolean; b: boolean; label: boolean } | null {
    const ps = this.proposals;
    if (!ps) return null;
    const m = 5 / this.hooks.view().zoom;
    for (let i = ps.length - 1; i >= 0; i--) {
      const r = ps[i].rect;
      const lbl = this.hooks.view().proposalLabel(i);
      if (lbl && p.x >= lbl.x1 && p.x <= lbl.x2 && p.y >= lbl.y1 && p.y <= lbl.y2) return { i, l: false, t: false, r: false, b: false, label: true };
      if (p.x < r.x1 - m || p.x > r.x2 + m || p.y < r.y1 - m || p.y > r.y2 + m) continue;
      const e = { l: Math.abs(p.x - r.x1) <= m, t: Math.abs(p.y - r.y1) <= m, r: Math.abs(p.x - r.x2) <= m, b: Math.abs(p.y - r.y2) <= m };
      if (e.l || e.t || e.r || e.b) return { i, ...e, label: false };
    }
    return null;
  }

  /** The pointer over the pages while previewing: the cursor for what a drag would do. */
  hover(p: { x: number; y: number }): string {
    const h = this.hit(p);
    if (!h) return 'default';
    if (h.label) return 'pointer';
    if ((h.l && h.t) || (h.r && h.b)) return 'nwse-resize';
    if ((h.r && h.t) || (h.l && h.b)) return 'nesw-resize';
    return h.l || h.r ? 'ew-resize' : 'ns-resize';
  }

  /** A press while previewing: an edge starts a drag, a label leaves its figure out (or puts it back). True when it was taken. */
  down(p: { x: number; y: number }): boolean {
    const h = this.hit(p);
    if (!h) return true;
    const ps = this.proposals!;
    if (h.label) { ps[h.i].on = !ps[h.i].on; this.paint(); return true; }
    this.drag = { i: h.i, l: h.l, t: h.t, r: h.r, b: h.b, from: p, rect: { ...ps[h.i].rect } };
    return true;
  }

  move(p: { x: number; y: number }): void {
    const d = this.drag, ps = this.proposals;
    if (!d || !ps) return;
    const pr = ps[d.i];
    const dx = p.x - d.from.x, dy = p.y - d.from.y;
    const r = { ...d.rect };
    // never smaller than the structures in it
    if (d.l) r.x1 = Math.min(pr.min.x1, d.rect.x1 + dx);
    if (d.r) r.x2 = Math.max(pr.min.x2, d.rect.x2 + dx);
    if (d.t) r.y1 = Math.min(pr.min.y1, d.rect.y1 + dy);
    if (d.b) r.y2 = Math.max(pr.min.y2, d.rect.y2 + dy);
    pr.rect = r;
    this.paint();
  }

  up(): void { this.drag = null; }
}
