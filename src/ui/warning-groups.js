// The Warnings list in the side panel: the same problem on many atoms (a pasted structure on top
// of another, every atom of a ring with too many bonds) is one row with a count, so the list stays
// short. Clicking the row shows the next one on the drawing; Ignore All stops flagging them all.
/** The warnings with the same words together, in the order each was first met. */
export function groupWarnings(list) {
    const groups = new Map();
    for (const w of list) {
        const text = w.text.join(' ');
        const g = groups.get(text);
        if (g)
            g.items.push(w);
        else
            groups.set(text, { text, items: [w] });
    }
    return [...groups.values()];
}
