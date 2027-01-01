// References from online services into the library: PubMed (by PubMed id, through NCBI's
// public E-utilities) and Zotero (your Zotero library, through Zotero's public web API, read
// with an API key you make at zotero.org/settings/keys). Zotero is read, never written: Sync
// brings in what is new or changed there since the last sync, into collections named as
// Zotero's.

import { cleanRef, groupAuthor, newRefId, personAuthor, untagged, type RefType, type Reference } from '../document/references';
import { UNKNOWN_LIBRARY, cleanLibRef, zoteroLongId, type LibCollection, type LibraryData, type LibReference } from './library';
import { trimEndChars } from '../text/space-runs';

/** Read a web address's text (the desktop app reads it itself; a browser where the site allows it). */
/** Read an address as text, with these request headers (an API key goes in one, never in the address). */
export type WebGet = (url: string, headers?: Record<string, string>) => Promise<string>;

type Json = Record<string, unknown>;
const str = (v: unknown): string => (typeof v === 'string' || typeof v === 'number' ? String(v) : '');
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

// ---------------------------------------------------------------- PubMed

export const PUBMED_SUMMARY = 'https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi?db=pubmed&retmode=json&id=';

/** What marks the PubMed ids after it: a link, "PMID:", "PMIDs", MEDLINE's "PMID- " or "PubMed ID". */
const PMID_MARK = /(?:pubmed\.ncbi\.nlm\.nih\.gov\/|ncbi\.nlm\.nih\.gov\/pubmed\/|[?&]pmid=|\b(?:PMIDs?|PubMed\s+IDs?)\b(?:\s*[-:#])?)\s*(?=\d|$)/gi;

/**
 * Text without its list's own numbers where it starts with one, "1) 123 2) 456", and without the next one at its end. They count
 * up, any other is left ("(2020)"); one alone is a list's when it is 1, or on a line that goes on with a list (`goesOn`).
 */
function unnumbered(text: string, goesOn = false): string {
  const first = /^\s*\(?(\d{1,4})\)/.exec(text);
  if (!first) return text;
  let next = Number(first[1]);
  const start = next;
  const ids = text.replace(/(^|[\s,;])\(?(\d{1,4})\)/g, (all, before: string, n: string) => { if (Number(n) !== next) return all; next++; return `${before} `; });
  if (next === start + 1 && start !== 1 && !goesOn) return text;
  const words = ids.split(/[\s,;]+/).filter(Boolean);
  return words.length > next - start && Number(words[words.length - 1]) === next ? words.slice(0, -1).join(' ') : ids;
}

/** How many marks before and after one are read with it (parsePmids). */
const NEAR_MARKS = 8;

/** A list's number alone before a mark: only spaces, marks or "and" before it. */
const LONE_NUMBER = /^(?:\s|[,;]|\band\b|&)(?:[\s,;&]|\band\b)*\d+$/i;

/** Whether a number is an id with a note after it ("300: a review"): not a year, nor a record's number before its authors ("300: Doe J", "300: Doe, Jane", "300: Doe et al.", "300: Doe and Roe"). */
const hasNote = (id: string, after: string): boolean => !/^(?:19|20)\d\d$/.test(id) && /^:\s*\p{L}/u.test(after)
  // redos-ok: 80 characters at most (cut by the caller)
  && !/^:\s*(?:\p{Ll}{2,4}\s+)?\p{Lu}[\p{L}'’-]*(?:\s+\p{L}[\p{L}'’-]*)?(?:,?\s+\p{Lu}{1,3}(?![\p{L}])|,\s+\p{Lu}|\s+et\s+al\b|\s+(?:and|&)\s+\p{Lu})/u.test(after);

/** Where the list numbers a text starts with end: "1) 1) 31234567" is 6. */
function leadingNumbers(text: string): number {
  const one = /\s*\(?\d{1,4}\)/y;
  let end = 0;
  // bounded: one step for each number, each longer than nothing
  while (one.test(text)) end = one.lastIndex;
  return end;
}

/**
 * The ids listed in a line from `at` on, and whether the line has nothing else after `at`. `many`: marked as several
 * ("PMIDs"), so one of 3 or 4 digits is an id as well, where a list of records seldom gets that far.
 */
function idsFrom(line: string, at: number, goesOn = false, many = false): { ids: string[]; whole: boolean } {
  // (a list's numbers may be found once others are gone; no list has more than a few inside one another)
  // bounded: 4 passes
  for (let i = 0; i < 4; i++) {
    const plain = unnumbered(line.slice(at), goesOn);
    if (plain === line.slice(at)) break;
    [line, at, goesOn] = [plain, 0, false];
    // (one number over and over, "1) 1) 1)": none of them is an id)
    if (i === 3) line = line.slice(leadingNumbers(line));
  }
  const ids: string[] = [];
  let long = false;
  // (a number short enough to be a list's, with a full stop and more text after it, is the next record's: "2. J Am Chem Soc")
  const next = /(?:[\s,;&]|\band\b)*(?!\d{1,4}\.\s*[\p{L}\p{N}])(\d{1,9})(?![\p{L}\p{N}_])/iuy;
  next.lastIndex = at;
  for (let m = next.exec(line); m; m = next.exec(line)) {
    // (and so is one with a bracket closed after it that none opened, nothing but a space or mark before it: "31234567 2) J Am Chem Soc")
    if (ids.length && m[1].length <= 4 && line[next.lastIndex] === ')' && LONE_NUMBER.test(m[0]) && line.lastIndexOf('(', at - 1) <= line.lastIndexOf(')', at - 1)) break;
    // (a number followed by a colon is one only after ids too long to be a list's: "PMIDs: 123 456: notes")
    // (and one with a colon and more text after it: "31234567 2: Doe J")
    const inList = many && m[1].length > 2;
    // (in a list marked so, one of three digits or more is an id with a note, but not a year, nor before an author: "2019: a review", "300: Doe J", "300: Doe, Jane")
    const after = line.slice(next.lastIndex, next.lastIndex + 80);
    // redos-ok: 80 characters at most (cut above)
    if (long && !(inList && hasNote(m[1], after)) && m[1].length <= 4 && LONE_NUMBER.test(m[0]) && (m[1].length < 4 || !/and|&/i.test(m[0])) && /^:\s*[\p{L}\p{N}]/u.test(after)) break;
    // (and one with a full stop or colon that ends the line, only a space before it: "PMID: 31234567 2.")
    if (ids.length && !(inList && !long) && m[1].length <= 4 && /^\s+\d+$/.test(m[0]) && (long ? /^[.:]\s*$/ : /^\.\s*$/).test(after)) break;
    long = m[1].length > 4 && (long || !ids.length);
    ids.push(m[1]);
    at = next.lastIndex;
  }
  const rest = /(?:[\s,;&.]|\band\b)*$/iy;
  rest.lastIndex = at;
  return { ids, whole: rest.test(line) };
}

/** A list whose lines are each only its own number, [1], 1.) or #1, and an id, without those numbers when they count up; any other text as it is. */
function listed(text: string): string {
  const lines = text.split(/\r\n?|\n/).filter((l) => l.trim());
  const rows = lines.map((l) => /^\s*(?:\[(\d{1,4})\]|(\d{1,4})\.\)|#(\d{1,4})[.:)]?)\s{1,8}(\d{1,9})\s{0,8}[.,;]?\s*$/.exec(l));
  const number = (r: RegExpExecArray | null) => Number(r?.[1] ?? r?.[2] ?? r?.[3]);
  return lines.length > 1 && rows.every((r, i) => r && number(r) === number(rows[0]) + i) ? rows.map((r) => r![4]).join('\n') : text;
}

/**
 * PubMed ids in text: "31234567", "PMID: 31234567", "PMIDs 31234567 and 31234568", "PubMed ID
 * 31234567", a pubmed.ncbi.nlm.nih.gov or ncbi.nlm.nih.gov/pubmed link (or ?pmid=), several at once.
 * Text that marks its ids gives only those, and the ids listed straight after a mark (on the lines after
 * it too, while a line holds only ids), so a pasted citation's year, volume and pages aren't taken for
 * ids, nor the number of the next record in a list. Unmarked text gives a list of bare
 * numbers, or else only the numbers long enough to be a PMID (7 to 9 digits).
 */
export function parsePmids(textIn: string): string[] {
  const text = listed(textIn);
  const out = new Set<string>();
  const add = (id: string) => out.add(id);
  /** Whether the ids after a mark can go on in the next line. */
  let open = false, many = false, hasComma = false;
  for (const line of text.split(/\r\n?|\n/)) {
    if (open) {
      const { ids, whole } = idsFrom(line, 0, true, many);
      // (a list number alone on its line, its record on the next, ends them)
      open = whole && !/^\s*\d{1,4}[.:)]\s*$/.test(line);
      if (open) { hasComma = /[,;]\s*$/.test(line); ids.forEach(add); continue; }
      // (a line that goes on with a list marked so, after a comma, with a note after its first ID)
      const noted = many && hasComma ? /^\s*(\d{3,9})(?=:)/.exec(line) : null;
      if (noted && hasNote(noted[1], line.slice(noted[0].length, noted[0].length + 80))) { add(noted[1]); hasComma = open = /[,;]\s*$/.test(line); continue; }
    }
    const marks = [...line.matchAll(PMID_MARK)], endOf = (m: RegExpExecArray) => m.index + m[0].length;
    for (const [i, m] of marks.entries()) {
      // (with a few marks before and after it, whose list numbers say which numbers count up: what is farther says nothing of this one's ids, and a line of very many marks is read a few times and no more)
      const from = i > NEAR_MARKS ? endOf(marks[i - NEAR_MARKS - 1]) : 0, last = marks[i + NEAR_MARKS + 1], part = line.slice(from, last ? endOf(last) : undefined);
      const { ids, whole } = idsFrom(part, endOf(m) - from, false, many = /^(?:PMIDs|PubMed\s+IDs)/i.test(m[0]));
      ids.forEach(add);
      open = whole;
    }
    if (marks.length) hasComma = /[,;]\s*$/.test(line);
  }
  if (out.size) return [...out];
  // no marks: ids alone, separated by commas, semicolons, "and", spaces or new lines
  // (only trailing punctuation goes: a number in brackets, such as a year, means the text is not a list)
  const parts = unnumbered(text).split(/[\s,;&]+|\band\b/i).filter((p) => trimEndChars(p, '.:'));
  const alone = parts.map((p) => trimEndChars(p, '.:')).filter((p) => /^\d{1,9}$/.test(p));
  // (a list's own numbers, "1. 31234567 and 2. 31234568", are no ids: short, with a full stop, each before a longer number, from the first on)
  const marks = new Set(parts.flatMap((p, i) => (/^\d{1,4}[.:]$/.test(p) && /^\d{5,9}[.:]*$/.test(parts[i + 1] ?? '') ? [i] : [])));
  // (and those at the very end, whose records were not copied: "1. 31234567 2.")
  if (marks.has(0)) {
    const n = marks.size, first = parseInt(parts[0], 10);
    for (let i = 2 * n; i < parts.length && /^\d{1,4}[.:]$/.test(parts[i]) && parseInt(parts[i], 10) === first + i - n; i++) marks.add(i);
  }
  // (numbers that count up, one before each id, are a list's own too when its ids are short, "1. 123 2. 456")
  const counted = parts.length > 2 && /^\d{1,4}[.:]$/.test(parts[0]) && parts.every((p, i) => (i % 2 ? /^\d+[.:]*$/.test(p) : (i === parts.length - 1 ? /^\d{1,4}[.:]?$/ : /^\d{1,4}[.:]$/).test(p) && parseInt(p, 10) === parseInt(parts[0], 10) + i / 2)) && parseInt(parts[1], 10) !== parseInt(parts[0], 10) + 1;
  if (counted) parts.forEach((_p, i) => { if (i % 2 === 0) marks.add(i); });
  // (and the next one at the very end, copied without its full stop: "1. 31234567 2")
  const last = parts.length - 1;
  if (marks.has(0) && !marks.has(last) && last === 2 * marks.size && /^\d{1,4}$/.test(parts[last]) && parseInt(parts[last], 10) === parseInt(parts[0], 10) + marks.size) marks.add(last);
  if (alone.length === parts.length) alone.forEach((p, i) => { if (!marks.has(0) || !marks.has(i)) add(p); });
  else for (const p of parts) { const bare = trimEndChars(p.replace(/^[([]+/, ''), ')].:'); if (/^\d{7,9}$/.test(bare)) add(bare); }
  return [...out];
}

/** "Smith JA" (PubMed's way) as "Smith, J. A.", and "Smith JA Jr" as "Smith, Jr., J. A."; a group's name stays as it is. */
export function pubmedAuthor(name: string): string {
  const n = name.trim().normalize('NFC');
  const split = (t: string) => /^(.*\S)\s+(\p{Lu}{1,4})$/u.exec(t);
  // (a suffix after the initials; with none, "Smith II" has II as its initials)
  const last = /\s(Jr|Sr|2nd|3rd|\dth|II|III|IV)\.?$/.exec(n);
  const before = last && split(n.slice(0, last.index).trimEnd());
  const m = before ?? split(n);
  if (!m) return n;
  const suffix = before && last ? `, ${/^[JS]r$/.test(last[1]) ? `${last[1]}.` : last[1]}` : '';
  return `${m[1]}${suffix}, ${[...m[2]].map((c) => `${c}.`).join(' ')}`;
}

/**
 * An online-only article's number where PubMed gives no pages: its elocationid holds it as the
 * publisher's item id ("pii: 154078. doi: 10.1016/…"). Only a plain number (with a letter or two before it), and only
 * with a volume: other publishers put a manuscript's or file's id there, and so do articles not in an issue yet.
 */
function articleNumber(d: Json): string {
  if (!str(d.volume)) return '';
  return /\bpii:\s*([a-z]{0,2}\d{2,10})(?:\.?\s|\.?$)/i.exec(str(d.elocationid))?.[1] ?? '';
}

/** A reference from PubMed's summary of an article. */
export function fromPubmed(uid: string, d: Json): LibReference {
  const ids = arr(d.articleids) as Json[];
  const doi = str(ids.find((x) => str(x.idtype) === 'doi')?.value);
  const year = /\b(\d{4})\b/.exec(str(d.pubdate) || str(d.epubdate))?.[1] ?? '';
  // (a group's name, PubMed's CollectiveName, stays as it is: "ATLAS Collaboration CERN" is no one's initials)
  const authors = (arr(d.authors) as Json[]).map((a) => (str(a.authtype) === 'CollectiveName' ? groupAuthor(str(a.name)) : pubmedAuthor(str(a.name)))).filter(Boolean);
  const title = untagged(str(d.title)).replace(/\.$/, '');
  const r = cleanLibRef({ ...cleanRef({ type: 'article', authors, title, journal: untagged(str(d.source)), year, volume: str(d.volume), issue: str(d.issue), pages: str(d.pages) || articleNumber(d), doi }), pmid: uid });
  return r;
}

/** The most references of one lookup whose article number is asked for, and how many at once. */
const NUMBERS_MOST = 40, NUMBERS_AT_ONCE = 4;

/**
 * The pages or article number of each of these that PubMed gives none for, from Crossref's record of its DOI (`lookup`):
 * PubMed has only the DOI of an article in Molecules or Int. J. Mol. Sci. An article not in an issue yet has none to find,
 * and one that can't be looked up stays as it is.
 */
async function withNumbers(refs: LibReference[], lookup: (doi: string) => Promise<Pick<Reference, 'pages'>>): Promise<LibReference[]> {
  const out = [...refs], want = refs.flatMap((r, i) => (r.doi && r.volume && !r.pages ? [i] : [])).slice(0, NUMBERS_MOST);
  // bounded: one step for each NUMBERS_AT_ONCE of at most NUMBERS_MOST references
  for (let i = 0; i < want.length; i += NUMBERS_AT_ONCE) {
    const at = want.slice(i, i + NUMBERS_AT_ONCE);
    const got = await Promise.all(at.map((k) => lookup(refs[k].doi!).catch(() => null)));
    // (none of these got an answer: the rest isn't waited for)
    if (got.every((g) => !g)) break;
    at.forEach((k, j) => { const pages = got[j]?.pages; if (pages) out[k] = { ...out[k], pages }; });
  }
  return out;
}

/** Look PubMed ids up (several at once). `lookup`: a DOI on Crossref (fetchDoi), for what PubMed leaves out. Throws with a message to show. */
export async function fetchPubmed(pmids: string[], get: WebGet, lookup?: (doi: string) => Promise<Pick<Reference, 'pages'>>): Promise<LibReference[]> {
  if (!pmids.length) throw new Error('Type a PubMed ID (PMID), such as 31234567.');
  let data: Json;
  try {
    data = JSON.parse(await get(PUBMED_SUMMARY + pmids.join(','))) as Json;
  } catch (e) {
    // (the reason as a sentence of its own: "Failed to fetch." then the question)
    const why = (e instanceof Error ? e.message : String(e)).trim();
    throw new Error(`Could not reach PubMed${why ? `: ${why}${/[.!?]$/.test(why) ? '' : '.'}` : '.'} Are you online?`);
  }
  const result = (data.result ?? {}) as Json;
  const out: LibReference[] = [];
  for (const uid of arr(result.uids).map(str)) {
    const d = result[uid] as Json | undefined;
    if (d && !d.error) out.push(fromPubmed(uid, d));
  }
  if (!out.length) throw new Error(`PubMed has no article with ${pmids.length === 1 ? 'that ID' : 'those IDs'} (${pmids.join(', ')}).`);
  return lookup ? withNumbers(out, lookup) : out;
}

// ---------------------------------------------------------------- Zotero

export const ZOTERO_API = 'https://api.zotero.org';

/** How this computer reads your Zotero library (kept on this computer only). */
export interface ZoteroLink {
  /** "users/123456" or "groups/98765". */
  library: string;
  key: string;
  /** The highest item version brought in (the next sync asks only for newer ones). */
  version: number;
}

/** "123456", "users/123456", "groups/98765" or a group's link (zotero.org/groups/98765/its-name/items) as the library's path; null when it isn't one. */
export function zoteroLibrary(text: string): string | null {
  const t = trimEndChars(text.trim().replace(/^https?:\/\/(?:www\.)?zotero\.org\//, ''), '/');
  if (/^\d+$/.test(t)) return `users/${t}`;
  const m = /^(users|groups)\/(\d+)(?:\/|$)/.exec(t);
  return m ? `${m[1]}/${m[2]}` : null;
}

const ZOTERO_TYPES: Record<string, RefType> = { journalArticle: 'article', book: 'book', bookSection: 'chapter', thesis: 'thesis', webpage: 'web', blogPost: 'web' };

/**
 * A Zotero item as a library reference (`known`: the reference it was brought in as before, which keeps its id,
 * PDF and own tags; `others`: collections brought in from another Zotero library, or from one that isn't known, which it stays in).
 */
export function fromZotero(item: Json, collections: Map<string, string>, known?: LibReference, others: ReadonlySet<string> = new Set()): LibReference {
  const d = (item.data ?? {}) as Json;
  const type = ZOTERO_TYPES[str(d.itemType)] ?? 'misc';
  const named = (...kinds: string[]) => (arr(d.creators) as Json[])
    .filter((c) => kinds.includes(str(c.creatorType)))
    .map((c) => (!str(c.lastName) ? groupAuthor(str(c.name)) : personAuthor(str(c.lastName), str(c.firstName))))
    .filter(Boolean);
  // (who made it, by the name Zotero has for that in each type of item; a chapter's editors didn't write it:
  // they, then its contributors, stand in only when it names no author)
  const authors = [named('author', 'inventor', 'programmer', 'presenter', 'artist', 'director', 'performer', 'podcaster', 'interviewee', 'cartographer', 'sponsor', ''), named('editor'), named('contributor')].find((l) => l.length) ?? [];
  const year = /\b(\d{4})\b/.exec(str(d.date))?.[1] ?? '';
  const journal = type === 'chapter' ? str(d.bookTitle)
    : str(d.journalAbbreviation) || str(d.publicationTitle) || str(d.proceedingsTitle) || str(d.encyclopediaTitle) || str(d.dictionaryTitle) || str(d.blogTitle) || str(d.websiteTitle)
      || str(d.forumTitle) || str(d.programTitle) || str(d.code) || str(d.reporter);
  const base = cleanRef({
    id: known?.id, type, authors, title: untagged(str(d.title)), journal: untagged(journal), year,
    volume: str(d.volume), issue: str(d.issue), pages: str(d.pages), doi: str(d.DOI) || (/\bDOI:\s*(\S+)/i.exec(str(d.extra))?.[1] ?? ''),
    url: str(d.url), publisher: untagged(str(type === 'thesis' ? d.university : d.publisher)),
    // (a note is typed here: Zotero's own notes are items of their own, not brought in)
    note: known?.note,
  });
  const zTags = [...new Set((arr(d.tags) as Json[]).map((t) => str(t.tag)).filter(Boolean))];
  const cols = arr(d.collections).map(str).map((k) => collections.get(k)).filter((x): x is string => !!x);
  // tags and collections added here stay; Zotero's are brought up to date (a tag taken off there
  // goes here too: the tags brought in last time are known, so the rest were added here)
  const keptCols = (known?.collections ?? []).filter((c) => !c.startsWith('z-') || others.has(c));
  const wasZotero = known?.zotero?.tags;
  const keptTags = (known?.tags ?? []).filter((t) => !wasZotero || !wasZotero.includes(t) || zTags.includes(t));
  return cleanLibRef({
    ...known, ...base,
    tags: [...new Set([...keptTags, ...zTags])],
    collections: [...new Set([...keptCols, ...cols])],
    abstract: str(d.abstractNote) || known?.abstract,
    zotero: { key: str(item.key), version: Number(item.version) || 0, library: '', tags: zTags },
    added: known?.added ?? Date.now(), modified: Date.now(),
  });
}

/**
 * The id each Zotero collection has here, by its key: "z-" and the key, so a second sync finds it. A
 * key is its library's own, so where another library's collection has that id already (`had`), it is
 * "z-", the library and the key.
 */
function collectionIds(list: Json[], had: LibCollection[], library?: string): Map<string, string> {
  const byId = new Map(had.map((c) => [c.id, c]));
  return new Map(list.map((c) => {
    const key = str(c.key), short = `z-${key}`, long = zoteroLongId(library ?? '', short);
    const owner = byId.get(short)?.zotero;
    const taken = !!library && (byId.has(long) || (!!owner && owner !== library && owner !== UNKNOWN_LIBRARY));
    return [key, taken ? long : short];
  }));
}

/** Zotero's collections as library collections, with the ids they have here (`ids`, collectionIds). */
export function zoteroCollections(list: Json[], now = Date.now(), library?: string, ids = collectionIds(list, [], library)): LibCollection[] {
  const idOf = (key: string) => ids.get(key) ?? `z-${key}`;
  return list.map((c) => {
    const d = (c.data ?? {}) as Json;
    const parent = str(d.parentCollection);
    return { id: idOf(str(c.key)), name: str(d.name) || 'Zotero collection', kind: 'references' as const, ...(parent && parent !== 'false' ? { parent: idOf(parent) } : {}), modified: now, ...(library ? { zotero: library } : {}) };
  });
}

/** A message with the key taken out wherever it shows (as typed or as it is written in an address). */
function hideKey(text: string, key: string): string {
  const k = key.trim();
  if (!k) return text;
  return text.split(k).join('…').split(encodeURIComponent(k)).join('…');
}

/** More items than any Zotero library has: where the reading of its pages stops. */
const ZOTERO_MOST = 1_000_000;

/** Read every page of a Zotero list (it gives at most 100 at a time). */
async function zoteroAll(base: string, link: ZoteroLink, query: string, get: WebGet): Promise<Json[]> {
  const out: Json[] = [];
  const had = new Set<string>();
  // (up to and with the page after the last: a library of just so many items is read whole)
  for (let start = 0; start <= ZOTERO_MOST; start += 100) {
    // (the key goes in Zotero's own header, so it is never part of an address shown in a message or kept in a log)
    const url = `${ZOTERO_API}/${link.library}/${base}?format=json&limit=100&start=${start}${query}`;
    let page: unknown;
    try {
      page = JSON.parse(await get(url, { 'Zotero-API-Key': link.key }));
    } catch (e) {
      const why = hideKey(e instanceof Error ? e.message : String(e), link.key);
      throw new Error(/\b40[13]\b/.test(why) ? 'Zotero refused the key: check it at zotero.org/settings/keys (it needs "Allow library access") and the library number.' : `Could not reach Zotero: ${why}`);
    }
    if (!Array.isArray(page)) throw new Error('Zotero sent something other than a list of items. Try again later.');
    const items = page as Json[];
    // (a server that gives the same pages again and again would be asked ten thousand times)
    const keys = items.flatMap((x) => { const k = (x as { key?: unknown } | null)?.key; return typeof k === 'string' ? [k] : []; }), before = had.size;
    for (const k of keys) had.add(k);
    if (items.length >= 100 && keys.length === items.length && had.size === before) throw new Error('Zotero sent the same page of its list twice, so nothing was brought in. Try again later.');
    out.push(...items);
    if (items.length < 100) return out;
  }
  // (a part of them is never taken for all: the next sync would ask only for what is newer)
  throw new Error(`Zotero lists more than ${ZOTERO_MOST.toLocaleString('en-US')} items, too many to bring in.`);
}

/** What a sync changed. */
export interface ZoteroSync { lib: LibraryData; added: number; updated: number; version: number }

/** What Zotero has that is new or changed since the last sync, as read from it. */
export interface ZoteroChanges { collections: Json[]; items: Json[] }

/** Read what is new or changed in Zotero since the last sync (the slow part: pages over the network). */
export async function fetchZotero(link: ZoteroLink, get: WebGet): Promise<ZoteroChanges> {
  const collections = await zoteroAll('collections', link, '', get);
  const items = await zoteroAll('items', link, `&itemType=${encodeURIComponent('-attachment || note || annotation')}${link.version ? `&since=${link.version}` : ''}`, get);
  return { collections, items };
}

export { UNKNOWN_LIBRARY };

/** The Zotero link kept on this computer can be opened but not read as one: trying again won't help, connecting again does. */
export class DamagedZoteroLinkError extends Error {}

/** The Zotero link from its file's text (null when none is kept). One cut short or changed by hand throws DamagedZoteroLinkError, never taken for none. */
export function parseZoteroLink(text: string | null): ZoteroLink | null {
  if (text === null) return null;
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { throw new DamagedZoteroLinkError('damaged, cut short'); }
  if (raw === null) return null;
  const { library, key, version } = raw as Partial<Record<keyof ZoteroLink, unknown>>;
  if (typeof library !== 'string' || typeof key !== 'string') throw new DamagedZoteroLinkError('damaged');
  return { library, key, version: typeof version === 'number' && Number.isFinite(version) ? version : 0 };
}

/**
 * Bring what was read from Zotero into the library as it is now (call it at the moment of the
 * change, so edits made while Zotero was being read stay): items (not notes or the attachments
 * themselves) become references, Zotero's collections become collections. A reference brought in
 * before is updated in place (its PDF and the tags added here stay). `lastLibrary`: the Zotero
 * library synced last on this computer (null: none, or not known): references that don't say their
 * library are taken as its own. It never decides whose a collection is.
 */
export function applyZotero(lib: LibraryData, got: ZoteroChanges, link: ZoteroLink, now = Date.now(), lastLibrary: string | null = link.library): ZoteroSync {
  const colIds = collectionIds(got.collections, lib.collections, link.library);
  const cols = zoteroCollections(got.collections, now, link.library, colIds);
  // (an item's key is its library's own: a reference from another library that has the same key is another
  // paper. One brought in before the library was recorded is the library synced last's; with none known, its key decides)
  const libraryOf = (r: LibReference): string => r.zotero!.library || (lastLibrary ?? '');
  const byKey = new Map<string, LibReference>();
  for (const r of lib.references) {
    if (!r.zotero?.key) continue;
    const from = libraryOf(r);
    // (one that says it is this library's goes before one only taken for it)
    if (r.zotero.library === link.library || ((!from || from === link.library) && !byKey.has(r.zotero.key))) byKey.set(r.zotero.key, r);
  }
  // (only this Zotero library's collections can be gone from it: one synced before from another library is not gone
  // because this one hasn't it. One brought in before the library was recorded is never deleted on a guess, whatever
  // the references in it say (any can have been put there by hand): it is recorded as no known library's, so no later
  // sync takes it for its own either, until one brings it in again.)
  const mine = (c: LibCollection) => c.zotero === link.library;
  const colOf = new Map(cols.map((c) => [c.id, c]));
  const gone = lib.collections.filter((c) => c.id.startsWith('z-') && mine(c) && !colOf.has(c.id)), goneNow = new Set(gone);
  /** The other libraries' collections, which stay: a reference of this one put in them stays in them. */
  const others = new Set(lib.collections.filter((c) => c.id.startsWith('z-') && !mine(c) && !colOf.has(c.id)).map((c) => c.id));
  /** Zotero items already counted in this sync (paging can list an item twice when it changes between pages). */
  const counted = new Set<string>();
  let added = 0, updated = 0, version = link.version;
  const refs = lib.references.slice();
  const ids = new Set(refs.map((r) => r.id));
  // (where each reference is, and those of each DOI not from Zotero, first to last: looked up, not searched for, for each item)
  const placeOf = new Map(refs.map((r, i) => [r, i]));
  const byDoi = new Map<string, LibReference[]>();
  for (const r of refs) {
    const doi = r.zotero ? '' : r.doi.toLowerCase(), had = byDoi.get(doi);
    if (had) had.push(r); else if (doi) byDoi.set(doi, [r]);
  }
  for (const item of got.items) {
    version = Math.max(version, Number(item.version) || 0);
    const key = str(item.key);
    const known = byKey.get(key);
    // the same paper already in the library (by DOI): it becomes the Zotero item's, keeping what it had here
    const doi = known ? '' : fromZotero(item, colIds).doi.toLowerCase();
    const same = doi ? byDoi.get(doi)?.shift() : undefined;
    const was = known ?? same;
    const r = fromZotero(item, colIds, was, others);
    r.zotero = { ...r.zotero!, key, version: Number(item.version) || 0, library: link.library };
    const place = (was && placeOf.get(was)) ?? -1;
    if (place >= 0) refs[place] = r;
    else {
      // (two references with one id would be saved as one)
      if (ids.has(r.id)) r.id = newRefId(ids);
      ids.add(r.id);
      refs.push(r);
    }
    placeOf.set(r, place >= 0 ? place : refs.length - 1);
    byKey.set(key, r);
    if (!counted.has(key)) {
      counted.add(key);
      if (was) updated++; else added++;
    }
  }
  const known = new Map(lib.collections.map((c) => [c.id, c]));
  const collections = lib.collections.filter((c) => !goneNow.has(c)).map((c) => {
    const own = colOf.get(c.id);
    if (own) return own;
    // (a change like any other, just newer than the one kept on disk: at the same time as it, the save's merge
    // would keep that one, without its library, and the next sync would take it for this library's)
    return !c.zotero && c.id.startsWith('z-') ? { ...c, zotero: UNKNOWN_LIBRARY, modified: c.modified + 1 } : c;
  });
  // (and so for the references that don't say their library: the one synced last, when it is another)
  if (lastLibrary && lastLibrary !== link.library) {
    refs.forEach((r, i) => { if (r.zotero && !r.zotero.library) refs[i] = { ...r, zotero: { ...r.zotero, library: lastLibrary }, modified: r.modified + 1 }; });
  }
  for (const c of cols) if (!known.has(c.id)) collections.push(c);
  // (nor is a reference left in one that is gone, now or in an earlier sync: it would be in a collection nothing shows, and not among those in none)
  const there = new Set(collections.map((c) => c.id)), lost = (id: string) => id.startsWith('z-') && !there.has(id);
  refs.forEach((r, i) => {
    if (!r.collections?.some(lost)) return;
    const { collections: was, ...rest } = r, left = was!.filter((c) => !lost(c));
    refs[i] = { ...rest, ...(left.length ? { collections: left } : {}), modified: r.modified + 1 };
  });
  // collections Zotero no longer has are marked deleted, so the next save's merge doesn't bring them back
  const deleted = { ...lib.deleted };
  // (under both its ids: the short one may be another library's collection on another computer, which this mark is not of)
  for (const c of gone) {
    deleted[c.id] = Math.max(now, c.modified);
    if (!c.id.startsWith(`z-${link.library}-`)) deleted[zoteroLongId(link.library, c.id)] = deleted[c.id];
  }
  return { lib: { ...lib, references: refs, collections, deleted }, added, updated, version };
}

/** Read Zotero and bring what changed into `lib` (see fetchZotero and applyZotero). */
export async function syncZotero(lib: LibraryData, link: ZoteroLink, get: WebGet, now = Date.now()): Promise<ZoteroSync> {
  return applyZotero(lib, await fetchZotero(link, get), link, now);
}
