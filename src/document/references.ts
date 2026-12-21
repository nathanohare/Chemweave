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

import type { TextRun } from '../model';
import { DEFAULT_STYLE, citeFormat, type CiteFormat } from './cite-styles';
import type { RefLink } from './live-cites';
import { mathSymbol } from './math';
import { after } from '../regex-behind';
import { charOfNumber } from '../text/char-number';
import { withoutBom } from '../text/bom';

export type RefType = 'article' | 'book' | 'chapter' | 'thesis' | 'web' | 'misc';

/** What each kind of reference is called. */
export const REF_TYPES: Record<RefType, string> = {
  article: 'Journal article', book: 'Book', chapter: 'Book chapter', thesis: 'Thesis', web: 'Web page', misc: 'Other',
};

export interface Reference {
  /** Never changes (citations point to it): "r-1a2b3c". */
  id: string;
  type: RefType;
  /** One per author, "Last, First" ("Fulmer, Gregory R."). A name without a comma (a group) is printed as it is. */
  authors: string[];
  title: string;
  /** The journal (abbreviated, as printed: Org. Lett.), or for a chapter the book's title. */
  journal: string;
  year: string;
  volume: string;
  issue: string;
  /** With an en dash (2176–2179), or an article number. */
  pages: string;
  doi: string;
  url: string;
  /** A book's publisher, or a thesis's university. */
  publisher: string;
  note: string;
  /** The bibliography's text for this reference typed over the automatic one (plain text). */
  typed?: string;
  /** The item in Zotero's, Mendeley's or EndNote's library it came from (see live-cites.ts). */
  live?: RefLink;
}

/** A journal style's id (a key of CITE_PRESETS: 'acs', 'rsc'…). */
export type CiteStyle = string;

const TEXT_FIELDS = ['title', 'journal', 'year', 'volume', 'issue', 'pages', 'doi', 'url', 'publisher', 'note'] as const;

export const CROSSREF_URL = 'https://api.crossref.org/works/';

/** A problem to tell the person about, in plain words. */
export class ReferenceError extends Error {}

// ---------------------------------------------------------------- the data

/** A new id no reference in `taken` has. */
export function newRefId(taken: Iterable<string> = []): string {
  const used = new Set(taken);
  for (;;) {
    const id = 'r-' + Math.floor(Math.random() * 0x1000000).toString(16).padStart(6, '0');
    if (!used.has(id)) return id;
  }
}

/** An empty reference. */
export function blankRef(type: RefType = 'article', id = newRefId()): Reference {
  return { id, type, authors: [], title: '', journal: '', year: '', volume: '', issue: '', pages: '', doi: '', url: '', publisher: '', note: '' };
}

/**
 * A reference with every field there and tidied (always a new object): authors one per entry,
 * the DOI without its doi.org link, page ranges with an en dash. Anything of the wrong kind
 * (from a damaged file) falls back to empty rather than stopping the document from opening.
 */
export function cleanRef(r: Partial<Record<keyof Reference, unknown>>): Reference {
  const type = typeof r.type === 'string' && Object.hasOwn(REF_TYPES, r.type) ? (r.type as RefType) : 'article';
  const id = r.id !== undefined && r.id !== null && r.id !== '' && typeof r.id !== 'object' ? String(r.id) : newRefId();
  const out = blankRef(type, id);
  let authors = r.authors;
  if (typeof authors === 'string') authors = authors.split(/\s*;\s*|\s+and\s+|\n/);
  out.authors = Array.isArray(authors) ? authors.filter((a) => a !== null && a !== undefined).map((a) => String(a).trim()).filter(Boolean) : [];
  for (const f of TEXT_FIELDS) {
    const v = r[f];
    out[f] = v === null || v === undefined || typeof v === 'object' ? '' : String(v).trim();
  }
  out.doi = normaliseDoi(out.doi);
  out.pages = out.pages.replace(after(/\s*-+\s*(?=\d)/g, /\d/), '–');
  if (typeof r.typed === 'string') out.typed = r.typed;
  const live = r.live as RefLink | undefined;
  if (live && typeof live === 'object' && typeof live.app === 'string' && (typeof live.id === 'string' || typeof live.id === 'number')) out.live = { ...live, id: String(live.id) };
  return out;
}

/** "https://doi.org/10.1021/OM100106E " → "10.1021/OM100106E". */
export function normaliseDoi(text: string): string {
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
export function splitDois(text: string): string[] {
  const out: string[] = [];
  for (const word of (text ?? '').split(/\s+/)) {
    for (const part of word.split(/[,;](?=(?:https?:\/\/|doi:|10\.))/i)) {
      const doi = part.replace(/[,;]+$/, '');
      if (doi) out.push(doi);
    }
  }
  return out;
}

/** What stands for the authors a list leaves out, as its last author. */
const ET_AL = 'et al.';
/** The authors named, and whether the list ends with "et al." for the rest. */
export function namedAuthors(authors: string[]): { named: string[]; more: boolean } {
  const more = authors.length > 1 && /^et al\.?$/i.test(authors[authors.length - 1].trim());
  return { named: more ? authors.slice(0, -1) : authors, more };
}

/** A person's family name ("Fulmer" from "Fulmer, Gregory R."). */
export function surname(author: string): string {
  const a = author.trim();
  if (a.includes(',')) return a.split(',')[0].trim();
  const parts = a.split(/\s+/);
  return parts[parts.length - 1] ?? '';
}

/** "Fulmer 2010", "Fulmer & Miller 2010" or "Smith et al. 2020": how a reference is named in lists. */
export function shortLabel(r: Reference): string {
  const { named, more } = namedAuthors(r.authors);
  const names = named.map(surname).filter(Boolean);
  const who = !names.length ? (r.title || 'Untitled').slice(0, 30)
    : names.length === 1 && !more ? names[0]
      : names.length === 2 && !more ? `${names[0]} & ${names[1]}`
        : `${names[0]} et al.`;
  return `${who} ${r.year}`.trim();
}

/** One line for lists: who and when, journal and volume, pages, and the title. */
export function describe(r: Reference): string {
  const bits = [shortLabel(r)];
  const where = [r.journal, r.volume].filter(Boolean).join(' ');
  if (where) bits.push(where);
  if (r.pages) bits.push(r.pages);
  return bits.join(', ') + (r.title ? ` — ${r.title}` : '');
}

const titleKey = (r: Pick<Reference, 'title'>) => r.title.trim().toLowerCase();
const doiKey = (r: Pick<Reference, 'doi'>) => normaliseDoi(r.doi).toLowerCase();

/** A reference already in the list that is the same one: the same DOI, or without a DOI the same title and year. */
export function findDuplicate(refs: Reference[], r: Reference): Reference | null {
  const doi = doiKey(r);
  for (const x of refs) {
    if (doi && doiKey(x) === doi) return x;
    if (!doi && r.title.trim() && titleKey(x) === titleKey(r) && x.year === r.year) return x;
  }
  return null;
}

/** `findDuplicate` against one list, made quicker for asking about many references: true when a reference is already in `refs`. */
export function duplicateFinder(refs: Reference[]): (r: Reference) => boolean {
  const dois = new Set<string>();
  const titles = new Set<string>();
  for (const x of refs) {
    const d = doiKey(x);
    if (d) dois.add(d);
    titles.add(`${titleKey(x)}\u0000${x.year}`);
  }
  return (r) => {
    const d = doiKey(r);
    return d ? dois.has(d) : !!r.title.trim() && titles.has(`${titleKey(r)}\u0000${r.year}`);
  };
}

/**
 * The references of `found` (an imported file) that are neither in `existing` nor earlier in
 * `found` (by the rules of findDuplicate), each with an id not used yet.
 */
export function newReferences(existing: Reference[], found: Reference[]): Reference[] {
  const dois = new Set<string>();
  const titles = new Set<string>();
  const ids = new Set<string>();
  const remember = (r: Reference) => {
    const d = doiKey(r);
    if (d) dois.add(d);
    if (r.title.trim()) titles.add(`${titleKey(r)}\u0000${r.year}`);
    ids.add(r.id);
  };
  existing.forEach(remember);
  const out: Reference[] = [];
  for (const raw of found) {
    const r = cleanRef(raw);
    const d = doiKey(r);
    if (d ? dois.has(d) : !!r.title.trim() && titles.has(`${titleKey(r)}\u0000${r.year}`)) continue;
    if (ids.has(r.id)) r.id = newRefId(ids);
    remember(r);
    out.push(r);
  }
  return out;
}

// ---------------------------------------------------------------- Crossref

type Json = Record<string, unknown>;
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown): string => (typeof v === 'string' || typeof v === 'number' ? String(v) : '');

/** Text without the HTML tags and entities Crossref titles can carry (<i>, <sub>, &amp;). */
function stripTags(text: string): string {
  // again until none is left, so a tag cut in two by another (<<i>i>) goes too
  let bare = text;
  for (let was = ''; was !== bare;) { was = bare; bare = bare.replace(/<[^<>]*>/g, ''); }
  return bare
    // (a number with no character, past the last one Unicode has, U+10FFFF, NUL or a surrogate half, is left as written)
    .replace(/&#x([0-9a-f]+);/gi, (m: string, h: string) => charOfNumber(parseInt(h, 16)) ?? m)
    .replace(/&#(\d+);/g, (m: string, d: string) => charOfNumber(Number(d)) ?? m)
    .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ').trim();
}

/**
 * A reference from Crossref's record of a DOI (the "message" of /works/<doi>). The journal is
 * its abbreviation (short-container-title) when Crossref has one, else its full name; an article
 * with no pages has its article number in their place.
 */
export function fromCrossref(m: Json): Reference {
  const ctype = str(m.type);
  const type: RefType = ({ 'journal-article': 'article', book: 'book', monograph: 'book', 'edited-book': 'book', 'book-chapter': 'chapter', dissertation: 'thesis', 'posted-content': 'misc' } as Record<string, RefType>)[ctype] ?? 'misc';
  const authors: string[] = [];
  for (const a of arr(m.author) as Json[]) {
    if (a && str(a.family)) authors.push(`${str(a.family)}, ${str(a.given)}`.trim().replace(/,$/, ''));
    else if (a && str(a.name)) authors.push(str(a.name));
  }
  const dated = [m['published-print'], m['published-online'], m.issued].find((d) => d && typeof d === 'object' && arr((d as Json)['date-parts']).length) as Json | undefined;
  const first = arr(arr(dated?.['date-parts'])[0])[0];
  const short = arr(m['short-container-title']).map(str).filter(Boolean);
  const full = arr(m['container-title']).map(str).filter(Boolean);
  return cleanRef({
    type, authors,
    title: stripTags(str(arr(m.title)[0])),
    journal: stripTags(short[0] ?? full[0] ?? ''),
    year: first ? str(first) : '',
    volume: str(m.volume), issue: str(m.issue), pages: str(m.page) || str(m['article-number']),
    doi: str(m.DOI),
    publisher: type === 'book' || type === 'chapter' ? str(m.publisher) : '',
  });
}

/**
 * Look a DOI up on Crossref (needs the internet). Crossref allows pages to ask it directly.
 * Throws a ReferenceError saying in plain words what went wrong.
 */
export async function fetchDoi(text: string, fetchFn: typeof fetch = fetch, timeoutMs = 15000): Promise<Reference> {
  const doi = normaliseDoi(text);
  if (!/^10\.\d{4,9}\/\S+$/.test(doi)) throw new ReferenceError(`"${doi}" is not a valid DOI format (DOIs start with 10.…/, such as 10.1000/xyz123).`);
  const url = CROSSREF_URL + encodeURIComponent(doi).replace(/%2F/gi, '/').replace(/%3A/gi, ':').replace(/%3B/gi, ';');
  const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = ctl ? setTimeout(() => ctl.abort(), timeoutMs) : null;
  let res: Response;
  try {
    res = await fetchFn(url, { signal: ctl?.signal, headers: { Accept: 'application/json' } });
  } catch {
    throw new ReferenceError('Could not connect to Crossref. Are you online? You can also enter the reference manually.');
  } finally {
    if (timer) clearTimeout(timer);
  }
  if (res.status === 404) throw new ReferenceError(`Crossref has no record of the DOI ${doi}. Check it, or enter the reference manually.`);
  if (!res.ok) throw new ReferenceError(`Crossref could not be reached (error ${res.status}). Try again later, or enter the reference manually.`);
  let data: Json;
  try {
    data = (await res.json()) as Json;
  } catch {
    throw new ReferenceError('Crossref sent an answer that could not be read.');
  }
  const m = data?.message;
  if (!m || typeof m !== 'object') throw new ReferenceError('Crossref sent an answer that could not be read.');
  return fromCrossref(m as Json);
}

// ---------------------------------------------------------------- BibTeX and RIS

const LATEX_ACCENTS: Record<string, string> = {
  "'": '́', '`': '̀', '^': '̂', '"': '̈', '~': '̃', c: '̧', v: '̌', '=': '̄',
  '.': '̇', u: '̆', H: '̋', k: '̨', r: '̊',
};
/** Named characters that aren't math symbols (those are math.ts's). */
const LATEX_NAMED: Record<string, string> = {
  textdegree: '°', degree: '°', textless: '<', textgreater: '>', textasciitilde: '~', textunderscore: '_', textbackslash: '\\', textquoteright: '’', textquoteleft: '‘',
  textquotedblright: '”', textquotedblleft: '“', textregistered: '®', texttrademark: '™', textellipsis: '…', dots: '…',
};
/** Letters as they are in print where the math ones are others. */
const PRINTED: Record<string, string> = { ϵ: 'ε', ϕ: 'φ' };
/** The character a LaTeX command stands for ("alpha", "textalpha", "upbeta", "times"), or undefined. */
function latexChar(name: string): string | undefined {
  if (Object.hasOwn(LATEX_NAMED, name)) return LATEX_NAMED[name];
  const s = mathSymbol(name) ?? mathSymbol(name.replace(/^(?:text|up)/, ''));
  return s && (PRINTED[s] ?? s);
}
/** Characters LaTeX has with a backslash before them, kept out of the way (as private-use characters) while the rest is read. */
const LATEX_ESCAPED = '%_#$&{}';
const LATEX_LETTERS: Record<string, string> = { o: 'ø', O: 'Ø', ss: 'ß', ae: 'æ', AE: 'Æ', l: 'ł', L: 'Ł', aa: 'å', AA: 'Å', i: 'ı' };

/**
 * BibTeX's LaTeX as plain text: {\"o} → ö, {\ss} → ß, -- → –, $\alpha$ → α, \% → %, and scripts
 * on the line ($_2$ → 2, $^{13}$C → 13C), other commands, math signs and braces dropped.
 */
export function delatex(text: string): string {
  let t = text.replace(/\\textendash\b\s?|--/g, '–').replace(/\\textemdash\b\s?/g, '—');
  t = t.replace(/\\~\{\}/g, '~').replace(/\\\\/g, ' ').replace(/\\([%_#$&{}])/g, (_m, c: string) => String.fromCharCode(0xe000 + LATEX_ESCAPED.indexOf(c))).replace(/\\[()]/g, '$');
  const accent = (_m: string, mark: string, a?: string, b?: string) => {
    const letter = (a ?? b ?? '') === '\\i' ? 'i' : (a ?? b ?? '');
    return (letter + (LATEX_ACCENTS[mark] ?? '')).normalize('NFC');
  };
  // a sign's mark may touch its letter (\'e); a letter's mark (\u, \v, \c, \H, \k, \r) needs a
  // brace or a space, as in LaTeX, or it is the start of a command's name (\url, \ce, \rm)
  t = t.replace(/\\(['`^"~=.])\s*(?:\{\s*(\\i|[A-Za-z])\s*\}|(\\i|[A-Za-z]))/g, accent);
  t = t.replace(/\\([uvcHkr])(?:\s*\{\s*(\\i|[A-Za-z])\s*\}|\s+(\\i|[A-Za-z]))/g, accent);
  t = t.replace(/\{?\\(ss|ae|AE|aa|AA|o|O|l|L)\}?(?![A-Za-z])/g, (_m, k: string) => LATEX_LETTERS[k]);
  // math, between two $ signs: they and the signs of its scripts go, and a space only ends a command's name (a lone $ is a dollar sign)
  // (two prices, $5 and $10, are no math: the second sign has a space before it and a digit after)
  const math = (all: string, m: string, at: number, whole: string) => (/\s$/.test(m) && /^\d/.test(whole.slice(at + all.length, at + all.length + 1)) ? all : m.replace(/\^\s*(?:\{\s*)?\\circ(?![A-Za-z])\s*\}?/g, '°').replace(/[\^_]/g, '')
    .replace(/\\([A-Za-z]+)\s*/g, (cmd, k: string) => latexChar(k) ?? cmd));
  t = t.replace(/\$\$?([^$]*)\$\$?/g, math);
  t = t.replace(/\\([A-Za-z]+)(\s*)/g, (_m, k: string, space: string) => { const c = latexChar(k); return c === undefined ? '' : c + space; });
  // small spaces, and marks that only say where a word may break
  t = t.replace(/\\[,;: ]/g, ' ').replace(/\\[-/!]/g, '');
  return t.replace(/[{}]/g, '').replace(/[\ue000-\ue006]/g, (c) => LATEX_ESCAPED[c.charCodeAt(0) - 0xe000]).replace(/\s+/g, ' ').trim();
}

/** A DOI or web address from BibTeX: as it is, but for the characters LaTeX has to escape ({\_}, \%, $<$, \url{…}). */
function delatexAddress(text: string): string {
  const t = text.replace(/\\url(?![A-Za-z])/g, '').replace(/\\~\{\}|\$\\sim\$/g, '~').replace(/\$([<>])\$/g, '$1');
  return t.replace(/\\(text[a-z]+)(?:\{\})?/g, (m, k: string) => (Object.hasOwn(LATEX_NAMED, k) ? LATEX_NAMED[k] : m)).replace(/\\([%_#$&~{}])|[{}]/g, (_m, c?: string) => c ?? '').trim();
}

/** The fields of one BibTeX entry's body ("key, author = {…}, year = 2010"), names in lower case. */
function bibtexFields(body: string): Record<string, string> {
  const fields: Record<string, string> = {};
  let i = body.indexOf(',');
  i = i < 0 ? 0 : i + 1;
  const n = body.length;
  const name = /\s*([A-Za-z][\w-]*)\s*=\s*/y;
  while (i < n) {
    name.lastIndex = i;
    const m = name.exec(body);
    if (!m) break;
    const key = m[1].toLowerCase();
    i = name.lastIndex;
    let value: string;
    if (body[i] === '{') {
      let depth = 1, j = i + 1;
      while (j < n && depth) { if (body[j] === '{') depth++; else if (body[j] === '}') depth--; j++; }
      value = body.slice(i + 1, j - 1);
      i = j;
    } else if (body[i] === '"') {
      let j = i + 1;
      while (j < n && !(body[j] === '"' && body[j - 1] !== '\\')) j++;
      value = body.slice(i + 1, j);
      i = j + 1;
    } else {
      let j = i;
      while (j < n && body[j] !== ',' && body[j] !== '\n') j++;
      value = body.slice(i, j).trim();
      i = j;
    }
    fields[key] = value.replace(/\s+/g, ' ').trim();
    const comma = body.indexOf(',', i);
    if (comma < 0) break;
    i = comma + 1;
  }
  return fields;
}

/**
 * The names in a BibTeX author field: parted at each "and" outside braces ({Bell and Howell} is one
 * name), as "Last, First". A name wholly in braces is a group's, kept as it is but for its commas
 * (a comma here parts a person's family name from the given one), and "others" at the end is et al.
 */
function bibtexNames(field: string): string[] {
  const names: string[] = [];
  const and = /\sand(?=\s)/y;
  // (`shut`: where the brace group the name starts with ends)
  let depth = 0, from = 0, shut = -1;
  const end = (to: number, last = false) => {
    const all = field.slice(from, to), n = all.trim();
    if (!n) return;
    const whole = n[0] === '{' && shut === from + all.trimEnd().length - 1;
    // (a family name of several words is in braces: Johannes {van der Waals})
    const family = /\s(\{[^\\{}][^{}]*\})$/.exec(n);
    if (last && names.length && n === 'others') names.push(ET_AL);
    else if (whole) names.push(delatex(n).replace(/\s*,\s*/g, ' ').trim());
    else if (family && !n.includes(',')) names.push(`${delatex(family[1])}, ${delatex(n.slice(0, family.index))}`);
    else names.push(flipName(delatex(n)));
  };
  for (let i = 0; i < field.length; i++) {
    if (field[i] === '{') depth++;
    else if (field[i] === '}' && depth) { if (!--depth && shut < from) shut = i; }
    else if (!depth) {
      and.lastIndex = i;
      if (and.test(field)) { end(i); from = i + 4; i += 3; }
    }
  }
  end(field.length, true);
  return names;
}

/** "Gregory R. Fulmer" → "Fulmer, Gregory R." (a name with a comma, or of one word, is kept). */
function flipName(name: string): string {
  const n = name.trim();
  if (n.includes(',') || !n.includes(' ')) return n;
  const k = n.lastIndexOf(' ');
  return `${n.slice(k + 1)}, ${n.slice(0, k)}`;
}

/** References from a BibTeX file (exported from Zotero, EndNote, Mendeley or a journal). */
export function parseBibtex(text: string): Reference[] {
  const refs: Reference[] = [];
  const start = /@(\w+)\s*\{/g;
  let m: RegExpExecArray | null;
  while ((m = start.exec(text))) {
    const kind = m[1].toLowerCase();
    if (kind === 'comment' || kind === 'string' || kind === 'preamble') continue;
    let i = start.lastIndex, depth = 1;
    const from = i;
    while (i < text.length && depth) { if (text[i] === '{') depth++; else if (text[i] === '}') depth--; i++; }
    const body = text.slice(from, depth ? i : i - 1);
    start.lastIndex = i;
    const e = bibtexFields(body);
    const type = ({ article: 'article', book: 'book', inbook: 'chapter', incollection: 'chapter', phdthesis: 'thesis', mastersthesis: 'thesis', thesis: 'thesis', online: 'web', misc: 'misc' } as Record<string, RefType>)[kind] ?? 'misc';
    const authors = bibtexNames(e.author ?? '');
    refs.push(cleanRef({
      type, authors, title: delatex(e.title ?? ''),
      journal: delatex(e.journal || e.journaltitle || e.booktitle || ''),
      year: delatex(e.year || (e.date ?? '').slice(0, 4)),
      volume: delatex(e.volume ?? ''), issue: delatex(e.number ?? ''), pages: delatex(e.pages || e.eid || e['article-number'] || e.articleno || ''), doi: delatexAddress(e.doi ?? ''), url: delatexAddress(e.url ?? ''),
      publisher: delatex(e.publisher || e.school || e.institution || ''), note: delatex(e.note ?? ''),
    }));
  }
  return refs;
}

/** One RIS record: its tags (the first of each) and its authors. */
interface RisEntry { tags: Record<string, string>; AU: string[] }

function risRef({ tags: e, AU }: RisEntry): Reference {
  const type = ({ JOUR: 'article', JFULL: 'article', EJOUR: 'article', BOOK: 'book', CHAP: 'chapter', THES: 'thesis', ELEC: 'web' } as Record<string, RefType>)[e.TY] ?? 'misc';
  // (an end page alone is the page: no dash with nothing before it)
  // (C7 is an article's number, where it has no pages)
  const pages = e.SP && e.EP ? `${e.SP}–${e.EP}` : e.SP || e.EP || (type === 'article' ? e.C7 : '') || '';
  return cleanRef({
    type, authors: AU, title: e.TI || e.T1 || '',
    journal: e.J2 || e.JO || e.JA || e.T2 || e.JF || '',
    year: (e.PY || e.Y1 || e.DA || '').slice(0, 4), volume: e.VL ?? '', issue: e.IS ?? '', pages,
    doi: e.DO ?? '', url: e.UR ?? '', publisher: e.PB ?? '', note: e.N1 ?? '',
  });
}

/** References from a RIS file (EndNote, Zotero, a publisher's "Export citation"). */
export function parseRis(text: string): Reference[] {
  const refs: Reference[] = [];
  let cur: RisEntry | null = null;
  for (const raw of text.split(/\r\n?|\n/)) {
    const m = /^([A-Z][A-Z0-9])  -\s?(.*)$/.exec(raw.trimEnd());
    if (!m) continue;
    const [, tag, v] = m;
    const value = v.trim();
    if (tag === 'TY') {
      // a record with no ER line before the next one: kept, not lost
      if (cur) refs.push(risRef(cur));
      cur = { tags: { TY: value }, AU: [] };
    }
    else if (!cur) continue;
    else if (tag === 'ER') { refs.push(risRef(cur)); cur = null; }
    else if (tag === 'AU' || tag === 'A1') cur.AU.push(value);
    else if (!(tag in cur.tags)) cur.tags[tag] = value;
  }
  if (cur) refs.push(risRef(cur));
  return refs;
}

/** BibTeX or RIS, whichever the text is. */
export function parseReferenceText(text: string): Reference[] {
  const t = withoutBom(text);
  return /^TY  -/m.test(t) ? parseRis(t) : parseBibtex(t);
}

// ---------------------------------------------------------------- citations

/**
 * What a reference manager last put in a field, citing live through it (Zotero): a citation's
 * text, or a bibliography's entries, kept while the field cites what it did then (`for`: the
 * citation's reference ids, or the bibliography's, in order, joined by spaces).
 */
export interface ShownByManager {
  text?: string;
  for?: string;
  /** Kept as a reference manager showed it in Word: valid while the document cites what it did then (every reference id cited, in order, joined by spaces). */
  all?: string;
  entries?: { label: string; pieces: Piece[] }[];
}

/** What the text has that counts for citations: its runs, its fields and its references. */
export interface Citing {
  runs: TextRun[];
  objects: Record<number, { kind: string; refs?: string[]; live?: ShownByManager }>;
  references?: Reference[];
  citeStyle?: CiteStyle;
  /** The style's details changed for this document. */
  citeOptions?: Partial<CiteFormat>;
}

/** The format a text's citations and bibliography use. */
export const formatOf = (t: Pick<Citing, 'citeStyle' | 'citeOptions'>): CiteFormat => citeFormat(t.citeStyle, t.citeOptions);
const asFormat = (style: CiteStyle | CiteFormat | undefined): CiteFormat => (typeof style === 'object' ? style : citeFormat(style ?? DEFAULT_STYLE));

/** The ids of the fields in the text, in order, with those in a table's cells after the table and those in a footnote after its number. */
export function fieldOrder(t: Pick<Citing, 'runs' | 'objects'>): number[] {
  const out: number[] = [];
  const seen = new Set<number>();
  const walk = (runs: TextRun[]): void => {
    for (const r of runs) {
      if (r.obj === undefined) continue;
      for (let i = 0; i < r.text.length; i++) out.push(r.obj);
      if (seen.has(r.obj)) continue;
      seen.add(r.obj);
      const o = t.objects[r.obj] as { kind: string; table?: { rows: { runs: TextRun[] }[][] }; runs?: TextRun[] } | undefined;
      if (o?.kind === 'table' && o.table) for (const row of o.table.rows) for (const c of row) walk(c.runs);
      // a footnote's or text box's citations where it sits
      if ((o?.kind === 'note' || o?.kind === 'textbox') && o.runs) walk(o.runs);
    }
  };
  walk(t.runs);
  return out;
}

/**
 * The number each cited reference gets: 1 for the first cited, and so on in order of first
 * citation (within one citation, in the order its references were chosen). References that
 * are not cited, and citations of references that were deleted, get none.
 */
export function citationNumbers(t: Citing): Map<string, number> {
  const known = new Set((t.references ?? []).map((r) => r.id));
  const out = new Map<string, number>();
  for (const id of fieldOrder(t)) {
    const o = t.objects[id];
    if (o?.kind !== 'cite') continue;
    for (const r of o.refs ?? []) if (known.has(r) && !out.has(r)) out.set(r, out.size + 1);
  }
  return out;
}

/** How many times each reference is cited. */
export function citeCounts(t: Citing): Map<string, number> {
  const out = new Map<string, number>();
  for (const id of fieldOrder(t)) {
    const o = t.objects[id];
    if (o?.kind !== 'cite') continue;
    for (const r of new Set(o.refs ?? [])) out.set(r, (out.get(r) ?? 0) + 1);
  }
  return out;
}

/** Numbers as a citation shows them: in order, with three or more in a row as a range (1–3,5) unless `ranges` is off. */
export function compressNumbers(nums: number[], ranges = true): string {
  const ns = [...new Set(nums)].sort((a, b) => a - b);
  if (!ranges) return ns.join(',');
  const parts: string[] = [];
  for (let i = 0; i < ns.length;) {
    let j = i;
    while (j + 1 < ns.length && ns[j + 1] === ns[j] + 1) j++;
    if (j - i >= 2) parts.push(`${ns[i]}–${ns[j]}`);
    else for (let k = i; k <= j; k++) parts.push(String(ns[k]));
    i = j + 1;
  }
  return parts.join(',');
}

/**
 * What a citation shows: the numbers (1,3–5), in square brackets ([1,3–5]) or round ones
 * ((1,3–5)), as the style has it. Whether they are raised is the citation's own superscript
 * (citeSuper). References that were deleted are left out; a citation with none left shows [?].
 */
export function citeText(nums: number[], style?: CiteStyle | CiteFormat): string {
  if (!nums.length) return '[?]';
  const f = asFormat(style);
  const s = compressNumbers(nums, f.ranges);
  return f.cite === 'super' ? s : f.cite === 'round' ? `(${s})` : `[${s}]`;
}

/** Whether a style's citations are superscript. */
export const citeSuper = (f: CiteFormat): boolean => f.cite === 'super' || f.cite === 'super-square';

type RaiseObj = { kind: string; runs?: TextRun[]; table?: { rows: { runs: TextRun[] }[][] } };
type RaiseHf = { bodies?: Partial<Record<string, { runs: TextRun[] }>> };
type Raisable = { runs: TextRun[]; objects: Record<number, unknown>; hf?: RaiseHf; paras?: ({ section?: { hf?: RaiseHf } } | undefined)[] };

/**
 * The text with every citation raised into superscript (`sup`) or put on the line, wherever it
 * is: the body, table cells, footnotes and endnotes, text boxes, and the headers and footers (the
 * document's and each section's). Gives the same object when no citation changes.
 */
export function withCitesRaised<T extends Raisable>(t: T, sup: boolean): T {
  let changed = false;
  const fix = (runs: TextRun[]): TextRun[] => {
    let any = false;
    const out = runs.map((r) => {
      if (r.obj === undefined || (t.objects[r.obj] as RaiseObj | undefined)?.kind !== 'cite' || !!r.sup === sup) return r;
      any = true;
      return { ...r, sup: sup || undefined, sub: undefined };
    });
    if (!any) return runs;
    changed = true;
    return out;
  };
  const runs = fix(t.runs);
  const objects: Record<number, unknown> = {};
  for (const [k, v] of Object.entries(t.objects)) {
    const o = v as RaiseObj;
    if (o.kind === 'table' && o.table) {
      let any = false;
      const rows = o.table.rows.map((row) => row.map((c) => { const r = fix(c.runs); if (r === c.runs) return c; any = true; return { ...c, runs: r }; }));
      objects[Number(k)] = any ? { ...o, table: { ...o.table, rows } } : o;
    } else if ((o.kind === 'note' || o.kind === 'textbox') && o.runs) {
      const r = fix(o.runs);
      objects[Number(k)] = r === o.runs ? o : { ...o, runs: r };
    } else objects[Number(k)] = o;
  }
  const hfOf = <H extends RaiseHf | undefined>(hf: H): H => {
    if (!hf?.bodies) return hf;
    const bodies: Partial<Record<string, { runs: TextRun[] }>> = {};
    let any = false;
    for (const [k, b] of Object.entries(hf.bodies)) {
      const r = b ? fix(b.runs) : undefined;
      bodies[k] = b && r !== b.runs ? { ...b, runs: r! } : b;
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
      return nh === h ? p : { ...p, section: { ...p!.section, hf: nh } };
    });
    if (next.some((p, i) => p !== paras![i])) paras = next;
  }
  return changed ? { ...t, runs, objects, hf, ...(paras ? { paras } : {}) } : t;
}

/** A citation Zotero is putting in (its text set, no references yet). */
const managerPlaceholder = (o: { refs?: string[]; live?: ShownByManager }): boolean => !o.refs?.length && o.live?.text !== undefined && o.live.for === '';

/** What every citation in the text shows, by its field's id. */
export function citationTexts(t: Citing): Map<number, string> {
  const numbers = citationNumbers(t);
  const all = [...numbers.keys()].join(' ');
  const f = formatOf(t);
  const out = new Map<number, string>();
  for (const [k, o] of Object.entries(t.objects)) {
    if (o.kind !== 'cite') continue;
    const refs = o.refs ?? [];
    // what Zotero (or a manager whose text was kept on open) showed, while the citation cites what it did then
    if (o.live?.text !== undefined && o.live.for === refs.join(' ') && (o.live.all === undefined || o.live.all === all)) { out.set(Number(k), o.live.text); continue; }
    const nums = refs.map((r) => numbers.get(r)).filter((n): n is number => n !== undefined);
    out.set(Number(k), citeText(nums, f));
  }
  return out;
}

/** A reference's details as a manager's kept text shows them, and the library item it is linked to. */
// (with its type: a book and an article are written differently; outside review of #1287)
const shownKey = (r: Reference): string => JSON.stringify([r.type, ...TEXT_FIELDS.map((k) => (r[k] ?? '').trim()), r.authors.map((a) => a.trim()), r.typed ?? null, r.live ? [r.live.app, r.live.id] : null]);

/**
 * The text with what a reference manager last showed (a citation's text, a bibliography's
 * entries) forgotten wherever it names a reference that `after` changes (another DOI, title,
 * authors or year, or its library link dropped): that text is of the old paper, so the document
 * (and the Word file saved from it) shows the reference as it is now. The fields' codes are kept.
 */
export function forgetShownText<T extends Citing>(t: T, after: Reference[]): T {
  const before = new Map((t.references ?? []).map((r) => [r.id, shownKey(r)]));
  const gone = new Set(after.filter((r) => before.has(r.id) && before.get(r.id) !== shownKey(r)).map((r) => r.id));
  if (!gone.size) return t;
  const names = (f: string | undefined) => !!f && f.split(' ').some((id) => gone.has(id));
  let objects: Citing['objects'] | undefined;
  for (const [k, o] of Object.entries(t.objects)) {
    const l = o.live;
    if (!l || !names(l.for) || (o.kind === 'cite' ? l.text === undefined : o.kind !== 'bib' || !l.entries)) continue;
    const { text: _t, entries: _e, ...rest } = l;
    void _t; void _e;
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
export function shownTextFor<O extends Citing['objects']>(objects: O, copied: Reference[] | undefined, here: Reference[] | undefined): O {
  return forgetShownText({ runs: [], objects, references: copied ?? [] }, here ?? []).objects as O;
}

/**
 * The text with everything a reference manager last showed (every citation's text, the
 * bibliography's entries) forgotten, for a change of citation style: that text is in the old
 * one. The fields' codes are kept, and so is a citation still being put in.
 */
export function forgetAllShownText<T extends Citing>(t: T): T {
  let objects: Citing['objects'] | undefined;
  for (const [k, o] of Object.entries(t.objects)) {
    const l = o.live;
    if (!l || (o.kind === 'cite' ? l.text === undefined || managerPlaceholder(o) : o.kind !== 'bib' || !l.entries)) continue;
    const { text: _t, entries: _e, all: _a, ...rest } = l;
    void _t; void _e; void _a;
    objects ??= { ...t.objects };
    objects[Number(k)] = { ...o, live: rest };
  }
  return objects ? { ...t, objects } : t;
}

/** Citations (by field id) that cite a reference no longer in the list. */
export function brokenCitations(t: Citing): number[] {
  const known = new Set((t.references ?? []).map((r) => r.id));
  const used = new Set(fieldOrder(t));
  return Object.entries(t.objects)
    .filter(([k, o]) => o.kind === 'cite' && used.has(Number(k)) && !managerPlaceholder(o) && (!o.refs?.length || o.refs.some((r) => !known.has(r))))
    .map(([k]) => Number(k));
}

/** A warning for citations of deleted references (never an error: they show [?] and are left out). */
export function citationWarning(t: Citing): string | null {
  const n = brokenCitations(t).length;
  if (!n) return null;
  return `${n === 1 ? 'One citation points' : `${n} citations point`} to a deleted reference: ${n === 1 ? 'it is' : 'they are'} skipped in the numbering, and a citation with no references left shows [?]. Undo the deletion or cite again with References ▸ Insert Citation.`;
}

// ---------------------------------------------------------------- the bibliography

/** A piece of a bibliography entry in one look (a manager's entries kept from Word may also be underlined, raised, lowered or linked). */
export interface Piece { text: string; italic?: boolean; bold?: boolean; underline?: boolean; sup?: boolean; sub?: boolean; link?: string }

export interface BibEntry {
  n: number;
  ref: Reference;
  /** "(1)", "[1]", "1." or "1", as the style has it. */
  label: string;
  /** The entry's text: the typed-over text, or the automatic one. */
  pieces: Piece[];
  /** The text was typed over (a Reset puts the automatic one back). */
  typed: boolean;
}

/** An entry's number as the style shows it. */
export function bibLabel(n: number, style?: CiteStyle | CiteFormat): string {
  const l = asFormat(style).label;
  return l === '(n)' ? `(${n})` : l === '[n]' ? `[${n}]` : l === 'n.' ? `${n}.` : String(n);
}

/**
 * The references cited, in citation order, each as the style prints it; or, while Zotero's
 * bibliography (or a manager's bibliography kept as Word had it) is up to date (the same
 * references cited, in the same order), its own entries.
 */
export function bibliography(t: Citing): BibEntry[] {
  const style = formatOf(t);
  const numbers = citationNumbers(t);
  const byId = new Map((t.references ?? []).map((r) => [r.id, r]));
  const cited = [...numbers.keys()];
  const zotero = Object.values(t.objects).find((o) => o.kind === 'bib' && o.live?.entries && o.live.for === cited.join(' '))?.live?.entries;
  if (zotero) return zotero.map((e, i) => ({ n: i + 1, ref: byId.get(cited[i]) ?? byId.get(cited[0]) ?? blankRef(), label: e.label, pieces: e.pieces, typed: false }));
  return [...numbers.entries()].sort((a, b) => a[1] - b[1]).map(([id, n]) => {
    const ref = byId.get(id)!;
    const typed = ref.typed !== undefined;
    return { n, ref, label: bibLabel(n, style), pieces: typed ? [{ text: ref.typed! }] : formatReference(ref, style), typed };
  });
}

/** An entry's plain text. */
export const piecesText = (ps: Piece[]): string => ps.map((p) => p.text).join('');

interface Name { family: string; given: string; suffix: string; literal: boolean }

/** "Fulmer, Gregory R." → family Fulmer, given Gregory R.; "Smith, Jr., John" → suffix Jr.; a name without a comma is a group's, printed as it is. */
function parseName(a: string): Name {
  const parts = a.split(',').map((s) => s.trim());
  if (parts.length < 2) return { family: a.trim(), given: '', suffix: '', literal: true };
  if (parts.length >= 3) return { family: parts[0], suffix: parts[1], given: parts.slice(2).join(' '), literal: false };
  return { family: parts[0], given: parts[1], suffix: '', literal: false };
}

/** Given names as initials: "Gregory R." → "G. R.", "Jean-Pierre" → "J.-P.", "A.J.M." → "A. J. M.". */
export function initials(given: string): string {
  const out: string[] = [];
  for (const tok of given.split(/\s+/).filter(Boolean)) {
    // particles (van, de, von) are kept as they are
    if (/^(van|von|de|der|den|la|le|da|di|du|del|dos|das)$/.test(tok)) { out.push(tok); continue; }
    out.push(tok.split('-').filter(Boolean).map((part) => {
      const dotted = part.split('.').filter(Boolean);
      if (dotted.length > 1) return dotted.map((l) => `${[...l][0].toUpperCase()}.`).join(' ');
      return `${[...part][0].toUpperCase()}.`;
    }).join('-'));
  }
  return out.join(' ');
}

/** "Fulmer, G. R." or "G. R. Fulmer", with initials as the style writes them. */
function nameAs(a: string, f: CiteFormat): string {
  const n = parseName(a);
  if (n.literal) return n.family;
  let ini = initials(n.given);
  if (f.initials === 'G.R.') ini = ini.replace(/\.\s+(?=\p{Lu})/gu, '.');
  else if (f.initials === 'GR') ini = ini.replace(/\./g, '').replace(after(/\s+(?=\p{Lu})/gu, /\p{Lu}/u), '');
  if (f.familyFirst) return [n.family, ini, n.suffix].filter(Boolean).join(f.initials === 'GR' ? ' ' : ', ');
  return [ini, n.family, n.suffix].filter(Boolean).join(' ');
}

/** The authors as the style lists them: separated by "; " or ", ", "and" or "&" before the last, or the first few and "et al.". */
export function authorList(authors: string[], style?: CiteStyle | CiteFormat): string {
  const f = asFormat(style);
  const { named, more } = namedAuthors(authors);
  const names = named.map((a) => nameAs(a, f));
  if (!names.length) return '';
  const over = f.etAlOver > 0 && names.length > f.etAlOver;
  if (over || more) {
    const shown = over ? names.slice(0, Math.max(1, Math.min(f.etAlShow, f.etAlOver))) : names;
    return shown.join(f.authorSep) + (f.authorSep === '; ' ? '; ' : shown.length > 1 ? ', ' : ' ') + 'et al.';
  }
  if (names.length === 1 || f.lastAuthor === 'none') return names.join(f.authorSep);
  return `${names.slice(0, -1).join(f.authorSep)} ${f.lastAuthor} ${names[names.length - 1]}`;
}

const noStop = (s: string) => s.trim().replace(/[.\s]+$/, '');
/** A title and what parts it from the next: no full stop after its own question or exclamation mark ("What Is Aromaticity? J. Chem. Educ."). */
const titled = (title: string, sep: string) => title + (/[?!]["'”’]?$/.test(title) ? sep.replace('.', '') : sep);

/** Pieces joined, the text made to end with one full stop. */
function finish(ps: Piece[]): Piece[] {
  const out = ps.filter((p) => p.text);
  if (!out.length) return out;
  const last = out[out.length - 1];
  // a full stop, unless it already ends with one or with a link (which a stop would seem part of)
  if (!/[.?!]$/.test(last.text.trim()) && !/https?:\/\/\S+$/.test(last.text.trim())) out.push({ text: '.' });
  return out;
}

/** The DOI as the style writes it. */
const doiAs = (doi: string, f: CiteFormat) => (f.doiForm === 'https://doi.org/' ? `https://doi.org/${doi}` : f.doiForm + doi);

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
export function formatReference(r: Reference, style?: CiteStyle | CiteFormat): Piece[] {
  const f = asFormat(style);
  const dot = f.afterAuthors === '. ';
  const sep = dot ? '. ' : ', ';
  const out: Piece[] = [];
  /** Add text, never two separators running into each other (", , "). */
  const put = (text: string, look: Omit<Piece, 'text'> = {}) => {
    if (!text) return;
    const last = out[out.length - 1];
    if (last && /[,;]\s*$/.test(last.text) && /^[,;]\s/.test(text)) text = text.slice(2);
    if (text) out.push({ text, ...look });
  };
  const who = authorList(r.authors, f);
  if (who) put(who + (dot ? (who.endsWith('.') ? ' ' : '. ') : ', '));
  const title = noStop(r.title);
  const pub = [r.publisher, r.year].filter(Boolean).join(', ');
  const pubText = !pub ? '' : f.yearAt === 'end' ? ` (${pub})` : dot ? `; ${pub}` : `, ${pub}`;
  switch (r.type) {
    case 'book':
      if (title) put(title, { italic: true });
      put(pubText);
      break;
    case 'chapter':
      if (f.title && title) put(titled(title, sep));
      if (r.journal) { put(dot ? 'In ' : 'in '); put(noStop(r.journal), { italic: true }); }
      put(pubText);
      if (r.pages) put(dot ? `; pp ${r.pages}` : `, pp. ${r.pages}`);
      break;
    case 'thesis':
      if (f.title && title) put(titled(title, sep));
      put([f.thesisWord, r.publisher, f.thesisYearBrackets ? '' : r.year].filter(Boolean).join(', ') + (f.thesisYearBrackets && r.year ? ` (${r.year})` : ''));
      break;
    case 'web':
      if (title) put(r.url ? titled(title, sep) : title);
      if (r.url) put(r.url);
      break;
    default: {
      if (f.title && title) put(f.titleQuotes ? `“${titled(title, f.afterTitle.trim())}” ` : titled(title, f.afterTitle));
      if (r.journal) put(r.journal.trim(), f.journalItalic ? { italic: true } : {});
      else if (!f.title && title) put(title);
      const head = !!(r.journal || title);
      let pages = r.pages;
      const articleNo = !!pages && !pages.includes('–');
      if (articleNo && !f.articleNumber) pages = '';
      if (pages && f.firstPageOnly) pages = pages.split('–')[0];
      const year = (before: string) => { if (r.year) { put(before); put(r.year, f.yearBold ? { bold: true } : {}); } };
      const volume = (before: string) => {
        if (!r.volume) return;
        put(before);
        put(r.volume, f.volume === 'italic' ? { italic: true } : f.volume === 'bold' ? { bold: true } : {});
        if (f.issue && r.issue) put(` (${r.issue})`);
      };
      const after = (head ? (f.journalComma ? ', ' : ' ') : '');
      if (f.yearAt === 'journal') {
        year(after);
        volume(', ');
        if (pages) put(`, ${pages}`);
      } else if (f.yearAt === 'volume') {
        volume(after);
        year(r.volume ? ' (' : after);
        if (r.year && r.volume) put(')');
        if (pages) put(`${r.volume || r.year ? ' ' : ''}${pages}`);
      } else {
        volume(after);
        if (pages) put(`, ${pages}`);
        year(' (');
        if (r.year) put(')');
      }
      if (r.doi && (f.doi === 'always' || (f.doi === 'no-pages' && !pages))) put(`${r.journal || r.year || r.volume ? f.doiSep : ''}${doiAs(r.doi, f)}`);
    }
  }
  return finishNote(trimComma(out), r);
}

/** Without a ", " left at the end (an entry with authors and nothing else). */
function trimComma(ps: Piece[]): Piece[] {
  const out = ps.filter((p) => p.text);
  const last = out[out.length - 1];
  if (last && /,\s*$/.test(last.text)) out[out.length - 1] = { ...last, text: last.text.replace(/,\s*$/, '') };
  return out;
}

/** The entry with its full stop, and any note after it. */
function finishNote(ps: Piece[], r: Reference): Piece[] {
  const out = finish(ps.map((p) => ({ ...p, text: p.text })).filter((p) => p.text).map((p, i, all) => (i === all.length - 1 ? { ...p, text: p.text.trimEnd() } : p)));
  const note = r.note.trim();
  if (note) out.push(...finish([{ text: (out.length ? ' ' : '') + note }]));
  return out;
}
