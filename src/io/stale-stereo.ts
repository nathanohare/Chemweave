/**
 * The R/S and E/Z labels a file made of the drawing leaves out when the rules could not be asked in
 * time (WriteOptions.staleStereoOut): those of a structure edited since they were last worked out,
 * which may now say the wrong thing.
 */
import type { Atom, Bond, Doc } from '../model';
import { sameExcept } from './same-except';

/** The atoms whose structures have nothing worked out for them since they changed. */
function staleAtoms(doc: Doc): ReadonlySet<number> {
  const info = doc.stereo;
  if (info?.staleAtoms) return info.staleAtoms();
  const out = new Set<number>();
  if (info?.stale) for (const id of doc.atoms.keys()) if (info.stale('a', id)) out.add(id);
  return out;
}

/** Whether a structure is as it was read from its file: no atom or bond of it changed, added or taken away (showing a label is no change). */
function asRead(doc: Doc, frag: ReadonlySet<number>, bondsRead: ReadonlyMap<number, number>): boolean {
  const src = doc.source;
  if (!src?.loaded) return false;
  const same = (x: Atom | Bond | undefined, kind: 'a' | 'b'): boolean => {
    if (!x) return false;
    if (src.loaded!.has(x)) return true;
    const was = src.orig.get(kind + x.id);
    return !!was && sameExcept(x, was, ['showStereo', 'stereoLabel']);
  };
  for (const id of frag) {
    const adj = doc.adj.get(id) ?? [];
    if (!same(doc.atoms.get(id), 'a') || adj.length !== (bondsRead.get(id) ?? 0)) return false;
    if (!adj.every((bid) => same(doc.bonds.get(bid), 'b'))) return false;
    if (!(doc.centresOf.get(id) ?? []).every((c) => same(doc.atoms.get(c), 'a'))) return false;
  }
  return true;
}

/**
 * The labels to leave out, each 'a' or 'b' and the id of its atom or bond. A label typed by hand is
 * the person's own and stays, and so does what a file says of a structure nothing has changed in.
 * Asked before anything is moved for the file (atFirstPage), which would count as an edit of it all.
 */
export function staleStereoLabels(doc: Doc): ReadonlySet<string> {
  const out = new Set<string>(), stale = staleAtoms(doc);
  if (!stale.size) return out;
  const bondsRead = new Map<number, number>();
  for (const x of doc.source?.orig.values() ?? []) {
    if (!('a1' in x)) continue;
    for (const end of [(x as Bond).a1, (x as Bond).a2]) bondsRead.set(end, (bondsRead.get(end) ?? 0) + 1);
  }
  const done = new Set<number>();
  for (const id of stale) {
    if (done.has(id) || !doc.atoms.has(id)) continue;
    const frag = doc.fragmentOf(id), read = asRead(doc, frag, bondsRead);
    const leave = (kind: 'a' | 'b', x: Atom | Bond) => {
      if (!x.stereoLabel?.manual && !(read && (!x.stereoLabel || x.stereoLabel.fromFile))) out.add(kind + x.id);
    };
    for (const a of frag) {
      done.add(a);
      leave('a', doc.atoms.get(a)!);
      for (const b of doc.adj.get(a) ?? []) leave('b', doc.bonds.get(b)!);
    }
  }
  return out;
}
