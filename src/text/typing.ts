// Chemistry help while typing: replacements (oC → °C, -> → →) and formatting (CH2Cl2 → CH₂Cl₂,
// 1H NMR → ¹H NMR, DMSO-d6 with an italic d) when a word is finished, each its own undo step
// so Ctrl+Z takes back just that. Both can be switched off, and the replacements changed, in
// Edit > Typing and Spelling.

import type { TextEditing } from './editing';
import {
  DEFAULT_AUTO_CHEM_RULES, DEFAULT_CHEM_CHECK_RULES, DEFAULT_REPLACEMENTS, WORD_ENDS,
  ISSUE_KINDS, formulaPart, nameFormats, replacementAt, typingFormats, type AutoChemRules, type ChemCheckRules, type FixEdit, type IssueKind,
} from './chemtext';
import { linkOfChar, typedLink, typedLinkLength } from '../links';
import { alkylWants, alkylPrefixes, dashFree, type AlkylLook } from '../chem/labels';
import { onWarningSwitches, setWarningSwitches, switchOn, warningPrefs, withSwitch } from '../warnings/control';
import type { WarningId } from '../warnings/types';
import { rNumberDigits, rNumberPrefs } from '../chem/r-numbers';

/** The text since the last space, tab or line break before `end`. */
function tokenBefore(text: string, end: number): { from: number; word: string } {
  let from = end;
  while (from > 0 && !/\s/.test(text[from - 1])) from--;
  return { from, word: text.slice(from, end) };
}

/** The same, but no more than LOOK_BACK characters of it (a long token with no spaces is not read whole on every word end), and none before `floor`. */
function shortTokenBefore(text: string, end: number, floor = 0): { from: number; word: string } {
  const from = Math.max(tokenBefore(text, end).from, end - LOOK_BACK, floor);
  return { from, word: text.slice(from, end) };
}

/** The start of a web address, a DOI or an e-mail link being typed. */
const LINK_START = /^(https?:|ftp:|www\.|doi:|mailto:)/i;

/** A word without the opening brackets and quotation marks in front of it, which are no part of an address: "(https://…". */
function unopened(t: { from: number; word: string }): { from: number; word: string } {
  const n = /^[([{<"'“‘«（［｛＜「『〈《]*/.exec(t.word)![0].length;
  return n ? { from: t.from + n, word: t.word.slice(n) } : t;
}

/**
 * Something being typed that will be a web address, a DOI or an e-mail address: left alone until
 * it is finished. A formula and an @ is a core and its shell (Fe3O4@SiO2), not an address, unless
 * what follows the @ reads as a domain. `whole`: the word with its opening brackets, which can be
 * the formula's own ((NH4)2SO4@C).
 */
function linkish(word: string, whole: string): boolean {
  if (LINK_START.test(word)) return true;
  if (!word.includes('@')) return false;
  const parts = whole.split('@');
  if (parts.slice(1).some((p) => /\.\p{L}/u.test(p))) return true;
  // (a point just typed: the end of a sentence after formulas or elements, else that of a domain's first part)
  if (word.endsWith('.') && !parts.every((p) => formulaPart(p, true))) return true;
  return !parts.some((p) => formulaPart(p));
}

/** A web address, DOI or e-mail address just finished becomes a link (its own undo step). */
function autoLink(ed: TextEditing, end: number, prefs: TypingPrefs): void {
  const { from, word } = unopened(tokenBefore(ed.text, end));
  const link = typedLink(word);
  if (!link || linkOfChar(ed.t.runs, from) !== undefined) return;
  const to = from + typedLinkLength(word);
  // (figures the chemistry formatting lowered before the word read as an address, Fe3O4@SiO2, go back on the line; one that starts as an address was never formatted, so what is lowered in it was lowered by hand)
  ed.linkRange(from, to, link, true, prefs.chemistry && !LINK_START.test(word));
}

export interface TypingPrefs {
  /** Format chemistry as words are finished (master switch). */
  chemistry: boolean;
  /** Per-rule toggles for auto-formatting chemistry as words are finished. */
  autoChemRules?: AutoChemRules;
  /** Replacements made as you type: [typed, replaced by]. */
  replacements: [string, string][];
  /** Underline misspelled words (red). */
  spelling: boolean;
  /** Underline chemistry formatting issues (blue). */
  chemCheck?: boolean;
  /** Per-rule toggles for chemistry formatting check (blue underline). */
  chemCheckRules?: ChemCheckRules;
  /** The person's own words for the spelling check. */
  dictionary: string[];
  /** Stereodescriptors in front of a name in italics as it is typed: (S)-proline. */
  stereoItalic: boolean;
  /** Compound numbers in bold as they are typed: (4), compound 4a. */
  boldNumbers: boolean;
  /** Web addresses, doi: and e-mail addresses become links as they are typed (Word's AutoFormat). */
  links: boolean;
  /** Links open with Ctrl+click (Word's way), or with a plain click outside the text being typed. */
  linkCtrlClick: boolean;
}

export const DEFAULT_TYPING: TypingPrefs = {
  chemistry: true,
  autoChemRules: { ...DEFAULT_AUTO_CHEM_RULES },
  replacements: DEFAULT_REPLACEMENTS.map(([a, b]) => [a, b]),
  spelling: true,
  chemCheck: true,
  chemCheckRules: { ...DEFAULT_CHEM_CHECK_RULES },
  dictionary: [],
  stereoItalic: true,
  boldNumbers: false,
  links: true,
  linkCtrlClick: true,
};

/** The current preferences (main.ts fills these in from the settings file). */
export const typingPrefs: TypingPrefs = {
  ...DEFAULT_TYPING,
  autoChemRules: { ...DEFAULT_AUTO_CHEM_RULES },
  chemCheckRules: { ...DEFAULT_CHEM_CHECK_RULES },
  replacements: [...DEFAULT_TYPING.replacements],
  dictionary: [],
};

/** After text is typed: if it ends a word, make that word's replacement and chemistry formatting. */
export function afterTyping(ed: TextEditing, typed: string, prefs: TypingPrefs = typingPrefs): void {
  if (typed.length !== 1 || !WORD_ENDS.includes(typed) || !ed.collapsed) return;
  let end = ed.focus - 1;
  // a web address or e-mail address being typed: no replacements or chemistry inside it, and
  // once a space or a line break ends it, it becomes a link
  const whole = tokenBefore(ed.text, /\s/.test(typed) ? end : ed.focus), token = unopened(whole);
  if (linkish(token.word, whole.word) || linkOfChar(ed.t.runs, token.from) !== undefined) {
    if (prefs.links && /\s/.test(typed)) autoLink(ed, end, prefs);
    return;
  }
  // (where the new word starts after a replacement: the deleted text Track Changes keeps before it isn't part of it)
  let floor = 0;
  if (prefs.replacements.length) {
    const r = replacementAt(ed.text, end, prefs.replacements);
    if (r) {
      // (with Track Changes on, the replaced text can stay as deleted text before the new, so the
      // word's end moves by how much the text grew, as in alkylWord)
      const before = ed.text.length;
      ed.fix([{ start: r[0], end, text: r[1] }], 'replace');
      end += ed.text.length - before;
      floor = end - r[1].length;
    }
  }
  if (prefs.chemistry) formatWord(ed, end, prefs);
  nameFormatWord(ed, prefs, end);
  // (the dash alkylWord puts in or takes out moves the word's end)
  end += alkylWord(ed, end, floor);
  rNumberWord(ed, end, floor);
}

/** Stereodescriptors in italics and compound numbers in bold, as the key at `end` ends a word (its own undo step, so Ctrl+Z straight after takes back just this). */
function nameFormatWord(ed: TextEditing, prefs: TypingPrefs, end: number): void {
  if (!prefs.stereoItalic && !prefs.boldNumbers) return;
  const from = Math.max(0, ed.text.lastIndexOf('\n', end - 1) + 1, end - 40);
  const edits = nameFormats(ed.text.slice(from, end + 1), end - from, { stereo: prefs.stereoItalic, numbers: prefs.boldNumbers });
  if (edits.length) ed.fix(edits.map((e) => ({ ...e, start: e.start + from, end: e.end + from })), 'format');
}

/**
 * The word ending at `end` with the alkyl prefix style of Settings ▸ Preferences: the n, i, s
 * or t of nBuLi, KOtBu or iPr2NEt in italics (or raised in italics), and a dash put in or taken
 * out (its own undo step). Gives how far that moved the word's end.
 */
function alkylWord(ed: TextEditing, end: number, floor = 0): number {
  if (!alkylWants()) return 0;
  const { from, word } = shortTokenBefore(ed.text, end, floor);
  const looks = ed.looksBetween(from, end);
  const edits = alkylEdits(word, (i) => !!looks[i]?.italic, undefined, (i) => looks[i]?.pos === 'sup').map((e) => ({ ...e, start: e.start + from, end: e.end + from }));
  const before = ed.text.length;
  if (edits.length) ed.fix(edits, 'format');
  // how far the word's end moved (a dash put in or taken out)
  return ed.text.length - before;
}

/**
 * The word ending at `end` with its R groups' numbers raised (R1 → R¹, CO2R1 → CO2R¹), when
 * Settings ▸ Drawing asks for that in ordinary text too (its own undo step).
 */
function rNumberWord(ed: TextEditing, end: number, floor = 0): void {
  if (!rNumberPrefs.superscriptR || !rNumberPrefs.plainText) return;
  const { from, word } = shortTokenBefore(ed.text, end, floor);
  const looks = ed.looksBetween(from, end);
  const edits = rNumberDigits(word, true).filter((i) => (looks[i]?.pos ?? 'base') === 'base').map((i) => ({ start: from + i, end: from + i + 1, pos: 'sup' as const }));
  if (edits.length) ed.fix(edits, 'format');
}

/**
 * The changes that give `text` an alkyl look (the one in Settings ▸ Preferences unless given);
 * `italicAt(i)` tells whether character i is italic now. None for the look "as typed".
 */
export function alkylEdits(text: string, italicAt: (i: number) => boolean, look?: AlkylLook, /** Whether character i is raised now. */ supAt: (i: number) => boolean = () => false): FixEdit[] {
  const want = alkylWants(look);
  const out: FixEdit[] = [];
  if (!want) return out;
  for (const f of alkylPrefixes(text)) {
    if (want.italic !== italicAt(f.at)) out.push({ start: f.at, end: f.at + 1, italic: want.italic });
    // raised (ᵗBu), or brought back down from an earlier look
    if (want.sup !== supAt(f.at)) out.push({ start: f.at, end: f.at + 1, pos: want.sup ? 'sup' : 'base' });
    if (want.dash === f.dash || !dashFree(text, f.at)) continue;
    // the letter after the prefix is replaced along with the dash, so the dash takes its (upright) look
    const next = f.at + 1 + (f.dash ? 1 : 0);
    out.push({ start: f.at + 1, end: next + 1, text: (want.dash ? '-' : '') + text[next] });
  }
  return out;
}

/** Words left as written (Leave as Written, Ignore) while the program is open, in lower case: one set for Document, captions and SI Project text, so typing and every check agree. */
export const leftAsWritten = new Set<string>();
const leftListeners = new Set<() => void>();
/** Be told when a word is left as written (an open Warnings list, which has it no longer). */
export function onLeftAsWritten(f: () => void): void { leftListeners.add(f); }
/** Leave a word as written from now on, while the program is open. */
export function leaveAsWritten(word: string): void {
  leftAsWritten.add(word.toLowerCase());
  for (const f of leftListeners) f();
}

/** How far back the chemistry rules look for the word just finished: they need it and the word before. */
const LOOK_BACK = 300;

/**
 * Format the word ending at `end`, looking only at its paragraph (at most LOOK_BACK characters
 * of it), so a long document isn't searched on every space.
 */
function formatWord(ed: TextEditing, end: number, prefs: TypingPrefs): void {
  const text = ed.text;
  let from = text.lastIndexOf('\n', end - 1) + 1;
  if (end - from > LOOK_BACK) {
    // start after a space, never in the middle of a word
    const cut = text.slice(end - LOOK_BACK, end).search(/\s/);
    // (no space in all that stretch, a long token: only its last LOOK_BACK characters)
    from = cut >= 0 ? end - LOOK_BACK + cut + 1 : end - LOOK_BACK;
  }
  const looks = ed.looksBetween(from, end + 1);
  // (words the person chose to leave as written, in the dictionary or Leave as Written, stay as they are)
  const leave = new Set([...leftAsWritten, ...prefs.dictionary.map((w) => w.toLowerCase())]);
  // deleted text Track Changes keeps (such as the word a replacement took the place of) is read
  // as not there, so mgso4 replaced by MgSO4 reads as MgSO4, not as one token mgso4MgSO4
  const del = deletedBetween(ed, from, end + 1);
  const keep: number[] = [];
  for (let i = from; i < Math.min(end + 1, text.length); i++) if (!del.has(i)) keep.push(i);
  const read = keep.map((i) => text[i]).join('');
  const readEnd = keep.filter((i) => i < end).length;
  const at = (i: number): number => keep[i] ?? end;
  const edits = typingFormats(read, readEnd, (i) => looks[at(i) - from] ?? { pos: 'base', italic: false }, leave, prefs.autoChemRules);
  if (edits.length) ed.fix(edits.map((e) => ({ ...e, start: at(e.start), end: e.end > e.start ? at(e.end - 1) + 1 : at(e.start) })), 'format');
}

/** The positions from..to-1 of `ed`'s text that are deleted text kept by Track Changes. */
function deletedBetween(ed: TextEditing, from: number, to: number): Set<number> {
  const out = new Set<number>();
  let at = 0;
  for (const r of ed.t.runs) {
    const n = r.text.length;
    if (r.rev?.startsWith('del') && at + n > from && at < to) for (let i = Math.max(at, from); i < Math.min(at + n, to); i++) out.add(i);
    at += n;
    if (at >= to) break;
  }
  return out;
}

/**
 * A word finished without a word-ending key (Tab on to the next table cell, or the text box
 * closed): make its replacement and chemistry formatting as if a space had been typed.
 */
export function finishWord(ed: TextEditing, prefs: TypingPrefs = typingPrefs): void {
  if (!ed.collapsed || ed.composing !== null) return;
  const text = ed.text;
  let end = ed.focus;
  // only at the end of a word, not in the middle of one or after a space
  if (end === 0 || /\s/.test(text[end - 1]) || (end < text.length && !/\s/.test(text[end]) && !WORD_ENDS.includes(text[end]))) return;
  const whole = tokenBefore(text, end), token = unopened(whole);
  if (linkish(token.word, whole.word) || linkOfChar(ed.t.runs, token.from) !== undefined) {
    if (prefs.links) autoLink(ed, end, prefs);
    return;
  }
  let floor = 0;
  if (prefs.replacements.length) {
    const r = replacementAt(text, end, prefs.replacements);
    if (r) {
      const before = ed.text.length;
      ed.fix([{ start: r[0], end, text: r[1] }], 'replace');
      end += ed.text.length - before;
      floor = end - r[1].length;
    }
  }
  if (prefs.chemistry) formatWord(ed, end, prefs);
  // (a closing bracket ends the word as the key that ended it would: "(4)")
  const text2 = ed.text;
  nameFormatWord(ed, prefs, text2[end - 1] === ')' ? end - 1 : end);
  end += alkylWord(ed, end, floor);
  rNumberWord(ed, end, floor);
}

/** A box, cell or caption closed: finishWord for the word at the caret if it was typed (or pasted) there, not one that was there when it was opened. */
export function finishTyped(ed: TextEditing): void {
  const end = ed.focus;
  if (ed.typedTo > tokenBefore(ed.text, end).from && ed.typedTo <= end) finishWord(ed);
}

const listeners = new Set<() => void>();

/** Be told when the preferences change (to save them, or redraw underlines). */
export function onTypingPrefs(f: () => void): () => void {
  listeners.add(f);
  return () => listeners.delete(f);
}

/** Change the preferences. */
export function setTypingPrefs(p: Partial<TypingPrefs>): void {
  Object.assign(typingPrefs, p);
  if ('spelling' in p || 'chemCheck' in p || 'chemCheckRules' in p) toSwitches();
  for (const f of listeners) f();
}

// ---------------------------------------------------------------- the same choices in Settings ▸ Warnings

// What is underlined as it is typed and what the Warnings list has are one choice: Check Spelling and the chemistry
// formatting rules here are the List boxes of the same types in Settings ▸ Warnings. Whichever is changed, the other follows.

/** Which type of warning each chemistry formatting check gives. */
export const FORMAT_TYPE: Record<IssueKind, WarningId> = { formula: 'text.formula', solvent: 'text.solvent', nucleus: 'text.nucleus', unit: 'text.unit-space', range: 'text.number-range' };
const ruleOn = (k: IssueKind): boolean => typingPrefs.chemCheck !== false && typingPrefs.chemCheckRules?.[k] !== false;

function toSwitches(): void {
  let next = warningPrefs.switches;
  // (one turned off or on here goes out of a review, or back in it, too, as Spelling & Grammar always followed it)
  const put = (id: WarningId, on: boolean) => { if (switchOn(id, 'list') !== on) next = withSwitch(next, id, { list: on, review: on }); };
  put('text.misspelled', typingPrefs.spelling);
  for (const k of ISSUE_KINDS) put(FORMAT_TYPE[k], ruleOn(k));
  if (JSON.stringify(next) !== JSON.stringify(warningPrefs.switches)) setWarningSwitches(next);
}

onWarningSwitches(() => {
  const spelling = switchOn('text.misspelled', 'list'), on = (k: IssueKind) => switchOn(FORMAT_TYPE[k], 'list');
  if (spelling === typingPrefs.spelling && ISSUE_KINDS.every((k) => on(k) === ruleOn(k))) return;
  const some = ISSUE_KINDS.some(on);
  // (all of them off: which were on is kept for when the check is turned on again)
  Object.assign(typingPrefs, { spelling, chemCheck: some, ...(some ? { chemCheckRules: Object.fromEntries(ISSUE_KINDS.map((k) => [k, on(k)])) } : {}) });
  for (const f of listeners) f();
});
