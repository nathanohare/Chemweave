// Things copied into a drawing get new ids. What points at other things by id has to follow:
// an arrow's chosen roles (reaction steps, a Smart Scheme's order) and a frame's members.

import { mapSpeciesAtoms, type Attachment, type Doc, type Frame, type Glue, type MorphStep, type Pin, type StepRoles } from '../model';
import { structureKey } from '../design/newman';
import { fragSpans, fragAtomsIn, fragRef } from './kept-refs';

export interface IdMaps {
  atoms: Map<number, number>;
  captions: Map<number, number>;
  shapes: Map<number, number>;
  arrows: Map<number, number>;
}

/** An arrow's roles naming the new copies; things not copied drop out. */
export function remapStep(st: StepRoles, maps: IdMaps): StepRoles {
  const ref = (r: string): string | null => {
    const n = Number(r.slice(1));
    const to = r[0] === 'a' ? maps.atoms.get(n) : r[0] === 'c' ? maps.captions.get(n) : r[0] === 's' ? maps.shapes.get(n) : undefined;
    return to === undefined ? null : r[0] + to;
  };
  const refs = (list: string[]) => list.map(ref).filter((r): r is string => r !== null);
  const out: StepRoles = { ...st, reactants: refs(st.reactants), products: refs(st.products), above: refs(st.above), below: refs(st.below) };
  if (st.plusses) out.plusses = refs(st.plusses);
  if (st.inside) out.inside = refs(st.inside);
  return out;
}

/** The copied frames (Smart Schemes, energy diagrams) holding the copies of what they held. */
export function remapFrames(doc: Doc, maps: IdMaps): void {
  const keep = (list: number[], by: Map<number, number>) => list.map((x) => by.get(x)).filter((x): x is number => x !== undefined);
  for (const id of maps.shapes.values()) {
    const f = doc.shapes.get(id)?.frame;
    if (!f) continue;
    doc.updateShape(id, { frame: { ...f, atoms: keep(f.atoms, maps.atoms), ...(f.speciesAtoms ? { speciesAtoms: mapSpeciesAtoms(f.speciesAtoms, (x) => maps.atoms.get(x)) } : {}), captions: keep(f.captions, maps.captions), arrows: keep(f.arrows, maps.arrows), shapes: keep(f.shapes, maps.shapes) } });
    // (a Smart Scheme's record of the "+" and "−" marks it put on its text boxes names the copies)
    const sm = doc.shapes.get(id)?.smart;
    if (sm?.marked) {
      const { marked, ...rest } = sm;
      const now = keep(marked, maps.captions);
      doc.updateShape(id, { smart: now.length ? { ...rest, marked: now } : rest });
    }
    // a Newman projection copied with its structure follows the copy; copied alone it lets go
    const d = doc.shapes.get(id)?.newman;
    if (d?.link) {
      const front = maps.atoms.get(d.link.front), back = maps.atoms.get(d.link.back);
      if (front === undefined || back === undefined) { const { link: _l, mark: _m, ...rest } = d; doc.updateShape(id, { newman: rest }); continue; }
      const atoms = [...doc.fragmentOf(front)];
      // (one still waiting to be drawn again waits as a copy too)
      const behind = !d.link.key || structureKey(doc, atoms, d.link.key) !== d.link.key;
      const arrows = d.mark?.arrows.map((x) => maps.arrows.get(x)), shapes = d.mark?.shapes.map((x) => maps.shapes.get(x));
      const mark = d.mark && arrows!.every((x) => x !== undefined) && shapes!.every((x) => x !== undefined) ? { ...d.mark, arrows: arrows as number[], shapes: shapes as number[] } : undefined;
      const { mark: _m, ...rest } = d;
      doc.updateShape(id, { newman: { ...rest, link: { atoms, front, back, key: behind ? '' : structureKey(doc, atoms) }, ...(mark ? { mark } : {}) } });
    }
  }
}

/** The kinds of thing a reference names: atoms, bonds, captions, arrows, shapes. */
export type RefKind = 'a' | 'b' | 'c' | 'r' | 's';
/** What an old id became (undefined when it is not there). */
export type IdOf = (kind: RefKind, id: number) => number | undefined;

/**
 * Kept ChemDraw objects (Doc.kept) with each name pointed at what the thing it named became (`ids`,
 * by kind: old id → new id); names of things that have none are dropped, and an object left naming
 * nothing is left out (one that never named anything stays, with the ChemDraw object it came in).
 */
export function remapKept(kept: Doc['kept'], ids: Record<RefKind, ReadonlyMap<number, number>>): Doc['kept'] {
  const out: Doc['kept'] = [];
  // (each structure reference worked out once, however many objects name it)
  const fragTo = new Map<string, string | null>();
  for (const k of kept) {
    const refs: Record<string, string> = {};
    for (const [tok, key] of Object.entries(k.refs)) {
      // (a structure: by those of its atoms that have a new id)
      const spans = fragSpans(key);
      if (spans) {
        let to = fragTo.get(key);
        if (to === undefined) {
          const now = fragAtomsIn(spans, ids.a).map((a) => ids.a.get(a)!);
          fragTo.set(key, to = now.length ? fragRef(now) : null);
        }
        if (to) refs[tok] = to;
        continue;
      }
      const to = ids[key[0] as RefKind]?.get(Number(key.slice(1)));
      if (to !== undefined) refs[tok] = `${key[0]}${to}`;
    }
    if (Object.keys(k.refs).length && !Object.keys(refs).length) continue;
    out.push({ ...k, refs });
  }
  return out;
}

/**
 * The fields of each kind of thing that name other things by id (besides a multicentre point's
 * `multi`, which goes with its structure): a variable attachment's ring, a bond's crossing
 * bonds, a caption tied to a structure, an arrow's step, pins, glued ends, reagent arrow and
 * animation, a ring fill's atoms, a shape's pin and a frame's members.
 */
export const REF_FIELDS: Record<RefKind, readonly string[]> = {
  a: ['ringOf', 'turnMorph'],
  b: ['crossing'],
  c: ['attach'],
  r: ['step', 'pin', 'from', 'to', 'reagentFor', 'morph'],
  s: ['ring', 'pin', 'frame'],
};

/** The reference fields saved as an object (the others are an id or a list of ids). */
const OBJECT_FIELDS = new Set(['c.attach', 'r.step', 'r.pin', 's.pin', 'r.from', 'r.to', 'r.morph', 'a.turnMorph', 's.frame']);

/**
 * Is a field's saved value of the kind of value the field holds (an object, a list of ids or an id)?
 * A damaged file's field of the wrong type names nothing, and is best not read over a value the
 * thing already has.
 */
export function wellFormedField(kind: RefKind, field: string, v: unknown): boolean {
  const key = `${kind}.${field}`;
  // (an end stuck to a shape names the side, 0 to 3: Glue)
  if ((key === 'r.from' || key === 'r.to') && ![0, 1, 2, 3].includes((v as { port?: unknown } | null)?.port as number)) return false;
  if (OBJECT_FIELDS.has(key)) return typeof v === 'object' && v !== null && !Array.isArray(v);
  if (key === 'r.reagentFor') return typeof v === 'number';
  return Array.isArray(v);
}

/**
 * A field's value naming the things it named by their new ids. With `strict`, undefined when
 * any of them is not there (the field is then best left as it was); otherwise those drop out
 * (and a single reference that is gone gives undefined).
 */
export function remapField(kind: RefKind, field: string, v: unknown, idOf: IdOf, strict: boolean): unknown {
  if (v === undefined || v === null) return undefined;
  const key = `${kind}.${field}`;
  // (a damaged file's field of the wrong type, a number where a step or a morph was saved, names nothing)
  if (OBJECT_FIELDS.has(key) && (typeof v !== 'object' || Array.isArray(v))) return undefined;
  const arr = (l: unknown): unknown[] => (Array.isArray(l) ? l : []);
  let lost = false;
  const one = (k: RefKind, id: unknown): number | undefined => { const n = typeof id === 'number' ? idOf(k, id) : undefined; if (n === undefined) lost = true; return n; };
  const list = (k: RefKind, ids: unknown): number[] => (Array.isArray(ids) ? ids : []).map((id) => one(k, id)).filter((x): x is number => x !== undefined);
  const pin = (p: unknown): Pin | undefined => {
    const q = p as Pin | undefined;
    if (!q || !Array.isArray(q.ref)) return undefined;
    const ref = list('a', q.ref);
    return ref.length === q.ref.length ? { ...q, ref } : (lost = true, undefined);
  };
  let out: unknown;
  switch (key) {
    // (a list that has come out empty names nothing: it is dropped, not kept as an empty list that an atom's ring or a fill's
    // atoms would be read from before the multicentre point's own atoms, or a ring fill that follows no ring)
    case 'a.ringOf': case 's.ring': { const l = list('a', v); out = l.length ? l : undefined; break; }
    case 'b.crossing': { const l = list('b', v); out = l.length ? l : undefined; break; }
    // (a caption whose structure is gone is no longer tied to one: an attachment naming no atoms is dropped, not kept empty)
    case 'c.attach': { const at = v as Attachment; const atoms = list('a', at.atoms); out = atoms.length ? { ...at, atoms } : undefined; if (!atoms.length) lost = true; break; }
    case 'r.step': {
      const st = v as StepRoles;
      const ref = (r: string): string | null => { const k = r[0] as RefKind; const n = one(k, Number(r.slice(1))); return n === undefined ? null : k + n; };
      const refs = (l: unknown) => arr(l).filter((r): r is string => typeof r === 'string').map(ref).filter((r): r is string => r !== null);
      const o: StepRoles = { ...st, reactants: refs(st.reactants), products: refs(st.products), above: refs(st.above), below: refs(st.below) };
      // (a list that isn't one, in a damaged file, is left out)
      delete o.plusses; delete o.inside;
      if (Array.isArray(st.plusses)) o.plusses = refs(st.plusses);
      if (Array.isArray(st.inside)) o.inside = refs(st.inside);
      // (a step none of whose things is left, when some were: no step)
      out = lost && !o.reactants.length && !o.products.length && !o.above.length && !o.below.length && !o.plusses?.length && !o.inside?.length ? undefined : o;
      break;
    }
    case 'r.pin': {
      const p = v as { tail?: Pin; head?: Pin };
      const tail = p.tail ? pin(p.tail) : undefined, head = p.head ? pin(p.head) : undefined;
      out = tail || head ? { ...(tail ? { tail } : {}), ...(head ? { head } : {}) } : undefined;
      break;
    }
    case 's.pin': out = pin(v); break;
    case 'r.from': case 'r.to': { const g = v as Glue; const shape = one('s', g.shape); out = shape === undefined ? undefined : { ...g, shape }; break; }
    case 'r.reagentFor': out = one('r', v); break;
    case 'r.morph': case 'a.turnMorph': {
      const m = v as MorphStep;
      // (an id list of the wrong length, or one that isn't a list, in a damaged file: left out, so
      // nothing reading the morph later takes a missing atom from it)
      const tuple = (t: unknown, n: number) => (Array.isArray(t) && t.length === n ? list('a', t) : []);
      const pairs = (l: unknown, n: number) => arr(l).map((t) => tuple(t, n)).filter((t) => t.length === n);
      const o: MorphStep = { ...m };
      delete o.pairs; delete o.shifts; delete o.slides;
      if (Array.isArray(m.pairs)) o.pairs = pairs(m.pairs, 2) as [number, number][];
      if (Array.isArray(m.shifts)) o.shifts = pairs(m.shifts, 3) as [number, number, number][];
      if (Array.isArray(m.slides)) o.slides = arr(m.slides).filter((sl) => Array.isArray(sl) && sl.length === 2).map((sl) => (sl as unknown[]).map((t) => tuple(t, 2))).filter((sl) => sl.every((t) => t.length === 2)) as [[number, number], [number, number]][];
      out = o;
      break;
    }
    case 's.frame': {
      const f = v as Frame, { speciesAtoms, ...rest } = f;
      const species = Array.isArray(speciesAtoms) ? { speciesAtoms: mapSpeciesAtoms(speciesAtoms, (id) => idOf('a', id)) } : {};
      out = { ...rest, atoms: list('a', f.atoms), ...species, captions: list('c', f.captions), arrows: list('r', f.arrows), shapes: list('s', f.shapes) };
      break;
    }
    default: return v;
  }
  return strict && lost ? undefined : out;
}

/** Every reference field of a thing (REF_FIELDS) made to name the new ids, in place (fields naming only things that are gone are taken off). */
export function remapRefs(kind: RefKind, o: Record<string, unknown>, idOf: IdOf): void {
  for (const f of REF_FIELDS[kind]) {
    if (o[f] === undefined) continue;
    const v = remapField(kind, f, o[f], idOf, false);
    if (v === undefined) delete o[f]; else o[f] = v;
  }
}

/**
 * Ids far above any a drawing has (2^40, still a whole number exactly): a slide saved here is read
 * with its things numbered from here, so the ids its tags keep (the ids things were saved with,
 * and what fields kept as saved name) can't be taken for ids given while reading. Once the slide
 * is read, followIds gives each thing its id for good.
 */
export const READING_IDS = 2 ** 40;

const plainObject = (v: unknown): v is Record<string, unknown> => {
  if (!v || typeof v !== 'object') return false;
  const p = Object.getPrototypeOf(v);
  return p === Object.prototype || p === null;
};

/**
 * A value (a slide's contents, its animations) with every id given while reading (READING_IDS and
 * up) that `back` has a new id for put in its place, at any depth: as a number, as a key, and in
 * a list as a step's role ("a", "c" or "s" and the id; not text, which is never a list's own
 * string). Ids below READING_IDS (as saved) are left as they are, and so are values other than
 * arrays and plain objects (a picture's bytes).
 */
export function followIds<T>(v: T, back: ReadonlyMap<number, number>): T {
  const num = (n: number) => (n >= READING_IDS ? back.get(n) ?? n : n);
  const str = (t: string) => {
    const m = /^([a-z])(\d{13,16})$/.exec(t);
    const n = m ? Number(m[2]) : NaN;
    return m && n >= READING_IDS && back.has(n) ? m[1] + back.get(n) : t;
  };
  const walk = (x: unknown): unknown => {
    if (typeof x === 'number') return num(x);
    if (Array.isArray(x)) return x.map((y) => (typeof y === 'string' && y.length <= 17 ? str(y) : walk(y)));
    if (!plainObject(x)) return x;
    const out: Record<string, unknown> = {};
    for (const [k, y] of Object.entries(x)) {
      const key = /^\d{13,16}$/.test(k) && back.has(Number(k)) ? String(back.get(Number(k))) : k;
      // (a key read from a file as "__proto__" stays a key)
      if (key === '__proto__') Object.defineProperty(out, key, { value: walk(y), enumerable: true, writable: true, configurable: true });
      else out[key] = walk(y);
    }
    return out;
  };
  return walk(v) as T;
}
