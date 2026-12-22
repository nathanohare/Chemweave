// Citing live with Zotero: Zotero's own citation window adds and changes citations in a document
// here, and Zotero keeps them and the bibliography up to date, as its Word plugin does in Word.
//
// Zotero (the desktop app, version 6 or later) does this for any program through its HTTP
// citing protocol, on this computer only (127.0.0.1, port 23119). The program asks Zotero to
// start a command (add or edit a citation, add or edit the bibliography, refresh, the document's
// preferences, unlink the citations) by posting it to /connector/document/execCommand. Zotero
// answers with what it wants done in the document ("Document.getFields", "Field.setText"…), the
// program does it and posts the result to /connector/document/respond, and Zotero's answer to
// that is the next thing to do, until it sends "Document.complete". The citation window is
// Zotero's own; while it is open, Zotero's answer simply waits.
//
// Here the document's citations and bibliography are Zotero's fields. A citation's code is
// Zotero's CSL citation (ITEM CSL_CITATION {…}), the same JSON its Word fields hold; its items
// become the document's references, linked to Zotero's items as when a Word file with Zotero
// citations is opened. The text Zotero sets is what the citation shows, and Zotero's bibliography
// entries are what the bibliography shows, as long as the citations cite what they did then; a
// citation changed here is worked out here again (in the document's own citation style) until
// Zotero's Refresh. Saving as .docx writes them as Zotero's Word fields, so Zotero's Word plugin
// carries on with the file.
//
// Written from Zotero's description of the protocol and its reference clients (the HTTP
// integration client and the Google Docs plugin's client in Zotero's public repositories), which
// define the commands, their arguments and the answers they expect.
import { nextObjectId, OBJECT_CHAR } from './document';
import { bibliography, citationTexts, citeSuper, fieldOrder, piecesText, withCitesRaised } from './references';
import { citeFormat } from './cite-styles';
import { hasDetails, placeRef, readCiteField, styleFromCsl, writeCite, zoteroStyleOf } from './live-cites';
/** Where Zotero listens, on this computer. */
export const ZOTERO_PORT = 23119;
/** Zotero's field type for programs citing through its HTTP protocol. */
const HTTP_FIELD = 'Http';
/** Word's, as Zotero's Word plugin keeps it in the document's preferences. */
const WORD_FIELD = 'Field';
/** A citation's text while Zotero is putting it in. */
const PLACEHOLDER = '{Citation}';
/** The bibliography's code before Zotero has set one (nothing added or left out by hand). */
const BIBL = 'BIBL {"uncited":[],"omitted":[],"custom":[]} CSL_BIBLIOGRAPHY';
/** Zotero's document preferences with its field type set ("Http" while citing here, "Field" in the file, as Word has it). */
export function withFieldType(prefs, type) {
    if (!prefs)
        return prefs;
    const re = /(<pref\s+name="fieldType"\s+value=")[^"]*(")/;
    if (re.test(prefs))
        return prefs.replace(re, `$1${type}$2`);
    return prefs.includes('<prefs>') ? prefs.replace('<prefs>', `<prefs><pref name="fieldType" value="${type}"/>`) : prefs;
}
// ---------------------------------------------------------------- Zotero's HTML
const parseHtml = (html) => new DOMParser().parseFromString(html, 'text/html');
/** The text of Zotero's HTML, as Zotero's own HTTP client keeps it (so Zotero sees no edit by hand). */
export function htmlText(html) {
    return parseHtml(html).documentElement.textContent ?? '';
}
/** Whether Zotero's citation is raised (all of it in <sup>, as superscript numbers are). */
export function htmlSuper(html) {
    const body = parseHtml(html).body;
    const els = Array.from(body.childNodes).filter((n) => n.nodeType !== 3 || (n.textContent ?? '').trim());
    return els.length === 1 && els[0].tagName?.toLowerCase() === 'sup';
}
const LOOKS = ['italic', 'bold', 'underline', 'smallCaps'];
/** Pieces of an element's text, in italic, bold, underline or small capitals as its HTML has them. */
function htmlPieces(el) {
    const out = [];
    // (subscripts and superscripts too: the charge and counts of a formula in a title, as SO<sub>4</sub><sup>2-</sup>)
    const walk = (n, look, raise = '') => {
        if (n.nodeType === 3) {
            const text = (n.textContent ?? '').replace(/\s+/g, ' ');
            if (!text)
                return;
            const last = out[out.length - 1];
            const lastRaise = last?.sup ? 'sup' : last?.sub ? 'sub' : '';
            if (last && LOOKS.every((k) => !!last[k] === !!look[k]) && lastRaise === raise)
                last.text += text;
            else
                out.push({ text, ...look, ...(raise ? { [raise]: true } : {}) });
            return;
        }
        if (n.nodeType !== 1)
            return;
        const e = n;
        const tag = e.tagName.toLowerCase();
        const style = (e.getAttribute('style') ?? '').toLowerCase();
        const l = { ...look };
        if (tag === 'i' || tag === 'em' || /font-style:\s*italic/.test(style))
            l.italic = true;
        if (/font-style:\s*normal/.test(style))
            delete l.italic;
        if (tag === 'b' || tag === 'strong' || /font-weight:\s*(bold|[6-9]00)/.test(style))
            l.bold = true;
        if (/font-weight:\s*normal/.test(style))
            delete l.bold;
        // (CSL's text-decoration="underline" and font-variant="small-caps", as Zotero writes them)
        if (tag === 'u' || /text-decoration(?:-line)?:[^;]*\bunderline/.test(style))
            l.underline = true;
        if (/text-decoration(?:-line)?:\s*none/.test(style))
            delete l.underline;
        if (/font-variant(?:-caps)?:[^;]*\bsmall-caps/.test(style))
            l.smallCaps = true;
        if (/font-variant(?:-caps)?:\s*normal/.test(style))
            delete l.smallCaps;
        let r = raise;
        if (tag === 'sup' || /vertical-align:\s*super/.test(style))
            r = 'sup';
        else if (tag === 'sub' || /vertical-align:\s*sub/.test(style))
            r = 'sub';
        else if (/vertical-align:\s*baseline/.test(style))
            r = '';
        for (const c of Array.from(e.childNodes))
            walk(c, l, r);
    };
    walk(el, {});
    if (out.length) {
        out[0].text = out[0].text.replace(/^\s+/, '');
        out[out.length - 1].text = out[out.length - 1].text.trimEnd();
    }
    return out.filter((p) => p.text);
}
/** Zotero's bibliography (its HTML: csl-entry divs, a numbered style's number in csl-left-margin) as entries. */
export function bibFromHtml(html) {
    const doc = parseHtml(html);
    const entries = Array.from(doc.querySelectorAll('.csl-entry'));
    if (!entries.length) {
        return (doc.body.textContent ?? '').split(/\n+/).map((s) => s.trim()).filter(Boolean).map((text) => ({ label: '', pieces: [{ text }] }));
    }
    return entries.map((e) => {
        const margin = e.querySelector('.csl-left-margin');
        const body = e.querySelector('.csl-right-inline');
        if (margin && !body)
            margin.remove();
        return { label: (margin?.textContent ?? '').trim(), pieces: htmlPieces(body ?? e) };
    });
}
/**
 * Each run list objects sit in besides the text's own: tables' cells, footnotes, text boxes and
 * headers and footers (the document's and each section's own), with how to put a changed list back.
 */
function partsOf(t) {
    const out = [];
    for (const [key, b] of Object.entries(t.hf?.bodies ?? {})) {
        if (!b)
            continue;
        out.push({ runs: b.runs, put: (x, runs) => { const was = x.hf.bodies?.[key]; return was ? { ...x, hf: { ...x.hf, bodies: { ...x.hf.bodies, [key]: { ...was, runs } } } } : x; } });
    }
    t.paras.forEach((p, i) => {
        for (const [key, b] of Object.entries(p?.section?.hf?.bodies ?? {})) {
            if (!b)
                continue;
            out.push({
                runs: b.runs,
                put: (x, runs) => {
                    const s = x.paras[i]?.section, was = s?.hf?.bodies?.[key];
                    if (!s?.hf || !was)
                        return x;
                    const paras = x.paras.slice();
                    paras[i] = { ...paras[i], section: { ...s, hf: { ...s.hf, bodies: { ...s.hf.bodies, [key]: { ...was, runs } } } } };
                    return { ...x, paras };
                },
            });
        }
    });
    for (const [k, o] of Object.entries(t.objects)) {
        const id = Number(k);
        if (o.kind === 'note' || o.kind === 'textbox')
            out.push({ runs: o.runs, put: (x, runs) => { const n = x.objects[id]; return n?.kind === o.kind ? { ...x, objects: { ...x.objects, [id]: { ...n, runs } } } : x; } });
        if (o.kind !== 'table')
            continue;
        o.table.rows.forEach((row, r) => row.forEach((cell, c) => out.push({
            runs: cell.runs,
            put: (x, runs) => {
                const tb = x.objects[id];
                if (tb?.kind !== 'table')
                    return x;
                const rows = tb.table.rows.map((rr, ri) => (ri !== r ? rr : rr.map((cc, ci) => (ci !== c ? cc : { ...cc, runs }))));
                return { ...x, objects: { ...x.objects, [id]: { ...tb, table: { ...tb.table, rows } } } };
            },
        })));
    }
    return out;
}
/** Runs anywhere in the text (its own and those of partsOf), changed by `f`. */
function mapObjectRuns(t, id, f) {
    const map = (runs) => runs.map((r) => (r.obj === id ? f(r) : r));
    if (t.runs.some((r) => r.obj === id))
        return { ...t, runs: map(t.runs) };
    const part = partsOf(t).find((p) => p.runs.some((r) => r.obj === id));
    return part ? part.put(t, map(part.runs)) : t;
}
/** The text with an object's character in a table's cell, a footnote, a text box or a header or footer replaced by runs (none: taken out); null when none holds it. */
export function replaceInCells(t, id, runs) {
    const part = partsOf(t).find((p) => p.runs.some((r) => r.obj === id));
    return part ? part.put(t, part.runs.flatMap((y) => (y.obj === id ? runs : [y]))) : null;
}
/** The run that puts an object in the text (in a table's cell, a footnote, a text box or a header or footer too), or undefined. */
function objectRunOf(t, id) {
    return t.runs.find((r) => r.obj === id) ?? partsOf(t).map((p) => p.runs.find((r) => r.obj === id)).find((r) => r);
}
/** The footnote or endnote a citation is in (its id), or undefined. */
function noteHolding(t, id) {
    for (const [k, o] of Object.entries(t.objects))
        if (o.kind === 'note' && o.runs.some((r) => r.obj === id))
            return Number(k);
    return undefined;
}
/** Each footnote's and endnote's number (as Zotero counts notes: each kind on its own, in order). */
function noteNumbers(t) {
    const out = new Map();
    let foot = 0, end = 0;
    for (const id of fieldOrder(t)) {
        const o = t.objects[id];
        if (o?.kind === 'note' && !out.has(id))
            out.set(id, o.end ? ++end : ++foot);
    }
    return out;
}
export const refsKey = (refs) => refs.join(' ');
/** The references cited, in order (what a bibliography's entries are for). */
const citedKey = (t) => {
    const known = new Set((t.references ?? []).map((r) => r.id));
    const out = [];
    for (const id of fieldOrder(t)) {
        const o = t.objects[id];
        if (o?.kind === 'cite')
            for (const r of o.refs)
                if (known.has(r) && !out.includes(r))
                    out.push(r);
    }
    return out.join(' ');
};
/** A citation's code for Zotero: Zotero's own while it is up to date, else written from its references. */
function citeCode(t, o, shown) {
    if (!o.refs.length)
        return o.live?.code ?? 'TEMP';
    const refs = o.refs.map((r) => t.references?.find((x) => x.id === r)).filter((r) => !!r);
    return refs.length ? writtenCode(refs, o.live, shown) : 'TEMP';
}
/** The document's citations and bibliographies as Zotero's fields, in order. */
export function zoteroFields(t) {
    const shown = citationTexts(t);
    const notes = Object.values(t.objects).some((o) => o.kind === 'note') ? noteNumbers(t) : null;
    const noteOf = (id) => { const n = notes ? noteHolding(t, id) : undefined; return n !== undefined ? notes.get(n) ?? 0 : 0; };
    const out = [];
    const seen = new Set();
    let bibText = null;
    for (const id of fieldOrder(t)) {
        if (seen.has(id))
            continue;
        seen.add(id);
        const o = t.objects[id];
        if (o?.kind === 'cite') {
            const text = shown.get(id) ?? '';
            out.push({ id: String(id), code: citeCode(t, o, text), text, noteIndex: noteOf(id) });
        }
        else if (o?.kind === 'bib') {
            bibText ??= bibliography(t).map((e) => (e.label ? `${e.label}\t` : '') + piecesText(e.pieces)).join('\n');
            out.push({ id: String(id), code: o.live?.code ?? BIBL, text: bibText, noteIndex: 0 });
        }
    }
    return out;
}
/** Zotero's citation code's items as references: placed in `list` (a copy, changed), linked to Zotero's items; null when the code is not a citation. */
export function citationFromCode(code, list) {
    const got = /^ITEM\b/.test(code) ? readCiteField(`ADDIN ZOTERO_${code}`) : null;
    if (!got)
        return null;
    // (copies: placeRef links the one it finds, and the old ones belong to Undo)
    const refs = list.map((r) => ({ ...r }));
    const ids = [];
    const items = {};
    for (const it of got.items) {
        const rid = placeRef(refs, it.ref);
        // what Zotero says of the item now (a title corrected in Zotero shows here)
        const at = refs.findIndex((r) => r.id === rid);
        const had = refs[at];
        // (an item with none of a reference's details says nothing new of it)
        if (had?.live?.app === 'zotero' && it.ref.live?.item && hasDetails(it.ref)) {
            refs[at] = { ...it.ref, id: rid, ...(had.typed !== undefined ? { typed: had.typed } : {}) };
            // (nor is one that doesn't say what it is another kind of reference)
            if (!it.ref.live.item.type)
                refs[at].type = had.type;
            // (an item with no title says only part of what it is: it fills in what it has, and empties nothing)
            if (!it.ref.title && had.title)
                for (const [k, v] of Object.entries(had))
                    if (k !== 'live' && !it.ref[k]?.length)
                        Object.assign(refs[at], { [k]: v });
        }
        if (!ids.includes(rid))
            ids.push(rid);
        if (Object.keys(it.extra).length)
            items[rid] = it.extra;
    }
    return { list: refs, ids, items, ...(got.id ? { id: got.id } : {}) };
}
/** A citation's code written for Zotero from its references (when Zotero's own is out of date). */
export function writtenCode(refs, live, shown) {
    if (!refs.length)
        return live?.code ?? 'TEMP';
    return writeCite('zotero', refs, live, shown).instr.trim().replace(/^ADDIN\s+ZOTERO_/, '');
}
export const ZOTERO_PLACEHOLDER = PLACEHOLDER;
export const ZOTERO_BIBL = BIBL;
/** A document (doc-mode.ts gives its host) as Zotero's fields: citation and bibliography objects in the text. */
class DocStore {
    host;
    bibs = new Set();
    /** The citations put in during this command (Zotero fills them in or takes them out before it ends). */
    placed = [];
    notes = ['footnotes', 'endnotes'];
    constructor(host) {
        this.host = host;
    }
    get docId() { return this.host.docId; }
    get t() { return this.host.text(); }
    field(fieldId) {
        const id = Number(fieldId);
        const o = this.t.objects[id];
        if (!Number.isInteger(id) || (o?.kind !== 'cite' && o?.kind !== 'bib') || !objectRunOf(this.t, id))
            throw new Error(`The citation or bibliography ${String(fieldId)} is no longer in the document.`);
        return { id, o };
    }
    setObject(id, o) {
        const t = this.t;
        this.host.change({ ...t, objects: { ...t.objects, [id]: o } });
    }
    fieldJson(id) {
        return this.fields().find((f) => f.id === String(id)) ?? null;
    }
    /** The fields of the document as it last was (Zotero asks for each field's text and code in turn: worked out once until it changes). */
    memo = null;
    prefs() { return this.t.zoteroPrefs ?? ''; }
    fields() {
        const t = this.t;
        if (this.memo?.t !== t)
            this.memo = { t, fields: zoteroFields(t) };
        return this.memo.fields;
    }
    cursor() { const id = this.host.picked(); return id === null ? null : this.fieldJson(id); }
    canInsert() { return this.host.canInsert(); }
    insert(note) {
        const cite = { kind: 'cite', refs: [], live: { app: 'zotero', code: 'TEMP', text: PLACEHOLDER, for: '' } };
        if (note > 0) {
            // a note style: the citation in a new footnote (or endnote) at the caret
            const t = this.t;
            const id = nextObjectId(t);
            this.host.change({ ...t, objects: { ...t.objects, [id]: cite } });
            this.host.insert({ kind: 'note', ...(note === 2 ? { end: true } : {}), runs: [{ text: OBJECT_CHAR, obj: id }] }, true);
            this.placed.push(id);
            const holder = noteHolding(this.t, id);
            return { id: String(id), code: 'TEMP', text: PLACEHOLDER, noteIndex: holder !== undefined ? noteNumbers(this.t).get(holder) ?? 1 : 1 };
        }
        const id = this.host.insert(cite);
        this.placed.push(id);
        return { id: String(id), code: 'TEMP', text: PLACEHOLDER, noteIndex: 0 };
    }
    abandon() {
        for (const id of this.placed) {
            const o = this.t.objects[id];
            if (o?.kind !== 'cite' || o.refs.length || o.live?.code !== 'TEMP')
                continue;
            const holder = noteHolding(this.t, id);
            const n = holder !== undefined ? this.t.objects[holder] : undefined;
            // a footnote holding only this citation goes with it
            if (n?.kind === 'note' && !n.runs.some((r) => r.obj !== id && (r.obj !== undefined || r.text.trim())))
                this.host.replaceObject(holder, []);
            else if (objectRunOf(this.t, id))
                this.host.replaceObject(id, []);
        }
        this.placed = [];
    }
    remove(id) { this.host.replaceObject(this.field(id).id, []); }
    select(id) { this.host.select(this.field(id).id); }
    /** Citations into footnotes (or endnotes), or out of them into the text, as Zotero's style now has them. */
    convert(ids, notes) {
        ids.forEach((fid, i) => {
            const want = notes[i] ?? notes[0] ?? 0;
            const id = Number(fid);
            const t = this.t;
            if (t.objects[id]?.kind !== 'cite')
                return;
            const holder = noteHolding(t, id);
            if (want > 0 && holder === undefined) {
                // (citations in the text itself; those in a table's cells stay where they are)
                const run = t.runs.find((r) => r.obj === id);
                if (!run)
                    return;
                const noteId = nextObjectId(t);
                this.host.change({ ...t, objects: { ...t.objects, [noteId]: { kind: 'note', ...(want === 2 ? { end: true } : {}), runs: [{ ...run, sup: undefined }] } } });
                this.host.replaceObject(id, [{ ...run, obj: noteId, sup: true }]);
                return;
            }
            if (holder === undefined)
                return;
            const n = t.objects[holder];
            if (n?.kind !== 'note')
                return;
            if (want > 0) {
                // a footnote to an endnote, or back
                if (!!n.end !== (want === 2)) {
                    const { end: _e, ...rest } = n;
                    this.host.change({ ...t, objects: { ...t.objects, [holder]: want === 2 ? { ...rest, end: true } : rest } });
                }
                return;
            }
            // out of the note, where its number was (the note goes when nothing else is in it)
            const mark = t.runs.find((r) => r.obj === holder);
            if (!mark)
                return;
            const citeRun = { ...mark, obj: id, sup: undefined };
            const rest = n.runs.filter((r) => r.obj !== id);
            if (!rest.some((r) => r.obj !== undefined || r.text.trim())) {
                this.host.replaceObject(holder, [citeRun]);
                const { [holder]: _n, ...objects } = this.t.objects;
                this.host.change({ ...this.t, objects });
                return;
            }
            this.host.change({ ...t, objects: { ...t.objects, [holder]: { ...n, runs: rest } } });
            this.host.replaceObject(holder, [mark, citeRun]);
        });
    }
    choose(text, labels) { return this.host.choose(text, labels); }
    activate() { this.host.activate(); }
    setPrefs(data) {
        const t = this.t;
        const style = styleFromCsl(zoteroStyleOf(data) ?? '');
        // a new style moves every citation between superscript and the line as it has them (headers'
        // and footers' too, which Zotero doesn't list: those it lists it sets again itself, setText)
        const raised = style && style !== t.citeStyle ? withCitesRaised(t, citeSuper(citeFormat(style, t.citeOptions ?? {}))) : t;
        this.host.change({ ...raised, zoteroPrefs: data, citeManager: 'zotero', ...(style ? { citeStyle: style } : {}) });
    }
    setText(fieldId, html) {
        const { id, o } = this.field(fieldId);
        if (o.kind === 'bib') {
            this.bibs.add(id);
            this.setObject(id, { ...o, live: { code: o.live?.code ?? BIBL, entries: bibFromHtml(html) } });
            return;
        }
        if (o.kind !== 'cite')
            return;
        // (Zotero's text is current now: any order kept from a Word file's copy no longer applies)
        const live = { ...(o.live ?? {}), app: 'zotero', text: htmlText(html), for: refsKey(o.refs), all: undefined };
        this.setObject(id, { ...o, live });
        // raised as Zotero's style has it (superscript numbers)
        const sup = htmlSuper(html) || undefined;
        if (!!objectRunOf(this.t, id)?.sup !== !!sup)
            this.host.change(mapObjectRuns(this.t, id, (r) => ({ ...r, sup })));
    }
    setCode(fieldId, code) {
        const { id, o } = this.field(fieldId);
        code = code.trim();
        if (/^BIBL\b/.test(code)) {
            if (o.kind === 'bib') {
                this.setObject(id, { ...o, live: { ...o.live, code } });
                return;
            }
            // the bibliography Zotero is putting in: a block of its own
            this.setObject(id, { kind: 'bib', live: { code } });
            this.bibs.add(id);
            if (objectRunOf(this.t, id)?.sup)
                this.host.change(mapObjectRuns(this.t, id, (r) => ({ ...r, sup: undefined })));
            this.host.ownParagraph(id);
            return;
        }
        if (o.kind !== 'cite')
            return;
        const t = this.t;
        const got = citationFromCode(code, t.references ?? []);
        if (!got) {
            this.setObject(id, { ...o, live: { ...(o.live ?? {}), app: 'zotero', code } });
            return;
        }
        // (a code that cites other items leaves the text Zotero set before out of date, and the order kept with it: they are worked out again until Zotero sets its text)
        const changed = o.live?.for !== refsKey(got.ids);
        const live = {
            ...(o.live ?? {}), app: 'zotero', ...(got.id ? { id: got.id } : {}), code, for: refsKey(got.ids),
            ...(changed ? { text: undefined, all: undefined } : {}),
            ...(Object.keys(got.items).length ? { items: got.items } : { items: undefined }),
        };
        this.host.change({ ...t, references: got.list, objects: { ...t.objects, [id]: { kind: 'cite', refs: got.ids, live } } });
    }
    /** The citations' text and the bibliography as they were when Zotero began unlinking (each field unlinked takes a citation out of the document, which would renumber the rest and empty the bibliography). */
    beforeUnlink = null;
    unlink(fieldId) {
        const { id, o } = this.field(fieldId);
        const run = objectRunOf(this.t, id);
        const look = { ...run, obj: undefined };
        this.beforeUnlink ??= { cites: citationTexts(this.t), bib: bibliography(this.t) };
        if (o.kind === 'cite') {
            const text = this.beforeUnlink.cites.get(id) ?? '';
            this.host.replaceObject(id, text ? [{ ...look, text }] : []);
            return;
        }
        const entries = this.beforeUnlink.bib;
        const runs = [];
        entries.forEach((e, i) => {
            if (i)
                runs.push({ ...look, text: '\n' });
            if (e.label)
                runs.push({ ...look, text: `${e.label}\t` });
            for (const p of e.pieces) {
                runs.push({
                    ...look, italic: p.italic || undefined, bold: p.bold || undefined, text: p.text,
                    ...(p.underline ? { underline: true } : {}), ...(p.smallCaps ? { smallCaps: true } : {}), ...(p.sup ? { sup: true } : {}), ...(p.sub ? { sub: true } : {}), ...(p.link ? { link: p.link } : {}),
                });
            }
        });
        this.host.replaceObject(id, runs);
    }
    /** At the end: the bibliographies' entries are for the references cited now. */
    finish() {
        if (!this.bibs.size)
            return;
        const t = this.t;
        const key = citedKey(t);
        const objects = { ...t.objects };
        for (const id of this.bibs) {
            const o = objects[id];
            if (o?.kind === 'bib' && o.live?.entries)
                objects[id] = { ...o, live: { ...o.live, for: key } };
        }
        this.host.change({ ...t, objects });
    }
}
// ---------------------------------------------------------------- a command
/** Zotero's requests, done on a store. */
class Transaction {
    store;
    constructor(store) {
        this.store = store;
    }
    /** Do what Zotero asked; the answer to send back. */
    async do(command, args) {
        const s = this.store;
        const [, a1, a2, a3] = args;
        const id = () => String(a1 ?? '');
        switch (command) {
            case 'Application.getActiveDocument':
                return { documentID: s.docId, outputFormat: 'html', supportedNotes: s.notes, supportsImportExport: false, supportsTextInsertion: false, supportsCitationMerging: false, processorName: 'Chemweave' };
            case 'Document.activate':
                s.activate();
                return null;
            case 'Document.canInsertField': return s.canInsert();
            case 'Document.displayAlert': return this.alert(String(a1 ?? ''), Number(a3 ?? 0));
            case 'Document.getDocumentData': {
                const p = s.prefs();
                return p ? withFieldType(p, HTTP_FIELD) : '';
            }
            case 'Document.setDocumentData':
                s.setPrefs(withFieldType(String(a1 ?? ''), WORD_FIELD));
                return null;
            case 'Document.cursorInField': return s.cursor();
            case 'Document.insertField': return s.insert(Number(a2) || 0);
            case 'Document.getFields': return s.fields();
            case 'Document.convert':
                s.convert(Array.isArray(a1) ? a1.map(String) : [], Array.isArray(a3) ? a3.map(Number) : []);
                return null;
            case 'Document.setBibliographyStyle':
            case 'Document.cleanup':
            case 'Document.complete': return null;
            case 'Field.setText':
                s.setText(id(), String(a2 ?? ''));
                return null;
            case 'Field.setCode':
                s.setCode(id(), String(a2 ?? ''));
                return null;
            case 'Field.delete':
                s.remove(id());
                return null;
            case 'Field.select':
                s.select(id());
                return null;
            case 'Field.removeCode':
                s.unlink(id());
                return null;
            case 'Field.getText':
            case 'Field.getCode': {
                const f = s.fields().find((x) => x.id === id());
                if (!f)
                    throw new Error(`The citation or bibliography ${id()} is no longer there.`);
                return command === 'Field.getText' ? f.text : f.code;
            }
            default: throw new Error(`Chemweave can't do ${command} yet.`);
        }
    }
    /** Zotero's question in a window of ours, answered as its Word plugin answers (OK and Yes count highest). */
    async alert(text, buttons) {
        const labels = buttons === 1 ? ['OK', 'Cancel'] : buttons === 2 ? ['Yes', 'No'] : buttons === 3 ? ['Yes', 'No', 'Cancel'] : ['OK'];
        const got = await this.store.choose(text, labels);
        if (buttons === 0)
            return 0;
        if (got < 0)
            return 0;
        return labels.length - 1 - got;
    }
}
/**
 * Run one of Zotero's commands on a file: ask Zotero to start it, then do what it asks until it
 * is complete. Errors here go back to Zotero, which shows them and ends the command.
 */
export async function runZoteroOn(command, store, post) {
    let res;
    try {
        res = await post('execCommand', JSON.stringify({ command, docId: store.docId }));
    }
    catch {
        return 'offline';
    }
    if (res.status === 503)
        return 'busy';
    if (res.status !== 200)
        throw new Error(`Zotero answered with an error (${res.status}): ${res.text.slice(0, 200)}`);
    const tx = new Transaction(store);
    try {
        return await answerZotero(tx, store, res, post);
    }
    catch (e) {
        // Zotero closed or the connection dropped part way: no empty {Citation} is left behind
        store.abandon?.();
        throw e;
    }
}
async function answerZotero(tx, store, res, post) {
    for (;;) {
        let req;
        try {
            req = JSON.parse(res.text);
        }
        catch {
            throw new Error('Zotero sent something that could not be read.');
        }
        if (!req || typeof req.command !== 'string')
            throw new Error('Zotero sent something that could not be read.');
        let answer;
        try {
            answer = await tx.do(req.command, Array.isArray(req.arguments) ? req.arguments : []);
        }
        catch (e) {
            const err = e instanceof Error ? e : new Error(String(e));
            answer = { error: 'Chemweave Error', message: err.message, stack: err.stack ?? '' };
        }
        if (req.command === 'Document.complete') {
            store.finish();
            return 'done';
        }
        res = await post('respond', answer === undefined ? 'null' : JSON.stringify(answer));
        if (res.status !== 200)
            throw new Error(`Zotero answered with an error (${res.status}): ${res.text.slice(0, 200)}`);
    }
}
/** Run one of Zotero's commands on a document (doc-mode.ts gives the host). */
export function runZotero(command, host, post) {
    return runZoteroOn(command, new DocStore(host), post);
}
