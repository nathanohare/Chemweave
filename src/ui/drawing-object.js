// Inspect Element over a drawing: what one atom, bond, text, arrow or shape is, in the words the
// card shows (its name, what it shows, its stored values and where to find it in the code).
import { SYMBOLS } from '../chem/elements';
const NAMES = { atom: 'Atom', bond: 'Bond', caption: 'Text', arrow: 'Arrow', shape: 'Shape' };
/** A bond's order in words (ChemDraw's and IUPAC's names: 1.5 is aromatic, 0.5 a partial bond). */
const ORDERS = { 0: 'zero-order', 0.5: 'partial', 1: 'single', 1.5: 'aromatic', 2: 'double', 2.5: 'two-and-a-half', 3: 'triple', 4: 'quadruple' };
/** How a bond is drawn, where that is not a plain line. */
const DISPLAYS = { wedge: 'Wedge', hashWedge: 'Hashed wedge', hash: 'Hashed', bold: 'Bold', dash: 'Dashed', wavy: 'Wavy', dative: 'Dative', hollowWedge: 'Hollow wedge', wavyWedge: 'Wavy wedge', hydrogen: 'Hydrogen', ionic: 'Ionic' };
/** A shape's kind in words. */
const SHAPES = { line: 'Line', rect: 'Rectangle', oval: 'Oval', symbol: 'Symbol', bracket: 'Bracket', picture: 'Picture', table: 'Table', geo: 'Shape', ring: 'Ring fill' };
/** "Double bond", "Hashed wedge bond (single)", "Aromatic bond". */
export function bondLabel(order, display) {
    const o = ORDERS[String(order)] ?? `order ${order}`;
    if (order === 2 && display === 'wavy')
        return 'Double (Either) bond';
    const d = DISPLAYS[display];
    if (!d)
        return `${o[0].toUpperCase()}${o.slice(1)} bond`;
    return order === 1 ? `${d} bond` : `${d} bond (${o})`;
}
/** Up to 40 characters, with "…" when cut. */
const cut = (t, n = 40) => (t.length > n ? `${t.slice(0, n - 1)}…` : t);
/** A stored value for the card: numbers to 0.01, a point as "x, y", short text; null to leave it out. */
function fieldText(v) {
    const r = (n) => String(Math.round(n * 100) / 100);
    if (typeof v === 'number')
        return r(v);
    if (typeof v === 'boolean')
        return String(v);
    if (typeof v === 'string')
        return v.length <= 40 ? v : null;
    if (v && typeof v === 'object' && !Array.isArray(v)) {
        const p = v;
        if (typeof p.x === 'number' && typeof p.y === 'number' && Object.keys(v).length === 2)
            return `${r(p.x)}, ${r(p.y)}`;
    }
    return null;
}
/**
 * The card's account of one thing in `doc`, or null when it isn't there. `box` is where it is on
 * the screen; `cdxml` gives it alone as a CDXML file; `refresh` finds it again (after a pan, a zoom
 * or an edit), or null once it is gone.
 */
export function drawingObject(doc, kind, id, box, cdxml, refresh) {
    const store = { atom: doc.atoms, bond: doc.bonds, caption: doc.captions, arrow: doc.arrows, shape: doc.shapes }[kind];
    const o = store.get(id);
    if (!o)
        return null;
    const fields = [['ID', String(id)]];
    for (const [k, v] of Object.entries(o)) {
        if (v === undefined || v === null || k === 'id')
            continue;
        const t = fieldText(v);
        if (t !== null)
            fields.push([k, t]);
        if (fields.length >= 17)
            break;
    }
    let label = '';
    if (kind === 'atom')
        label = o.label || (SYMBOLS[o.z] ?? '');
    else if (kind === 'bond')
        label = bondLabel(o.order, o.display);
    else if (kind === 'caption')
        label = cut((o.runs ?? []).map((r) => r.text ?? '').join('').replace(/\s+/g, ' ').trim());
    else if (kind === 'shape')
        label = SHAPES[o.kind] ?? String(o.kind);
    return {
        key: `${kind}:${id}`,
        name: NAMES[kind],
        label,
        box,
        fields,
        code: `doc.${kind === 'caption' ? 'captions' : `${kind}s`}.get(${id})`,
        cdxml,
        refresh,
    };
}
