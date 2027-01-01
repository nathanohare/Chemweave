// A manuscript (a Chemweave document) linked to its SI project. The manuscript's compound numbers
// lead (maintainer, 2026-11-17): they are Compound Number fields, numbered in order of first mention,
// with a letter typed after the number for a series (2a, 2b), and each number knows which SI
// compound each of its letters is (seq.si). renumberPlan gives the SI IDs to change so the SI
// matches, which the app writes into the SI as Manual IDs (Renumber SI). Labels and pages of the
// SI ("Table S1", "S6") are SI fields (document.ts, kind 'si') that follow the SI
// (updateSiFields). Compound numbers typed as bold text (a manuscript from Word) can be made
// Compound Number fields (linkTypedIds). checkAgainstSi compares the manuscript with the SI, as
// SI Assistant's Manuscript check does for the direction that matters (manuscript → SI):
// compounds mentioned that the SI doesn't have, IDs that differ, and yields, ee and dr in the
// manuscript's tables and sentences that differ from the SI's.

import { bookmarksOf } from '../document/bookmarks';
import { COMPOUND, OBJECT_CHAR, fieldTexts, nextObjectId, usedObjects, type DocObject, type DocText, type SiFieldWhat } from '../document/document';
import { parseRev, revText, withoutGone } from '../document/revisions';
import type { TableCell, TextRun } from '../model';
import type { SiTarget } from './compile-doc';
import { fieldKeys, printedName, valuesOf, type SiProject } from './project';
import { partText } from './fields';
import * as C from './ms-check';
import { CELL_NUMBER, ISOLATED_ONLY, NOT_THE_PRODUCTS, headerField, isQuant, isRacemic, noYield, parseValues, yieldKinds } from './ms-parse';
import { notAfter } from '../regex-behind';
import { oneSpace } from '../text/space-runs';
import { letterId } from '../chem/compound-numbers';
import { paraCount } from '../text/paragraphs';

/** What the manuscript needs from the SI: its targets (compounds and labels) and the page each is on. */
export interface SiView {
  title: string;
  targets: SiTarget[];
  /** Each target's SI page ("S6"), by its key. */
  pages: Map<string, string>;
  /** Each compound's yield, ee and dr as the SI gives them (by compound id), for the check. */
  data: Map<string, SiData>;
}

/** A compound's values in the SI, as typed there. */
export interface SiData { yield?: string; ee?: string; dr?: string; name?: string }

type SiObj = Extract<DocObject, { kind: 'si' }>;

/** Each target's SI page from the compiled SI laid out: `paraPage[i]` is paragraph i's page ("S6"). */
export function siPages(compiled: Pick<DocText, 'paras'>, targets: SiTarget[], paraPage: readonly string[]): Map<string, string> {
  const byMark = new Map(bookmarksOf(compiled).map((b) => [b.name, b.para]));
  const out = new Map<string, string>();
  for (const t of targets) {
    const para = t.mark ? byMark.get(t.mark) : undefined;
    const page = para === undefined ? '' : paraPage[para] ?? '';
    if (page) out.set(t.key, page);
  }
  return out;
}

/** What an SI field shows now (null when the SI no longer has what it points at). */
export function siFieldText(o: Pick<SiObj, 'what' | 'key'>, view: SiView): string | null {
  const t = view.targets.find((x) => x.key === o.key);
  if (!t) return null;
  if (o.what === 'page') return view.pages.get(o.key) ?? null;
  return t.label || null;
}

export interface SiUpdate {
  /** The document with its SI fields brought up to date (the same object when nothing changed). */
  t: DocText;
  changed: number;
  /** Fields whose compound or label is no longer in the SI (they keep their last text). */
  missing: number[];
}

/**
 * The objects the document still uses, with their ids. A deleted table, note or field stays in the
 * objects until the document is saved (pruneObjects): it is not checked, counted or renumbered.
 */
function liveObjects(t: DocText): [string, DocObject][] {
  const used = usedObjects(t);
  return Object.entries(t.objects).filter(([k]) => used.has(Number(k)));
}

/** Every SI label and page of the document (in the text, its tables and notes) as the SI now has it (compound IDs are the manuscript's own). */
export function updateSiFields(t: DocText, view: SiView): SiUpdate {
  const objects = { ...t.objects };
  let changed = 0;
  const missing: number[] = [];
  for (const [k, o] of liveObjects(t)) {
    if (o.kind !== 'si' || o.what === 'id') continue;
    const text = siFieldText(o, view);
    if (text === null) { missing.push(Number(k)); continue; }
    if (text !== o.text) { objects[Number(k)] = { ...o, text }; changed++; }
  }
  return { t: changed ? { ...t, objects } : t, changed, missing };
}

// ---------------------------------------------------------------- compound numbers

/** A compound number as typed: 2a, 12, 3b′, 4a''. */
const ID_TOKEN = notAfter(/(\d{1,3})([a-z]{0,2}[′'″]{0,2})(?![\p{L}\p{N}′'″])/gu, /[\p{L}\p{N}′'″-]/u);
/** The letters typed after a compound number field (2 + "a"). */
const LETTERS = /^[a-z]{1,2}[′'″]{0,2}(?![\p{L}\p{N}])/u;

/** Text deleted with Track Changes. */
const deleted = (r: TextRun): boolean => !!r.rev && parseRev(r.rev)?.kind === 'del';

/** Text put in with Track Changes, which only the Original view leaves out. */
const PUT_IN: TextRun = { text: ' ', rev: revText({ kind: 'ins', author: '', date: '' }) };

/**
 * The letters typed after the compound number field run `i` is, over as many runs as they are in: a prime put in
 * after 1b with Track Changes is a run of its own. A deleted letter isn't one of a number that stays (`original`: it is,
 * in the view that shows the text as it was), nor one put in of a number that is deleted. Text raised or lowered beside the
 * number (a table's footnote letter after 2 or 2a), or in another look than the first letter (a word in italics), is no
 * part of them, but for primes.
 */
function lettersAfter(runs: readonly TextRun[], i: number, original = false): string {
  const kind = original ? null : deleted(runs[i]) ? 'ins' : 'del';
  let text = '', first = runs[i], apart = false;
  // (two letters, two primes and what follows them say it all)
  for (let k = i + 1; k < runs.length && text.length < 5; k++) {
    const r = runs[k];
    if (r.obj !== undefined) break;
    if (!r.text || (kind && r.rev && parseRev(r.rev)?.kind === kind)) continue;
    // (the letters may be bold or not beside the number, but as the first of them is)
    if (first === runs[i]) first = { ...r, sup: first.sup, sub: first.sub };
    apart ||= !!r.sup !== !!first.sup || !!r.sub !== !!first.sub || !!r.bold !== !!first.bold || !!r.italic !== !!first.italic;
    const more = apart ? /^[′″]*/.exec(r.text)![0] : r.text;
    text += more;
    if (more.length < r.text.length) break;
  }
  return LETTERS.exec(text)?.[0] ?? '';
}
/** Words a bold number after them is a label or an entry, not a compound. */
const NOT_COMPOUND = /\b(?:tables?|figures?|figs?\.|figs|schemes?|charts?|equations?|eqs?\.|eqs|entry|entries|step|refs?\.?|pages?|sections?)\s*$/i;
/**
 * The same for a plain number joined to the first by "and", "or", "to", "&" or a dash: "Figures 1 and 2",
 * "Tables 1–3". After a comma or with a letter it can be a compound: "Table 2, entries 1–3, 3a", "In Schemes 1, 2, 3a".
 */
const NOT_COMPOUND_NEXT = /\b(?:tables|figures|figs\.?|schemes|charts|equations|eqs\.?|entries|refs\.?|pages|sections)\s?\d{1,3}(?:\s?[–—-]\s?\d{1,3})?\s?(?:[–—-]|(?:and|or|to|&)\s)\s?$/i;

const normId = (s: string): string => s.replace(/\s+/g, '').replace(/['″]/g, (m) => (m === '″' ? '′′' : '′')).toLowerCase();

/** The SI's compounds by their ID as printed (compared as SI Assistant does: no spaces or capitals, any prime). */
function idIndex(view: SiView): Map<string, SiTarget> {
  const m = new Map<string, SiTarget>();
  for (const t of view.targets) if (t.kind === 'compound' && t.label && t.label !== 'ID?') m.set(normId(t.label), t);
  return m;
}

/** What reading mentions needs: the objects, what the numbers show, and the SI's compounds. */
interface Ctx { objects: Record<number, DocObject>; shown: Map<number, string>; ids: Map<string, SiTarget>; keys: Set<string>; /** The document as the markup view shows it. */ t: DocText; /** The Original view: with what was deleted, without what was put in. */ original: boolean }

/** What the markup view shown leaves out (deleted text in No Markup): not read here, so the numbers and compounds are the page's. */
type Gone = ((r: TextRun) => boolean) | undefined;

/** (kept per document and SI as they are now: the panel asks several things of the same pair after each change) */
const ctxCache = new WeakMap<DocText, { view: SiView; gone: Gone; ctx: Ctx }>();

/** Whether a markup view shows the text as it was before the changes. */
const isOriginal = (gone: Gone): boolean => !!gone?.(PUT_IN);

function ctxOf(whole: DocText, view: SiView, gone?: Gone): Ctx {
  const had = ctxCache.get(whole);
  if (had && had.view === view && had.gone === gone) return had.ctx;
  const t = gone ? withoutGone(whole, gone) : whole;
  const ctx: Ctx = { t, objects: t.objects, shown: fieldTexts(whole, undefined, undefined, gone), ids: idIndex(view), keys: new Set(view.targets.filter((x) => x.kind === 'compound').map((x) => x.key)), original: isOriginal(gone) };
  ctxCache.set(whole, { view, gone, ctx });
  return ctx;
}

/** The compound number field a run is (a Compound seq, or a reference to one): the seq's id. */
function numberSeq(r: TextRun, objects: Record<number, DocObject>): number | null {
  if (r.obj === undefined) return null;
  const o = objects[r.obj];
  if (o?.kind === 'seq' && o.name === COMPOUND) return r.obj;
  if (o?.kind === 'ref') { const s = objects[o.target]; return s?.kind === 'seq' && s.name === COMPOUND ? o.target : null; }
  return null;
}

/** What follows a number that is an amount, not a compound: "1.5 equiv", "3 h", "80 °C", "5 mol%". */
const UNIT_AFTER = /^[    ]?(?:equiv|eq\b|eq\.|mmol|µmol|μmol|mol\b|mol\s?%|mol%|wt\s?%|mg\b|kg\b|g\b|mL\b|µL\b|μL\b|L\b|h\b|hrs?\b|min\b|s\b|d\b|days?\b|°|º|K\b(?![ \u00a0-](?:[Ss]alts?|[Cc]omplex(?:es)?|[Aa]dducts?|[Ee]nolates?|[Aa]lkoxides?|[Pp]henoxides?|[Cc]arboxylates?)\b(?! bath))|M\b|mM\b|N\b|%|Hz\b|MHz\b|nm\b|ppm\b|atm\b|bar\b|psi\b|W\b|V\b|mA\b|steps?\b|×|x\b|times\b|cm\b|mm\b|Å)/;
/** A paragraph that starts the list of references: bold numbers after it are volumes and years. */
const REFERENCES_HEAD = /^\s*(?:\d+\.?\s*)?(?:references(?:\s+and\s+notes)?|notes\s+and\s+references|bibliography|literature\s+cited|works\s+cited)\s*:?\s*$/i;
/** Paragraph styles whose numbers are a heading's ("2.1 Synthesis"), not compounds. */
const HEADING_STYLE = /^(?:heading\s*\d|title|subtitle|toc\s*\d|tocheading|caption)/i;

/** Where typed compound numbers are not looked for: paragraphs in heading styles, and the text from the references on. */
export interface TypedScope { paras?: readonly ({ style?: string } | undefined)[]; /** The references start at this object (a bibliography). */ stopAt?: (obj: number) => boolean; /** Runs the markup view leaves out: read as if not there (`paras` are those without them). */ gone?: Gone; /** One among the references: no typed number in it is a compound's. */ inRefs?: boolean }

/** A word before a bold number that says it is a compound's: "Compd. |55|, 78% yield", "Compound No. |55|". */
const COMPOUND_WORD = /(?:^|[^A-Za-z])(?:compounds?|compds?|cmpds?|cpds?|nos?|products?|prods?|substrates?|ligands?|ligs?|catalysts?|cats?|reagents?|intermediates?|isomers?|adducts?|salts?|complex(?:es)?|derivatives?|precursors?)\.?,?\s?$/i;
/** The end of a journal's title: a word that is nothing else ("Tetrahedron"), or in short with its full stops, two words or more ("Org. Lett.", "Angew. Chem., Int. Ed.", "Chem.-Eur. J.", "Proc. Natl. Acad. Sci. U.S.A."; not the "MeOH." a sentence ends with). */
const JOURNAL_WHOLE = /(?:^|[^A-Za-z])(?:Tetrahedron|Asymmetry|Synlett|Macromolecules|Organometallics|Polyhedron|ChemBioChem|ChemMedChem|ChemCatChem|Chimia|Langmuir|Talanta|JACS|JOC|PNAS|[Ii]bid\.?),?\s?$/, JOURNAL_SHORT = /(?:^|[\s(;,])(?:[A-Z][A-Za-z]{0,14}(?:\.,?\s?|,?\s|\.?-)){1,10}[A-Z][A-Za-z]{0,14}\.(?:\s[A-Z])?,?\s?$/;
/** One that is a heading's word too ("Synthesis |55|, 57"): a title only with a year or a page of three digits. */
const JOURNAL_WORD = /(?:^|[^A-Za-z])(?:Nature|Science|Synthesis|Cell|Chem|Molecules|Biochemistry|Heterocycles|Chirality|Chemistry|Letters|Communications|Reviews|Reports|Research|Society|Edition|Catalysis|Biology|Materials|Advances|Acta),?\s?$/;
/** A year before the number, "2019, |55|", "(2019), |55|"; not "In 2019, |55| was isolated". */
const YEAR_BEFORE = /(?:^|\D)(?:1[89]|20)\d\d\)?\s?[,;:]?\s?$/, YEAR_IN_PROSE = /(?:^|[^A-Za-z])(?:in|since|by|until|from|before|after)\s(?:1[89]|20)\d\d\)?\s?[,;:]?\s?$/i;
/** After the number its issue, if any, and a page that ends there: ", 1234.", "(3), 1234-1240.", ": e2019 (1999)", " (2014) 1234", ", 1234 ff.", ", 123a.", ", 1234 and 1240."; not ", 78% yield" or ", 2 mg". */
const PAGE_AFTER = /^\s?(?:\(\d{1,5}(?:[-–]\d{1,5})?\)\s?[,:]?|[,:])\s?(?:pp?\.\s?)?[A-Za-z]{0,2}(?:\d{3,9}(?:[a-z]|\s?ff?(?![A-Za-z]))|\d{1,9}(?:\s?(?:[-–]|(?:and|&)\s)\s?[A-Za-z]{0,2}\d{1,9})?)\s?(?=$|[.,;](?!\d)|[)\][]|\(\s?(?:1[89]|20)\d\d\s?\))/;
const YEAR_AFTER = /^\s?\(\s?(?:1[89]|20)\d\d\s?\)/, PAGE_ALONE = /^\s\d{2,9}(?:\s?[-–]\s?\d{1,9})?(?=$|[.,;)\]])/, LONG_PAGE = /^\D*(?:\(\d+\)\D*)?\d{3}/, PAGE_AND_YEAR = /^[^()\n]{0,3}(?:\(\d{1,5}\))?[^()\n]{1,24}\(\s?(?:1[89]|20)\d\d\s?\)/;
/**
 * Whether a bold number is a journal's volume and not a compound's: only where a citation says so on both sides, by a
 * journal's title or a year before it, and a page or a year after it. `italicAt`: whether the text is in italics so many
 * characters into `before` (a title no list has).
 */
function isVolume(before: string, after: string, italicAt: (k: number) => boolean): boolean {
  const year = YEAR_BEFORE.test(before), title = year ? before.replace(/[\s,;:(]{0,4}\d{4}\)?\s?[,;:]?\s?$/, ' ') : before, page = PAGE_AFTER.test(after);
  const word = /(?:^|[^A-Za-z])([A-Z][A-Za-z]{2,})[^A-Za-z]{0,3}$/.exec(title);
  const slanted = !!word && italicAt(word.index + word[0].indexOf(word[1])), dated = page && PAGE_AND_YEAR.test(after);
  // ("Catalysts", in italics or with a page of three digits and a year, is a journal too)
  if (COMPOUND_WORD.test(before) && !slanted) return dated && LONG_PAGE.test(after);
  if (slanted || JOURNAL_WHOLE.test(title) || JOURNAL_SHORT.test(title) || (JOURNAL_WORD.test(title) && (year || LONG_PAGE.test(after)))) return page || (year && PAGE_ALONE.test(after)) || YEAR_AFTER.test(after) || (year && /^\s?(?:\(\d{1,5}\))?\s?(?:$|[.,;)\]])/.test(after));
  if (year) return page && !YEAR_IN_PROSE.test(before);
  return dated && !/(?:^|[^A-Za-z])[a-z]{2,}\s?$/.test(before);
}

/** A typed compound number: where it starts, its digits end and its letters end in the text its runs give (textRead), its number and the letters after it, and whether it is deleted (one that isn't can have deleted text in it, which is no part of it). `split`: its digits are not one stretch of text decided at once (some typed with Track Changes on, or with deleted text between them), so one field can't stand for them. */
interface TypedId { at: number; digits: number; end: number; num: string; letters: string; del: boolean; split: boolean }

/** The text of some runs, a field as one character and those `gone` left out, and where each run starts in it. */
function textRead(runs: readonly TextRun[], gone?: Gone): { full: string; starts: number[] } {
  const starts: number[] = [];
  let full = '';
  for (const r of runs) { starts.push(full.length); if (!gone?.(r)) full += r.obj !== undefined ? OBJECT_CHAR : r.text; }
  return { full, starts };
}

/** Where the references start in the text read from some runs (textRead): their heading, or the bibliography itself; its end when there are none. */
function referencesAt(runs: readonly TextRun[], full: string, starts: readonly number[], scope: TypedScope): number {
  let stop = full.length;
  let at = 0;
  for (const line of full.split('\n')) {
    if (REFERENCES_HEAD.test(line) && at > 0) { stop = at; break; }
    at += line.length + 1;
  }
  if (scope.stopAt) runs.forEach((r, i) => { if (r.obj !== undefined && !scope.gone?.(r) && scope.stopAt!(r.obj) && starts[i] < stop) stop = starts[i]; });
  return stop;
}

/**
 * Bold text's compound numbers: each match with where it is in the text. Left alone, since
 * they are not compounds: numbers after "Table", "entry"…; decimals and their parts ("2.1",
 * "1.5"); amounts ("3 h", "5 mol%"); a heading's number (a heading style, or "2. Results" at the
 * start of a paragraph); and everything from the references on (volumes, years).
 */
function typedIds(runs: readonly TextRun[], scope: TypedScope = {}): TypedId[] {
  const out: TypedId[] = [];
  // the whole text (a field is one character), to look round each number and to know its paragraph
  const { starts, full } = textRead(runs, scope.gone);
  // where the references start: their heading, or the bibliography itself
  const stop = referencesAt(runs, full, starts, scope);
  const paraAt = (k: number): number => { let n = 0; for (let j = full.indexOf('\n'); j >= 0 && j < k; j = full.indexOf('\n', j + 1)) n++; return n; };
  // the bold text, runs side by side as one (a letter or prime typed with Track Changes on, or in another color, is a run of its
  // own), and deleted text apart, as it is no part of a number that stays (lettersAfter)
  const original = isOriginal(scope.gone);
  const italicAt = (k: number): boolean => { for (let i = runs.length - 1; i >= 0; i--) if (starts[i] <= k && runs[i].text && !scope.gone?.(runs[i])) return !!runs[i].italic; return false; };
  type Bold = { text: string; places: number[]; revs: string[]; /** Whether each character is in italics. */ slant: boolean[]; del: boolean };
  const bold: Bold[] = [];
  let live: Bold | null = null, cut: Bold | null = null;
  runs.forEach((r, i) => {
    if (!r.text || scope.gone?.(r)) return;
    const del = !original && deleted(r), reads = !!r.bold && r.obj === undefined && !r.sup && !r.sub;
    if (!del) cut = null;
    if (!reads) { cut = null; if (!del) live = null; return; }
    let to: Bold | null = del ? cut : live;
    if (!to) { to = { text: '', places: [], revs: [], slant: [], del }; bold.push(to); if (del) cut = to; else live = to; }
    to.text += r.text;
    const rev = parseRev(r.rev), who = rev ? `${rev.kind} ${rev.author}${rev.over ? ` over ${rev.over.author}` : ''}` : '';
    for (let k = 0; k < r.text.length; k++) { to.places.push(starts[i] + k); to.revs.push(who); to.slant.push(!!r.italic); }
  });
  // digits beside each other of which one is deleted and the other was there before too: parts of one number (12 with its 2 deleted), as
  // read without what was put in (also in a view that hides the deleted text: rejecting brings it back)
  const parted = new Set<number>();
  let was: { at: number; digit: boolean; del: boolean } | null = null, shown: { at: number; digit: boolean } | null = null, over = false;
  runs.forEach((r, i) => {
    const hidden = !!scope.gone?.(r);
    if (!r.text || (hidden && !deleted(r))) return;
    // (text put in and shown stands between them, the ", " of "1, 2" typed over " and ")
    if (parseRev(r.rev)?.kind === 'ins') { if (!hidden && !deleted(r)) { shown = null; over = false; } return; }
    const del = deleted(r), reads = !!r.bold && r.obj === undefined && !r.sup && !r.sub;
    const digit = (ch: string) => reads && ch >= '0' && ch <= '9';
    if (was?.digit && digit(r.text[0]) && was.del !== del) { parted.add(was.at); if (!hidden) parted.add(starts[i]); }
    // (digits with other deleted text hidden between them, the "1 and 2" shown as 12: rejecting that brings two numbers back)
    if (!del) {
      if (over && shown?.digit && digit(r.text[0])) { parted.add(shown.at); parted.add(starts[i]); }
      shown = { at: starts[i] + r.text.length - 1, digit: digit(r.text[r.text.length - 1]) };
    }
    over = del && (over || hidden);
    // (hidden text has no place in the text read)
    was = { at: hidden ? -1 : starts[i] + r.text.length - 1, digit: digit(r.text[r.text.length - 1]), del };
  });
  for (const { text, places, revs, slant, del } of bold) {
    for (const m of text.matchAll(ID_TOKEN)) {
      // (a second letter in another look than the first is no part of them, as lettersAfter reads them back)
      const from = m.index! + m[1].length, letters = m[2].length > 1 && /^[a-z]{2}/.test(m[2]) && slant[from] !== slant[from + 1] ? m[2][0] : m[2];
      const a = places[m.index!], b = places[from + letters.length - 1] + 1;
      // (a run may go on past the references' heading: one bold run over several paragraphs)
      if (a >= stop) break;
      const before = full.slice(Math.max(0, a - 48), a).replace(new RegExp(OBJECT_CHAR, 'g'), ' ');
      if (NOT_COMPOUND.test(before) || (!m[2] && NOT_COMPOUND_NEXT.test(before))) continue;
      const after = full.slice(b, b + 22);
      // a decimal, or part of one: 2.1, 1,5, 0.25
      if (/\d[.,]$/.test(before) || /^[.,]\d/.test(after)) continue;
      // an amount
      if (!m[2] && UNIT_AFTER.test(after)) continue;
      // a heading's number: "2. Results", "3) Scope" at the start of a paragraph
      const lineStart = full.lastIndexOf('\n', a - 1) + 1;
      // (a volume, "Chem. Commun. 2019, 55, 1234": all of a note can be references; a journal's line is short)
      if (!m[2] && isVolume(full.slice(Math.max(lineStart, a - 60), a), full.slice(b, b + 40).split('\n')[0], (k) => italicAt(Math.max(lineStart, a - 60) + k))) continue;
      if (!full.slice(lineStart, a).trim() && /^[.)]\s+\p{Lu}/u.test(after)) continue;
      if (scope.paras && HEADING_STYLE.test(scope.paras[paraAt(a)]?.style ?? '')) continue;
      const digits = places[m.index! + m[1].length - 1] + 1;
      out.push({ at: a, digits, end: b, num: m[1], letters, del, split: parted.has(a) || parted.has(digits - 1) || digits - a !== m[1].length || revs.slice(m.index!, m.index! + m[1].length).some((x) => x !== revs[m.index!]) });
    }
  }
  // (in order, without a deleted number in the middle of one that stays)
  let past = 0;
  return out.sort((x, y) => x.at - y.at).filter((x) => { const apart = x.at >= past; if (apart) past = x.end; return apart; });
}

/** A compound mention: its ID as printed here, and the SI compound it is ('' when none). */
interface Mention { key: string; id: string; inSi: boolean; /** The compound number field it is (its seq), when it is one. */ seq?: number; letters?: string }

/** The compound mentions in some runs: compound number fields (with the letters after them), SI ID fields, and bold numbers typed. */
function mentionsIn(runs: readonly TextRun[], c: Ctx, scope: TypedScope = {}): Mention[] {
  const out: Mention[] = [];
  runs.forEach((r, i) => {
    const seq = numberSeq(r, c.objects);
    if (seq !== null) {
      const letters = lettersAfter(runs, i, c.original);
      const id = (c.shown.get(r.obj!) ?? '') + letters;
      const o = c.objects[seq];
      const linked = o?.kind === 'seq' ? o.si?.[letters] : undefined;
      if (linked) out.push({ key: linked, id, inSi: c.keys.has(linked), seq, letters });
      else {
        // not linked: the SI compound with this ID, if there is one
        const t = c.ids.get(normId(id));
        out.push({ key: t?.key ?? '', id, inSi: !!t, seq, letters });
      }
      return;
    }
    const o = r.obj !== undefined ? c.objects[r.obj] : undefined;
    if (o?.kind === 'si' && o.what === 'id') out.push({ key: o.key, id: o.text, inSi: c.keys.has(o.key) });
  });
  for (const x of scope.inRefs ? [] : typedIds(runs, scope)) {
    // the letters after a compound number field are part of it
    if (!x.num) continue;
    const id = x.num + x.letters;
    const t = c.ids.get(normId(id));
    out.push(t ? { key: t.key, id, inSi: true } : { key: '', id, inSi: false });
  }
  return out;
}

/** Every run list of the document that holds mentions: the text, each table cell, each note, each text box. */
function allRuns(t: DocText): TextRun[][] {
  const out: TextRun[][] = [t.runs];
  for (const [, o] of liveObjects(t)) {
    if (o.kind === 'table') for (const row of o.table.rows) for (const c of row) out.push(c.runs);
    if (o.kind === 'note' || o.kind === 'textbox') out.push(o.runs);
  }
  return out;
}

/** Where typed numbers in the document's text are not compounds (as linkTypedIds reads them): heading-style paragraphs, and the references on. */
const textScope = (t: DocText): TypedScope => ({ paras: t.paras, stopAt: (obj) => t.objects[obj]?.kind === 'bib' });

/** The compound mentions of every run list of the document (allRuns), the text's read in its scope, and a note's or a text box's as linkTypedIds reads them. */
function allMentions(c: Ctx): Mention[] {
  const t = c.t, scope = textScope(t), scopes = new Map<TextRun[], TypedScope>([[t.runs, scope]]);
  const { starts, full } = textRead(t.runs), stop = referencesAt(t.runs, full, starts, scope), inRefs = new Set<number>();
  t.runs.forEach((r, i) => { if (r.obj !== undefined && starts[i] >= stop) inRefs.add(r.obj); });
  for (const [k, o] of liveObjects(t)) if (o.kind === 'note' || o.kind === 'textbox') scopes.set(o.runs, { inRefs: inRefs.has(Number(k)) });
  return allRuns(t).flatMap((runs) => mentionsIn(runs, c, scopes.get(runs) ?? {}));
}

/** Each SI compound's IDs in the manuscript (more than one is a problem). */
export function manuscriptIds(t: DocText, view: SiView, gone?: Gone): Map<string, Set<string>> {
  const c = ctxOf(t, view, gone);
  const out = new Map<string, Set<string>>();
  for (const m of allMentions(c)) if (m.inSi) { const s = out.get(m.key) ?? new Set(); s.add(m.id); out.set(m.key, s); }
  return out;
}

/** An ID that can be given to an SI compound: a compound number as printed ("2a", "12", "3b′", "S4"), never a field's error text. */
export const validId = (id: string): boolean => /^[\p{L}\p{N}′'″().,+±-]{1,16}$/u.test(id) && /\d/.test(id);

/** The SI IDs to change so the SI matches the manuscript: each SI compound the manuscript gives one ID to, where the SI's differs. */
export function renumberPlan(t: DocText, view: SiView, gone?: Gone): { key: string; from: string; to: string }[] {
  const out: { key: string; from: string; to: string }[] = [];
  for (const [key, ids] of manuscriptIds(t, view, gone)) {
    if (ids.size !== 1) continue;
    const to = [...ids][0];
    const from = view.targets.find((x) => x.key === key)?.label ?? '';
    if (to && validId(to) && normId(to) !== normId(from)) out.push({ key, from, to });
  }
  return out;
}

/**
 * IDs two SI compounds would share once a plan is carried out: a compound given an ID that
 * another compound (one the manuscript doesn't mention, or mentions unclearly) keeps. Each with
 * the compounds that would have it, as the SI names them now.
 */
export function renumberClashes(plan: readonly { key: string; to: string }[], view: SiView): { id: string; compounds: { key: string; was: string; caption: string; renumbered: boolean }[] }[] {
  const to = new Map(plan.map((x) => [x.key, x.to]));
  const by = new Map<string, { id: string; compounds: { key: string; was: string; caption: string; renumbered: boolean }[] }>();
  for (const x of view.targets) {
    if (x.kind !== 'compound') continue;
    const id = to.get(x.key) ?? x.label;
    if (!id || id === 'ID?') continue;
    const k = normId(id);
    const e = by.get(k) ?? { id, compounds: [] };
    e.compounds.push({ key: x.key, was: x.label, caption: x.caption ?? '', renumbered: to.has(x.key) });
    by.set(k, e);
  }
  return [...by.values()].filter((e) => e.compounds.length > 1 && e.compounds.some((c) => c.renumbered));
}

/**
 * Compound numbers typed in bold (in the text and in tables) made Compound Number fields: the
 * first mention of each number becomes the number, later ones refer to it, letters stay typed
 * after it, and each number learns which SI compound each of its letters is. From then on the
 * numbers follow first mention, so a number typed out of order changes: `changed` lists those.
 * Numbers after "Table", "Figure", "entry"… are left alone.
 */
export function linkTypedIds(t: DocText, view: SiView, gone?: Gone): { t: DocText; made: number; changed: { from: string; to: string }[]; /** The numbers made fields, as they were typed, in the order of the text. */ typed: string[] } {
  const ids = idIndex(view);
  const objects: Record<number, DocObject> = { ...t.objects };
  let nextId = nextObjectId(t) - 1;
  const seqOf = new Map<string, number>();
  // compound numbers already in the document keep theirs (by what they show)
  const shown = fieldTexts(t, undefined, undefined, gone);
  for (const [k, o] of Object.entries(t.objects)) if (o.kind === 'seq' && o.name === COMPOUND && shown.has(Number(k))) seqOf.set(shown.get(Number(k))!, Number(k));
  let made = 0;
  const typed: string[] = [];
  const typedAs = new Map<number, string>();
  const link = (seq: number, letters: string): void => {
    const o = objects[seq];
    if (o?.kind !== 'seq') return;
    if (o.si?.[letters]) return;
    const target = ids.get(normId((typedAs.get(seq) ?? shown.get(seq) ?? '') + letters));
    if (target) objects[seq] = { ...o, si: { ...(o.si ?? {}), [letters]: target.key } };
  };
  const scope: TypedScope = { gone, paras: (gone ? withoutGone(t, gone) : t).paras, stopAt: (obj) => objects[obj]?.kind === 'bib' };
  const convert = (runs: TextRun[], top = false): TextRun[] => {
    // (a number of which some digits are a tracked change stays as typed: a field in its place could not be accepted or rejected in part)
    const found = typedIds(runs, top ? scope : { gone }).filter((x) => !x.split), { starts, full } = textRead(runs, gone), stop = top ? referencesAt(runs, full, starts, scope) : Infinity, original = isOriginal(gone);
    let next = 0;
    const out: TextRun[] = [];
    runs.forEach((r, i) => {
      if (r.obj !== undefined && !gone?.(r) && objects[r.obj]?.kind === 'table') {
        // a table's cells, in their place in the order of mentions
        const o = objects[r.obj] as Extract<DocObject, { kind: 'table' }>;
        let any = false;
        const rows = o.table.rows.map((row) => row.map((cell): TableCell => {
          const runs2 = convert(cell.runs);
          if (runs2 !== cell.runs) any = true;
          return runs2 === cell.runs ? cell : { ...cell, runs: runs2 };
        }));
        if (any) objects[r.obj] = { ...o, table: { ...o.table, rows } };
        out.push(r);
        return;
      }
      const box = r.obj !== undefined && !gone?.(r) ? objects[r.obj] : undefined;
      if (box?.kind === 'textbox' || box?.kind === 'note') {
        // a text box's or a note's text, in its place too (not one among the references)
        const runs2 = starts[i] < stop ? convert(box.runs) : box.runs;
        if (runs2 !== box.runs) objects[r.obj!] = { ...box, runs: runs2 };
        out.push(r);
        return;
      }
      // (a number can go on in the next run: its field is where it starts, its letters stay in the runs they are in)
      const s = starts[i], e = s + r.text.length, del = !original && deleted(r);
      if (gone?.(r) || r.obj !== undefined || !found[next] || found[next].at >= e) { out.push(r); return; }
      let pos = 0;
      for (; next < found.length && found[next].at < e; next++) {
        const x = found[next], { digits } = x;
        if (x.at < s) {
          if (del && !x.del) break;
          if (digits > s) pos = Math.min(digits, e) - s;
          if (x.end > e) break;
          continue;
        }
        if (x.at - s > pos) out.push({ ...r, text: r.text.slice(pos, x.at - s) });
        let seq = seqOf.get(x.num);
        const id = ++nextId;
        if (seq === undefined) {
          seq = id;
          seqOf.set(x.num, seq);
          typedAs.set(seq, x.num);
          objects[id] = { kind: 'seq', name: COMPOUND };
        } else objects[id] = { kind: 'ref', target: seq };
        link(seq, x.letters);
        out.push({ ...r, text: OBJECT_CHAR, obj: id });
        if (x.letters && digits < e) out.push({ ...r, text: r.text.slice(digits - s, x.end - s) });
        made++;
        typed.push(x.num + x.letters);
        pos = Math.min(x.end, e) - s;
        // (the rest of it is in the next run)
        if (x.end > e) break;
      }
      if (pos < r.text.length) out.push({ ...r, text: r.text.slice(pos) });
    });
    return made ? out : runs;
  };
  const runs = convert(t.runs, true);
  if (!made) return { t, made: 0, changed: [], typed };
  const next: DocText = { ...t, runs, objects };
  const now = fieldTexts(next, undefined, undefined, gone);
  const changed = [...typedAs].filter(([seq, was]) => now.get(seq) !== was).map(([seq, was]) => ({ from: was, to: now.get(seq) ?? '' }));
  return { t: next, made, changed, typed };
}

/**
 * A compound number for an SI compound at the caret: a new number, or a mention of a number
 * already in the manuscript (with `letters` after it, linking that letter to the compound).
 */
export function linkNumber(t: DocText, seq: number, letters: string, key: string): DocText {
  const o = t.objects[seq];
  if (o?.kind !== 'seq') return t;
  return { ...t, objects: { ...t.objects, [seq]: { ...o, si: { ...(o.si ?? {}), [letters]: key } } } };
}

/** The manuscript's compound numbers: each number's seq, what it shows, and its letters linked to SI compounds. */
export function compoundNumbers(t: DocText, gone?: Gone): { seq: number; number: string; si: Record<string, string> }[] {
  const shown = fieldTexts(t, undefined, undefined, gone);
  const out: { seq: number; number: string; si: Record<string, string> }[] = [];
  // (a number deleted from the text is still among the objects until the document is saved: not one of these)
  for (const [k, o] of Object.entries(t.objects)) if (o.kind === 'seq' && o.name === COMPOUND && shown.has(Number(k))) out.push({ seq: Number(k), number: shown.get(Number(k))!, si: o.si ?? {} });
  return out.sort((a, b) => Number(a.number) - Number(b.number));
}

/** The next free letter of a compound number (a, b, … z, aa, ab … after those linked or mentioned). */
export function nextLetter(t: DocText, seq: number, view: SiView): string {
  const used = new Set<string>();
  const o = t.objects[seq];
  if (o?.kind === 'seq') for (const l of Object.keys(o.si ?? {})) used.add(l);
  // (letters in deleted text too: rejecting the deletion brings them back)
  const c = ctxOf(t, view);
  for (const m of allMentions(c)) if (m.seq === seq && m.letters) used.add(m.letters);
  for (const runs of allRuns(t)) runs.forEach((r, i) => {
    if (numberSeq(r, t.objects) !== seq) return;
    for (let k = i + 1; k < runs.length && runs[k].obj === undefined && (deleted(runs[k]) || !runs[k].text); k++) { const was = LETTERS.exec(runs[k].text)?.[0]; if (was) used.add(was); }
  });
  // (past z, aa, ab … as Number Compounds counts letters: never one already used)
  // (one more letter than there are used always has a free one among them)
  let l = letterId(1);
  for (let i = 2; i <= used.size + 1 && used.has(l); i++) l = letterId(i);
  return l;
}

// ---------------------------------------------------------------- the check

/** One thing the check found. `level` problem: should be fixed; note: worth a look. */
export interface SiFinding {
  level: 'problem' | 'note';
  /** The SI compound (its id in the project), or '' for a compound the SI doesn't have. */
  key: string;
  /** The compound's ID as printed. */
  id: string;
  what: 'compound' | 'id' | 'yield' | 'ee' | 'dr' | 'field';
  manuscript: string;
  si: string;
  where: string;
  message: string;
  /** Where the manuscript's value is, to put the SI's in its place: a table cell's text, or the main text's. */
  at?: { table?: number; row?: number; col?: number; start: number; end: number; /** The row's cells that name the compound, as they were (cellMark): the row is still that compound's while they are the same. */ named?: { col: number; text: string }[] };
}

/** A cell's text and fields, to tell later whether it is still the same. */
const cellMark = (cell: TableCell | undefined): string => (cell?.runs ?? []).map((r) => (r.obj !== undefined ? `${OBJECT_CHAR}${r.obj};` : r.text)).join('');

/** Runs' text as printed (fields as they show). */
const textOf = (runs: readonly TextRun[], c: Pick<Ctx, 'objects' | 'shown'>): string =>
  runs.map((r) => (r.obj !== undefined ? c.shown.get(r.obj) ?? OBJECT_CHAR : r.text)).join('');

/** Numbers in a yield, as printed ("92", "92.0", "92,5", ">99", "quant."). */
function yieldValues(s: string): string[] {
  const out: string[] = [];
  for (const m of s.replace(/(\d),(\d)/g, '$1.$2').matchAll(/(quant(?:itative|\.)?)|([<>≥≤]?\s*\d+(?:\.\d+)?)/gi)) out.push(m[1] ? 'quant.' : m[2].replace(/\s+/g, ''));
  return out;
}

// Values are compared as the Manuscript Check page compares them (ms-check.ts, which follows SI
// Assistant), so the two checks never disagree about the same pair of values.

/** The same printed yield: 92 = 92.0, ">99" ≠ "99", "quant." = 99, >99, ≥99 or 100. */
export function sameYield(a: string, b: string): boolean {
  return C.sameYield(a, b);
}

/** An ee as a number: "94% ee", "94", or an er converted ("97:3 er" = 94). */
export function eeOf(s: string): { ee: number; er: boolean } | null {
  const v = C.eeValue(s);
  return v ? { ee: v[1], er: v[2] } : null;
}

/** The same ee: the same number and sign (">99" is not "99"), or within 0.5 when an er is involved (the printed precision). A value with no number says nothing. */
export function sameEe(a: string, b: string): boolean {
  const x = C.eeValue(a), y = C.eeValue(b);
  if (!x || !y) return true;
  return C.sameEe(x, y);
}

const RATIO = /\d+(?:[.,]\d+)?\s*:\s*\d+(?:[.,]\d+)?/;

/** The same dr: written the same way; "5:1" and "83:17" (two ways of writing it) within the printed precision. A value with no ratio says nothing. */
export function sameDr(a: string, b: string): boolean {
  if (!RATIO.test(a) || !RATIO.test(b)) return true;
  return C.sameDr(a, b);
}

type Col = 'yield' | 'ee' | 'dr';
const COLS: [Col, RegExp][] = [['yield', /^(?![^]*quantum)[^]*yield/i], ['ee', /\bee\b|\ber\b|e\.e\.|e\.r\./i], ['dr', /\bdr\b|d\.\s?r\./i]];

/**
 * A column of NMR, GC or HPLC yields, not of the isolated yield the SI gives: read as Manuscript
 * Check reads a header (ms-parse.ts). One that names two, "Isolated yield (NMR yield)" or
 * "Yield (%) (NMR yield)", isn't.
 */
const notIsolated = (header: string): boolean => headerField(header) === 'yield_nmr' && yieldKinds(header)[1] !== 'yield';

/** A table's label ("Table 1"), from the caption paragraph just before or after it. */
function tableName(lines: readonly string[], para: number, n: number): string {
  for (const p of [para - 1, para - 2, para + 1]) {
    const m = /^\s*(Table\s+[A-Z]?\d+[a-z]?)/.exec(lines[p] ?? '');
    if (m) return m[1];
  }
  return `table ${n}`;
}

/** The paragraph each object is in (top-level text only). */
function objectParas(runs: readonly TextRun[]): Map<number, number> {
  const out = new Map<number, number>();
  let para = 0;
  for (const r of runs) {
    if (r.obj !== undefined) out.set(r.obj, para);
    para += paraCount(r.text) - 1;
  }
  return out;
}

/**
 * The manuscript compared with the SI: compounds the manuscript gives values for that the SI
 * doesn't have (problems) or only mentions (notes), SI fields whose compound is gone, and yields,
 * ee and dr in tables that differ from the SI's (problems) or in sentences (notes).
 */
export function checkAgainstSi(whole: DocText, view: SiView, gone?: Gone): SiFinding[] {
  const c = ctxOf(whole, view, gone);
  const t = c.t;
  const keys = c.keys;
  const out: SiFinding[] = [];
  // IDs: the manuscript's must be the SI's (Renumber SI makes them so)
  for (const [key, ids] of manuscriptIds(whole, view, gone)) {
    const si = view.targets.find((x) => x.key === key)?.label ?? '';
    const list = [...ids];
    if (list.length > 1) out.push({ level: 'problem', key, id: list.join(', '), what: 'id', manuscript: list.join(', '), si, where: '', message: `One SI compound (${si}) is ${list.join(' and ')} in the manuscript.` });
    else if (normId(list[0]) !== normId(si)) out.push({ level: 'problem', key, id: list[0], what: 'id', manuscript: list[0], si, where: '', message: `${list[0]} here is ${si} in the SI.` });
  }
  const seenMissing = new Set<string>();
  const lost = (o: SiObj): void => {
    if (keys.has(o.key) || o.what !== 'id' || seenMissing.has('gone:' + o.key)) return;
    seenMissing.add('gone:' + o.key);
    out.push({ level: 'problem', key: o.key, id: o.text, what: 'field', manuscript: o.text, si: 'no longer in the SI', where: '', message: `${o.text} points at a compound that is no longer in the SI.` });
  };
  for (const [, o] of liveObjects(t)) if (o.kind === 'si') lost(o);

  // tables: a row with one SI compound and a yield, ee or dr column
  const paraOf = objectParas(t.runs);
  let tableNo = 0;
  let paraLines: string[] | null = null;
  const tableIds = liveObjects(t).filter(([, o]) => o.kind === 'table').map(([k]) => Number(k)).sort((a, b) => (paraOf.get(a) ?? 1e9) - (paraOf.get(b) ?? 1e9));
  const inTables = new Set<string>();
  for (const tid of tableIds) {
    const o = t.objects[tid];
    if (o.kind !== 'table') continue;
    // (the table with what the view leaves out: where a value is, for Use SI Value, is its place there)
    const kept = whole.objects[tid];
    const cellAt = (r: number, k: number): TableCell => (kept?.kind === 'table' ? kept.table.rows[r]?.[k] : undefined) ?? o.table.rows[r][k];
    tableNo++;
    const rows = o.table.rows;
    const headRows = Math.max(1, o.table.head ?? 1);
    const cols = new Map<number, Col>();
    for (let r = 0; r < Math.min(headRows, rows.length); r++) {
      rows[r].forEach((cell, k) => {
        const s = textOf(cell.runs, c);
        for (const [col, re] of COLS) if (re.test(s) && !cols.has(k) && !(col === 'yield' && notIsolated(s)) && !NOT_THE_PRODUCTS.test(s)) cols.set(k, col);
        // (the method in a row of its own, under a "Yield (%)" over several columns)
        if (cols.get(k) === 'yield' && s.trim() && !/yield/i.test(s) && notIsolated(`Yield ${s}`)) cols.delete(k);
      });
    }
    // (a title over two rows, "Quantum" over "yield (%)", "ee (%)" over "(recovered SM)")
    // (a cell merged over several columns, "Recovered SM" over yield and ee, is over each of them; one from the first column on is the table's title)
    const overCol = (x: TableCell[], k: number): string => {
      const at = x.findIndex((cell, j) => j > 0 && j <= k && k < j + (cell.span ?? 1) && (cell.span ?? 1) > 1);
      const s = textOf(x[at < 0 ? k : at]?.runs ?? [], c);
      return at >= 0 && /\b(?:scope|effects?|variation|screening|influence)\b/i.test(s) ? '' : s;
    };
    for (const [k, col] of [...cols]) {
      const title = rows.slice(0, headRows).map((x) => overCol(x, k)).join(' ');
      if (NOT_THE_PRODUCTS.test(title) || (col === 'yield' && /quantum/i.test(title))) cols.delete(k);
    }
    const name = tableName(paraLines ??= textOf(t.runs, c).split('\n'), paraOf.get(tid) ?? 0, tableNo);
    for (let r = headRows; r < rows.length; r++) {
      const row = rows[r];
      const ms = row.flatMap((cell) => mentionsIn(cell.runs, c));
      const entry = textOf(row[0]?.runs ?? [], c).trim();
      const where = `${name}, ${/^\d+[a-z]?$/.test(entry) ? `entry ${entry}` : `row ${r - headRows + 1}`}`;
      const hasValues = [...cols.keys()].some((k) => textOf(row[k]?.runs ?? [], c).trim());
      for (const m of ms) {
        if (m.inSi) { inTables.add(m.key); continue; }
        // (an SI ID field of a compound that is gone is reported above; a compound number linked to one is reported here)
        if ((m.key && m.seq === undefined) || seenMissing.has(normId(m.id))) continue;
        seenMissing.add(normId(m.id));
        if (m.key) seenMissing.add('gone:' + m.key);
        out.push(m.key
          ? { level: 'problem', key: m.key, id: m.id, what: 'field', manuscript: m.id, si: 'not in the SI', where, message: `${m.id} points at a compound that is no longer in the SI.` }
          : hasValues
          ? { level: 'problem', key: '', id: m.id, what: 'compound', manuscript: 'with values', si: 'not in the SI', where, message: `${m.id} has values in ${where} but is not in the SI.` }
          : { level: 'note', key: '', id: m.id, what: 'compound', manuscript: 'mentioned', si: 'not in the SI', where, message: `${m.id} is mentioned in ${where} but is not in the SI.` });
      }
      const withData = [...new Set(ms.filter((m) => m.inSi).map((m) => m.key))].filter((k) => view.data.has(k));
      if (withData.length !== 1) continue;
      const key = withData[0];
      const si = view.data.get(key)!;
      const id = ms.find((m) => m.key === key)?.id ?? '';
      const named = row.flatMap((cell, k) => (mentionsIn(cell.runs, c).some((m) => m.key === key) ? [{ col: k, text: cellMark(cellAt(r, k)) }] : []));
      for (const [k, col] of cols) {
        const cell = row[k];
        if (!cell) continue;
        const text = textOf(cell.runs, c).trim();
        if (!text) continue;
        // (a cell with no value, such as "–", "n.d." or "trace", says nothing: as agreeYield, sameEe and sameDr read it)
        if (!/\d/.test(text) && !(col === 'yield' && isQuant(text)) && !(col === 'ee' && isRacemic(text))) continue;
        const mine = si[col]?.trim() ?? '';
        const at = inWhole(valueAt(cell, c, col, tid, r, k), cellAt(r, k), gone);
        // (a racemic compound's ee box is left empty: nothing to compare, as the Manuscript Check has it)
        if (!mine && col === 'ee' && isRacemic(text)) continue;
        if (!mine) { out.push({ level: 'problem', key, id, what: col, manuscript: text, si: 'empty', where, message: `${id}: ${where} gives ${label(col)} ${text}, but the SI's ${label(col)} is empty.` }); continue; }
        const agree = col === 'yield' ? agreeYield(text, mine) : col === 'ee' ? sameEe(text, mine) : sameDr(text, mine);
        if (!agree) out.push({ level: 'problem', key, id, what: col, manuscript: text, si: mine, where, message: `${id}: ${label(col)} ${withPct(text, col)} here, ${withPct(mine, col)} in the SI.`, ...(at ? { at: { ...at, named } } : {}) });
      }
    }
  }

  // sentences: "2a … 94% yield", notes only (and compounds with no SI data at all, in the text)
  const lines = splitParas(t.runs);
  // (bold numbers from the references on are volumes and years, as linkTypedIds reads them)
  const refsAt = referencesStart(t, lines, c);
  const read = (runs: TextRun[], para: DocText['paras'][number] | undefined, where: string, aside = false): void => {
    const scope: TypedScope = para ? { paras: [para] } : {};
    const ms = mentionsIn(runs, c, scope);
    for (const m of ms) {
      if (m.inSi || (m.key && m.seq === undefined) || seenMissing.has(normId(m.id))) continue;
      // (a compound number linked to a compound that was taken out of the SI, as a field of one is)
      if (m.key) {
        if (!seenMissing.has('gone:' + m.key)) out.push({ level: 'problem', key: m.key, id: m.id, what: 'field', manuscript: m.id, si: 'not in the SI', where, message: `${m.id} points at a compound that is no longer in the SI.` });
        seenMissing.add('gone:' + m.key);
        continue;
      }
      seenMissing.add(normId(m.id));
      out.push({ level: 'note', key: '', id: m.id, what: 'compound', manuscript: 'mentioned', si: 'not in the SI', where, message: `${m.id} is mentioned in ${where} but is not in the SI.` });
    }
    for (const s of sentences(runs, c)) {
      const sm = mentionsIn(s.runs, c, scope).filter((m) => m.inSi && view.data.has(m.key));
      const said = new Set<string>();
      for (const { m, value } of sentenceYields(s.text, sm)) {
        const si = view.data.get(m.key)!;
        if (said.has(m.key) || !si.yield || agreeYield(value, si.yield)) continue;
        said.add(m.key);
        out.push({ level: 'note', key: m.key, id: m.id, what: 'yield', manuscript: withPct(value, 'yield'), si: si.yield, where, message: `${m.id}: yield ${withPct(value, 'yield')} in ${aside ? where : 'the text'}, ${withPct(si.yield, 'yield')} in the SI.` });
      }
    }
  };
  lines.forEach((runs, p) => { if (p < refsAt) read(runs, t.paras[p], `paragraph ${p + 1}`); });
  // (text boxes and notes, but for those among the references)
  for (const [k, o] of liveObjects(t)) {
    if ((o.kind !== 'textbox' && o.kind !== 'note') || (paraOf.get(Number(k)) ?? 0) >= refsAt) continue;
    const own = splitParas(o.runs), end = referencesStart(t, own, c);
    own.forEach((runs, p) => { if (p < end) read(runs, o.paras?.[p], o.kind === 'note' ? 'a note' : 'a text box', true); });
  }
  return out;
}

/** What right after a yield says that it is one of the reaction mixture: " NMR yield", " 1H NMR yield", " 13C NMR yield", " (NMR)" or " yield by GC". */
const BY_NMR = /^\s?(?:\(|by\s|yield\s?\(|yield\sby\s)?(?:(?:[¹³⁹]{1,2}|\d{1,2})[HCFP][\s-]?)?q?(?:NMR|GC|HPLC)(?:\s?yield)?\)?/i;
/** The isolated yield given right after that one: ", 85% isolated", " and was isolated in 85% yield", "; isolated yield 85%"; after a note in brackets too, " (CH2Br2 as standard) (85% isolated)"; not a byproduct's or another compound's, "10% isolated 3a", "isolated 10% byproduct", "isolated 10% of the dimer". */
const ISOLATED_AFTER = /^(?:\s?\([^()%\n]{0,40}\b(?:standard|reference|std|by|vs\.?|from|determined)(?![a-z]|-)[^()%\n]{0,40}\))?[\s,;(]{0,3}(?:(?:and|or|but)[\s,]{1,2})?(?:after\s[^.;%\d]{1,40}[\s,]{1,2})?(?:(?:was|were)\s)?(?:in\s)?(?:(\d+(?:\.\d+)?)\s?%\s?\(?isolated(?=\s?(?:yields?\b|after\b|over\b|from\b|by\b(?!-)|and\b|as\b|[)\],.;:]|$))|(?:an\s)?isolated(?:\sin|\syield(?:\sof)?)?[\s:=]{1,3}(\d+(?:\.\d+)?)\s?%(?!\s?of\b(?!\s(?:the\s)?(?:(?:desired|title|target|pure)\s)?(?:product|compound|theor))|\s?(?:(?!(?:after|from|over|by|with|and|in|as|on)\b)[a-z]{1,20}[\s-]){0,3}(?:(?:by-?|side[\s-]?)products?|(?:homo|hetero)?dimers?|trimers?|oligomers?|starting\smaterial|isomers?)\b(?!-free)))/i;

/** "of the dimer", "of a minor byproduct" after a yield: another product's. */
const OF_BYPRODUCT = /^\s?(?:yields?\s?)?of\s(?:(?!(?:after|from|over|by|with|without|free|of|and|in|as|on)\b)[a-z]{1,20}[\s-]){0,3}(?:(?:by-?|side[\s-]?)products?|(?:homo|hetero)?dimers?|trimers?|oligomers?|starting\smaterial)\b(?!-free)/i;
/** The compound number after a yield: "of 3a", "of alcohol 7." "of ent-3b", "of 3 as an oil" (not "of the product over 2 steps", "of 99% purity", "of 2-phenylindole" or "of 1,2-diol"). */
const OF_COMPOUND = /^\s?(?:yields?\s)?of\s(?:(?!(?:after|from|over|by|with|and|in|as|on|at|to)\b)[a-z]{1,20}\s){0,3}(?:\([RSEZ±](?:,[RSEZ±])?\)-)?((?:ent-|rac-|epi-)?S?\d{1,3}(?!\s?m?[gL]\b)(?:[a-z]{1,2}['′″]{0,2}(?![\w:'′″-])|['′″]{0,2}(?=[),.;]|$|\s(?:as|was|were|after|from)\b)(?!\.\d|,\d)))/i;

/** Whether a yield is compound `id`'s, by the words `after` it: not "10% isolated yield of the dimer" or "of 3a". */
const ownAfter = (after: string, id: string): boolean => { const of = OF_COMPOUND.exec(after)?.[1]; return of ? normId(of) === normId(id) : !OF_BYPRODUCT.test(after); };
/** What after "95% yield" says that it is one of the reaction mixture: " (NMR)", " (¹H NMR, mesitylene)", " by GC"; not " (NMR purity 99%)", " (HPLC, 99% purity)" or " (NMR ratio 9:1)", nor " by HPLC", which can be how it was purified. */
const MIXTURE_YIELD = /^\s?(?:yield)?\s?(?:\(\s?(?:by\s)?(?:(?:[¹³⁹]{1,2}|\d{1,2})[HCFP][\s-]?)?q?(?:NMR|GC|HPLC(?![^()]{0,24}\bpur))(?![A-Za-z]|-pur|\s?(?:spectroscopic\s)?(?:purity|ratio))|by\s(?:(?:[¹³⁹]{1,2}|\d{1,2})[HCFP][\s-]?)?q?(?:NMR|GC)(?![A-Za-z]))/i;

/**
 * The yields a sentence gives its compounds: "2a in 94% yield", "(2c, 92%)", "2b (91%)", or the
 * one yield of a sentence about one compound ("… gave 2a. The yield was 94%" is not caught). A
 * percentage followed by ee, de, er or conversion is not a yield.
 */
function sentenceYields(words: string, ms: Mention[]): { m: Mention; value: string }[] {
  // (runs of spaces as one: the patterns below would retry from each space of a long run)
  const text = oneSpace(words).replace(/\u2011/g, '-').replace(/\bisol\.(?=\s?[)\],;]|\syield)/gi, 'isolated');
  const out: { m: Mention; value: string }[] = [];
  const esc = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const ids = [...new Set(ms.map((m) => m.id))].sort((a, b) => b.length - a.length);
  if (!ids.length) return out;
  const anyId = notAfter(new RegExp(`(?:${ids.map(esc).join('|')})(?![\\w-])`, 'g'), /[\w-]/);
  const at: { id: string; start: number; end: number }[] = [];
  for (const x of text.matchAll(anyId)) at.push({ id: x[0], start: x.index!, end: x.index! + x[0].length });
  at.forEach((a, i) => {
    const m = ms.find((x) => x.id === a.id);
    if (!m) return;
    const after = text.slice(a.end, Math.min(i + 1 < at.length ? at[i + 1].start : text.length, a.end + 40));
    // "2a in 94% yield", "2c, 92%", "2b (91%)"
    // redos-ok: 40 characters at most (cut above)
    const near = /^\s*(?:\)?\s*(?:,|\(|in|was\s+obtained\s+in|was\s+isolated\s+in))\s*(?:(\d+(?:\.\d+)?)\s*%(?!\s*(?:ee|de|er|dr|conv))|(quant\.?))/i.exec(after);
    // ("2a in 95% NMR yield": the yield of the reaction mixture, which the SI's isolated one needn't agree with)
    // (of "in 95% NMR yield (85% isolated)" the second is)
    if (!near) return;
    // (the one that is said to be isolated right after it: "95% ¹H NMR yield and, after a column, 85% isolated yield")
    const rest = text.slice(a.end + near[0].length, Math.min(i + 1 < at.length ? at[i + 1].start : text.length, a.end + near[0].length + 120));
    const byNmr = BY_NMR.exec(rest), next = (byNmr && ISOLATED_AFTER.exec(rest.slice(byNmr[0].length))) ?? null;
    const own = next && ownAfter(text.slice(a.end + near[0].length + byNmr![0].length + next[0].length), a.id) ? next : null;
    if (own) out.push({ m, value: own[1] ?? own[2] });
    else if (!byNmr && !nmrYield(text.slice(a.start, a.end) + after)) out.push({ m, value: near[1] ?? near[2] });
  });
  if (!out.length && new Set(ms.map((m) => m.key)).size === 1) {
    // (one that says it was measured in the reaction mixture, or whose byproduct's it is, is passed over)
    const first = (rx: RegExp, is: (x: RegExpMatchArray, after: string) => boolean): RegExpMatchArray | null => {
      for (const x of text.matchAll(rx)) if (is(x, text.slice(x.index! + x[0].length, x.index! + x[0].length + 160))) return x;
      return null;
    };
    // (of a compound isolated in 85% yield, "(HPLC)" says how)
    const ofMixture = (x: RegExpMatchArray, after: string): boolean => MIXTURE_YIELD.test(after) && !(/^[^)]{0,12}HPLC/.test(after) && /\b(?:was|were)\sisolated\b/i.test(text.slice(Math.max(0, x.index! - 160), x.index)));
    const y = first(/(\d+(?:\.\d+)?|quant\.?)\s?%?(?=\s?yield)/gi, (x, after) => !ofMixture(x, after) && ownAfter(after, ms[0].id))
      ?? first(/yield\sof\s(\d+(?:\.\d+)?)\s?%/gi, (x, after) => !ofMixture(x, after) && ownAfter(after, ms[0].id));
    // (an isolated one elsewhere in the sentence can be anything's: with one of the mixture alone, none is noted)
    if (y && !nmrYield(text)) out.push({ m: ms[0], value: y[1] });
  }
  return out;
}

/** Whether words give an NMR, GC or HPLC yield and no other (read as Manuscript Check reads them), but for an isolated one in brackets of its own. */
const nmrYield = (words: string): boolean => { const v = parseValues(words.replace(/\(([^()]{1,40})\)/g, (all, inner: string) => (ISOLATED_ONLY.test(inner) ? ' ' : all))); return v.yield_nmr !== undefined && v.yield === undefined; };

/** A yield as printed, with a % sign when it is a bare number. */
const withPct = (v: string, col: string): string => (col === 'yield' && /^\s*[<>≥≤]?\s*\d+(\.\d+)?\s*$/.test(v) ? `${v.trim()}%` : v);

const label = (c: Col): string => (c === 'yield' ? 'yield' : c);

/**
 * A yield in the manuscript agrees with the SI's when the value the manuscript gives is the SI's.
 * A cell with a value in brackets after it ("85 (92 brsm)", "90 (1 mmol)") gives the one before
 * the brackets; a cell with no number ("n.d.", "–") says nothing.
 */
function agreeYield(manuscript: string, si: string): boolean {
  const mine = yieldValues(si);
  const outside = yieldValues(manuscript.replace(/[([][^)\]]*[)\]]/g, ' '));
  // ("n.d. (24 h)", "quant. (95% ee)": what is in the brackets may be no yield either; of "n.d. (24 h) (95% isolated yield)" the second is)
  const inside = [...manuscript.matchAll(CELL_NUMBER)].filter((m) => !noYield(manuscript, m.index, m.index + m[0].length));
  const theirs = outside.length ? outside : inside.flatMap((m) => yieldValues(m[0]));
  if (!mine.length || !theirs.length) return true;
  return theirs.some((x) => sameYield(x, mine[0]));
}

/** Where a cell's value is, when it is a single number and no amount with a unit (so the SI's can replace it). */
function valueAt(cell: TableCell, c: Ctx, col: Col, table: number, row: number, column: number): SiFinding['at'] | undefined {
  if (col !== 'yield' || cell.runs.some((r) => r.obj !== undefined)) return undefined;
  const text = textOf(cell.runs, c);
  // (with its sign and % sign: the SI's value comes with its own sign, or is "quant.")
  // (of "n.d. (24 h) (95% isolated yield)" the second, as nothing else there is a yield; a cell with a number before its brackets has only that)
  const all = [...text.matchAll(CELL_NUMBER)], own = all.filter((x) => !noYield(text, x.index, x.index + x[0].length)), m = own[0];
  if (!m || own.length > 1 || (all.length > 1 && /\d/.test(text.replace(/[([][^)\]]*[)\]]/g, ' ')))) return undefined;
  return { table, row, col: column, start: m.index, end: m.index + m[0].length };
}

/** A place in a cell as the view shows it, as its place in the whole cell; none when text the view leaves out is inside it. */
function inWhole(at: SiFinding['at'] | undefined, cell: TableCell, gone: Gone): SiFinding['at'] | undefined {
  if (!at || !gone) return at;
  const places: number[] = [];
  let pos = 0;
  for (const r of cell.runs) { if (!gone(r)) for (let i = 0; i < r.text.length; i++) places.push(pos + i); pos += r.text.length; }
  const start = places[at.start], end = places[at.end - 1] + 1;
  return end - start === at.end - at.start ? { ...at, start, end } : undefined;
}

/** The paragraph the references start at (their heading after the first paragraph, or the bibliography), or Infinity. */
function referencesStart(t: DocText, lines: readonly TextRun[][], c: Ctx): number {
  for (let p = 0; p < lines.length; p++) {
    if (p > 0 && REFERENCES_HEAD.test(textOf(lines[p], c))) return p;
    if (lines[p].some((r) => r.obj !== undefined && t.objects[r.obj]?.kind === 'bib')) return p;
  }
  return Infinity;
}

/** The runs of each paragraph. */
function splitParas(runs: readonly TextRun[]): TextRun[][] {
  const out: TextRun[][] = [[]];
  for (const r of runs) {
    const parts = r.text.split('\n');
    parts.forEach((x, i) => {
      if (i) out.push([]);
      if (x || r.obj !== undefined) out[out.length - 1].push({ ...r, text: r.obj !== undefined ? r.text : x });
    });
  }
  return out;
}

/** A paragraph's sentences (split after ". " before a capital), each with its runs. */
function sentences(runs: TextRun[], c: Ctx): { text: string; runs: TextRun[] }[] {
  const out: { text: string; runs: TextRun[] }[] = [];
  let cur: TextRun[] = [];
  const flush = (): void => { if (cur.length) out.push({ text: textOf(cur, c), runs: cur }); cur = []; };
  for (const r of runs) {
    if (r.obj !== undefined) { cur.push(r); continue; }
    let pos = 0;
    for (const m of r.text.matchAll(/[.!?]\s+(?=[A-Z(])/g)) {
      cur.push({ ...r, text: r.text.slice(pos, m.index! + 1) });
      flush();
      pos = m.index! + m[0].length;
    }
    if (pos < r.text.length) cur.push({ ...r, text: r.text.slice(pos) });
  }
  flush();
  return out;
}

/** The manuscript with a finding's value replaced by the SI's (a table cell's number). */
export function useSiValue(t: DocText, f: SiFinding): DocText | null {
  const at = f.at;
  if (!at || at.table === undefined || at.row === undefined || at.col === undefined) return null;
  const o = t.objects[at.table];
  if (o?.kind !== 'table') return null;
  const cell = o.table.rows[at.row]?.[at.col];
  if (!cell) return null;
  // (rows added, deleted or sorted since the check: the row there now may be another compound's, with the same yield)
  if (at.named?.some((x) => cellMark(o.table.rows[at.row!][x.col]) !== x.text)) return null;
  const found = yieldValues(f.si)[0];
  if (!found) return null;
  // the cell as it is now still has the number the check found where it found it (typed in since, or an earlier value of another length put in: the place is no longer right)
  const cellText = cell.runs.map((r) => r.text).join('');
  const here = cellText.slice(at.start, at.end);
  if (noYield(cellText, at.start, at.end)) return null;
  // (the text the check recorded may hold more than the value at this place: "quant. (99%)" has the place of 99%, so the value there is one of those it recorded, not only its first)
  const was = yieldValues(f.manuscript);
  if (!/^(?:[<>≥≤]\s*)?\d+(?:[.,]\d+)?(?:\s*%)?$/.test(here) || (was.length > 0 && !was.includes(yieldValues(here)[0]))) return null;
  // (the cell's % sign kept after a number; "quant." takes its place)
  const pct = /\s*%$/.exec(here)?.[0] ?? '';
  const value = found === 'quant.' ? found : found + pct;
  let pos = 0;
  const runs = cell.runs.map((r) => {
    const s = pos, e = pos + r.text.length;
    pos = e;
    if (at.end <= s || at.start >= e) return r;
    const a = Math.max(at.start, s) - s, b = Math.min(at.end, e) - s;
    return { ...r, text: r.text.slice(0, a) + (at.start >= s ? value : '') + r.text.slice(b) };
  }).filter((r) => r.text);
  const rows = o.table.rows.map((row, i) => (i === at.row ? row.map((c, k) => (k === at.col ? { ...c, runs } : c)) : row));
  return { ...t, objects: { ...t.objects, [at.table]: { ...o, table: { ...o.table, rows } } } };
}

/** A new SI field. */
export function siField(what: SiFieldWhat, target: SiTarget, view: SiView): SiObj {
  return { kind: 'si', what, key: target.key, text: (what === 'page' ? view.pages.get(target.key) : target.label) ?? '??' };
}

/** How often each SI compound is mentioned in the manuscript (SI fields and typed bold numbers). */
export function mentionCounts(t: DocText, view: SiView, gone?: Gone): Map<string, number> {
  const c = ctxOf(t, view, gone);
  const counts = new Map<string, number>();
  for (const m of allMentions(c)) if (m.inSi) counts.set(m.key, (counts.get(m.key) ?? 0) + 1);
  return counts;
}

/** Each compound's yield, ee, dr and name as typed in the SI (for the check). */
export function siDataOf(p: SiProject): Map<string, SiData> {
  const out = new Map<string, SiData>();
  const part = (v: unknown, k: string): string => (v && typeof v === 'object' && !Array.isArray(v) ? partText((v as Record<string, unknown>)[k]).trim() : '');
  for (const c of p.compounds) {
    const v = valuesOf(c);
    // (only fields on the compound's page: one taken off isn't in the SI, so there is nothing to compare)
    const on = new Set(fieldKeys(c));
    const d: SiData = {};
    const y = on.has('yield') ? part(v.yield, 'percent') : '';
    if (y) d.yield = y;
    const ee = on.has('ee') ? part(v.ee, 'value') : '';
    if (ee) d.ee = ee;
    const dr = on.has('dr') ? part(v.dr, 'value') : '';
    if (dr) d.dr = dr;
    const name = printedName(c);
    if (name) d.name = name;
    out.set(c.id, d);
  }
  return out;
}

/** The SI compound a compound number in the text is (by the letters typed after it), with the ID it shows; null when it isn't linked. */
export function numberKey(t: DocText, obj: number, gone?: Gone): { key: string; id: string } | null {
  // (in a table's cell, a note or a text box too)
  const holds = (x: TextRun[]): boolean => x.some((r) => r.obj === obj);
  const all = holds(t.runs) ? t.runs : allRuns(t).find(holds) ?? Object.values(t.objects).flatMap((o) => (o.kind === 'textbox' ? [o.runs] : [])).find(holds) ?? [];
  const runs = gone ? all.filter((r) => !gone(r)) : all;
  const i = runs.findIndex((r) => r.obj === obj);
  if (i < 0) return null;
  const seq = numberSeq(runs[i], t.objects);
  if (seq === null) return null;
  const letters = lettersAfter(runs, i, isOriginal(gone));
  const o = t.objects[seq];
  const key = o?.kind === 'seq' ? o.si?.[letters] : undefined;
  return key ? { key, id: (fieldTexts(t, undefined, undefined, gone).get(obj) ?? '') + letters } : null;
}

/** A compound number field (a Compound seq, or a reference to one). */
export const isCompoundNumber = (t: Pick<DocText, 'objects'>, obj: number): boolean => numberSeq({ text: OBJECT_CHAR, obj }, t.objects) !== null;
