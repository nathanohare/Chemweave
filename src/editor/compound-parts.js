// What a compound object (energy diagram, TLC plate, Newman projection, diagram, Smart Scheme) takes
// with it when it is cut, copied or deleted: Delete, the Eraser, Cut and Copy all use this, so what
// is copied is what is deleted (coordinators #796, from #350).
import { isDataFrame } from '../model';
import { frameMembers } from './frames';
import { diagramContents } from '../design/diagrams';
/**
 * The selection with every part of the compound objects in it: an energy diagram, TLC plate,
 * Newman projection, torsional energy chart, diagram or Smart Scheme is picked by its frame, and
 * goes as a whole (its parts left behind were loose pieces of a drawing no longer there). A
 * diagram's structures, found by where they sit in its items, and every structure's linked text
 * and stuck marks and arrows come with them.
 * A plain frame drawn round things with Frame goes alone, as before.
 */
export function withCompoundParts(doc, sel) {
    const isCompound = (sh) => !!sh?.frame && isDataFrame(sh);
    const compound = [...sel.shapes].map((id) => doc.shapes.get(id)).filter(isCompound);
    if (!compound.length)
        return sel;
    const all = { atoms: new Set(sel.atoms), bonds: new Set(sel.bonds), captions: new Set(sel.captions), arrows: new Set(sel.arrows), shapes: new Set(sel.shapes) };
    const todo = [...compound];
    while (todo.length) {
        const f = todo.pop();
        const mem = frameMembers(doc, f.frame);
        // (a diagram's structures are found by where they sit in its items, as after opening a file,
        // with their ID labels, captions and descriptors)
        for (const a of diagramContents(doc, f))
            for (const x of doc.fragmentOf(a)) {
                mem.atoms.add(x);
                for (const b of doc.adj.get(x) ?? [])
                    mem.bonds.add(b);
            }
        // (and what goes when its structures go: the text linked to them, and marks and arrows stuck
        // to them, lone pairs, charges, orbitals, so a cut copies all it deletes)
        addStructureParts(doc, mem);
        for (const k of ['atoms', 'bonds', 'captions', 'arrows', 'shapes'])
            for (const id of mem[k]) {
                if (all[k].has(id))
                    continue;
                all[k].add(id);
                // (a compound object inside another goes whole too)
                const sh = k === 'shapes' ? doc.shapes.get(id) : undefined;
                if (isCompound(sh))
                    todo.push(sh);
            }
    }
    return all;
}
/**
 * The marks and arrows stuck to the atoms `atoms` (or to their bonds): a circled charge sign, lone
 * pair, radical dot or orbital, and an arrow with an end pinned there. They go with those atoms.
 */
export function pinnedTo(doc, atoms) {
    const on = (p) => !!p && p.ref.length > 0 && p.ref.slice(0, p.on === 'atom' ? 1 : 2).every((x) => atoms.has(x));
    const shapes = new Set(), arrows = new Set();
    if (!atoms.size)
        return { shapes, arrows };
    for (const s of doc.shapes.values())
        if (on(s.pin))
            shapes.add(s.id);
    for (const r of doc.arrows.values())
        if (on(r.pin?.tail) || on(r.pin?.head))
            arrows.add(r.id);
    return { shapes, arrows };
}
/**
 * Add to `mem` what goes with its structures (its atoms): the text linked to them, and marks and
 * arrows stuck to them (pinnedTo), lone pairs, charges, orbitals. Cut, Copy and Delete take them so,
 * and Rotate, Flip, Align and Distribute with a diagram (arrange.ts heldBy).
 */
export function addStructureParts(doc, mem) {
    if (!mem.atoms.size)
        return;
    // (text linked to a structure outside it as well stays, with that structure)
    for (const c of doc.captions.values()) {
        const at = c.attach?.atoms.filter((a) => doc.atoms.has(a));
        if (at?.length && at.every((a) => mem.atoms.has(a)))
            mem.captions.add(c.id);
    }
    const pinned = pinnedTo(doc, mem.atoms);
    for (const id of pinned.shapes)
        mem.shapes.add(id);
    for (const id of pinned.arrows)
        mem.arrows.add(id);
}
