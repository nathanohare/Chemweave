// Developer ▸ Round-Trip Check: the open document saved in its own file type and read straight
// back, then compared with what is open, so anything the file loses or changes is listed. Nothing
// is written to disk and the open document is not touched.
//
// Things are matched by where they are, not by id (a file gives them new ids): an atom with the
// atom read back nearest it (within half a point), a bond by the atoms at its ends, a text, an
// arrow or a shape by its first point. Every field of a matched pair is compared, numbers to 0.01;
// fields that hold ids (a bond's ends, a step's roles, a group's number) are compared through the
// matching, so a renumbered group is not a difference while a group split in two is.

import type { Atom, Arrow, Bond, Caption, Shape } from '../model';
import { SYMBOLS } from '../chem/elements';
import { REF_FIELDS, remapField, type IdOf, type RefKind } from './remap-refs';

export interface Difference {
  /** What it is about: "Atom 3 (N)", "Bond 2–3", "Drawing style". */
  what: string;
  /**
   * lost, added, changed, or filled: not set in the open document, and given a value by the file.
   * A note says what the check could not compare (too deep, or more than it lists).
   */
  kind: 'lost' | 'added' | 'changed' | 'filled' | 'note';
  /** The field that changed (for "changed"). */
  field?: string;
  before?: string;
  after?: string;
}

/** Fields not compared: the reader's own bookkeeping of where something came from. */
const SKIP = new Set(['id', 'fileLabel', 'cdxInner', 'ole', 'ppt', 'beginEnd', 'endEnd']);
/** Fields that number a group or piece: compared by which things share a number, not the number. */
const SHARED = new Set(['grp', 'piece']);
/**
 * Fields that hold atom ids, at any depth: a bond's ends, a multi-attachment's and a ring's atoms,
 * a variable attachment's ring (ringOf), a caption's structure (attach.atoms), a pin's frame (ref).
 */
const ATOM_REFS = new Set(['a1', 'a2', 'multi', 'ring', 'atoms', 'ringOf', 'ref']);
/** Fields that hold bond ids. */
const BOND_REFS = new Set(['crossing']);
/** Drawing style fields not compared: its name ("From file" for any style read from a file). */
const STYLE_SKIP = new Set(['name']);
/** Bond kinds that point from their first atom to their second. */
const DIRECTED = new Set(['wedge', 'hashWedge', 'hollowWedge', 'wavyWedge', 'dative']);
const NEAR = 0.5;

type Obj = Record<string, unknown>;

/** A value as text for comparing: numbers to 0.01, keys in order, nothing that is undefined. */
export function norm(v: unknown): string {
  return JSON.stringify(v, (_k, x: unknown) => {
    if (typeof x === 'number') { const r = Math.round(x * 100) / 100; return Object.is(r, -0) ? 0 : r; }
    if (x && typeof x === 'object' && !Array.isArray(x)) {
      const o: Obj = {};
      for (const k of Object.keys(x as Obj).sort()) if ((x as Obj)[k] !== undefined) o[k] = (x as Obj)[k];
      return o;
    }
    return x;
  }) ?? 'undefined';
}

/** Not set (undefined or null). */
const unset = (v: unknown): boolean => v === undefined || v === null;
/** Set to nothing: false, 0, '' or an empty list. */
const empty = (v: unknown): boolean => v === false || v === 0 || v === '' || (Array.isArray(v) && v.length === 0);

type Push = (field: string, kind: 'changed' | 'filled', before: unknown, after: unknown) => void;
/** A field's value with its ids put in the other file's numbering (see compareDrawings); as it is when none. */
type MapKey = (key: string, v: unknown) => unknown;
const asIs: MapKey = (_k, v) => v;

/**
 * The differences between a value and the one read back, field by field inside objects and lists:
 * a field that was not set and came back with a value is "filled" (the file wrote the default out),
 * anything else that differs is "changed". `shown` is the value as the open document has it (before
 * ids were matched), for the list.
 */
function diffValue(path: string, x: unknown, y: unknown, shown: unknown, push: Push, map: MapKey = asIs): void {
  if (norm(x) === norm(y)) return;
  // a field not set and one set to nothing (false, 0, '', []) mean the same: the default. Two
  // different nothings (a cell's 0 read back as '') are a difference.
  if ((unset(x) || empty(x)) && (unset(y) || empty(y)) && (unset(x) || unset(y))) return;
  if (unset(x)) { push(path, 'filled', undefined, y); return; }
  const obj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v);
  if (obj(x) && obj(y)) {
    const sx = obj(shown) ? shown : x;
    for (const k of new Set([...Object.keys(x), ...Object.keys(y)])) diffValue(`${path}.${k}`, map(k, x[k]), y[k], sx[k], push, map);
    return;
  }
  if (Array.isArray(x) && Array.isArray(y) && x.some((v) => v && typeof v === 'object')) {
    // item by item; the items one list has past the other's end are lost or added
    const sx = Array.isArray(shown) ? shown : x;
    for (let i = 0; i < Math.max(x.length, y.length); i++) {
      if (i >= y.length) push(`${path}[${i}]`, 'changed', sx[i], undefined);
      else if (i >= x.length) push(`${path}[${i}]`, 'changed', undefined, y[i]);
      else diffValue(`${path}[${i}]`, x[i], y[i], sx[i], push, map);
    }
    return;
  }
  push(path, 'changed', shown, y);
}

/** A short form of a value for the list. */
function show(v: unknown): string {
  if (v === undefined) return '(not set)';
  const t = typeof v === 'string' ? `"${v}"` : norm(v);
  return t.length > 70 ? `${t.slice(0, 67)}…` : t;
}

/**
 * Two long texts that differ, each cut to the part around the first character that differs, so a
 * change late in a long run of text shows ("…the caffeine sa…" → "…the cafeine sam…").
 */
function showPair(a: unknown, b: unknown): [string, string] {
  const sa = show(a), sb = show(b);
  if (typeof a !== 'string' || typeof b !== 'string' || sa !== sb) return [sa, sb];
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  const from = Math.max(0, i - 30);
  const cut = (t: string): string => `"${from ? '…' : ''}${t.slice(from, from + 60)}${t.length > from + 60 ? '…' : ''}"`;
  return [cut(a), cut(b)];
}

/** Pair each of `a` with the nearest unpaired of `b`, by a point, within NEAR (closest pairs first). */
function pairByPlace<T>(a: T[], b: T[], at: (t: T) => { x: number; y: number }, same: (p: T, q: T) => boolean = () => true): Map<T, T> {
  const cands: [number, T, T][] = [];
  for (const p of a) {
    const pa = at(p);
    for (const q of b) {
      const pb = at(q);
      const d = Math.hypot(pa.x - pb.x, pa.y - pb.y);
      // the same kind wins a tie with another kind at the same place
      if (d <= NEAR) cands.push([d + (same(p, q) ? 0 : NEAR), p, q]);
    }
  }
  cands.sort((x, y) => x[0] - y[0]);
  const out = new Map<T, T>();
  const used = new Set<T>();
  for (const [, p, q] of cands) if (!out.has(p) && !used.has(q)) { out.set(p, q); used.add(q); }
  return out;
}

/** Group numbers and the like: which numbers of the first file go with which of the second. */
class Bijection {
  private ab = new Map<unknown, unknown>();
  private ba = new Map<unknown, unknown>();
  /** True when `x` (first) and `y` (second) can stand for each other. */
  fits(x: unknown, y: unknown): boolean {
    if (x === undefined || y === undefined) return x === y;
    const was = this.ab.get(x), back = this.ba.get(y);
    if (was === undefined && back === undefined) { this.ab.set(x, y); this.ba.set(y, x); return true; }
    return was === y && back === x;
  }
}

const plainObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v);
const mapIds = (kind: RefKind, v: unknown, idOf: IdOf): unknown => (typeof v === 'number' ? idOf(kind, v) : Array.isArray(v) ? v.map((x) => mapIds(kind, x, idOf)) : v);

/** A Smart Scheme's record of the marks it put on its text boxes (`marked`), naming them by their new ids. */
function namesInSmart(v: unknown, idOf: IdOf): unknown {
  return plainObj(v) && v.marked !== undefined ? { ...v, marked: mapIds('c', v.marked, idOf) } : v;
}

/** A Newman projection's structure (`link`) and its mark on it (`mark`), by their new ids. */
function namesInNewman(v: unknown, idOf: IdOf): unknown {
  if (!plainObj(v)) return v;
  const { link, mark } = v;
  return {
    ...v,
    ...(plainObj(link) ? { link: { ...link, atoms: mapIds('a', link.atoms, idOf), front: mapIds('a', link.front, idOf), back: mapIds('a', link.back, idOf) } } : {}),
    ...(plainObj(mark) ? { mark: { ...mark, arrows: mapIds('r', mark.arrows, idOf), shapes: mapIds('s', mark.shapes, idOf) } } : {}),
  };
}

/**
 * What a value that names things says, without what depends on how the file numbers them: a frame's
 * members are sets, listed in any order, and a Newman projection's note of its structure as it was
 * (`key`) is written in atom numbers (the structure itself is compared atom by atom).
 */
function withoutNumbering(k: string, v: unknown): unknown {
  if (!plainObj(v)) return v;
  if (k === 'newman' && plainObj(v.link)) return { ...v, link: { ...v.link, key: '' } };
  if (k !== 'frame') return v;
  const out = { ...v };
  for (const f of ['atoms', 'captions', 'arrows', 'shapes']) if (Array.isArray(out[f])) out[f] = [...out[f] as number[]].sort((x, y) => x - y);
  return out;
}

/** For each atom, the lowest number of an atom of its structure (what bonds join). */
function structureNumbers(atoms: Iterable<number>, bonds: Iterable<Bond>): Map<number, number> {
  const next = new Map<number, number[]>();
  for (const id of atoms) next.set(id, []);
  for (const t of bonds) { next.get(t.a1)?.push(t.a2); next.get(t.a2)?.push(t.a1); }
  const out = new Map<number, number>();
  for (const from of [...next.keys()].sort((x, y) => x - y)) {
    if (out.has(from)) continue;
    const todo = [from];
    out.set(from, from);
    while (todo.length) for (const id of next.get(todo.pop()!) ?? []) if (!out.has(id)) { out.set(id, from); todo.push(id); }
  }
  return out;
}

/** A drawing: an open one (its maps) or one read from a file (its lists), with its style when it has one. */
export interface Drawing {
  atoms: Map<number, Atom> | Atom[];
  bonds: Map<number, Bond> | Bond[];
  captions: Map<number, Caption> | Caption[];
  arrows: Map<number, Arrow> | Arrow[];
  shapes: Map<number, Shape> | Shape[];
  style?: object;
}
const each = <T>(m: Map<number, T> | T[]): T[] => (Array.isArray(m) ? m : [...m.values()]);
const byId = <T extends { id: number }>(m: Map<number, T> | T[]): Map<number, T> => (Array.isArray(m) ? new Map(m.map((t) => [t.id, t])) : m);

/** Every difference between a drawing and the same drawing saved and read back. */
export function compareDrawings(da: Drawing, db: Drawing, where = ''): Difference[] {
  const a = { atoms: byId(da.atoms), bonds: byId(da.bonds), captions: each(da.captions), arrows: each(da.arrows), shapes: each(da.shapes) };
  const b = { atoms: byId(db.atoms), bonds: byId(db.bonds), captions: each(db.captions), arrows: each(db.arrows), shapes: each(db.shapes) };
  const out: Difference[] = [];
  const pre = where ? `${where}: ` : '';
  const shared = new Map<string, Bijection>();
  const atomMap = pairByPlace([...a.atoms.values()], [...b.atoms.values()], (t) => t, (p, q) => p.z === q.z);
  const atomId = new Map<number, number>();
  for (const [p, q] of atomMap) atomId.set(p.id, q.id);
  const mapRef = (v: unknown): unknown => (typeof v === 'number' ? atomId.get(v) ?? `missing atom ${v}` : Array.isArray(v) ? v.map(mapRef) : v);
  // bonds by the atoms at their ends (paired before any fields, since a bond can name others it crosses)
  const bKey = (x: number, y: number): string => (x < y ? `${x}-${y}` : `${y}-${x}`);
  const bBonds = new Map([...b.bonds.values()].map((t) => [bKey(t.a1, t.a2), t]));
  const bondPair = new Map<Bond, Bond>();
  const bondId = new Map<number, number>();
  for (const t of a.bonds.values()) {
    const x = atomId.get(t.a1), y = atomId.get(t.a2);
    const q = x !== undefined && y !== undefined ? bBonds.get(bKey(x, y)) : undefined;
    if (q) { bondPair.set(t, q); bondId.set(t.id, q.id); }
  }
  const mapBond = (v: unknown): unknown => (typeof v === 'number' ? bondId.get(v) ?? `missing bond ${v}` : Array.isArray(v) ? v.map(mapBond) : v);
  // arrows by their tails (paired before any fields, since an arrow can name another)
  const arrowPair = pairByPlace(a.arrows, b.arrows, (t) => t.tail);
  const arrowId = new Map<number, number>();
  for (const [p, q] of arrowPair) arrowId.set(p.id, q.id);
  // texts and shapes too: a step's roles, a glued connector's ends and a frame's members name them
  const captionPair = pairByPlace(a.captions, b.captions, (t) => t);
  const shapePair = pairByPlace(a.shapes, b.shapes, (t) => ({ x: t.x1, y: t.y1 }));
  /**
   * A step's roles with each atom they name replaced by one that stands for its structure in the file read back
   * (its lowest number), as an atom is named there only to mean the structure it is in; the same structure once.
   */
  let structures: Map<number, number> | null = null;
  const byStructure = (v: unknown): unknown => {
    if (!plainObj(v)) return v;
    const of = (structures ??= structureNumbers(b.atoms.keys(), b.bonds.values()));
    const roles = (l: unknown): unknown => (Array.isArray(l) ? [...new Set(l.map((r) => (typeof r === 'string' && r[0] === 'a' ? `a${of.get(Number(r.slice(1))) ?? r.slice(1)}` : r)))] : l);
    return Object.fromEntries(Object.entries(v).map(([k, l]) => [k, roles(l)]));
  };
  const ids: Record<RefKind, Map<number, number>> = {
    a: atomId, b: bondId, r: arrowId,
    c: new Map([...captionPair].map(([p, q]) => [p.id, q.id])),
    s: new Map([...shapePair].map(([p, q]) => [p.id, q.id])),
  };
  // (a thing with no match gets an id nothing has, so naming it stays a difference)
  const idOf: IdOf = (kind, id) => ids[kind].get(id) ?? -1 - id;
  const mapKey: MapKey = (k, v) => (ATOM_REFS.has(k) ? mapRef(v) : BOND_REFS.has(k) ? mapBond(v) : v);
  /** A field of a thing of this kind that names other things, with their ids as the file read back has them. */
  const mapNamed = (kind: RefKind, k: string, v: unknown): unknown => {
    if (kind === 's' && k === 'smart') return namesInSmart(v, idOf);
    if (kind === 's' && k === 'newman') return namesInNewman(v, idOf);
    // (a damaged value that names nothing is compared as it is)
    return remapField(kind, k, v, idOf, false) ?? v;
  };

  const fields = (what: string, p: Obj, q: Obj, kind?: RefKind): void => {
    for (const k of new Set([...Object.keys(p), ...Object.keys(q)])) {
      if (SKIP.has(k)) continue;
      const x = p[k], y = q[k];
      if (SHARED.has(k)) {
        let bij = shared.get(k);
        if (!bij) { bij = new Bijection(); shared.set(k, bij); }
        if (x === undefined && y !== undefined) out.push({ what: pre + what, kind: 'filled', field: k, before: show(x), after: show(y) });
        else if (!bij.fits(x, y)) out.push({ what: pre + what, kind: 'changed', field: k, before: show(x), after: show(y) });
        continue;
      }
      if (k === 'grpPath') continue; // follows grp
      const push: Push = (field, how, before, after) => { const [sb, sa] = showPair(before, after); out.push({ what: pre + what, kind: how, field, before: sb, after: sa }); };
      if (kind === 'r' && k === 'step') diffValue(k, byStructure(mapNamed(kind, k, x)), byStructure(y), x, push);
      else if (kind && (REF_FIELDS[kind].includes(k) || (kind === 's' && (k === 'smart' || k === 'newman')))) diffValue(k, withoutNumbering(k, mapNamed(kind, k, x)), withoutNumbering(k, y), x, push);
      else diffValue(k, mapKey(k, x), y, x, push, mapKey);
    }
  };
  const atomName = (id: number, d: { atoms: Map<number, Atom> }): string => {
    const t = d.atoms.get(id);
    if (!t) return `Atom ${id}`;
    const sym = t.label ?? SYMBOLS[t.z] ?? `Z ${t.z}`;
    return `Atom ${id} (${sym})`;
  };

  for (const t of a.atoms.values()) {
    const q = atomMap.get(t);
    if (q) fields(atomName(t.id, a), t as unknown as Obj, q as unknown as Obj, 'a');
    else out.push({ what: pre + atomName(t.id, a), kind: 'lost' });
  }
  const pairedB = new Set(atomMap.values());
  for (const q of b.atoms.values()) if (!pairedB.has(q)) out.push({ what: `${pre}${atomName(q.id, b)} at ${Math.round(q.x)}, ${Math.round(q.y)}`, kind: 'added' });

  const seenBonds = new Set(bondPair.values());
  for (const t of a.bonds.values()) {
    const what = `Bond ${t.id} (atoms ${t.a1}–${t.a2})`;
    const q = bondPair.get(t);
    if (!q) { out.push({ what: pre + what, kind: 'lost' }); continue; }
    // a bond read back the other way round is the same bond (its sides swapped), unless it points
    // one way (a wedge or a dative bond): then that is a difference
    let p = t as unknown as Obj;
    if (atomId.get(t.a1) === q.a2) {
      const side = t.dpos === 'left' ? 'right' : t.dpos === 'right' ? 'left' : t.dpos;
      p = { ...p, a1: t.a2, a2: t.a1, dpos: side };
      if (DIRECTED.has(t.display)) out.push({ what: pre + what, kind: 'changed', field: 'direction', before: `from atom ${t.a1}`, after: `from atom ${t.a2}` });
    }
    fields(what, p, q as unknown as Obj, 'b');
  }
  for (const q of b.bonds.values()) if (!seenBonds.has(q)) out.push({ what: `${pre}Bond ${q.id} (atoms ${q.a1}–${q.a2})`, kind: 'added' });

  const others = <T extends { id: number }>(kind: string, ref: RefKind, la: T[], lb: T[], m: Map<T, T>, name: (t: T) => string): void => {
    for (const t of la) {
      const q = m.get(t);
      if (q) fields(`${kind} ${t.id}${name(t)}`, t as unknown as Obj, q as unknown as Obj, ref);
      else out.push({ what: `${pre}${kind} ${t.id}${name(t)}`, kind: 'lost' });
    }
    const got = new Set(m.values());
    for (const q of lb) if (!got.has(q)) out.push({ what: `${pre}${kind} ${q.id}${name(q)}`, kind: 'added' });
  };
  const text = (runs: { text: string }[] | undefined): string => {
    const t = (runs ?? []).map((r) => r.text).join('').replace(/\s+/g, ' ').trim();
    return t ? ` “${t.length > 30 ? `${t.slice(0, 29)}…` : t}”` : '';
  };
  others('Text', 'c', a.captions, b.captions, captionPair, (t) => text(t.runs));
  others('Arrow', 'r', a.arrows, b.arrows, arrowPair, () => '');
  others('Shape', 's', a.shapes, b.shapes, shapePair, (t) => ` (${t.kind})`);

  if (da.style && db.style) {
    const keep = (o: object): Obj => Object.fromEntries(Object.entries(o).filter(([k]) => !STYLE_SKIP.has(k)));
    fields('Drawing style', keep(da.style), keep(db.style));
  } else if (da.style && 'style' in db) {
    // (a slide read from a presentation has no style of its own: the deck's is used)
    out.push({ what: `${pre}Drawing style`, kind: 'lost' });
  }
  return out;
}

/** The list as text, for the clipboard and the window: a heading line, then one line each. */
export function differencesText(diffs: Difference[], heading: string): string {
  const main = diffs.filter((d) => d.kind !== 'filled' && d.kind !== 'note');
  const notes = diffs.filter((d) => d.kind === 'note');
  const filled = diffs.filter((d) => d.kind === 'filled');
  const lines = main.map((d, i) => `${i + 1}. ${differenceLine(d)}`);
  if (notes.length) lines.push('', ...notes.map((d) => `Note: ${d.what}`));
  if (filled.length) lines.push('', `Not set in the open document, given a value by the file (usually the default written out): ${filled.length}`, ...filled.map((d) => `- ${differenceLine(d)}`));
  return [heading, ...lines].join('\n');
}

/** One difference in words. */
export function differenceLine(d: Difference): string {
  if (d.kind === 'note') return d.what;
  if (d.kind === 'lost') return `${d.what}: lost`;
  if (d.kind === 'added') return `${d.what}: added (not in the open document)`;
  return `${d.what}: ${d.field} ${d.before} → ${d.after}`;
}

/** "24 atoms, 25 bonds, 3 texts" for what a drawing holds. */
export function contentsText(d: Drawing): string {
  const n = (k: number, one: string): string => `${k} ${k === 1 ? one : `${one}s`}`;
  const size = (m: Map<number, unknown> | unknown[]): number => (Array.isArray(m) ? m.length : m.size);
  const parts = [n(size(d.atoms), 'atom'), n(size(d.bonds), 'bond')];
  if (size(d.captions)) parts.push(n(size(d.captions), 'text'));
  if (size(d.arrows)) parts.push(n(size(d.arrows), 'arrow'));
  if (size(d.shapes)) parts.push(n(size(d.shapes), 'shape'));
  return parts.join(', ');
}

const MAX_DEPTH = 40;
const TOO_DEEP = '(deeper than the check looks)';

/**
 * A model as plain data, for comparing anything that is not a drawing (a Word document's text, a
 * workbook): maps as objects, sets as lists, no functions, nothing seen twice. Past MAX_DEPTH a
 * value becomes TOO_DEEP, which compareTrees reports as not compared.
 */
export function plain(v: unknown, skip: ReadonlySet<string> = new Set(), seen = new WeakSet<object>(), depth = 0): unknown {
  if (v === null || typeof v !== 'object') return typeof v === 'function' ? undefined : v;
  if (seen.has(v)) return undefined;
  if (depth > MAX_DEPTH) return TOO_DEEP;
  seen.add(v);
  try {
    if (v instanceof Map) return Object.fromEntries([...v].map(([k, x]) => [String(k), plain(x, skip, seen, depth + 1)]));
    if (v instanceof Set) return [...v].map((x) => plain(x, skip, seen, depth + 1));
    if (ArrayBuffer.isView(v)) return `${(v as Uint8Array).byteLength} bytes`;
    if (Array.isArray(v)) return v.map((x) => plain(x, skip, seen, depth + 1));
    const o: Obj = {};
    for (const [k, x] of Object.entries(v)) if (!k.startsWith('_') && !skip.has(k)) o[k] = plain(x, skip, seen, depth + 1);
    return o;
  } finally { seen.delete(v); }
}

/**
 * Differences between any two models (as plain data), each named by where it is: "[0].cells.B2".
 * `skip` names fields left out at any depth: links back to a parent, counters and caches.
 */
export function compareTrees(a: unknown, b: unknown, what: string, skip: ReadonlySet<string> = new Set(), limit = 400): Difference[] {
  const out: Difference[] = [];
  const x = plain(a, skip), y = plain(b, skip);
  let more = 0;
  diffValue('', x, y, x, (field, kind, before, after) => {
    if (out.length >= limit) { more++; return; }
    const [sb, sa] = showPair(before, after);
    out.push({ what, kind, field: field.replace(/^\./, '') || '(all)', before: sb, after: sa });
  });
  if (more) out.push({ what: `${what}: ${more} more ${more === 1 ? 'difference' : 'differences'} not listed (the list stops at ${limit}).`, kind: 'note' });
  if (norm(x).includes(TOO_DEEP) || norm(y).includes(TOO_DEEP)) out.push({ what: `${what}: parts nested more than ${MAX_DEPTH} levels deep were not compared.`, kind: 'note' });
  return out;
}

/** What a workbook keeps while it is open and no file holds: its undo history, counters and what it worked out from its formulas. */
const WORKBOOK_ONLY_OPEN = new Set(['edits', 'recalcs', 'tx', 'undoList', 'redoList', 'loadedUnrecorded', 'parsed', 'refsByText', 'refsBusy', 'shifted', 'graph', 'literals']);
/** The same for its sheets, and links back to the workbook, at any depth. */
const WORKBOOK_SKIP = new Set(['wb', 'uid', 'valuesGen', 'chem', 'hiddenSorted', 'condFormatPreview']);

/** Differences between an open workbook and the same one read back from a file. */
export function compareWorkbooks(open: object, back: object): Difference[] {
  const content = (book: object): Obj => Object.fromEntries(Object.entries(book).filter(([k]) => !WORKBOOK_ONLY_OPEN.has(k)));
  return compareTrees(content(open), content(back), 'Workbook', WORKBOOK_SKIP);
}
