// What a compound object (energy diagram, TLC plate, Newman projection, diagram, Smart Scheme) takes
// with it when it is cut, copied or deleted: Delete, the Eraser, Cut and Copy all use this, so what
// is copied is what is deleted (coordinators #796, from #350).

import { isDataFrame, type Doc, type Pin, type Shape } from '../model';
import type { Selection } from './arrange';
import { frameMembers } from './frames';
import { diagramContents } from '../design/diagrams';

/** Whether a frame carries its contents with it when moved, aligned, rotated or flipped. */
export function carriesFrameContents(s: Shape | undefined): s is Shape {
  return !!s?.frame && (s.frame.fit || !!s.diagram);
}

/**
 * Add the text linked exclusively to `mem.atoms` and the marks and arrows pinned to them (lone
 * pairs, charges, orbitals), so they travel or go with those structures.
 */
export function addStructureParts(doc: Doc, mem: Selection): void {
  if (!mem.atoms.size) return;
  const on = (p: Pin | undefined) => !!p && p.ref.slice(0, p.on === 'atom' ? 1 : 2).every((x) => mem.atoms.has(x)) && p.ref.length > 0;
  // (text linked to a structure outside it as well stays, with that structure)
  for (const c of doc.captions.values()) {
    const at = c.attach?.atoms.filter((a) => doc.atoms.has(a));
    if (at?.length && at.every((a) => mem.atoms.has(a))) mem.captions.add(c.id);
  }
  for (const s of doc.shapes.values()) if (on(s.pin)) mem.shapes.add(s.id);
  for (const r of doc.arrows.values()) if (on(r.pin?.tail) || on(r.pin?.head)) mem.arrows.add(r.id);
}

/**
 * What a frame carries with it: its listed members (`frameMembers`) plus, on a diagram, the
 * structures sitting in its items (`diagramContents`, less any in `stay`) with their linked labels,
 * captions, descriptors and pinned marks.
 */
export function heldFrameMembers(doc: Doc, sh: Shape, frags?: Set<number>[], stay?: ReadonlySet<number>): Selection {
  const mem = frameMembers(doc, sh.frame!);
  if (sh.diagram) {
    for (const a of diagramContents(doc, sh, frags)) {
      if (stay?.has(a)) continue;
      for (const x of doc.fragmentOf(a)) {
        mem.atoms.add(x);
        for (const b of doc.adj.get(x) ?? []) mem.bonds.add(b);
      }
    }
    addStructureParts(doc, mem);
  }
  return mem;
}

/**
 * The selection with every part of the compound objects in it: an energy diagram, TLC plate,
 * Newman projection, torsional energy chart, diagram or Smart Scheme is picked by its frame, and
 * goes as a whole (its parts left behind were loose pieces of a drawing no longer there). A
 * diagram's structures, found by where they sit in its items, and every structure's linked text
 * and stuck marks and arrows come with them.
 * A plain frame drawn round things with Frame goes alone, as before.
 */
export function withCompoundParts(doc: Doc, sel: Selection): Selection {
  const isCompound = (sh: Shape | undefined): sh is Shape => !!sh?.frame && isDataFrame(sh);
  const compound = [...sel.shapes].map((id) => doc.shapes.get(id)).filter(isCompound);
  if (!compound.length) return sel;
  const all: Selection = { atoms: new Set(sel.atoms), bonds: new Set(sel.bonds), captions: new Set(sel.captions), arrows: new Set(sel.arrows), shapes: new Set(sel.shapes) };
  const todo = [...compound];
  let frags: Set<number>[] | undefined;
  while (todo.length) {
    const f = todo.pop()!;
    const mem = heldFrameMembers(doc, f, f.diagram ? (frags ??= doc.fragments()) : undefined);
    addStructureParts(doc, mem);
    for (const k of ['atoms', 'bonds', 'captions', 'arrows', 'shapes'] as const) for (const id of mem[k]) {
      if (all[k].has(id)) continue;
      all[k].add(id);
      // (a compound object inside another goes whole too)
      const sh = k === 'shapes' ? doc.shapes.get(id) : undefined;
      if (isCompound(sh)) todo.push(sh);
    }
  }
  return all;
}
