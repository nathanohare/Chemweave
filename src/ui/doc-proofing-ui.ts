// Review > Proofing in Document mode, as Word's: the Spelling and Grammar pane (F7) that goes
// through the document's misspelled words, grammar slips and chemistry formatting slips one by
// one (Ignore, Ignore All, Add to Dictionary, Change, Change All); the Thesaurus (Shift+F7), which
// looks a word up online (Datamuse, a free word-finding service; nothing else is sent); and Word
// Count (Ctrl+Shift+G) with pages, words, characters, paragraphs and lines.

import * as rt from '../richtext';
import type { FixEdit } from '../text/chemtext';
import type { DocFile } from '../document/doc-file';
import { countDocument, countText } from '../document/word-count';
import { keepDeleted, parseRev, proofedPlace, proofedRuns, readsAs as readRuns } from '../document/revisions';
import { byText, changeCells, flatText } from '../document/flat-text';
import type { Issue } from '../text/chemtext';
import { GRAMMAR_KINDS, grammarIssues, type GrammarIssue } from '../text/grammar';
import { documentSlips, GRAMMAR_TYPE, grammarWords, slipIgnored, slipTypeShown, type Slip } from '../warnings/text';
import type { Speller } from '../text/spelling';
import { matchCase } from '../text/spelling';
import { FloatBox } from './float-box';
import { addInfo } from './info-tip';

export interface DocProofingHost {
  file(): DocFile | null;
  speller(): Speller | null;
  /** The misspelled words and chemistry slips in the document's words, those in its tables' cells with them (offsets in flat-text's). */
  checks(): { spell: [number, number][]; issues: Issue[] };
  /** The text selected another way than in the editor (table cells dragged across, text with similar formatting), as counted; null for none. */
  pickedText?(): string | null;
  addWord(word: string): void;
  ignoreWord(word: string): void;
  /** Select some of the document's words (in the text, or in a table's cell) and scroll it into view. */
  show(start: number, end: number): void;
  /** Stop typing into a table's cell or a box, before a change to the whole document. */
  settle?(): void;
  flash(msg: string, ms?: number): void;
  focus(): void;
}

/** One thing the Spelling and Grammar pane stops at. */
export interface ProofProblem {
  kind: 'spelling' | 'grammar' | 'chemistry';
  start: number;
  end: number;
  message: string;
  /** What it could be changed to, best first (a spelling's are worked out when first asked for: the pane shows one problem at a time). */
  readonly choices: string[];
  /** For a chemistry slip, the edits its fix makes. */
  issue?: Issue;
}

/** The text between two places as it reads: without the text tracked as deleted (or ink's anchors). */
function readsAs(f: DocFile, start: number, end: number): string {
  return readRuns(flatText(f.t).runs, start, end, f.ed.isAnchor);
}

/** The first of these places, in order, that is after `x` (their number when none is). */
function firstOver(places: readonly number[], x: number): number {
  let lo = 0, hi = places.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (places[mid] <= x) lo = mid + 1; else hi = mid; }
  return lo;
}

/** readsAs for many places in the same text, which is read once. */
function reader(f: DocFile): (start: number, end: number) => string {
  const { runs, at } = proofedRuns(flatText(f.t).runs, f.ed.isAnchor), text = rt.plainText(runs);
  return (start, end) => (at ? text.slice(firstOver(at, start - 1), firstOver(at, end - 1)) : text.slice(start, end));
}

/** Where a place in the full text is in the text as it reads (`at` from proofedRuns): how many characters kept are before it. */
function readPlace(at: number[] | null, place: number): number {
  if (!at) return place;
  let lo = 0, hi = at.length - 1;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (at[mid] < place) lo = mid + 1; else hi = mid; }
  return lo;
}

/**
 * Every problem in the document's text, in order: spelling, grammar and chemistry formatting. `word` gives the
 * text between two places as it reads (without letters tracked as deleted): what suggestions are made for.
 */
export function proofProblems(text: string, spell: [number, number][], issues: Issue[], speller: Speller | null, grammar: boolean | ProofProblem[] = true, word = (start: number, end: number): string => text.slice(start, end)): ProofProblem[] {
  const out: ProofProblem[] = [];
  for (const [a, b] of spell) {
    // (looking for a word's suggestions is slow for one the dictionary knows nothing like: only for the one being shown)
    let got: string[] | null = null;
    out.push({ kind: 'spelling', start: a, end: b, message: 'Not in the dictionary', get choices() { return got ??= speller?.suggestions(word(a, b)) ?? []; } });
  }
  for (const i of issues) out.push({ kind: 'chemistry', start: i.start, end: i.end, message: i.message, choices: [i.fixed], issue: i });
  if (grammar) out.push(...(Array.isArray(grammar) ? grammar : grammarProblems(text)));
  // a grammar slip inside a misspelled word is left for the spelling
  out.sort((a, b) => a.start - b.start || (a.kind === 'spelling' ? -1 : 1));
  // (sorted by start, every problem before one starts no later: so the farthest end so far says whether one covers it)
  let covered = -1;
  return out.filter((p) => {
    const inside = p.kind === 'grammar' && covered >= p.end;
    if (p.kind !== 'grammar') covered = Math.max(covered, p.end);
    return !inside;
  });
}

/** The grammar slips in a text, paragraph by paragraph. */
export function grammarProblems(text: string, keep: (g: GrammarIssue, para: string) => boolean = () => true): ProofProblem[] {
  const out: ProofProblem[] = [];
  let at = 0;
  for (const para of text.split('\n')) {
    for (const g of grammarIssues(para)) if (keep(g, para)) out.push({ kind: 'grammar', start: g.start + at, end: g.end + at, message: g.message, choices: g.fix !== undefined ? [g.fix] : [] });
    at += para.length + 1;
  }
  return out;
}

/** The words a thesaurus gives for a word (Datamuse: same meaning, then related). */
export async function lookUpWord(word: string, fetcher: typeof fetch = fetch): Promise<{ synonyms: string[]; related: string[] } | null> {
  const q = encodeURIComponent(word.trim().toLowerCase());
  if (!q) return null;
  try {
    const get = async (rel: string) => {
      const r = await fetcher(`https://api.datamuse.com/words?${rel}=${q}&max=30`);
      if (!r.ok) throw new Error(String(r.status));
      return ((await r.json()) as { word: string }[]).map((x) => x.word).filter((w) => typeof w === 'string');
    };
    const [synonyms, related] = await Promise.all([get('rel_syn'), get('ml')]);
    const seen = new Set(synonyms);
    return { synonyms: synonyms.map((w) => matchCase(w, word)), related: related.filter((w) => !seen.has(w) && w !== word.toLowerCase()).slice(0, 20).map((w) => matchCase(w, word)) };
  } catch {
    return null;
  }
}

/** A character of a word, as the Thesaurus takes the word at the cursor: also a nonbreaking hyphen, and an optional hyphen or a joiner, which show nothing there. */
const LETTER = /^(?:[\p{L}\p{M}'’-]|[\u2010\u2011\u00ad\u200c\u200d\u2060\ufeff])$/u;
/** What isn't the word's at either end of it. */
const WORD_EDGE = /['‘’\u2010\u2011\u00ad\u200c\u200d\u2060\ufeff-]/;
/** A word as it is looked up: with plain hyphens, and nothing that doesn't show. */
const plainWord = (s: string): string => s.replace(/[\u00ad\u200c\u200d\u2060\ufeff]/g, '').replace(/[\u2010\u2011]/g, '-').trim();

/** A ribbon button to open a box under, if it is showing (else the box opens at the right). */
const shown = (el: HTMLElement | null | undefined) => (el && el.offsetParent !== null ? el : null);

export class DocProofingUI {
  private pane: FloatBox | null = null;
  private countBox: FloatBox | null = null;
  private thesaurus: FloatBox | null = null;
  /** Where the pane looks from next, and where it started (to know when it has gone all the way round). */
  private pos = 0;
  private startedAt = 0;
  private wrapped = false;
  private current: ProofProblem | null = null;
  /** Grammar checked as well as spelling (Word's "Check grammar with spelling"). */
  grammar = true;
  private skipped = new Set<string>();
  /** The text the places in `skipped`, `startedAt` and `pos` are in: when it has been changed another way (typing, Undo, Replace All), they are moved with it. */
  private keyedIn: { t: unknown; text: string } | null = null;
  /** The grammar slips of the text last checked (they depend only on the text: kept while it is the same). */
  private grammarOf: { t: unknown; want: string; list: ProofProblem[] } | null = null;
  /** The document and the words the pane is showing a problem in: to leave it alone when the text has moved on. */
  private shownIn: { file: DocFile; t: unknown; text: string } | null = null;

  constructor(private host: DocProofingHost) {}

  /** Close its panes (another tab is showing). */
  close(): void {
    for (const box of [this.pane, this.countBox, this.thesaurus]) box?.close();
  }

  // ---------------------------------------------------------------- word count

  /** Review > Word Count: the document's counts, or the selection's. */
  wordCount(pages: number, lines: number, near?: HTMLElement | null): void {
    const f = this.host.file();
    if (!f) return;
    if (!this.countBox) {
      this.countBox = new FloatBox('Word Count', () => {});
      this.countBox.el.classList.add('word-count');
      this.countBox.el.querySelector<HTMLElement>('.fb-pin')?.style.setProperty('display', 'none');
    }
    const box = this.countBox;
    const extras = box.body.querySelector<HTMLInputElement>('input[name="extras"]')?.checked ?? true;
    // a selection in a text box, a note or a table cell counts as one in the body does (one in a header or footer, the document)
    const ed = f.textEd;
    const sel: [number, number] | undefined = !f.box?.hf && !ed.collapsed ? [ed.start, ed.end] : undefined;
    const wide = this.host.pickedText?.() ?? null;
    const picked = !!sel || wide !== null;
    const c = wide !== null ? countText(wide) : countDocument(sel && f.box ? { runs: ed.t.runs, objects: f.t.objects } : f.t, extras, sel, f.review);
    const row = (label: string, v: number | string) => `<tr><th scope="row">${label}</th><td>${typeof v === 'number' ? v.toLocaleString() : v}</td></tr>`;
    box.title = picked ? 'Word Count (selection)' : 'Word Count';
    box.body.innerHTML = `<table class="wc-table">
      ${picked ? '' : row('Pages', pages)}
      ${row('Words', c.words)}
      ${row('Characters (no spaces)', c.chars)}
      ${row('Characters (with spaces)', c.charsWithSpaces)}
      ${row('Paragraphs', c.paras)}
      ${picked ? '' : row('Lines', lines)}
    </table>
    <label class="wc-extras"><input type="checkbox" name="extras" ${extras ? 'checked' : ''} ${picked ? 'disabled' : ''}/> Include text boxes, footnotes and endnotes</label>
    <div class="wc-buttons"><button type="button" class="wc-close">Close</button></div>`;
    box.body.querySelector('input[name="extras"]')!.addEventListener('change', () => this.wordCount(pages, lines));
    box.body.querySelector('.wc-close')!.addEventListener('click', () => { box.close(); this.host.focus(); });
    if (!box.open) box.show(shown(near));
  }

  // ---------------------------------------------------------------- spelling and grammar

  /** The problems found in the document as it is, kept while the text, the checks and the settings stay as they were (a step on is then not a new check of everything). */
  private found: { t: unknown; spell: unknown; issues: unknown; speller: unknown; grammar: ProofProblem[] | false; text: string; list: ProofProblem[] } | null = null;

  private proofed(): { text: string; list: ProofProblem[] } {
    const f = this.host.file();
    if (!f) return { text: '', list: [] };
    const c = this.host.checks();
    const speller = this.host.speller();
    // (the kinds of slip Review Warnings stops on, but for what is off or ignored in the document)
    const file = f.t.drawingStyle, kinds = GRAMMAR_KINDS.filter((k) => slipTypeShown(GRAMMAR_TYPE[k], 'review', file)), want = JSON.stringify([kinds, file.textIgnored]);
    if (this.grammar && (this.grammarOf?.t !== f.t || this.grammarOf.want !== want)) {
      const read = this.reading(f);
      this.grammarOf = { t: f.t, want, list: grammarProblems(read.text, (g, para) => kinds.includes(g.kind) && !slipIgnored(file, GRAMMAR_TYPE[g.kind], grammarWords(para, g))).map((g) => { const [start, end] = proofedPlace(read.at, g.start, g.end); return { ...g, start, end }; }) };
    }
    const grammar = this.grammar && this.grammarOf ? this.grammarOf.list : false;
    const k = this.found;
    if (k && k.t === f.t && k.spell === c.spell && k.issues === c.issues && k.speller === speller && k.grammar === grammar) return k;
    const text = flatText(f.t).text;
    this.found = { t: f.t, spell: c.spell, issues: c.issues, speller, grammar, text, list: proofProblems(text, c.spell, c.issues, speller, grammar, (a, b) => readsAs(f, a, b)) };
    return this.found;
  }

  /** The document's words, those in its tables' cells with them. */
  private textOf(f: DocFile): string { return flatText(f.t).text; }

  /** The document's words as they read (readsAs), kept while the text is the same: each problem shown reads some of them. */
  private readOf: { t: unknown; at: number[] | null; text: string } | null = null;
  private reading(f: DocFile): { at: number[] | null; text: string } {
    if (this.readOf?.t !== f.t) {
      // (without the text tracked as deleted, so a word replaced reads as the new word)
      const flat = flatText(f.t), read = proofedRuns(flat.runs, f.ed.isAnchor);
      this.readOf = { t: f.t, at: read.at, text: read.at ? rt.plainText(read.runs) : flat.text };
    }
    return this.readOf!;
  }

  private skippedKey(p: ProofProblem, text: string): string { return `${p.kind}:${p.start}:${text.slice(p.start, p.end)}`; }

  private problems(): ProofProblem[] {
    this.follow();
    const { text, list } = this.proofed();
    return list.filter((p) => !this.skipped.has(this.skippedKey(p, text)));
  }

  /**
   * Whether the problem shown is still where it was: the same document and text, with the same words at
   * its place. When it isn't (the text was typed in, undone, or another document came up since),
   * the pane looks again from where it was, and nothing is changed at the old place.
   */
  private stillThere(p: ProofProblem): boolean {
    const f = this.host.file();
    const here = this.shownIn;
    // (the text is replaced by every edit, so the same text is the same offsets: the same words by chance, one character of a slip, do not do)
    if (f && here && here.file === f && here.t === f.t && this.textOf(f).slice(p.start, p.end) === here.text) return true;
    this.host.flash('The text has changed since it was found: looking again.');
    this.next();
    return false;
  }

  /** Review > Spelling & Grammar (F7): the pane, starting at the caret. */
  spelling(near?: HTMLElement | null): void {
    const f = this.host.file();
    if (!f) return;
    if (!this.host.speller()) this.host.flash('Word lists are still loading (or spelling is off in Edit ▸ Typing and Spelling), so only grammar and chemistry formatting are checked.', 4000);
    if (!this.pane) {
      this.pane = new FloatBox('Editor', () => {});
      this.pane.el.classList.add('proof-pane');
      this.pane.el.querySelector<HTMLElement>('.fb-pin')?.style.setProperty('display', 'none');
    }
    this.skipped.clear();
    this.keyedIn = null;
    // (from the caret, in the text or in the table cell typed into, its last word finished first; elsewhere, from the start)
    const b = f.box, from = b?.cell ? { cell: { id: b.id, ...b.cell }, at: b.ed.start } : b ? null : { cell: null, at: f.ed.start };
    this.host.settle?.();
    this.pos = this.startedAt = from ? flatText(f.t).at(from.cell, from.at) : 0;
    this.wrapped = this.pos === 0;
    this.next();
    if (!this.pane.open) this.pane.show(shown(near));
  }

  /** On to the next problem from where the pane is. */
  private next(): void {
    this.follow();
    const { text, list } = this.proofed();
    // (the list is in order of where each starts: the first at or after a place is found by halving, and those left out are stepped over)
    const firstFrom = (from: number, before: number): ProofProblem | undefined => {
      let lo = 0, hi = list.length;
      while (lo < hi) { const mid = (lo + hi) >> 1; if (list[mid].start < from) lo = mid + 1; else hi = mid; }
      for (let i = lo; i < list.length && list[i].start < before; i++) if (!this.skipped.has(this.skippedKey(list[i], text))) return list[i];
      return undefined;
    };
    const limit = this.wrapped && this.startedAt > 0 ? this.startedAt : Infinity;
    let p = firstFrom(this.pos, limit);
    if (!p && !this.wrapped) {
      // on from the start of the document, up to where the check began
      this.wrapped = true;
      this.pos = 0;
      p = firstFrom(0, this.startedAt);
    }
    this.current = p ?? null;
    const f = this.host.file();
    this.shownIn = p && f ? { file: f, t: f.t, text: text.slice(p.start, p.end) } : null;
    this.render();
    if (p) this.host.show(p.start, p.end);
  }

  private render(): void {
    const pane = this.pane;
    const f = this.host.file();
    if (!pane || !f) return;
    const p = this.current;
    pane.body.innerHTML = '';
    const el = (tag: string, cls: string, text?: string) => { const e = document.createElement(tag); e.className = cls; if (text !== undefined) e.textContent = text; return e; };
    const button = (label: string, title: string, on: () => void, disabled = false) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = label;
      b.title = title;
      b.disabled = disabled;
      b.addEventListener('mousedown', (e) => e.preventDefault());
      b.addEventListener('click', on);
      return b;
    };
    if (!p) {
      pane.body.append(el('p', 'pp-done', 'The check is done: nothing more to look at.'));
      const row = el('div', 'pp-buttons');
      row.append(button('Close', 'Close the pane', () => { pane.close(); this.host.focus(); }));
      pane.body.append(row);
      return;
    }
    const text = this.textOf(f);
    const kindName = p.kind === 'spelling' ? 'Spelling' : p.kind === 'grammar' ? 'Grammar' : 'Chemistry formatting';
    pane.body.append(el('div', `pp-kind pp-${p.kind}`, kindName), el('div', 'pp-message', p.message));
    // the words round it, the problem marked
    const ctx = el('div', 'pp-context');
    // (as they read, without text tracked as deleted, as the word itself is shown)
    const read = this.reading(f), reads = read.text;
    const start = readPlace(read.at, p.start), end = readPlace(read.at, p.end);
    const ps = start ? reads.lastIndexOf('\n', start - 1) + 1 : 0, next = reads.indexOf('\n', end), pe = next < 0 ? reads.length : next;
    const from = Math.max(ps, start - 60), to = Math.min(pe, end + 60);
    const mark = el('mark', '', reads.slice(start, end) || '·');
    ctx.append(`${from > ps ? '…' : ''}${reads.slice(from, start)}`, mark, `${reads.slice(end, to)}${to < pe ? '…' : ''}`);
    pane.body.append(ctx);
    const list = el('div', 'pp-choices');
    list.setAttribute('role', 'listbox');
    let pick = 0;
    const items: HTMLButtonElement[] = [];
    p.choices.forEach((c, i) => {
      const b = button(c === '' ? '(remove)' : c, p.kind === 'chemistry' ? 'Fix it like this' : 'Change it to this', () => { pick = i; this.change(p, c); });
      b.setAttribute('role', 'option');
      b.addEventListener('focus', () => { pick = i; });
      items.push(b);
      list.append(b);
    });
    if (!p.choices.length) list.append(el('div', 'pp-none', p.kind === 'spelling' ? 'No suggestions' : 'Edit manually in the document'));
    pane.body.append(list);
    const row = el('div', 'pp-buttons');
    // (the word as it reads, without letters tracked as deleted, as the check read it)
    const word = readsAs(f, p.start, p.end);
    row.append(
      button('Ignore Once', 'Leave it this time', () => { this.skipped.add(this.skippedKey(p, text)); this.pos = p.start + 1; this.next(); }),
      button('Ignore All', p.kind === 'spelling' ? 'Accept this word everywhere until Chemweave is closed' : 'Leave every one like this', () => {
        if (p.kind === 'spelling') this.host.ignoreWord(word);
        else { const read = reader(f); for (const q of this.problems()) if (q.kind === p.kind && q.message === p.message && read(q.start, q.end) === word) this.skipped.add(this.skippedKey(q, text)); }
        this.pos = p.start;
        this.next();
      }),
    );
    if (p.kind === 'spelling') row.append(button('Add to Dictionary', 'Accept this word from now on', () => { this.host.addWord(word); this.pos = p.start; this.next(); }));
    row.append(
      button('Change', 'Change it to the choice selected', () => this.change(p, p.choices[pick]), !p.choices.length),
      button('Change All', 'Change it everywhere it is in the document', () => this.changeAll(p, p.choices[pick]), !p.choices.length || p.kind === 'chemistry'),
    );
    pane.body.append(row);
    const opts = el('label', 'pp-opts');
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = this.grammar;
    cb.addEventListener('change', () => { this.grammar = cb.checked; this.pos = p.start; this.next(); });
    opts.append(cb, ' Check grammar as well');
    pane.body.append(opts);
    items[0]?.focus();
  }

  /**
   * Where each place in the text is after `edits` are made: moved by what each edit before it adds
   * or takes away (with changes tracked, the words replaced stay as deleted text before the new
   * ones, unless they were typed while tracking).
   */
  private shiftFor(f: DocFile, edits: { start: number; end: number; text?: string }[]): (at: number) => number {
    const tracked = !!f.ed.track?.();
    const runs = flatText(f.t).runs;
    // (each run's end, and how much inserted text there is up to it: found by halving, as Change All can make thousands of edits)
    const ends: number[] = [], sums: number[] = [];
    if (tracked) for (const r of runs) { ends.push((ends[ends.length - 1] ?? 0) + r.text.length); sums.push((sums[sums.length - 1] ?? 0) + (parseRev(r.rev)?.kind === 'ins' ? r.text.length : 0)); }
    const insertedTo = (x: number): number => {
      const k = firstOver(ends, x);
      if (k >= ends.length) return sums[sums.length - 1] ?? 0;
      const before = sums[k - 1] ?? 0;
      return sums[k] > before ? before + x - (ends[k - 1] ?? 0) : before;
    };
    const insertedIn = (a: number, b: number) => insertedTo(b) - insertedTo(a);
    const moves = edits.filter((e) => e.text !== undefined).map((e) => ({ end: e.end, by: e.text!.length - (tracked ? insertedIn(e.start, e.end) : e.end - e.start) }));
    moves.sort((a, b) => a.end - b.end);
    const upTo = moves.map((m) => m.end), by: number[] = [];
    for (const m of moves) by.push((by[by.length - 1] ?? 0) + m.by);
    return (at) => at + (by[firstOver(upTo, at) - 1] ?? 0);
  }

  /** After a change: the problems left as they are (Ignore Once, Ignore All) and where the check began, moved with the text (a place `shift` gives as null, in text that was changed, is forgotten). */
  private moveSkipped(shift: (at: number) => number | null): void {
    const moved = new Set<string>();
    for (const key of this.skipped) {
      const a = key.indexOf(':'), b = key.indexOf(':', a + 1);
      const at = shift(Number(key.slice(a + 1, b)));
      if (at !== null) moved.add(`${key.slice(0, a)}:${at}${key.slice(b)}`);
    }
    this.skipped = moved;
    this.startedAt = shift(this.startedAt) ?? this.startedAt;
    const f = this.host.file();
    this.keyedIn = f ? { t: f.t, text: this.textOf(f) } : null;
  }

  /**
   * The text changed since the pane last looked, other than by its own Change (typed in, undone,
   * Replace All): the places it keeps moved by what was put in or taken out. Places inside the
   * stretch that changed are forgotten (a problem left there shows again), and the place it looks
   * from goes to that stretch's start.
   */
  private follow(): void {
    const f = this.host.file();
    if (!f) return;
    const was = this.keyedIn;
    if (was?.t === f.t) return;
    const text = this.textOf(f);
    if (was && was.text !== text) {
      const a = was.text, b = text, most = Math.min(a.length, b.length);
      let pre = 0;
      while (pre < most && a.charCodeAt(pre) === b.charCodeAt(pre)) pre++;
      let suf = 0;
      while (suf < most - pre && a.charCodeAt(a.length - 1 - suf) === b.charCodeAt(b.length - 1 - suf)) suf++;
      const oldEnd = a.length - suf, by = b.length - a.length;
      const shift = (at: number): number | null => (at < pre ? at : at >= oldEnd ? at + by : null);
      this.pos = shift(this.pos) ?? pre;
      this.moveSkipped(shift);
    }
    this.keyedIn = { t: f.t, text };
  }

  /** Whether a slip of the Warnings list is still where it was found. */
  private slipThere(f: DocFile, x: Slip): boolean {
    const there = documentSlips(f.t, flatText(f.t).runs, f.ed.isAnchor).some((y) => y.type === x.type && y.start === x.start && y.end === x.end && y.words === x.words);
    if (!there) this.host.flash('The text has changed since it was found.');
    return there;
  }

  /** Go to a slip of the Warnings list. */
  goTo(x: Slip): void {
    const f = this.host.file();
    if (f && this.slipThere(f, x)) this.host.show(x.start, x.end);
  }

  /** Make a change to a slip of the Warnings list. */
  fixSlip(x: Slip, edits: FixEdit[]): void {
    const f = this.host.file();
    if (!f) return;
    this.host.settle?.();
    if (this.slipThere(f, x)) this.fix(f, keepDeleted(flatText(f.t).runs, edits), 'fix');
  }

  /** Make the edits, in the text and in its tables' cells, as one step of Undo. */
  private fix(f: DocFile, edits: FixEdit[], kind: string): boolean {
    const was = f.t;
    const { body, cells } = byText(flatText(f.t), edits, (e) => [e.start, e.end], (e, start, end) => ({ ...e, start, end }));
    f.ed.together(() => {
      if (body.length) f.ed.fix(body, kind);
      if (!cells.length) return;
      const of = new Map(cells.map((x) => [x.cell, x.list]));
      f.ed.update(changeCells(f.t, of.keys(), (x, cell) => { const ed = f.apart(x); ed.fix(of.get(cell)!, kind); return ed.t; }), kind);
    });
    return f.t !== was;
  }

  private change(p: ProofProblem, to: string | undefined): void {
    const f = this.host.file();
    if (!f || to === undefined) return;
    this.host.settle?.();
    if (!this.stillThere(p)) return;
    const edits = keepDeleted(flatText(f.t).runs, p.issue ? p.issue.edits : [{ start: p.start, end: p.end, text: p.kind === 'spelling' ? matchCase(to, readsAs(f, p.start, p.end)) : to }]);
    const shift = this.shiftFor(f, edits);
    // (refused in a protected document, which says so itself: the problem is still there)
    if (!this.fix(f, edits, p.issue ? 'fix' : 'spell')) return;
    this.moveSkipped(shift);
    // (on from after the new words: with changes tracked, they follow the words they replace)
    this.pos = p.issue ? shift(p.start) + 1 : shift(p.end);
    this.next();
  }

  private changeAll(p: ProofProblem, to: string | undefined): void {
    const f = this.host.file();
    if (!f || to === undefined) return;
    this.host.settle?.();
    if (!this.stillThere(p)) return;
    // (the words as they read, without letters deleted with Track Changes)
    const word = readsAs(f, p.start, p.end);
    const read = reader(f), same = this.problems().filter((q) => q.kind === p.kind && q.message === p.message && read(q.start, q.end) === word);
    const edits = keepDeleted(flatText(f.t).runs, same.map((q) => ({ start: q.start, end: q.end, text: p.kind === 'spelling' ? matchCase(to, word) : to })));
    const shift = this.shiftFor(f, edits);
    if (!this.fix(f, edits, 'spell')) return;
    this.moveSkipped(shift);
    this.host.flash(`${same.length} changed.`);
    this.pos = shift(p.end);
    this.next();
  }

  // ---------------------------------------------------------------- thesaurus

  /** Review > Thesaurus (Shift+F7): words for the word at the caret (or selected), to put in its place. */
  async lookUp(near?: HTMLElement | null): Promise<void> {
    const f = this.host.file();
    if (!f) return;
    // the text being typed in (a table cell, a text box or a note too), not the document's own
    const ed = f.textEd;
    // (as it reads: letters tracked as deleted are no part of the word, nor what is looked up, nor are ink's anchors)
    const read = proofedRuns(ed.t.runs, ed.isAnchor);
    const text = read.at ? rt.plainText(read.runs) : ed.text;
    let a = readPlace(read.at, ed.start), b = readPlace(read.at, ed.end);
    if (ed.start === ed.end) {
      // (a whole character at a time: some letters are two units long, and an accent can be a character of its own)
      const back = (i: number) => (i > 1 && /^[\ud800-\udbff][\udc00-\udfff]$/.test(text.slice(i - 2, i)) ? 2 : 1);
      for (let n; a > 0 && LETTER.test(text.slice(a - (n = back(a)), a)); a -= n); // bounded: a or b moves a character each time, within the text
      for (let c; b < text.length && LETTER.test(c = String.fromCodePoint(text.codePointAt(b)!)); b += c.length); // bounded: a or b moves a character each time, within the text
      // (a word starts with a letter: a mark before it belongs to what is there, as an emoji's)
      while (a < b && /^\p{M}/u.test(text.slice(a, a + 2))) a += text.codePointAt(a)! > 0xffff ? 2 : 1; // bounded: a moves a character each time, up to b
    } else {
      // a selection with a space at either end: the word is what is between, and that is what is replaced (the spaces stay)
      while (a < b && /\s/.test(text[a])) a++;
      while (b > a && /\s/.test(text[b - 1])) b--;
    }
    // (a quotation mark or hyphen at either end is not the word's: ‘active’, dogs’)
    while (a < b && WORD_EDGE.test(text[a])) a++;
    while (b > a && WORD_EDGE.test(text[b - 1])) b--;
    const word = plainWord(text.slice(a, b));
    const [start, end] = proofedPlace(read.at, a, b);
    if (!word || word.includes('\n')) { this.host.flash('Put the cursor in a word (or select one) to look it up.'); return; }
    // (the word is what goes to the thesaurus's server: never a selected sentence)
    if (/\s/.test(word) || word.length > 40) { this.host.flash('Select one word to look up: only that word is sent to the thesaurus.'); return; }
    if (!this.thesaurus) {
      this.thesaurus = new FloatBox('Thesaurus', () => {});
      this.thesaurus.el.classList.add('thesaurus');
      this.thesaurus.el.querySelector<HTMLElement>('.fb-pin')?.style.setProperty('display', 'none');
      addInfo(this.thesaurus.el.querySelector('.fb-title'), 'Words from Datamuse (datamuse.com); only the word looked up is sent.');
    }
    const box = this.thesaurus;
    box.body.innerHTML = '';
    const head = document.createElement('div');
    head.className = 'th-word';
    head.textContent = `${word}: looking it up…`;
    box.body.append(head);
    if (!box.open) box.show(shown(near));
    const got = await lookUpWord(word);
    if (box.body.firstChild !== head) return;
    if (!got) { head.textContent = `${word}: the thesaurus couldn't be reached (it needs the internet).`; return; }
    head.textContent = word;
    const section = (title: string, words: string[]) => {
      if (!words.length) return;
      const h = document.createElement('div');
      h.className = 'th-head';
      h.textContent = title;
      const list = document.createElement('div');
      list.className = 'th-list';
      for (const w of words) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.textContent = w;
        btn.title = `Put “${w}” in place of “${word}”`;
        btn.addEventListener('mousedown', (e) => e.preventDefault());
        btn.addEventListener('click', () => {
          if (this.host.file() !== f || f.textEd !== ed || plainWord(readRuns(ed.t.runs, start, end, ed.isAnchor)) !== word) { this.host.flash('The text has changed: look the word up again.'); return; }
          // (letters tracked as deleted in it stay so, to be accepted or rejected)
          ed.fix(keepDeleted(ed.t.runs, [{ start, end, text: w }]), 'Thesaurus');
          box.close();
          this.host.focus();
        });
        list.append(btn);
      }
      box.body.append(h, list);
    };
    section('Same meaning', got.synonyms);
    section('Related', got.related);
    if (!got.synonyms.length && !got.related.length) head.textContent = `${word}: no words found.`;
  }
}
