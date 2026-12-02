// A document's own clipboard type (text, figures and fields copied in a document) as it comes back
// from the clipboard when it isn't the copy this window made: another window, another program or a
// page can write it. Its text is checked as text/own-copy.ts checks it; each figure and field is
// rebuilt from the settings it must have and the plain ones it may have, its text checked the same
// way, and one that doesn't read so is left out (its place in the text goes with it, as for a figure
// that isn't there: pasteOwn). Settings that tie a figure to a Word file (its kept Word properties,
// a Chem4Word or ChemDraw object, Zotero's live fields) or place it on the page are left out: a
// pasted figure sits in the text.

import type { ParaStyle, TableCell, TableData, TextRun } from '../model';
import type { DocObject } from './document';
import { cleanRef, type Reference } from './references';
import { ownCopy } from '../text/own-copy';
import { soundContents } from '../io/clip-check';

/** Our own copy of document text: its runs, paragraphs, figures and fields, and the references its citations cite. */
export interface OwnCopy { runs: TextRun[]; paras: ParaStyle[]; objects: Record<number, DocObject>; references?: Reference[]; /** Which open document it was copied from (so a compound number pasted back into it stays the same compound). */ from?: string }

/** The most figures and fields, and references, a copy may bring. */
const MAX_OBJECTS = 10_000, MAX_REFS = 10_000;
/** The longest text setting kept (a field's name, an equation's TeX, a picture is longer: its own limit). */
const MAX_STR = 100_000, MAX_PICTURE = 50_000_000;

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const isStr = (v: unknown): v is string => typeof v === 'string' && v.length <= MAX_STR;
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const isEnum = <T extends string>(v: unknown, of: readonly T[]): v is T => typeof v === 'string' && (of as readonly string[]).includes(v);

/** Settings of `v` copied to `out` when they are of their kind (others left out). */
function plain(v: Obj, out: Obj, kinds: Record<string, 'str' | 'bool' | [number, number]>): Obj {
  for (const [k, t] of Object.entries(kinds)) {
    const x = v[k];
    if (t === 'str' ? isStr(x) : t === 'bool' ? typeof x === 'boolean' : isNum(x)) out[k] = Array.isArray(t) ? clamp(x as number, t[0], t[1]) : x;
  }
  return out;
}

/** Runs and paragraph styles of an object's own text, checked; null when they don't read so. */
function text(runs: unknown, paras: unknown): { runs: TextRun[]; paras?: ParaStyle[] } | null {
  const t = ownCopy({ runs, ...(paras != null ? { paras } : {}) }, 'own');
  return t ? { runs: t.runs, ...(paras != null ? { paras: t.paras } : {}) } : null;
}

const FIGURE: Record<string, 'str' | 'bool' | [number, number]> = { scale: [0.01, 100], alt: 'str', rot: [-360, 360], flipH: 'bool', flipV: 'bool' };

function cell(v: unknown, cols: number): TableCell | null {
  if (!isObj(v)) return null;
  const t = text(v.runs, v.paras);
  if (!t) return null;
  const out: Obj = { ...t };
  plain(v, out, { span: [1, cols], rowSpan: [1, 10_000], fill: 'str' });
  if (isEnum(v.align, ['left', 'center', 'right', 'justify'] as const)) out.align = v.align;
  if (isEnum(v.valign, ['center', 'bottom'] as const)) out.valign = v.valign;
  return out as unknown as TableCell;
}

function table(v: unknown): TableData | null {
  if (!isObj(v) || !Array.isArray(v.cols) || !Array.isArray(v.rows)) return null;
  const n = v.cols.length;
  if (!n || n > 1000 || v.rows.length > 10_000 || !v.cols.every(isNum)) return null;
  const rows: TableCell[][] = [];
  for (const row of v.rows) {
    // (every row holds a cell for each column, those under a spanning cell too)
    if (!Array.isArray(row) || row.length !== n) return null;
    const cells = row.map((c) => cell(c, n));
    if (cells.some((c) => !c)) return null;
    rows.push(cells as TableCell[]);
  }
  const out: Obj = { cols: v.cols.map((w) => clamp(w as number, 0, 100_000)), rows, head: isNum(v.head) ? clamp(Math.floor(v.head), 0, rows.length) : 0, lines: isEnum(v.lines, ['acs', 'grid', 'none'] as const) ? v.lines : 'grid' };
  plain(v, out, { lineW: [0, 100], size: [0.5, 4000], style: 'str', noRepeat: 'bool' });
  if (Array.isArray(v.align) && v.align.length === n && v.align.every((a) => isEnum(a, ['left', 'center', 'right', 'justify'] as const))) out.align = [...v.align];
  for (const k of ['title', 'notes'] as const) {
    if (v[k] == null) continue;
    const t = text(v[k], null);
    if (!t) return null;
    out[k] = t.runs;
  }
  return out as unknown as TableData;
}

/** A text box's place: as copied when it reads as one, else in the paragraph it is pasted into, at its left. */
function float(v: unknown): Obj {
  if (!isObj(v) || !isEnum(v.wrap, ['square', 'topBottom', 'behind', 'front'] as const) || !isNum(v.x) || !isNum(v.y)) return { wrap: 'square', x: 0, y: 0 };
  const out: Obj = { wrap: v.wrap, x: clamp(v.x, -100_000, 100_000), y: clamp(v.y, -100_000, 100_000) };
  plain(v, out, { gap: [0, 1000], gapTop: [0, 1000], gapBottom: [0, 1000], gapRight: [0, 1000] });
  if (isEnum(v.side, ['bothSides', 'left', 'right'] as const)) out.side = v.side;
  if (isEnum(v.xFrom, ['margin', 'page'] as const)) out.xFrom = v.xFrom;
  if (isEnum(v.yFrom, ['para', 'margin', 'page'] as const)) out.yFrom = v.yFrom;
  if (isEnum(v.align, ['left', 'center', 'right'] as const)) out.align = v.align;
  return out;
}

/** One figure or field rebuilt from what it must and may have; null when it doesn't read as one. */
export function ownObject(v: unknown): DocObject | null {
  if (!isObj(v)) return null;
  switch (v.kind) {
    case 'drawing': {
      const contents = soundContents(v.contents);
      return contents ? (plain(v, { kind: 'drawing', contents }, FIGURE) as unknown as DocObject) : null;
    }
    case 'picture': {
      if (typeof v.src !== 'string' || v.src.length > MAX_PICTURE || !/^data:image\//i.test(v.src) || !isNum(v.w) || !isNum(v.h)) return null;
      const out: Obj = { kind: 'picture', src: v.src, w: clamp(v.w, 1, 100_000), h: clamp(v.h, 1, 100_000) };
      if (isObj(v.px) && isNum(v.px.w) && isNum(v.px.h)) out.px = { w: clamp(Math.round(v.px.w), 1, 1e6), h: clamp(Math.round(v.px.h), 1, 1e6) };
      if (isObj(v.crop) && [v.crop.l, v.crop.t, v.crop.r, v.crop.b].every(isNum)) out.crop = { l: clamp(v.crop.l as number, 0, 1), t: clamp(v.crop.t as number, 0, 1), r: clamp(v.crop.r as number, 0, 1), b: clamp(v.crop.b as number, 0, 1) };
      return plain(v, out, FIGURE) as unknown as DocObject;
    }
    case 'textbox': {
      const t = text(v.runs, v.paras);
      if (!t || !isNum(v.w)) return null;
      const out: Obj = { kind: 'textbox', ...t, w: clamp(v.w, 1, 100_000), float: float(v.float) };
      return plain(v, out, { h: [1, 100_000], fill: 'str', geo: 'str' }) as unknown as DocObject;
    }
    case 'note': {
      const t = text(v.runs, v.paras);
      return t ? (plain(v, { kind: 'note', ...t }, { end: 'bool', lead: 'str' }) as unknown as DocObject) : null;
    }
    case 'table': {
      const t = table(v.table);
      return t ? { kind: 'table', table: t } : null;
    }
    case 'seq': {
      if (!isStr(v.name)) return null;
      const out: Obj = { kind: 'seq', name: v.name };
      if (isObj(v.si) && Object.values(v.si).every(isStr)) out.si = { ...v.si };
      return out as unknown as DocObject;
    }
    case 'ref': return Number.isSafeInteger(v.target) ? { kind: 'ref', target: v.target as number } : null;
    case 'cite': return Array.isArray(v.refs) && v.refs.length <= 1000 && v.refs.every(isStr) ? { kind: 'cite', refs: [...v.refs] } : null;
    case 'bib': return { kind: 'bib' };
    case 'toc': return isNum(v.levels) ? (plain(v, { kind: 'toc', levels: clamp(Math.round(v.levels), 1, 9) }, { noLinks: 'bool' }) as unknown as DocObject) : null;
    case 'tof': return isStr(v.name) ? { kind: 'tof', name: v.name } : null;
    case 'math': return isStr(v.tex) ? { kind: 'math', tex: v.tex } : null;
    case 'index': return plain(v, { kind: 'index' }, { cols: [1, 4], right: 'bool', letters: 'bool' }) as unknown as DocObject;
    case 'toa': return isNum(v.cat) ? (plain(v, { kind: 'toa', cat: clamp(Math.round(v.cat), 0, 1000) }, { passim: 'bool' }) as unknown as DocObject) : null;
    case 'form': {
      if (!isEnum(v.type, ['text', 'check', 'drop'] as const)) return null;
      const out = plain(v, { kind: 'form', type: v.type }, { name: 'str', value: 'str', checked: 'bool', help: 'str' });
      if (Array.isArray(v.items) && v.items.length <= 1000 && v.items.every(isStr)) out.items = [...v.items];
      return out as unknown as DocObject;
    }
    case 'si': return isEnum(v.what, ['id', 'label', 'page'] as const) && isStr(v.key) && isStr(v.text) ? { kind: 'si', what: v.what, key: v.key, text: v.text } : null;
    default: return null;
  }
}

/**
 * A document's own clipboard type not written by the copy made here, checked (see the top of this
 * file); null when its text doesn't read as a copy's, so the clipboard's HTML or text is pasted.
 */
export function checkedOwn(v: unknown): OwnCopy | null {
  if (!isObj(v) || !isObj(v.objects)) return null;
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
  const references = Array.isArray(v.references)
    ? v.references.slice(0, MAX_REFS).filter((r): r is Obj => isObj(r) && typeof r.id === 'string' && r.id !== '').map((r) => cleanRef(r))
    : [];
  return { ...text, objects, ...(references.length ? { references } : {}), ...(typeof v.from === 'string' ? { from: v.from } : {}) };
}
