// Groups (Format > Group): structures, captions, arrows and shapes put together so they select
// and move as one, as in ChemDraw and PowerPoint. Each thing carries its group's number (grp);
// a structure is grouped whole. Groups are one level deep: grouping things already in groups
// makes one new group of everything.
import { orbitalIdSource } from '../chem/orbitals';
import { groupNumberSource, groupsInUse, newGroupNumber } from '../group-numbers';
const empty = () => ({ atoms: new Set(), bonds: new Set(), captions: new Set(), arrows: new Set(), shapes: new Set() });
/** The group something is in, if any. */
export function groupOf(doc, kind, id) {
    switch (kind) {
        case 'atom': return doc.atoms.get(id)?.grp;
        case 'bond': {
            const b = doc.bonds.get(id);
            return b ? doc.atoms.get(b.a1)?.grp : undefined;
        }
        case 'caption': return doc.captions.get(id)?.grp;
        case 'arrow': return doc.arrows.get(id)?.grp;
        case 'shape': return doc.shapes.get(id)?.grp;
    }
}
/** Everything in a group, with the bonds of its structures (only the members `ok` allows, when given). */
export function groupMembers(doc, grp, ok = () => true) {
    const sel = empty();
    for (const a of doc.atoms.values())
        if (a.grp === grp && ok('atom', a.id))
            sel.atoms.add(a.id);
    for (const b of doc.bonds.values())
        if (sel.atoms.has(b.a1) && sel.atoms.has(b.a2))
            sel.bonds.add(b.id);
    for (const c of doc.captions.values())
        if (c.grp === grp && ok('caption', c.id))
            sel.captions.add(c.id);
    for (const r of doc.arrows.values())
        if (r.grp === grp && ok('arrow', r.id))
            sel.arrows.add(r.id);
    for (const s of doc.shapes.values())
        if (s.grp === grp && ok('shape', s.id))
            sel.shapes.add(s.id);
    return sel;
}
/** The groups that something selected is in. */
export function selectedGroups(doc, sel) {
    const out = new Set();
    const add = (g) => { if (g !== undefined)
        out.add(g); };
    for (const id of sel.atoms)
        add(doc.atoms.get(id)?.grp);
    for (const id of sel.captions)
        add(doc.captions.get(id)?.grp);
    for (const id of sel.arrows)
        add(doc.arrows.get(id)?.grp);
    for (const id of sel.shapes)
        add(doc.shapes.get(id)?.grp);
    return out;
}
/** The selection grown to the whole of every group it touches (without the members `ok` refuses, when given: a hidden member is not picked through a visible one). */
export function withGroups(doc, sel, ok = () => true) {
    const out = { atoms: new Set(sel.atoms), bonds: new Set(sel.bonds), captions: new Set(sel.captions), arrows: new Set(sel.arrows), shapes: new Set(sel.shapes) };
    for (const g of selectedGroups(doc, sel)) {
        const m = groupMembers(doc, g, ok);
        for (const k of ['atoms', 'bonds', 'captions', 'arrows', 'shapes'])
            for (const id of m[k])
                out[k].add(id);
    }
    return out;
}
/**
 * Group the selection (inside an edit): its structures whole, its captions, arrows and shapes,
 * and everything in groups it touches. Returns the new group's number, or null when there are
 * fewer than two things to group.
 */
export function groupSelection(doc, sel) {
    const all = withGroups(doc, sel);
    const atoms = new Set();
    let things = 0;
    for (const id of all.atoms) {
        if (atoms.has(id) || !doc.atoms.has(id))
            continue;
        things++;
        for (const x of doc.fragmentOf(id))
            atoms.add(x);
    }
    things += all.captions.size + all.arrows.size + all.shapes.size;
    if (things < 2)
        return null;
    const grp = newGroupNumber(doc);
    // (a new group: none of the names of the groups it took in)
    for (const id of atoms)
        doc.updateAtom(id, { grp, grpName: undefined });
    for (const id of all.captions)
        doc.updateCaption(id, { grp, grpName: undefined });
    for (const id of all.arrows)
        doc.updateArrow(id, { grp, grpName: undefined });
    for (const id of all.shapes)
        doc.updateShape(id, { grp, grpName: undefined });
    return grp;
}
/** Take apart the groups the selection touches (inside an edit). False when none does. */
export function ungroupSelection(doc, sel) {
    const groups = selectedGroups(doc, sel);
    if (!groups.size)
        return false;
    for (const g of groups) {
        const m = groupMembers(doc, g);
        for (const id of m.atoms)
            doc.updateAtom(id, { grp: undefined, grpName: undefined });
        for (const id of m.captions)
            doc.updateCaption(id, { grp: undefined, grpName: undefined });
        for (const id of m.arrows)
            doc.updateArrow(id, { grp: undefined, grpName: undefined });
        for (const id of m.shapes)
            doc.updateShape(id, { grp: undefined, grpName: undefined });
    }
    return true;
}
/** The other half of a bracket drawn as a pair with the bracket tool, if it is still there. */
export function bracketPartner(doc, id) {
    const k = doc.shapes.get(id)?.bracketPair;
    if (k === undefined)
        return undefined;
    for (const s of doc.shapes.values())
        if (s.id !== id && s.kind === 'bracket' && s.bracketPair === k)
            return s.id;
    return undefined;
}
/** A number for a new pair of brackets, not used by any other pair. */
export function newBracketPair(doc) {
    let top = 0;
    for (const s of doc.shapes.values())
        if (s.bracketPair !== undefined && s.bracketPair > top)
            top = s.bracketPair;
    return top + 1;
}
/** The selection with the other half of every selected bracket pair added (unless `ok` refuses it: a hidden half isn't picked through a visible one). */
export function withBracketPartners(doc, sel, ok = () => true) {
    let out = null;
    for (const id of sel.shapes) {
        const p = bracketPartner(doc, id);
        if (p === undefined || sel.shapes.has(p) || !ok(p))
            continue;
        out ??= { atoms: new Set(sel.atoms), bonds: new Set(sel.bonds), captions: new Set(sel.captions), arrows: new Set(sel.arrows), shapes: new Set(sel.shapes) };
        out.shapes.add(p);
    }
    return out ?? sel;
}
/** Give the groups among things just added new numbers of their own (inside an edit). */
export function freshGroups(doc, added) {
    const mine = new Set();
    for (const id of added.atoms)
        mine.add('a' + id);
    for (const id of added.captions)
        mine.add('c' + id);
    for (const id of added.arrows)
        mine.add('r' + id);
    for (const id of added.shapes)
        mine.add('s' + id);
    const fresh = groupNumberSource(groupsInUse(doc, (key) => mine.has(key)));
    const renum = new Map();
    const next = (g) => { let n = renum.get(g); if (n === undefined)
        renum.set(g, (n = fresh())); return n; };
    for (const id of added.atoms) {
        const g = doc.atoms.get(id)?.grp;
        if (g !== undefined)
            doc.updateAtom(id, { grp: next(g) });
    }
    for (const id of added.captions) {
        const g = doc.captions.get(id)?.grp;
        if (g !== undefined)
            doc.updateCaption(id, { grp: next(g) });
    }
    for (const id of added.arrows) {
        const g = doc.arrows.get(id)?.grp;
        if (g !== undefined)
            doc.updateArrow(id, { grp: next(g) });
    }
    for (const id of added.shapes) {
        const g = doc.shapes.get(id)?.grp;
        if (g !== undefined)
            doc.updateShape(id, { grp: next(g) });
    }
    // pasted orbitals too: each is a new orbital, so parts copied from two grouped orbitals don't read as one
    const usedOrbs = [];
    for (const s of doc.shapes.values())
        if (!added.shapes.has(s.id) && s.orb?.id !== undefined)
            usedOrbs.push(s.orb.id);
    const nextOrb = orbitalIdSource(usedOrbs);
    const orbs = new Map();
    for (const id of added.shapes) {
        const o = doc.shapes.get(id)?.orb;
        if (o?.id === undefined)
            continue;
        let n = orbs.get(o.id);
        if (n === undefined)
            orbs.set(o.id, (n = nextOrb()));
        doc.updateShape(id, { orb: { ...o, id: n } });
    }
    // pasted bracket pairs too, so a copy's halves pair with each other and not with the original's
    let top2 = 0;
    for (const s of doc.shapes.values())
        if (!added.shapes.has(s.id) && s.bracketPair !== undefined && s.bracketPair > top2)
            top2 = s.bracketPair;
    const pairs = new Map();
    for (const id of added.shapes) {
        const k = doc.shapes.get(id)?.bracketPair;
        if (k === undefined)
            continue;
        let n = pairs.get(k);
        if (n === undefined)
            pairs.set(k, (n = top2 + pairs.size + 1));
        doc.updateShape(id, { bracketPair: n });
    }
}
