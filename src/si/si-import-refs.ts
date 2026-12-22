// The reference list of an imported SI and the citations in its text (Chem SI Assistant's
// core/si_import_refs.py, SPEC §13u.9).
//
// * splitEntries(texts): the reference list's paragraphs into numbered entries, found by their
//   numbers counting up ("(1)", "[1]", "1." or "1 "); without numbers each paragraph is one entry.
//   An entry with parts "a) …; b) …" gives one reference per part ("3a", "3b").
// * parseReference(text): an entry's authors, title, journal, year, volume, issue, pages, DOI and
//   web address in the common styles (ACS, RSC/Wiley, Nature). What can't be read stays whole as
//   the title of an "Other", so nothing is lost.
// * linkCitations(markup, numbers): numbered citations in imported text ("…^{3,4}", "[3]") become
//   the program's citations (@cite{r-…}); numbers with no reference are left as they are.

import { blankRef, cleanRef, type Reference } from '../document/references';
import { elementNumber } from '../chem/elements';
import { finditer, fullmatch, isDigit, isUpper, isSpace, match, rx, search, split, strip, rstrip, sub } from './py';
import { oneSpace } from '../text/space-runs';

export interface ImportedReference {
  /** "1", "3a" (as numbered in the SI; "" = none). */
  number: string;
  /** The entry as printed (plain text). */
  text: string;
  ref: Reference;
  keep: boolean;
  /** "" / "done" / why Crossref could not fill it. */
  looked_up: string;
  /** Which of the SI's reference lists it is in, from 0 (0 when there is one). */
  list?: number;
}

const MARKERS: [string, string, RegExp][] = [
  ['paren', '\\(\\s*(\\d{1,3})\\s*\\)', /^\(\s*(\d{1,3})\s*\)\s*\S/],
  ['bracket', '\\[\\s*(\\d{1,3})\\s*\\]', /^\[\s*(\d{1,3})\s*\]\s*\S/],
  // (a whole number, not the start of a longer one or of a decimal: "2" of "2010" or "2.5" is no entry's)
  ['dot', '(\\d{1,3})\\.(?!\\d)', /^(\d{1,3})\.\s+\S/],
  // (any text may follow the number: "2 (a) B. Jones", "3 van der Waals", "4 “Title”")
  ['plain', '(\\d{1,3})(?![\\d.,])', /^(\d{1,3})\s+[A-ZÀ-ɏa-z(“‘"']/],
];

/** [the numbering style of a list starting with `first`, its first number]. */
function style(first: string): [string, number] {
  for (const [name, , start] of MARKERS) {
    const m = start.exec(first);
    if (m) return [name, Number(m[1])];
  }
  return ['', 0];
}

/** [number, text] of a reference list's paragraphs. */
export function splitEntries(textsIn: string[]): [string, string][] {
  const texts = textsIn.filter((t) => t && strip(t)).map((t) => strip(t.replace(/\s+/g, ' ')));
  if (!texts.length) return [];
  const [kind, first] = style(texts[0]);
  if (!kind) return texts.flatMap((t, i) => parts(String(i + 1), t));
  const joined = ' ' + texts.join(' ');
  // (where each paragraph starts in it)
  const paraStarts = new Set<number>();
  let at = 1;
  for (const t of texts) { paraStarts.add(at); at += t.length + 1; }
  // every place that could start an entry, by its number: a marker after a space (the end of the entry before)
  const pattern = MARKERS.find(([n]) => n === kind)![1];
  const markers = new Map<number, Marker[]>();
  for (const m of finditer(rx(pattern + '\\s*(?=\\S)', '', (m, t) => /\s/.test(t.charAt(m.index - 1))), joined)) {
    const num = Number(m.group(1));
    const list = markers.get(num) ?? [];
    list.push({ index: m.index, end: m.end, para: paraStarts.has(m.index) });
    markers.set(num, list);
  }
  const starts: [number, number, number][] = [];
  for (let n = first, pos = 0; ; n++) {
    const all = (markers.get(n) ?? []).filter((m) => m.index >= pos);
    const m = n === first ? all[0] : nextMarker(kind, joined, all, (at) => !!markers.get(n + 1)?.some((x) => x.index >= at));
    if (!m) break;
    // (the full stop of "[2]." is part of the number)
    starts.push([n, m.index, kind === 'bracket' && /^\.\s/.test(joined.slice(m.end, m.end + 2)) ? m.end + 2 : m.end]);
    pos = m.end;
  }
  if (!starts.length) return texts.map((t, i) => [String(i + 1), t]);
  return starts.flatMap(([num, , e], k) => parts(String(num), strip(joined.slice(e, k + 1 < starts.length ? starts[k + 1][1] : joined.length))));
}

interface Marker { index: number; end: number; para: boolean }

/** Which of the places `all` with the next entry's number starts that entry. */
function nextMarker(kind: string, list: string, all: Marker[], goesOn: (from: number) => boolean): Marker | undefined {
  // (after the end of an entry: not a number inside one, "… 100 159–185")
  const after = (m: Marker): boolean => /[.)\]\d/a-z]\s?$/.test(list.slice(Math.max(0, m.index - 2), m.index));
  if (kind === 'plain') return all.find(after);
  // (an issue number, "75 (2), 123": punctuation follows it, at a paragraph's start too when the line broke there)
  // (but "[2]. Smith" at a paragraph's start is an entry, its full stop part of the number)
  const open = all.filter((m) => (!/[,;:.)]/.test(list.charAt(m.end)) || (kind === 'bracket' && m.para && /^\.\s/.test(list.slice(m.end, m.end + 2)))) && (kind !== 'dot' || after(m)));
  // (one that starts a paragraph before one inside a paragraph, and one with no volume before it and no page after it
  // before "75 (2) 123"; that one only when it is the one there is and the list goes on after it)
  const issue = (m: Marker): boolean => /\d\s?$/.test(list.slice(Math.max(0, m.index - 2), m.index)) && /\d/.test(list.charAt(m.end));
  return open.find((m) => m.para && !issue(m)) ?? open.find((m) => m.para) ?? open.find((m) => !issue(m)) ?? open.find((m) => goesOn(m.end));
}

/** An entry with parts "(a) …; (b) …" or "a) …; b) …" as one entry per part. */
function parts(number: string, text: string): [string, string][] {
  const marks = [...finditer(rx('\\(?([a-z])\\)\\s+(?=\\S)', '', (m, t) => m.index === 0 || /[;.]\s$/.test(t.slice(Math.max(0, m.index - 2), m.index))), text)];
  const letters = marks.map((m) => m.group(1)!);
  if (marks.length < 2 || letters.some((l, i) => l !== String.fromCharCode(97 + i))) return [[number, strip(text)]];
  return marks.map((m, k) => {
    const end = k + 1 < marks.length ? marks[k + 1].index : text.length;
    return [number + m.group(1), strip(rstrip(strip(text.slice(m.end, end)), ';'))];
  });
}

// Common journal abbreviations (CASSI), longest first when matched, so the title and the journal can be told apart.
const JOURNALS = [
  'J. Am. Chem. Soc.', 'J. Org. Chem.', 'Org. Lett.', 'Angew. Chem. Int. Ed.', 'Angew. Chem.',
  'Chem. Sci.', 'Nat. Chem.', 'Nature Chemistry', 'Science', 'Nature', 'Organometallics',
  'Inorg. Chem.', 'ACS Catal.', 'Chem. Eur. J.', 'Chem. - Eur. J.', 'Org. Synth.',
  'Eur. J. Org. Chem.', 'Tetrahedron Lett.', 'Tetrahedron: Asymmetry', 'Tetrahedron',
  'Synthesis', 'Synlett', 'Chem. Commun.', 'Phys. Chem. Chem. Phys.', 'J. Chem. Phys.',
  'J. Phys. Chem. A', 'J. Phys. Chem. B', 'J. Phys. Chem. C', 'J. Phys. Chem. Lett.',
  'J. Comput. Chem.', 'J. Chem. Theory Comput.', 'Chem. Rev.', 'Acc. Chem. Res.',
  'Org. Process Res. Dev.', 'Adv. Synth. Catal.', 'Beilstein J. Org. Chem.',
  'J. Med. Chem.', 'ACS Med. Chem. Lett.', 'Org. Biomol. Chem.', 'Green Chem.',
  'Dalton Trans.', 'JACS Au', 'ACS Cent. Sci.', 'Nat. Commun.', 'Nat. Catal.',
  'Nat. Synth.', 'Proc. Natl. Acad. Sci. U.S.A.', 'Proc. Natl. Acad. Sci. USA',
  'Bioorg. Med. Chem. Lett.', 'Bioorg. Med. Chem.', 'J. Nat. Prod.', 'Org. Chem. Front.',
  'Chin. J. Chem.', 'CCS Chem.', 'Chem. Soc. Rev.', 'J. Fluorine Chem.',
  'Synth. Commun.', 'Helv. Chim. Acta', 'Bull. Chem. Soc. Jpn.', 'Chem. Lett.',
  'J. Organomet. Chem.', 'Polyhedron', 'ChemCatChem', 'ChemistrySelect',
  'Asian J. Org. Chem.', 'Chem. Asian J.', 'Chem. - Asian J.', 'Eur. J. Inorg. Chem.',
  'RSC Adv.', 'New J. Chem.', 'Theor. Chem. Acc.', 'J. Mol. Struct.', 'Chem',
  'Cell Rep. Phys. Sci.', 'iScience', 'ACS Omega', 'Molecules', 'Org. React.',
  'Chem. Rec.', 'Synth. Met.', 'Macromolecules', 'ACS Macro Lett.', 'Polym. Chem.',
  'J. Chem. Inf. Model.', 'J. Chem. Educ.', 'Anal. Chem.', 'ChemBioChem',
  'ChemMedChem', 'ChemPhysChem', 'ChemSusChem', 'ChemPlusChem', 'Biochemistry',
  'J. Biol. Chem.', 'Nat. Chem. Biol.', 'ACS Chem. Biol.', 'Cell Chem. Biol.',
  'Chem. Biol.', 'J. Antibiot.', 'Appl. Environ. Microbiol.', 'Nucleic Acids Res.',
  'Mol. Microbiol.', 'J. Bacteriol.', 'Phys. Rev. Lett.', 'Phys. Rev. B',
  'Theoret. chim. Acta', 'Theor. Chim. Acta', 'Coord. Chem. Rev.', 'Chem. Mater.',
  'J. Mater. Chem. A', 'J. Mater. Chem.', 'Adv. Mater.', 'Adv. Funct. Mater.',
  'J. Catal.', 'Catal. Sci. Technol.', 'Faraday Discuss.', 'Chem. Phys. Lett.',
  'Mol. Phys.', 'J. Chem. Soc., Perkin Trans. 1', 'J. Chem. Soc., Chem. Commun.',
  'J. Chem. Soc.', 'Liebigs Ann. Chem.', 'Chem. Ber.', 'Synth. Met.', 'Heterocycles',
  'Carbohydr. Res.', 'Steroids', 'Phytochemistry', 'Org. Prep. Proced. Int.',
  'Can. J. Chem.', 'Aust. J. Chem.', 'Collect. Czech. Chem. Commun.',
  'Russ. Chem. Rev.', 'Mendeleev Commun.', 'Chem. Pharm. Bull.', 'J. Heterocycl. Chem.',
];
// (Python's sort is stable: equal lengths keep their order)
const JOURNAL_RE = [...JOURNALS].map((j, i) => [j, i] as const).sort((a, b) => b[0].length - a[0].length || a[1] - b[1])
  .map(([j]) => j.replace(/[.*+?^${}()|[\]\\/-]/g, '\\$&').replace(/ /g, '\\s?')).join('|');

const DOI = rx('(?:https?://\\s?(?:dx\\.)?doi\\.\\s?org/\\s?|doi:\\s*|DOI:?\\s*)?(?P<doi>10\\.\\s?\\d{4,9}/\\s?[^\\s]+?)(?=[.,;]?(?:\\s|$))', 'i');
const URL_RE = rx('https?://\\S+');
const UP = 'A-ZÀ-ÞĀ-ſ';       // capitals (with accents)
const LOW = "a-zß-ÿĀ-ſ'’\\-";
// After its capital, a surname goes on with small letters (accents, ' ’ - among them), a capital
// with a small letter after it ("McDonald", "O'Brien", "Smith-Jones"), or a space and a capital
// with a small letter after it ("Garcia Lopez"). Each character can be read in one way only: the
// accented letters of U+0100 to U+017F are both capitals and small letters and "-" is a small
// letter, so a pattern that let a part begin at any of them could split a long name in many ways,
// and trying them all took seconds on a long hyphenated or accented one.
const UP_ONLY = 'A-ZÀ-Þ';
const SURNAME = `(?:(?:van|von|der|de|del|da|di|le|la|du|ten|ter)\\s)*[${UP}](?:[${LOW}]|[${UP_ONLY}][${LOW}]|\\s[${UP}][${LOW}])*`;
// (each space after an initial's dot can be read one way only: a long run of initials that is no
// author then fails at once instead of trying every way to split its spaces)
const INITIALS = `(?:[${UP}][a-z]?\\s?\\.(?:\\s?-\\s?|\\s{1,2})?)+`;
const AUTHOR_SF = `${SURNAME},\\s?${INITIALS}(?:,?\\s?(?:Jr|Sr|II|III)\\.?)?`;
const AUTHOR_IF = `${INITIALS}\\s?${SURNAME}(?![.\\w])`;
const SEP = '(?:\\s?[;,]\\s?(?:and\\s|&\\s)?|\\s(?:and|&)\\s)';
const YEAR = '(?:1[89]|20)\\d\\d';
const PAGES = '[A-Za-z]?\\d+[A-Za-z]?(?:\\s?[-–—]\\s?[A-Za-z]?\\d+[A-Za-z]?)?';

export function tidy(text: string): string {
  let t = strip(text.replace(/\s+/g, ' '));
  t = sub(rx(`(?=${YEAR}\\s?,)`, '', (m, t) => m.index > 0 && /[A-Za-z.]/.test(t[m.index - 1])), ' ', t);    // "Chem.1978," (PDF)
  t = sub(rx('\\s+([,;:.])(?=\\s|$)'), '\\1', t);            // "10 , 6615"
  t = sub(rx('([A-Z])\\s\\.'), '\\1.', t);                    // "V . R." (PDF)
  return t;
}

type Found = Partial<Record<keyof Reference, unknown>>;

/** A reference from one entry as printed. Never fails: what can't be read is kept as the title of an "Other". */
export function parseReference(text: string): Reference {
  let t = tidy(text);
  const ref: Found = { ...blankRef('article') };
  let m = search(DOI, t);
  if (m) {
    ref.doi = rstrip(m.group('doi')!.replace(/\s/g, ''), '.');
    t = strip(t.slice(0, m.index) + t.slice(m.end));
  }
  m = search(URL_RE, t);
  if (m) {
    ref.url = rstrip(m[0], '.,;');
    t = strip(t.slice(0, m.index) + t.slice(m.end));
  }
  t = strip(rstrip(strip(sub(rx('\\s*(?:Available\\s+online|Retrieved\\s+from|Accessed|DOI:?)\\s*[.:]?\\s*$', 'i'), '', t)), '.,; '));
  for (const reader of [acs, initialsFirst, nature, authorsAndTitle]) {
    const found = reader(t);
    if (found) {
      for (const [k, v] of Object.entries(found)) if (v && !(Array.isArray(v) && !v.length)) (ref as Record<string, unknown>)[k] = v;
      return cleanRef(ref);
    }
  }
  ref.type = 'misc';
  ref.title = t;
  return cleanRef(ref);
}

const authorsOf = (s: string, pattern: string, stripChars: string): string[] => [...finditer(rx(pattern), s)].map((x) => strip(x[0], stripChars));

/** Authors (surname first) and then anything else: kept as the title of an "Other". */
function authorsAndTitle(t: string): Found | null {
  const m = match(rx(`(?P<authors>${AUTHOR_SF}(?:${SEP}${AUTHOR_SF})*)(?:\\s?(?:et\\s+al\\.))?[,.]?\\s+(?P<rest>\\S.*)$`), t);
  if (!m) return null;
  return { authors: authorsOf(m.group('authors')!, AUTHOR_SF, ' ,;'), title: strip(m.group('rest')!, ' .'), type: 'misc' };
}

/** Journal, year, volume (issue), pages at the end. */
function tail(rest: string): Record<string, string> | null {
  let m = search(rx(`(?P<journal>.*?)[\\s,]*(?P<year>${YEAR})\\s?,\\s?(?P<volume>\\d+[A-Z]?)(?:\\s?\\((?P<issue>[^)]{1,12})\\))?\\s?,\\s?(?P<pages>${PAGES})\\s*$`), rest);
  let keys = ['journal', 'year', 'volume', 'issue', 'pages'];
  if (!m) {
    m = search(rx(`(?P<journal>.*?)[\\s,]*(?P<year>${YEAR})\\s?,\\s?(?P<pages>${PAGES})\\s*$`), rest);
    keys = ['journal', 'year', 'pages'];
    if (!m) return null;
  }
  const out: Record<string, string> = {};
  for (const k of keys) out[k] = strip(m.group(k) ?? '');
  out.journal = strip(out.journal, ' ,');
  return out;
}

const ABBREVIATION = rx(`[${UP}][a-z]{0,5}\\.`);

/** [title, journal] of "Rapid Technique … Resolution. J. Org. Chem."; a title alone → [title, ""]. */
function splitTitleJournal(beforeIn: string): [string, string] {
  const before = strip(beforeIn, ' ,');
  const m = search(rx(`(?P<j>${JOURNAL_RE})\\.?$`, '', (m, t) => m.index === 0 || /[.?!,]\s?$/.test(t.slice(Math.max(0, m.index - 2), m.index))), before);
  if (m) return [strip(before.slice(0, m.index), ' ,.'), strip(m.group('j')!)];
  // Not a known journal: the capitalised words after the title's last full stop.
  const words = before.split(' ');
  let k = words.length;
  while (k > 0) {
    const w = words[k - 1];
    if (!(fullmatch(ABBREVIATION, w) || fullmatch(rx(`[${UP}][${LOW}A-Za-z]*\\.?`), w))) break;
    k--;
    if (k && /[.?!]$/.test(words[k - 1]) && !fullmatch(ABBREVIATION, words[k - 1])) break;   // (the title's last word)
  }
  if (k === words.length || (k && !/[.?!]$/.test(words[k - 1]))) return [strip(before, ' ,.'), ''];
  return [strip(words.slice(0, k).join(' '), ' ,.'), strip(words.slice(k).join(' '), ' ,')];
}

/** ACS: "Still, W. C.; Kahn, M.; Mitra, A. Title. J. Org. Chem. 1978, 43 (14), 2923–2925". */
function acs(t: string): Found | null {
  const m = match(rx(`(?P<authors>${AUTHOR_SF}(?:${SEP}${AUTHOR_SF})*)(?:\\s?(?:et\\s+al\\.))?[,.]?\\s+(?P<rest>\\S.*)$`), t);
  if (!m) return null;
  const authors = authorsOf(m.group('authors')!, AUTHOR_SF, ' ,;');
  const rest = m.group('rest')!;
  const yearFirst = match(rx(`\\((?P<year>${YEAR})[a-z]?\\)[.,]?\\s*(?P<rest>.*)$|(?P<year2>${YEAR})[a-z]?[.,]\\s*(?P<rest2>.*)$`), rest);
  if (yearFirst) {      // "Surname, I. (2004), Title. Journal 7: 1-9"
    const year = yearFirst.group('year') ?? yearFirst.group('year2');
    const after = yearFirst.group('year') ? yearFirst.group('rest')! : yearFirst.group('rest2')!;
    const tl = search(rx(`(?P<before>.+?),?\\s(?P<volume>\\d+)(?:\\s?\\((?P<issue>[^)]+)\\))?\\s?[:,]\\s?(?P<pages>${PAGES})$`), after);
    if (tl) {
      const [title, journal] = splitTitleJournal(tl.group('before')!);
      return { authors, title, journal, year, volume: tl.group('volume'), issue: tl.group('issue') ?? '', pages: tl.group('pages') };
    }
    return { authors, year, title: strip(after, ' .'), type: 'misc' };
  }
  const tl = tail(rest);
  if (!tl) return null;                 // (perhaps Nature's style: tried next)
  const [title, journal] = splitTitleJournal(tl.journal);
  const { journal: _j, ...others } = tl;
  return { authors, title, journal, ...others };
}

/** RSC / Wiley / Elsevier: "W. C. Still, M. Kahn and A. Mitra, J. Org. Chem., 1978, 43, 2923." */
function initialsFirst(t: string): Found | null {
  const m = match(rx(`(?P<authors>${AUTHOR_IF}(?:${SEP}${AUTHOR_IF})*)(?:\\s?(?:et\\s+al\\.))?\\s?[,.:]\\s*(?P<rest>\\S.*)$`), t);
  if (!m) return null;
  const authors: string[] = [];
  for (const x of finditer(rx(AUTHOR_IF), m.group('authors')!)) {   // "W. C. Still" → "Still, W. C."
    const a = strip(x[0]);
    const name = match(rx(`(?P<given>${INITIALS})\\s?(?P<family>.+)$`), a);
    authors.push(name ? `${strip(name.group('family')!)}, ${strip(name.group('given')!)}` : a);
  }
  const tl = tail(m.group('rest')!);
  if (!tl) return null;
  let [title, journal] = splitTitleJournal(tl.journal);
  if (!journal) [journal, title] = [title, ''];         // (no title in these styles: it is the journal)
  const { journal: _j, ...others } = tl;
  return { authors, title, journal, ...others };
}

/** Nature: "Still, W. C., Kahn, M. & Mitra, A. Title. J. Org. Chem. 43, 2923–2925 (1978)". */
function nature(t: string): Found | null {
  const m = search(rx(`(?P<before>.*?)\\s(?P<volume>\\d+),\\s?(?P<pages>${PAGES})\\s?\\((?P<year>${YEAR})\\)$`), t);
  if (!m) return null;
  const head = match(rx(`(?P<authors>${AUTHOR_SF}(?:${SEP}${AUTHOR_SF})*)\\s+(?P<rest>\\S.*)$`), m.group('before')!);
  if (!head) return null;
  const authors = [...finditer(rx(AUTHOR_SF), head.group('authors')!)].map((x) => strip(x[0]));
  const [title, journal] = splitTitleJournal(head.group('rest')!);
  return { authors, title, journal, year: m.group('year'), volume: m.group('volume'), pages: m.group('pages') };
}

/** The reference list's paragraphs as imported references, each parsed. */
export const readList = (texts: string[]): ImportedReference[] =>
  splitEntries(texts).map(([number, text]) => ({ number, text, ref: parseReference(text), keep: true, looked_up: '' }));

// ---------------------------------------------------------------------- citations

/**
 * {number as cited: [reference IDs]} for the text that cites list `list`: its own numbers, and the other lists' for
 * numbers it doesn't have (a second list numbered on from the first).
 */
export function citationMapFor(found: ImportedReference[], ids: Map<number, string>, list: number): Map<string, string[]> {
  const pick = (k: number): Map<string, string[]> => citationMap(found, new Map([...ids].filter(([i]) => (found[i].list ?? 0) === k)));
  const out = pick(list);
  // (a number whose reference in this list was left out cites nothing, not another list's reference of that number)
  const own = citationMap(found, new Map(found.flatMap((r, i): [number, string][] => ((r.list ?? 0) === list ? [[i, r.number]] : []))));
  // (the nearest list before it first, then those after it)
  const others = [...new Set(found.map((r) => r.list ?? 0))].filter((k) => k !== list).sort((a, b) => (a < list && b < list ? b - a : a - b));
  for (const k of others) for (const [n, rids] of pick(k)) if (!out.has(n) && !own.has(n)) out.set(n, rids);
  return out;
}

/** {number as cited: [reference IDs]}: "3" cites all of 3a, 3b…; `ids` gives each kept imported reference's ID (by its index in `found`). */
export function citationMap(found: ImportedReference[], ids: Map<number, string>): Map<string, string[]> {
  const out = new Map<string, string[]>();
  const add = (k: string, rid: string): void => { const l = out.get(k); if (l) l.push(rid); else out.set(k, [rid]); };
  found.forEach((r, k) => {
    const rid = ids.get(k);
    if (!rid || !r.number) return;
    add(r.number, rid);
    const m = fullmatch(rx('(\\d+)[a-z]'), r.number);
    if (m) add(m.group(1)!, rid);
  });
  return out;
}

/** "3,4" → ["3", "4"]; "3–5" → 3, 4, 5; "3a" → ["3a"]; null if it is not that. */
export function numbersOf(spec: string): string[] | null {
  const out: string[] = [];
  // (runs of spaces read as one: the split would retry from each space of a long run)
  for (const part of split(rx('\\s*,\\s*'), strip(oneSpace(spec)))) {
    const r = fullmatch(rx('(\\d+)\\s*[-–—]\\s*(\\d+)'), part);
    if (r) {
      const a = Number(r.group(1)), b = Number(r.group(2));
      if (!(b - a > 0 && b - a < 50)) return null;
      for (let i = a; i <= b; i++) out.push(String(i));
    } else if (fullmatch(rx('\\d+[a-z]?'), part)) out.push(part);
    else return null;
  }
  return out.length ? out : null;
}

// Words a superscript number after which is not a citation: units, substituent labels and groups, single letters.
const NOT_BEFORE = rx('(?:(?:[A-Za-z]|[a-zµμ]?m|[kM]?Hz|[kmµμ]?[gL]|[mµμ]?mol|[mµ]?M|min|cm|mm|nm|Å|eV|kJ|kcal|cal|bar|Pa|ppm|Ar|Het|Nu|PG|Ln|Me|Et|Pr|Bu|Ph|Bn|Ts|Ms|Tf|Ac|Bz|Boc|Cbz|Si|Sn|Ge|Pd|Pt|Rh|Ir|Ru|Cu|Ni|Co|Fe|Zn|Mg|Li|Na|Cs|Al|Ti|Zr)\\s?)$', '', (m, t) => m.index === 0 || !/[A-Za-z]/.test(t[m.index - 1]));

/**
 * An orbital set in brackets, whose superscript counts its electrons: (t_{2g})^{6}, (t2g)^{6},
 * [t_{2g}]^{6}, (e_{g}*)^{2}, (t_{2g}↑)^{3}, (a_{1g})^{2}. Its label is a Mulliken symmetry symbol
 * (IUPAC Green Book, Quantities, Units and Symbols in Physical Chemistry, 3rd ed., 2007, symmetry
 * species): a lowercase a, b, e or t for an orbital, with a number, g or u, or both, after it, then a
 * star or a spin arrow. Any other bracketed subscript, (k_{obs})^{12}, (T_{1})^{12}, (pK_{a})^{3},
 * (R_{f})^{12}, can be followed by a citation.
 */
const ORBITAL_SET = /[([]\s*[abet](?:_\{(?:\d[gu]?|[gu])\}|\d[gu]?|[gu])[*↑↓]?\s*[)\]]$/;

/**
 * Is the text before a superscript number one after which it is no citation, whatever comes before
 * that: a power of ten (10⁴, 2.0 × 10⁴, ~10⁴, ca.10³, not 2010), an orbital (sp³ in C(sp³)–H and Csp³, but not "grasp"), a
 * Greek letter (η⁵, κ², μ³, Δ⁹), a subscript (t₂g⁶ written t_{2g}^{6}) or an orbital set in brackets. A number otherwise
 * (compound 12, 2019, CDCl3, DMSO-d6) can be followed by a citation.
 */
const notAfter = (before: string): boolean =>
  /(?:^|[^A-Za-z0-9])10$/.test(before) || (/sp$/.test(before) && !/[a-z]sp$/.test(before))
  || /[\u0370-\u03ff\u1f00-\u1fff]$/u.test(before) || (/_\{[^{}]*\}$/.test(before) && !formulaCount(before))
  || ORBITAL_SET.test(before);

/**
 * A subscript that is a formula's count: digits after an element's symbol or a closing bracket
 * (CDCl_{3}, Na_{2}, Fe(CN)_{6}), after which a superscript number can be a citation. Any other
 * subscript (t_{2g}, e_{g}, d_{xy}, [α]_{D}, k_{obs}, x_{1}) labels what the superscript counts.
 */
function formulaCount(before: string): boolean {
  const m = /(?:(?:^|[^A-Za-z])([A-Z][a-z]?)|[A-Z][a-z]?([A-Z][a-z]?)|[)\]])_\{\d+\}$/.exec(before);
  if (!m) return false;
  const sym = m[1] ?? m[2];
  // (T alone is a term symbol or a time, T_{1}, not tritium)
  return sym === undefined || (sym !== 'T' && elementNumber(sym) !== undefined);
}

/** Words after a bracketed pair that make it a reaction's order ("[3,3] sigmatropic", "[1,2] shift", "[2,3] Wittig"), not a citation. */
const REACTION_ORDER = /^\s+(?:sigmatropic|shifts?|rearrangements?|migrations?|cycloadditions?|annulations?|dipolar|electrocycli[cz]\w*|cyclizations?|hydride|alkyl|aryl|Wittig|Brook|Stevens|Meisenheimer|Claisen|Cope)\b/i;

/** Numbered citations in imported text (stored text format) as the program's citations of those references. */
export function linkCitations(markup: string, numbers: Map<string, string[]>): string {
  if (!numbers.size || !markup) return markup;
  const cite = (spec: string): string | null => {
    const found = numbersOf(spec);
    if (!found || found.some((n) => !numbers.has(n))) return null;
    const ids: string[] = [];
    for (const n of found) for (const rid of numbers.get(n)!) if (!ids.includes(rid)) ids.push(rid);
    return '@cite{' + ids.join(',') + '}';
  };
  let out = sub(rx('\\^\\{(\\d+[a-z]?(?:\\s*[,–—-]\\s*\\d+[a-z]?)*)\\}'), (m) => {
    const before = markup.slice(0, m.index);
    const after = markup.slice(m.end, m.end + 1);
    if (!before || isSpace(before.slice(-1)) || search(NOT_BEFORE, before) || notAfter(before) || (after && (isUpper(after) || isDigit(after)))) return m[0];   // (an isotope "^{13}C", a unit, R^{1}…)
    return cite(m.group(1)!) ?? m[0];
  }, markup);
  // (not a ring locant or a name's bracket: "benzo[d][1,3]dioxole", "[3,3]-sigmatropic", "cucurbit[7]uril",
  // nor the order of a shift or cycloaddition: "a [3,3] sigmatropic", "a [1,2] shift"; but "[1]-[3]" is cited)
  const text = out;
  out = sub(rx('\\s?\\[(\\d+[a-z]?(?:\\s*[,–—-]\\s*\\d+[a-z]?)*)\\]'), (m) => {
    const rest = text.slice(m.end, m.end + 40);
    if (/^[\p{L}\p{N}]/u.test(rest) || /^[-‐‑]\p{L}/u.test(rest) || (m.group(1)!.includes(',') && REACTION_ORDER.test(rest))) return m[0];
    return cite(m.group(1)!) ?? m[0];
  }, out);
  return out;
}

