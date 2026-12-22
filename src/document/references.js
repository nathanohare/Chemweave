// A document's references (its bibliography), as SI Assistant keeps them (its SPEC §9.5):
// each reference is plain data kept in the document itself (and in its Word file), added by
// DOI (filled in from Crossref), by hand, or from a BibTeX or RIS file. Citations in the text
// are fields that show numbers, given in order of first citation; the bibliography lists only
// the references cited, in that order, in the chosen journal style (cite-styles.ts), with any
// of its details changed.
// A citation of a reference that was deleted shows [?] and is left out, never refused.
//
// Every value filled in here can be changed by hand: each field of a reference, and the
// bibliography's text for a reference (typed over, with a way back to the automatic text).
import { DEFAULT_STYLE, citeFormat } from './cite-styles';
import { after } from '../regex-behind';
import { charOfNumber } from '../text/char-number';
import { withoutBom } from '../text/bom';
/** What each kind of reference is called. */
export const REF_TYPES = {
    article: 'Journal article', book: 'Book', chapter: 'Book chapter', thesis: 'Thesis', web: 'Web page', misc: 'Other',
};
const TEXT_FIELDS = ['title', 'journal', 'year', 'volume', 'issue', 'pages', 'doi', 'url', 'publisher', 'note'];
export const CROSSREF_URL = 'https://api.crossref.org/works/';
/** A problem to tell the person about, in plain words. */
export class ReferenceError extends Error {
}
// ---------------------------------------------------------------- the data
/** A new id no reference in `taken` has. */
export function newRefId(taken = []) {
    // (a set asked with is not copied: many ids may be asked for in turn)
    const used = taken instanceof Set ? taken : new Set(taken);
    for (;;) {
        const id = 'r-' + Math.floor(Math.random() * 0x1000000).toString(16).padStart(6, '0');
        if (!used.has(id))
            return id;
    }
}
/** An empty reference. */
export function blankRef(type = 'article', id = newRefId()) {
    return { id, type, authors: [], title: '', journal: '', year: '', volume: '', issue: '', pages: '', doi: '', url: '', publisher: '', note: '' };
}
/**
 * A reference with every field there and tidied (always a new object): authors one per entry,
 * the DOI without its doi.org link, page ranges with an en dash. Anything of the wrong kind
 * (from a damaged file) falls back to empty rather than stopping the document from opening.
 */
export function cleanRef(r) {
    const type = typeof r.type === 'string' && Object.hasOwn(REF_TYPES, r.type) ? r.type : 'article';
    const id = r.id !== undefined && r.id !== null && r.id !== '' && typeof r.id !== 'object' ? String(r.id) : newRefId();
    const out = blankRef(type, id);
    let authors = r.authors;
    if (typeof authors === 'string')
        authors = authors.split(/\s*;\s*|\s+and\s+|\n/);
    out.authors = Array.isArray(authors) ? authors.filter((a) => a !== null && a !== undefined).map((a) => String(a).trim()).filter(Boolean) : [];
    for (const f of TEXT_FIELDS) {
        const v = r[f];
        out[f] = v === null || v === undefined || typeof v === 'object' ? '' : String(v).trim();
    }
    out.doi = normaliseDoi(out.doi);
    out.pages = out.pages.replace(after(/\s*-+\s*(?=\d)/g, /\d/), '–');
    if (typeof r.typed === 'string')
        out.typed = r.typed;
    const live = r.live;
    if (live && typeof live === 'object' && typeof live.app === 'string' && (typeof live.id === 'string' || typeof live.id === 'number'))
        out.live = { ...live, id: String(live.id) };
    return out;
}
/** "https://doi.org/10.1021/OM100106E " → "10.1021/OM100106E". */
export function normaliseDoi(text) {
    let t = (text ?? '').trim();
    t = t.replace(/^(?:https?:\/\/)?(?:dx\.)?doi\.org\//i, '');
    t = t.replace(/^doi:\s*/i, '');
    return t.trim();
}
/**
 * The DOIs in some typed or pasted text: one to a line, or separated by spaces. A comma or semicolon
 * is part of a DOI where it is inside one (older Wiley DOIs, "10.1002/(SICI)…>3.0.CO;2-2");
 * it ends one only at the end of a word ("10.1021/a, 10.1021/b") or before the next DOI starts.
 */
export function splitDois(text) {
    const out = [];
    for (const word of (text ?? '').split(/\s+/)) {
        for (const part of word.split(/[,;](?=(?:https?:\/\/|doi:|10\.))/i)) {
            const doi = part.replace(/[,;]+$/, '');
            if (doi)
                out.push(doi);
        }
    }
    return out;
}
/** A person's family name ("Fulmer" from "Fulmer, Gregory R."). */
export function surname(author) {
    const a = author.trim();
    if (a.includes(','))
        return a.split(',')[0].trim();
    const parts = a.split(/\s+/);
    return parts[parts.length - 1] ?? '';
}
/** "Fulmer 2010", "Fulmer & Miller 2010" or "Smith et al. 2020": how a reference is named in lists. */
export function shortLabel(r) {
    const names = r.authors.map(surname).filter(Boolean);
    const who = !names.length ? (r.title || 'Untitled').slice(0, 30)
        : names.length === 1 ? names[0]
            : names.length === 2 ? `${names[0]} & ${names[1]}`
                : `${names[0]} et al.`;
    return `${who} ${r.year}`.trim();
}
/** One line for lists: who and when, journal and volume, pages, and the title. */
export function describe(r) {
    const bits = [shortLabel(r)];
    const where = [r.journal, r.volume].filter(Boolean).join(' ');
    if (where)
        bits.push(where);
    if (r.pages)
        bits.push(r.pages);
    return bits.join(', ') + (r.title ? ` — ${r.title}` : '');
}
const titleKey = (r) => r.title.trim().toLowerCase();
const doiKey = (r) => normaliseDoi(r.doi).toLowerCase();
const plainName = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
/** "J.", "JA", "J.-P.": initials, not a name (though a short family name in capitals looks the same: "LI"). */
const isInitials = (w) => /^(?:\p{Lu}[.-]*){1,3}$/u.test(w);
const isSuffix = (w) => /^(?:jr|sr|ii|iii|iv)\.?$/i.test(w);
const initialsOf = (words) => plainName(words.flatMap((w) => (isInitials(w) ? w.match(/\p{Lu}/gu) ?? [] : w.split(/[.-]+/).map((p) => Array.from(p)[0] ?? ''))).join(''));
/**
 * A reference's first author's name, to compare ("Doe, Jane", "Jane Doe" and "Doe J" alike), without
 * accents or case: each way it can be read ("Jane DOE" is a family name in capitals, or one with
 * initials). None when it has no author.
 */
function firstAuthor(r) {
    const a = (r.authors[0] ?? '').trim();
    const wordsOf = (s) => s.split(/\s+/).filter(Boolean);
    const read = (family, given) => (family.length ? [{ last: plainName(family[family.length - 1]), initials: initialsOf(given) }] : []);
    if (a.includes(','))
        return read(wordsOf(surname(a)), wordsOf(a.slice(a.indexOf(',') + 1).replaceAll(',', ' ')).filter((w) => !isSuffix(w)));
    const all = wordsOf(a), kept = all.filter((w, i) => i === 0 || !isSuffix(w));
    // (a name written "Doe J" or "van Berg J. A." ends in its initials)
    let n = kept.length;
    while (n > 1 && isInitials(kept[n - 1]))
        n--;
    const out = read(kept.slice(0, n), n < kept.length ? kept.slice(n) : kept.slice(0, -1));
    const end = kept[kept.length - 1] ?? '';
    if (n < kept.length && /^\p{Lu}{2,3}$/u.test(end))
        out.push(...read([end], kept.slice(0, -1)));
    return out;
}
/** Whether two first authors, each as read by `firstAuthor`, are different people: another family name, or initials that disagree ("J." and "Jane A." agree). No author says nothing. */
function otherPerson(a, b) {
    const agree = (x, y) => x.startsWith(y) || y.startsWith(x);
    return !!a.length && !!b.length && !a.some((x) => b.some((y) => x.last === y.last && agree(x.initials, y.initials)));
}
/** Whether two references are in different places: another volume or first page (one not given says nothing; "12" is the start of "12\u201319"). */
function otherPlace(a, b) {
    const first = (r) => (r.pages.trim().toLowerCase().replace(/^pp?\.?\s*(?=\d)/, '').split(/[-\u2013\u2014,\s]/)[0]);
    const differ = (x, y) => !!x && !!y && x !== y;
    return differ(a.volume.trim().toLowerCase(), b.volume.trim().toLowerCase()) || differ(first(a), first(b));
}
/**
 * A list's references by DOI and by title and year, to find quickly the one that is the same work as
 * another. The first of them, by the rules `findDuplicate` gives.
 */
class RefIndex {
    dois = new Map();
    titles = new Map();
    constructor(refs = []) { refs.forEach((r) => this.add(r)); }
    key(r) { return `${titleKey(r)}\u0000${r.year}`; }
    add(r) {
        const d = doiKey(r);
        if (d && !this.dois.has(d))
            this.dois.set(d, r);
        if (!r.title.trim())
            return;
        const k = this.key(r), list = this.titles.get(k), one = { r, author: firstAuthor(r) };
        if (list)
            list.push(one);
        else
            this.titles.set(k, [one]);
    }
    /** The one with the same DOI. */
    byDoi(r) { return this.dois.get(doiKey(r)) ?? null; }
    find(r) {
        if (doiKey(r))
            return this.byDoi(r);
        if (!r.title.trim())
            return null;
        const author = firstAuthor(r);
        return this.titles.get(this.key(r))?.find((x) => !otherPerson(x.author, author) && !otherPlace(x.r, r))?.r ?? null;
    }
}
/**
 * A reference already in the list that is the same one: the same DOI, or without a DOI the same title and
 * year, unless their first authors, volumes or first pages differ (two people's "Introduction" of one
 * year are two works, and so are one person's in two places). To ask about many, see `duplicateFinder`.
 */
export function findDuplicate(refs, r) {
    const doi = doiKey(r);
    if (doi)
        return refs.find((x) => doiKey(x) === doi) ?? null;
    const title = titleKey(r);
    return title ? new RefIndex(refs.filter((x) => x.year === r.year && titleKey(x) === title)).find(r) : null;
}
/** `findDuplicate` against one list, made quicker for asking about many references: true when a reference is already in `refs`. */
export function duplicateFinder(refs) {
    const index = new RefIndex(refs);
    return (r) => !!index.find(r);
}
/** Each reference's id mapped to that of the first in the list that is the same work (its own when none is). */
export function sameWorks(refs) {
    const index = new RefIndex(refs);
    return new Map(refs.map((r) => [r.id, index.find(r)?.id ?? r.id]));
}
/**
 * The references of `found` (an imported file) that are neither in `existing` nor earlier in
 * `found` (by the rules of findDuplicate), each with an id not used yet.
 */
export function newReferences(existing, found) {
    const index = new RefIndex(existing);
    const ids = new Set(existing.map((r) => r.id));
    const out = [];
    for (const raw of found) {
        const r = cleanRef(raw);
        if (index.find(r))
            continue;
        if (ids.has(r.id))
            r.id = newRefId(ids);
        index.add(r);
        ids.add(r.id);
        out.push(r);
    }
    return out;
}
/** How alike two titles are, 0 to 1: the share of their letter pairs they have in common (a typing mistake changes few). */
function titleLikeness(a, b) {
    const pairs = (s) => {
        const x = s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
        return Array.from({ length: Math.max(0, x.length - 1) }, (_, i) => x.slice(i, i + 2));
    };
    const p = pairs(a), q = pairs(b);
    if (!p.length || !q.length)
        return 0;
    const left = new Map();
    for (const x of p)
        left.set(x, (left.get(x) ?? 0) + 1);
    let both = 0;
    for (const x of q) {
        const n = left.get(x) ?? 0;
        if (n) {
            both++;
            left.set(x, n - 1);
        }
    }
    return (2 * both) / (p.length + q.length);
}
/**
 * Whether two references kept under one id are one work. Two documents can use one id for different
 * works, and joining those loses one, which is worse than listing one twice: so never with different DOIs,
 * first authors or no title. The same title is enough otherwise (from another document, the same year and place too).
 * In two versions of one document (`versions`) the title may have been corrected: then it must be
 * much alike, with the same first author, year and pages and nothing else that says otherwise.
 */
function sameUnderId(a, b, versions) {
    const differ = (x, y) => !!x.trim() && !!y.trim() && x.trim().toLowerCase() !== y.trim().toLowerCase();
    const x = firstAuthor(a), y = firstAuthor(b);
    if (!a.title.trim() || !b.title.trim() || differ(doiKey(a), doiKey(b)) || otherPerson(x, y))
        return false;
    if (titleKey(a) === titleKey(b))
        return versions || (!differ(a.year, b.year) && !otherPlace(a, b));
    const page = (r) => r.pages.replace(/\s+/g, '').replace(/[-\u2013\u2014]+/g, '-').toLowerCase();
    const digits = (r) => (r.title.match(/\d+/g) ?? []).join(' ');
    return versions && a.type === b.type && !!x.length && !!y.length
        && !!a.year.trim() && a.year.trim() === b.year.trim() && !!page(a) && page(a) === page(b)
        && !differ(a.journal, b.journal) && !differ(a.volume, b.volume)
        && digits(a) === digits(b) && titleLikeness(a.title, b.title) >= 0.5;
}
/**
 * Two lists of references as one: `base`, then those only `other` has (with a new id when theirs is
 * taken). Matched by their details, never by id alone (the same DOI, `sameUnderId`, then findDuplicate). `versions`:
 * the lists are two versions of one document. Gives `other`'s ids mapped to the result's.
 */
export function joinReferences(base, other, versions = false) {
    const refs = [...base];
    const map = new Map();
    const byId = new Map(base.map((r) => [r.id, r]));
    const ids = new Set(byId.keys());
    const index = new RefIndex(base);
    for (const r of other) {
        // (one with its DOI before the one with its id, whose DOI may be missing; of those with its DOI,
        // the one with its id: a list with one work twice keeps each citation's own)
        const kept = byId.get(r.id), doi = doiKey(r);
        const same = kept && (doi && doiKey(kept) === doi || !index.byDoi(r) && sameUnderId(kept, r, versions)) ? kept : index.find(r);
        if (same) {
            map.set(r.id, same.id);
            continue;
        }
        const ref = ids.has(r.id) ? { ...r, id: newRefId(ids) } : r;
        refs.push(ref);
        byId.set(ref.id, ref);
        ids.add(ref.id);
        index.add(ref);
        map.set(r.id, ref.id);
    }
    return { refs, map };
}
/** What a reference manager said of each item a citation cites (its page, prefix…), kept by reference id, by the ids `map` gives (of two that are one work now, the first's). */
export function itemsById(live, map) {
    return live.items ? { items: Object.fromEntries(Object.entries(live.items).reverse().map(([k, v]) => [map.get(k) ?? k, v])) } : {};
}
/** Citations and bibliographies (`objects`) naming their references by the ids `map` gives. */
export function withRefIds(objects, map) {
    if (![...map].some(([a, b]) => a !== b))
        return objects;
    const id = (x) => map.get(x) ?? x;
    const ids = (s) => s.split(' ').map(id).join(' ');
    const out = { ...objects };
    for (const [k, o] of Object.entries(objects)) {
        if (!o.refs && !o.live)
            continue;
        out[Number(k)] = {
            ...o,
            // (two entries for one work here are one now: cited once)
            ...(o.refs ? { refs: [...new Set(o.refs.map(id))] } : {}),
            ...(o.live ? { live: { ...o.live, ...(o.live.for !== undefined ? { for: ids(o.live.for) } : {}), ...(o.live.all !== undefined ? { all: ids(o.live.all) } : {}), ...itemsById(o.live, map) } } : {}),
        };
    }
    return out;
}
/**
 * What was copied in another document, its citations naming the references as this one (whose list
 * is `here`) has them: the same paper by its details, not whatever paper has the same id here. One
 * this document lacks keeps its id, or gets a new one when that is taken, and so does one cited
 * there but no longer in that document's list.
 */
export function refsAsHere(own, here) {
    const list = here ?? [];
    const { map, refs } = joinReferences(list, own.references ?? []);
    const taken = new Set([...refs.map((r) => r.id), ...map.keys()]);
    for (const o of Object.values(own.objects))
        for (const id of o.refs ?? []) {
            if (map.has(id) || !list.some((r) => r.id === id))
                continue;
            const free = newRefId(taken);
            taken.add(free);
            map.set(id, free);
        }
    // (each once, when that document's list has one work twice)
    const brought = new Map();
    for (const r of own.references ?? []) {
        const id = map.get(r.id) ?? r.id;
        if (!brought.has(id))
            brought.set(id, { ...r, id });
    }
    return { ...own, objects: withRefIds(own.objects, map), ...(own.references ? { references: [...brought.values()] } : {}) };
}
const arr = (v) => (Array.isArray(v) ? v : []);
const str = (v) => (typeof v === 'string' || typeof v === 'number' ? String(v) : '');
/** Text without the HTML tags and entities Crossref titles can carry (<i>, <sub>, &amp;). */
function stripTags(text) {
    // again until none is left, so a tag cut in two by another (<<i>i>) goes too
    let bare = text;
    for (let was = ''; was !== bare;) {
        was = bare;
        bare = bare.replace(/<[^<>]*>/g, '');
    }
    return bare
        // (a number with no character, past the last one Unicode has, U+10FFFF, NUL or a surrogate half, is left as written)
        .replace(/&#x([0-9a-f]+);/gi, (m, h) => charOfNumber(parseInt(h, 16)) ?? m)
        .replace(/&#(\d+);/g, (m, d) => charOfNumber(Number(d)) ?? m)
        .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
        .replace(/\s+/g, ' ').trim();
}
/**
 * A reference from Crossref's record of a DOI (the "message" of /works/<doi>). The journal is
 * its abbreviation (short-container-title) when Crossref has one, else its full name.
 */
export function fromCrossref(m) {
    const ctype = str(m.type);
    const type = { 'journal-article': 'article', book: 'book', monograph: 'book', 'edited-book': 'book', 'book-chapter': 'chapter', dissertation: 'thesis', 'posted-content': 'misc' }[ctype] ?? 'misc';
    const authors = [];
    for (const a of arr(m.author)) {
        if (a && str(a.family))
            authors.push(`${str(a.family)}, ${str(a.given)}`.trim().replace(/,$/, ''));
        else if (a && str(a.name))
            authors.push(str(a.name));
    }
    const dated = [m['published-print'], m['published-online'], m.issued].find((d) => d && typeof d === 'object' && arr(d['date-parts']).length);
    const first = arr(arr(dated?.['date-parts'])[0])[0];
    const short = arr(m['short-container-title']).map(str).filter(Boolean);
    const full = arr(m['container-title']).map(str).filter(Boolean);
    return cleanRef({
        type, authors,
        title: stripTags(str(arr(m.title)[0])),
        journal: stripTags(short[0] ?? full[0] ?? ''),
        year: first ? str(first) : '',
        volume: str(m.volume), issue: str(m.issue), pages: str(m.page),
        doi: str(m.DOI),
        publisher: type === 'book' || type === 'chapter' ? str(m.publisher) : '',
    });
}
/**
 * Look a DOI up on Crossref (needs the internet). Crossref allows pages to ask it directly.
 * Throws a ReferenceError saying in plain words what went wrong.
 */
export async function fetchDoi(text, fetchFn = fetch, timeoutMs = 15000) {
    const doi = normaliseDoi(text);
    if (!/^10\.\d{4,9}\/\S+$/.test(doi))
        throw new ReferenceError(`"${doi}" is not a valid DOI format (DOIs start with 10.…/, such as 10.1000/xyz123).`);
    const url = CROSSREF_URL + encodeURIComponent(doi).replace(/%2F/gi, '/').replace(/%3A/gi, ':').replace(/%3B/gi, ';');
    const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = ctl ? setTimeout(() => ctl.abort(), timeoutMs) : null;
    let res;
    try {
        res = await fetchFn(url, { signal: ctl?.signal, headers: { Accept: 'application/json' } });
    }
    catch {
        throw new ReferenceError('Could not connect to Crossref. Are you online? You can also enter the reference manually.');
    }
    finally {
        if (timer)
            clearTimeout(timer);
    }
    if (res.status === 404)
        throw new ReferenceError(`Crossref has no record of the DOI ${doi}. Check it, or enter the reference manually.`);
    if (!res.ok)
        throw new ReferenceError(`Crossref could not be reached (error ${res.status}). Try again later, or enter the reference manually.`);
    let data;
    try {
        data = (await res.json());
    }
    catch {
        throw new ReferenceError('Crossref sent an answer that could not be read.');
    }
    const m = data?.message;
    if (!m || typeof m !== 'object')
        throw new ReferenceError('Crossref sent an answer that could not be read.');
    return fromCrossref(m);
}
// ---------------------------------------------------------------- BibTeX and RIS
const LATEX_ACCENTS = {
    "'": '́', '`': '̀', '^': '̂', '"': '̈', '~': '̃', c: '̧', v: '̌', '=': '̄',
    '.': '̇', u: '̆', H: '̋', k: '̨', r: '̊',
};
const LATEX_LETTERS = { o: 'ø', O: 'Ø', ss: 'ß', ae: 'æ', AE: 'Æ', l: 'ł', L: 'Ł', aa: 'å', AA: 'Å', i: 'ı' };
/** BibTeX's LaTeX as plain text: {\"o} → ö, {\ss} → ß, -- → –, $_2$ → 2, other commands and braces dropped. */
export function delatex(text) {
    let t = text.replace(/\\textendash\b\s?|--/g, '–').replace(/\\textemdash\b\s?/g, '—');
    const accent = (_m, mark, a, b) => {
        const letter = (a ?? b ?? '') === '\\i' ? 'i' : (a ?? b ?? '');
        return (letter + (LATEX_ACCENTS[mark] ?? '')).normalize('NFC');
    };
    // a sign's mark may touch its letter (\'e); a letter's mark (\u, \v, \c, \H, \k, \r) needs a
    // brace or a space, as in LaTeX, or it is the start of a command's name (\url, \ce, \rm)
    t = t.replace(/\\(['`^"~=.])\s*(?:\{\s*(\\i|[A-Za-z])\s*\}|(\\i|[A-Za-z]))/g, accent);
    t = t.replace(/\\([uvcHkr])(?:\s*\{\s*(\\i|[A-Za-z])\s*\}|\s+(\\i|[A-Za-z]))/g, accent);
    t = t.replace(/\{?\\(ss|ae|AE|aa|AA|o|O|l|L)\}?(?![A-Za-z])/g, (_m, k) => LATEX_LETTERS[k]);
    t = t.replace(/\\&/g, '&').replace(/\$_\{?(\d+)\}?\$/g, '$1').replace(/\\[a-zA-Z]+\s*/g, '');
    return t.replace(/[{}]/g, '').replace(/\s+/g, ' ').trim();
}
/** The fields of one BibTeX entry's body ("key, author = {…}, year = 2010"), names in lower case. */
function bibtexFields(body) {
    const fields = {};
    let i = body.indexOf(',');
    i = i < 0 ? 0 : i + 1;
    const n = body.length;
    const name = /\s*([A-Za-z][\w-]*)\s*=\s*/y;
    while (i < n) {
        name.lastIndex = i;
        const m = name.exec(body);
        if (!m)
            break;
        const key = m[1].toLowerCase();
        i = name.lastIndex;
        let value;
        if (body[i] === '{') {
            let depth = 1, j = i + 1;
            while (j < n && depth) {
                if (body[j] === '{')
                    depth++;
                else if (body[j] === '}')
                    depth--;
                j++;
            }
            value = body.slice(i + 1, j - 1);
            i = j;
        }
        else if (body[i] === '"') {
            let j = i + 1;
            while (j < n && !(body[j] === '"' && body[j - 1] !== '\\'))
                j++;
            value = body.slice(i + 1, j);
            i = j + 1;
        }
        else {
            let j = i;
            while (j < n && body[j] !== ',' && body[j] !== '\n')
                j++;
            value = body.slice(i, j).trim();
            i = j;
        }
        fields[key] = value.replace(/\s+/g, ' ').trim();
        const comma = body.indexOf(',', i);
        if (comma < 0)
            break;
        i = comma + 1;
    }
    return fields;
}
/** "Gregory R. Fulmer" → "Fulmer, Gregory R." (a name with a comma, or of one word, is kept). */
function flipName(name) {
    const n = name.trim();
    if (n.includes(',') || !n.includes(' '))
        return n;
    const k = n.lastIndexOf(' ');
    return `${n.slice(k + 1)}, ${n.slice(0, k)}`;
}
/** References from a BibTeX file (exported from Zotero, EndNote, Mendeley or a journal). */
export function parseBibtex(text) {
    const refs = [];
    const start = /@(\w+)\s*\{/g;
    let m;
    while ((m = start.exec(text))) {
        const kind = m[1].toLowerCase();
        if (kind === 'comment' || kind === 'string' || kind === 'preamble')
            continue;
        let i = start.lastIndex, depth = 1;
        const from = i;
        while (i < text.length && depth) {
            if (text[i] === '{')
                depth++;
            else if (text[i] === '}')
                depth--;
            i++;
        }
        const body = text.slice(from, depth ? i : i - 1);
        start.lastIndex = i;
        const e = bibtexFields(body);
        const type = { article: 'article', book: 'book', inbook: 'chapter', incollection: 'chapter', phdthesis: 'thesis', mastersthesis: 'thesis', thesis: 'thesis', online: 'web', misc: 'misc' }[kind] ?? 'misc';
        const authors = (e.author ?? '').split(/\s+and\s+/).filter((a) => a.trim()).map((a) => flipName(delatex(a)));
        refs.push(cleanRef({
            type, authors, title: delatex(e.title ?? ''),
            journal: delatex(e.journal || e.journaltitle || e.booktitle || ''),
            year: e.year || (e.date ?? '').slice(0, 4),
            volume: e.volume ?? '', issue: e.number ?? '', pages: delatex(e.pages ?? ''), doi: e.doi ?? '', url: e.url ?? '',
            publisher: delatex(e.publisher || e.school || e.institution || ''), note: delatex(e.note ?? ''),
        }));
    }
    return refs;
}
function risRef({ tags: e, AU }) {
    const type = { JOUR: 'article', JFULL: 'article', EJOUR: 'article', BOOK: 'book', CHAP: 'chapter', THES: 'thesis', ELEC: 'web' }[e.TY] ?? 'misc';
    // (an end page alone is the page: no dash with nothing before it)
    const pages = e.SP && e.EP ? `${e.SP}–${e.EP}` : e.SP || e.EP || '';
    return cleanRef({
        type, authors: AU, title: e.TI || e.T1 || '',
        journal: e.J2 || e.JO || e.JA || e.T2 || e.JF || '',
        year: (e.PY || e.Y1 || e.DA || '').slice(0, 4), volume: e.VL ?? '', issue: e.IS ?? '', pages,
        doi: e.DO ?? '', url: e.UR ?? '', publisher: e.PB ?? '', note: e.N1 ?? '',
    });
}
/** References from a RIS file (EndNote, Zotero, a publisher's "Export citation"). */
export function parseRis(text) {
    const refs = [];
    let cur = null;
    for (const raw of text.split(/\r\n?|\n/)) {
        const m = /^([A-Z][A-Z0-9])  -\s?(.*)$/.exec(raw.trimEnd());
        if (!m)
            continue;
        const [, tag, v] = m;
        const value = v.trim();
        if (tag === 'TY') {
            // a record with no ER line before the next one: kept, not lost
            if (cur)
                refs.push(risRef(cur));
            cur = { tags: { TY: value }, AU: [] };
        }
        else if (!cur)
            continue;
        else if (tag === 'ER') {
            refs.push(risRef(cur));
            cur = null;
        }
        else if (tag === 'AU' || tag === 'A1')
            cur.AU.push(value);
        else if (!(tag in cur.tags))
            cur.tags[tag] = value;
    }
    if (cur)
        refs.push(risRef(cur));
    return refs;
}
/** BibTeX or RIS, whichever the text is. */
export function parseReferenceText(text) {
    const t = withoutBom(text);
    return /^TY  -/m.test(t) ? parseRis(t) : parseBibtex(t);
}
/** The format a text's citations and bibliography use. */
export const formatOf = (t) => citeFormat(t.citeStyle, t.citeOptions);
const asFormat = (style) => (typeof style === 'object' ? style : citeFormat(style ?? DEFAULT_STYLE));
/**
 * The ids of the fields in the text, in order, with those in a table's cells after the table and those in a footnote after its number.
 * `gone`: what the markup view leaves out (deleted text in No Markup), left out here with all it holds.
 */
export function fieldOrder(t, gone) {
    const out = [];
    const seen = new Set();
    const walk = (runs) => {
        for (const r of runs) {
            if (r.obj === undefined || gone?.(r))
                continue;
            for (let i = 0; i < r.text.length; i++)
                out.push(r.obj);
            if (seen.has(r.obj))
                continue;
            seen.add(r.obj);
            const o = t.objects[r.obj];
            if (o?.kind === 'table' && o.table)
                for (const row of o.table.rows)
                    for (const c of row)
                        walk(c.runs);
            // a footnote's or text box's citations where it sits
            if ((o?.kind === 'note' || o?.kind === 'textbox') && o.runs)
                walk(o.runs);
        }
    };
    walk(t.runs);
    return out;
}
/**
 * The number each cited reference gets: 1 for the first cited, and so on in order of first
 * citation (within one citation, in the order its references were chosen). References that
 * are not cited, and citations of references that were deleted, get none. Nor do those cited
 * only in text the markup view leaves out (`gone`), except while a reference manager's own text
 * is shown in that view: it counted every citation, so its numbers and the list must both.
 */
export function citationNumbers(t, gone) {
    const known = new Set((t.references ?? []).map((r) => r.id));
    const out = new Map();
    const managed = !!gone && fieldOrder(t, gone).some((id) => { const o = t.objects[id]; return o?.kind === 'cite' && !!o.refs?.length && o.live?.text !== undefined && o.live.all === undefined && o.live.for === o.refs.join(' '); });
    for (const id of fieldOrder(t, managed ? undefined : gone)) {
        const o = t.objects[id];
        if (o?.kind !== 'cite')
            continue;
        for (const r of o.refs ?? [])
            if (known.has(r) && !out.has(r))
                out.set(r, out.size + 1);
    }
    return out;
}
/** How many times each reference is cited. */
export function citeCounts(t) {
    const out = new Map();
    for (const id of fieldOrder(t)) {
        const o = t.objects[id];
        if (o?.kind !== 'cite')
            continue;
        for (const r of new Set(o.refs ?? []))
            out.set(r, (out.get(r) ?? 0) + 1);
    }
    return out;
}
/** Numbers as a citation shows them: in order, with three or more in a row as a range (1–3,5) unless `ranges` is off. */
export function compressNumbers(nums, ranges = true) {
    const ns = [...new Set(nums)].sort((a, b) => a - b);
    if (!ranges)
        return ns.join(',');
    const parts = [];
    for (let i = 0; i < ns.length;) {
        let j = i;
        while (j + 1 < ns.length && ns[j + 1] === ns[j] + 1)
            j++;
        if (j - i >= 2)
            parts.push(`${ns[i]}–${ns[j]}`);
        else
            for (let k = i; k <= j; k++)
                parts.push(String(ns[k]));
        i = j + 1;
    }
    return parts.join(',');
}
/**
 * What a citation shows: the numbers (1,3–5), in square brackets ([1,3–5]) or round ones
 * ((1,3–5)), as the style has it. Whether they are raised is the citation's own superscript
 * (citeSuper). References that were deleted are left out; a citation with none left shows [?].
 */
export function citeText(nums, style) {
    if (!nums.length)
        return '[?]';
    const f = asFormat(style);
    const s = compressNumbers(nums, f.ranges);
    return f.cite === 'super' ? s : f.cite === 'round' ? `(${s})` : `[${s}]`;
}
/** Whether a style's citations are superscript. */
export const citeSuper = (f) => f.cite === 'super' || f.cite === 'super-square';
/**
 * The text with every citation raised into superscript (`sup`) or put on the line, wherever it
 * is: the body, table cells, footnotes and endnotes, text boxes, and the headers and footers (the
 * document's and each section's). Gives the same object when no citation changes.
 */
export function withCitesRaised(t, sup) {
    let changed = false;
    const fix = (runs) => {
        let any = false;
        const out = runs.map((r) => {
            if (r.obj === undefined || t.objects[r.obj]?.kind !== 'cite' || !!r.sup === sup)
                return r;
            any = true;
            return { ...r, sup: sup || undefined, sub: undefined };
        });
        if (!any)
            return runs;
        changed = true;
        return out;
    };
    const runs = fix(t.runs);
    const objects = {};
    for (const [k, v] of Object.entries(t.objects)) {
        const o = v;
        if (o.kind === 'table' && o.table) {
            let any = false;
            const rows = o.table.rows.map((row) => row.map((c) => { const r = fix(c.runs); if (r === c.runs)
                return c; any = true; return { ...c, runs: r }; }));
            objects[Number(k)] = any ? { ...o, table: { ...o.table, rows } } : o;
        }
        else if ((o.kind === 'note' || o.kind === 'textbox') && o.runs) {
            const r = fix(o.runs);
            objects[Number(k)] = r === o.runs ? o : { ...o, runs: r };
        }
        else
            objects[Number(k)] = o;
    }
    const hfOf = (hf) => {
        if (!hf?.bodies)
            return hf;
        const bodies = {};
        let any = false;
        for (const [k, b] of Object.entries(hf.bodies)) {
            const r = b ? fix(b.runs) : undefined;
            bodies[k] = b && r !== b.runs ? { ...b, runs: r } : b;
            any ||= !!b && r !== b.runs;
        }
        return any ? { ...hf, bodies } : hf;
    };
    const hf = hfOf(t.hf);
    let paras = t.paras;
    if (paras?.some((p) => p?.section?.hf?.bodies)) {
        const next = paras.map((p) => {
            const h = p?.section?.hf;
            const nh = hfOf(h);
            return nh === h ? p : { ...p, section: { ...p.section, hf: nh } };
        });
        if (next.some((p, i) => p !== paras[i]))
            paras = next;
    }
    return changed ? { ...t, runs, objects, hf, ...(paras ? { paras } : {}) } : t;
}
/** A citation Zotero is putting in (its text set, no references yet). */
const managerPlaceholder = (o) => !o.refs?.length && o.live?.text !== undefined && o.live.for === '';
/** What every citation in the text shows, by its field's id (none for one the markup view leaves out, `gone`). */
export function citationTexts(t, gone) {
    const numbers = citationNumbers(t, gone);
    const inView = gone && new Set(fieldOrder(t, gone));
    const left = inView && new Set(fieldOrder(t).filter((id) => !inView.has(id)));
    const all = [...numbers.keys()].join(' ');
    const f = formatOf(t);
    const out = new Map();
    for (const [k, o] of Object.entries(t.objects)) {
        if (o.kind !== 'cite' || left?.has(Number(k)))
            continue;
        const refs = o.refs ?? [];
        // what Zotero (or a manager whose text was kept on open) showed, while the citation cites what it did then
        if (o.live?.text !== undefined && o.live.for === refs.join(' ') && (o.live.all === undefined || o.live.all === all)) {
            out.set(Number(k), o.live.text);
            continue;
        }
        const nums = refs.map((r) => numbers.get(r)).filter((n) => n !== undefined);
        out.set(Number(k), citeText(nums, f));
    }
    return out;
}
/** A reference's details as a manager's kept text shows them, and the library item it is linked to. */
// (with its type: a book and an article are written differently; outside review of #1287)
const shownKey = (r) => JSON.stringify([r.type, ...TEXT_FIELDS.map((k) => (r[k] ?? '').trim()), r.authors.map((a) => a.trim()), r.typed ?? null, r.live ? [r.live.app, r.live.id] : null]);
/**
 * The text with what a reference manager last showed (a citation's text, a bibliography's
 * entries) forgotten wherever it names a reference that `after` changes (another DOI, title,
 * authors or year, or its library link dropped): that text is of the old paper, so the document
 * (and the Word file saved from it) shows the reference as it is now. The fields' codes are kept.
 */
export function forgetShownText(t, after) {
    const before = new Map((t.references ?? []).map((r) => [r.id, shownKey(r)]));
    const gone = new Set(after.filter((r) => before.has(r.id) && before.get(r.id) !== shownKey(r)).map((r) => r.id));
    if (!gone.size)
        return t;
    const names = (f) => !!f && f.split(' ').some((id) => gone.has(id));
    let objects;
    for (const [k, o] of Object.entries(t.objects)) {
        const l = o.live;
        if (!l || !names(l.for) || (o.kind === 'cite' ? l.text === undefined : o.kind !== 'bib' || !l.entries))
            continue;
        const { text: _t, entries: _e, ...rest } = l;
        void _t;
        void _e;
        objects ??= { ...t.objects };
        objects[Number(k)] = { ...o, live: rest };
    }
    return objects ? { ...t, objects } : t;
}
/**
 * Copied figures and fields (`objects`, copied with the references `copied`) as they go into a
 * document whose references are `here`: a citation's or bibliography's text that a reference
 * manager showed is forgotten where the document has other details for the reference it names (the
 * reference was changed after the copy was made), as forgetShownText does for the document's own.
 */
export function shownTextFor(objects, copied, here) {
    return forgetShownText({ runs: [], objects, references: copied ?? [] }, here ?? []).objects;
}
/** Citations (by field id) that cite a reference no longer in the list. */
export function brokenCitations(t) {
    const known = new Set((t.references ?? []).map((r) => r.id));
    const used = new Set(fieldOrder(t));
    return Object.entries(t.objects)
        .filter(([k, o]) => o.kind === 'cite' && used.has(Number(k)) && !managerPlaceholder(o) && (!o.refs?.length || o.refs.some((r) => !known.has(r))))
        .map(([k]) => Number(k));
}
/** A warning for citations of deleted references (never an error: they show [?] and are left out). */
export function citationWarning(t) {
    const n = brokenCitations(t).length;
    if (!n)
        return null;
    return `${n === 1 ? 'One citation points' : `${n} citations point`} to a deleted reference: ${n === 1 ? 'it is' : 'they are'} skipped in the numbering, and a citation with no references left shows [?]. Undo the deletion or cite again with References ▸ Insert Citation.`;
}
/** An entry's number as the style shows it. */
export function bibLabel(n, style) {
    const l = asFormat(style).label;
    return l === '(n)' ? `(${n})` : l === '[n]' ? `[${n}]` : l === 'n.' ? `${n}.` : String(n);
}
/**
 * The references cited, in citation order, each as the style prints it; or, while Zotero's
 * bibliography (or a manager's bibliography kept as Word had it) is up to date (the same
 * references cited, in the same order), its own entries.
 */
export function bibliography(t, gone) {
    const style = formatOf(t);
    const numbers = citationNumbers(t, gone);
    const byId = new Map((t.references ?? []).map((r) => [r.id, r]));
    const cited = [...numbers.keys()];
    const zotero = Object.values(t.objects).find((o) => o.kind === 'bib' && o.live?.entries && o.live.for === cited.join(' '))?.live?.entries;
    if (zotero)
        return zotero.map((e, i) => ({ n: i + 1, ref: byId.get(cited[i]) ?? byId.get(cited[0]) ?? blankRef(), label: e.label, pieces: e.pieces, typed: false }));
    return [...numbers.entries()].sort((a, b) => a[1] - b[1]).map(([id, n]) => {
        const ref = byId.get(id);
        const typed = ref.typed !== undefined;
        return { n, ref, label: bibLabel(n, style), pieces: typed ? [{ text: ref.typed }] : formatReference(ref, style), typed };
    });
}
/** An entry's plain text. */
export const piecesText = (ps) => ps.map((p) => p.text).join('');
/** "Fulmer, Gregory R." → family Fulmer, given Gregory R.; "Smith, Jr., John" → suffix Jr.; a name without a comma is a group's, printed as it is. */
function parseName(a) {
    const parts = a.split(',').map((s) => s.trim());
    if (parts.length < 2)
        return { family: a.trim(), given: '', suffix: '', literal: true };
    if (parts.length >= 3)
        return { family: parts[0], suffix: parts[1], given: parts.slice(2).join(' '), literal: false };
    return { family: parts[0], given: parts[1], suffix: '', literal: false };
}
/** Given names as initials: "Gregory R." → "G. R.", "Jean-Pierre" → "J.-P.", "A.J.M." → "A. J. M.". */
export function initials(given) {
    const out = [];
    for (const tok of given.split(/\s+/).filter(Boolean)) {
        // particles (van, de, von) are kept as they are
        if (/^(van|von|de|der|den|la|le|da|di|du|del|dos|das)$/.test(tok)) {
            out.push(tok);
            continue;
        }
        out.push(tok.split('-').filter(Boolean).map((part) => {
            const dotted = part.split('.').filter(Boolean);
            if (dotted.length > 1)
                return dotted.map((l) => `${[...l][0].toUpperCase()}.`).join(' ');
            return `${[...part][0].toUpperCase()}.`;
        }).join('-'));
    }
    return out.join(' ');
}
/** "Fulmer, G. R." or "G. R. Fulmer", with initials as the style writes them. */
function nameAs(a, f) {
    const n = parseName(a);
    if (n.literal)
        return n.family;
    let ini = initials(n.given);
    if (f.initials === 'G.R.')
        ini = ini.replace(/\.\s+(?=\p{Lu})/gu, '.');
    else if (f.initials === 'GR')
        ini = ini.replace(/\./g, '').replace(after(/\s+(?=\p{Lu})/gu, /\p{Lu}/u), '');
    if (f.familyFirst)
        return [n.family, ini, n.suffix].filter(Boolean).join(f.initials === 'GR' ? ' ' : ', ');
    return [ini, n.family, n.suffix].filter(Boolean).join(' ');
}
/** The authors as the style lists them: separated by "; " or ", ", "and" or "&" before the last, or the first few and "et al.". */
export function authorList(authors, style) {
    const f = asFormat(style);
    const names = authors.map((a) => nameAs(a, f));
    if (!names.length)
        return '';
    if (f.etAlOver > 0 && names.length > f.etAlOver) {
        const shown = names.slice(0, Math.max(1, Math.min(f.etAlShow, f.etAlOver)));
        return shown.join(f.authorSep) + (f.authorSep === '; ' ? '; ' : shown.length > 1 ? ', ' : ' ') + 'et al.';
    }
    if (names.length === 1 || f.lastAuthor === 'none')
        return names.join(f.authorSep);
    return `${names.slice(0, -1).join(f.authorSep)} ${f.lastAuthor} ${names[names.length - 1]}`;
}
const noStop = (s) => s.trim().replace(/[.\s]+$/, '');
/** Pieces joined, the text made to end with one full stop. */
function finish(ps) {
    const out = ps.filter((p) => p.text);
    if (!out.length)
        return out;
    const last = out[out.length - 1];
    // a full stop, unless it already ends with one or with a link (which a stop would seem part of)
    if (!/[.?!]$/.test(last.text.trim()) && !/https?:\/\/\S+$/.test(last.text.trim()))
        out.push({ text: '.' });
    return out;
}
/** The DOI as the style writes it. */
const doiAs = (doi, f) => (f.doiForm === 'https://doi.org/' ? `https://doi.org/${doi}` : f.doiForm + doi);
/**
 * A reference as a journal style prints it. Every style is built from the same pieces (see
 * CiteFormat), so any of its details can be changed. ACS, for example (The ACS Guide to
 * Scholarly Communication, 2020, "References"):
 *   Fulmer, G. R.; Miller, A. J. M. NMR Chemical Shifts… Organometallics 2010, 29, 2176–2179.
 * and Angewandte (Wiley, Notes for Authors): G. R. Fulmer, A. J. M. Miller, Organometallics 2010, 29, 2176–2179.
 * Books: Author. Title (italic); Publisher, Year (or ", Publisher, Year"). Chapters: Author.
 * Chapter. In Book (italic); Publisher, Year; pp pages. Theses: Author. Title. Ph.D. Thesis,
 * University, Year. An article without pages (just published online), or with an article
 * number the style leaves out, gives its DOI instead.
 */
export function formatReference(r, style) {
    const f = asFormat(style);
    const dot = f.afterAuthors === '. ';
    const sep = dot ? '. ' : ', ';
    const out = [];
    /** Add text, never two separators running into each other (", , "). */
    const put = (text, look = {}) => {
        if (!text)
            return;
        const last = out[out.length - 1];
        if (last && /[,;]\s*$/.test(last.text) && /^[,;]\s/.test(text))
            text = text.slice(2);
        if (text)
            out.push({ text, ...look });
    };
    const who = authorList(r.authors, f);
    if (who)
        put(who + (dot ? (who.endsWith('.') ? ' ' : '. ') : ', '));
    const title = noStop(r.title);
    const pub = [r.publisher, r.year].filter(Boolean).join(', ');
    const pubText = !pub ? '' : f.yearAt === 'end' ? ` (${pub})` : dot ? `; ${pub}` : `, ${pub}`;
    switch (r.type) {
        case 'book':
            if (title)
                put(title, { italic: true });
            put(pubText);
            break;
        case 'chapter':
            if (f.title && title)
                put(title + sep);
            if (r.journal) {
                put(dot ? 'In ' : 'in ');
                put(noStop(r.journal), { italic: true });
            }
            put(pubText);
            if (r.pages)
                put(dot ? `; pp ${r.pages}` : `, pp. ${r.pages}`);
            break;
        case 'thesis':
            if (f.title && title)
                put(title + sep);
            put([f.thesisWord, r.publisher, f.thesisYearBrackets ? '' : r.year].filter(Boolean).join(', ') + (f.thesisYearBrackets && r.year ? ` (${r.year})` : ''));
            break;
        case 'web':
            if (title)
                put(title);
            if (r.url)
                put(`${title ? sep : ''}${r.url}`);
            break;
        default: {
            if (f.title && title)
                put(f.titleQuotes ? `“${title}${f.afterTitle.trim()}” ` : title + f.afterTitle);
            if (r.journal)
                put(r.journal.trim(), f.journalItalic ? { italic: true } : {});
            else if (!f.title && title)
                put(title);
            const head = !!(r.journal || title);
            let pages = r.pages;
            const articleNo = !!pages && !pages.includes('–');
            if (articleNo && !f.articleNumber)
                pages = '';
            if (pages && f.firstPageOnly)
                pages = pages.split('–')[0];
            const year = (before) => { if (r.year) {
                put(before);
                put(r.year, f.yearBold ? { bold: true } : {});
            } };
            const volume = (before) => {
                if (!r.volume)
                    return;
                put(before);
                put(r.volume, f.volume === 'italic' ? { italic: true } : f.volume === 'bold' ? { bold: true } : {});
                if (f.issue && r.issue)
                    put(` (${r.issue})`);
            };
            const after = (head ? (f.journalComma ? ', ' : ' ') : '');
            if (f.yearAt === 'journal') {
                year(after);
                volume(', ');
                if (pages)
                    put(`, ${pages}`);
            }
            else if (f.yearAt === 'volume') {
                volume(after);
                year(r.volume ? ' (' : after);
                if (r.year && r.volume)
                    put(')');
                if (pages)
                    put(`${r.volume || r.year ? ' ' : ''}${pages}`);
            }
            else {
                volume(after);
                if (pages)
                    put(`, ${pages}`);
                year(' (');
                if (r.year)
                    put(')');
            }
            if (r.doi && (f.doi === 'always' || (f.doi === 'no-pages' && !pages)))
                put(`${r.journal || r.year || r.volume ? f.doiSep : ''}${doiAs(r.doi, f)}`);
        }
    }
    return finishNote(trimComma(out), r);
}
/** Without a ", " left at the end (an entry with authors and nothing else). */
function trimComma(ps) {
    const out = ps.filter((p) => p.text);
    const last = out[out.length - 1];
    if (last && /,\s*$/.test(last.text))
        out[out.length - 1] = { ...last, text: last.text.replace(/,\s*$/, '') };
    return out;
}
/** The entry with its full stop, and any note after it. */
function finishNote(ps, r) {
    const out = finish(ps.map((p) => ({ ...p, text: p.text })).filter((p) => p.text).map((p, i, all) => (i === all.length - 1 ? { ...p, text: p.text.trimEnd() } : p)));
    const note = r.note.trim();
    if (note)
        out.push(...finish([{ text: (out.length ? ' ' : '') + note }]));
    return out;
}
