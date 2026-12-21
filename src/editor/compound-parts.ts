// What a compound object (energy diagram, TLC plate, Newman projection, diagram, Smart Scheme) takes
// with it when it is cut, copied or deleted: Delete, the Eraser, Cut and Copy all use this, so what
// is copied is what is deleted (coordinators #796, from #350).

import { isDataFrame, type Doc, type Pin, type Shape } from '../model';
import type { Selection } from './arrange';
import { frameMembers } from './frames';
import { tableContents } from './table-figs';
import { diagramContents } from '../design/diagrams';
import { isChiralFlag } from '../chem/chiral-flag';
import { measureText, type TextMeasure } from '../render/renderer';
import { layoutTable } from '../table';
import { arialWidth } from '../text-metrics';

const tableMeasure: TextMeasure = (text, size, font, style) => {
  try { return measureText(text, size, font, style); } catch { return arialWidth(text, size, /bold/.test(style)); }
};

/**
 * The selection with every part of the compound objects in it: an energy diagram, TLC plate,
 * Newman projection, torsional energy chart, diagram or Smart Scheme is picked by its frame, and
 * goes as a whole (its parts left behind were loose pieces of a drawing no longer there). A
 * diagram's structures, found by where they sit in its items, and every structure's linked text
 * and stuck marks and arrows come with them.
 * A plain frame drawn round things with Frame goes alone, as before.
 */
export function withCompoundParts(doc: Doc, sel: Selection): Selection {
  const isCompound = (sh: Shape | undefined): sh is Shape => (!!sh?.frame && isDataFrame(sh)) || (sh?.kind === 'table' && !!sh.table);
  const compound = [...sel.shapes].map((id) => doc.shapes.get(id)).filter(isCompound);
  if (!compound.length) return sel;
  const all: Selection = { atoms: new Set(sel.atoms), bonds: new Set(sel.bonds), captions: new Set(sel.captions), arrows: new Set(sel.arrows), shapes: new Set(sel.shapes) };
  const todo = [...compound];
  while (todo.length) {
    const f = todo.pop()!;
    const mem: Selection = f.frame ? frameMembers(doc, f.frame) : { atoms: new Set(), bonds: new Set(), captions: new Set(), arrows: new Set(), shapes: new Set() };
    // (a diagram's or table's structures are found by where they sit in its items or cells, as after
    // opening a file, with their ID labels, captions and descriptors)
    const held = f.kind === 'table' ? tableContents(doc, f, (t) => layoutTable(t, doc.style.captionSize, tableMeasure)) : diagramContents(doc, f);
    for (const a of held) for (const x of doc.fragmentOf(a)) { mem.atoms.add(x); for (const b of doc.adj.get(x) ?? []) mem.bonds.add(b); }
    // (and what goes when its structures go: the text linked to them, and marks and arrows stuck
    // to them, lone pairs, charges, orbitals, so a cut copies all it deletes)
    if (mem.atoms.size) {
      const on = (p: Pin | undefined) => !!p && p.ref.slice(0, p.on === 'atom' ? 1 : 2).every((x) => mem.atoms.has(x)) && p.ref.length > 0;
      // (text linked to a structure outside it as well stays, with that structure)
      for (const c of doc.captions.values()) {
        const at = c.attach?.atoms.filter((a) => doc.atoms.has(a));
        if (at?.length && at.every((a) => mem.atoms.has(a))) mem.captions.add(c.id);
      }
      for (const s of doc.shapes.values()) if (on(s.pin)) mem.shapes.add(s.id);
      for (const r of doc.arrows.values()) if (on(r.pin?.tail) || on(r.pin?.head)) mem.arrows.add(r.id);
    }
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

/**
 * The selection with the linked text (ID labels, captions, descriptors) and pinned chiral flags of
 * any structure selected whole in it, so Copy, Cut and Ctrl+drag take them along just as Delete
 * removes them (and a partial selection of a structure leaves them with the rest of it).
 */
export function withTiedText(doc: Doc, sel: Selection): Selection {
  if (!sel.atoms.size && !sel.bonds.size) return sel;
  const atoms = new Set(sel.atoms);
  for (const id of sel.bonds) { const b = doc.bonds.get(id); if (b) { atoms.add(b.a1); atoms.add(b.a2); } }
  if (!atoms.size) return sel;
  let captions: Set<number> | null = null;
  for (const c of doc.captions.values()) {
    if (sel.captions.has(c.id) || c.hidden || c.ole?.hidden || !c.attach) continue;
    const roots = c.attach.atoms.filter((a) => doc.atoms.has(a));
    if (!roots.length) continue;
    const tied = new Set<number>();
    for (const r of roots) for (const x of doc.fragmentOf(r)) tied.add(x);
    if (tied.size && [...tied].every((a) => atoms.has(a))) (captions ??= new Set(sel.captions)).add(c.id);
  }
  let shapes: Set<number> | null = null;
  for (const s of doc.shapes.values()) {
    if (sel.shapes.has(s.id) || s.hidden || s.ole?.hidden || s.locked || !isChiralFlag(s) || s.pin?.on !== 'atom') continue;
    const r = s.pin.ref[0];
    if (r === undefined || !doc.atoms.has(r)) continue;
    const frag = doc.fragmentOf(r);
    if (frag.size && [...frag].every((a) => atoms.has(a))) (shapes ??= new Set(sel.shapes)).add(s.id);
  }
  return captions || shapes ? { ...sel, captions: captions ?? sel.captions, shapes: shapes ?? sel.shapes } : sel;
}
