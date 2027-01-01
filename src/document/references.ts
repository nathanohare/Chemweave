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
import type { CiteLive, RefLink } from './live-cites';
import { mathSymbol } from './math';
import { parseRev } from './revisions';
import { after } from '../regex-behind';
import { charOfNumber } from '../text/char-number';
import { withoutBom } from '../text/bom';
import { trimEndChars, trimEndWhere } from '../text/space-runs';
import { pushAll } from '../io/min-max';
import { raisedRun } from '../richtext';

export type RefType = 'article' | 'book' | 'chapter' | 'thesis' | 'web' | 'misc';

/** What each kind of reference is called. */
export const REF_TYPES: Record<RefType, string> = {
  article: 'Journal article', book: 'Book', chapter: 'Book chapter', thesis: 'Thesis', web: 'Web page', misc: 'Other',
};

export interface Reference {
  /** Never changes (citations point to it): "r-1a2b3c". */
  id: string;
  type: RefType;
  /** One per author, "Last, First" ("Fulmer, Gregory R."). A name without a comma (a group) is printed as it is, and so is one in braces, which may have a comma and is cited whole ("{Example Chemicals, Inc.}", "{Example and Sample}": see groupName). A family name alone may end in a comma ("van der Example,": see familyAlone). */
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
  /** A book's or a report's publisher, a thesis's university, or a patent's number. */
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
  // (a set asked with is not copied: many ids may be asked for in turn)
  const used = taken instanceof Set ? taken as Set<string> : new Set(taken);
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
  if (typeof authors === 'string') authors = splitAuthors(authors);
  out.authors = Array.isArray(authors) ? authors.filter((a) => a !== null && a !== undefined).map((a) => notApart(String(a).trim())).filter(Boolean) : [];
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
      const doi = trimEndChars(part, ',;');
      if (doi) out.push(doi);
    }
  }
  return out;
}

/** The group an author in braces names, without them ("{Example Chemicals, Inc.}", as BibTeX has it), or null for a name not in braces. */
export function groupName(author: string): string | null {
  return /^\{([^{}]+)\}$/.exec(author.trim())?.[1].trim() || null;
}

/**
 * A group's name as an author: in braces where it would be read as a person's without them, for a comma (which parts a
 * family name from the given one) or for its words (Example and Sample would be cited as Sample).
 */
export function groupAuthor(name: string): string {
  const n = name.replace(/[{}]/g, '').trim();
  // (what stands for the authors left out is no group)
  if (REST.test(n)) return ET_AL;
  return n && surname(n) !== n ? `{${n}}` : n;
}

/**
 * A family name that came with no given name, as an author: one of several words has a comma after it, "Last, First" with
 * no first name, so it is cited whole and stays a person's ("van der Example,", or a group that Mendeley keeps as a
 * family name). One with initials ("Doe J", "J. Doe") is a person's whole name, and is read as one.
 */
export function familyAlone(family: string): string {
  if (REST.test(family.trim())) return ET_AL;
  if (family.includes(',')) return family;
  const n = family.replace(/[{}]/g, '').replace(/\s+/g, ' ').trim(), last = surname(n);
  const withInitials = /^\p{Lu}\./u.test(n) || (n.startsWith(`${last} `) && !n.endsWith(` ${last}`));
  return last === n || withInitials ? n : `${n},`;
}

/** An author's name to show: a group's without its braces, a family name alone without the comma after it. */
export const authorShown = (author: string): string => groupName(author) ?? author.replace(/,$/, '');

/** Typed authors, one per entry: parted at semicolons, line breaks and each "and", but not inside braces ({Example and Sample} is one name). */
export function splitAuthors(text: string): string[] {
  const part = /;|\sand(?=\s)/iy;
  const out: string[] = [];
  for (const line of text.split('\n')) {
    let depth = 0, from = 0;
    // (braces that don't pair up are characters like any other)
    for (const c of line) if (c === '{') depth++; else if (c === '}' && --depth < 0) break;
    const paired = depth === 0;
    depth = 0;
    for (let i = 0; i < line.length; i++) {
      if (paired && line[i] === '{') depth++;
      else if (paired && line[i] === '}') depth--;
      else if (!depth) {
        part.lastIndex = i;
        const m = part.exec(line);
        if (m) { out.push(line.slice(from, i)); from = i + m[0].length; i = from - 1; }
      }
    }
    out.push(line.slice(from));
  }
  // (one after a line break or semicolon may still start with its "and")
  // (in capitals too; "And" is a family name, "And M")
  return out.map((a) => a.trim().replace(/^(?:and|AND)(?:\s+|$)/, '')).filter(Boolean);
}

/** What stands for the authors a list leaves out, as its last author. */
const ET_AL = 'et al.';
/** ... as other programs write it. */
const REST = /^(?:et\.? al\.?|and others)$/i;
/** Whether an author's two names are what stands for the authors left out, taken apart by another program ("al., et", "others, and"). */
const restApart = (family: string, given: string): boolean => /^(?:al\.?|others)$/i.test(family.trim()) && /^(?:et\.?|and)$/i.test(given.trim());
/** An author's name in one, "al., et" as "et al.". */
const notApart = (name: string): string => { const k = name.indexOf(','); return k > 0 && restApart(name.slice(0, k), name.slice(k + 1)) ? ET_AL : name; };
/** A person as an author, "Last, First", from the two names another program keeps. */
export const personAuthor = (family: string, given: string): string => (restApart(family, given) ? ET_AL : given.trim() ? `${family}, ${given}`.trim().replace(/,$/, '') : familyAlone(family));
/** The authors named, and whether the list ends with "et al." for the rest. */
export function namedAuthors(authors: string[]): { named: string[]; more: boolean } {
  const more = authors.length > 1 && /^et al\.?$/i.test(authors[authors.length - 1].trim());
  return { named: more ? authors.slice(0, -1) : authors, more };
}

/** Words only a group's name has, not a person's ("Example Chemical Society", "Museum of Example Minerals"). */
const GROUP_WORD = /\S (?:of|for) \S|(?:^|\s)(?:Society|Research|Group|Team|Network|Project|Institution|Authority|Collaboration|Consortium|Working Group|Committee|Commission|Council|Association|Institutes?|University|Agency|Department|Organi[sz]ation|Foundation|Administration|Ministry|Laborator(?:y|ies)|Company|Corporation|Academy|Federation|Union|Inc|Ltd|LLC|GmbH)\.?(?=\s|$)/;

/**
 * A group's name in capitals: IUPAC, N.I.S.T., U.S. EPA, NIOSH-CDC. J.R. ROE and ROE-SMITH are people's: two initials
 * count only for a country or union, and two parts only when one can't be said as a word (no vowel).
 */
const ACRONYM = /^(?:[A-Z][A-Z&]+|(?:[A-Z]\.){3,}|(?:U\. ?S\.|U\. ?K\.|E\. ?U\.|U\. ?N\.)(?: [A-Z][A-Z&]+)?|(?=(?:.*-)?[B-DF-HJ-NP-TV-XZ&]+(?:-|$))[A-Z][A-Z&]+(?:-[A-Z][A-Z&]+)+)$/;

/** A country's or union's initials before the name of one of its offices: U.K. Met Office, US Geological Survey (U.S. Example Roe is a person). */
const OF_COUNTRY = /^(?:U\. ?S\.|U\. ?K\.|E\. ?U\.|U\. ?N\.|US|UK|EU|UN) (?:.* )?(?:Office|Service|Survey|Bureau|Cent(?:er|re)|Pharmacopeia|Dept\.?|Board|Authority|Program(?:me)?)(?= |$)/;

/** An institution's name in another language, by its first word: Institut d'Example, Università di Example; but Banco M. J. is a person's, with initials. */
const INSTITUTION = /^(?:[Ll]['’])?(?:Institut|Instituto|Istituto|Instytut|Universit[éàe]|Universität|Universidade?|Uniwersytet|Laboratoire|Laboratorio|Laboratório|Ospedale|Observatoire|Osservatorio|Observatorio|Société|Sociedade?|Società|Fondation|Fundación|Fundação|Fondazione|Ministère|Ministerio|Ministério|Ministero|Comité|Conseil|Consiglio|Consejo|Académie|Academia|Accademia|Akademie|Gesellschaft|Compagnie|Fédération|Politecnico) \S|^(?:[Ll]['’])?(?:[EÉ]cole|Escuela|Escola|Scuola|Grupp?o|Groupe|Banco|Banque|[EÉ]quipe|Equipo|Museo|Musée|Verein|Verband|Hospital|Hôpital) (?!\p{Lu}\.[ -]?(?:\p{Lu}\.?[ -]?){0,3}(?:(?:Jr|Sr|II|III|IV|MD|M\.D|Ph\.?D|PHD)\.?)?$)\S/u;
/** The same words that are also family names, before initials with no points: Banco MJ, Escola J A Jr., L'Hospital G (Banco BCP is a bank). */
const PERSON_LIKE = /^(?:Banco|Escuela|Escola|Scuola|(?:[Ll]['’])?H(?:os|ô)pital) \p{Lu}(?:[ -]?\p{Lu}| \p{Lu} \p{Lu})?(?: (?:Jr|Sr|II|III|IV|MD|M\.D|Ph\.?D|PHD)\.?)?$/u;
/** A suffix after a comma at the end of a name. */
const SUFFIX_AFTER = /, ?(?:Jr|Sr|II|III|IV|2nd|3rd|\dth)\.?$/i;
/** Whether a name is an institution's by its first word. */
function isInstitution(nameIn: string): boolean {
  // (a no-break space between initials, and a suffix after a comma: Hospital F. G., Hospital F, Jr.)
  const name = nameIn.replace(/[\u00a0\u2009\u202f]/g, ' ').replace(SUFFIX_AFTER, '');
  return INSTITUTION.test(name) && !PERSON_LIKE.test(name);
}

/** Whether a name reads as a group's: with a word only a group's name has, or an acronym (IUPAC, NIOSH-CDC, U.S. EPA). */
export const groupLike = (name: string): boolean => isInstitution(name.trim()) || GROUP_WORD.test(name) || ACRONYM.test(name.trim()) || OF_COUNTRY.test(name.trim());

/** A person's family name ("Fulmer" from "Fulmer, Gregory R."), or a group's whole name (one in braces, with a word that says it is a group, or an acronym: U.S. EPA). */
export function surname(author: string): string {
  const a = author.trim(), group = groupName(a);
  if (group !== null) return group;
  if (REST.test(a)) return a;
  // (a suffix after initials that follow the family name, "Smith JA, Jr.": as without its comma)
  const early = a.replace(SUFFIX_AFTER, '');
  if (early !== a && !early.includes(',') && /\s/.test(early) && areInitials(early.split(/\s+/).pop()!)) return surname(early);
  if (a.includes(',')) return a.split(',')[0].trim();
  // (U. S. LEE, with a space between, is a person's)
  if (groupLike(a) && (GROUP_WORD.test(a) || isInstitution(a) || OF_COUNTRY.test(a) || !/^[A-Z]\. [A-Z]\. /.test(a))) return a;
  const parts = a.split(/\s+/);
  // (initials after the family name, as PubMed writes them, "Smith JA" or "van der Berg J.": not a family name in capitals, LEE or XU)
  // (and a suffix or degree after the name)
  while (parts.length > 2 && /^(?:Jr|Sr|II|III|IV|MD|M\.D|Ph\.?D|PHD)\.?$/.test(parts[parts.length - 1])) parts.pop();
  let end = parts.length;
  while (end > 1 && areInitials(parts[end - 1]) && !(end === 2 && areInitials(parts[0]))) end--;
  return end < parts.length ? parts.slice(0, end).join(' ') : parts[parts.length - 1] ?? '';
}

/** Family names of two letters, which in capitals look like initials (XU, NG). */
const TWO_LETTERS = new Set('AI AN AO AU BA BI BO CU DE DO DU ED EK FU GE GO GU HA HE HO HU IM IP JI JO JU KE KO KU LE LI LO LU LV LY MA MO MU MY NA NG NI OH OU PI PU QI QU RA RO SI SO SU SY TA TO TU TY UM VO VU WU XI XU YE YI YU ZU'.split(' '));
/** Whether a word is a person's initials: J, J., J.A., JA, J-P, or three capitals that can't be said as a word (JTB). */
const areInitials = (w: string): boolean => /^(?:\p{Lu}\.?|(?:\p{Lu}\.-?){2,4}|\p{Lu}\.?(?:[-‐‑–]\p{Lu}\.?){1,3}|\p{Lu}{2}|[B-DF-HJ-NP-TV-XZ]{3})$/u.test(w) && !TWO_LETTERS.has(w);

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
/**
 * What tells a reference with no title and no DOI from others: all it says ('' for one that says too little
 * to know it by: at least a journal or publisher with a volume or pages, an address, or its text as typed).
 */
const untitledKey = (r: Reference): string => {
  const k = (t: string | undefined) => (t ?? '').trim().toLowerCase();
  if (!k(r.url) && !k(r.typed) && !((k(r.journal) || k(r.publisher)) && (k(r.volume) || k(r.pages)))) return '';
  return JSON.stringify([r.type, r.authors.map(k), ...[r.journal, r.year, r.volume, r.issue, r.pages, r.url, r.publisher, r.note, r.typed].map(k)]);
};

/** One way to read an author's name: the last word of the family name, and the given names' initials. */
interface NameRead { last: string; initials: string }

const plainName = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
/** "J.", "JA", "J.-P.": initials, not a name (though a short family name in capitals looks the same: "LI"). */
const isInitials = (w: string) => /^(?:\p{Lu}[.-]*){1,3}$/u.test(w);
const isSuffix = (w: string) => /^(?:jr|sr|ii|iii|iv)\.?$/i.test(w);
const initialsOf = (words: string[]): string => plainName(words.flatMap((w) => (isInitials(w) ? w.match(/\p{Lu}/gu) ?? [] : w.split(/[.-]+/).map((p) => Array.from(p)[0] ?? ''))).join(''));

/**
 * A reference's first author's name, to compare ("Doe, Jane", "Jane Doe" and "Doe J" alike), without
 * accents or case: each way it can be read ("Jane DOE" is a family name in capitals, or one with
 * initials). None when it has no author.
 */
function firstAuthor(r: Pick<Reference, 'authors'>): NameRead[] {
  const first = (r.authors[0] ?? '').trim(), group = groupName(first);
  // (a group's name with a comma may be kept without it, or as a person's, by a file saved before braces kept it)
  if (group !== null) return [group.replaceAll(',', ' '), ...(group.includes(',') ? [group] : [])].flatMap((x) => firstAuthor({ authors: [x] }));
  const a = first;
  const wordsOf = (s: string) => s.split(/\s+/).filter(Boolean);
  const read = (family: string[], given: string[]): NameRead[] => (family.length ? [{ last: plainName(family[family.length - 1]), initials: initialsOf(given) }] : []);
  if (a.includes(',')) return read(wordsOf(surname(a)), wordsOf(a.slice(a.indexOf(',') + 1).replaceAll(',', ' ')).filter((w) => !isSuffix(w)));
  const all = wordsOf(a), kept = all.filter((w, i) => i === 0 || !isSuffix(w));
  // (a name written "Doe J" or "van Berg J. A." ends in its initials)
  let n = kept.length;
  while (n > 1 && isInitials(kept[n - 1])) n--;
  const out = read(kept.slice(0, n), n < kept.length ? kept.slice(n) : kept.slice(0, -1));
  const end = kept[kept.length - 1] ?? '';
  if (n < kept.length && /^\p{Lu}{2,3}$/u.test(end)) out.push(...read([end], kept.slice(0, -1)));
  return out;
}

/** Whether two first authors, each as read by `firstAuthor`, are different people: another family name, or initials that disagree ("J." and "Jane A." agree). No author says nothing. */
function otherPerson(a: NameRead[], b: NameRead[]): boolean {
  const agree = (x: string, y: string) => x.startsWith(y) || y.startsWith(x);
  return !!a.length && !!b.length && !a.some((x) => b.some((y) => x.last === y.last && agree(x.initials, y.initials)));
}

/** Whether two references are in different places: another volume or first page (one not given says nothing; "12" is the start of "12\u201319"). */
function otherPlace(a: Reference, b: Reference): boolean {
  const first = (r: Reference) => (r.pages.trim().toLowerCase().replace(/^pp?\.?\s*(?=\d)/, '').split(/[-\u2013\u2014,\s]/)[0]);
  const differ = (x: string, y: string) => !!x && !!y && x !== y;
  return differ(a.volume.trim().toLowerCase(), b.volume.trim().toLowerCase()) || differ(first(a), first(b));
}

/**
 * A list's references by DOI and by title and year, to find quickly the one that is the same work as
 * another. The first of them, by the rules `findDuplicate` gives.
 */
class RefIndex {
  private readonly dois = new Map<string, Reference>();
  private readonly titles = new Map<string, { r: Reference; author: NameRead[] }[]>();
  constructor(refs: Reference[] = []) { refs.forEach((r) => this.add(r)); }
  private key(r: Reference): string { return `${titleKey(r)}\u0000${r.year}`; }
  add(r: Reference): void {
    const d = doiKey(r);
    if (d && !this.dois.has(d)) this.dois.set(d, r);
    if (!r.title.trim()) return;
    const k = this.key(r), list = this.titles.get(k), one = { r, author: firstAuthor(r) };
    if (list) list.push(one); else this.titles.set(k, [one]);
  }
  /** The one with the same DOI. */
  byDoi(r: Reference): Reference | null { return this.dois.get(doiKey(r)) ?? null; }
  find(r: Reference): Reference | null {
    if (doiKey(r)) return this.byDoi(r);
    if (!r.title.trim()) return null;
    const author = firstAuthor(r);
    return this.titles.get(this.key(r))?.find((x) => !otherPerson(x.author, author) && !otherPlace(x.r, r))?.r ?? null;
  }
}

/**
 * A reference already in the list that is the same one: the same DOI, or without a DOI the same title and
 * year, unless their first authors, volumes or first pages differ (two people's "Introduction" of one
 * year are two works, and so are one person's in two places). One with neither is the same as one that says
 * all the same. To ask about many, see `duplicateFinder`.
 */
export function findDuplicate(refs: Reference[], r: Reference): Reference | null {
  const doi = doiKey(r);
  if (doi) return refs.find((x) => doiKey(x) === doi) ?? null;
  const title = titleKey(r);
  if (title) return new RefIndex(refs.filter((x) => titleKey(x) === title && x.year === r.year)).find(r);
  const all = untitledKey(r);
  return (all && refs.find((x) => x.year === r.year && !titleKey(x) && !doiKey(x) && untitledKey(x) === all)) || null;
}

/** `findDuplicate` against one list, made quicker for asking about many references: true when a reference is already in `refs`. */
export function duplicateFinder(refs: Reference[]): (r: Reference) => boolean {
  const index = new RefIndex(refs);
  const untitled = new Set(refs.flatMap((r) => (titleKey(r) || doiKey(r) ? [] : [untitledKey(r)])).filter((k) => k));
  return (r) => (titleKey(r) || doiKey(r) ? !!index.find(r) : untitled.has(untitledKey(r)));
}

/** Each reference's id mapped to that of the first in the list that is the same work (its own when none is). */
export function sameWorks(refs: Reference[]): Map<string, string> {
  const index = new RefIndex(refs);
  return new Map(refs.map((r) => [r.id, index.find(r)?.id ?? r.id]));
}

/**
 * The references of `found` (an imported file) that are neither in `existing` nor earlier in
 * `found` (by the rules of findDuplicate), each with an id not used yet.
 */
export function newReferences(existing: Reference[], found: Reference[]): Reference[] {
  const index = new RefIndex(existing);
  const ids = new Set(existing.map((r) => r.id));
  const out: Reference[] = [];
  for (const raw of found) {
    const r = cleanRef(raw);
    if (index.find(r)) continue;
    if (ids.has(r.id)) r.id = newRefId(ids);
    index.add(r);
    ids.add(r.id);
    out.push(r);
  }
  return out;
}

/** How alike two titles are, 0 to 1: the share of their letter pairs they have in common (a typing mistake changes few). */
function titleLikeness(a: string, b: string): number {
  const pairs = (s: string) => {
    const x = s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
    return Array.from({ length: Math.max(0, x.length - 1) }, (_, i) => x.slice(i, i + 2));
  };
  const p = pairs(a), q = pairs(b);
  if (!p.length || !q.length) return 0;
  const left = new Map<string, number>();
  for (const x of p) left.set(x, (left.get(x) ?? 0) + 1);
  let both = 0;
  for (const x of q) { const n = left.get(x) ?? 0; if (n) { both++; left.set(x, n - 1); } }
  return (2 * both) / (p.length + q.length);
}

/**
 * Whether two references kept under one id are one work. Two documents can use one id for different
 * works, and joining those loses one, which is worse than listing one twice: so never with different DOIs,
 * first authors or no title. The same title is enough otherwise (from another document, the same year and place too).
 * In two versions of one document (`versions`) the title may have been corrected: then it must be
 * much alike, with the same first author, year and pages and nothing else that says otherwise.
 */
function sameUnderId(a: Reference, b: Reference, versions: boolean): boolean {
  const differ = (x: string, y: string) => !!x.trim() && !!y.trim() && x.trim().toLowerCase() !== y.trim().toLowerCase();
  const x = firstAuthor(a), y = firstAuthor(b);
  if (!a.title.trim() || !b.title.trim() || differ(doiKey(a), doiKey(b)) || otherPerson(x, y)) return false;
  if (titleKey(a) === titleKey(b)) return versions || (!differ(a.year, b.year) && !otherPlace(a, b));
  const page = (r: Reference) => r.pages.replace(/\s+/g, '').replace(/[-\u2013\u2014]+/g, '-').toLowerCase();
  const digits = (r: Reference) => (r.title.match(/\d+/g) ?? []).join(' ');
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
export function joinReferences(base: Reference[], other: Reference[], versions = false): { refs: Reference[]; map: Map<string, string> } {
  const refs = [...base];
  const map = new Map<string, string>();
  const byId = new Map(base.map((r) => [r.id, r]));
  const ids = new Set(byId.keys());
  const index = new RefIndex(base);
  for (const r of other) {
    // (one with its DOI before the one with its id, whose DOI may be missing; of those with its DOI,
    // the one with its id: a list with one work twice keeps each citation's own)
    const kept = byId.get(r.id), doi = doiKey(r);
    const same = kept && (doi && doiKey(kept) === doi || !index.byDoi(r) && sameUnderId(kept, r, versions)) ? kept : index.find(r);
    if (same) { map.set(r.id, same.id); continue; }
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
export function itemsById(live: Pick<CiteLive, 'items'>, map: Map<string, string>): Pick<CiteLive, 'items'> {
  return live.items ? { items: Object.fromEntries(Object.entries(live.items).reverse().map(([k, v]) => [map.get(k) ?? k, v])) } : {};
}

/** Citations and bibliographies (`objects`) naming their references by the ids `map` gives. */
export function withRefIds<O extends Citing['objects']>(objects: O, map: Map<string, string>): O {
  if (![...map].some(([a, b]) => a !== b)) return objects;
  const id = (x: string) => map.get(x) ?? x;
  const ids = (s: string) => s.split(' ').map(id).join(' ');
  const out = { ...objects } as Citing['objects'];
  for (const [k, o] of Object.entries(objects)) {
    if (!o.refs && !o.live) continue;
    out[Number(k)] = {
      ...o,
      // (two entries for one work here are one now: cited once)
      ...(o.refs ? { refs: [...new Set(o.refs.map(id))] } : {}),
      ...(o.live ? { live: { ...o.live, ...(o.live.for !== undefined ? { for: ids(o.live.for) } : {}), ...(o.live.all !== undefined ? { all: ids(o.live.all) } : {}), ...itemsById(o.live, map) } } : {}),
    };
  }
  return out as O;
}

/**
 * What was copied in another document, its citations naming the references as this one (whose list
 * is `here`) has them: the same paper by its details, not whatever paper has the same id here. One
 * this document lacks keeps its id, or gets a new one when that is taken, and so does one cited
 * there but no longer in that document's list.
 */
export function refsAsHere<C extends { objects: Citing['objects']; references?: Reference[] }>(own: C, here: Reference[] | undefined): C {
  const list = here ?? [];
  const { map, refs } = joinReferences(list, own.references ?? []);
  const taken = new Set([...refs.map((r) => r.id), ...map.keys()]);
  for (const o of Object.values(own.objects)) for (const id of o.refs ?? []) {
    if (map.has(id) || !list.some((r) => r.id === id)) continue;
    const free = newRefId(taken);
    taken.add(free);
    map.set(id, free);
  }
  // (each once, when that document's list has one work twice)
  const brought = new Map<string, Reference>();
  for (const r of own.references ?? []) { const id = map.get(r.id) ?? r.id; if (!brought.has(id)) brought.set(id, { ...r, id }); }
  return { ...own, objects: withRefIds(own.objects, map), ...(own.references ? { references: [...brought.values()] } : {}) };
}

// ---------------------------------------------------------------- Crossref

type Json = Record<string, unknown>;
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown): string => (typeof v === 'string' || typeof v === 'number' ? String(v) : '');

/** HTML's names for the signs titles have (the letters are in namedChar). */
const NAMED: Record<string, string> = {
  nbsp: ' ', ensp: ' ', emsp: ' ', thinsp: ' ', shy: '', ndash: '–', mdash: '—', minus: '−', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', laquo: '«', raquo: '»',
  prime: '′', Prime: '″', hellip: '…', middot: '·', bull: '•', deg: '°', plusmn: '±', times: '×', larr: '←', rarr: '→', harr: '↔', le: '≤', ge: '≥', ne: '≠', asymp: '≈',
  sim: '∼', infin: '∞', radic: '√', part: '∂', reg: '®', copy: '©', trade: '™', micro: 'µ', sup1: '¹', sup2: '²', sup3: '³', frac12: '½', frac14: '¼', frac34: '¾',
  szlig: 'ß', aelig: 'æ', AElig: 'Æ', oelig: 'œ', OElig: 'Œ', oslash: 'ø', Oslash: 'Ø', aring: 'å', Aring: 'Å', eth: 'ð', ETH: 'Ð', thorn: 'þ', THORN: 'Þ',
};
const GREEK = 'alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi omicron pi rho sigmaf sigma tau upsilon phi chi psi omega'.split(' ');
const ENTITY_ACCENTS: Record<string, string> = { grave: '\u0300', acute: '\u0301', circ: '\u0302', tilde: '\u0303', uml: '\u0308', caron: '\u030c', cedil: '\u0327' };

/** The character HTML names so ("ndash", "alpha", "Delta", "eacute"), or null for no such name known here. */
function namedChar(name: string): string | null {
  if (Object.hasOwn(NAMED, name)) return NAMED[name];
  const g = GREEK.indexOf(name[0].toLowerCase() + name.slice(1));
  if (g >= 0) return String.fromCharCode((name[0] < 'a' ? 0x391 : 0x3b1) + g);
  const m = /^([A-Za-z])(grave|acute|circ|tilde|uml|caron|cedil)$/.exec(name);
  return m ? (m[1] + ENTITY_ACCENTS[m[2]]).normalize('NFC') : null;
}

/** The tags a title is marked up with (HTML's looks and links, MathML's, and any with a prefix, as MathML's mml:mi), and no other text between < and >. A bare <a> only where it is closed: see looseAnchors. */
const TITLE_TAG = /<\/?(?:i|b|u|a|p|em|strong|italic|bold|sub|sup|inf|sc|scp|span|small|big|font|tt|strike|del|ins|br|div|math|m(?:row|i|n|o|text|space|style|sub|sup|subsup|over|under|underover|frac|sqrt|root)|[a-z]+:[a-z]+)(?:\s+[\w:-]+\s*=[^<>]*|\s*)\/?>/gi;

const SUPER: Record<string, string> = { ...Object.fromEntries([...'0123456789'].map((d, i) => [d, '⁰¹²³⁴⁵⁶⁷⁸⁹'[i]])), '+': '⁺', '-': '⁻', '−': '⁻', '–': '⁻', '=': '⁼', '(': '⁽', ')': '⁾', n: 'ⁿ', i: 'ⁱ' };

/**
 * A superscript as plain text, so an exponent or a charge doesn't run into the number before it:
 * 10⁶, SO4²⁻, ¹³C. Letters and signs with no raised form stay on the line (4th, ΔG‡), after a ^ (`caret`) where there are digits too.
 */
function superText(s: string, caret = '^'): string {
  const t = s.trim();
  if (!/[a-hj-mo-z]/i.test(t.replace(/[ni]/g, ''))) return t.replace(/[-0-9+−–=()ni]/g, (c) => SUPER[c]);
  return /\d/.test(t) ? caret + t : t;
}

/** The superscripts of a title's tags as plain text (superText): HTML's sup, and the last part of MathML's msup and msubsup. The other tags stay. */
function raiseTags(text: string): string {
  const bare = (x: string) => x.replace(/<[^<>]*>/g, '');
  return text
    .replace(/<(?:[a-z]+:)?sup(?:\s[^<>]*)?>((?:(?!<\/?(?:[a-z]+:)?sup\b)[\s\S])*)<\/(?:[a-z]+:)?sup\s*>/gi, (_m, x: string) => superText(bare(x)))
    .replace(/<(?:[a-z]+:)?m(?:sub)?sup(?:\s[^<>]*)?>((?:(?!<\/?(?:[a-z]+:)?m(?:sub)?sup\b)[\s\S])*)<\/(?:[a-z]+:)?m(?:sub)?sup\s*>/gi, (_m, x: string) => {
      // (where its last part starts)
      let depth = 0, last = 0;
      for (const t of x.matchAll(/<(\/?)[^<>]*?(\/?)>/g)) {
        if (t[1]) depth--;
        else { if (!depth) last = t.index; if (!t[2]) depth++; }
      }
      return bare(x.slice(0, last)) + superText(bare(x.slice(last)));
    });
}

/** Where a text has <a> with no </a> to close it, as in the mean radius <a>: what someone typed, not a tag. */
function looseAnchors(text: string): Set<number> {
  const bare: number[] = [];
  let links = 0;
  for (const m of text.matchAll(/<(\/?)a(\s[^<>]*)?>/gi)) {
    // (a link with an address is closed before a bare one)
    // (</a + b> is text; one with a property is taken out as a tag, so it closes)
    if (m[1]) { if (m[2]?.trim() && !/^\s+[\w:-]+\s*=/.test(m[2])) continue; if (links) links--; else bare.pop(); }
    else if (!m[2]?.trim()) bare.push(m.index);
    // (only one with a property is a link, <a + b> is text; and one that ends itself needs no </a>)
    else if (/^\s+[\w:-]+\s*=/.test(m[2]) && !/["'\s]\/$/.test(m[2])) links++;
  }
  return new Set(bare);
}

/**
 * A title as Zotero, PubMed, EndNote or a RIS or BibTeX file has it, as plain text: "CO<sub>2</sub>" → "CO2", "10<sup>6</sup>" → "10⁶", also with its
 * tags written as entities (&lt;sub&gt;). What only looks like a tag stays: "rings with n<5 and m>3".
 */
export function plainTitle(text: string): string {
  // (the entities first, one at a time; the x on each side keeps one that is a space)
  const decoded = text.replace(/&#?\w+;/g, (e) => namedChar(e.slice(1, -1)) ?? stripTags(`x${e}x`).slice(1, -1));
  // (again until none is left, so that one cut in two by another (<<i>i>) goes too; 20 times at most, so a damaged record can't hold the app up)
  let bare = raiseTags(decoded);
  for (let was = '', n = 0; was !== bare && n < 20; n++) {
    was = bare;
    const typed = looseAnchors(bare);
    bare = bare.replace(TITLE_TAG, (t, at: number) => (typed.has(at) ? t : /^<\/?(?:br|p|div)\b/i.test(t) ? ' ' : ''));
  }
  return bare.replace(/\s+/g, ' ').trim();
}

/** Text without HTML tags, and with its entities as their characters. */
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

/** Any tag, by its form (a name, then attributes with values), and comments: publishers send Crossref titles with tags of their own (<inline-formula>, <named-content content-type="…">). */
const ANY_TAG = /<[!/]?[a-z-][^<>]*>/gi;
const isTag = (t: string): boolean => t.startsWith('<!--') || t.includes('="') || t.includes("='") || /^<\/?[a-z][\w:.-]*\s?\/?>$/i.test(t);
/** A text from Crossref without its tags, whatever they are. What only looks like one ("n < 5 and m > 3") stays. */
const untaggedAll = (text: string): string => withoutTags(typedBrackets(text), isTag).replaceAll(OPEN, '<').replaceAll(CLOSE, '>');

/** The brackets of typedBrackets while the tags go: two code points that are no characters. */
const OPEN = '\uFDD0', CLOSE = '\uFDD1';
/**
 * Text with &lt; and &gt; round a word with tags of its own (the mean radius &lt;<named-content>r</named-content>&gt;) marked: brackets
 * someone typed, which stay when the word's tags have gone and <r> looks like one. Not round what is a title's own tag then
 * (<i>), which any later reading of the title would take out, nor round a tag written as entities (with a property or a slash).
 */
const typedBrackets = (text: string): string => {
  const bare = text.replace(/[\uFDD0\uFDD1]|&#(?:x0*fdd[01]|0*6497[67]);/gi, '');
  // (the names of the tags closed in entities: an opening one of those is a tag, not a word in brackets)
  const closed = new Set(Array.from(bare.matchAll(/&(?:lt|#0*60|#x0*3c);\/([a-z][\w:.-]{0,60})/gi), (m) => m[1].toLowerCase()));
  return bare.replace(/&(?:lt|#0*60|#x0*3c);((?:[^<>&]|&(?!(?:lt|gt|#0*60|#0*62|#x0*3[ce]);)#?\w{1,30};){0,100}(?:<[^<>]{1,300}>(?:[^<>&]|&(?!(?:lt|gt|#0*60|#0*62|#x0*3[ce]);)#?\w{1,30};){0,100}){1,20})(?:&(?:gt|#0*62|#x0*3e);|>)/gi, (all, inside: string) => {
    const word = `<${plainTitle(inside.replace(/<[^<>]*>/g, ''))}>`;
    const tag = /^<(?:\/|!--)|=|\/>$/.test(word) || closed.has(tagName(word));
    return !/<\/|\/>/.test(inside) || tag || plainTitle(word) !== word ? all : `${OPEN}${inside}${CLOSE}`;
  });
};
/**
 * A title, journal, publisher or name from a reference manager or a file without its tags, a publisher's own too (<inline-formula>). A word in such
 * brackets with no tag to close it, as the mean radius <r>, is what someone typed: it stays.
 */
export const untagged = (text: string): string => withoutTags(text, (t, ends) => t.startsWith('<!--') || t.includes('="') || t.includes("='") || (isTag(t) && ends.has(tagName(t))));

const tagName = (t: string): string => /^<\/?([a-z][\w:.-]*)/i.exec(t)?.[1].toLowerCase() ?? '';

function withoutTags(text: string, gone: (tag: string, ends: ReadonlySet<string>) => boolean): string {
  // again until none is left, so a tag cut in two by another (<<b-x>b-x>) goes too; 20 times at most, so a damaged record can't hold the app up
  let bare = plainTitle(text);
  for (let was = '', n = 0; was !== bare && n < 20; n++) {
    was = bare;
    const starts = new Set<string>(), ends = new Set<string>();
    // (</a + b> ends nothing)
    for (const [t] of bare.matchAll(ANY_TAG)) if (!t.startsWith('</')) starts.add(tagName(t)); else if (isTag(t)) ends.add(tagName(t));
    for (const e of [...ends]) if (!starts.has(e)) ends.delete(e);
    bare = bare.replace(ANY_TAG, (t) => (gone(t, ends) ? '' : t));
  }
  return bare.replace(/\s+/g, ' ').trim();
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
    const family = untaggedAll(str(a?.family)), given = untaggedAll(str(a?.given)), group = untaggedAll(str(a?.name));
    if (family) authors.push(personAuthor(family, given));
    else if (group) authors.push(groupAuthor(group));
  }
  const dated = [m['published-print'], m['published-online'], m.issued].find((d) => d && typeof d === 'object' && arr((d as Json)['date-parts']).length) as Json | undefined;
  const first = arr(arr(dated?.['date-parts'])[0])[0];
  const short = arr(m['short-container-title']).map(str).filter(Boolean);
  const full = arr(m['container-title']).map(str).filter(Boolean);
  return cleanRef({
    type, authors,
    title: untaggedAll(str(arr(m.title)[0])),
    journal: untaggedAll(short[0] ?? full[0] ?? ''),
    year: first ? str(first) : '',
    volume: untaggedAll(str(m.volume)), issue: untaggedAll(str(m.issue)), pages: untaggedAll(str(m.page) || str(m['article-number'])),
    doi: str(m.DOI),
    publisher: type === 'book' || type === 'chapter' ? untaggedAll(str(m.publisher)) : '',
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

/** The most DOIs asked about in one request, so that its address stays short. */
const DOIS_AT_ONCE = 40;

/**
 * The pages or article number Crossref has for each of these DOIs, by the DOI in small letters (one it has no record of, or
 * no pages for, is left out). One request for many, one after another, as Crossref asks of programs (its REST API's filter
 * `doi`, which takes several); what was found before one fails or `timeoutMs` in all is over is given.
 */
export async function fetchPages(dois: readonly string[], fetchFn: typeof fetch = fetch, timeoutMs = 15000): Promise<Map<string, string>> {
  const out = new Map<string, string>(), ctl = new AbortController();
  // (a comma parts the filter's values, so a DOI with one can't be asked about)
  const ask = [...new Set(dois.map((d) => normaliseDoi(d)))].filter((d) => /^10\.\d{4,9}\/[^\s,]+$/.test(d));
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    // bounded: one step for each DOIS_AT_ONCE of the DOIs given
    for (let i = 0; i < ask.length; i += DOIS_AT_ONCE) {
      const some = ask.slice(i, i + DOIS_AT_ONCE), filter = some.map((d) => `doi:${encodeURIComponent(d)}`).join(',');
      const res = await fetchFn(`${CROSSREF_URL.replace(/\/$/, '')}?filter=${filter}&rows=${some.length}&select=DOI,page,article-number`, { signal: ctl.signal, headers: { Accept: 'application/json' } });
      if (!res.ok) break;
      for (const m of arr(((await res.json()) as { message?: Json }).message?.items) as Json[]) {
        const { doi, pages } = fromCrossref(m ?? {});
        if (doi && pages) out.set(doi.toLowerCase(), pages);
      }
    }
  } catch { /* what was found before it */ } finally { clearTimeout(timer); }
  return out;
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

/** A superscript in LaTeX math: ^ with a group in braces (one more pair may be in it), a font's or box's command and its group (\mathrm{2+}, \mbox{2+}), a command or one character. */
const SUPERSCRIPT = /\^\s*(?:\{((?:[^{}]|\{[^{}]*\})*)\}|(\\(?:math(?:rm|it|bf|sf|tt|cal|bb|frak|scr|normal)|text(?:rm|it|bf|sf|tt|up|normal)?|rm|it|bf|sf|tt|[mh]box|ensuremath|operatorname|boldsymbol)\s*\{[^{}]*\}|\\[A-Za-z]+|[^\s\\{}]))/g;

/** One font's or box's command straight inside another's, \mbox{\mathrm{2+}}. */
const FONT_IN_FONT = /\\(?:math(?:rm|it|bf|sf|tt|cal|bb|frak|scr|normal)|text(?:rm|it|bf|sf|tt|up|normal)?|rm|it|bf|sf|tt|[mh]box|ensuremath|operatorname|boldsymbol)\s*\{\s*(\\(?:math(?:rm|it|bf|sf|tt|cal|bb|frak|scr|normal)|text(?:rm|it|bf|sf|tt|up|normal)?|rm|it|bf|sf|tt|[mh]box|ensuremath|operatorname|boldsymbol)\s*\{[^{}]*\})\s*\}/g;

/** The end of a LaTeX command's name (a private-use character) where what ends it is taken away while the text is read (\alpha\ce{Fe}, \alpha_D): a letter after it would run into the name. */
const NAME_END = '\ue012';

/** What is raised in LaTeX: the characters its commands stand for (and the dot of a radical, .- or (2.)-), without its other commands, braces, signs of math and signs of more scripts. */
const raisedText = (s: string): string => superText(s.replace(/\\([A-Za-z]+)\ue012?\s*/g, (_c, k: string) => latexChar(k) ?? '').replace(/[{}^_$\ue012]/g, '').replace(/^(\d*|\(\d*)\.(?=\)?[-+]$)/, '$1•').replace(/^\.$/, '•'), '\ue007');

/** The same in braces where it starts with a letter, or it would run into the name of a command before it (\alpha^{D}). */
const raisedGroup = (s: string): string => { const r = raisedText(s); return /^[A-Za-z]/.test(r) ? `{${r}}` : r; };

/** Where the brace opened at each place is closed; one that isn't is not there. (\{ and \} are characters.) */
function closingBraces(t: string): Map<number, number> {
  const out = new Map<number, number>(), open: number[] = [];
  for (let i = 0; i < t.length; i++) {
    if (t[i] === '\\') i++;
    else if (t[i] === '{') open.push(i);
    else if (t[i] === '}' && open.length) out.set(open.pop()!, i);
  }
  return out;
}

/** mhchem's formulas in a text (\ce{SO4^2-}) as plain text, however deep their braces go: a superscript goes on through its number (or n), its radical's dot and its sign, but not into the element after a mass number (^13C-NMR) or the hyphen before a ligand (\eta^5-C5H5), and a subscript is on the line. */
function ceAsText(t: string): string {
  if (!t.includes('\\ce')) return t;
  const close = closingBraces(t);
  let out = '', from = 0;
  for (const m of t.matchAll(/\\ce\s*\{/g)) {
    const start = m.index + m[0].length, end = close.get(start - 1);
    if (m.index < from || end === undefined) continue;
    out += t.slice(from, m.index);
    let at = start;
    for (const s of t.slice(start, end).matchAll(/\^\s*(?:((?:\\(?!d?frac)[A-Za-z]+\s*)?\{)|(\\[A-Za-z]+(?:[-+](?![-+>A-Za-z]))?|\d*\.(?:\+|-(?:(?=->|[A-Z][a-z]?\^?\d?\+)|(?![->A-Za-z])))|\.(?!\d)|\d*\+|-|\d+-(?:(?=[A-Z][a-z]?\^?\d?\+)|(?![A-Za-z]))|\d*[mnxyz][-+](?![A-Za-z])|[IVX]+(?![A-Za-z])|\d+))/g)) {
      const i = start + s.index, brace = i + s[0].length - 1;
      if (i < at) continue;
      let to = s[1] ? close.get(brace)! : i + s[0].length, raised = s[2];
      // (a number's hyphen is a charge's before the next element, O^2-Ti, but joins a ligand after η, κ or µ, \eta^5-(C5H4R))
      if (/^\d+-?$/.test(raised ?? '') && !s[1]) {
        const joins = /\\(?:eta|kappa|mu)\s*$/.test(t.slice(Math.max(start, i - 12), i));
        if (joins && raised.endsWith('-')) { raised = raised.slice(0, -1); to--; }
        else if (!joins && /^-[A-Z]/.test(t.slice(to, to + 2)) && !raised.endsWith('-') && /[A-Za-z\d)\]}]\s?$/.test(t.slice(Math.max(start, i - 2), i))) { raised += '-'; to++; }
      }
      out += t.slice(at, i).replace(/_(?=[\d{])/g, '') + raisedGroup((s[1] ? s[1] + t.slice(brace + 1, to) + '}' : raised));
      at = s[1] ? to + 1 : to;
    }
    out += t.slice(at, end).replace(/_(?=[\d{])/g, '').replace(/\\[A-Za-z]+$/, `$&${NAME_END}`);
    from = end + 1;
  }
  return out + t.slice(from);
}

/** Whether what stands between two dollar signs is the text between two prices, "$5 and $10": a space before the second and a digit after it. */
const isTwoPrices = (between: string, after: string | undefined): boolean => /\s\$\$?$/.test(between) && /^\d/.test(after ?? '');

/** \ensuremath{…} outside math between two private-use marks, however deep its braces go: delatex reads what is between them as math. */
function ensuredMath(t: string): string {
  if (!t.includes('\\ensuremath')) return t;
  const close = closingBraces(t);
  let out = '', from = 0;
  const next = /\$\$?[^$]*\$\$?|\\ensuremath\s*\{/g;
  // bounded: each turn starts after the sign or command the one before found
  for (let m; (m = next.exec(t)); ) {
    // (two prices, $5 and $10, are no math)
    if (m[0].startsWith('$') && isTwoPrices(m[0], t[next.lastIndex])) { next.lastIndex = m.index + 1; continue; }
    const start = m.index + m[0].length, end = close.get(start - 1);
    if (m[0].startsWith('$') || m.index < from || end === undefined || t.slice(start, end).includes('$')) continue;
    out += `${t.slice(from, m.index)}\ue010${t.slice(start, end)}\ue011`;
    from = end + 1;
  }
  return out + t.slice(from);
}

/**
 * BibTeX's LaTeX as plain text: {\"o} → ö, {\ss} → ß, -- → –, $\alpha$ → α, \% → %, subscripts
 * on the line ($_2$ → 2) and superscripts raised ($^{13}$C → ¹³C, $10^6$ → 10⁶), other commands, math signs and braces dropped.
 */
export function delatex(text: string): string {
  // (~ is a space where a line doesn't break, 100~°C, but not in a web address, nor in \~n and \~{}, a letter's mark and the sign itself)
  let t = text.replace(/\\url\s*\{[^{}]*\}|(?:https?:\/\/|www\.|\b10\.\d{4,9}\/)[^\s{}]+|\\[^A-Za-z]|~/g, (m) => (m === '~' ? ' ' : m));
  // (a command's name stays apart from what follows once the \ce, the sign of a script or of math, or the mark between them has gone)
  t = ceAsText(t.replace(/\\[A-Za-z]+(?=[\\_$])/g, `$&${NAME_END}`));
  t = t.replace(/\\textendash\b\ue012?\s?|--/g, '–').replace(/\\textemdash\b\ue012?\s?/g, '—');
  t = t.replace(/\\~\{\}/g, '~').replace(/\\\\/g, ' ').replace(/\\([%_#$&{}])/g, (_m, c: string) => String.fromCharCode(0xe000 + LATEX_ESCAPED.indexOf(c))).replace(/\\[()]/g, '$');
  t = ensuredMath(t);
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
  /** A group in two pairs of braces, {{2+}}, in one. */
  const onePair = (m: string) => {
    for (let k = 0; k < 3 && m.includes('{{'); k++) m = m.replace(/\{\{([^{}]*)\}\}/g, '{$1}');
    for (let k = 0; k < 3; k++) { const one = m.replace(FONT_IN_FONT, '$1'); if (one === m) break; m = one; }
    return m;
  };
  const raised = (_m: string, group?: string, one?: string) => raisedGroup(group ?? one ?? '');
  const plain = (m: string) => onePair(m).replace(/\^\s*(?:\{\s*)?\\circ(?![A-Za-z])\ue012?\s*\}?/g, '°').replace(SUPERSCRIPT, raised).replace(/[\^_]/g, '')
    .replace(/\\([A-Za-z]+)\ue012?\s*/g, (cmd, k: string) => latexChar(k) ?? cmd);
  const math = (all: string, m: string, at: number, whole: string) => (isTwoPrices(all, whole[at + all.length]) ? all : plain(m));
  t = t.replace(/\ue010([^\ue010\ue011]*)\ue011/g, (_m, m: string) => plain(m)).replace(/\$\$?([^$]*)\$\$?/g, math).replace(/\\textsuperscript\s*\{((?:[^{}]|\{[^{}]*\})*)\}/g, raised);
  // (a sign raised with no math signs around it, R^\bullet, R^{\bullet})
  t = t.replace(/\^(?:\\(?:bullet|cdot|ast|circ|prime|d?dagger)(?![A-Za-z])|\{\\(?:bullet|cdot|ast|circ|prime|d?dagger)\})/g, plain);
  t = t.replace(/\\([A-Za-z]+)\ue012?(\s*)/g, (_m, k: string, space: string) => { const c = latexChar(k); return c === undefined ? '' : c + space; });
  // small spaces, and marks that only say where a word may break
  t = t.replace(/\\[,;: ]/g, ' ').replace(/\\[-/!]/g, '');
  return t.replace(/[{}\ue012]/g, '').replace(/[\ue000-\ue006]/g, (c) => LATEX_ESCAPED[c.charCodeAt(0) - 0xe000]).replace(/\ue007/g, '^').replace(/\s+/g, ' ').trim();
}

/** A DOI or web address from BibTeX: as it is, but for the characters LaTeX has to escape ({\_}, \%, $<$, \url{…}). */
function delatexAddress(text: string): string {
  const t = text.replace(/\\url(?![A-Za-z])/g, '').replace(/\\~\{\}|\$\\sim\$/g, '~').replace(/\$([<>])\$/g, '$1');
  return t.replace(/\\(text[a-z]+)(?:\{\})?/g, (m, k: string) => (Object.hasOwn(LATEX_NAMED, k) ? LATEX_NAMED[k] : m)).replace(/\\([%_#$&~{}])|[{}]/g, (_m, c?: string) => c ?? '').trim();
}

/** The longest text a @string may stand for, and the longest value joined of several parts: each @string can hold others, twice over. */
const LONGEST_STRING = 2000, LONGEST_JOINED = 100_000;
/** A value's parts as one text, no longer than LONGEST_JOINED where there are several. */
function cut(parts: readonly string[]): string {
  if (parts.length === 1) return parts[0];
  const out: string[] = [];
  let length = 0;
  for (const p of parts) { if ((length += p.length) > LONGEST_JOINED) break; out.push(p); }
  return out.join('');
}

/**
 * The fields of one BibTeX entry's body ("key, author = {…}, year = 2010"), names in lower case. A value may be parts joined
 * with #, and a part the name of a text the file defines in `strings` (@string{jacs = {J. Am. Chem. Soc.}}); any other name
 * stays as it is.
 */
function bibtexFields(body: string, strings: ReadonlyMap<string, string>, keyed = true): Record<string, string> {
  const fields: Record<string, string> = {};
  let i = keyed ? body.indexOf(',') : -1;
  i = i < 0 ? 0 : i + 1;
  const n = body.length;
  const name = /\s*([A-Za-z][\w-]*)\s*=\s*/y;
  while (i < n) {
    name.lastIndex = i;
    const m = name.exec(body);
    if (!m) break;
    const key = m[1].toLowerCase();
    i = name.lastIndex;
    const parts: string[] = [];
    for (let more = true; more; ) { // bounded: each part ends further on in the entry
      if (body[i] === '{') {
        let depth = 1, j = i + 1;
        while (j < n && depth) { if (body[j] === '{') depth++; else if (body[j] === '}') depth--; j++; }
        parts.push(body.slice(i + 1, j - 1));
        i = j;
      } else if (body[i] === '"') {
        let j = i + 1;
        while (j < n && !(body[j] === '"' && body[j - 1] !== '\\')) j++;
        parts.push(body.slice(i + 1, j));
        i = j + 1;
      } else {
        let j = i;
        // (a # in a bare web address is the address's)
        while (j < n && body[j] !== ',' && body[j] !== '\n' && (body[j] !== '#' || body.slice(i, j).includes('/'))) j++;
        const own = body.slice(i, j).trim();
        parts.push(strings.get(own.toLowerCase()) ?? own);
        i = j;
      }
      let k = i;
      while (k < n && /\s/.test(body[k])) k++;
      more = body[k] === '#';
      if (more) { k++; while (k < n && /\s/.test(body[k])) k++; i = k; }
    }
    const value = cut(parts).replace(/\s+/g, ' ');
    // (a text that is joined to others keeps the spaces it ends with: @string{sep = " and "})
    fields[key] = keyed ? value.trim() : value;
    const comma = body.indexOf(',', i);
    if (comma < 0) break;
    i = comma + 1;
  }
  return fields;
}

/**
 * The names in a BibTeX author field: parted at each "and" outside braces ({Example and Sample} is one
 * name), as "Last, First". A name wholly in braces is a group's, kept as it is (in its braces
 * where it would be read as a person's without them: groupAuthor), and "others" at the end is et al.
 */
function bibtexNames(field: string): string[] {
  const names: string[] = [];
  const and = /\sand(?=\s)/iy;
  const plain = (s: string) => untagged(delatex(s));
  // (`shut`: where the brace group the name starts with ends)
  let depth = 0, from = 0, shut = -1;
  const end = (to: number, last = false) => {
    const all = field.slice(from, to), n = all.trim();
    if (!n) return;
    const whole = n[0] === '{' && shut === from + all.trimEnd().length - 1;
    // (a family name of several words is in braces: Johannes {van der Waals})
    const family = /\s(\{[^\\{}][^{}]*\})$/.exec(n);
    if (last && names.length && (n === 'others' || REST.test(n))) names.push(ET_AL);
    else if (whole) names.push(groupAuthor(plain(n)));
    else if (family && !n.includes(',')) names.push(`${plain(family[1])}, ${plain(n.slice(0, family.index))}`);
    else names.push(flipName(plain(n)));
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

/** "Ann B. Example" → "Example, Ann B." (a name with a comma, or of one word, is kept). As BibTeX parts names, a family name starts at its "van" or "de la": "Johannes van der Waals". */
function flipName(name: string): string {
  const n = name.trim();
  if (n.includes(',') || !n.includes(' ')) return n;
  const words = n.split(' ');
  // ("Jr." after a name without a comma is no family name: "John Smith Jr." → "Smith, John, Jr.")
  const suffix = words.length > 2 && NAME_SUFFIX.test(words[words.length - 1]) ? `, ${words.pop()}` : '';
  const von = words.findIndex((w, i) => i > 0 && i < words.length - 1 && /^\p{Ll}[^.]*$/u.test(w) && !/^(?:of|for|and)$/.test(w)
    // ("Maria del Carmen Example" has two given names)
    && !(w === 'del' && i < words.length - 2));
  const k = von > 0 ? von : words.length - 1;
  return `${words.slice(k).join(' ')}, ${words.slice(0, k).join(' ')}${suffix}`;
}

/** The kinds of BibTeX entry with a kind of reference of their own. */
const BIBTEX_TYPES: Record<string, RefType> = { article: 'article', book: 'book', inbook: 'chapter', incollection: 'chapter', phdthesis: 'thesis', mastersthesis: 'thesis', thesis: 'thesis', online: 'web', misc: 'misc' };

/** The DOI in a doi.org address given as the web address alone; '' for any other address, or one with more in it than a DOI. */
const doiInUrl = (url: string): string => (/^(?:https?:\/\/)?(?:dx\.)?doi\.org\/10\.\d{4,9}\/[^\s,?#%]+$/i.test(url) ? url : '');
/** Whether the bibliography prints a reference's web address: a page's, and that of a program or report with neither a journal nor a DOI. */
const addressShown = (r: Reference): boolean => !!r.url && (r.type === 'web' || (r.type === 'misc' && !r.journal && !r.doi));
/** The reference with the day its web address was read as its note, "(accessed 2021-03-04)", where the bibliography prints the address and there is no other note. */
function withAccessed(r: Reference, date: string): Reference {
  return !r.note && /^\d{4}(?:-\d{1,2}){0,2}$/.test(date) && addressShown(r) ? { ...r, note: `(accessed ${date})` } : r;
}

/** References from a BibTeX file (exported from Zotero, EndNote, Mendeley or a journal). */
export function parseBibtex(text: string): Reference[] {
  const refs: Reference[] = [];
  const start = /@(\w+)\s*([{(])/g;
  const strings = new Map<string, string>();
  let m: RegExpExecArray | null;
  let unclosed = 0;
  while ((m = start.exec(text))) {
    const kind = m[1].toLowerCase();
    const passed = kind === 'comment' || kind === 'string' || kind === 'preamble';
    // (round brackets after an address, name@example (home), are no entry)
    if (m[2] === '(' && !passed && !Object.hasOwn(BIBTEX_TYPES, kind)) continue;
    if (passed && unclosed > 20) continue;
    let i = start.lastIndex, depth = 1;
    const from = i;
    // (in round brackets too, @string(…), which end at the first one outside the braces in it; a brace after a backslash is text)
    if (m[2] === '{') while (i < text.length && depth) { if (text[i] === '\\') i++; else if (text[i] === '{') depth++; else if (text[i] === '}') depth--; i++; }
    else for (let inner = 0; i < text.length && depth; i++) { if (text[i] === '\\') i++; else if (text[i] === '{') inner++; else if (text[i] === '}') inner--; else if (text[i] === ')' && inner <= 0) depth = 0; }
    // (what a comment, a string or a preamble holds is no reference: passed over whole. One never closed is passed over by its
    // name alone; after many of those, each looked through to the end, so are the rest)
    if (passed) {
      if (depth) { unclosed++; continue; }
      start.lastIndex = i;
      if (kind === 'string') for (const [name, value] of Object.entries(bibtexFields(text.slice(from, i - 1), strings, false))) strings.set(name, value.slice(0, LONGEST_STRING));
      continue;
    }
    const body = text.slice(from, depth ? i : i - 1);
    start.lastIndex = i;
    const e = bibtexFields(body, strings);
    const type = BIBTEX_TYPES[kind] ?? 'misc';
    const authors = bibtexNames(e.author ?? '');
    // (\url{…} under howpublished is a page's address; what else stands there isn't)
    const url = delatexAddress(e.url || (/^\s*(?:\\url\s*\{|https?:\/\/)\S*$/.test(e.howpublished ?? '') ? e.howpublished : ''));
    refs.push(withAccessed(cleanRef({
      type, authors, title: untagged(delatex(e.title ?? '')),
      journal: untagged(delatex(e.journal || e.journaltitle || e.booktitle || '')),
      year: delatex(e.year || (e.date ?? '').slice(0, 4)),
      volume: delatex(e.volume ?? ''), issue: delatex(e.number ?? ''), pages: delatex(e.pages || e.eid || e['article-number'] || e.articleno || ''), doi: delatexAddress(e.doi ?? '') || doiInUrl(url), url,
      publisher: untagged(delatex(e.publisher || e.school || e.institution || '')), note: plainTitle(delatex(e.note ?? '')),
    }), delatex(e.urldate ?? '')));
  }
  return refs;
}

/** One RIS record: its tags (the first of each) and its authors. */
interface RisEntry { tags: Record<string, string>; AU: string[] }

/** An AU line as an author: "Last, First" as it is; with no comma, a group's name ("Example and Sample") and a family name that starts with a small letter ("van der Example") are cited whole. */
const risAuthor = (name: string): string => (REST.test(name.trim()) ? ET_AL : name.includes(',') ? name : /\s(?:and|&|of|for)\s/i.test(name) ? groupAuthor(name) : /^\p{Ll}/u.test(name) ? familyAlone(name) : name);

function risRef({ tags: e, AU }: RisEntry): Reference {
  const type = ({ JOUR: 'article', JFULL: 'article', EJOUR: 'article', BOOK: 'book', CHAP: 'chapter', THES: 'thesis', ELEC: 'web' } as Record<string, RefType>)[e.TY] ?? 'misc';
  // (an end page alone is the page: no dash with nothing before it)
  // (C7 is an article's number, where it has no pages)
  const pages = e.SP && e.EP ? `${e.SP}–${e.EP}` : e.SP || e.EP || (type === 'article' ? e.C7 : '') || '';
  return withAccessed(cleanRef({
    type, authors: AU.map(untagged).map(risAuthor), title: untagged(e.TI || e.T1 || ''),
    journal: untagged(e.J2 || e.JO || e.JA || e.T2 || e.JF || ''),
    year: (e.PY || e.Y1 || e.DA || '').slice(0, 4), volume: e.VL ?? '', issue: e.IS || (e.TY === 'PAT' ? e.M1 : '') || '', pages,
    doi: e.DO || doiInUrl(e.UR ?? ''), url: e.UR ?? '', publisher: untagged(e.PB ?? ''),
    // (Y2 is the day a page was read, "2021/03/04/", but a conference's own date)
    note: plainTitle(e.N1 ?? ''),
  }), e.TY === 'CONF' ? '' : (e.Y2 ?? '').split('/').filter(Boolean).slice(0, 3).join('-'));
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
  objects: Record<number, { kind: string; refs?: string[]; live?: ShownByManager & Pick<CiteLive, 'items'> }>;
  references?: Reference[];
  citeStyle?: CiteStyle;
  /** The style's details changed for this document. */
  citeOptions?: Partial<CiteFormat>;
  /** The citations struck through that Zotero wasn't given. */
  zoteroUnlisted?: number[];
}

/** The format a text's citations and bibliography use. */
export const formatOf = (t: Pick<Citing, 'citeStyle' | 'citeOptions'>): CiteFormat => citeFormat(t.citeStyle, t.citeOptions);
const asFormat = (style: CiteStyle | CiteFormat | undefined): CiteFormat => (typeof style === 'object' ? style : citeFormat(style ?? DEFAULT_STYLE));

/**
 * The ids of the fields in the text, in order, with those in a table's cells after the table and those in a footnote after its number.
 * `gone`: what the markup view leaves out (deleted text in No Markup), left out here with all it holds.
 */
export function fieldOrder(t: Pick<Citing, 'runs' | 'objects'>, gone?: (r: TextRun) => boolean): number[] {
  const out: number[] = [];
  const seen = new Set<number>();
  const walk = (runs: TextRun[]): void => {
    for (const r of runs) {
      if (r.obj === undefined || gone?.(r)) continue;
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
 * are not cited, and citations of references that were deleted, get none. Nor do those cited
 * only in text the markup view leaves out (`gone`), except while a reference manager's own text
 * is shown in that view: it counted them, so its numbers and the list must both. A citation struck
 * through that Zotero wasn't given (`zoteroUnlisted`) wasn't counted by it, nor is it here: its references come after the others.
 */
export function citationNumbers(t: Citing, gone?: (r: TextRun) => boolean): Map<string, number> {
  const known = new Set((t.references ?? []).map((r) => r.id));
  const out = new Map<string, number>();
  const managed = !!gone && fieldOrder(t, gone).some((id) => { const o = t.objects[id]; return o?.kind === 'cite' && !!o.refs?.length && o.live?.text !== undefined && o.live.all === undefined && o.live.for === o.refs.join(' '); });
  const order = fieldOrder(t, managed ? undefined : gone);
  const inText = t.zoteroUnlisted && (!gone || managed) ? new Set(fieldOrder(t, (r) => parseRev(r.rev)?.kind === 'del')) : null;
  const counts = (id: number): boolean => inText!.has(id) || !t.zoteroUnlisted!.includes(id);
  for (const id of inText ? [...order.filter(counts), ...order.filter((x) => !counts(x))] : order) {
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
 * document's and each section's), but for those of `except`. Gives the same object when no citation changes.
 */
export function withCitesRaised<T extends Raisable>(t: T, sup: boolean, except?: ReadonlySet<number>): T {
  let changed = false;
  const fix = (runs: TextRun[]): TextRun[] => {
    let any = false;
    const out = runs.map((r) => {
      if (r.obj === undefined || (t.objects[r.obj] as RaiseObj | undefined)?.kind !== 'cite' || !!r.sup === sup || except?.has(r.obj)) return r;
      any = true;
      return raisedRun(r, sup || undefined);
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

/** What every citation in the text shows, by its field's id (none for one the markup view leaves out, `gone`). */
export function citationTexts(t: Citing, gone?: (r: TextRun) => boolean): Map<number, string> {
  const numbers = citationNumbers(t, gone);
  const inView = gone && new Set(fieldOrder(t, gone));
  const left = inView && new Set(fieldOrder(t).filter((id) => !inView.has(id)));
  const all = [...numbers.keys()].join(' ');
  const f = formatOf(t);
  const out = new Map<number, string>();
  for (const [k, o] of Object.entries(t.objects)) {
    if (o.kind !== 'cite' || left?.has(Number(k))) continue;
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
export interface Piece { text: string; italic?: boolean; bold?: boolean; underline?: boolean; smallCaps?: boolean; sup?: boolean; sub?: boolean; link?: string }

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
 * references cited, in the same order), its own entries. `id`: which bibliography of the text, where it has several: each shows the entries
 * it was kept with (a deleted EndNote one beside a live Mendeley Cite one), and one kept with none those of another still in the text.
 */
export function bibliography(t: Citing, gone?: (r: TextRun) => boolean, id?: number): BibEntry[] {
  return bibliographies(t, gone)(id);
}

/** Each bibliography of a text, by its object (as `bibliography`): what they share is found once, however many there are. */
export function bibliographies(t: Citing, gone?: (r: TextRun) => boolean): (id?: number) => BibEntry[] {
  const style = formatOf(t);
  const numbers = citationNumbers(t, gone);
  const byId = new Map((t.references ?? []).map((r) => [r.id, r]));
  const cited = [...numbers.keys()], key = cited.join(' ');
  type Kept = { label: string; pieces: Piece[] }[];
  const kept = new Map<number, Kept>();
  for (const [k, o] of Object.entries(t.objects)) if (o.kind === 'bib' && o.live?.entries && o.live.for === key) kept.set(Number(k), o.live.entries);
  const lists = new Map<Kept, BibEntry[]>();
  const asKept = (entries: Kept): BibEntry[] => { const got = lists.get(entries) ?? entries.map((e, i) => ({ n: i + 1, ref: byId.get(cited[i]) ?? byId.get(cited[0]) ?? blankRef(), label: e.label, pieces: e.pieces, typed: false })); lists.set(entries, got); return got; };
  const automatic = (): BibEntry[] => [...numbers.entries()].sort((a, b) => a[1] - b[1]).map(([id, n]) => {
    const ref = byId.get(id)!;
    const typed = ref.typed !== undefined;
    return { n, ref, label: bibLabel(n, style), pieces: typed ? [{ text: ref.typed! }] : formatReference(ref, style), typed };
  });
  let rest: BibEntry[] | undefined;
  return (id) => {
    const own = id === undefined ? undefined : kept.get(id);
    if (own) return asKept(own);
    if (rest) return rest;
    // (of several, one still in the text before one deleted with Track Changes)
    const left = kept.size > 1 ? fieldOrder(t, (r) => parseRev(r.rev)?.kind === 'del').find((x) => kept.has(x)) : undefined;
    const other = kept.get(left ?? [...kept.keys()][0]);
    return (rest = other ? asKept(other) : automatic());
  };
}

/** An entry's plain text. */
export const piecesText = (ps: Piece[]): string => ps.map((p) => p.text).join('');

interface Name { family: string; given: string; suffix: string; literal: boolean }

/** What comes after a name, not part of it. */
const NAME_SUFFIX = /^(?:Jr|Sr|II|III|IV|2nd|3rd|\dth)\.?$/i;

/** "Fulmer, Gregory R." → family Fulmer, given Gregory R.; "Smith, Jr., John" or "Smith, John, Jr." → suffix Jr.; a name without a comma, or in braces, is a group's, printed as it is. */
export function nameParts(a: string): Name {
  const group = groupName(a);
  if (group !== null) return { family: group, given: '', suffix: '', literal: true };
  const parts = a.split(',').map((s) => s.trim());
  // ("Smith JA, Jr.": the initials after the family name, as surname reads it)
  if (parts.length === 2 && NAME_SUFFIX.test(parts[1])) {
    const words = parts[0].split(/\s+/);
    let n = words.length;
    while (n > 1 && areInitials(words[n - 1])) n--; // bounded: n goes down to 1
    if (n < words.length) return { family: words.slice(0, n).join(' '), given: words.slice(n).map((w) => (/^\p{Lu}{1,3}$/u.test(w) ? [...w].map((c) => `${c}.`).join(' ') : w)).join(' '), suffix: parts[1], literal: false };
  }
  if (parts.length < 2) return { family: a.trim(), given: '', suffix: '', literal: true };
  // (family, given, suffix: how EndNote, RIS files and Zotero's given names have it)
  if (parts.length === 3 && NAME_SUFFIX.test(parts[2]) && !NAME_SUFFIX.test(parts[1])) return { family: parts[0], suffix: parts[2], given: parts[1], literal: false };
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
  const n = nameParts(a);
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

const noStop = (s: string) => trimEndWhere(s.trim(), (c) => c === '.' || /\s/.test(c));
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
    if (last && /\s$/.test(last.text)) text = text.trimStart();
    if (text) out.push({ text, ...look });
  };
  const who = authorList(r.authors, f);
  if (who) put(who + (dot ? (who.endsWith('.') ? ' ' : '. ') : ', '));
  const title = noStop(r.title);
  const bookVolume = (r.volume ?? '').replace(/^vol(?:ume|\.)?\s?(?=\d)/i, '');
  const pub = [r.publisher, r.year].filter(Boolean).join(', ');
  const pubText = !pub ? '' : f.yearAt === 'end' ? ` (${pub})` : dot ? `; ${pub}` : `, ${pub}`;
  switch (r.type) {
    case 'book':
      if (title) put(title, { italic: true });
      put(pubText);
      if (r.volume) put(dot ? `; Vol. ${bookVolume}` : `, vol. ${bookVolume}`);
      break;
    case 'chapter':
      if (f.title && title) put(titled(title, sep));
      if (r.journal) { put(dot ? 'In ' : 'in '); put(noStop(r.journal), { italic: true }); }
      put(pubText);
      if (r.volume) put(dot ? `; Vol. ${bookVolume}` : `, vol. ${bookVolume}`);
      if (r.pages) put(dot ? `${r.volume ? ', ' : '; '}pp ${r.pages}` : `, pp. ${r.pages}`);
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
      // (a report, a patent or a program has no journal: who published it, its number and the year come next)
      const source = r.type === 'misc' && !r.journal ? [r.publisher, r.volume ? '' : r.issue].filter(Boolean).join(', ') : '';
      const apart = (): string => { const last = out[out.length - 1]?.text ?? ''; return !last ? '' : /[.,;?!]”?\s*$/.test(last) ? ' ' : sep; };
      if (!r.journal && !f.title && title && (source || r.year)) put(apart());
      put(source);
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
      const after = r.journal ? (f.journalComma ? ', ' : ' ') : source ? ', ' : '';
      if (f.yearAt === 'journal') {
        year(after);
        volume(', ');
        if (pages) put(`, ${pages}`);
      } else if (f.yearAt === 'volume') {
        volume(after);
        year(r.volume ? ' (' : after);
        if (r.year && r.volume) put(')');
        if (pages) put(`${r.volume || r.year ? ' ' : source ? ', ' : ''}${pages}`);
      } else {
        volume(after);
        if (pages) put(`, ${pages}`);
        year(' (');
        if (r.year) put(')');
      }
      if (r.doi && (f.doi === 'always' || (f.doi === 'no-pages' && !pages))) put(`${r.journal || r.year || r.volume || source ? f.doiSep : apart()}${doiAs(r.doi, f)}`);
      // (and a page on the web that has neither a journal nor a DOI, its address)
      if (addressShown(r) && !r.note.includes(r.url)) put(`${apart()}${r.url}`);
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
  if (note) pushAll(out, finish([{ text: (out.length ? ' ' : '') + note }]));
  return out;
}
