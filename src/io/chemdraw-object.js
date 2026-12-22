import { cdxToCdxml, isCdx } from './cdx';
import { addCount, readCdxml, skippedText } from './cdxml';
import { factNotes, joinFacts } from './chemdraw-notes';
/** What reading ChemDraw objects has to say, added up over the objects of a file (or a copy) and said once. */
export class ObjectNotes {
    facts = {};
    /** How many objects each fact, and the kinds not shown, came from. */
    from = {};
    skippedFrom = 0;
    others = new Set();
    skipped = {};
    /** One object's (what reading its drawing found). */
    add(stats) {
        const told = stats.told ?? {};
        this.put(told, Object.fromEntries(Object.keys(told).filter((k) => told[k]).map((k) => [k, 1])), stats.otherNotes ?? [], stats.skipped, Object.keys(stats.skipped).length ? 1 : 0);
    }
    join(b) {
        this.put(b.facts, { ...b.from }, [...b.others], { ...b.skipped }, b.skippedFrom);
    }
    put(facts, from, others, skipped, skippedFrom) {
        this.facts = joinFacts(this.facts, facts);
        for (const [k, n] of Object.entries(from))
            this.from[k] = (this.from[k] ?? 0) + n;
        for (const n of others)
            this.others.add(n);
        for (const [k, n] of Object.entries(skipped))
            addCount(this.skipped, k, n);
        this.skippedFrom += skippedFrom;
    }
    /** The notes, a sentence or two each; none when there is nothing to say. ('si': of drawings imported into an SI project, see factNotes.) */
    texts(of = 'objects') {
        const sk = skippedText(this.skipped);
        return [...factNotes(this.facts, of, this.from), ...this.others, ...(sk ? [`Not shown yet from ${this.skippedFrom === 1 ? 'a ChemDraw object' : 'the ChemDraw objects'}: ${sk}.`] : [])];
    }
}
/** Whether an object's data is CDXML text: it starts with "<", after a byte order mark or space. */
function isXmlText(data) {
    let i = data[0] === 0xef && data[1] === 0xbb && data[2] === 0xbf ? 3 : 0;
    while (data[i] === 0x20 || (data[i] >= 0x09 && data[i] <= 0x0d))
        i++;
    return data[i] === 0x3c;
}
/**
 * The drawing in a ChemDraw object's data (CDX, with or without its file header, or CDXML as text), its CDXML (as read:
 * without what pads the stream after it), and what reading it has to say (in `notes`). `pictures: false` leaves the
 * pictures in it unread, for a caller that takes only its structures and text. Throws when it can't be read.
 */
export function readChemdrawObject(data, notes, opts = {}) {
    const { doc, stats } = readCdxml(isXmlText(data) ? new TextDecoder().decode(data) : cdxToCdxml(data), opts);
    // (zeros read as CDX with no header are an empty drawing: no drawing at all, not one to put in the object's place)
    if (!isXmlText(data) && !isCdx(data) && !(stats.atoms + stats.captions + stats.arrows + stats.shapes))
        throw new Error('This ChemDraw object has no drawing that can be read.');
    notes?.add(stats);
    return { doc, text: doc.source.text, stats };
}
