// The chiral flag drawn beside a structure (Chemistry > Chiral Flag: a boxed Abs, Rel or Rac), as
// the molfile writer and readers use it. A molfile's chiral flag (BIOVIA CTfile Formats, 2020: the
// counts line in V2000, COUNTS in V3000) is 1 when the wedges show the absolute configuration and
// 0 when they show only the relative one; this program draws that as an Abs flag.
//
// A flag belongs to one structure, and says so: it is stuck (pinned, see Pin in model.ts) to an
// atom of the structure it was made for, by the Chiral Flag command or when a file is read. So it
// goes where the structure goes, and two flagged structures side by side each keep their own flag
// (review F1b-R01). ChemDraw keeps a flag inside its structure's fragment, which is how a CDXML
// file says the same thing. Only a flag that is stuck to nothing (moved far away by hand, or
// detached) falls back to the nearest structure, one flag to a structure.
import { CHIRAL_FLAGS } from '../model';
import { arialWidth } from '../text-metrics';
import { atomDrawn } from '../editor/frames';
import { maxOf, minOf } from '../io/min-max';
/**
 * What wedges on a structure with no chiral flag drawn beside it mean (Settings ▸ Preferences ▸
 * Stereochemistry). 'racemic', the default, is ChemDraw's reading and BIOVIA's (CTfile Formats
 * 2026, Stereochemistry: wedges without the chiral flag show "a mixture of the stereoisomer as
 * drawn and its enantiomer"): such a structure is saved with the chiral flag 0. 'absolute' takes
 * the wedges as one enantiomer, as if an Abs flag were drawn: saved with the flag 1 (STEABS). A
 * flag drawn beside a structure always wins.
 */
export const chiralPrefs = { unflagged: 'racemic' };
/** Is this shape a chiral flag? */
export const isChiralFlag = (s) => s.kind === 'symbol' && !!s.symbol && !!CHIRAL_FLAGS[s.symbol];
/** How far (in bond lengths) a flag stuck to nothing may be from a structure and still count as its flag. */
const LOOSE_REACH = 3;
const centre = (s) => ({ x: (s.x1 + s.x2) / 2, y: (s.y1 + s.y2) / 2 });
/** A pin holding a flag to one atom: it moves with that atom, without turning round it. */
export function flagPin(doc, s, atomId) {
    const a = doc.atoms.get(atomId);
    if (!a)
        return undefined;
    const c = { x: (s.x1 + s.x2) / 2, y: (s.y1 + s.y2) / 2 };
    return { on: 'atom', ref: [atomId], at: { x: c.x - a.x, y: c.y - a.y }, hand: 1, was: c };
}
/** The atom of `atomIds` nearest the flag's middle (the one to stick it to). */
function nearestOf(doc, s, atomIds) {
    const c = { x: (s.x1 + s.x2) / 2, y: (s.y1 + s.y2) / 2 };
    let best, bestD = Infinity;
    for (const id of atomIds) {
        const a = doc.atoms.get(id);
        if (!a)
            continue;
        const d = Math.hypot(a.x - c.x, a.y - c.y);
        if (d < bestD) {
            bestD = d;
            best = id;
        }
    }
    return best;
}
/** Stick a flag to the structure made of these atoms (at its atom nearest the flag). */
export function stickFlag(doc, s, atomIds) {
    const id = nearestOf(doc, s, atomIds);
    const pin = id === undefined ? undefined : flagPin(doc, s, id);
    if (pin)
        doc.updateShape(s.id, { pin });
}
// (minOf and maxOf, not a spread into Math.min or Math.max: a structure of a few hundred thousand
// atoms would overflow the stack)
/**
 * Which structure each chiral flag belongs to: by the lowest atom id of the structure, its flag.
 * A flag that is shown and stuck to an atom belongs to that atom's structure; a loose flag that is shown, to the nearest
 * structure that has none (within a few bond lengths), the nearest flag first. `withHidden`: hidden flags count too (what
 * showing them again would give), for taking a structure's flags away.
 */
export function flagOwners(doc, withHidden = false) {
    return ownersWith(doc, withHidden, new Map());
}
/** flagOwners, with the flags of `fixed` already given to their structures (they take no other). */
function ownersWith(doc, withHidden, fixed) {
    const out = new Map();
    const held = new Set();
    for (const [k, s] of fixed)
        if (doc.shapes.has(s.id)) {
            out.set(k, s);
            held.add(s.id);
        }
    // (a flag that is hidden, in the Layers panel or as a hidden ChemDraw object, is not drawn, so it is no structure's, stuck to an atom or not)
    const flags = [...doc.shapes.values()].filter((s) => isChiralFlag(s) && !held.has(s.id) && (withHidden || (!s.hidden && !s.ole?.hidden)));
    if (!flags.length)
        return out;
    const fragKey = new Map();
    const keyOf = (id) => {
        let k = fragKey.get(id);
        if (k === undefined) {
            const f = doc.fragmentOf(id);
            k = minOf(f);
            for (const x of f)
                fragKey.set(x, k);
        }
        return k;
    };
    const loose = [];
    for (const s of flags) {
        const at = s.pin?.on === 'atom' ? s.pin.ref[0] : undefined;
        if (at !== undefined && doc.atoms.has(at)) {
            const k = keyOf(at);
            if (!out.has(k))
                out.set(k, s);
        }
        else
            loose.push(s);
    }
    if (!loose.length)
        return out;
    const L = doc.style.bondLength;
    const pairs = [];
    for (const s of loose) {
        const c = centre(s);
        const best = new Map();
        // (an atom of a hidden figure isn't drawn, so a loose flag beside one is no flag of it; a locked figure's structure keeps its own flag, as locking changes nothing in what is saved)
        for (const a of doc.atomsNear(c, LOOSE_REACH * L)) {
            if (a.multi || !atomDrawn(doc, a.id))
                continue;
            const d = Math.hypot(a.x - c.x, a.y - c.y), k = keyOf(a.id);
            if (d <= LOOSE_REACH * L && d < (best.get(k) ?? Infinity))
                best.set(k, d);
        }
        for (const [k, d] of best)
            pairs.push({ s, k, d });
    }
    const taken = new Set();
    for (const p of pairs.sort((a, b) => a.d - b.d)) {
        if (taken.has(p.s) || out.has(p.k))
            continue;
        out.set(p.k, p.s);
        taken.add(p.s);
    }
    return out;
}
/** The chiral flag of the structure made of these atoms, if it has one. */
export function structureFlag(doc, atomIds) {
    const first = [...atomIds].find((id) => doc.atoms.has(id));
    if (first === undefined)
        return undefined;
    return flagOwners(doc).get(minOf(doc.fragmentOf(first)));
}
/**
 * Remove every chiral flag of the structure made of these atoms, hidden ones too: the one it owns
 * (flagOwners) and every flag stuck to one of its atoms. A hidden flag left behind would come back
 * as the structure's flag when shown again (the maintainer's call: setting a flag replaces them all).
 */
export function removeStructureFlags(doc, atomIds) {
    const keys = new Set(), frag = new Set();
    // (one walk for each structure, not one for each atom: a structure of a few hundred thousand atoms would take hours)
    for (const id of atomIds) {
        if (frag.has(id) || !doc.atoms.has(id))
            continue;
        const f = doc.fragmentOf(id);
        for (const k of f)
            frag.add(k);
        keys.add(minOf(f));
    }
    if (!keys.size)
        return 0;
    // every other structure keeps the flags it has now: a loose flag that was another structure's only because this one
    // had a flag of its own must not become this one's, and go, once this one's are taken away. The flags shown go first,
    // to the structures they are drawn as (as the window and the files see them); a hidden flag then goes only to a
    // structure that shows none, so a hidden flag of this one can't hand its shown flag to the structure beside it
    const others = new Map([...ownersWith(doc, true, flagOwners(doc))].filter(([k]) => !keys.has(k)));
    const gone = new Set();
    // (every flag stuck to one of its atoms, then each flag it owns, shown or hidden, loose ones within reach included, until none is left)
    for (const s of [...doc.shapes.values()]) {
        if (isChiralFlag(s) && s.pin?.on === 'atom' && frag.has(s.pin.ref[0])) {
            gone.add(s.id);
            doc.removeShape(s.id);
        }
    }
    // bounded: each pass takes one flag out of the drawing, and there are only so many
    for (;;) {
        const owners = ownersWith(doc, true, others);
        const own = [...keys].map((k) => owners.get(k)).find((f) => !!f);
        if (!own)
            break;
        gone.add(own.id);
        doc.removeShape(own.id);
    }
    return gone.size;
}
/** Each atom's structure's chiral flag (atoms of a structure without one are left out), with the structure's lowest atom id; `known`: flagOwners already worked out. */
export function flagsByAtom(doc, atomIds, known) {
    const out = new Map();
    const owners = known ?? flagOwners(doc);
    if (!owners.size)
        return out;
    const done = new Set();
    for (const id of atomIds) {
        if (done.has(id) || !doc.atoms.has(id))
            continue;
        const frag = doc.fragmentOf(id);
        for (const k of frag)
            done.add(k);
        const first = minOf(frag);
        const f = owners.get(first)?.symbol;
        if (!f)
            continue;
        for (const k of frag)
            out.set(k, { flag: f, frag: first });
    }
    return out;
}
/** Draw a chiral flag below and to the right of the structure made of these atoms (as Chemistry > Chiral Flag places it), stuck to it. */
export function addChiralFlag(doc, atomIds, flag, width) {
    const ids = [...atomIds].filter((id) => doc.atoms.has(id));
    const atoms = ids.map((id) => doc.atoms.get(id));
    if (!atoms.length)
        return null;
    const x2a = maxOf(atoms.map((a) => a.x)), y2a = maxOf(atoms.map((a) => a.y));
    const L = doc.style.bondLength;
    const size = doc.style.captionSize || 10;
    const w = (width ?? arialWidth)(CHIRAL_FLAGS[flag], size) + 4, h = size * 1.15 + 4;
    const x2 = x2a + L * 0.3, y1 = y2a + L * 0.6;
    const box = { x1: x2 - w, y1, x2, y2: y1 + h };
    const at = nearestOf(doc, box, ids);
    const pin = at === undefined ? undefined : flagPin(doc, box, at);
    return doc.addShape({ kind: 'symbol', symbol: flag, ...box, ...(pin ? { pin } : {}) }).id;
}
