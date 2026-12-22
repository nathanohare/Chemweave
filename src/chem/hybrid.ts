// A drawn resonance hybrid, read as the compound it is. Its dashed bonds and the charge outside its
// brackets say nothing a formula, a mass or a SMILES can be worked out from: phenoxide's would read as
// phenol. So each atom and bond that a hybrid draws in its own way also keeps what it is in the best
// resonance structure (Atom.hybridOf, Bond.hybridOf), and whatever reads the chemistry reads that.

import type { Atom, Contents, Doc, HybridAtom, HybridBond } from '../model';
import { Doc as Drawing } from '../model';

/** Note on a new hybrid's atoms and bonds what each is in one structure (`real`, with the same ids), where they differ. */
export function noteHybrid(d: Doc, real: Doc): void {
  const bonds = new Map<number, Omit<HybridBond, 'parts'>>(), atoms = new Map<number, Omit<HybridAtom, 'parts'>>();
  const note = (id: number) => { const a = d.atoms.get(id)!, r = real.atoms.get(id)!; atoms.set(id, { charge: r.charge, ...(r.radical ? { radical: r.radical } : {}), ...(a.label && !r.label ? { bare: true } : {}) }); };
  for (const b of d.bonds.values()) {
    const r = real.bonds.get(b.id)!;
    if (b.order === r.order) continue;
    bonds.set(b.id, { order: r.order });
    // (its ends too, so that a hybrid can be told by its atoms alone)
    note(b.a1); note(b.a2);
  }
  for (const a of d.atoms.values()) { const r = real.atoms.get(a.id)!; if (a.charge !== r.charge || a.radical !== r.radical || (a.label ?? null) !== (r.label ?? null)) note(a.id); }
  const seen = new Set<number>();
  for (const id of atoms.keys()) {
    if (seen.has(id)) continue;
    const frag = d.fragmentOf(id), on = [...frag].filter((x) => atoms.has(x)), lines = [...bonds.keys()].filter((b) => frag.has(d.bonds.get(b)!.a1));
    for (const x of frag) seen.add(x);
    const parts = on.length + lines.length;
    for (const x of on) d.updateAtom(x, { hybridOf: { ...atoms.get(x)!, parts } });
    for (const b of lines) d.updateBond(b, { hybridOf: { ...bonds.get(b)!, parts } });
  }
}

/**
 * The atoms of the hybrid this atom is in, or null where it is in none. One edited since (an atom or bond of its
 * conjugated part changed or deleted) has fewer notes than it was given, and is read as it is drawn.
 */
export function hybridAt(doc: Doc, id: number): Set<number> | null {
  const parts = doc.atoms.get(id)?.hybridOf?.parts;
  if (!parts) return null;
  const frag = doc.fragmentOf(id), bonds = new Set<number>();
  let n = 0;
  for (const x of frag) {
    const h = doc.atoms.get(x)!.hybridOf;
    if (h) { if (h.parts !== parts) return null; n++; }
    for (const b of doc.adj.get(x) ?? []) if (doc.bonds.get(b)!.hybridOf) bonds.add(b);
  }
  if ([...bonds].some((b) => doc.bonds.get(b)!.hybridOf!.parts !== parts)) return null;
  return n + bonds.size === parts ? new Set(frag) : null;
}

/** The drawing with the hybrids these atoms are in written as their best resonance structure, ids kept; null when there are none. */
export function hybridsWritten(doc: Doc, ids: Iterable<number>): Doc | null {
  const real = new Set<number>(), looked = new Set<number>();
  for (const id of ids) {
    if (!doc.atoms.get(id)?.hybridOf || looked.has(id)) continue;
    for (const x of doc.fragmentOf(id)) looked.add(x);
    for (const x of hybridAt(doc, id) ?? []) real.add(x);
  }
  if (!real.size) return null;
  const out = new Drawing();
  out.style = structuredClone(doc.style);
  out.restoreContents(doc.contents());
  out.bulk(() => {
    for (const b of doc.bonds.values()) if (b.hybridOf && real.has(b.a1)) out.updateBond(b.id, { order: b.hybridOf.order, dpos: 'auto', circle: undefined, plain: undefined, line2: undefined, hybridOf: undefined });
    for (const id of real) {
      const h = doc.atoms.get(id)!.hybridOf;
      if (h) out.updateAtom(id, { charge: h.charge, radical: h.radical, hideCharge: undefined, hybridOf: undefined, ...(h.bare ? { label: null } : {}) } satisfies Partial<Atom>);
    }
  });
  return out;
}

/** The same for a drawing's plain contents. */
export function contentsWritten(c: Contents): Contents {
  if (!c.atoms.some((a) => a.hybridOf)) return c;
  const d = new Drawing();
  d.restoreContents(structuredClone(c));
  return hybridsWritten(d, d.atoms.keys())?.contents() ?? c;
}

const ORDERS = new Set([1, 2, 3]);
const whole = (v: unknown, lo: number, hi: number): v is number => typeof v === 'number' && Number.isInteger(v) && v >= lo && v <= hi;
/** A note read from a file or the clipboard, or undefined when it isn't sound. */
export function soundHybridAtom(v: unknown): HybridAtom | undefined {
  const h = v as Partial<HybridAtom> | null;
  if (!h || typeof h !== 'object' || !whole(h.charge, -9, 9) || !whole(h.parts, 1, 1e6)) return undefined;
  return { charge: h.charge, parts: h.parts, ...(h.radical === 'doublet' ? { radical: 'doublet' } : {}), ...(h.bare === true ? { bare: true } : {}) };
}
export function soundHybridBond(v: unknown): HybridBond | undefined {
  const h = v as Partial<HybridBond> | null;
  return h && typeof h === 'object' && ORDERS.has(h.order as number) && whole(h.parts, 1, 1e6) ? { order: h.order!, parts: h.parts } : undefined;
}
/** The same as the text of a file's tag, with how the atom or bond was drawn: one changed in another program is read as it is then. */
export const hybridTag = (h: HybridAtom | HybridBond, seen: string): string => JSON.stringify({ ...h, seen });
export function readHybridTag<T>(text: string | null | undefined, seen: string, sound: (v: unknown) => T | undefined): T | undefined {
  if (!text) return undefined;
  try { const v = JSON.parse(text) as { seen?: unknown } | null; return v && v.seen === seen ? sound(v) : undefined; } catch { return undefined; }
}
export const atomSeen = (a: Pick<Atom, 'z' | 'charge' | 'radical'>): string => `${a.z} ${a.charge ?? 0} ${a.radical ?? ''}`;
