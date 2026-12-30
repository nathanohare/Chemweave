// A document's own clipboard type (text, figures and fields copied in a document) as it comes back
// from the clipboard when it isn't the copy this window made: another window, another program or a
// page can write it. Its text is checked as text/own-copy.ts checks it. Each figure and field is
// rebuilt from the settings it has that the program knows, each of its kind (a number brought into
// a sane range; a setting of the wrong kind left out), its text checked the same way; one without
// what it must have is left out (its place in the text goes with it, as for a figure that isn't
// there: pasteOwn). Settings kept only to write a Word file back as it was (Word's own figure
// properties, a Chem4Word or ChemDraw object, Word's picture changes) and Zotero's live fields are
// left out.

import type { ParaStyle, TextRun } from '../model';
import type { DocObject, FromPicture } from './document';
import { cleanRef, type Reference } from './references';
import type { ReviewView } from './revisions';
import { ownCopy } from '../text/own-copy';
import { OBJECT_CHAR } from './document';
import { finiteNumbers, soundChart, soundContents } from '../io/clip-check';
import { withoutBook, type ChartBox } from '../sheet/chart-box';
import { MAX_TABLE_CELLS, OWN_MAX_COLS } from '../table';

/** Our own copy of document text: its runs, paragraphs, figures and fields, and the references its citations cite. */
export interface OwnCopy { runs: TextRun[]; paras: ParaStyle[]; objects: Record<number, DocObject>; references?: Reference[]; /** Which open document it was copied from (so a compound number pasted back into it stays the same compound). */ from?: string;
  /** Copied in a header or footer, a note or a text box (not the document's text or a table cell): pasted into a box of the same kind, its figures and fields come back with it. */
  box?: OwnBox;
  /**
   * Cut (this window's copy only). `on`: not pasted yet, so the next paste takes its bookmarks, index entries and marked
   * citations along. `gone`: its text was deleted, not only marked so by Track Changes. The texts it was cut from (`ed`,
   * `was`, `now`) and pasted into (`pasted`) are to know them again after Undo and Redo.
   */
  moved?: {
    gone: boolean; on: boolean; ed: object; was: object; now: object; pasted?: { was: object; now?: object };
    /** Where it was cut from partway into a line, and the style of its last paragraph: pasted right back, that one's marks are its own again. */
    back?: { runs: TextRun[]; at: number; last: ParaStyle };
  };
  /** The text each field showed where it was copied: a field the box it is pasted into can't hold goes in as that text. */
  shown?: Record<number, string>;
  /** Its figures and fields in text the markup view left out when it was copied (a tracked deletion in No Markup): what a paste leaves out is not said of them. */
  hidden?: number[];
  /** The markup view it was copied in, where that leaves text out: a box shows and takes what was seen then. */
  view?: ReviewView }

/** The kinds of box typed into apart from the document's text: a header or footer, a note, a text box. */
export type OwnBox = 'hf' | 'note' | 'textbox';

/** The most figures and fields, and references, a copy may bring. */
const MAX_OBJECTS = 10_000, MAX_REFS = 10_000;
/** The longest text setting kept, and the longest picture or embedded file (as a data URL). */
const MAX_STR = 100_000, MAX_DATA = 50_000_000, MAX_INK = 2_000_000;
/** Places and lengths, in points: far beyond any page. */
const FAR = 1e6;

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * What a setting must be: a number (brought into its range), a whole number, text, true or false,
 * one of some words, a list of one kind, an object of known settings (`need`: those it must have),
 * null or a kind, or a check of its own (undefined: not one).
 */
type Spec =
  | { num: [number, number] } | { int: [number, number] } | 'str' | 'data' | 'bool'
  | { oneOf: readonly string[] } | { list: Spec; max?: number } | { obj: Record<string, Spec>; need?: string[] }
  | { orNull: Spec } | { make: (v: unknown, stored?: boolean) => unknown };

const num = (lo = -FAR, hi = FAR): Spec => ({ num: [lo, hi] });
const int = (lo: number, hi: number): Spec => ({ int: [lo, hi] });
const oneOf = (...of: string[]): Spec => ({ oneOf: of });
const list = (of: Spec, max = 10_000): Spec => ({ list: of, max });
const obj = (o: Record<string, Spec>, ...need: string[]): Spec => ({ obj: o, need });
/** A shape's id; a long line of ink's holds all its points. */
const geoId: Spec = { make: (v) => (typeof v === 'string' && (v.length <= MAX_STR || (v.length <= MAX_INK && /^ink:[\d.]+:[\d,]*$/.test(v))) ? v : undefined) };
const clamp = (v: number, [lo, hi]: [number, number]) => Math.min(hi, Math.max(lo, v));

/** `v` rebuilt by `s`: undefined when it isn't of its kind. `stored`: from a file saved here rather than a copy, whose other settings stay. */
function rebuild(v: unknown, s: Spec, depth = 0, stored = false): unknown {
  if (depth > 20) return undefined;
  if (s === 'str') return typeof v === 'string' && (stored || v.length <= MAX_STR) ? v : undefined;
  if (s === 'data') return typeof v === 'string' && (stored || v.length <= MAX_DATA) ? v : undefined;
  if (s === 'bool') return typeof v === 'boolean' ? v : undefined;
  if ('num' in s) return typeof v === 'number' && !Number.isNaN(v) ? clamp(v, s.num) : undefined;
  if ('int' in s) return typeof v === 'number' && !Number.isNaN(v) ? clamp(Math.round(v), s.int) : undefined;
  if ('oneOf' in s) return typeof v === 'string' && s.oneOf.includes(v) ? v : undefined;
  if ('orNull' in s) return v === null ? null : rebuild(v, s.orNull, depth + 1, stored);
  if ('make' in s) return s.make(v, stored) ?? undefined;
  if ('list' in s) {
    if (!Array.isArray(v) || v.length > (s.max ?? 10_000)) return undefined;
    const out: unknown[] = [];
    for (const x of v) { const y = rebuild(x, s.list, depth + 1, stored); if (y === undefined) return undefined; out.push(y); }
    return out;
  }
  if (!isObj(v)) return undefined;
  const out: Obj = {};
  for (const [k, ks] of Object.entries(s.obj)) {
    if (v[k] === undefined) continue;
    const y = rebuild(v[k], ks, depth + 1, stored);
    // (a setting of the wrong kind is left out; one the object must have leaves it out)
    if (y !== undefined) out[k] = y;
  }
  // (what a file saved here has besides: settings a copy doesn't carry)
  if (stored) for (const [k, x] of Object.entries(v)) if (k !== '__proto__' && !Object.hasOwn(s.obj, k) && finiteNumbers(x)) out[k] = x;
  return (s.need ?? []).every((k) => out[k] !== undefined) ? out : undefined;
}

const viewSpec = obj({ mode: oneOf('all', 'simple', 'none', 'original'), hidden: list('str', 1000), insDel: 'bool' }, 'mode');
/** Runs and paragraph styles of an object's own text, checked as the copy's text is. */
const runs: Spec = { make: (v) => ownCopy({ runs: v }, 'own')?.runs };
const paras: Spec = { make: (v) => (Array.isArray(v) ? ownCopy({ runs: [], paras: v }, 'own')?.paras : undefined) };

const box = obj({ x: num(), y: num(), w: num(), h: num() }, 'x', 'y', 'w', 'h');
const size = obj({ w: num(0), h: num(0) }, 'w', 'h');
const sides = obj({ l: num(), t: num(), r: num(), b: num() }, 'l', 't', 'r', 'b');
/** A figure's frame and shadow (FigureLook). */
const figureLook = obj({ frame: num(0, 1000), frameColor: 'str', shadow: oneOf('soft', 'hard') });
/** A floating figure's place (Float). */
const float = obj({
  wrap: oneOf('square', 'topBottom', 'behind', 'front'), side: oneOf('bothSides', 'left', 'right'), x: num(), y: num(),
  xFrom: oneOf('margin', 'page'), yFrom: oneOf('para', 'margin', 'page'), align: oneOf('left', 'center', 'right'),
  gap: num(0, 1000), gapTop: num(0, 1000), gapBottom: num(0, 1000), gapRight: num(0, 1000), z: int(-FAR, FAR), group: int(0, FAR),
  name: 'str', hidden: 'bool', inline: 'bool', past: 'bool', effect: sides,
}, 'wrap', 'x', 'y');
const crop = obj({ l: num(0, 1), t: num(0, 1), r: num(0, 1), b: num(0, 1) }, 'l', 't', 'r', 'b');
const point = list(num(), 2);
/** A picture's corrections and colors (PictureFx). */
const fx = obj({
  bright: num(-1, 1), contrast: num(-1, 1), sharpen: num(-1, 1), alpha: num(0, 1), clear: 'str', shape: 'str',
  recolor: { make: (v, stored) => rebuild(v, isObj(v) && v.kind === 'bw' ? obj({ kind: oneOf('bw'), level: num(0, 1) }, 'kind') : isObj(v) && v.kind === 'tint' ? obj({ kind: oneOf('tint'), dark: 'str', light: 'str' }, 'kind', 'dark', 'light') : obj({ kind: oneOf('grey', 'sepia', 'washout') }, 'kind'), 0, stored) },
  bg: obj({ tol: num(0, 255), keep: list(point), drop: list(point) }),
});
/** A file embedded in a Word document (Embedded): its extension names its part, so letters and digits only. */
const embed = obj({
  prog: 'str', part: oneOf('ole', 'package'), ext: { make: (v) => (typeof v === 'string' && /^[A-Za-z0-9]{0,10}$/.test(v) ? v : undefined) },
  data: 'data', name: 'str', icon: 'bool',
}, 'prog', 'part', 'ext', 'data');
// (a file's own picture may be of any length: what the file may hold is bounded as it is unpacked)
const pictureSrc: Spec = { make: (v, stored) => (typeof v === 'string' && (stored || v.length <= MAX_DATA) && /^data:image\//i.test(v) ? v : undefined) };
const picture = obj({
  kind: oneOf('picture'), src: pictureSrc, w: num(1), h: num(1), px: size, scale: num(0.01, 100), look: figureLook, float,
  chart: { make: (v, stored) => (soundChart(v) ? (stored ? v : withoutBook(v as ChartBox)) : undefined) }, crop, fx, embed, alt: 'str', rot: num(-360, 360), flipH: 'bool', flipV: 'bool',
}, 'kind', 'src', 'w', 'h');
/** What a structure made from a picture (Make Editable) keeps of it (FromPicture). */
const fromPicture = obj({
  picture, at: box, style: oneOf('match', 'default'),
  look: obj({ bondLength: num(0), lineWidth: { orNull: num(0) }, labelSize: { orNull: num(0) }, preset: 'str' }, 'bondLength'),
  parts: list({ make: (v, stored) => rebuild(v, isObj(v) && typeof v.molblock === 'string'
    ? obj({ box, molblock: 'str' }, 'molblock')
    : obj({ box, frame: box, graph: obj({ symbols: list('str'), coords: list(point), edges: list(list(num())), confidence: num(0, 1) }, 'symbols', 'coords', 'edges', 'confidence') }, 'graph', 'frame'), 0, stored) }),
  px: size,
  texts: list(obj({ words: list(obj({ t: 'str', box: list(num(), 4), c: num() }, 't', 'box', 'c')), base: num() }, 'words', 'base')),
  trace: obj({ on: 'bool', opacity: num(0, 1), tint: oneOf('original', 'gray', 'blue', 'red') }, 'on', 'opacity', 'tint'),
}, 'picture', 'at', 'style');
/** What a structure keeps of the picture it was made from, stored in a file saved here, without the settings that aren't sound: a copy of it, or null when it is no picture. */
export const storedFromPicture = (v: unknown): FromPicture | null => structuredClone((rebuild(v, fromPicture, 0, true) as FromPicture | undefined) ?? null);
const drawing = obj({
  kind: oneOf('drawing'), contents: { make: (v) => soundContents(v) }, scale: num(0.01, 100), look: figureLook, float, alt: 'str',
  frame: box, rot: num(-360, 360), flipH: 'bool', flipV: 'bool', fromPicture,
}, 'kind', 'contents');
const textbox = obj({
  kind: oneOf('textbox'), runs, paras, w: num(1), h: num(1), fill: 'str', look: figureLook, wfill: 'str', geo: geoId, clear: num(0, 1), pen: oneOf('pen', 'highlighter'),
  // (a text box floats: one whose place doesn't read goes at the left of the paragraph it is pasted into)
  float: { make: (v) => rebuild(v, float) ?? { wrap: 'square', x: 0, y: 0 } },
}, 'kind', 'runs', 'w', 'float');
// (#RRGGBB, or #RRGGBBAA with its opacity, as Word export takes it)
const hex6: Spec = { make: (v) => (typeof v === 'string' && /^#?[0-9a-f]{6}(?:[0-9a-f]{2})?$/i.test(v) ? v : undefined) };
const line = obj({ style: oneOf('none', 'single', 'double', 'dotted', 'dashed'), w: num(0, 1000), color: hex6, word: 'str' }, 'style', 'w', 'color');
const margins = obj({ top: num(0), bottom: num(0), left: num(0), right: num(0) }, 'top', 'bottom', 'left', 'right');
const justify = oneOf('left', 'center', 'right', 'justify');
const cell = obj({
  runs, paras, align: justify, span: int(1, OWN_MAX_COLS), rowSpan: int(1, MAX_TABLE_CELLS), fill: 'str', noFill: 'bool', valign: oneOf('center', 'bottom'), textDir: oneOf('tbRl', 'btLr', 'lrTbV', 'tbRlV', 'tbLrV'),
  fig: size, borders: obj({ top: line, bottom: line, left: line, right: line }),
  pad: obj({ top: num(0), bottom: num(0), left: num(0), right: num(0) }),
}, 'runs');
const tableData = obj({
  cols: list(num(0), OWN_MAX_COLS), rows: list(list(cell, OWN_MAX_COLS), MAX_TABLE_CELLS), head: int(0, MAX_TABLE_CELLS), lines: oneOf('acs', 'grid', 'none'), lineW: num(0, 100),
  edges: list(list(obj({ left: num(), top: num(), bottom: num(), right: num() }, 'left', 'top', 'bottom', 'right'), OWN_MAX_COLS), MAX_TABLE_CELLS), edgesKey: 'str',
  align: list(justify, OWN_MAX_COLS), size: num(0.5, 4000), title: runs, notes: runs, style: 'str', styleColor: 'str',
  look: obj({ header: 'bool', total: 'bool', bandRows: 'bool', firstCol: 'bool', lastCol: 'bool', bandCols: 'bool' }),
  pad: margins, rowH: list({ orNull: obj({ h: num(0), exact: 'bool' }, 'h') }, MAX_TABLE_CELLS), noRepeat: 'bool',
  width: { make: (v) => (v === 'auto' ? v : rebuild(v, obj({ pct: num(0, 1000) }, 'pct'))) }, indent: num(), autofit: 'bool',
  float: obj({ hFrom: oneOf('text', 'margin', 'page'), vFrom: oneOf('text', 'margin', 'page'), x: num(), y: num(),
    xAlign: oneOf('left', 'center', 'right', 'inside', 'outside'), yAlign: oneOf('top', 'center', 'bottom', 'inside', 'outside', 'inline'),
    left: num(0), right: num(0), top: num(0), bottom: num(0), noOverlap: 'bool' }),
}, 'cols', 'rows', 'head', 'lines');
const table: Spec = { make: (v) => {
  const t = rebuild(v, tableData) as { cols: number[]; rows: unknown[][]; head: number } | undefined;
  // (every row holds a cell for each column, those under a spanning cell too)
  if (!t || !t.cols.length || t.rows.some((r) => r.length !== t.cols.length)) return undefined;
  return { ...t, head: Math.min(t.head, t.rows.length) };
} };

/** Each kind of figure and field, and what it is rebuilt from. */
const KINDS: Record<string, Spec> = {
  drawing, picture, textbox,
  table: obj({ kind: oneOf('table'), table }, 'kind', 'table'),
  note: obj({ kind: oneOf('note'), end: 'bool', runs, paras, lead: 'str', mark: 'str' }, 'kind', 'runs'),
  seq: obj({ kind: oneOf('seq'), name: 'str', switches: 'str', text: 'str', hidden: 'bool', si: { make: (v) => (isObj(v) && Object.values(v).every((x) => typeof x === 'string' && x.length <= MAX_STR) ? { ...v } : undefined) } }, 'kind', 'name'),
  ref: obj({ kind: oneOf('ref'), target: int(-1, Number.MAX_SAFE_INTEGER) }, 'kind', 'target'),
  cite: obj({ kind: oneOf('cite'), refs: list('str', 1000) }, 'kind', 'refs'),
  bib: obj({ kind: oneOf('bib') }, 'kind'),
  toc: obj({ kind: oneOf('toc'), levels: int(1, 9), look: list({ orNull: obj({ font: 'str', size: num(0.5, 4000), bold: 'bool', italic: 'bool' }) }, 9), noLinks: 'bool' }, 'kind', 'levels'),
  tof: obj({ kind: oneOf('tof'), name: 'str' }, 'kind', 'name'),
  math: obj({ kind: oneOf('math'), tex: 'str', revs: { list: 'str', max: 100_000 } }, 'kind', 'tex'),
  field: obj({ kind: oneOf('field'), code: oneOf('date', 'time', 'createdate', 'savedate', 'printdate', 'author', 'title', 'subject', 'keywords', 'company', 'filename', 'page', 'numpages', 'ref', 'pageref', 'abovebelow', 'word', 'hidden'), format: 'str', target: 'str', instr: 'str', text: 'str' }, 'kind', 'code'),
  index: obj({ kind: oneOf('index'), cols: int(1, 4), right: 'bool', letters: 'bool', sep: 'str', between: 'str' }, 'kind'),
  toa: obj({ kind: oneOf('toa'), cat: int(0, 1000), passim: 'bool' }, 'kind', 'cat'),
  form: obj({ kind: oneOf('form'), type: oneOf('text', 'check', 'drop'), name: 'str', value: 'str', checked: 'bool', items: list('str', 1000), help: 'str' }, 'kind', 'type'),
  si: obj({ kind: oneOf('si'), what: oneOf('id', 'label', 'page'), key: 'str', text: 'str' }, 'kind', 'what', 'key', 'text'),
};

/** One figure or field rebuilt from what it has (see the top of this file); null when it doesn't read as one. */
export function ownObject(v: unknown): DocObject | null {
  if (!isObj(v) || typeof v.kind !== 'string' || !Object.hasOwn(KINDS, v.kind)) return null;
  return (rebuild(v, KINDS[v.kind]) as DocObject | undefined) ?? null;
}

const MAX_NEST = 32;

/** The texts a figure holds: a table's title, cells and notes, a note's or a text box's own. */
function* textsIn(o: DocObject | undefined): Generator<TextRun[]> {
  if (o?.kind === 'table') {
    if (o.table.title) yield o.table.title;
    for (const row of o.table.rows) for (const c of row) yield c.runs;
    if (o.table.notes) yield o.table.notes;
  } else if (o?.kind === 'note' || o?.kind === 'textbox') yield o.runs;
}

/** How much bigger (in characters of its JSON) a copy may get when each of its figures is written out every time it is used, as saving as .rtf and .odt does with pictures too. */
const MAX_REPEATED = 1_000_000;
/** What a figure or field used again counts for at least: a bibliography or a page number is a few characters here, but each is laid out. */
const MIN_REPEATED = 1000;

/**
 * Whether figures used many times over (a table with ten of one table in it, that one with ten of a third, and so on; one
 * picture put in a million times) make a copy far bigger than it is: a real copy has each in one place. The figures hold no
 * cycle (hasCycleOrDeepNest).
 */
function repeatsTooMuch(runs: TextRun[], objects: Record<number, DocObject>): boolean {
  /** How many times each figure is used in a text (a run can have a figure's character more than once). */
  const usesIn = (rs: TextRun[], into: Map<number, number>) => {
    for (const r of rs) if (r.obj !== undefined && Object.hasOwn(objects, r.obj)) into.set(r.obj, (into.get(r.obj) ?? 0) + r.text.length);
  };
  const inside = new Map<number, Map<number, number>>();
  const top = new Map<number, number>();
  usesIn(runs, top);
  const all = new Map(top);
  for (const k of Object.keys(objects)) {
    const m = new Map<number, number>();
    for (const rs of textsIn(objects[Number(k)])) usesIn(rs, m);
    if (m.size) inside.set(Number(k), m);
    for (const [id, n] of m) all.set(id, (all.get(id) ?? 0) + n);
  }
  if (![...all.values()].some((n) => n > 1)) return false;
  /** Each figure's own size with those of the figures in it, as often as they are used. */
  const sizes = new Map<number, number>();
  let own = 0;
  const total = (uses: Map<number, number>): number => {
    let n = 0;
    for (const [id, times] of uses) n += times * sizeOf(id);
    return n;
  };
  const sizeOf = (id: number): number => {
    const known = sizes.get(id);
    if (known !== undefined) return known;
    const mine = Math.max(JSON.stringify(objects[id]).length, MIN_REPEATED);
    own += mine;
    const size = mine + total(inside.get(id) ?? new Map());
    sizes.set(id, size);
    return size;
  };
  return total(top) - own > MAX_REPEATED;
}

/** Reject cyclic or overly deep object references (a self-referencing note or table). */
function hasCycleOrDeepNest(objects: Record<number, DocObject>): boolean {
  // (each object's height, the most objects nested inside it, kept once worked out: so a deep chain
  // is caught whichever of its objects is visited first, and each object is walked once)
  const height = new Map<number, number>();
  const open = new Set<number>();
  // (`depth`, how far down from where the walk started: past the limit the walk stops, nested too deep)
  const visit = (id: number, depth: number): number => {
    const known = height.get(id);
    if (known !== undefined) return known;
    if (open.has(id) || depth > MAX_NEST) return Infinity;
    open.add(id);
    let h = 0;
    for (const rs of textsIn(objects[id])) for (const r of rs) if (h <= MAX_NEST && r.obj !== undefined && Object.hasOwn(objects, r.obj)) h = Math.max(h, visit(r.obj, depth + 1) + 1);
    open.delete(id);
    height.set(id, h);
    return h;
  };
  for (const k of Object.keys(objects)) if (visit(Number(k), 0) > MAX_NEST) return true;
  return false;
}

/** Whether a copy's tables hold more cells in all than one opened table may (counted before any of them is checked, each taking as long as it is large). */
function tooManyCells(objects: Obj): boolean {
  let n = 0;
  for (const o of Object.values(objects)) {
    const t = isObj(o) && o.kind === 'table' && isObj(o.table) ? o.table : null;
    if (!t) continue;
    // (its lines and row heights are lists as long as its rows)
    const rows = [t.rows, t.edges].map((x) => (Array.isArray(x) ? x.reduce((k: number, r: unknown) => k + (Array.isArray(r) ? Math.max(1, r.length) : 1), 0) : 0));
    n += Math.max(...rows, Array.isArray(t.rowH) ? t.rowH.length : 0);
    if (n > MAX_TABLE_CELLS) return true;
  }
  return false;
}

/** How many bibliographies, and how many lists of any kind (contents, figures, authorities, an index too), a copy may bring: each is laid out from the whole document. */
const MAX_BIBS = 10, MAX_LISTS = 100;
const LISTS: ReadonlySet<DocObject['kind']> = new Set(['bib', 'toc', 'tof', 'index', 'toa'] as const);

/**
 * The text with a figure or field of its own at each place one is used: Document keeps each in one place, and one table
 * shown twice could not be drawn. One used again is a copy of the first, and so are those in it (repeatsTooMuch has said
 * how many there can be), noted in `copies`. A reference inside one points at the caption copied with it. A place whose
 * figure isn't there goes, so that no copy is taken for it, and so does a list past MAX_BIBS and MAX_LISTS.
 */
function eachItsOwn(runs: TextRun[], objects: Record<number, DocObject>, copies: Map<number, number[]>): TextRun[] {
  const seen = new Set<number>();
  // (nor may a copy be taken for a caption that a reference here points at in the document)
  const targets = new Set(Object.values(objects).flatMap((o) => (o.kind === 'ref' ? [o.target] : [])));
  let next = 0;
  const free = (): number => { while (Object.hasOwn(objects, next) || targets.has(next)) next++; return next++; };
  // (a table's title and notes hold words only: a figure there would keep its old number, another figure's in this document)
  const words = (rs: TextRun[]): TextRun[] => rs.filter((r) => r.obj === undefined);
  // (each copy is made from the figure as it came: the first place's own holds that place's figures)
  const came = new Map(Object.entries(objects).map(([k, o]) => [Number(k), o]));
  let bibs = 0, lists = 0;
  const oneMore = (o: DocObject): boolean => !LISTS.has(o.kind) || (++lists <= MAX_LISTS && (o.kind !== 'bib' || ++bibs <= MAX_BIBS));
  /** What the figures in the one being gone through became, and the references in it. */
  type Within = { now: Map<number, number>; refs: { target: number }[] };
  const own = (rs: TextRun[], within?: Within): TextRun[] => rs.flatMap((r): TextRun[] => {
    if (r.obj === undefined) return [r];
    const id = r.obj;
    const o = came.get(id);
    if (!o) return [];
    return [...r.text].flatMap((ch) => {
      if (!oneMore(o)) return [];
      const again = seen.has(id), to = again ? free() : id;
      seen.add(to);
      if (again) { const list = copies.get(id); if (list) list.push(to); else copies.set(id, [to]); }
      within?.now.set(id, to);
      const w: Within = within ?? { now: new Map(), refs: [] };
      const made = inside(o, w);
      objects[to] = made;
      if (made.kind === 'ref') w.refs.push(made);
      if (!within) for (const ref of w.refs) ref.target = w.now.get(ref.target) ?? ref.target;
      return [{ ...r, text: ch, obj: to }];
    });
  });
  const inside = (o: DocObject, w: Within): DocObject => {
    if (o.kind === 'note' || o.kind === 'textbox') return { ...o, runs: own(o.runs, w) };
    if (o.kind !== 'table') return { ...o };
    const { title, notes, rows } = o.table;
    return { ...o, table: { ...o.table, ...(title ? { title: words(title) } : {}), rows: rows.map((row) => row.map((c) => ({ ...c, runs: own(c.runs, w) }))), ...(notes ? { notes: words(notes) } : {}) } };
  };
  return own(runs);
}

/**
 * A document's own clipboard type not written by the copy made here, checked (see the top of this
 * file); null when its text doesn't read as a copy's, so the clipboard's HTML or text is pasted.
 */
export function checkedOwn(v: unknown): OwnCopy | null {
  // (with more cells than a table opens with, the clipboard's HTML is pasted, which says which rows it leaves out)
  if (!isObj(v) || !isObj(v.objects) || tooManyCells(v.objects)) return null;
  const text = ownCopy(v, 'own');
  if (!text) return null;
  const objects: Record<number, DocObject> = {};
  let n = 0;
  for (const [k, o] of Object.entries(v.objects)) {
    if (n >= MAX_OBJECTS) break;
    const id = Number(k);
    const got = Number.isSafeInteger(id) && id >= 0 ? ownObject(o) : null;
    if (got) { objects[id] = got; n++; }
  }
  if (hasCycleOrDeepNest(objects) || repeatsTooMuch(text.runs, objects)) return null;
  const copies = new Map<number, number[]>();
  text.runs = eachItsOwn(text.runs, objects, copies);
  const references = Array.isArray(v.references)
    ? v.references.slice(0, MAX_REFS).filter((r): r is Obj => isObj(r) && typeof r.id === 'string' && r.id !== '').map((r) => cleanRef(r))
    : [];
  // (what an object shows goes to each of its copies too, as long as all of that is no more than a copy may repeat)
  let room = MAX_REPEATED;
  const again = (t: string): boolean => (room -= t.length) >= 0;
  const shown = isObj(v.shown) ? Object.fromEntries(Object.entries(v.shown).slice(0, MAX_OBJECTS).flatMap(([k, t]) => {
    const id = Number(k);
    if (typeof t !== 'string' || !t || !objects[id]) return [];
    const words = t.slice(0, MAX_STR).split(OBJECT_CHAR).join('');
    return [id, ...copies.get(id) ?? []].flatMap((x, i) => (!i || again(words) ? [[x, words]] : []));
  })) as Record<number, string> : undefined;
  const view = rebuild(v.view, viewSpec) as ReviewView | undefined;
  return { ...text, objects, ...(references.length ? { references } : {}), ...(shown ? { shown } : {}), ...(typeof v.from === 'string' ? { from: v.from } : {}), ...(view ? { view } : {}), ...(Array.isArray(v.hidden) ? { hidden: [...new Set(v.hidden.slice(0, MAX_OBJECTS).filter((x): x is number => Number.isSafeInteger(x)))].flatMap((x) => [x, ...copies.get(x) ?? []]) } : {}), ...(v.box === 'hf' || v.box === 'note' || v.box === 'textbox' ? { box: v.box } : {}) };
}
