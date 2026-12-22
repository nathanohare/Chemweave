// The dots of a radical that no symbol on the drawing shows. A radical read from a molfile, SMILES,
// CML or a ChemDraw file without its dot has nothing drawn for it, so the renderer draws its dots
// itself, on the open side of the atom, past its label: one for a doublet radical; for a carbene,
// a singlet's two paired electrons as a lone pair (two dots side by side, as a LonePair symbol is
// drawn) and a triplet's two unpaired electrons as two separate dots, each on an open side (the
// singlet carbene has its two nonbonding electrons paired in one orbital, the triplet one in each
// of two: Clayden, Greeves and Warren, Organic Chemistry, 2nd ed., on carbenes). A radical dot or
// radical-ion sign drawn by hand (or read from the file) beside the atom shows it instead, so the
// dots aren't drawn twice: drawing a dot by hand puts the radical's dot where the person wants it
// (a triplet with one dot drawn by hand still gets its second electron's dot).
// A lone pair drawn by hand (two dots or a bar) stands in only for a singlet carbene's pair: a doublet radical with
// its lone pairs drawn (TEMPO's O) still gets its dot.
import { openDirection } from '../chem/orbitals';
import { isLonePair } from '../chem/mechanism';
/** Symbols that show an atom's unpaired electrons. */
const SHOWS_RADICAL = new Set(['Electron', 'RadicalCation', 'RadicalAnion']);
/**
 * The symbols that show an atom's radical: stuck to it, or (stuck to none) within most of a bond
 * length and nearer it than any other atom, so a neighbour's dot doesn't hide this atom's. A lone
 * pair counts only for a singlet carbene.
 */
export function radicalSigns(doc, a) {
    const L = doc.style.bondLength;
    const out = [];
    for (const s of doc.shapes.values()) {
        if (s.kind !== 'symbol' || !(SHOWS_RADICAL.has(s.symbol ?? '') || (a.radical === 'singlet' && isLonePair(s))))
            continue;
        if (s.pin) {
            if (s.pin.on === 'atom' && s.pin.ref[0] === a.id)
                out.push(s);
            continue;
        }
        const c = { x: (s.x1 + s.x2) / 2, y: (s.y1 + s.y2) / 2 };
        const mine = Math.hypot(c.x - a.x, c.y - a.y);
        if (mine >= 0.8 * L)
            continue;
        if (!doc.atomsNear(c, mine).some((o) => o.id !== a.id && Math.hypot(c.x - o.x, c.y - o.y) < mine))
            out.push(s);
    }
    return out;
}
/** The radius of a radical's dot, as an Electron symbol is drawn. */
export const RADICAL_DOT = 0.6;
/**
 * Where to draw an atom's radical dots (none when it has no radical, or a symbol shows it):
 * `boxes` are its label's boxes relative to the atom (none for an unlabelled atom), `size` its label size.
 */
export function radicalDotSpots(doc, a, boxes, size, signs = true, taken = []) {
    if (!a.radical || a.multi || a.attach)
        return [];
    // (`signs` false: a picture that draws no symbols, such as a reaction animation's frame, wants the
    // dots anyway; `taken`: more ways out it keeps clear, such as its own charge sign beside a bare atom)
    const shown = signs ? radicalSigns(doc, a) : [];
    // a triplet's two unpaired electrons need two dots: one drawn by hand shows only one of them, so
    // the other is still drawn, on the most open side clear of the hand-drawn one
    const lone = a.radical === 'triplet' && shown.length === 1 && shown[0].symbol !== undefined && SHOWS_RADICAL.has(shown[0].symbol);
    if (shown.length && !lone)
        return [];
    const dirs = [...doc.neighbors(a.id).map((n) => ({ x: n.x - a.x, y: n.y - a.y })), ...taken];
    if (lone) {
        const s = shown[0];
        const v = { x: (s.x1 + s.x2) / 2 - a.x, y: (s.y1 + s.y2) / 2 - a.y };
        if (Math.hypot(v.x, v.y) > 1e-9)
            dirs.push(v);
    }
    // the label's run away from the atom counts as taken too (OH runs right, HO left)
    let x1 = 0, y1 = 0, x2 = 0, y2 = 0;
    for (const b of boxes) {
        x1 = Math.min(x1, b.x1);
        y1 = Math.min(y1, b.y1);
        x2 = Math.max(x2, b.x2);
        y2 = Math.max(y2, b.y2);
    }
    const half = 0.4 * size;
    if (x2 > half * 1.5)
        dirs.push({ x: 1, y: 0 });
    if (x1 < -half * 1.5)
        dirs.push({ x: -1, y: 0 });
    // out past the label's edge along a way out (or past a bare atom's point), with a gap
    const exit = (lo, hi, v) => (v > 1e-9 ? hi / v : v < -1e-9 ? lo / v : Infinity);
    const spot = (d) => {
        const t = boxes.length ? Math.max(0, Math.min(exit(x1, x2, d.x), exit(y1, y2, d.y))) : 0;
        const r = t + 0.25 * size + RADICAL_DOT;
        return { x: a.x + d.x * r, y: a.y + d.y * r };
    };
    const d = openDirection(dirs);
    const c = spot(d);
    if (a.radical === 'doublet' || lone)
        return [c];
    if (a.radical === 'triplet') {
        // two unpaired electrons: a dot on each of the two most open sides
        const e = openDirection([...dirs, d]);
        return [c, spot(e)];
    }
    // a singlet's lone pair: two dots side by side across the way out, as close as a LonePair's
    // (its dots, 2/9 of their distance across, are as big as a radical's dot here)
    const g = (RADICAL_DOT * 9) / 4;
    return [{ x: c.x - d.y * g, y: c.y + d.x * g }, { x: c.x + d.y * g, y: c.y - d.x * g }];
}
