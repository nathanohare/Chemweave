/**
 * The repeat brackets of a CDXML drawing that belong with some of its fragments: ChemDraw and this
 * program write a bracket as a page-level <graphic> and the group it brackets as a page-level
 * <bracketedgroup> naming the atoms inside, not inside the fragment. A fragment read alone (an SI
 * import's structure, a CDXML scheme's) takes these with it, so CH3–[CH2]4–CH3 is read with its
 * brackets (hexane), never as the propane its drawn atoms alone are.
 */
export function bracketsFor(frags, root) {
    const atoms = new Set();
    for (const f of frags)
        for (const n of [...f.getElementsByTagName('n')]) {
            const id = n.getAttribute('id');
            if (id)
                atoms.add(id);
        }
    if (!atoms.size)
        return [];
    const groups = [...root.getElementsByTagName('bracketedgroup')].filter((g) => (g.getAttribute('BracketedObjectIDs') ?? '').trim().split(/\s+/).some((id) => atoms.has(id)));
    if (!groups.length)
        return [];
    const graphics = new Set(groups.flatMap((g) => [...g.getElementsByTagName('bracketattachment')].map((a) => a.getAttribute('GraphicID') ?? '')));
    const shapes = [...root.getElementsByTagName('graphic')].filter((el) => graphics.has(el.getAttribute('id') ?? ''));
    return [...shapes, ...groups];
}
