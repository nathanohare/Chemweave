// After a drawing is saved, the saved file becomes what later saves are compared with, so
// saving again writes only what changed (see cdxml-write.ts).
import { keptKey } from '../model';
import { keptWritten } from './cdxml-write';
import { readCdxml } from './cdxml';
/**
 * After a save, the saved text becomes the file the drawing is compared with next time, so
 * saving again without changes writes the same bytes and later saves only touch new edits.
 */
export function adoptSaved(doc, text) {
    let back;
    try {
        back = readCdxml(text).doc;
    }
    catch {
        return;
    }
    const src = back.source;
    if (!src)
        return;
    const maps = [['a', doc.atoms], ['b', doc.bonds], ['c', doc.captions], ['r', doc.arrows], ['s', doc.shapes]];
    let count = 0;
    for (const [kind, m] of maps) {
        for (const id of m.keys()) {
            if (!src.ord.has(kind + id))
                return; // the file numbers things differently; keep comparing with the old one
            count++;
        }
    }
    if (count !== src.ord.size)
        return;
    const orig = new Map();
    const loaded = new WeakSet();
    for (const [kind, m] of maps)
        for (const e of m.values()) {
            orig.set(kind + e.id, structuredClone(e));
            loaded.add(e);
        }
    // the page, document style and background as just written, so a later change to them is
    // written too (without them the next save would leave the file's as they were)
    doc.source = {
        text, ord: src.ord, orig, maxId: src.maxId, loaded,
        page: JSON.stringify(doc.page ?? null), style: JSON.stringify([doc.style, doc.background]),
        // (Doc.kept as the file now holds it: a later paste's are the ones after these. Where the writer
        // said which it wrote, one it left out, its atom gone, is not counted as in the file, so it is
        // written once Undo brings the atom back; and each one's element is known, so it can be taken
        // out once Undo takes it away)
        ...heldKept(doc, text),
    };
    doc.reserveIds(src.maxId); // ids the file uses inside abbreviations stay taken
}
/** Which of Doc.kept the file just written holds, by key, with their elements' ids. */
function heldKept(doc, text) {
    const w = keptWritten(doc, text);
    if (!w)
        return { kept: doc.kept.map(keptKey) };
    const kept = [], keptEls = [];
    doc.kept.forEach((k, i) => { if (w[i] !== undefined) {
        kept.push(keptKey(k));
        keptEls.push(w[i]);
    } });
    return { kept, keptEls };
}
