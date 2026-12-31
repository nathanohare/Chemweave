// Spelling, grammar and chemical formatting as warnings: which check gives which type (types.ts), the slips in
// a drawing's texts, and which of them show in a file. The checks are the ones that underline text as it is
// typed and that Review ▸ Spelling & Grammar goes through (text/spelling.ts, grammar.ts, chemtext.ts).
//
// Reading the word lists takes a moment, so a list only asks for them once it is shown (readySpeller).

import type { Doc, TextRun } from '../model';
import { charLooks, TextEditing } from '../text/editing';
import { findIssues, ISSUE_KINDS, type CharLook, type ChemCheckRules, type FixEdit } from '../text/chemtext';
import { grammarIssues, type GrammarIssue, type GrammarKind } from '../text/grammar';
import { loadSpeller, SPELLER_RETRY_MS, type Speller } from '../text/spelling';
import { FORMAT_TYPE, leftAsWritten, typingPrefs } from '../text/typing';
import { shownProblems } from '../live/visible';
import { proofedPlace, proofedRuns } from '../document/revisions';
import { splitParagraphs } from '../text/paragraphs';
import { slipKey, typeShown, type FileChoices, type WarningPlace } from './control';
import type { WarningId } from './types';

export const SPELLING: WarningId = 'text.misspelled';
export const GRAMMAR_TYPE: Record<GrammarKind, WarningId> = { repeated: 'text.repeated-word', spaces: 'text.extra-space', 'space-before': 'text.space-before', article: 'text.article', 'small-letter': 'text.small-letter' };

/** A slip in a text. */
export interface Slip {
  type: WarningId;
  start: number;
  end: number;
  /** The words it is about, with the ones beside it where they are what is wrong ("a hour"). */
  words: string;
  /** What is wrong, with the words. */
  text: string;
  /** The change that puts it right (a misspelled word's are looked for only when asked: Speller.suggestions). */
  fix?: { label: string; edits: FixEdit[] };
}

/** Whether a type shows in a place, in a file with these choices. */
export const slipTypeShown = (type: string, place: WarningPlace, file: FileChoices | undefined): boolean => typeShown(type, place, file?.warningsOff);

/** Whether a slip is ignored in a file. */
export const slipIgnored = (file: FileChoices | undefined, type: string, words: string): boolean => !!file?.textIgnored?.includes(slipKey(type, words));

/** The chemical formatting checks that show in a place, as findIssues takes them; null when none does. */
export function formatRules(place: WarningPlace, file: FileChoices | undefined): ChemCheckRules | null {
  const rules = Object.fromEntries(ISSUE_KINDS.map((k) => [k, slipTypeShown(FORMAT_TYPE[k], place, file)])) as ChemCheckRules;
  return ISSUE_KINDS.some((k) => rules[k]) ? rules : null;
}

/** A grammar slip's words with those beside it: a space or an article says nothing alone. */
export function grammarWords(text: string, g: Pick<GrammarIssue, 'kind' | 'start' | 'end'>): string {
  let a = g.start, b = g.end;
  const space = (i: number) => /\s/.test(text[i] ?? ' ');
  const left = () => { while (a > 0 && space(a - 1)) a--; while (a > 0 && !space(a - 1)) a--; };
  const right = () => { while (b < text.length && space(b)) b++; while (b < text.length && !space(b)) b++; };
  if (g.kind !== 'article') left();
  if (g.kind !== 'repeated') right();
  return text.slice(a, b);
}

const GRAMMAR_FIX: Record<GrammarKind, (to: string) => string> = { repeated: () => 'Remove One', spaces: () => 'Remove Space', 'space-before': () => 'Remove Space', article: (to) => `Change to “${to}”`, 'small-letter': (to) => `Change to “${to}”` };

/** Words left alone by the formatting check, as the person's own dictionary and Leave as Written have them. */
const left = (): Set<string> => new Set([...leftAsWritten, ...typingPrefs.dictionary.map((w) => w.toLowerCase())]);

/** Every slip in a text, whatever is on or off, in order. `drawing`: a drawing's text, where more than two spaces line things up. */
export function textSlips(text: string, look: (i: number) => CharLook, speller: Speller | null, leave: ReadonlySet<string> = left(), drawing = false): Slip[] {
  const out: Slip[] = [];
  let at = 0;
  for (const line of text.split('\n')) {
    const start = at;
    at += line.length + 1;
    if (!line.trim()) continue;
    const spelled = speller?.misspelled(line, (i) => look(start + i).pos === 'sup') ?? [];
    for (const [a, b] of spelled) { const words = line.slice(a, b); out.push({ type: SPELLING, start: start + a, end: start + b, words, text: `“${words}” is not in the dictionary` }); }
    for (const i of findIssues(line, (k) => look(start + k), leave)) {
      const words = line.slice(i.start, i.end);
      out.push({ type: FORMAT_TYPE[i.kind], start: start + i.start, end: start + i.end, words, text: `${i.message}: “${words}”`, fix: { label: `Change to ${i.fixed}`, edits: i.edits.map((e) => ({ ...e, start: start + e.start, end: start + e.end })) } });
    }
    for (const g of grammarIssues(line)) {
      if (drawing && g.kind === 'spaces' && g.end - g.start > 2) continue;
      // (one inside a misspelled word is left for the spelling)
      if (spelled.some(([a, b]) => a <= g.start && g.end <= b)) continue;
      const words = grammarWords(line, g).replace(/\s+/g, ' ');
      out.push({ type: GRAMMAR_TYPE[g.kind], start: start + g.start, end: start + g.end, words, text: `${g.message}: “${words}”`, ...(g.fix !== undefined ? { fix: { label: GRAMMAR_FIX[g.kind](g.fix), edits: [{ start: start + g.start, end: start + g.end, text: g.fix }] } } : {}) });
    }
  }
  return out.sort((a, b) => a.start - b.start);
}

// ---------------------------------------------------------------- the word lists

let speller: Speller | null = null;
let asked = false;
let seen: { dictionary: readonly string[]; given: ReadonlySet<string> } | null = null;
let lists = 0;
let dictionary: readonly string[] = [];

/** The speller as it is now, with the person's own words; null until the word lists have been read. */
function spellerNow(): Speller | null {
  // (one speller for every editor: another may have given it other words since)
  if (speller && (seen?.dictionary !== typingPrefs.dictionary || seen.given !== speller.personal)) {
    speller.setPersonal(typingPrefs.dictionary);
    for (const w of leftAsWritten) speller.ignore(w);
    seen = { dictionary: typingPrefs.dictionary, given: speller.personal };
    lists++;
  }
  return speller;
}

/** Read the word lists the first time a list or review shows text; `then` once they are there. */
export function readySpeller(then: () => void): void {
  if (speller || asked) return;
  asked = true;
  void loadSpeller().then((got) => {
    if (!got) { setTimeout(() => { asked = false; }, SPELLER_RETRY_MS); return; }
    speller = got;
    then();
  });
}

/** Likely corrections of a misspelled word. */
export const corrections = (word: string): string[] => spellerNow()?.suggestions(word) ?? [];

// ---------------------------------------------------------------- a drawing's texts

/** Where a text of a drawing is: a text box, a shape's text, a cell of a table, or the table's title or footnotes. */
export interface TextOn { kind: 'caption' | 'shape'; id: number; cell?: { r: number; c: number }; table?: 'title' | 'notes' }

const checked = new WeakMap<readonly TextRun[], { key: string; slips: Slip[] }>();

/** What slips found before depend on: they are kept while this is the same. */
function wordsKey(): string {
  const words = spellerNow();
  if (dictionary !== typingPrefs.dictionary) { dictionary = typingPrefs.dictionary; lists++; }
  return `${lists}|${leftAsWritten.size}|${words ? 1 : 0}`;
}

/** The slips in some runs, kept while they and the dictionaries are the same (runs are never changed in place). */
function runSlips(runs: readonly TextRun[]): Slip[] {
  const key = wordsKey(), words = speller, was = checked.get(runs);
  if (was?.key === key) return was.slips;
  const looks = charLooks(runs as TextRun[]);
  const slips = textSlips(runs.map((r) => r.text).join(''), (i) => looks[i] ?? { pos: 'base', italic: false }, words, undefined, true);
  checked.set(runs, { key, slips });
  return slips;
}

/** The texts a person wrote in a drawing: not a structure's own ID label or the masses worked out for it. */
function* texts(doc: Doc): Generator<{ on: TextOn; runs: TextRun[] }> {
  for (const c of doc.captions.values()) if (c.attach?.role !== 'label' && c.attach?.role !== 'descriptors') yield { on: { kind: 'caption', id: c.id }, runs: c.runs };
  for (const s of doc.shapes.values()) {
    if (s.text?.runs.length) yield { on: { kind: 'shape', id: s.id }, runs: s.text.runs };
    if (s.table) for (const [r, row] of s.table.rows.entries()) for (const [c, cell] of row.entries()) if (cell.runs.length) yield { on: { kind: 'shape', id: s.id, cell: { r, c } }, runs: cell.runs };
    for (const table of ['title', 'notes'] as const) if (s.table?.[table]?.length) yield { on: { kind: 'shape', id: s.id, table }, runs: s.table[table]! };
  }
}

/** Whether any check of text is listed in a file with these choices. */
export const textListed = (file: FileChoices | undefined): boolean => [SPELLING, ...Object.values(GRAMMAR_TYPE), ...Object.values(FORMAT_TYPE)].some((t) => slipTypeShown(t, 'list', file));

/** Whether a drawing has text to check. */
export const hasText = (doc: Doc): boolean => !texts(doc).next().done;

/** Every slip in a drawing's texts that can be seen, whatever is on, off or ignored. */
export function drawingSlips(doc: Doc): { on: TextOn; slip: Slip }[] {
  const out: { on: TextOn; slip: Slip }[] = [];
  for (const { on, runs } of texts(doc)) for (const slip of runSlips(runs)) out.push({ on, slip });
  if (!out.length) return out;
  const shown = new Set(shownProblems(doc, [...new Map(out.map(({ on }) => [`${on.kind}${on.id}`, { kind: on.kind, id: on.id }])).values()]).map((x) => `${x.kind}${x.id}`));
  return out.filter(({ on }) => shown.has(`${on.kind}${on.id}`));
}

/** The runs with the edits of a fix made. */
function fixedRuns(runs: TextRun[], edits: FixEdit[]): TextRun[] {
  const ed = new TextEditing({ runs }, {}, (s) => s.length, 10);
  ed.fix(edits);
  return ed.t.runs;
}

/** Make a fix's edits in a text of the drawing (inside an edit of it). */
export function fixDrawingText(doc: Doc, on: TextOn, edits: FixEdit[]): void {
  if (on.kind === 'caption') {
    const c = doc.captions.get(on.id);
    if (c) doc.updateCaption(on.id, { runs: fixedRuns(c.runs, edits) });
    return;
  }
  const s = doc.shapes.get(on.id);
  if (on.table && s?.table) doc.updateShape(on.id, { table: { ...s.table, [on.table]: fixedRuns(s.table[on.table] ?? [], edits) } });
  else if (on.cell && s?.table) {
    const { r, c } = on.cell;
    doc.updateShape(on.id, { table: { ...s.table, rows: s.table.rows.map((row, i) => (i === r ? row.map((cell, k) => (k === c ? { ...cell, runs: fixedRuns(cell.runs, edits) } : cell)) : row)) } });
  } else if (s?.text) doc.updateShape(on.id, { text: { ...s.text, runs: fixedRuns(s.text.runs, edits) } });
}

// ---------------------------------------------------------------- a document's words

/** The slips of each paragraph of the document last looked through, by its words and how they look. */
let paragraphs = new Map<string, Slip[]>();
let paragraphsOf = '';
let document: { t: object; key: string; slips: Slip[] } | null = null;

/**
 * Every slip in a document's words (`runs`: its text with that of its tables' cells, kept as `t` while that is the
 * same), whatever is on, off or ignored, but not in text tracked as deleted. `isAnchor`: runs that are no part of the text.
 */
export function documentSlips(t: object, runs: TextRun[], isAnchor?: ((r: TextRun) => boolean) | null): Slip[] {
  const key = wordsKey(), words = speller;
  if (document?.t === t && document.key === key) return document.slips;
  if (paragraphsOf !== key) { paragraphs = new Map(); paragraphsOf = key; }
  const leave = left(), slips: Slip[] = [], used = new Map<string, Slip[]>();
  let at = 0;
  for (const para of splitParagraphs(runs)) {
    const read = proofedRuns(para, isAnchor), id = JSON.stringify(read.runs.map((r) => [r.text, r.sub, r.sup, r.formula, r.italic]));
    let got = used.get(id) ?? paragraphs.get(id);
    if (!got) {
      const looks = charLooks(read.runs);
      got = textSlips(read.runs.map((r) => r.text).join(''), (i) => looks[i] ?? { pos: 'base', italic: false }, words, leave);
    }
    used.set(id, got);
    const from = at, place = <T extends { start: number; end: number }>(x: T): T => { const [a, b] = proofedPlace(read.at, x.start, x.end); return { ...x, start: a + from, end: b + from }; };
    for (const x of got) slips.push({ ...place(x), ...(x.fix ? { fix: { label: x.fix.label, edits: x.fix.edits.map(place) } } : {}) });
    at += para.reduce((n, r) => n + r.text.length, 0) + 1;
  }
  paragraphs = used;
  document = { t, key, slips };
  return slips;
}
