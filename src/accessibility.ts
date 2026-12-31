// Accessibility: alt text on pictures, charts and structures, and the checker (Review > Check
// Accessibility) that finds what makes a drawing, deck, document or workbook hard to use with a
// screen reader or for people with low vision: things with no alt text, text that doesn't stand
// out from what is behind it, slides without titles, headings that skip a level, and things read
// out of order. The contrast rule is WCAG 2.2's (success criterion 1.4.3): 4.5 to 1, or 3 to 1
// for large text (18 pt, or 14 pt bold); the rest follow what Office's own checkers look for.

import type { Doc, Atom, Caption, Shape, Contents, ParaStyle, TextRun } from './model';

const isEmptyText = (c: Pick<Caption, 'runs'>): boolean => !c.runs.some((r) => r.text.trim());
import type { DocText, HeaderFooter, HfBody, HfKey } from './document/document';
import { usedObjects, floatOf, noteStyle, styleOf } from './document/document';
import { headingsOf } from './document/navigation';
import { HF_KEYS, hfOnPage, kindOf, numberZone, plainLook, zonesFor } from './document/hf-bodies';
import { sectionsOf } from './document/sections';
import { resolveTable } from './document/table-styles';
import { cellRect, coveringCell, layoutTable, type PlacedText } from './table';
import { arialWidth } from './text-metrics';
import type { ScreenFills } from './deck/deck';
import { SCRIPTS, WORD_SCRIPTS } from './text/layout';
import type { Workbook } from './sheet/workbook';
import { rowOf, colOf, cellName } from './sheet/refs';
import { isInk } from './design/ink';
import { stackItems } from './editor/stacking';
import { turnAbout } from './geom';
import { shapeHit, shapeMid, shapeRect, shapeTurn } from './objects';
import { slideCellLook, styledRuns } from './deck/table-styles';
import { isCovered, NOTE_SCALE } from './table';
import { drawnAtomIds } from './editor/frames';
import { colorChannels } from './render/css-color';
import { formulaReader } from './richtext';
import { plainTitle } from './sheet/chart';

/** What is read of a page as laid out (PageBox): which header and footer it shows. */
type LaidPage = Parameters<typeof hfOnPage>[1];
import { FADE, SHADE, tint } from './colours';

// ---------------------------------------------------------------- alt text

/** A structure's own alt text: the first set on one of its atoms (none: it is described by its SMILES). */
export function structureAlt(atoms: Iterable<Atom>): string | undefined {
  let best: Atom | undefined;
  for (const a of atoms) if (a.alt?.trim() && (!best || a.id < best.id)) best = a;
  return best?.alt?.trim();
}

/** The alt text of the structures in a drawing's contents (their own, joined), or of the one shape that is all there is in it (a bracket, a symbol, an orbital), if any. */
export function contentsAlt(c: Pick<Contents, 'atoms'> & Partial<Pick<Contents, 'captions' | 'arrows' | 'shapes'>>): string | undefined {
  if (!c.atoms.length && c.shapes?.length === 1 && !c.captions?.length && !c.arrows?.length) return c.shapes[0].alt?.trim() || undefined;
  const seen = new Set<string>();
  for (const a of [...c.atoms].sort((x, y) => x.id - y.id)) if (a.alt?.trim()) seen.add(a.alt.trim());
  return seen.size ? [...seen].join(' ') : undefined;
}

/** Give the structure `atomId` is in its alt text (empty takes it off): kept on its first atom. One undo step. */
export function setStructureAlt(doc: Doc, atomId: number, text: string): void {
  const frag = [...doc.fragmentOf(atomId)].sort((a, b) => a - b);
  if (!frag.length) return;
  const t = text.trim();
  doc.edit('Alt Text', () => {
    for (const id of frag) if (doc.atoms.get(id)?.alt) doc.updateAtom(id, { alt: undefined });
    if (t) doc.updateAtom(frag[0], { alt: t });
  });
}

// ---------------------------------------------------------------- contrast

/** A colour's relative luminance (WCAG 2.2), from "#rrggbb" or "#rgb". */
export function luminance(hex: string): number {
  const h = hex.replace('#', '');
  const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h.slice(0, 6);
  const ch = [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
}

/** How much two colours differ in brightness, 1 (the same) to 21 (black on white). */
export function contrastRatio(a: string, b: string): number {
  const la = luminance(a), lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** The least contrast text needs: 3 to 1 when large (18 pt, or 14 pt and bold), 4.5 to 1 otherwise. */
export function neededContrast(size: number, bold: boolean): number {
  return size >= 18 || (bold && size >= 14) ? 3 : 4.5;
}

/** Which lines of a run in formula style have text set as a subscript or superscript (the 2 of H2O). */
function scriptLines(partsOf: ReturnType<typeof formulaReader>, k: number): Set<number> {
  const out = new Set<number>();
  let at = 0;
  for (const p of partsOf(k)) {
    const lines = p.text.split('\n');
    if (p.pos !== 'base') lines.forEach((x, i) => { if (x.trim()) out.add(at + i); });
    at += lines.length - 1;
  }
  return out;
}

/**
 * The contrast a run needs at the size it is drawn at, `scale` that of subscripts and superscripts:
 * those set so, and those formula style sets by itself (`inFormula`, asked only where it matters).
 */
function neededFor(r: TextRun, ratio: number, size: number, bold: boolean, scale: number, inFormula: () => boolean): number {
  const need = neededContrast(size, bold), small = neededContrast(size * scale, bold);
  if (r.sub || r.sup) return small;
  return r.formula && ratio >= need && ratio < small && inFormula() ? small : need;
}

/**
 * A color as "#rrggbb" for the contrast check: "#rgb", "#rrggbb", an opaque "#rgba" or
 * "#rrggbbaa", rgb() or hsl() as CSS writes them, or one of CSS's color names (render/css-color.ts
 * colorChannels, the grammar File > Check Figure for Journal reads colors with; past 0 to 255, or
 * 0% to 100%, taken at the end, as CSS does). null for one that can't be read there (or that lets
 * what is behind it show through), which the check leaves out rather than guess.
 */
export function hexOf(c: string | undefined): string | null {
  if (!c) return null;
  const s = c.trim().toLowerCase();
  if (/^#([0-9a-f]{3}|[0-9a-f]{6})$/.test(s)) return s;
  const ch = colorChannels(s);
  // (anything short of opaque isn't)
  if (!ch || !(ch[3] >= 1)) return null;
  return '#' + ch.slice(0, 3).map((x) => Math.round(x).toString(16).padStart(2, '0')).join('');
}

/** "#rrggbb" for a color seen `t` of the way through to the one behind it (0: only the color, 1: only what is behind). */
function mix(c: string, behind: string, t: number): string {
  const rgb = (hex: string) => { const h = hex.replace('#', ''); const f = h.length === 3 ? h.split('').map((x) => x + x).join('') : h; return [0, 2, 4].map((i) => parseInt(f.slice(i, i + 2), 16)); };
  const a = rgb(c), b = rgb(behind);
  return '#' + a.map((v, i) => Math.round(v * (1 - t) + b[i] * t).toString(16).padStart(2, '0')).join('');
}

/**
 * The colors seen at a filled shape over these ones (as "#rrggbb" where they can be read): a fill with no
 * color of its own is drawn in its outline's, else black, as the renderer's fillInk; a see-through fill
 * (Transparency) is seen mixed with what is behind it, a faded one as the light tint it is drawn in, and a
 * shaded or gradient one runs from one color to another: text has to stand out from both ends and from the
 * color halfway, where gray text on black to white would not show.
 */
export function fillOver(s: Shape, under: string[]): string[] {
  const ink = s.fillColor ?? s.color ?? '#000000', light = (k: number) => tint(ink, k);
  const run = (from: string, to: string): string[] => { const a = hexOf(from), b = hexOf(to); return a && b ? [from, mix(a, b, 0.5), to] : [from, to]; };
  const inks = s.fill === 'faded' ? [light(FADE)] : s.fill === 'shaded' ? run(light(SHADE), ink) : s.fill === 'gradient' ? run(ink, s.fill2 ?? '#ffffff') : [ink];
  const t = Math.max(0, Math.min(1, s.transparency ?? 0));
  if (!t) return inks;
  return ends(inks.flatMap((c) => under.map((u) => {
    const a = hexOf(c), b = hexOf(u);
    return a && b ? mix(a, b, t) : t < 0.5 ? c : u;
  })));
}

// ---------------------------------------------------------------- the checker

/** The most hard-to-read text found listed for one document or sheet (the rest is the same fix, and is only counted). */
const MAX_SHOWN = 50;

/** Adds hard-to-read text to `out`: the first MAX_SHOWN as issues, the rest as a count on the last of those. */
function capped(out: Issue[]): (i: Issue) => void {
  let n = 0;
  let last: Issue | null = null;
  return (i) => {
    n++;
    if (n <= MAX_SHOWN) { out.push(i); last = i; } else if (last) last.more = n - MAX_SHOWN;
  };
}

export type IssueLevel = 'error' | 'warning' | 'tip';

/** What an issue is about, so the pane can go to it (and fix the alt text there). */
export type IssuePlace =
  | { kind: 'drawing'; slide?: number; atoms?: number[]; shapes?: number[]; captions?: number[] }
  | { kind: 'doc-object'; id: number }
  | { kind: 'doc-para'; para: number }
  | { kind: 'doc-hf'; section: number; key: HfKey; id?: number }
  | { kind: 'cell'; sheet: number; row: number; col: number }
  | { kind: 'sheet-object'; sheet: number; id: number }
  | { kind: 'sheet-chart'; sheet: number; id: number }
  | { kind: 'sheet'; sheet: number };

export interface Issue {
  level: IssueLevel;
  /** The rule broken: issues are grouped by it. */
  rule: Rule;
  /** What and where, in a few words ("Picture 2 on slide 3"). */
  where: string;
  place: IssuePlace;
  /** More about this one (the colours and their contrast, the heading levels). */
  detail?: string;
  /** How many more like it there are after it that are not listed. */
  more?: number;
}

export type Rule = 'alt-missing' | 'alt-smiles' | 'contrast' | 'slide-title' | 'title-repeated' | 'reading-order' | 'heading-order' | 'table-header' | 'floating' | 'merged-cells' | 'sheet-name';

/** Each rule's name in the pane, how much it matters, why, and how to fix it. */
export const RULES: Record<Rule, { name: string; level: IssueLevel; why: string; fix: string }> = {
  'alt-missing': { name: 'Missing alt text', level: 'error', why: 'Screen readers read alt text out in place of a picture or chart. Without it, people who can\'t see it miss what it shows.', fix: 'Select it and choose Alt Text… (right-click) to say in a sentence or two what it shows.' },
  'alt-smiles': { name: 'Structure described only by its SMILES', level: 'tip', why: 'A structure with no alt text of its own is described by its SMILES, which a screen reader spells out a character at a time.', fix: 'Add alt text that names the compound or says what the scheme shows (Alt Text… on the right-click menu). The SMILES stays in the file for programs to read.' },
  contrast: { name: 'Hard-to-read text contrast', level: 'warning', why: 'Text needs to stand out from what is behind it: a contrast of at least 4.5 to 1, or 3 to 1 for large text (WCAG 2.2).', fix: 'Make the text darker or the background lighter (or the other way around).' },
  'slide-title': { name: 'Missing slide title', level: 'error', why: 'Screen reader users go from slide to slide by their titles, and the titles name the slides in outlines and the slide list.', fix: 'Type a title into the slide\'s title placeholder (choose a layout with a title if it has none). It can be off the slide if it shouldn\'t show.' },
  'title-repeated': { name: 'Duplicate slide title', level: 'warning', why: 'Slides with the same title are hard to tell apart when going from slide to slide by title.', fix: 'Give each slide its own title ("Results (2 of 3)").' },
  'reading-order': { name: 'Check reading order', level: 'warning', why: 'A screen reader reads a slide\'s things in the order they are stacked (the order they are saved), which can differ from the order they are seen.', fix: 'Move the title so it doesn\'t overlap other things (it is then read first), or bring the things to the front in the order they should be read.' },
  'heading-order': { name: 'Skipped heading level', level: 'warning', why: 'Headings give a document its outline. A heading more than one level below the one before it makes the outline hard to follow.', fix: 'Use the next level down (Heading 2 after Heading 1).' },
  'table-header': { name: 'Missing table header', level: 'warning', why: 'Header rows let screen readers say which column a cell is in.', fix: 'Make the first row a heading row (Table Design ▸ Header Row, or Format Table).' },
  floating: { name: 'Object not in line with text', level: 'warning', why: 'Screen readers can lose their place around things that float over or behind the text.', fix: 'Set Wrap Text to In Line with Text (right-click), and put it after the paragraph it belongs to.' },
  'merged-cells': { name: 'Merged cells', level: 'warning', why: 'Screen readers count cells across and down to say where they are; merged cells throw the count out.', fix: 'Unmerge them (Home ▸ Merge & Center), and use Center Across Selection for a title instead.' },
  'sheet-name': { name: 'Default sheet name', level: 'tip', why: 'A name that says what a sheet holds helps everyone find their way around the workbook.', fix: 'Double-click the sheet\'s tab and give it a name.' },
};

const issue = (rule: Rule, where: string, place: IssuePlace, detail?: string): Issue => ({ level: RULES[rule].level, rule, where, place, ...(detail ? { detail } : {}) });

/** A caption's plain text, shortened to name it in the pane. */
function captionName(c: Pick<Caption, 'runs'>): string {
  const t = c.runs.map((r) => r.text).join('').replace(/\s+/g, ' ').trim();
  return t.length > 30 ? `"${t.slice(0, 28)}…"` : `"${t}"`;
}

function shapeName(s: Shape, n: number): string {
  if (s.name?.trim()) return s.name.trim();
  if (s.chart) return `Chart ${n}`;
  if (s.math) return `Equation ${n}`;
  if (s.video) return s.video.audio ? `Sound ${n}` : `Video ${n}`;
  return `Picture ${n}`;
}

type Box = { x1: number; y1: number; x2: number; y2: number };
const overlaps = (a: Box, b: Box) => a.x1 < b.x2 - 0.5 && b.x1 < a.x2 - 0.5 && a.y1 < b.y2 - 0.5 && b.y1 < a.y2 - 0.5;
const holds = (a: Box, x: number, y: number) => x >= a.x1 && x <= a.x2 && y >= a.y1 && y <= a.y2;

export interface DrawingCheck {
  /** Which slide (for slides), counted from 0. */
  slide?: number;
  /** The number it shows, when the first slide's isn't 1. */
  slideNumber?: number;
  /** A caption's box on the page (the renderer's, when it is drawing this one; roughly worked out when not given). */
  captionBox?(c: Caption): Box;
  /** Look for slide titles (slides only). */
  slideTitle?: boolean;
  /** The filled shapes the slide's template draws behind everything on it, back to front (deck.ts pageFills). */
  behind?: Shape[];
  /** A canvas slide: the filled shapes its template keeps on the screen at each keyframe (deck.ts screenFills), and the part of the canvas shown there. */
  screens?: readonly ScreenFills[];
}

/** Roughly where a caption's text is: its placeholder's box, or its lines at about half an em a character. */
export function roughCaptionBox(c: Caption, size: number): Box {
  if (c.wrap && c.boxH) {
    if (c.inBox) return { x1: c.x - c.inBox.l, y1: c.y - c.inBox.dy, x2: c.x + c.wrap + c.inBox.r, y2: c.y - c.inBox.dy + c.boxH };
    const top = c.y - 0.9 * size;
    return { x1: c.x, y1: top, x2: c.x + c.wrap, y2: top + c.boxH };
  }
  const lines = c.runs.map((r) => r.text).join('').split('\n');
  const w = c.wrap ?? Math.max(...lines.map((l) => l.length)) * size * 0.5;
  return { x1: c.x, y1: c.y - 0.9 * size, x2: c.x + w, y2: c.y + (lines.length - 0.6) * size * 1.2 };
}

/** The background color `fg` stands out from least. */
const hardest = (fg: string, bgs: string[]): string => bgs.reduce((a, b) => (contrastRatio(fg, b) < contrastRatio(fg, a) ? b : a));

/** The lightest and darkest of several colors and the one halfway down the list between them (blends stacked on blends would double them each time). */
function ends(list: string[]): string[] {
  const known = list.filter((c) => hexOf(c)).sort((a, b) => luminance(hexOf(a)!) - luminance(hexOf(b)!));
  return known.length > 3 ? [known[0], known[known.length >> 1], known[known.length - 1]] : [...new Set(list)];
}

/** What makes a drawing (or one slide, or a design) hard to use with a screen reader or to read. */
export function checkDrawing(doc: Doc, opts: DrawingCheck = {}): Issue[] {
  const out: Issue[] = [];
  const base = (c: Caption) => (c.ph ? doc.textStyles?.[c.ph] : undefined);
  // (the sizes text with none of its own is drawn at: a placeholder's from the master, a shape's as the
  // master's body text, renderer.ts geoTextSize, and a plain caption's the drawing style's)
  const sizeOf = (c: Caption) => base(c)?.size ?? doc.style.captionSize;
  const shapeSize = doc.textStyles?.body?.size ?? doc.style.captionSize;
  const textColor = (c: Caption) => base(c)?.color ?? '#000000';
  const captionBox = (c: Caption) => opts.captionBox?.(c) ?? roughCaptionBox(c, base(c)?.size ?? c.runs[0]?.size ?? sizeOf(c));
  const on = opts.slide !== undefined ? ` on slide ${opts.slideNumber ?? opts.slide + 1}` : '';
  const at = (p: Omit<Extract<IssuePlace, { kind: 'drawing' }>, 'kind'>): IssuePlace => ({ kind: 'drawing', ...(opts.slide !== undefined ? { slide: opts.slide } : {}), ...p });
  // pictures and charts without alt text
  let n = 0;
  for (const s of doc.shapes.values()) {
    if (s.kind !== 'picture' || s.hidden || s.picture) continue;
    n++;
    // an equation reads as its LaTeX
    if (s.math || s.alt?.trim()) continue;
    out.push(issue('alt-missing', `${shapeName(s, n)}${on}`, at({ shapes: [s.id] })));
  }
  // structures with only their SMILES
  let k = 0;
  // (not a hidden figure's or object's, as for the pictures above: it isn't drawn, and Go To would select it unseen)
  const drawn = new Set(drawnAtomIds(doc));
  for (const frag of doc.fragments()) {
    if (![...frag].some((id) => drawn.has(id))) continue;
    const all = [...frag].map((id) => doc.atoms.get(id)).filter((a): a is Atom => !!a);
    const atoms = all.filter((a) => !a.attach && !a.multi);
    if (atoms.length < 2 && !atoms.some((a) => a.label || a.z !== 6)) continue;
    k++;
    // (the alt text is kept on the structure's first atom, which may be a point of attachment: look at all of them)
    if (!structureAlt(all)) out.push(issue('alt-smiles', `Structure ${k}${on}`, at({ atoms: atoms.map((a) => a.id) })));
  }
  // text that doesn't stand out from what is behind it
  const filled = [...doc.shapes.values()].filter((s) => (s.kind === 'rect' || s.kind === 'oval' || s.kind === 'geo') && s.filled && !s.hidden && (s.transparency ?? 0) < 1 && !isInk(s))
    .sort((a, b) => (a.z ?? 0) - (b.z ?? 0));
  // (the stacking order: by z, then as added, as drawn)
  const stack = new Map([...doc.shapes.values()].sort((a, b) => (a.z ?? 0) - (b.z ?? 0)).map((s, i) => [s, i]));
  /** What shows at the middle of a box: the background and the fills over it, or (for a shape's own
   *  text) only those stacked below that shape. */
  const bgAt = (b: Box, above?: Shape): string[] => {
    const mx = (b.x1 + b.x2) / 2, my = (b.y1 + b.y2) / 2;
    const top = above ? stack.get(above) ?? Infinity : Infinity;
    const over = (fills: readonly Shape[], p: { x: number; y: number }): string[] => fills.reduce((under, s) => (shapeHit(s, p, 0) ? fillOver(s, under) : under), [doc.background]);
    // (on a canvas slide, what is behind it at each keyframe that shows it: it has to stand out at every one)
    const seen = (opts.screens ?? []).filter((v) => holds(v.view, mx, my));
    let bg = seen.length ? [...new Set(seen.flatMap((v) => over(v.fills, { x: (mx - v.view.x1) / v.k, y: (my - v.view.y1) / v.k })))] : over(opts.behind ?? [], { x: mx, y: my });
    for (const s of filled) if ((stack.get(s) ?? 0) < top && shapeHit(s, { x: mx, y: my }, 0)) bg = fillOver(s, bg);
    return bg;
  };
  // (at most 50 hard-to-read texts listed, as for a document or a workbook's cells)
  const add = capped(out);
  for (const c of doc.captions.values()) {
    if (c.hidden || isEmptyText(c)) continue;
    const bgs = bgAt(captionBox(c)).map(hexOf).filter((x): x is string => !!x);
    if (!bgs.length) continue;
    let worst: { ratio: number; need: number; fg: string; bg: string } | null = null;
    const partsOf = formulaReader(c.runs);
    for (const [k, r] of c.runs.entries()) {
      if (!r.text.trim()) continue;
      const fg = hexOf(r.color ?? textColor(c));
      if (!fg) continue;
      const bg = hardest(fg, bgs), ratio = contrastRatio(fg, bg), need = neededFor(r, ratio, r.size ?? sizeOf(c), !!(r.bold ?? base(c)?.bold), SCRIPTS.size, () => scriptLines(partsOf, k).size > 0);
      if (ratio < need && (!worst || ratio < worst.ratio)) worst = { ratio, need, fg, bg };
    }
    if (!worst) continue;
    add(issue('contrast', `Text ${captionName(c)}${on}`, at({ captions: [c.id] }), `${worst.fg} on ${worst.bg}: ${worst.ratio.toFixed(1)} to 1 (needs ${worst.need} to 1)`));
  }
  for (const s of doc.shapes.values()) {
    if (!s.text?.runs.some((r) => r.text.trim()) || s.hidden) continue;
    const under = bgAt(shapeRect(s), s);
    const bgs = (s.filled && (s.transparency ?? 0) < 1 ? fillOver(s, under) : under).map(hexOf).filter((x): x is string => !!x);
    if (!bgs.length) continue;
    const { runs } = s.text, partsOf = formulaReader(runs);
    for (const [k, r] of runs.entries()) {
      const fg = hexOf(r.color ?? '#000000');
      if (!r.text.trim() || !fg) continue;
      const bg = hardest(fg, bgs), ratio = contrastRatio(fg, bg), need = neededFor(r, ratio, r.size ?? shapeSize, !!r.bold, SCRIPTS.size, () => scriptLines(partsOf, k).size > 0);
      if (ratio < need) { add(issue('contrast', `Text in ${s.name?.trim() || 'a shape'}${on}`, at({ shapes: [s.id] }), `${fg} on ${bg}: ${ratio.toFixed(1)} to 1 (needs ${need} to 1)`)); break; }
    }
  }
  // tables: no heading row (as in a document), and text hard to read on its cell's color
  let tables = 0;
  for (const s of doc.shapes.values()) {
    if (s.kind !== 'table' || !s.table || s.hidden) continue;
    tables++;
    const t = s.table, name = s.name?.trim() || `Table ${tables}`;
    if (!t.head && t.rows.length > 1) out.push(issue('table-header', `${name}${on}`, at({ shapes: [s.id] })));
    const size = t.size ?? doc.style.captionSize;
    // (each cell's own place on the table: what is behind the table can change across it)
    const lay = layoutTable(t, doc.style.captionSize, (x, sz, _f, st) => arialWidth(x, sz, st.includes('bold')));
    // (turned with the table)
    const behind = (b: Box) => { const q = turnAbout({ x: s.x1 + (b.x1 + b.x2) / 2, y: s.y1 + (b.y1 + b.y2) / 2 }, shapeMid(s), shapeTurn(s)); return bgAt({ x1: q.x, y1: q.y, x2: q.x, y2: q.y }, s); };
    const text = (p: PlacedText | null) => behind(p ? { x1: p.x + p.lay.box.x1, y1: p.y + p.lay.box.y1, x2: p.x + p.lay.box.x2, y2: p.y + p.lay.box.y2 } : { x1: 0, y1: 0, x2: lay.width, y2: lay.height });
    /** The first of these runs that is hard to read on `fill`, listed (one for each table: the rest is the same fix). */
    const flag = (runs: TextRun[] | undefined, fill: string[], sz: number): boolean => {
      const bgs = fill.map(hexOf).filter((x): x is string => !!x), partsOf = formulaReader(runs ?? []);
      for (const [k, r] of (bgs.length ? runs ?? [] : []).entries()) {
        const fg = hexOf(r.color ?? '#000000');
        if (!r.text.trim() || !fg) continue;
        const bg = hardest(fg, bgs), ratio = contrastRatio(fg, bg), need = neededFor(r, ratio, r.size ?? sz, !!r.bold, SCRIPTS.size, () => scriptLines(partsOf, k).size > 0);
        if (ratio >= need) continue;
        add(issue('contrast', `Text in ${name}${on}`, at({ shapes: [s.id] }), `${fg} on ${bg}: ${ratio.toFixed(1)} to 1 (needs ${need} to 1)`));
        return true;
      }
      return false;
    };
    if (flag(t.title, text(lay.title), size) || flag(t.notes, text(lay.notes), size * NOTE_SCALE)) continue;
    t.rows.some((row, r) => row.some((cell, c) => {
      if (!cell.runs.some((x) => x.text.trim()) || isCovered(t, r, c)) return false;
      const look = slideCellLook(t, r, c), own = cell.fill ?? (cell.noFill ? undefined : look?.fill);
      return flag(styledRuns(cell.runs, look), own ? [own] : behind(cellRect(t, lay, r, c)), size);
    }));
  }
  if (opts.slideTitle) {
    const title = [...doc.captions.values()].find((c) => c.ph === 'title');
    if (!title || isEmptyText(title)) out.push(issue('slide-title', `Slide ${opts.slideNumber ?? (opts.slide ?? 0) + 1}`, at(title ? { captions: [title.id] } : {})));
    else if (titleOverlaps(doc, title, captionBox(title))) out.push(issue('reading-order', `Slide ${opts.slideNumber ?? (opts.slide ?? 0) + 1}`, at({ captions: [title.id] }), 'The title overlaps other things, so it is read after them'));
  }
  return out;
}

/**
 * Does a slide's title overlap something stacked behind it (so it can't be read first without
 * changing how the slide looks)? Things are read back to front, so one stacked in front of the
 * title (Format > Order > Bring to Front) is read after it and doesn't count.
 */
export function titleOverlaps(doc: Doc, title: Caption, box: Box): boolean {
  const order = stackItems(doc);
  const rank = new Map<string, number>();
  order.forEach((it, i) => { for (const id of it.ids) rank.set(`${it.kind} ${id}`, i); });
  const mine = rank.get(`caption ${title.id}`) ?? Infinity;
  const behind = (kind: string, id: number) => (rank.get(`${kind} ${id}`) ?? -1) < mine;
  for (const s of doc.shapes.values()) if (!s.hidden && !s.ring && !s.pin && overlaps(box, shapeRect(s)) && behind('shape', s.id)) return true;
  for (const a of doc.atoms.values()) if (holds(box, a.x, a.y) && behind('structure', a.id)) return true;
  for (const r of doc.arrows.values()) if (!r.hidden && overlaps(box, { x1: Math.min(r.tail.x, r.head.x), y1: Math.min(r.tail.y, r.head.y), x2: Math.max(r.tail.x, r.head.x), y2: Math.max(r.tail.y, r.head.y) }) && behind('arrow', r.id)) return true;
  return false;
}

/** The slide titles that more than one slide has (by their text), for the checker; `number`: the first slide's. */
export function repeatedTitles(titles: (string | null)[], number = 1): Issue[] {
  const out: Issue[] = [];
  const seen = new Map<string, number>();
  titles.forEach((t, i) => {
    const key = t?.replace(/\s+/g, ' ').trim().toLowerCase();
    if (!key) return;
    const first = seen.get(key);
    if (first === undefined) seen.set(key, i);
    else out.push(issue('title-repeated', `Slide ${i + number}`, { kind: 'drawing', slide: i }, `Same title as slide ${first + number}: "${t!.trim()}"`));
  });
  return out;
}

/** What stands for a page number among the text checked, and how an issue about it is named. */
const PAGE_NUMBER = { text: 'Page number', pageNumber: true };
type CheckedRun = TextRun & { pageNumber?: boolean };

/**
 * The headers and footers a document's pages can show, each once under the section it belongs to:
 * a first page's or even pages' only where that section, or one linked to it, has them. With the
 * document's `pages` as laid out, only those one of them shows (one page has no even page's).
 */
function shownHf(t: DocText, pages?: readonly LaidPage[]): { section: number; key: HfKey; hf: HeaderFooter; body?: HfBody }[] {
  const out: { section: number; key: HfKey; hf: HeaderFooter; body?: HfBody }[] = [];
  if (!t.hf) return out;
  const secs = sectionsOf(t);
  const at = (s: number, key: HfKey) => `${s} ${key}`;
  const shown = pages && new Set(pages.flatMap((p) => (['header', 'footer'] as const).map((kind) => { const on = hfOnPage(secs, p, kind); return at(on.section, on.key); })));
  let section = 0, seen = new Set<HfKey>();
  for (const sec of secs) {
    if (!sec.linked) { section = sec.index; seen = new Set(); }
    const { hf } = sec;
    for (const key of HF_KEYS) {
      if (seen.has(key) || (key.startsWith('first') && !hf.firstPage) || (key.startsWith('even') && !hf.oddEven)) continue;
      if (shown && !shown.has(at(section, key))) continue;
      seen.add(key);
      out.push({ section, key, hf, body: hf.bodies?.[key] });
    }
  }
  return out;
}

/** What makes a document hard to use with a screen reader or to read. `pages`: as laid out for printing, to leave out headers and footers none of them shows. `fields`: what the fields show, page numbers as laid out. */
export function checkDocument(t: DocText, page = t.pageColor ?? '#ffffff', pages?: readonly LaidPage[], fields?: () => Map<number, string>): Issue[] {
  const out: Issue[] = [];
  let pics = 0, charts = 0, figs = 0, tables = 0;
  const hfs = shownHf(t, pages);
  // (not what only a header or footer no page shows holds: a file keeps those, and there is nowhere to go to)
  const used = usedObjects({ objects: t.objects, runs: [...t.runs, ...hfs.flatMap((h) => h.body?.runs ?? [])] });
  // (one in a header or footer is gone to there, unless the text has it too)
  const inText = usedObjects({ objects: t.objects, runs: t.runs });
  const inHf = new Map<number, IssuePlace>();
  for (const { section, key, body } of hfs) if (body) for (const id of usedObjects({ objects: t.objects, runs: body.runs })) if (!inHf.has(id) && !inText.has(id)) inHf.set(id, { kind: 'doc-hf', section, key, id });
  const placeOf = (id: number): IssuePlace => inHf.get(id) ?? { kind: 'doc-object', id };
  for (const id of used) {
    const o = t.objects[id];
    if (!o) continue;
    if (o.kind === 'picture') {
      const name = o.chart ? `Chart ${++charts}` : `Picture ${++pics}`;
      if (!o.alt?.trim()) out.push(issue('alt-missing', name, placeOf(id)));
    } else if (o.kind === 'drawing') {
      figs++;
      if (o.contents.atoms.length && !o.alt?.trim() && !contentsAlt(o.contents)) out.push(issue('alt-smiles', `Structure or scheme ${figs}`, placeOf(id)));
    } else if (o.kind === 'table') {
      tables++;
      if (!o.table.head && o.table.rows.length > 1) out.push(issue('table-header', `Table ${tables}`, placeOf(id)));
    }
    const fl = floatOf(o);
    if (fl && (fl.wrap === 'behind' || fl.wrap === 'front') && o.kind !== 'textbox') out.push(issue('floating', o.kind === 'drawing' ? `Structure or scheme ${figs}` : o.kind === 'picture' ? (o.chart ? `Chart ${charts}` : `Picture ${pics}`) : 'A text box', placeOf(id), fl.wrap === 'behind' ? 'Behind the text' : 'In front of the text'));
  }
  // headings that skip a level
  let last = 0;
  for (const h of headingsOf(t, fields)) {
    if (h.level > last + 1) out.push(issue('heading-order', `"${h.text.length > 30 ? h.text.slice(0, 28) + '…' : h.text}"`, { kind: 'doc-para', para: h.para }, `Heading ${h.level} after ${last ? `Heading ${last}` : 'the start of the document'}`));
    last = h.level;
  }
  // colored text on the page (or its paragraph's shading, or its highlight)
  // (on a dark page every paragraph can be hard to read: the first 50 are listed, as for a workbook's cells)
  const bg = hexOf(page) ?? '#ffffff';
  const add = capped(out);
  type Look = { color?: string; size?: number; bold?: boolean };
  /** The first hard-to-read text of each paragraph of `runs` (with `once`, only of the first such paragraph). */
  const readable = (runs: CheckedRun[], look: (para: number) => Look, back: (para: number) => string | null, place: (para: number) => IssuePlace, on = '', once = false) => {
    let para = 0;
    const flagged = new Set<number>(), partsOf = formulaReader(runs);
    for (const [k, r] of runs.entries()) {
      if (r.obj !== undefined || !r.text) continue;
      let small: Set<number> | undefined;
      // (each line of the run is checked as part of its own paragraph; text with no color of its own
      // is its paragraph style's color, else black, which is hard to read on a dark highlight or page too;
      // with no size or bold of its own, it is its paragraph style's size and weight, as it is drawn)
      r.text.split('\n').forEach((line, i) => {
        if (i) para++;
        if (!line.trim() || flagged.has(para) || (once && flagged.size)) return;
        const st = look(para);
        const what = r.pageNumber ? line : `Text "${line.trim().slice(0, 28)}${line.trim().length > 28 ? '…' : ''}"`;
        const fg = hexOf(r.color === undefined ? st.color ?? '#000000' : r.color), behind = hexOf(r.highlight) ?? back(para);
        if (!fg || !behind) return;
        // (a subscript or superscript is drawn smaller than its size says)
        const ratio = contrastRatio(fg, behind), need = neededFor(r, ratio, r.size ?? st.size ?? 11, !!(r.bold ?? st.bold), WORD_SCRIPTS.size, () => (small ??= scriptLines(partsOf, k)).has(i));
        if (ratio >= need) return;
        flagged.add(para);
        add(issue('contrast', what + on, place(para), `${fg} on ${behind}: ${ratio.toFixed(1)} to 1 (needs ${need} to 1)`));
      });
    }
  };
  const shaded = (paras: ParaStyle[] | undefined, behind: string | null = bg) => (p: number) => { const s = paras?.[p]?.shade; return s ? hexOf(s) : behind; };
  readable(t.runs, (p) => styleOf(t, t.paras[p]), shaded(t.paras), (para) => ({ kind: 'doc-para', para }));
  // the headers and footers (each section's own)
  // (text in these takes only its size from its paragraph's style, and is black unless colored itself, as it is drawn)
  const sizeOf = (paras: ParaStyle[] | undefined) => (p: number): Look => ({ size: styleOf(t, paras?.[p]).size });
  // (a first page left unnumbered shows none: when it is the only page with this footer, there is no number to read)
  const secs = sectionsOf(t);
  const numbered = (section: number, key: HfKey) => !pages || pages.some((p) => { const on = hfOnPage(secs, p, kindOf(key)); return on.section === section && on.key === key && !(p.starts && !p.hf.onFirst); });
  for (const { section, key, hf, body } of hfs) {
    const place: IssuePlace = { kind: 'doc-hf', section, key };
    // (a page number is drawn as the text beside it, so it is looked at too: on its own it is all there is)
    const plain = [...zonesFor(hf, key).filter((z) => z.trim()).map((text) => ({ text })), ...(numberZone(hf, key) >= 0 && numbered(section, key) ? [PAGE_NUMBER] : [])];
    const isNumber = (r: TextRun) => { const o = r.obj !== undefined ? t.objects[r.obj] : undefined; return o?.kind === 'field' && o.code === 'page'; };
    const noNumber = !hf.firstPage && hf.numbers !== 'none' && !numbered(section, key);
    const runs = body?.runs.filter((r) => !(noNumber && isNumber(r))).map((r) => (isNumber(r) ? { ...r, obj: undefined, ...PAGE_NUMBER } : r));
    readable(runs ?? plain, body ? sizeOf(body.paras) : () => ({ size: plainLook(t, hf).size }), shaded(body?.paras), () => place, ` in the ${kindOf(key)}`, true);
  }
  // table cells (on their own shading or their table style's), text boxes and notes
  for (const id of used) {
    const o = t.objects[id];
    const place = placeOf(id);
    if (o?.kind === 'table') {
      const res = resolveTable(o.table, t.tableStyles);
      o.table.rows.forEach((row, r) => row.forEach((cell, c) => {
        // (covered by a merged cell: not drawn)
        const own = coveringCell(o.table, r, c);
        if (own.r !== r || own.c !== c) return;
        const fill = res.fill[r]?.[c], look = res.text[r]?.[c];
        readable(cell.runs, (p) => ({ ...sizeOf(cell.paras)(p), color: look?.color, bold: look?.bold }), shaded(cell.paras, fill ? hexOf(fill) : bg), () => place, ' in a table', true);
      }));
    } else if (o?.kind === 'textbox') readable(o.runs, sizeOf(o.paras), shaded(o.paras, o.fill ? hexOf(o.fill) : bg), () => place, ' in a text box', true);
    else if (o?.kind === 'note') readable(o.runs, () => ({ size: noteStyle(t).size }), shaded(o.paras), () => place, o.end ? ' in an endnote' : ' in a footnote', true);
  }
  return out;
}

/** What makes a workbook hard to use with a screen reader or to read. */
export function checkWorkbook(book: Workbook): Issue[] {
  const out: Issue[] = [];
  book.sheets.forEach((s, si) => {
    const on = ` on ${s.name}`;
    let pics = 0;
    for (const o of s.objects) {
      if (o.kind !== 'picture') continue;
      pics++;
      if (!o.descr?.trim()) out.push(issue('alt-missing', `Picture ${pics}${on}`, { kind: 'sheet-object', sheet: si, id: o.id }));
    }
    s.charts.forEach((c, i) => {
      if (!c.alt?.trim()) out.push(issue('alt-missing', `${plainTitle(c.title) ? `Chart "${plainTitle(c.title)}"` : `Chart ${i + 1}`}${on}`, { kind: 'sheet-chart', sheet: si, id: c.id }));
    });
    for (const m of s.merges) out.push(issue('merged-cells', `${cellName(m.r1, m.c1)}:${cellName(m.r2, m.c2)}${on}`, { kind: 'cell', sheet: si, row: m.r1, col: m.c1 }));
    for (const tb of s.tables) if (!tb.header) out.push(issue('table-header', `Table ${tb.name ?? ''}${on}`.replace('  ', ' '), { kind: 'cell', sheet: si, row: tb.range.r1, col: tb.range.c1 }));
    if (/^Sheet\d+$/i.test(s.name) && book.sheets.length > 1) out.push(issue('sheet-name', s.name, { kind: 'sheet', sheet: si }));
    // coloured text on a coloured fill (or the white page)
    const add = capped(out);
    for (const [k, cell] of s.cells) {
      const st = cell.style;
      if (!st || (!st.color && !st.fill) || !(cell.input ?? '').trim()) continue;
      // (no fill, or a clear one, is the white page; any other color that can't be read is left out, not taken for black or white)
      const clear = !st.fill?.trim() || /^(transparent|none)$/i.test(st.fill.trim());
      const fg = st.color ? hexOf(st.color) : '#000000', bg = clear ? '#ffffff' : hexOf(st.fill);
      if (!fg || !bg) continue;
      const ratio = contrastRatio(fg, bg), need = neededContrast(st.size ?? 11, !!st.bold);
      if (ratio >= need) continue;
      add(issue('contrast', `${cellName(rowOf(k), colOf(k))}${on}`, { kind: 'cell', sheet: si, row: rowOf(k), col: colOf(k) }, `${fg} on ${bg}: ${ratio.toFixed(1)} to 1 (needs ${need} to 1)`));
    }
  });
  return out;
}

/** Issues grouped by rule, errors first, then warnings, then tips. */
export function groupIssues(list: Issue[]): { rule: Rule; level: IssueLevel; items: Issue[] }[] {
  const order: IssueLevel[] = ['error', 'warning', 'tip'];
  const groups = new Map<Rule, Issue[]>();
  for (const i of list) {
    const g = groups.get(i.rule);
    if (g) g.push(i); else groups.set(i.rule, [i]);
  }
  return [...groups].map(([rule, items]) => ({ rule, level: RULES[rule].level, items }))
    .sort((a, b) => order.indexOf(a.level) - order.indexOf(b.level));
}

