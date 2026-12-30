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

import { trimEndChars } from '../text/space-runs';
import { parseNoDoctype } from '../io/xml';
import { authorShown, cleanRef, findDuplicate, groupAuthor, groupLike, groupName, namedAuthors, nameParts, newRefId, personAuthor, untagged, surname, type RefType, type Reference } from './references';
import { doiOf } from '../links';

export type CiteManager = 'zotero' | 'mendeley' | 'mendeley-cite' | 'endnote';

/** Each manager as named in menus. */
export const MANAGERS: Record<CiteManager, string> = {
  zotero: 'Zotero',
  mendeley: 'Mendeley Desktop (Word plugin)',
  'mendeley-cite': 'Mendeley Cite (Word add-in)',
  endnote: 'EndNote',
};

export type Json = Record<string, unknown>;

/** A reference's place in a manager's library: the manager's item id and what it said of the item. */
export interface RefLink {
  app: CiteManager;
  /** The manager's id of the item (Zotero's and Mendeley's citation item id, EndNote's record number). */
  id: string;
  /** Zotero's and Mendeley's item addresses (their library's URIs). */
  uris?: string[];
  /** The item as the manager gave it (CSL-JSON itemData, or EndNote's record XML). */
  item?: Json;
  record?: string;
  /** EndNote's library id (foreign-keys db-id). */
  db?: string;
}

/** A citation's own details from its manager: its id, and each item's page, prefix and suffix. */
export interface CiteLive {
  app: CiteManager;
  /** The citation's id (Zotero's and Mendeley's citationID). */
  id?: string;
  /** Per reference id: what the citation said of that item besides the item (locator, label, prefix, suffix…). */
  items?: Record<string, Json>;
  /**
   * Citing live through Zotero (zotero-live.ts): the field's code and text as Zotero last set
   * them, kept while the citation cites what it did then (`for`, its reference ids joined by
   * spaces). Changed here, the citation is worked out here again until Zotero refreshes it.
   */
  code?: string;
  text?: string;
  for?: string;
  /**
   * The citation's text kept as its manager showed it in Word (chosen on open): valid while the
   * document cites what it did then (every reference id cited, in order, joined by spaces).
   */
  all?: string;
}

/**
 * A bibliography Zotero keeps (citing live through it): its field's code, and its entries while
 * they are up to date (`for`: the references cited, in order). A reference manager's bibliography
 * kept as Word had it (chosen on open) has entries and `for` only.
 */
export interface BibLive {
  code?: string;
  entries?: { label: string; pieces: { text: string; italic?: boolean; bold?: boolean; underline?: boolean; smallCaps?: boolean; sup?: boolean; sub?: boolean; link?: string }[] }[];
  for?: string;
}

/** A citation read from a field: the references it cites (each with its link) and those details. */
export interface ManagerCite {
  app: CiteManager;
  id?: string;
  items: { ref: Reference; extra: Json }[];
  /** Zotero's field code as it is (ITEM CSL_CITATION {...}) and the text it showed (plainCitation). */
  code?: string;
  shown?: string;
}

const SCHEMA = 'https://github.com/citation-style-language/schema/raw/master/csl-citation.json';

// ---------------------------------------------------------------- base64 (UTF-8)

export function fromBase64(b64: string): string {
  const bin = atob(b64.replace(/\s+/g, ''));
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  // EndNote writes its data as UTF-8 (UTF-16 with a byte order mark in some versions)
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes.subarray(2));
  return new TextDecoder().decode(bytes);
}

export function toBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

// ---------------------------------------------------------------- CSL-JSON

const CSL_TYPES: Record<string, RefType> = {
  'article-journal': 'article', article: 'article', 'article-magazine': 'article', 'article-newspaper': 'article', 'paper-conference': 'article',
  book: 'book', chapter: 'chapter', thesis: 'thesis', webpage: 'web', 'post-weblog': 'web',
};
const TO_CSL: Record<RefType, string> = { article: 'article-journal', book: 'book', chapter: 'chapter', thesis: 'thesis', web: 'webpage', misc: 'document' };

const str = (v: unknown): string => (typeof v === 'string' || typeof v === 'number' ? String(v) : '');

/** The authors in CSL-JSON itemData ("Smith, Jr., John" with a suffix, which files saved before it was read are without). */
function cslAuthors(item: Json, suffixes = true): string[] {
  const authors: string[] = [];
  for (const a of Array.isArray(item.author) ? (item.author as Json[]) : []) {
    if (!a || typeof a !== 'object') continue;
    const family = [str(a['non-dropping-particle']), str(a.family)].filter(Boolean).join(' ');
    if (family && !(suffixes && str(a.suffix))) authors.push(personAuthor(family, str(a.given)));
    else if (family) authors.push(`${family}, ${str(a.suffix)}, ${str(a.given)}`.trim().replace(/,$/, ''));
    else if (str(a.literal)) authors.push(groupAuthor(str(a.literal)));
  }
  return authors;
}

/** A title, journal and publisher as their manager has them, tags and all. */
type Marked = Pick<Reference, 'title' | 'journal' | 'publisher'>;
const cslMarked = (item: Json): Marked => ({
  title: str(item.title),
  journal: str(item['container-title-short']) || str(item.journalAbbreviation) || str(item['container-title']),
  // (a thesis's university can be its authority)
  publisher: untagged(str(item.publisher)) ? str(item.publisher) : (CSL_TYPES[str(item.type)] === 'thesis' ? str(item.authority) : ''),
});

/**
 * A reference's texts without their tags, where its manager's (`had`) have some: a file saved when they were not taken out
 * keeps them. Where the manager's have none, tags in a text were typed here, and are a change.
 */
function withoutKeptTags(r: Reference, had: Marked): Reference {
  // (spaces at its ends or two together are no tags, nor is a character's code, as &amp;, in a text that was changed here)
  const plain = (s: string) => untagged(s) === s.replace(/\s+/g, ' ').trim();
  const bare = (k: keyof Marked) => (plain(had[k]) || (r[k] !== had[k] && plain(had[k].replace(/&(?:amp|quot|apos|nbsp);/g, ' '))) ? r[k] : untagged(r[k]));
  return { ...r, title: bare('title'), journal: bare('journal'), publisher: bare('publisher') };
}

/** A reference from CSL-JSON itemData (the journal's abbreviation when it has one). */
export function refFromCsl(item: Json, id = newRefId()): Reference {
  const had = cslMarked(item);
  const authors = cslAuthors(item);
  const issued = item.issued as Json | undefined;
  const parts = Array.isArray(issued?.['date-parts']) ? (issued!['date-parts'] as unknown[][])[0] : undefined;
  const year = str(parts?.[0]) || (/\b(\d{4})\b/.exec(str(issued?.raw) || str(issued?.literal))?.[1] ?? '');
  const type = CSL_TYPES[str(item.type)] ?? 'misc';
  return cleanRef({
    id, type, authors,
    title: untagged(had.title),
    journal: untagged(had.journal),
    year, volume: str(item.volume), issue: str(item.issue), pages: str(item.page),
    doi: str(item.DOI), url: str(item.URL), publisher: untagged(had.publisher),
    note: str(item.note),
  });
}

/** Whether a reference has any detail (a title, authors, a year…), not only its type and its manager's link. */
export function hasDetails({ id: _i, type: _t, live: _l, ...said }: Reference): boolean {
  return Object.values(said).some((v) => (Array.isArray(v) ? v.length > 0 : !!v));
}

/** A family and given name, and a suffix, for CSL ("Fulmer, Gregory R." → family Fulmer, given Gregory R.). */
function cslName(a: string): Json {
  const n = nameParts(a);
  return n.literal ? { literal: n.family } : { family: n.family, given: n.given, ...(n.suffix ? { suffix: n.suffix } : {}) };
}

/** What a manager's last author can say for the authors left out. */
const LEFT_OUT = /^(?:et\.? al\.?|(?:and )?others)$/i;

/** The "et al." (or "others") its manager has as a last author, where the names here end with one too: not a name, and still part of the list. (One typed here is not sent.) */
function restOf(authors: string[], had: unknown): Json[] {
  const last = Array.isArray(had) ? (had[had.length - 1] as Json | null | undefined) : null;
  return namedAuthors(authors).more && last && LEFT_OUT.test([str(last.given).trim(), str(last.family).trim(), str(last.literal).trim()].filter(Boolean).join(' ')) ? [last] : [];
}

/**
 * A reference as edited here from `was`. A group whose braces were taken off is a person now: the authors go into
 * its manager's item, or the name would be taken for one a file saved before braces were read holds without them
 * (cslFromRef). One with no comma has nothing to part it into a person's names, and stays the group. EndNote's record is read against the names as they are (endNoteRecord).
 */
export function withPeople(was: Reference, now: Reference): Reference {
  if (!now.live?.item || now.live.app === 'endnote') return now;
  if (!was.authors.some((a) => groupName(a)?.includes(',') && !now.authors.includes(a) && now.authors.includes(authorShown(a)))) return now;
  // (the others as the manager has them, with what is not kept here, such as a particle)
  // (a name with no comma of its own may be kept here as it shows, by a file saved before it was read with braces or a comma after it)
  const had = (Array.isArray(now.live.item.author) ? (now.live.item.author as Json[]) : []).map((item) => {
    const name = cslAuthors({ author: [item] })[0] ?? '', shown = authorShown(name);
    return { item, name, shown: shown.includes(',') ? name : shown };
  });
  // (two can show the same, a group van Lee and a person with that particle: the first of a name is the first that had it before, and so on)
  const { named } = namedAuthors(now.authors), before = namedAuthors(was.authors).named;
  const aligned = before.length === had.length && had.every((h, i) => h.name === before[i] || h.shown === before[i]);
  const taken = new Set<(typeof had)[number]>();
  /** Takes the first not taken yet of those listed under a name. */
  const from = (names: (h: (typeof had)[number], i: number) => string) => {
    const lists = new Map<string, typeof had>();
    had.forEach((h, i) => { const l = lists.get(names(h, i)); if (l) l.push(h); else lists.set(names(h, i), [h]); });
    return (a: string) => { const h = lists.get(a)?.find((x) => !taken.has(x)); if (h) taken.add(h); return h; };
  };
  const found = new Map<number, Json>();
  for (const take of [from((h, i) => (aligned ? before[i] : h.name)), from((h) => h.name), from((h) => h.shown)]) named.forEach((a, i) => { if (found.has(i)) return; const h = take(a); if (h) found.set(i, h.item); });
  const author = [...named.map((a, i) => found.get(i) ?? cslName(a)), ...restOf(now.authors, had.map((h) => h.item))];
  return { ...now, live: { ...now.live, item: { ...now.live.item, author } } };
}

/**
 * A reference as CSL-JSON itemData: what its manager gave (so fields we don't keep, such as
 * the abstract or ISSN, go back as they came), with what was changed here put over it.
 */
export function cslFromRef(r: Reference): Json {
  const stored = r.live && r.live.app !== 'endnote' ? r.live.item : undefined;
  const was = stored ? refFromCsl(stored, r.id) : null;
  const out: Json = stored ? structuredClone(stored) : { id: r.live?.id ?? r.id, type: TO_CSL[r.type] };
  // (a title kept with its tags, by a file saved when they were not taken out, is the manager's own, not a change here)
  const now = stored ? withoutKeptTags(r, cslMarked(stored)) : r;
  // (as it was read, or so once its tags are out: one whose own words have the look of a tag or an entity is not changed by reading it twice)
  const changed = (k: keyof Reference) => (k !== 'publisher' || !r.publisher || r.publisher !== str(stored?.publisher)) && (!was || ![now, r].some((x) => JSON.stringify(was[k]) === JSON.stringify(x[k])));
  const set = (k: string, v: string) => { if (v) out[k] = v; else delete out[k]; };
  if (changed('type')) out.type = TO_CSL[r.type];
  // (names kept without their suffixes, or any of them without its braces or the comma after it, by a file saved when those were not read, are the manager's own too)
  const asKept = (names: string[]) => names.length === r.authors.length && names.every((a, i) => r.authors[i] === a || r.authors[i] === authorShown(a));
  if (changed('authors') && !(stored && [true, false].some((suffixes) => asKept(cslAuthors(stored, suffixes))))) out.author = namedAuthors(r.authors).named.map(cslName).concat(restOf(r.authors, stored?.author));
  if (changed('title')) set('title', r.title);
  if (changed('journal')) {
    set('container-title', r.journal);
    delete out['container-title-short'];
    delete out.journalAbbreviation;
  }
  if (changed('year')) { if (r.year) out.issued = { 'date-parts': [[/^\d+$/.test(r.year) ? Number(r.year) : r.year]] }; else delete out.issued; }
  if (changed('volume')) set('volume', r.volume);
  if (changed('issue')) set('issue', r.issue);
  if (changed('pages')) set('page', r.pages.replace(/–/g, '-'));
  if (changed('doi')) set('DOI', r.doi);
  if (changed('url')) set('URL', r.url);
  // (a thesis whose university is only its authority has it as the publisher here: a new one takes its place, and one deleted doesn't come back)
  const byAuthority = was?.type === 'thesis' && !!was.publisher && !untagged(str(stored?.publisher));
  if (changed('publisher') || (byAuthority && changed('type'))) {
    // (one kept with its tags, where only the type is new, is the university still)
    set('publisher', changed('publisher') ? r.publisher : was!.publisher);
    if (byAuthority || (r.type === 'thesis' && !r.publisher)) delete out.authority;
  }
  if (changed('note')) set('note', r.note);
  return out;
}

const parseJson = (text: string): Json | null => {
  try {
    const v = JSON.parse(text) as unknown;
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : null;
  } catch {
    return null;
  }
};

/** A CSL citation (Zotero's and Mendeley's): its items as references, each linked to its manager. */
function fromCslCitation(app: CiteManager, json: Json): ManagerCite {
  const items: ManagerCite['items'] = [];
  for (const it of Array.isArray(json.citationItems) ? (json.citationItems as Json[]) : []) {
    if (!it || typeof it !== 'object') continue;
    const data = (it.itemData && typeof it.itemData === 'object' ? it.itemData : {}) as Json;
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

const EN_TYPES: Record<string, RefType> = { 'journal article': 'article', 'electronic article': 'article', 'conference paper': 'article', book: 'book', 'edited book': 'book', 'book section': 'chapter', thesis: 'thesis', 'web page': 'web' };
const EN_NUMBERS: Record<RefType, [number, string]> = { article: [17, 'Journal Article'], book: [6, 'Book'], chapter: [5, 'Book Section'], thesis: [32, 'Thesis'], web: [12, 'Web Page'], misc: [13, 'Generic'] };

const el = (p: Element | null | undefined, ...path: string[]): Element | null => {
  let at: Element | null = p ?? null;
  for (const name of path) at = at ? Array.from(at.children).find((c) => c.localName === name) ?? null : null;
  return at;
};
const text = (e: Element | null): string => (e?.textContent ?? '').replace(/\s+/g, ' ').trim();

/** A record's authors as EndNote writes them. */
const endNoteAuthors = (rec: Element): string[] => Array.from(el(rec, 'contributors', 'authors')?.children ?? []).filter((c) => c.localName === 'author').map(text).filter(Boolean);
/** Whether EndNote's name is a group's: a comma at its end, or two for its first. */
const isGroupInEndNote = (a: string): boolean => a.includes(',,') || /^[^,]+,$/.test(a);
const authorOfEndNote = (a: string): string => (!isGroupInEndNote(a) ? a : groupAuthor(a.includes(',,') ? a.replace(',,', ',') : a.slice(0, -1)));

const endNoteMarked = (rec: Element): Marked => {
  const titles = el(rec, 'titles');
  return {
    title: text(el(titles, 'title')),
    journal: text(el(rec, 'periodical', 'abbr-1')) || text(el(titles, 'alt-title')) || text(el(titles, 'secondary-title')) || text(el(rec, 'periodical', 'full-title')),
    publisher: text(el(rec, 'publisher')),
  };
};

/** A reference from an EndNote record (the XML export format's <record>). */
export function refFromEndNote(rec: Element, id = newRefId()): Reference {
  const type = EN_TYPES[(el(rec, 'ref-type')?.getAttribute('name') ?? '').toLowerCase()] ?? 'misc';
  const authors = endNoteAuthors(rec).map(authorOfEndNote);
  const had = endNoteMarked(rec);
  const url = Array.from(el(rec, 'urls', 'related-urls')?.children ?? []).map(text).find(Boolean) ?? '';
  return cleanRef({
    id, type, authors,
    title: untagged(had.title), journal: untagged(had.journal),
    year: text(el(rec, 'dates', 'year')), volume: text(el(rec, 'volume')), issue: text(el(rec, 'number')), pages: text(el(rec, 'pages')),
    doi: text(el(rec, 'electronic-resource-num')), url, publisher: untagged(had.publisher), note: '',
  });
}

/** EndNote's citation XML (<EndNote><Cite>…</Cite></EndNote>) as references, each with its record. */
export function fromEndNote(xmlText: string): ManagerCite | null {
  const doc = parseNoDoctype(xmlText.trim());
  const root = doc.documentElement;
  if (!root || root.localName !== 'EndNote' || doc.getElementsByTagName('parsererror').length) return null;
  const items: ManagerCite['items'] = [];
  for (const cite of Array.from(root.children).filter((c) => c.localName === 'Cite')) {
    const rec = el(cite, 'record');
    if (!rec) continue;
    const ref = refFromEndNote(rec);
    const key = el(rec, 'foreign-keys', 'key');
    const recNum = text(el(cite, 'RecNum')) || text(el(rec, 'rec-number')) || text(key);
    ref.live = { app: 'endnote', id: recNum, record: new XMLSerializer().serializeToString(rec), ...(key?.getAttribute('db-id') ? { db: key.getAttribute('db-id')! } : {}) };
    const extra: Json = {};
    for (const k of ['Pages', 'Prefix', 'Suffix']) { const v = text(el(cite, k)); if (v) extra[k] = v; }
    if (cite.getAttribute('ExcludeAuth')) extra.ExcludeAuth = cite.getAttribute('ExcludeAuth');
    if (cite.getAttribute('ExcludeYear')) extra.ExcludeYear = cite.getAttribute('ExcludeYear');
    items.push({ ref, extra });
  }
  return { app: 'endnote', items };
}

const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** A name as EndNote has it: a suffix goes last ("Smith, Jr., John" → "Smith, John, Jr."). */
function endNoteName(a: string): string {
  const group = groupName(a);
  // (a group's name ends with a comma, or has two for its first: how EndNote tells it from a person's)
  if (group !== null) return group.includes(',') ? group.replace(',', ',,') : `${group},`;
  // (one typed or imported with no braces, by its words: Institut d'Example, Example Chemical Society; a single one in capitals can be a person's, LEE)
  if (/^[^,]*\S\s[^,]*$/.test(a.trim()) && groupLike(a) && surname(a) === a.trim()) return `${a.trim()},`;
  const n = nameParts(a);
  return n.suffix && n.given ? `${n.family}, ${n.given}, ${n.suffix}` : a;
}

/** Words of a group's name that say nothing of which group it is. */
const SMALL_WORDS = new Set(['the', 'and', 'for', 'von', 'van', 'der', 'des', 'del', 'los', 'las', 'les', 'die', 'den', 'das', 'dei', 'dal', 'dos', 'degli', 'della']);

/** The small words of a family name (van, de la): a person's name may have them among its capitals. */
const PARTICLES = new Set(['van', 'von', 'der', 'den', 'de', 'del', 'della', 'di', 'da', 'dos', 'du', 'la', 'le', 'ten', 'ter', 'zu', 'zur', 'al', 'el', 'bin', 'ibn', 'das', 'do', 'dei', 'degli', 'dal', 'des', 'y', "'t", '’t', 'af', 'av']);

/** A reference as an EndNote record: the one EndNote gave when nothing was changed here, else written afresh. */
export function endNoteRecord(r: Reference): string {
  const link = r.live?.app === 'endnote' ? r.live : undefined;
  // (a group's name of one word, IUPAC, has no braces and shows as a person's would: EndNote's record says which it is)
  const groups = new Map<string, string>();
  /** Whether an author with no comma, which has nothing of its own to say so, is a new name for one of EndNote's groups. */
  let renamed = (_a: string): boolean => false;
  // (EndNote's own last author for those left out, "al., et": not a name here)
  let rest: string[] = [];
  if (link?.record) {
    const rec = parseNoDoctype(link.record).documentElement;
    const had = endNoteAuthors(rec);
    // (one with no comma is that group without its braces too, as a file saved before it was read with them has it)
    const plain = new Map<string, string>(), last = had[had.length - 1];
    if (namedAuthors(r.authors).more && last && LEFT_OUT.test(last.replace(/^([^,]*),(.*)$/, '$2 $1').trim())) rest = [last];
    for (const a of had) if (isGroupInEndNote(a)) {
      const group = authorOfEndNote(a), shown = authorShown(group);
      groups.set(group, a);
      if (!shown.includes(',')) { groups.set(shown, a); plain.set(shown, group); }
    }
    const names = new Set(had.map(authorOfEndNote)), words = (a: string) => (a.toLowerCase().match(/\p{L}{3,}/gu) ?? []).filter((w) => !SMALL_WORDS.has(w));
    // (one of them is gone, and the name reads as a group's or shares a word with the one gone: a person can be put in its place)
    // (one whose braces are taken off is still there, as a person)
    const bare = (a: string) => a.replace(/^\{(.*)\}$/, '$1'), here = new Set(r.authors.map(bare));
    const gone = new Set([...groups.keys()].filter((a) => !here.has(bare(a))).flatMap(words));
    // (a word shared only as the name's last, which was not the group's last, is a family name, "Jane Example" for Example Chemicals, and so is any after an initial)
    // (nor is the place a university or hospital is named for: Jane Washington for University of Washington; Technology or Medicine is no place)
    const namedFor = (a: string) => /^(?:The\s{1,8})?(?:Universi\p{L}{0,12}|Uniwersytet|Coll[eè]ge|H[oô]pital|Hospital)\s{1,8}(?:(?:of|de|di|du|do|da|del|della|dos)\s|d['’])/u.test(a) && !/(?:ology|istry|ics|icine|sciences?|arts|engineering|health)[\s,]{0,8}$/i.test(a);
    const lastGone = new Set([...groups.keys()].filter((a) => !here.has(bare(a)) && !namedFor(bare(a))).map((a) => words(a).pop()));
    /** Whether all the words of a group taken out are among these. */
    const whole = (w: string[]) => [...groups.keys()].some((g) => !here.has(bare(g)) && words(g).length > 1 && words(g).every((x) => w.includes(x)));
    /** A word an institution's name starts with in several languages: Institut de Example, Banco de Example. */
    const institution = /^(?:Instit|Univers|Ban(?:co|ca|k|que)$|Mus[eé](?:um|o|e|u)$|Hospital|H[oô]pital|Soci(?:et|ét|ed)|Laborat|Fund(?:a|ação)|Fondation$|Fondazione$|Cent(?:er|re|ro|rum)$|Gesellschaft|Asso[cz]ia|Stichting|Ord(?:re|en)$|A[ck]ad[eé]mi|Coll(?:ege|[eè]ge|egio|egium)$|Comi(?:t|ssi)|Commi(?:ttee|ssion)|Conse(?:jo|il|lho)$|Consor|Consiglio$|Minist|Agen(?:cy|ce|zia|cia|cija|tur)$|Escuela$|[EÉ]cole$|Verein|Verband|Casa$|Club$|Depart|Team$|Grup+o$|Facul|Comiss|Clube$|[EÉ]quip|Escola$|Groupe?$|Bureau$|Office$)/i;
    /** A name's words without a family name's small ones, which aren't first or last: Jane van Example → Jane Example. */
    const capitals = (all: string[]) => (institution.test(all[0]) ? all : all.filter((x, i) => !i || i === all.length - 1 || !PARTICLES.has(x.toLowerCase())));
    const personal = (a: string) => { const w = words(a), all = a.trim().replace(/^[Ll]['’](?=\p{Lu}\p{Ll}+\s)/u, (l) => (institution.test(a.trim().slice(2).split(/\s+/)[0]) ? '' : l)).split(/\s+/), last = w[w.length - 1]; return all.length > 1 && !whole(w) && (!institution.test(all[0]) || (!groupLike(a) && /^(?:\p{Lu}\.?[ -]?){1,4}$/u.test(all.slice(1).join(' ')))) && (/^\p{Lu}\.$/u.test(all[0]) || (capitals(all).length < 4 && !/^(?:\p{Lu}+|New|Global|National|International|European|American)$/u.test(all[0]) && capitals(all).every((x) => /^(?:[dDlL]['’])?\p{Lu}/u.test(x)) && !w.slice(0, -1).some((x) => gone.has(x)) && !lastGone.has(last))); };
    renamed = (a) => gone.size > 0 && !/[,{}]/.test(a) && !names.has(a) && (groupLike(a) || (words(a).some((w) => gone.has(w)) && !personal(a)));
    const was = refFromEndNote(rec, r.id);
    // (as in cslFromRef: a title kept with its tags is EndNote's own)
    // (and so is a group's name with EndNote's own commas, by a file saved when they were not read)
    // (one without its braces is a person's now: taken off here)
    const now = { ...withoutKeptTags(r, endNoteMarked(rec)), authors: r.authors.map((a) => plain.get(a) ?? authorOfEndNote(a)) };
    const same = (Object.keys(was) as (keyof Reference)[]).every((k) => k === 'typed' || [now, r].some((x) => JSON.stringify(was[k]) === JSON.stringify(x[k])));
    if (same) return link.record;
  }
  const num = link?.id ?? '';
  const [tn, tname] = EN_NUMBERS[r.type];
  const tag = (name: string, v: string) => (v ? `<${name}>${esc(v)}</${name}>` : '');
  return '<record>' + (num ? `<rec-number>${esc(num)}</rec-number>` : '') +
    (num ? `<foreign-keys><key app="EN"${link?.db ? ` db-id="${esc(link.db)}"` : ''}>${esc(num)}</key></foreign-keys>` : '') +
    `<ref-type name="${tname}">${tn}</ref-type>` +
    (r.authors.length ? `<contributors><authors>${namedAuthors(r.authors).named.map((a) => tag('author', groups.get(a) ?? (renamed(a) ? `${a},` : endNoteName(a)))).join('')}${rest.map((a) => tag('author', a)).join('')}</authors></contributors>` : '') +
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
export function readCiteField(instr: string, data?: string): ManagerCite | null {
  const ins = instr.trim();
  const zotero = /^ADDIN\s+ZOTERO_ITEM\s+(?:CSL_CITATION\s+)?(\{[\s\S]*\})\s*$/i.exec(ins);
  if (zotero) {
    const j = parseJson(zotero[1]);
    const c = j ? fromCslCitation('zotero', j) : null;
    if (!c) return null;
    const plain = (j as { properties?: { plainCitation?: unknown } }).properties?.plainCitation;
    return { ...c, code: ins.replace(/^ADDIN\s+ZOTERO_/i, '').trim(), ...(typeof plain === 'string' ? { shown: plain } : {}) };
  }
  const mendeley = /^ADDIN\s+CSL_CITATION\s+(\{[\s\S]*\})\s*$/i.exec(ins);
  if (mendeley) { const j = parseJson(mendeley[1]); return j ? fromCslCitation('mendeley', j) : null; }
  if (/^ADDIN\s+EN\.CITE(\s|$)/i.test(ins) && !/^ADDIN\s+EN\.CITE\.DATA/i.test(ins)) {
    const inline = ins.replace(/^ADDIN\s+EN\.CITE\s*/i, '');
    if (/^<EndNote\b/i.test(inline)) return fromEndNote(inline);
    // (EndNote's field data often ends with a NUL after </EndNote>, which no XML parser takes)
    if (data) { try { return fromEndNote(trimEndChars(fromBase64(data), '\0')); } catch { return null; } }
  }
  return null;
}

/** A Mendeley Cite citation from its content control's tag (MENDELEY_CITATION_v3_ and the citation in base64). */
export function readMendeleyTag(tag: string): ManagerCite | null {
  const m = /^MENDELEY_CITATION_v3_(.+)$/.exec(tag.trim());
  if (!m) return null;
  let j: Json | null = null;
  try { j = parseJson(fromBase64(m[1])); } catch { return null; }
  return j ? fromCslCitation('mendeley-cite', j) : null;
}

/** The manager whose bibliography a field is (ZOTERO_BIBL, Mendeley Bibliography, EN.REFLIST), or null. */
export function bibFieldApp(instr: string): CiteManager | null {
  const ins = instr.trim();
  if (/^ADDIN\s+ZOTERO_BIBL\b/i.test(ins)) return 'zotero';
  if (/^ADDIN\s+Mendeley\s+Bibliography\b/i.test(ins)) return 'mendeley';
  if (/^ADDIN\s+EN\.REFLIST\b/i.test(ins)) return 'endnote';
  return null;
}

/**
 * Two links to the same item in a manager's library: by its addresses when both have them (Zotero's
 * and Mendeley's URIs), else by the manager's id. Mendeley Desktop numbers each citation's items
 * ITEM-1, ITEM-2… afresh, so such an id names no item and never links two citations' items.
 */
function sameItem(a: RefLink, b: RefLink): boolean {
  if (a.app !== b.app) return false;
  if (a.uris?.length && b.uris?.length) return a.uris.some((u) => b.uris!.includes(u));
  if (a.app === 'mendeley' && /^ITEM-\d+$/i.test(b.id)) return false;
  // (EndNote numbers each library's records from 1: record 12 of one library is not record 12 of another)
  if (a.db && b.db && a.db !== b.db) return false;
  return a.id === b.id;
}

/** A DOI however it is written (10.1021/…, doi:10.1021/…, https://doi.org/10.1021/…), to compare. */
const doiKey = (d: string): string => (doiOf(d) ?? d.trim()).toLowerCase();
/** A title to compare: its letters and digits only, in lower case. */
const titleKey = (t: string): string => t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

/**
 * Two references that are plainly different works, whatever ids their managers gave them: their
 * DOIs differ, or, with no DOI on either, their titles or years do.
 */
function otherWork(a: Reference, b: Reference): boolean {
  if (a.doi.trim() && b.doi.trim()) return doiKey(a.doi) !== doiKey(b.doi);
  if (a.doi.trim() || b.doi.trim()) return false;
  const ta = titleKey(a.title), tb = titleKey(b.title);
  return (!!ta && !!tb && ta !== tb) || (!!a.year.trim() && !!b.year.trim() && a.year.trim() !== b.year.trim());
}

/**
 * The document's reference for a cited item: the one already linked to the same item, or the
 * same reference (by DOI, or title and year), which gets the link; else the item is added.
 */
export function placeRef(refs: Reference[], got: Reference): string {
  const link = got.live!;
  // (matched by the manager's id alone, with nothing that says which library it is from (Zotero's and
  // Mendeley's addresses, EndNote's library id on both), a reference to another work is another
  // reference: record 12 of two EndNote libraries, say)
  const decided = (l: RefLink): boolean => (!!l.uris?.length && !!link.uris?.length) || (!!l.db && !!link.db);
  const linked = refs.find((r) => !!r.live && sameItem(r.live, link) && (decided(r.live) || !otherWork(r, got)));
  if (linked) return linked.id;
  // one of ours, written for the manager under its own id
  const ours = refs.find((r) => !r.live && r.id === link.id && !otherWork(r, got));
  if (ours) return ours.id;
  const same = findDuplicate(refs, got);
  if (same) { same.live ??= link; return same.id; }
  if (refs.some((r) => r.id === got.id)) got.id = newRefId(refs.map((r) => r.id));
  refs.push(got);
  return got.id;
}

// ---------------------------------------------------------------- fields: writing

/**
 * A citation changed to cite `refs`, with what it said of each reference it still cites kept (its page
 * numbers, and the words before and after it). Its manager's own code and text go with the change, and stay
 * where it cites the same references as before.
 */
export function citeRefs(was: { refs?: string[]; live?: CiteLive }, refs: string[]): { kind: 'cite'; refs: string[]; live?: CiteLive } {
  if (!was.live) return { kind: 'cite', refs };
  if (was.refs?.join('\n') === refs.join('\n')) return { kind: 'cite', refs, live: was.live };
  const { app, id, items } = was.live;
  const kept = Object.fromEntries(Object.entries(items ?? {}).filter(([k]) => refs.includes(k)));
  return { kind: 'cite', refs, live: { app, ...(id ? { id } : {}), ...(Object.keys(kept).length ? { items: kept } : {}) } };
}

/** How a citation is written for a manager: the field's instruction, and (EndNote) its data. */
export interface CiteOut { instr: string; data?: string; tag?: string }

/** A citation of `refs` written for `app`, showing `shown` (what the manager would show, so it sees no edit by hand). */
export function writeCite(app: CiteManager, refs: Reference[], live: CiteLive | undefined, shown: string): CiteOut {
  const extra = (r: Reference): Json => (live?.app === app ? live.items?.[r.id] ?? {} : {});
  const own = (r: Reference) => (r.live?.app === app || (app === 'mendeley-cite' && r.live?.app === 'mendeley') || (app === 'mendeley' && r.live?.app === 'mendeley-cite') ? r.live : undefined);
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
  if (app === 'zotero' && live?.app === 'zotero' && live.code && /^ITEM\b/.test(live.code) && live.for === refs.map((r) => r.id).join(' ') && zoteroPlain(live.code) === shown && sameItems(live.code, refs.map((r) => own(r) ?? { id: r.id }))) return { instr: ` ADDIN ZOTERO_${live.code} ` };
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
function sameItems(code: string, links: { id: string; uris?: string[] }[]): boolean {
  const m = /^ITEM\s+(?:CSL_CITATION\s+)?(\{[\s\S]*\})\s*$/.exec(code.trim());
  const j = m ? parseJson(m[1]) as { citationItems?: unknown } | null : null;
  const items = (Array.isArray(j?.citationItems) ? j.citationItems as unknown[] : [])
    .filter((it): it is { id?: unknown; uris?: unknown; itemData?: { id?: unknown } } => !!it && typeof it === 'object');
  if (!items.length) return true;
  return items.length === links.length && items.every((it, i) => {
    const l = links[i];
    const uris = Array.isArray(it.uris) ? it.uris.filter((u): u is string => typeof u === 'string') : [];
    if (uris.length && l.uris?.length) return uris.some((u) => l.uris!.includes(u));
    const id = it.id ?? (it.itemData && typeof it.itemData === 'object' ? it.itemData.id : undefined);
    return id !== undefined && id !== null && String(id) === l.id;
  });
}

/** The text a Zotero citation's code says it shows (its plainCitation), or undefined. */
export function zoteroPlain(code: string): string | undefined {
  const m = /^ITEM\s+(?:CSL_CITATION\s+)?(\{[\s\S]*\})\s*$/.exec(code.trim());
  const j = m ? parseJson(m[1]) as { properties?: { plainCitation?: unknown } } | null : null;
  const p = j?.properties?.plainCitation;
  return typeof p === 'string' ? p : undefined;
}

/** A bibliography's field instruction for `app` (for Mendeley Cite, the tag of its content control). */
export function bibInstr(app: CiteManager, live?: BibLive): { instr: string; tag?: string } {
  if (app === 'zotero' && live?.code && /^BIBL\b/.test(live.code)) return { instr: ` ADDIN ZOTERO_${live.code} ` };
  switch (app) {
    case 'zotero': return { instr: ' ADDIN ZOTERO_BIBL {"uncited":[],"omitted":[],"custom":[]} CSL_BIBLIOGRAPHY ' };
    case 'mendeley': return { instr: ' ADDIN Mendeley Bibliography CSL_BIBLIOGRAPHY ' };
    case 'endnote': return { instr: ' ADDIN EN.REFLIST ' };
    default: return { instr: '', tag: 'MENDELEY_BIBLIOGRAPHY' };
  }
}

// ---------------------------------------------------------------- Zotero's document preferences

/** Zotero's citation styles for ours (its style repository's ids), both ways. */
const ZOTERO_STYLES: Record<string, string> = {
  acs: 'american-chemical-society', rsc: 'royal-society-of-chemistry', angewandte: 'angewandte-chemie', chemeurope: 'chemistry-a-european-journal',
  elsevier: 'elsevier-with-titles', nature: 'nature', science: 'science', thieme: 'thieme-chemistry', beilstein: 'beilstein-journal-of-organic-chemistry', mdpi: 'multidisciplinary-digital-publishing-institute',
};

/** Our style for a CSL style id ("http://www.zotero.org/styles/american-chemical-society" → acs), or null. */
export function styleFromCsl(id: string): string | null {
  const name = id.replace(/^https?:\/\/www\.zotero\.org\/styles\//, '').trim();
  for (const [ours, z] of Object.entries(ZOTERO_STYLES)) if (name === z) return ours;
  if (/^elsevier-/.test(name)) return 'elsevier';
  if (/^thieme-/.test(name)) return 'thieme';
  if (/^american-chemical-society/.test(name)) return 'acs';
  return null;
}

/** The style id in Zotero's document preferences (the ZOTERO_PREF_n properties joined), or null. */
export const zoteroStyleOf = (prefs: string): string | null => /<style\b[^>]*\bid="([^"]+)"/.exec(prefs)?.[1] ?? null;

/** Zotero's document preferences for a document made here: the style matching ours, citations as Word fields. */
export function newZoteroPrefs(style: string): string {
  const session = Math.random().toString(36).slice(2, 10);
  return `<data data-version="3" zotero-version="7.0"><session id="${session}"/><style id="http://www.zotero.org/styles/${ZOTERO_STYLES[style] ?? ZOTERO_STYLES.acs}" hasBibliography="1" bibliographyStyleHasBeenSet="1"/><prefs><pref name="fieldType" value="Field"/></prefs></data>`;
}

/** Zotero's preferences as Word document properties (ZOTERO_PREF_1, _2… of up to 255 characters each). */
export function splitPrefs(prefs: string): string[] {
  const out: string[] = [];
  for (let i = 0; i < prefs.length; i += 255) out.push(prefs.slice(i, i + 255));
  return out;
}
