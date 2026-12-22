// The Problems box in Presentation, Spreadsheet, Document and Design (the Canvas has its own, which
// lists the problems on the drawing and goes to each): the same structure checks, run on every
// structure in the file (each slide, each drawing in the document, each structure in a cell), and
// what they find listed with where it is. Grayed out when the file has no structures.
import { StructureChecks } from '../chem/warnings';
import { shownProblems } from '../live/visible';
/** Each drawing's checks, kept while the drawing is (a slide's, so a second look only redoes what changed). */
const kept = new WeakMap();
/** Run the structure checks on each drawing; the same problem in one place is one row, with a count. */
export function checkDrawings(list) {
    let structures = 0;
    const problems = [];
    for (const { where, doc } of list) {
        if (!doc.atoms.size)
            continue;
        structures++;
        let checks = kept.get(doc);
        if (!checks)
            kept.set(doc, (checks = new StructureChecks(doc)));
        checks.update();
        const rows = new Map();
        // (not what is hidden in the Selection Pane or drawn by a hidden figure: it can't be seen, as on the Canvas)
        for (const w of shownProblems(doc, checks.list())) {
            const text = w.text.join(' ');
            const row = rows.get(text);
            if (row)
                row.count++;
            else
                rows.set(text, { where, text, count: 1 });
        }
        problems.push(...rows.values());
    }
    return { structures, problems };
}
/** How many problems there are in all (each time one comes up counts). */
export const problemCount = (p) => p.problems.reduce((n, x) => n + x.count, 0);
