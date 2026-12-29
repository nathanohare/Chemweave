// The Assistant (review item 35): the person's own AI model, asked about what is on the page.
// Off until they turn it on. Before anything goes, the "Will send" list names each thing a
// request would carry (the selected structure as SMILES, the scheme, the selected text, the
// question), and any of them can be left out; nothing else (files, other tabs, file names, the
// key) is ever sent. Each request is kept in a log that can be cleared: on this computer in the
// desktop app, and only until the tab closes in a browser (see requestLogPlace). Under
// Local only (link.ts) nothing goes to any address but this computer's own.
//
// What the model may do is propose, never change: a structure (drawn new, or in place of the
// selection), findings on a scheme, or text (written new, or in place of the selection). Each
// proposal is checked here (structures again with RDKit by the app) and the person accepts or
// rejects it; an accepted one is one undoable step.

import { cutAt } from '../feedback';
import { isTauri } from '@tauri-apps/api/core';
import type { AiQuestion, AiImage } from './link';
import { afterSmiles, closedSmiles, cxSmiles, cxLeftOutNote } from '../chem/reaction-io';
import { pushAll } from '../io/min-max';
import { queryNoteText, type QueryCounts } from '../io/chem-formats';

/** One thing a request would carry, shown in the "Will send" list (the person can switch it off). */
export interface SendItem {
  id: 'selection' | 'scheme' | 'drawing' | 'text' | 'document' | 'sheet' | 'picture';
  /** What the list shows: "the selected structure as SMILES". */
  label: string;
  /** What goes, as text. */
  text: string;
  on: boolean;
  image?: AiImage;
}

/** The most text one item carries: selected text, or a whole document (about 15,000 words). */
export const TEXT_CAP = { selection: 20_000, document: 100_000 } as const;

/** Text to send, cut at `max` characters, and how the "Will send" list names it then. */
export function cappedText(label: string, text: string, max: number): { label: string; text: string } {
  if (text.length <= max) return { label, text };
  return { label: `${label} (the first ${max.toLocaleString('en-US')} characters)`, text: cutAt(text, max) };
}

export type Finding = { level: 'ok' | 'note' | 'warn'; text: string; step?: number };

export type AssistantAction =
  /** A structure: drawn as a new one, or in place of the selected one. */
  | { type: 'structure'; smiles: string; name?: string; replace: boolean }
  /** Findings from checking a scheme or a structure. */
  | { type: 'check'; findings: Finding[] }
  /** Text: in place of the selected text, or added after it. */
  | { type: 'text'; text: string; replace: boolean };

export type AssistantMode = 'drawing' | 'slides' | 'design' | 'sheet' | 'document' | 'si';

/**
 * Where an accepted proposal lands: on the drawing (a Canvas, a slide or a Design page), in the
 * Document's text, or only on the clipboard (a Spreadsheet, and an SI Project, whose drawing is
 * out of sight: nothing is ever written into it from here).
 */
export function proposalTarget(mode: AssistantMode): 'drawing' | 'document' | 'copy' {
  return mode === 'document' ? 'document' : mode === 'sheet' || mode === 'si' ? 'copy' : 'drawing';
}

/** Whether the page in this mode is a drawing the Assistant may read (an SI Project's is out of sight, so it is never sent). */
export function readsDrawing(mode: AssistantMode): boolean {
  return mode === 'drawing' || mode === 'slides' || mode === 'design';
}

/** What the model is told about itself and how to answer. */
export function systemPrompt(mode: AssistantMode): string {
  return [
    'You are the assistant inside Chemweave, a chemical drawing program used by synthetic organic chemists.',
    `The person is working in ${mode === 'drawing' ? 'a Canvas (a chemical drawing)' : mode === 'document' ? 'a Document (like Word)' : mode === 'slides' ? 'a Presentation' : mode === 'sheet' ? 'a Spreadsheet' : mode === 'si' ? 'an SI Project (Supporting Information)' : 'a Design page'}.`,
    'You see only what is listed under CONTEXT; you cannot see anything else on their computer.',
    'Answer briefly and precisely, as an experienced chemist would. Use IUPAC names and conventions; say so when you are unsure.',
    'You cannot change the document yourself. To propose a change, end your answer with one fenced block of JSON, ```json … ```, holding {"actions": [ … ]}, where each action is one of:',
    '  {"type": "structure", "smiles": "<valid SMILES with stereo>", "name": "<name>", "replace": true|false}  (replace: in place of the selected structure; false: drawn as a new one)',
    '  {"type": "check", "findings": [{"level": "ok"|"note"|"warn", "text": "<one sentence>", "step": <step number, if about one>}]}  (for checking a scheme or a structure)',
    '  {"type": "text", "text": "<the text>", "replace": true|false}  (replace: in place of the selected text; false: added after it)',
    'Propose an action only when the person asks for a change, a drawing, a check or writing. Give SMILES that RDKit can read, with the stereochemistry the person drew kept.',
    'For an experimental write-up, follow common journal style (ACS): reagent amounts in mmol and equivalents, yields, and characterization placeholders such as [1H NMR] where data is not given. Never invent data.',
  ].join('\n');
}

/** The question as sent: the switched-on context items, then the person's words. */
export function buildQuestion(items: readonly SendItem[], question: string, mode: AssistantMode): AiQuestion {
  const on = items.filter((i) => i.on);
  const context = on.filter((i) => i.text).map((i) => `## ${i.label}\n${i.text}`).join('\n\n');
  const images = on.filter((i) => i.image).map((i) => i.image!);
  return {
    system: systemPrompt(mode),
    text: `${context ? `CONTEXT\n\n${context}\n\n` : 'CONTEXT: none\n\n'}QUESTION\n${question.trim()}`,
    ...(images.length ? { images } : {}),
    maxTokens: 4096,
  };
}

/** "the selected structure as SMILES, your question", for the log and the list. */
export function sendSummary(items: readonly SendItem[]): string {
  return [...items.filter((i) => i.on).map((i) => i.label), 'your question'].join(', ');
}

const SMILES_CHARS = /^[A-Za-z0-9@+\-[\]()=#$%/\\.:*~]+$/;
/** The characters a CXSMILES writes between its bars (atom labels, stereo groups, coordinates, S-groups:
 *  ChemAxon's "ChemAxon Extended SMILES and SMARTS - CXSMILES and CXSMARTS"); no <, >, quotes or `. */
const CX_EXTRAS = /^[A-Za-z0-9_$^:,.;()&*+\-/ [\]{}=#@%~]*$/;

/**
 * The actions in a parsed block, when it is a proposal: {"actions": [ … ]}, or a bare list in which
 * every item is an object with a "type"; either way at least one item is a whole action (actionsIn),
 * or the "actions" list is empty (it proposes nothing, and is no answer either). Any other JSON (a
 * table, a count, a list of reagents or of samples with a type each) is an answer, not a proposal,
 * and stays in the words.
 */
function proposalIn(v: unknown): { actions: AssistantAction[]; left: string[] } | null {
  const bare = Array.isArray(v);
  const list: unknown = bare ? v : v && typeof v === 'object' ? (v as { actions?: unknown }).actions : undefined;
  if (!Array.isArray(list)) return null;
  if (!list.length) return bare ? null : { actions: [], left: [] };
  if (bare && !list.every((x) => x && typeof x === 'object' && typeof (x as { type?: unknown }).type === 'string')) return null;
  const left: string[] = [], actions = actionsIn(list, left);
  // (with nothing usable it is a proposal still when a structure's SMILES only has other text after it; anything
  // else, and any bare list, may be an example the answer shows: it stays in the words)
  const meant = !bare && list.some((x) => x?.type === 'structure' && typeof x.smiles === 'string' && !!textAfter(x.smiles));
  return actions.length || (left.length && meant) ? { actions, left } : null;
}

/** The last fenced block that holds a proposal (one with a usable action, if any has), where it is in the text, and its actions. */
function findProposal(text: string): { start: number; end: number; actions: AssistantAction[]; left: string[] } | null {
  // Every ``` in the answer (the last 80). A block opens with ``` and a tag (none, json, json5 or
  // jsonc, any case) up to a line end; it closes at the nearest later ``` after which what it holds
  // reads as a proposal. A ``` inside a JSON string (a code block in a text action) is therefore
  // stepped over rather than taken for the end.
  const marks = [...text.matchAll(/```/g)].map((m) => m.index!).slice(-80);
  let unusable: ReturnType<typeof findProposal> = null;
  for (let i = marks.length - 1; i >= 0; i--) {
    const open = /^([^\n`]*)\r?\n/.exec(text.slice(marks[i] + 3, marks[i] + 3 + 40));
    if (!open) continue;
    const lang = open[1].trim().toLowerCase();
    if (lang && lang !== 'json' && lang !== 'json5' && lang !== 'jsonc') continue;
    const from = marks[i] + 3 + open[0].length;
    for (let j = i + 1; j < marks.length; j++) {
      if (marks[j] < from) continue;
      let v: unknown;
      try { v = JSON.parse(text.slice(from, marks[j])); } catch { continue; }
      const got = proposalIn(v);
      if (!got) continue;
      const block = { start: marks[i], end: marks[j] + 3, ...got };
      if (got.actions.length || !got.left.length) return block;
      unusable ??= block;
      break;
    }
  }
  return unusable;
}

/** The answer's words, and the actions it proposes (anything that isn't a well-formed action is left out, and the words say so). */
export function parseAnswer(text: string): { prose: string; actions: AssistantAction[] } {
  // an answer may show a SMILES, a scheme or other JSON in blocks of its own: only a block holding
  // an actions list is the proposal, and only it is taken out of the words
  const found = findProposal(text);
  if (!found) return { prose: text.trim(), actions: [] };
  const prose = (text.slice(0, found.start) + text.slice(found.end)).trim();
  return { prose: [prose, ...found.left].filter(Boolean).join('\n\n'), actions: found.actions };
}

/** What stands after a SMILES, or after a CXSMILES's |…| ("CCO |&1:0| ethanol"). */
const textAfter = (smiles: string): string => afterSmiles(smiles) || (/^\S+\s+\|[^|]*\|\s*(\S[\s\S]*)$/.exec(smiles.trim())?.[1] ?? '');

/** The most structures left out that are named. */
const MOST_LEFT = 3;
/** Why proposed structures are not among the actions, in one paragraph for each reason. */
function structuresLeftOut(smiles: readonly string[]): string[] {
  const said = (all: string[], one: string, more: string): string[] => {
    if (!all.length) return [];
    const named = all.slice(0, MOST_LEFT).map((t) => cutAt(t, 80)).join('; ') + (all.length > MOST_LEFT ? ` and ${all.length - MOST_LEFT} more` : '');
    return [`${all.length === 1 ? `A proposed structure was left out: ${one}` : `${all.length} proposed structures were left out: ${more}`} (${named}).`];
  };
  const after = smiles.map(textAfter).filter(Boolean), empty = smiles.filter((s) => !s.trim()).length;
  return [
    ...said(after, 'its SMILES has a space in it, with other text after it', 'their SMILES have a space in them, with other text after it'),
    ...said(smiles.filter((s) => s.trim() && !textAfter(s)), "it isn't written as a SMILES this app can use", "they aren't written as a SMILES this app can use"),
    ...(empty ? [empty === 1 ? 'A proposed structure was left out: it has no SMILES.' : `${empty} proposed structures were left out: they have no SMILES.`] : []),
  ];
}

/** The most actions taken from one answer, and the most findings of one check. */
const MOST_ACTIONS = 10, MOST_FINDINGS = 30;

/** The whole actions in a list, in order; `left`: what is said of those left out, as they aren't well formed or are too many. */
function actionsIn(list: unknown[], left: string[]): AssistantAction[] {
  const actions: AssistantAction[] = [], structures: string[] = [];
  let odd = 0, blank = 0, past = 0;
  for (const a of list.slice(0, MOST_ACTIONS)) {
    const r = (a && typeof a === 'object' ? a : {}) as Record<string, unknown>;
    if (r.type === 'structure' && typeof r.smiles === 'string') {
      const smiles = closedSmiles(r.smiles);
      // (a CXSMILES, with its extras between bars after a space, as "C[C@H](N)C(=O)O |&1:1|", is a SMILES too,
      // when its extras are written in the characters CXSMILES uses: never markup or quotes)
      // (a dative bond, N->[Cu] or [Cu]<-N, is a bond RDKit reads, so its arrow is no markup)
      const plain = SMILES_CHARS.test(smiles.replace(/->|<-/g, '-'));
      const cx = plain ? null : cxSmiles(smiles);
      if (!smiles || smiles.length > 2000 || !(plain || (cx && CX_EXTRAS.test(cx.extras)))) {
        structures.push(smiles);
        continue;
      }
      actions.push({ type: 'structure', smiles, ...(typeof r.name === 'string' && r.name.trim() ? { name: cutAt(r.name.trim(), 300) } : {}), replace: r.replace === true });
    } else if (r.type === 'check' && Array.isArray(r.findings)) {
      const findings: Finding[] = [];
      let empty = 0;
      let over = 0;
      for (const f of r.findings) {
        const o = (f && typeof f === 'object' ? f : {}) as Record<string, unknown>;
        if (typeof o.text !== 'string' || !o.text.trim()) { empty++; continue; }
        if (findings.length >= MOST_FINDINGS) { over++; continue; }
        const level = o.level === 'ok' || o.level === 'warn' ? o.level : 'note';
        const step = typeof o.step === 'number' && Number.isInteger(o.step) && o.step > 0 ? o.step : undefined;
        findings.push({ level, text: cutAt(o.text.trim(), 600), ...(step ? { step } : {}) });
      }
      if (findings.length) { actions.push({ type: 'check', findings }); blank += empty; past += over; }
      else if (empty) odd++;
    } else if (r.type === 'text' && typeof r.text === 'string' && r.text.trim()) {
      actions.push({ type: 'text', text: cutAt(r.text.trim(), 20000), replace: r.replace === true });
    } else if (r.type === 'structure') structures.push('');
    else if (r.type === 'text' || r.type === 'check') odd++; // (of another kind, it is no proposal this app knows)
  }
  pushAll(left, structuresLeftOut(structures));
  if (odd) left.push(odd === 1 ? 'One other proposed change was left out: it was not complete.' : `${odd} other proposed changes were left out: they were not complete.`);
  if (blank) left.push(blank === 1 ? 'One finding of the check was left out: it has no text.' : `${blank} findings of the check were left out: they have no text.`);
  if (past) left.push(`Only the first ${MOST_FINDINGS} findings of a check are shown; ${past === 1 ? 'one more was' : `${past} more were`} left out. Ask for the rest in another question.`);
  const more = list.length - MOST_ACTIONS;
  if (more > 0) left.push(`Only the first ${MOST_ACTIONS} proposed changes are shown; ${more === 1 ? 'one more was' : `${more} more were`} left out. Ask for the rest in another question.`);
  return actions;
}

// --- the request log ---------------------------------------------------------------------------

/** One request, as kept in the log on this computer. */
export interface LogEntry {
  /** When it went (ms since 1970). */
  time: number;
  /** The service and model, and whether it is on this computer. */
  service: string;
  local: boolean;
  /** What went, as the "Will send" list named it. */
  sent: string;
  /** The question, and everything sent with it as text (cut at 8000 characters). */
  text: string;
  /** How many pictures went. */
  images: number;
}

const LOG_KEY = 'ci.ai-log';
const LOG_MAX = 200;

/**
 * Where the log is kept. The desktop app keeps it on this computer. In a browser it lasts only
 * until the tab closes: localStorage there is shared by every page on the same site (other
 * projects under nathanohare.github.io could read the questions and structures sent).
 */
const inBrowser = () => !isTauri();
export const requestLogPlace = (): string => (inBrowser() ? 'in this browser tab until it is closed' : 'on this computer');

function storage(): Storage | null {
  try {
    if (!inBrowser()) return localStorage;
    // a log kept by an earlier version where other pages could read it is not kept
    try { localStorage.removeItem(LOG_KEY); } catch { /* none */ }
    return sessionStorage;
  } catch {
    return null;
  }
}

export function requestLog(): LogEntry[] {
  try {
    const v = JSON.parse(storage()?.getItem(LOG_KEY) ?? '[]');
    return Array.isArray(v) ? v.filter((e) => e && typeof e.time === 'number' && typeof e.text === 'string') : [];
  } catch {
    return [];
  }
}

/** Keep a request in the log (newest first, the oldest dropped past 200). */
export function logRequest(e: LogEntry): void {
  const st = storage();
  if (!st) return;
  const list = [{ ...e, text: cutAt(e.text, 8000) }, ...requestLog()].slice(0, LOG_MAX);
  try { st.setItem(LOG_KEY, JSON.stringify(list)); } catch { /* full: not kept */ }
}

export function clearRequestLog(): void {
  try { storage()?.removeItem(LOG_KEY); } catch { /* nothing kept */ }
}

/**
 * What a proposed structure has that the drawing leaves out, as sentences to add after "Drew the
 * structure.", as pasting one says: its CXSMILES's polymer brackets and other S-groups, link nodes ...,
 * and (`query`, counted as it was drawn) atom lists and any-bonds drawn as something plainer. Empty
 * when nothing is left out.
 */
export function proposalLeftOut(smiles: string, query: QueryCounts = {}): string {
  return [cxLeftOutNote(smiles), queryNoteText(query)].filter(Boolean).map((n) => ' ' + n).join('');
}

/**
 * What accepting a proposed structure's CXSMILES would leave out of the drawing, for its card before
 * Accept; empty when nothing, and where Accept copies the SMILES as it is (proposalTarget) rather than drawing it.
 */
export function proposalWillLeaveOut(smiles: string, mode: AssistantMode): string {
  if (proposalTarget(mode) !== 'drawing') return '';
  return cxLeftOutNote(smiles, true);
}
