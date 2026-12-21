// References from online services into the library: PubMed (by PubMed id, through NCBI's
// public E-utilities) and Zotero (your Zotero library, through Zotero's public web API, read
// with an API key you make at zotero.org/settings/keys). Zotero is read, never written: Sync
// brings in what is new or changed there since the last sync, into collections named as
// Zotero's.

import { cleanRef, type RefType } from '../document/references';
import { cleanLibRef, type LibCollection, type LibraryData, type LibReference } from './library';

/** Read a web address's text (the desktop app reads it itself; a browser where the site allows it). */
/** Read an address as text, with these request headers (an API key goes in one, never in the address). */
export type WebGet = (url: string, headers?: Record<string, string>) => Promise<string>;

type Json = Record<string, unknown>;
const str = (v: unknown): string => (typeof v === 'string' || typeof v === 'number' ? String(v) : '');
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

// ---------------------------------------------------------------- PubMed

export const PUBMED_SUMMARY = 'https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi?db=pubmed&retmode=json&id=';

/**
 * PubMed ids in text: "31234567", "PMID: 31234567", "PMIDs 31234567 and 31234568", "PubMed ID
 * 31234567", a pubmed.ncbi.nlm.nih.gov or ncbi.nlm.nih.gov/pubmed link (or ?pmid=), several at once.
 * Text that marks its ids gives only those (and the ids listed straight after a mark), so a pasted
 * citation's year, volume and pages aren't taken for ids. Unmarked text gives a list of bare
 * numbers, or else only the numbers long enough to be a PMID (7 to 9 digits).
 */
export function parsePmids(text: string): string[] {
  const out: string[] = [];
  const add = (id: string) => { if (!out.includes(id)) out.push(id); };
  const marked = /(?:pubmed\.ncbi\.nlm\.nih\.gov\/|ncbi\.nlm\.nih\.gov\/pubmed\/|[?&]pmid=|\bPMIDs?\b[:#]?\s*|\bPub[Mm]ed\s+IDs?\b[:#]?\s*)(\d{1,9}(?:\s*(?:,|;|&|\band\b)?\s*\d{1,9}\b)*)/gi;
  for (const m of text.matchAll(marked)) for (const id of m[1].match(/\d{1,9}/g) ?? []) add(id);
  if (out.length) return out;
  // no marks: ids alone, separated by commas, semicolons, "and", spaces or new lines
  // (only trailing punctuation goes: a number in brackets, such as a year, means the text is not a list)
  const parts = text.split(/[\s,;]+|\band\b/).map((p) => p.replace(/[.:]+$/, '')).filter(Boolean);
  if (parts.length && parts.every((p) => /^\d{1,9}$/.test(p))) parts.forEach(add);
  else for (const p of parts) { const bare = p.replace(/^[([]+|[)\]]+$/g, ''); if (/^\d{7,9}$/.test(bare)) add(bare); }
  return out;
}

/** "Smith JA" (PubMed's way) as "Smith, J. A."; a group's name stays as it is. */
export function pubmedAuthor(name: string): string {
  const m = /^(.+?)\s+([A-Z]{1,4})$/.exec(name.trim());
  if (!m) return name.trim();
  return `${m[1]}, ${m[2].split('').map((c) => `${c}.`).join(' ')}`;
}

/** A reference from PubMed's summary of an article. */
export function fromPubmed(uid: string, d: Json): LibReference {
  const ids = arr(d.articleids) as Json[];
  const doi = str(ids.find((x) => str(x.idtype) === 'doi')?.value);
  const year = /\b(\d{4})\b/.exec(str(d.pubdate) || str(d.epubdate))?.[1] ?? '';
  // (a group's name, PubMed's CollectiveName, stays as it is: "ATLAS Collaboration CERN" is no one's initials)
  const authors = (arr(d.authors) as Json[]).map((a) => (str(a.authtype) === 'CollectiveName' ? str(a.name).trim() : pubmedAuthor(str(a.name)))).filter(Boolean);
  const title = str(d.title).replace(/\.$/, '');
  const r = cleanLibRef({ ...cleanRef({ type: 'article', authors, title, journal: str(d.source), year, volume: str(d.volume), issue: str(d.issue), pages: str(d.pages), doi }), pmid: uid });
  return r;
}

/** Look PubMed ids up (several at once). Throws with a message to show. */
export async function fetchPubmed(pmids: string[], get: WebGet): Promise<LibReference[]> {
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
  return out;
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
  const t = text.trim().replace(/^https?:\/\/(?:www\.)?zotero\.org\//, '').replace(/\/+$/, '');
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
  const authors = (arr(d.creators) as Json[])
    .filter((c) => ['author', 'editor', 'contributor', 'inventor'].includes(str(c.creatorType)) || !str(c.creatorType))
    .map((c) => (str(c.lastName) ? `${str(c.lastName)}, ${str(c.firstName)}`.replace(/,\s*$/, '') : str(c.name)))
    .filter(Boolean);
  const year = /\b(\d{4})\b/.exec(str(d.date))?.[1] ?? '';
  const journal = type === 'chapter' ? str(d.bookTitle) : str(d.journalAbbreviation) || str(d.publicationTitle) || str(d.websiteTitle);
  const base = cleanRef({
    id: known?.id, type, authors, title: str(d.title), journal, year,
    volume: str(d.volume), issue: str(d.issue), pages: str(d.pages), doi: str(d.DOI) || (/\bDOI:\s*(\S+)/i.exec(str(d.extra))?.[1] ?? ''),
    url: str(d.url), publisher: type === 'thesis' ? str(d.university) : str(d.publisher),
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

/** Zotero's collections as library collections ("z-" and Zotero's key, so a second sync finds them). */
export function zoteroCollections(list: Json[], now = Date.now(), library?: string): LibCollection[] {
  return list.map((c) => {
    const d = (c.data ?? {}) as Json;
    const parent = str(d.parentCollection);
    return { id: `z-${str(c.key)}`, name: str(d.name) || 'Zotero collection', kind: 'references' as const, ...(parent && parent !== 'false' ? { parent: `z-${parent}` } : {}), modified: now, ...(library ? { zotero: library } : {}) };
  });
}

/** A message with the key taken out wherever it shows (as typed or as it is written in an address). */
function hideKey(text: string, key: string): string {
  const k = key.trim();
  if (!k) return text;
  return text.split(k).join('…').split(encodeURIComponent(k)).join('…');
}

/** Read every page of a Zotero list (it gives at most 100 at a time). */
async function zoteroAll(base: string, link: ZoteroLink, query: string, get: WebGet): Promise<Json[]> {
  const out: Json[] = [];
  for (let start = 0; start < 100000; start += 100) {
    // (the key goes in Zotero's own header, so it is never part of an address shown in a message or kept in a log)
    const url = `${ZOTERO_API}/${link.library}/${base}?format=json&limit=100&start=${start}${query}`;
    let page: unknown;
    try {
      page = JSON.parse(await get(url, { 'Zotero-API-Key': link.key }));
    } catch (e) {
      const why = hideKey(e instanceof Error ? e.message : String(e), link.key);
      throw new Error(/\b40[13]\b/.test(why) ? 'Zotero refused the key: check it at zotero.org/settings/keys (it needs "Allow library access") and the library number.' : `Could not reach Zotero: ${why}`);
    }
    const items = arr(page) as Json[];
    out.push(...items);
    if (items.length < 100) break;
  }
  return out;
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

/** The owner recorded for a collection brought in from Zotero before libraries were recorded, when its library can't be known. */
export const UNKNOWN_LIBRARY = 'unknown';

/**
 * Bring what was read from Zotero into the library as it is now (call it at the moment of the
 * change, so edits made while Zotero was being read stay): items (not notes or the attachments
 * themselves) become references, Zotero's collections become collections. A reference brought in
 * before is updated in place (its PDF and the tags added here stay). `lastLibrary`: the Zotero
 * library synced last on this computer (null: none, or not known): references that don't say their
 * library are taken as its own. It never decides whose a collection is.
 */
export function applyZotero(lib: LibraryData, got: ZoteroChanges, link: ZoteroLink, now = Date.now(), lastLibrary: string | null = link.library): ZoteroSync {
  const cols = zoteroCollections(got.collections, now, link.library);
  const colIds = new Map(cols.map((c) => [c.id.slice(2), c.id]));
  // (an item's key is its library's own: a reference from another library that has the same key is another
  // paper. One brought in before the library was recorded is the library synced last's; with none known, its key decides)
  const libraryOf = (r: LibReference): string => r.zotero!.library || (lastLibrary ?? '');
  const byKey = new Map<string, LibReference>();
  for (const r of lib.references) {
    if (!r.zotero?.key) continue;
    const from = libraryOf(r);
    if (from === link.library || (!from && !byKey.has(r.zotero.key))) byKey.set(r.zotero.key, r);
  }
  // (only this Zotero library's collections can be gone from it: one synced before from another library is not gone
  // because this one hasn't it. For one brought in before the library was recorded, only references in it that say
  // their library, all the same one, tell whose it is. With none that do it is never deleted on a guess: it is
  // recorded as no known library's, so no later sync takes it for its own either, until one brings it in again.)
  const legacyOwner = (c: LibCollection): string | null => {
    if (c.zotero || !c.id.startsWith('z-')) return null;
    const from = new Set(lib.references.filter((r) => r.zotero?.library && r.collections?.includes(c.id)).map((r) => r.zotero!.library));
    return from.size === 1 ? [...from][0] : UNKNOWN_LIBRARY;
  };
  const mine = (c: LibCollection) => (c.zotero ?? legacyOwner(c)) === link.library;
  const gone = lib.collections.filter((c) => c.id.startsWith('z-') && mine(c) && !cols.some((x) => x.id === c.id));
  /** The other libraries' collections, which stay: a reference of this one put in them stays in them. */
  const others = new Set(lib.collections.filter((c) => c.id.startsWith('z-') && !mine(c) && !cols.some((x) => x.id === c.id)).map((c) => c.id));
  /** Zotero items already counted in this sync (paging can list an item twice when it changes between pages). */
  const counted = new Set<string>();
  let added = 0, updated = 0, version = link.version;
  const refs = lib.references.slice();
  for (const item of got.items) {
    version = Math.max(version, Number(item.version) || 0);
    const key = str(item.key);
    const known = byKey.get(key);
    // the same paper already in the library (by DOI): it becomes the Zotero item's, keeping what it had here
    const doi = known ? '' : fromZotero(item, colIds).doi.toLowerCase();
    const same = doi ? refs.find((x) => !x.zotero && x.doi.toLowerCase() === doi) : undefined;
    const was = known ?? same;
    const r = fromZotero(item, colIds, was, others);
    r.zotero = { ...r.zotero!, key, version: Number(item.version) || 0, library: link.library };
    const at = was ? refs.indexOf(was) : -1;
    if (at >= 0) refs[at] = r;
    else refs.push(r);
    byKey.set(key, r);
    if (!counted.has(key)) {
      counted.add(key);
      if (was) updated++; else added++;
    }
  }
  const known = new Map(lib.collections.map((c) => [c.id, c]));
  const collections = lib.collections.filter((c) => !gone.includes(c)).map((c) => {
    const own = cols.find((x) => x.id === c.id);
    if (own) return own;
    const owner = legacyOwner(c);
    // (a change like any other, just newer than the one kept on disk: at the same time as it, the save's merge
    // would keep that one, without its library, and the next sync would take it for this library's)
    return owner ? { ...c, zotero: owner, modified: c.modified + 1 } : c;
  });
  // (and so for the references that don't say their library: the one synced last, when it is another)
  if (lastLibrary && lastLibrary !== link.library) {
    refs.forEach((r, i) => { if (r.zotero && !r.zotero.library) refs[i] = { ...r, zotero: { ...r.zotero, library: lastLibrary }, modified: r.modified + 1 }; });
  }
  for (const c of cols) if (!known.has(c.id)) collections.push(c);
  // collections Zotero no longer has are marked deleted, so the next save's merge doesn't bring them back
  const deleted = { ...lib.deleted };
  for (const c of gone) deleted[c.id] = Math.max(now, c.modified);
  return { lib: { ...lib, references: refs, collections, deleted }, added, updated, version };
}

/** Read Zotero and bring what changed into `lib` (see fetchZotero and applyZotero). */
export async function syncZotero(lib: LibraryData, link: ZoteroLink, get: WebGet, now = Date.now()): Promise<ZoteroSync> {
  return applyZotero(lib, await fetchZotero(link, get), link, now);
}
