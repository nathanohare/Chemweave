// Live citations from Zotero, Mendeley and EndNote. Each of them keeps its citations in a Word
// file as fields whose instructions hold the cited items' details: Zotero and Mendeley Desktop
// as CSL-JSON (ADDIN ZOTERO_ITEM CSL_CITATION {...}, ADDIN CSL_CITATION {...}), Mendeley Cite
// as content controls tagged with the same JSON in base64 (MENDELEY_CITATION_v3_...), and
// EndNote as XML records (ADDIN EN.CITE <EndNote>..., often base64 in the field's data).
//
// Opening such a file here reads those details into the document's references, so the
// citations are ours to renumber and restyle. Saving writes each citation back in the same
// manager's form, keeping the manager's own item ids, so the manager still knows them and its
// Refresh or Update Citations works on the file afterwards. New citations made here go out in
// that form too, carrying their details (Zotero and Mendeley keep them as items embedded in
// the document; EndNote adds them to the document's travelling library).
//
// The formats are documented by the projects themselves: CSL-JSON by the Citation Style
// Language schema (citationstyles.org, csl-citation.json and csl-data.json), Zotero's document
// data by its Word integration's source, EndNote's record by its XML export format.
import { parseNoDoctype } from '../io/xml';
import { cleanRef, findDuplicate, newRefId, surname } from './references';
import { doiOf } from '../links';
/** Each manager as named in menus. */
export const MANAGERS = {
    zotero: 'Zotero',
    mendeley: 'Mendeley Desktop (Word plugin)',
    'mendeley-cite': 'Mendeley Cite (Word add-in)',
    endnote: 'EndNote',
};
const SCHEMA = 'https://github.com/citation-style-language/schema/raw/master/csl-citation.json';
// ---------------------------------------------------------------- base64 (UTF-8)
export function fromBase64(b64) {
    const bin = atob(b64.replace(/\s+/g, ''));
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    // EndNote writes its data as UTF-8 (UTF-16 with a byte order mark in some versions)
    if (bytes[0] === 0xff && bytes[1] === 0xfe)
        return new TextDecoder('utf-16le').decode(bytes.subarray(2));
    return new TextDecoder().decode(bytes);
}
export function toBase64(text) {
    const bytes = new TextEncoder().encode(text);
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000)
        bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(bin);
}
// ---------------------------------------------------------------- CSL-JSON
const CSL_TYPES = {
    'article-journal': 'article', article: 'article', 'article-magazine': 'article', 'article-newspaper': 'article', 'paper-conference': 'article',
    book: 'book', chapter: 'chapter', thesis: 'thesis', webpage: 'web', 'post-weblog': 'web',
};
const TO_CSL = { article: 'article-journal', book: 'book', chapter: 'chapter', thesis: 'thesis', web: 'webpage', misc: 'document' };
const str = (v) => (typeof v === 'string' || typeof v === 'number' ? String(v) : '');
/** A reference from CSL-JSON itemData (the journal's abbreviation when it has one). */
export function refFromCsl(item, id = newRefId()) {
    const authors = [];
    for (const a of Array.isArray(item.author) ? item.author : []) {
        if (!a || typeof a !== 'object')
            continue;
        const family = [str(a['non-dropping-particle']), str(a.family)].filter(Boolean).join(' ');
        if (family)
            authors.push(`${family}, ${str(a.given)}`.trim().replace(/,$/, ''));
        else if (str(a.literal))
            authors.push(str(a.literal));
    }
    const issued = item.issued;
    const parts = Array.isArray(issued?.['date-parts']) ? issued['date-parts'][0] : undefined;
    const year = str(parts?.[0]) || (/\b(\d{4})\b/.exec(str(issued?.raw) || str(issued?.literal))?.[1] ?? '');
    const type = CSL_TYPES[str(item.type)] ?? 'misc';
    return cleanRef({
        id, type, authors,
        title: str(item.title),
        journal: str(item['container-title-short']) || str(item.journalAbbreviation) || str(item['container-title']),
        year, volume: str(item.volume), issue: str(item.issue), pages: str(item.page),
        doi: str(item.DOI), url: str(item.URL), publisher: type === 'thesis' ? str(item.publisher) || str(item.authority) : str(item.publisher),
        note: str(item.note),
    });
}
/** Whether a reference has any detail (a title, authors, a year…), not only its type and its manager's link. */
export function hasDetails({ id: _i, type: _t, live: _l, ...said }) {
    return Object.values(said).some((v) => (Array.isArray(v) ? v.length > 0 : !!v));
}
/** A family and given name for CSL ("Fulmer, Gregory R." → family Fulmer, given Gregory R.). */
function cslName(a) {
    if (!a.includes(','))
        return { literal: a };
    const [family, ...rest] = a.split(',');
    return { family: family.trim(), given: rest.join(',').trim() };
}
/**
 * A reference as CSL-JSON itemData: what its manager gave (so fields we don't keep, such as
 * the abstract or ISSN, go back as they came), with what was changed here put over it.
 */
export function cslFromRef(r) {
    const stored = r.live && r.live.app !== 'endnote' ? r.live.item : undefined;
    const was = stored ? refFromCsl(stored, r.id) : null;
    const out = stored ? structuredClone(stored) : { id: r.live?.id ?? r.id, type: TO_CSL[r.type] };
    const changed = (k) => !was || JSON.stringify(was[k]) !== JSON.stringify(r[k]);
    const set = (k, v) => { if (v)
        out[k] = v;
    else
        delete out[k]; };
    if (changed('type'))
        out.type = TO_CSL[r.type];
    if (changed('authors'))
        out.author = r.authors.map(cslName);
    if (changed('title'))
        set('title', r.title);
    if (changed('journal')) {
        set('container-title', r.journal);
        delete out['container-title-short'];
        delete out.journalAbbreviation;
    }
    if (changed('year')) {
        if (r.year)
            out.issued = { 'date-parts': [[/^\d+$/.test(r.year) ? Number(r.year) : r.year]] };
        else
            delete out.issued;
    }
    if (changed('volume'))
        set('volume', r.volume);
    if (changed('issue'))
        set('issue', r.issue);
    if (changed('pages'))
        set('page', r.pages.replace(/–/g, '-'));
    if (changed('doi'))
        set('DOI', r.doi);
    if (changed('url'))
        set('URL', r.url);
    if (changed('publisher'))
        set('publisher', r.publisher);
    if (changed('note'))
        set('note', r.note);
    return out;
}
const parseJson = (text) => {
    try {
        const v = JSON.parse(text);
        return v && typeof v === 'object' && !Array.isArray(v) ? v : null;
    }
    catch {
        return null;
    }
};
/** A CSL citation (Zotero's and Mendeley's): its items as references, each linked to its manager. */
function fromCslCitation(app, json) {
    const items = [];
    for (const it of Array.isArray(json.citationItems) ? json.citationItems : []) {
        if (!it || typeof it !== 'object')
            continue;
        const data = (it.itemData && typeof it.itemData === 'object' ? it.itemData : {});
        const id = str(it.id) || str(data.id) || newRefId();
        const uris = (Array.isArray(it.uris) ? it.uris : Array.isArray(it.uri) ? it.uri : []).map(str).filter(Boolean);
        const ref = refFromCsl(data);
        // (a code that names its item without its details says nothing of them: no details are kept, rather than empty ones that would stand for them)
        // (nor does one with only empty values; one that says only what no field here holds, an ISBN say, is kept to go back as it came)
        const says = Object.entries(data).some(([k, v]) => k !== 'id' && k !== 'type' && v !== undefined && v !== null && v !== '' && !(typeof v === 'object' && !Object.keys(v).length));
        ref.live = { app, id, ...(uris.length ? { uris } : {}), ...(says ? { item: data } : {}) };
        const { id: _i, itemData: _d, uris: _u, uri: _u2, ...extra } = it;
        items.push({ ref, extra });
    }
    return { app, id: str(json.citationID) || undefined, items };
}
// ---------------------------------------------------------------- EndNote
const EN_TYPES = { 'journal article': 'article', 'electronic article': 'article', 'conference paper': 'article', book: 'book', 'edited book': 'book', 'book section': 'chapter', thesis: 'thesis', 'web page': 'web' };
const EN_NUMBERS = { article: [17, 'Journal Article'], book: [6, 'Book'], chapter: [5, 'Book Section'], thesis: [32, 'Thesis'], web: [12, 'Web Page'], misc: [13, 'Generic'] };
const el = (p, ...path) => {
    let at = p ?? null;
    for (const name of path)
        at = at ? Array.from(at.children).find((c) => c.localName === name) ?? null : null;
    return at;
};
const text = (e) => (e?.textContent ?? '').replace(/\s+/g, ' ').trim();
/** A reference from an EndNote record (the XML export format's <record>). */
export function refFromEndNote(rec, id = newRefId()) {
    const type = EN_TYPES[(el(rec, 'ref-type')?.getAttribute('name') ?? '').toLowerCase()] ?? 'misc';
    const authors = Array.from(el(rec, 'contributors', 'authors')?.children ?? []).filter((c) => c.localName === 'author').map(text).filter(Boolean);
    const titles = el(rec, 'titles');
    const journal = text(el(rec, 'periodical', 'abbr-1')) || text(el(titles, 'alt-title')) || text(el(titles, 'secondary-title')) || text(el(rec, 'periodical', 'full-title'));
    const url = Array.from(el(rec, 'urls', 'related-urls')?.children ?? []).map(text).find(Boolean) ?? '';
    return cleanRef({
        id, type, authors,
        title: text(el(titles, 'title')), journal,
        year: text(el(rec, 'dates', 'year')), volume: text(el(rec, 'volume')), issue: text(el(rec, 'number')), pages: text(el(rec, 'pages')),
        doi: text(el(rec, 'electronic-resource-num')), url, publisher: text(el(rec, 'publisher')), note: '',
    });
}
/** EndNote's citation XML (<EndNote><Cite>…</Cite></EndNote>) as references, each with its record. */
export function fromEndNote(xmlText) {
    const doc = parseNoDoctype(xmlText.trim());
    const root = doc.documentElement;
    if (!root || root.localName !== 'EndNote' || doc.getElementsByTagName('parsererror').length)
        return null;
    const items = [];
    for (const cite of Array.from(root.children).filter((c) => c.localName === 'Cite')) {
        const rec = el(cite, 'record');
        if (!rec)
            continue;
        const ref = refFromEndNote(rec);
        const key = el(rec, 'foreign-keys', 'key');
        const recNum = text(el(cite, 'RecNum')) || text(el(rec, 'rec-number')) || text(key);
        ref.live = { app: 'endnote', id: recNum, record: new XMLSerializer().serializeToString(rec), ...(key?.getAttribute('db-id') ? { db: key.getAttribute('db-id') } : {}) };
        const extra = {};
        for (const k of ['Pages', 'Prefix', 'Suffix']) {
            const v = text(el(cite, k));
            if (v)
                extra[k] = v;
        }
        if (cite.getAttribute('ExcludeAuth'))
            extra.ExcludeAuth = cite.getAttribute('ExcludeAuth');
        if (cite.getAttribute('ExcludeYear'))
            extra.ExcludeYear = cite.getAttribute('ExcludeYear');
        items.push({ ref, extra });
    }
    return { app: 'endnote', items };
}
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/** A reference as an EndNote record: the one EndNote gave when nothing was changed here, else written afresh. */
export function endNoteRecord(r) {
    const link = r.live?.app === 'endnote' ? r.live : undefined;
    if (link?.record) {
        const rec = parseNoDoctype(link.record).documentElement;
        const was = refFromEndNote(rec, r.id);
        const same = Object.keys(was).every((k) => k === 'typed' || JSON.stringify(was[k]) === JSON.stringify(r[k]));
        if (same)
            return link.record;
    }
    const num = link?.id ?? '';
    const [tn, tname] = EN_NUMBERS[r.type];
    const tag = (name, v) => (v ? `<${name}>${esc(v)}</${name}>` : '');
    return '<record>' + (num ? `<rec-number>${esc(num)}</rec-number>` : '') +
        (num ? `<foreign-keys><key app="EN"${link?.db ? ` db-id="${esc(link.db)}"` : ''}>${esc(num)}</key></foreign-keys>` : '') +
        `<ref-type name="${tname}">${tn}</ref-type>` +
        (r.authors.length ? `<contributors><authors>${r.authors.map((a) => tag('author', a)).join('')}</authors></contributors>` : '') +
        `<titles>${tag('title', r.title)}${tag('secondary-title', r.journal)}</titles>` +
        (r.journal ? `<periodical>${tag('full-title', r.journal)}</periodical>` : '') +
        tag('pages', r.pages.replace(/–/g, '-')) + tag('volume', r.volume) + tag('number', r.issue) +
        (r.year ? `<dates>${tag('year', r.year)}</dates>` : '') + tag('publisher', r.publisher) +
        tag('electronic-resource-num', r.doi) +
        (r.url ? `<urls><related-urls>${tag('url', r.url)}</related-urls></urls>` : '') + '</record>';
}
// ---------------------------------------------------------------- fields: reading
/**
 * A reference manager's citation from a field's instruction (and, for EndNote, its field data
 * in base64), or null when the field is not one or its details can't be read.
 */
export function readCiteField(instr, data) {
    const ins = instr.trim();
    const zotero = /^ADDIN\s+ZOTERO_ITEM\s+(?:CSL_CITATION\s+)?(\{[\s\S]*\})\s*$/i.exec(ins);
    if (zotero) {
        const j = parseJson(zotero[1]);
        const c = j ? fromCslCitation('zotero', j) : null;
        if (!c)
            return null;
        const plain = j.properties?.plainCitation;
        return { ...c, code: ins.replace(/^ADDIN\s+ZOTERO_/i, '').trim(), ...(typeof plain === 'string' ? { shown: plain } : {}) };
    }
    const mendeley = /^ADDIN\s+CSL_CITATION\s+(\{[\s\S]*\})\s*$/i.exec(ins);
    if (mendeley) {
        const j = parseJson(mendeley[1]);
        return j ? fromCslCitation('mendeley', j) : null;
    }
    if (/^ADDIN\s+EN\.CITE(\s|$)/i.test(ins) && !/^ADDIN\s+EN\.CITE\.DATA/i.test(ins)) {
        const inline = ins.replace(/^ADDIN\s+EN\.CITE\s*/i, '');
        if (/^<EndNote\b/i.test(inline))
            return fromEndNote(inline);
        // (EndNote's field data often ends with a NUL after </EndNote>, which no XML parser takes)
        if (data) {
            try {
                return fromEndNote(fromBase64(data).replace(/\0+$/, ''));
            }
            catch {
                return null;
            }
        }
    }
    return null;
}
/** A Mendeley Cite citation from its content control's tag (MENDELEY_CITATION_v3_ and the citation in base64). */
export function readMendeleyTag(tag) {
    const m = /^MENDELEY_CITATION_v3_(.+)$/.exec(tag.trim());
    if (!m)
        return null;
    let j = null;
    try {
        j = parseJson(fromBase64(m[1]));
    }
    catch {
        return null;
    }
    return j ? fromCslCitation('mendeley-cite', j) : null;
}
/** The manager whose bibliography a field is (ZOTERO_BIBL, Mendeley Bibliography, EN.REFLIST), or null. */
export function bibFieldApp(instr) {
    const ins = instr.trim();
    if (/^ADDIN\s+ZOTERO_BIBL\b/i.test(ins))
        return 'zotero';
    if (/^ADDIN\s+Mendeley\s+Bibliography\b/i.test(ins))
        return 'mendeley';
    if (/^ADDIN\s+EN\.REFLIST\b/i.test(ins))
        return 'endnote';
    return null;
}
/**
 * Two links to the same item in a manager's library: by its addresses when both have them (Zotero's
 * and Mendeley's URIs), else by the manager's id. Mendeley Desktop numbers each citation's items
 * ITEM-1, ITEM-2… afresh, so such an id names no item and never links two citations' items.
 */
function sameItem(a, b) {
    if (a.app !== b.app)
        return false;
    if (a.uris?.length && b.uris?.length)
        return a.uris.some((u) => b.uris.includes(u));
    if (a.app === 'mendeley' && /^ITEM-\d+$/i.test(b.id))
        return false;
    // (EndNote numbers each library's records from 1: record 12 of one library is not record 12 of another)
    if (a.db && b.db && a.db !== b.db)
        return false;
    return a.id === b.id;
}
/** A DOI however it is written (10.1021/…, doi:10.1021/…, https://doi.org/10.1021/…), to compare. */
const doiKey = (d) => (doiOf(d) ?? d.trim()).toLowerCase();
/** A title to compare: its letters and digits only, in lower case. */
const titleKey = (t) => t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
/**
 * Two references that are plainly different works, whatever ids their managers gave them: their
 * DOIs differ, or, with no DOI on either, their titles or years do.
 */
function otherWork(a, b) {
    if (a.doi.trim() && b.doi.trim())
        return doiKey(a.doi) !== doiKey(b.doi);
    if (a.doi.trim() || b.doi.trim())
        return false;
    const ta = titleKey(a.title), tb = titleKey(b.title);
    return (!!ta && !!tb && ta !== tb) || (!!a.year.trim() && !!b.year.trim() && a.year.trim() !== b.year.trim());
}
/**
 * The document's reference for a cited item: the one already linked to the same item, or the
 * same reference (by DOI, or title and year), which gets the link; else the item is added.
 */
export function placeRef(refs, got) {
    const link = got.live;
    // (matched by the manager's id alone, with nothing that says which library it is from (Zotero's and
    // Mendeley's addresses, EndNote's library id on both), a reference to another work is another
    // reference: record 12 of two EndNote libraries, say)
    const decided = (l) => (!!l.uris?.length && !!link.uris?.length) || (!!l.db && !!link.db);
    const linked = refs.find((r) => !!r.live && sameItem(r.live, link) && (decided(r.live) || !otherWork(r, got)));
    if (linked)
        return linked.id;
    // one of ours, written for the manager under its own id
    const ours = refs.find((r) => !r.live && r.id === link.id && !otherWork(r, got));
    if (ours)
        return ours.id;
    const same = findDuplicate(refs, got);
    if (same) {
        same.live ??= link;
        return same.id;
    }
    if (refs.some((r) => r.id === got.id))
        got.id = newRefId(refs.map((r) => r.id));
    refs.push(got);
    return got.id;
}
// ---------------------------------------------------------------- fields: writing
/**
 * A citation changed to cite `refs`, with what it said of each reference it still cites kept (its page
 * numbers, and the words before and after it). Its manager's own code and text go with the change, and stay
 * where it cites the same references as before.
 */
export function citeRefs(was, refs) {
    if (!was.live)
        return { kind: 'cite', refs };
    if (was.refs?.join('\n') === refs.join('\n'))
        return { kind: 'cite', refs, live: was.live };
    const { app, id, items } = was.live;
    const kept = Object.fromEntries(Object.entries(items ?? {}).filter(([k]) => refs.includes(k)));
    return { kind: 'cite', refs, live: { app, ...(id ? { id } : {}), ...(Object.keys(kept).length ? { items: kept } : {}) } };
}
/** A citation of `refs` written for `app`, showing `shown` (what the manager would show, so it sees no edit by hand). */
export function writeCite(app, refs, live, shown) {
    const extra = (r) => (live?.app === app ? live.items?.[r.id] ?? {} : {});
    const own = (r) => (r.live?.app === app || (app === 'mendeley-cite' && r.live?.app === 'mendeley') || (app === 'mendeley' && r.live?.app === 'mendeley-cite') ? r.live : undefined);
    const citationID = live?.app === app && live.id ? live.id : Math.random().toString(36).slice(2, 10);
    if (app === 'endnote') {
        const cites = refs.map((r) => {
            const x = extra(r);
            const attrs = ['ExcludeAuth', 'ExcludeYear'].filter((k) => x[k]).map((k) => ` ${k}="${esc(str(x[k]))}"`).join('');
            const first = r.authors[0] ? surname(r.authors[0]) : '';
            return `<Cite${attrs}>${first ? `<Author>${esc(first)}</Author>` : ''}${r.year ? `<Year>${esc(r.year)}</Year>` : ''}<RecNum>${esc(own(r)?.id ?? '')}</RecNum>` +
                ['Pages', 'Prefix', 'Suffix'].filter((k) => x[k]).map((k) => `<${k}>${esc(str(x[k]))}</${k}>`).join('') +
                `<DisplayText>${esc(shown)}</DisplayText>${endNoteRecord(r)}</Cite>`;
        });
        return { instr: ' ADDIN EN.CITE ', data: toBase64(`<EndNote>${cites.join('')}</EndNote>`) };
    }
    // Zotero's own code, while the citation cites what it did when Zotero set it
    // (and shows what it says it shows: Zotero takes a citation whose text is not its plainCitation
    // for one changed by hand); found before any reference is written out, which it doesn't need
    // (and still names the library items the references are linked to: a reference whose link was
    // dropped, given another paper's DOI, would otherwise go back to Zotero as the old item)
    if (app === 'zotero' && live?.app === 'zotero' && live.code && /^ITEM\b/.test(live.code) && live.for === refs.map((r) => r.id).join(' ') && zoteroPlain(live.code) === shown && sameItems(live.code, refs.map((r) => own(r) ?? { id: r.id })))
        return { instr: ` ADDIN ZOTERO_${live.code} ` };
    const citationItems = refs.map((r) => {
        const l = own(r);
        return { ...extra(r), id: l?.id ?? r.id, ...(l?.uris?.length ? { uris: l.uris } : {}), itemData: { ...cslFromRef(r), id: l?.id ?? r.id } };
    });
    if (app === 'zotero') {
        const json = { citationID, properties: { formattedCitation: shown, plainCitation: shown, noteIndex: 0 }, citationItems, schema: SCHEMA };
        return { instr: ` ADDIN ZOTERO_ITEM CSL_CITATION ${JSON.stringify(json)} ` };
    }
    if (app === 'mendeley') {
        const json = { citationID, properties: { noteIndex: 0 }, citationItems, mendeley: { formattedCitation: shown, plainTextFormattedCitation: shown, previouslyFormattedCitation: shown }, schema: SCHEMA };
        return { instr: ` ADDIN CSL_CITATION ${JSON.stringify(json)} ` };
    }
    const cid = citationID.startsWith('MENDELEY_CITATION_') ? citationID : `MENDELEY_CITATION_${citationID}`;
    const json = { citationID: cid, properties: { noteIndex: 0 }, isEdited: false, manualOverride: { isManuallyOverridden: false, citeprocText: shown, manualOverrideText: '' }, citationItems: citationItems.map((c) => ({ ...c, isTemporary: false })) };
    return { instr: '', tag: `MENDELEY_CITATION_v3_${toBase64(JSON.stringify(json))}` };
}
/**
 * Does a Zotero citation's code cite these items, in order? Each item as placeRef's sameItem matches
 * them: by its addresses when both it and the link have them (an item of a group library has another
 * id there), else by its id (or its itemData's). (A code that lists no items says nothing against them.)
 */
function sameItems(code, links) {
    const m = /^ITEM\s+(?:CSL_CITATION\s+)?(\{[\s\S]*\})\s*$/.exec(code.trim());
    const j = m ? parseJson(m[1]) : null;
    const items = (Array.isArray(j?.citationItems) ? j.citationItems : [])
        .filter((it) => !!it && typeof it === 'object');
    if (!items.length)
        return true;
    return items.length === links.length && items.every((it, i) => {
        const l = links[i];
        const uris = Array.isArray(it.uris) ? it.uris.filter((u) => typeof u === 'string') : [];
        if (uris.length && l.uris?.length)
            return uris.some((u) => l.uris.includes(u));
        const id = it.id ?? (it.itemData && typeof it.itemData === 'object' ? it.itemData.id : undefined);
        return id !== undefined && id !== null && String(id) === l.id;
    });
}
/** The text a Zotero citation's code says it shows (its plainCitation), or undefined. */
export function zoteroPlain(code) {
    const m = /^ITEM\s+(?:CSL_CITATION\s+)?(\{[\s\S]*\})\s*$/.exec(code.trim());
    const j = m ? parseJson(m[1]) : null;
    const p = j?.properties?.plainCitation;
    return typeof p === 'string' ? p : undefined;
}
/** A bibliography's field instruction for `app` (for Mendeley Cite, the tag of its content control). */
export function bibInstr(app, live) {
    if (app === 'zotero' && live?.code && /^BIBL\b/.test(live.code))
        return { instr: ` ADDIN ZOTERO_${live.code} ` };
    switch (app) {
        case 'zotero': return { instr: ' ADDIN ZOTERO_BIBL {"uncited":[],"omitted":[],"custom":[]} CSL_BIBLIOGRAPHY ' };
        case 'mendeley': return { instr: ' ADDIN Mendeley Bibliography CSL_BIBLIOGRAPHY ' };
        case 'endnote': return { instr: ' ADDIN EN.REFLIST ' };
        default: return { instr: '', tag: 'MENDELEY_BIBLIOGRAPHY' };
    }
}
// ---------------------------------------------------------------- Zotero's document preferences
/** Zotero's citation styles for ours (its style repository's ids), both ways. */
const ZOTERO_STYLES = {
    acs: 'american-chemical-society', rsc: 'royal-society-of-chemistry', angewandte: 'angewandte-chemie', chemeurope: 'chemistry-a-european-journal',
    elsevier: 'elsevier-with-titles', nature: 'nature', science: 'science', thieme: 'thieme-chemistry', beilstein: 'beilstein-journal-of-organic-chemistry', mdpi: 'multidisciplinary-digital-publishing-institute',
};
/** Our style for a CSL style id ("http://www.zotero.org/styles/american-chemical-society" → acs), or null. */
export function styleFromCsl(id) {
    const name = id.replace(/^https?:\/\/www\.zotero\.org\/styles\//, '').trim();
    for (const [ours, z] of Object.entries(ZOTERO_STYLES))
        if (name === z)
            return ours;
    if (/^elsevier-/.test(name))
        return 'elsevier';
    if (/^thieme-/.test(name))
        return 'thieme';
    if (/^american-chemical-society/.test(name))
        return 'acs';
    return null;
}
/** The style id in Zotero's document preferences (the ZOTERO_PREF_n properties joined), or null. */
export const zoteroStyleOf = (prefs) => /<style\b[^>]*\bid="([^"]+)"/.exec(prefs)?.[1] ?? null;
/** Zotero's document preferences for a document made here: the style matching ours, citations as Word fields. */
export function newZoteroPrefs(style) {
    const session = Math.random().toString(36).slice(2, 10);
    return `<data data-version="3" zotero-version="7.0"><session id="${session}"/><style id="http://www.zotero.org/styles/${ZOTERO_STYLES[style] ?? ZOTERO_STYLES.acs}" hasBibliography="1" bibliographyStyleHasBeenSet="1"/><prefs><pref name="fieldType" value="Field"/></prefs></data>`;
}
/** Zotero's preferences as Word document properties (ZOTERO_PREF_1, _2… of up to 255 characters each). */
export function splitPrefs(prefs) {
    const out = [];
    for (let i = 0; i < prefs.length; i += 255)
        out.push(prefs.slice(i, i + 255));
    return out;
}
