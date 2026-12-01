// A ChemDraw object from PowerPoint, as its file has it: the object and the picture PowerPoint shows
// for it, saved back untouched while the drawing here is the one read. The object holds things
// that aren't read here, and the picture is ChemDraw's own, so a drawing of it here could only
// come close.

import { Doc, type Arrow, type Atom, type Caption, type Shape } from '../model';
import type { Vec } from '../geom';
import { extractDrawing } from './clipboard';
import { bytesHash } from './ooxml';
import { REF_FIELDS, remapField, remapFrames, remapStep, type IdOf, type RefKind } from './remap-refs';
import type { Selection } from '../editor/arrange';

export interface KeptOle {
  /** The object's part. */
  bin: Uint8Array;
  /**
   * The part's name in the file (ppt/embeddings/oleObject5.bin): saved under it again, and once
   * where two slides showed the same object (as PowerPoint writes a duplicated slide's).
   */
  part?: string;
  /** The picture PowerPoint shows, and its file's extension (usually an EMF). */
  picture: Uint8Array;
  pictureExt: string;
  svg?: Uint8Array;
  crop?: { l: number; t: number; r: number; b: number };
  /** The drawing read from it, wherever it stands on the slide (olePrint). */
  print: string;
  /** Where its first thing stood, to tell how far the object was moved. */
  x: number;
  y: number;
  /** The object's frame on the slide. */
  frame: { x1: number; y1: number; x2: number; y2: number };
  imgW: string;
  imgH: string;
  objectName: string;
  name: string;
  descr: string;
  /** The drawing kept with an object saved here before (the CDXML and box tags). */
  cdxmlTag?: string;
  boxTag?: string;
}

/**
 * Add a drawing to `doc`, with every position passed through `map`. `renumber` gives an AND or OR
 * group number `doc` already has the next free one (enhancedGroupsFor): for a ChemDraw drawing,
 * which numbers its groups from 1 on its own; a drawing saved here from the slide has the slide's
 * numbers already, and keeps them.
 */
export function mergeDrawing(doc: Doc, src: Doc, map: (p: Vec) => Vec, renumber = false): MergedIds {
  const ids = new Map<number, number>(), bonds = new Map<number, number>();
  // (multicentre points after the atoms they stand for)
  const atoms = [...src.atoms.values()];
  const groups = renumber ? enhancedGroupsFor(doc, atoms) : (_t: 'and' | 'or', g: number) => g;
  for (const a of [...atoms.filter((x) => !x.multi), ...atoms.filter((x) => x.multi)]) {
    const { id, ...rest } = structuredClone(a);
    if (rest.multi) rest.multi = rest.multi.map((m) => ids.get(m)).filter((m): m is number => m !== undefined);
    if (rest.enhStereo && rest.enhStereo.type !== 'abs') rest.enhStereo = { ...rest.enhStereo, group: groups(rest.enhStereo.type, rest.enhStereo.group ?? 1) };
    const p = map(a);
    ids.set(id, doc.addAtom(p.x, p.y, a.z, { ...rest, x: p.x, y: p.y }).id);
  }
  for (const b of src.bonds.values()) {
    const a1 = ids.get(b.a1), a2 = ids.get(b.a2);
    if (a1 === undefined || a2 === undefined) continue;
    const { id, ...rest } = structuredClone(b);
    bonds.set(id, doc.addBond(a1, a2, b.order, b.display, { ...rest, a1, a2 }).id);
  }
  const caps = new Map<number, number>(), shapes = new Map<number, number>(), arrows = new Map<number, number>();
  const maps = { atoms: ids, captions: caps, shapes, arrows };
  // texts, shapes and arrows in the drawing's own order (by id), so the copies keep it: a drawing
  // saved as CDXML (whose elements are numbered by their ids) and merged in again numbers alike
  const rest3: ({ k: 'c'; o: Caption } | { k: 's'; o: Shape } | { k: 'r'; o: Arrow })[] = [
    ...[...src.captions.values()].map((o) => ({ k: 'c' as const, o })),
    ...[...src.shapes.values()].map((o) => ({ k: 's' as const, o })),
    ...[...src.arrows.values()].map((o) => ({ k: 'r' as const, o })),
  ].sort((x, y) => x.o.id - y.o.id);
  for (const t of rest3) {
    if (t.k === 'c') {
      const { id, ...rest } = structuredClone(t.o);
      const p = map(t.o);
      caps.set(id, doc.addCaption({ ...rest, x: p.x, y: p.y }).id);
    } else if (t.k === 's') {
      const s = t.o;
      const { id, ...rest } = structuredClone(s);
      const a = map({ x: s.x1, y: s.y1 }), b = map({ x: s.x2, y: s.y2 });
      shapes.set(id, doc.addShape({ ...rest, x1: a.x, y1: a.y, x2: b.x, y2: b.y }).id);
    } else {
      const r = t.o;
      const { id, ...rest } = structuredClone(r);
      arrows.set(id, doc.addArrow({ ...rest, tail: map(r.tail), head: map(r.head) }).id);
    }
  }
  // (a step's texts and shapes may come after its arrow)
  for (const id of arrows.values()) {
    const step = doc.arrows.get(id)?.step;
    if (step) doc.updateArrow(id, { step: remapStep(step, maps) });
  }
  remapFrames(doc, maps);
  // what the copies name by id (a ring fill's atoms, a pin, a tied caption…) names the copies
  const all: Record<RefKind, Map<number, number>> = { a: ids, b: bonds, c: caps, r: arrows, s: shapes };
  const idOf: IdOf = (k, id) => all[k].get(id);
  const things: [RefKind, Map<number, object>][] = [['a', doc.atoms], ['b', doc.bonds], ['c', doc.captions], ['r', doc.arrows], ['s', doc.shapes]];
  for (const [k, m] of things) {
    for (const id of all[k].values()) {
      const o = m.get(id) as Record<string, unknown> | undefined;
      if (!o) continue;
      const fields = REF_FIELDS[k].filter((f) => o[f] !== undefined && !(k === 'r' && f === 'step') && !(k === 's' && f === 'frame'));
      if (!fields.length) continue;
      const patch: Record<string, unknown> = {};
      for (const f of fields) patch[f] = remapField(k, f, o[f], idOf, false);
      if (k === 'a') doc.updateAtom(id, patch); else if (k === 'b') doc.updateBond(id, patch); else if (k === 'c') doc.updateCaption(id, patch); else if (k === 'r') doc.updateArrow(id, patch); else doc.updateShape(id, patch);
    }
  }
  return all;
}

/**
 * The enhanced stereo group numbers a drawing's atoms take when merged into `doc`: their own, but
 * a number `doc` already has for an AND or OR group goes to the next one free, so a group of the
 * drawing merged in never joins a group already there: centres with the same AND or OR number are
 * one group, whatever structure they are in (CTfile Formats, BIOVIA 2020, the V3000 collection
 * block's MDLV30/STERACn and MDLV30/STERELn), and two structures' &1 are two mixtures, not one.
 */
function enhancedGroupsFor(doc: Doc | Iterable<Atom>, atoms: Atom[]): (type: 'and' | 'or', group: number) => number {
  const existing = doc instanceof Doc ? doc.atoms.values() : doc;
  const used = { and: new Set<number>(), or: new Set<number>() };
  for (const a of existing) { const g = stereoGroupOf(a); if (g) used[g.type].add(g.group); }
  const map = { and: new Map<number, number>(), or: new Map<number, number>() };
  if (!used.and.size && !used.or.size) return (_t, g) => g;
  // (the drawing's own numbers are taken too, so two of its groups never become one)
  const taken = { and: new Set(used.and), or: new Set(used.or) };
  for (const a of atoms) { const g = stereoGroupOf(a); if (g) taken[g.type].add(g.group); }
  // (the search for a free number goes on from the last one found: thousands of groups stay quick)
  const next = { and: 1, or: 1 };
  return (type, group) => {
    const m = map[type];
    const g = Number(group);
    if (!m.has(g)) {
      let n = g;
      if (used[type].has(g)) { for (n = next[type]; taken[type].has(n); n++); next[type] = n + 1; }
      taken[type].add(n);
      m.set(g, n);
    }
    return m.get(g)!;
  };
}

/** An atom's AND or OR group (type and number as a number), or null for none, abs or a type we don't know. */
function stereoGroupOf(a: Atom): { type: 'and' | 'or'; group: number } | null {
  const e = a.enhStereo;
  return e && (e.type === 'and' || e.type === 'or') ? { type: e.type, group: Number(e.group ?? 1) } : null;
}

/**
 * The AND and OR group labels (`&1`, `or2`) that drawing `src` (or these atoms) uses and `doc`
 * already uses too, AND groups first, each in number order: put in as they are, the two would be
 * one group. `except`: atoms of `doc` not counted (the ones just put in).
 */
export function sharedStereoGroups(doc: Doc, src: Doc | Iterable<Atom>, except?: Set<number>): string[] {
  const key = (g: { type: 'and' | 'or'; group: number }) => `${g.type}:${g.group}`;
  const used = new Set<string>();
  for (const a of doc.atoms.values()) { const g = stereoGroupOf(a); if (g && !except?.has(a.id)) used.add(key(g)); }
  const out = new Map<string, { type: 'and' | 'or'; group: number }>();
  for (const a of src instanceof Doc ? src.atoms.values() : src) { const g = stereoGroupOf(a); if (g && used.has(key(g))) out.set(key(g), g); }
  return [...out.values()].sort((x, y) => (x.type === y.type ? x.group - y.group : x.type === 'and' ? -1 : 1)).map((g) => `${g.type === 'and' ? '&' : 'or'}${g.group}`);
}

/** Give drawing `src`'s AND and OR groups that `doc` already uses the next free numbers there (src is changed). */
export function renumberStereoGroups(doc: Doc, src: Doc): void {
  const atoms = [...src.atoms.values()];
  const groups = enhancedGroupsFor(doc, atoms);
  for (const a of atoms) { const g = stereoGroupOf(a); if (g) a.enhStereo = { ...a.enhStereo!, group: groups(g.type, g.group) }; }
}

/**
 * The same for atoms already put in `doc` (`ids`: a structure pasted as a molfile), against the rest
 * of it; within an edit, so it is undone with them.
 */
export function renumberStereoAtoms(doc: Doc, ids: number[]): void {
  const mine = new Set(ids);
  const atoms = ids.map((id) => doc.atoms.get(id)).filter((a): a is Atom => !!a);
  const groups = enhancedGroupsFor([...doc.atoms.values()].filter((a) => !mine.has(a.id)), atoms);
  for (const a of atoms) { const g = stereoGroupOf(a); if (g) doc.updateAtom(a.id, { enhStereo: { ...a.enhStereo!, group: groups(g.type, g.group) } }); }
}

/** What each thing of a drawing merged into another became there, by kind (old id → new id). */
export type MergedIds = Record<RefKind, Map<number, number>>;

const KINDS: RefKind[] = ['a', 'b', 'c', 'r', 's'];

/**
 * The ids a ChemDraw object's things (`sel`) have in `doc`, by kind, in the order a reading of
 * the object makes them (mergeDrawing: atoms, multicentre points after them, bonds, then the
 * rest), with runs of ids one after another written as [first, last]. Written beside an object
 * kept as the file had it, so the slide read again gives its things the same ids, and what the
 * slide's tags name by id (its links) names the same things. A reading gives them ids in that
 * order, so each kind goes by id (not by the drawing's order, which an undo can change).
 */
export function oleIds(doc: Doc, sel: Selection): string {
  const pick = <T extends { id: number }>(m: Map<number, T>, keep: Set<number>) => [...m.values()].filter((x) => keep.has(x.id)).sort((p, q) => p.id - q.id);
  const atoms = pick(doc.atoms, sel.atoms);
  const lists: Record<RefKind, number[]> = {
    a: [...atoms.filter((a) => !a.multi), ...atoms.filter((a) => a.multi)].map((a) => a.id),
    b: pick(doc.bonds, sel.bonds).map((x) => x.id), c: pick(doc.captions, sel.captions).map((x) => x.id),
    r: pick(doc.arrows, sel.arrows).map((x) => x.id), s: pick(doc.shapes, sel.shapes).map((x) => x.id),
  };
  const out: Partial<Record<RefKind, (number | [number, number])[]>> = {};
  for (const k of KINDS) {
    const runs: (number | [number, number])[] = [];
    for (let i = 0; i < lists[k].length;) {
      let j = i;
      while (j + 1 < lists[k].length && lists[k][j + 1] === lists[k][j] + 1) j++;
      runs.push(j > i ? [lists[k][i], lists[k][j]] : lists[k][i]);
      i = j + 1;
    }
    if (runs.length) out[k] = runs;
  }
  return JSON.stringify(out);
}

/** The most ids one object's tag may give (far more than any ChemDraw drawing has). */
export const OLE_IDS_MOST = 200_000;

/** The ids `oleIds` wrote, by kind (null when the tag can't be read, or gives too many). */
export function readOleIds(tag: string): Record<RefKind, number[]> | null {
  let o: unknown;
  try { o = JSON.parse(tag); } catch { return null; }
  if (!o || typeof o !== 'object' || Array.isArray(o)) return null;
  const out: Record<RefKind, number[]> = { a: [], b: [], c: [], r: [], s: [] };
  const whole = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) > 0;
  // (a sensible number of ids in all: a tag can't make a list of millions)
  let left = OLE_IDS_MOST;
  for (const k of KINDS) {
    const runs = (o as Record<string, unknown>)[k];
    if (runs === undefined) continue;
    if (!Array.isArray(runs)) return null;
    for (const r of runs) {
      if (whole(r)) { if (--left < 0) return null; out[k].push(r); continue; }
      if (!Array.isArray(r) || r.length !== 2 || !whole(r[0]) || !whole(r[1]) || r[1] < r[0]) return null;
      left -= r[1] - r[0] + 1;
      if (left < 0) return null;
      for (let id = r[0]; id <= r[1]; id++) out[k].push(id);
    }
  }
  return out;
}

/**
 * Give what a reading of a ChemDraw object made (`made`, from mergeDrawing) the ids `oleIds`
 * wrote for them (`save` hears each: kind, id saved, id now). Nothing when the counts differ,
 * as they would for an object changed in ChemDraw since.
 */
export function oleIdsBack(made: MergedIds, ids: Record<RefKind, number[]>, save: (kind: RefKind, saved: number, now: number) => void): void {
  const now = Object.fromEntries(KINDS.map((k) => [k, [...made[k].values()]])) as Record<RefKind, number[]>;
  if (KINDS.some((k) => now[k].length !== ids[k].length)) return;
  for (const k of KINDS) now[k].forEach((id, i) => save(k, ids[k][i], id));
}

/** A print of a drawing wherever it stands, and where its first thing stood. */
export function olePrint(doc: Doc, sel: Selection): { print: string; x: number; y: number } {
  // (in the drawing's own order, whatever order the selection was made in)
  const inOrder = (ids: Iterable<number>, keep: Set<number>) => new Set([...ids].filter((id) => keep.has(id)));
  const part = extractDrawing(doc, {
    atoms: inOrder(doc.atoms.keys(), sel.atoms), bonds: inOrder(doc.bonds.keys(), sel.bonds), captions: inOrder(doc.captions.keys(), sel.captions),
    arrows: inOrder(doc.arrows.keys(), sel.arrows), shapes: inOrder(doc.shapes.keys(), sel.shapes),
  });
  const first = (part.atoms.values().next().value as Vec | undefined)
    ?? (part.captions.values().next().value as Vec | undefined)
    ?? part.arrows.values().next().value?.tail;
  const sh = part.shapes.values().next().value;
  const x = first?.x ?? sh?.x1 ?? 0, y = first?.y ?? sh?.y1 ?? 0;
  const placed = new Doc();
  placed.edit('Print', () => mergeDrawing(placed, part, (p) => ({ x: p.x - x, y: p.y - y })));
  const text = JSON.stringify(placed.contents(), (k, v: unknown) => (k === 'ole' ? undefined : typeof v === 'number' ? +v.toFixed(3) : v));
  return { print: bytesHash(new TextEncoder().encode(text)), x, y };
}

/**
 * A structure picture saved here, as the file read has it: its SVG and PNG, saved back in place of
 * drawing it again while the structure (and the drawing style) is the one read. A save of an
 * unchanged deck then keeps its pictures, and takes no time drawing them.
 */
export interface KeptPicture {
  svg: Uint8Array;
  png: Uint8Array;
  /** Where its first thing stood (olePrint), to tell how far the structure was moved. */
  x: number;
  y: number;
  /** The picture's frame on the slide. */
  frame: { x1: number; y1: number; x2: number; y2: number };
}

/** A value as JSON with its objects' keys in order, so two equal values give the same text. */
const stable = (v: unknown): string =>
  v && typeof v === 'object'
    ? Array.isArray(v) ? `[${v.map(stable).join(',')}]` : `{${Object.keys(v).sort().filter((k) => (v as Record<string, unknown>)[k] !== undefined).map((k) => `${JSON.stringify(k)}:${stable((v as Record<string, unknown>)[k])}`).join(',')}}`
    : JSON.stringify(v) ?? 'null';

/** The print a kept structure picture is found by: the drawing wherever it stands, and the style it is drawn in. */
export function picturePrint(doc: Doc, sel: Selection): { print: string; x: number; y: number } {
  const p = olePrint(doc, sel);
  return { ...p, print: `${p.print}.${bytesHash(new TextEncoder().encode(stable(doc.style)))}` };
}

// ---------------------------------------------------------------- the drawing inside its picture

/** Where the drawing rides in a structure's SVG (so a program that drops PowerPoint's tags, LibreOffice for one, keeps it). */
const SVG_NS = 'urn:chem-illustrator:drawing';

const escText = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** A structure's SVG with its drawing (CDXML) and the box it was drawn in inside, in a metadata element. */
export function svgWithDrawing(svg: string, cdxml: string, box: string): string {
  if (svg.includes(SVG_NS)) return svg;
  const open = /<svg\b[^>]*?(\/?)>/.exec(svg);
  if (!open) return svg;
  const meta = `<metadata><ci:drawing xmlns:ci="${SVG_NS}" box="${box}">${escText(cdxml)}</ci:drawing></metadata>`;
  const at = open.index + open[0].length;
  // (an empty <svg/> opens and closes in one)
  if (open[1]) return `${svg.slice(0, open.index)}${open[0].slice(0, -2)}>${meta}</svg>${svg.slice(at)}`;
  return svg.slice(0, at) + meta + svg.slice(at);
}

/** The drawing inside a structure's SVG saved here, if any. */
export function drawingInSvg(svg: Uint8Array): { cdxml: string; box: string } | null {
  const text = new TextDecoder().decode(svg);
  if (!text.includes(SVG_NS)) return null;
  try {
    const dom = new DOMParser().parseFromString(text, 'image/svg+xml');
    const el = dom.getElementsByTagNameNS(SVG_NS, 'drawing')[0];
    const cdxml = el?.textContent ?? '';
    return cdxml ? { cdxml, box: el.getAttribute('box') ?? '' } : null;
  } catch {
    return null;
  }
}
