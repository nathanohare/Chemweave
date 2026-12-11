// What a compound object (energy diagram, TLC plate, Newman projection, diagram, Smart Scheme) takes
// with it when it is cut, copied or deleted: Delete, the Eraser, Cut and Copy all use this, so what
// is copied is what is deleted (coordinators #796, from #350).

import { isDataFrame, type Doc, type Shape } from '../model';
import type { Selection } from './arrange';
import { frameMembers } from './frames';
import { diagramContents } from '../design/diagrams';

/**
 * The selection with every part of the compound objects in it: an energy diagram, TLC plate,
 * Newman projection, torsional energy chart, diagram or Smart Scheme is picked by its frame, and
 * goes as a whole (its parts left behind were loose pieces of a drawing no longer there). A
 * diagram's structures, found by where they sit in its items, come with the text linked to them.
 * A plain frame drawn round things with Frame goes alone, as before.
 */
export function withCompoundParts(doc: Doc, sel: Selection): Selection {
  const isCompound = (sh: Shape | undefined): sh is Shape => !!sh?.frame && isDataFrame(sh);
  const compound = [...sel.shapes].map((id) => doc.shapes.get(id)).filter(isCompound);
  if (!compound.length) return sel;
  const all: Selection = { atoms: new Set(sel.atoms), bonds: new Set(sel.bonds), captions: new Set(sel.captions), arrows: new Set(sel.arrows), shapes: new Set(sel.shapes) };
  const todo = [...compound];
  while (todo.length) {
    const f = todo.pop()!;
    const mem = frameMembers(doc, f.frame!);
    // (a diagram's structures are found by where they sit in its items, as after opening a file,
    // with their ID labels, captions and descriptors)
    const held = new Set<number>();
    for (const a of diagramContents(doc, f)) for (const x of doc.fragmentOf(a)) { held.add(x); mem.atoms.add(x); for (const b of doc.adj.get(x) ?? []) mem.bonds.add(b); }
    if (held.size) for (const c of doc.captions.values()) if (c.attach?.atoms.some((a) => held.has(a))) mem.captions.add(c.id);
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
