// Review > Proofing in Document mode, as Word's: the Spelling and Grammar pane (F7) that goes
// through the document's misspelled words, grammar slips and chemistry formatting slips one by
// one (Ignore, Ignore All, Add to Dictionary, Change, Change All); the Thesaurus (Shift+F7), which
// looks a word up online (Datamuse, a free word-finding service; nothing else is sent); and Word
// Count (Ctrl+Shift+G) with pages, words, characters, paragraphs and lines.

import * as rt from '../richtext';
import type { DocFile } from '../document/doc-file';
import { countDocument } from '../document/word-count';
import { proofedPlace, proofedRuns } from '../document/revisions';
import type { Issue } from '../text/chemtext';
import { grammarIssues } from '../text/grammar';
import type { Speller } from '../text/spelling';
import { matchCase } from '../text/spelling';
import { FloatBox } from './float-box';

export interface DocProofingHost {
  file(): DocFile | null;
  speller(): Speller | null;
  /** The misspelled words and chemistry slips in the document's text (offsets in its text). */
  checks(): { spell: [number, number][]; issues: Issue[] };
  addWord(word: string): void;
  ignoreWord(word: string): void;
  /** Select some of the document's text and scroll it into view. */
  show(start: number, end: number): void;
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

/** Every problem in the document's text, in order: spelling, grammar and chemistry formatting. */
export function proofProblems(text: string, spell: [number, number][], issues: Issue[], speller: Speller | null, grammar: boolean | ProofProblem[] = true): ProofProblem[] {
  const out: ProofProblem[] = [];
  for (const [a, b] of spell) {
    const w = text.slice(a, b);
    // (looking for a word's suggestions is slow for one the dictionary knows nothing like: only for the one being shown)
    let got: string[] | null = null;
    out.push({ kind: 'spelling', start: a, end: b, message: 'Not in the dictionary', get choices() { return got ??= speller?.suggestions(w) ?? []; } });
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
export function grammarProblems(text: string): ProofProblem[] {
  const out: ProofProblem[] = [];
  let at = 0;
  for (const para of text.split('\n')) {
    for (const g of grammarIssues(para)) out.push({ kind: 'grammar', start: g.start + at, end: g.end + at, message: g.message, choices: g.fix !== undefined ? [g.fix] : [] });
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
  /** The grammar slips of the text last checked (they depend only on the text: kept while it is the same). */
  private grammarOf: { t: unknown; list: ProofProblem[] } | null = null;
  /** The document and the words the pane is showing a problem in: to leave it alone when the text has moved on. */
  private shownIn: { file: DocFile; t: unknown; text: string } | null = null;

  constructor(private host: DocProofingHost) {}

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
    const ed = f.ed;
    const sel: [number, number] | undefined = !f.box && !ed.collapsed ? [ed.start, ed.end] : undefined;
    const c = countDocument(f.t, extras, sel);
    const row = (label: string, v: number | string) => `<tr><th scope="row">${label}</th><td>${typeof v === 'number' ? v.toLocaleString() : v}</td></tr>`;
    box.title = sel ? 'Word Count (selection)' : 'Word Count';
    box.body.innerHTML = `<table class="wc-table">
      ${sel ? '' : row('Pages', pages)}
      ${row('Words', c.words)}
      ${row('Characters (no spaces)', c.chars)}
      ${row('Characters (with spaces)', c.charsWithSpaces)}
      ${row('Paragraphs', c.paras)}
      ${sel ? '' : row('Lines', lines)}
    </table>
    <label class="wc-extras"><input type="checkbox" name="extras" ${extras ? 'checked' : ''} ${sel ? 'disabled' : ''}/> Include text boxes, footnotes and endnotes</label>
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
    if (this.grammar && this.grammarOf?.t !== f.t) {
      // (without the text tracked as deleted, so a word replaced reads as the new word)
      const read = proofedRuns(f.t.runs);
      const plain = rt.plainText(f.t.runs);
      this.grammarOf = { t: f.t, list: grammarProblems(read.at ? rt.plainText(read.runs) : plain).map((g) => { const [start, end] = proofedPlace(read.at, g.start, g.end); return { ...g, start, end }; }) };
    }
    const grammar = this.grammar && this.grammarOf ? this.grammarOf.list : false;
    const k = this.found;
    if (k && k.t === f.t && k.spell === c.spell && k.issues === c.issues && k.speller === speller && k.grammar === grammar) return k;
    const text = rt.plainText(f.t.runs);
    this.found = { t: f.t, spell: c.spell, issues: c.issues, speller, grammar, text, list: proofProblems(text, c.spell, c.issues, speller, grammar) };
    return this.found;
  }

  /** The document's text: the one already worked out for these problems when it is the same text. */
  private textOf(f: DocFile): string { return this.found?.t === f.t ? this.found.text : rt.plainText(f.t.runs); }

  private skippedKey(p: ProofProblem, text: string): string { return `${p.kind}:${p.start}:${text.slice(p.start, p.end)}`; }

  private problems(): ProofProblem[] {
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
    this.pos = this.startedAt = f.box ? 0 : f.ed.start;
    this.wrapped = this.pos === 0;
    this.next();
    if (!this.pane.open) this.pane.show(shown(near));
  }

  /** On to the next problem from where the pane is. */
  private next(): void {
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
    const ps = text.lastIndexOf('\n', p.start - 1) + 1, pe = text.indexOf('\n', p.end);
    const from = Math.max(ps, p.start - 60), to = Math.min(pe < 0 ? text.length : pe, p.end + 60);
    const mark = el('mark', '', text.slice(p.start, p.end) || '·');
    ctx.append(`${from > ps ? '…' : ''}${text.slice(from, p.start)}`, mark, `${text.slice(p.end, to)}${to < (pe < 0 ? text.length : pe) ? '…' : ''}`);
    pane.body.append(ctx);
    const list = el('div', 'pp-choices');
    list.setAttribute('role', 'listbox');
    let pick = 0;
    const items: HTMLButtonElement[] = [];
    p.choices.forEach((c, i) => {
      const b = button(c === '' ? '(take it out)' : c, p.kind === 'chemistry' ? 'Fix it like this' : 'Change it to this', () => { pick = i; this.change(p, c); });
      b.setAttribute('role', 'option');
      b.addEventListener('focus', () => { pick = i; });
      items.push(b);
      list.append(b);
    });
    if (!p.choices.length) list.append(el('div', 'pp-none', p.kind === 'spelling' ? 'No suggestions' : 'Change it by hand in the text'));
    pane.body.append(list);
    const row = el('div', 'pp-buttons');
    const word = text.slice(p.start, p.end);
    row.append(
      button('Ignore Once', 'Leave it this time', () => { this.skipped.add(`${p.kind}:${p.start}:${word}`); this.pos = p.start + 1; this.next(); }),
      button('Ignore All', p.kind === 'spelling' ? 'Accept this word everywhere until Chemweave is closed' : 'Leave every one like this', () => {
        if (p.kind === 'spelling') this.host.ignoreWord(word);
        else for (const q of this.problems()) if (q.kind === p.kind && q.message === p.message && text.slice(q.start, q.end) === word) this.skipped.add(`${q.kind}:${q.start}:${word}`);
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

  private change(p: ProofProblem, to: string | undefined): void {
    const f = this.host.file();
    if (!f || to === undefined || !this.stillThere(p)) return;
    if (p.issue) f.ed.fix(p.issue.edits, 'fix');
    else f.ed.fix([{ start: p.start, end: p.end, text: p.kind === 'spelling' ? matchCase(to, rt.plainText(f.t.runs).slice(p.start, p.end)) : to }], 'spell');
    this.pos = p.start + (p.issue ? 0 : to.length) + (p.issue ? 1 : 0);
    this.next();
  }

  private changeAll(p: ProofProblem, to: string | undefined): void {
    const f = this.host.file();
    if (!f || to === undefined || !this.stillThere(p)) return;
    const text = rt.plainText(f.t.runs);
    const word = text.slice(p.start, p.end);
    const same = this.problems().filter((q) => q.kind === p.kind && text.slice(q.start, q.end) === word && q.message === p.message);
    f.ed.fix(same.map((q) => ({ start: q.start, end: q.end, text: p.kind === 'spelling' ? matchCase(to, word) : to })), 'spell');
    this.host.flash(`${same.length} changed.`);
    this.pos = p.start + to.length;
    this.next();
  }

  // ---------------------------------------------------------------- thesaurus

  /** Review > Thesaurus (Shift+F7): words for the word at the caret (or selected), to put in its place. */
  async lookUp(near?: HTMLElement | null): Promise<void> {
    const f = this.host.file();
    if (!f) return;
    // the text being typed in (a table cell, a text box or a note too), not the document's own
    const ed = f.textEd;
    const text = ed.text;
    let a = ed.start, b = ed.end;
    if (a === b) {
      while (a > 0 && /[\p{L}'’-]/u.test(text[a - 1])) a--;
      while (b < text.length && /[\p{L}'’-]/u.test(text[b])) b++;
    } else {
      // a selection with a space at either end: the word is what is between, and that is what is replaced (the spaces stay)
      while (a < b && /\s/.test(text[a])) a++;
      while (b > a && /\s/.test(text[b - 1])) b--;
    }
    const word = text.slice(a, b).trim();
    if (!word || word.includes('\n')) { this.host.flash('Put the cursor in a word (or select one) to look it up.'); return; }
    // (the word is what goes to the thesaurus's server: never a selected sentence)
    if (/\s/.test(word) || word.length > 40) { this.host.flash('Select one word to look up: only that word is sent to the thesaurus.'); return; }
    if (!this.thesaurus) {
      this.thesaurus = new FloatBox('Thesaurus', () => {});
      this.thesaurus.el.classList.add('thesaurus');
      this.thesaurus.el.querySelector<HTMLElement>('.fb-pin')?.style.setProperty('display', 'none');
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
          if (this.host.file() !== f || f.textEd !== ed || ed.text.slice(a, b).trim() !== word) { this.host.flash('The text has changed: look the word up again.'); return; }
          ed.fix([{ start: a, end: b, text: w }], 'Thesaurus');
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
    const note = document.createElement('p');
    note.className = 'th-note';
    note.textContent = 'Words from Datamuse (datamuse.com); only the word looked up is sent.';
    box.body.append(note);
  }
}
