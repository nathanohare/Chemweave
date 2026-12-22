// How a kept ChemDraw object (Doc.kept) names a structure, a CDXML fragment: by all its atoms.
/** At most this many spans of atom ids in one reference (a structure's atoms are one span in an ordinary file). */
const MAX_SPANS = 64;
/**
 * The atoms a kept ChemDraw object's reference to a structure (a CDXML fragment) names, as spans of
 * atom ids [first, last]: "frag:a12-a40" (every atom of the fragment, which can be several ions,
 * written as spans so a large structure named by many objects stays short), "frag:a12,a14" (single
 * atoms), or "frag:a12", a file read before naming its first atom only. Null for a reference to
 * anything else. A damaged reference gives the spans that can be read.
 */
export function fragSpans(ref) {
    if (!ref.startsWith('frag:'))
        return null;
    const out = [];
    for (const tok of ref.slice(5).split(',')) {
        const m = /^a(\d+)(?:-a?(\d+))?$/.exec(tok);
        if (!m)
            continue;
        const lo = Number(m[1]), hi = m[2] === undefined ? lo : Number(m[2]);
        if (Number.isSafeInteger(lo) && Number.isSafeInteger(hi) && lo <= hi)
            out.push([lo, hi]);
        if (out.length >= MAX_SPANS)
            break;
    }
    return out;
}
/** Whether a structure reference (fragSpans) names atom `id`. */
export const spansHave = (spans, id) => spans.some(([lo, hi]) => id >= lo && id <= hi);
/**
 * The atoms of `atoms` (any that exist, as a Map or Set of ids) a structure reference names, without
 * going through every id of a large span: each span is walked, or `atoms` is, whichever is shorter.
 * `stop` ends the walk at the first one found.
 */
export function fragAtomsIn(spans, atoms, stop = false) {
    const out = [];
    for (const [lo, hi] of spans) {
        if (hi - lo + 1 <= atoms.size) {
            for (let a = lo; a <= hi; a++)
                if (atoms.has(a)) {
                    out.push(a);
                    if (stop)
                        return out;
                }
        }
        else {
            for (const a of atoms.keys())
                if (a >= lo && a <= hi) {
                    out.push(a);
                    if (stop)
                        return out;
                }
        }
    }
    return [...new Set(out)];
}
/**
 * The reference to a structure (a CDXML fragment) by its atoms (see fragSpans): runs of consecutive
 * ids written as one span. Past MAX_SPANS spans, only the first are kept (a structure whose atoms
 * are scattered that much is not one an ordinary file holds).
 */
export function fragRef(atoms) {
    const ids = [...new Set(atoms)].sort((a, b) => a - b);
    const toks = [];
    for (let i = 0; i < ids.length && toks.length < MAX_SPANS;) {
        let j = i;
        while (j + 1 < ids.length && ids[j + 1] === ids[j] + 1)
            j++;
        toks.push(j === i ? `a${ids[i]}` : `a${ids[i]}-a${ids[j]}`);
        i = j + 1;
    }
    return `frag:${toks.join(',')}`;
}
