// The live link (Edit ▸ Settings ▸ AI and Online ▸ Live Link, desktop app only): AI assistants on this computer,
// through the command line's MCP server (`chemweave mcp`, src/cli/live.ts), read the open tabs and
// add to the one in front (an SI Project in front: its fields, NMR reports and flags, src/si/live-si.ts). Off until the person turns it on; then the first time each assistant
// connects, Chemweave asks (Allow This Time, Always Allow, Don't Allow; one question at a time) and
// answers that request at once, without carrying it out, that it is waiting for approval; once
// allowed, the requests sent after that work. Each change is one step of
// Undo, selected on the canvas, with a message saying which assistant made it.
//
// The app (src-tauri/src/live.rs) listens on this computer only and hands each request here as a
// "live-request" event; handleCall() answers it, so everything the link can do is decided in this
// file and in the host main.ts gives it.

import { invoke, isTauri } from '@tauri-apps/api/core';
import type { SiChange, SiReadWhat } from '../si/live-si';

/** What is kept in settings: whether the link is on, and the assistants always allowed. */
export interface LivePrefs {
  on: boolean;
  /** Names of assistants allowed without asking (Always Allow). */
  allowed: string[];
}

export const DEFAULT_LIVE: LivePrefs = { on: false, allowed: [] };

export function parseLivePrefs(v: unknown): LivePrefs {
  const r = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  const allowed = Array.isArray(r.allowed) ? [...new Set(r.allowed.filter((a): a is string => typeof a === 'string' && !!a.trim()).map((a) => a.trim()))] : [];
  return { on: r.on === true, allowed };
}

/** One open tab, as the assistant is told of it. */
export interface LiveTab {
  /** Its place in the tab row, from 1. */
  index: number;
  name: string;
  /** Canvas, Presentation, Spreadsheet, Document, Design or SI Project. */
  kind: string;
  /** The tab you are looking at: the only one the assistant can change. */
  front: boolean;
  unsaved: boolean;
  /** It can be read: its drawing (a Canvas tab, or the slide or page showing in front), or an SI Project. */
  readable: boolean;
  /** The tool that reads it (app_read_drawing, or app_read_si for an SI Project); absent when it can't be read. */
  readWith?: string;
}

/** A tab's drawing, read. */
export interface LiveDrawing {
  name: string;
  kind: string;
  front: boolean;
  /** The drawing as CDXML (the MCP server reads it with its own reader). */
  cdxml: string;
  /** The front tab only: the selected structures as SMILES. */
  selected: string[];
  /** What the SMILES can't say of the selected structures (structuresSmiles). */
  selectedNote?: string;
}

/**
 * The open tab with a name (else the same name without the spaces round it, or in other letter
 * cases); of several, the one in front (`front`), else the first. No name at all: the one in front.
 */
export function tabNamed<T extends { name: string }>(name: string, tabs: readonly T[], front: T | undefined): T | undefined {
  const pick = (is: (t: T) => boolean) => (front && is(front) ? front : tabs.find(is));
  const want = name.trim();
  if (!want) return front;
  return pick((t) => t.name === name) ?? pick((t) => t.name.trim() === want) ?? pick((t) => t.name.trim().toLowerCase() === want.toLowerCase());
}

/**
 * Why a change to an SI Project can't go to the tab asked for (`which`: its name or place, as in
 * app_list_tabs; absent for the one in front), or null when that tab is the SI Project in front:
 * an assistant changes only what the person is looking at.
 */
export function siTabProblem(which: unknown, tabs: LiveTab[]): string | null {
  const front = tabs.find((t) => t.front);
  const named = typeof which === 'number' ? tabs.find((t) => t.index === which)
    : typeof which === 'string' ? tabNamed(which, tabs, front)
    : front;
  if (!named) return `No tab ${typeof which === 'number' ? `number ${which}` : `named "${String(which)}"`} is open. Open tabs: ${tabs.map((t) => `${t.index}. ${t.name}`).join('; ')}.`;
  if (named.kind !== 'SI Project') return `${named === front ? 'The tab in front' : 'The tab'}, "${named.name}", is a ${named.kind}, not an SI Project${named === front ? ': ask the person to bring the SI Project to the front' : ''}. Nothing was saved.`;
  if (!named.front) return `"${named.name}" is not the tab in front: an SI project is changed only while the person can see it. Ask them to bring it to the front. Nothing was saved.`;
  return null;
}

/** What the window is doing now, as far as an assistant's change must wait for it (main.ts fills it in). */
export interface LiveWindowState {
  /** A slide show, or Presenter View, is running. */
  show: boolean;
  /** A window (dialog) is open. */
  windowOpen: boolean;
  /** A structure is being drawn for a cell, a figure or the Knowledge Base: the drawing area holds that structure, not the tab's own drawing. */
  structureBeingDrawn: boolean;
  /** Slide Master (or another master) is showing. */
  masterView: boolean;
  /** Which of the slides' views shows ('normal' for anything else). */
  slideView: 'normal' | 'outline' | 'sorter' | 'notes';
  /** The person is dragging or typing in the drawing (a caption, a shape's text or an atom label). */
  editing: boolean;
  /** The drawing doesn't take keys now (something else has them). */
  paused: boolean;
}

// (Outline View is not here: the slide stays editable beside the outline, so a change can go onto it)
const SLIDE_VIEW_NAMES = { sorter: 'Slide Sorter', notes: 'Notes Page' } as const;

/**
 * Why nothing can be added to a document or a drawing now, whatever it is (a slide show, a window
 * open, a structure being drawn over the page), or null. A change then would join the person's
 * own step of Undo, land under a window, or go into the structure being drawn, not the tab.
 */
export function windowBusy(s: Pick<LiveWindowState, 'show' | 'windowOpen' | 'structureBeingDrawn'>): string | null {
  if (s.show) return 'A slide show is running in Chemweave. Try again when it has ended.';
  if (s.windowOpen) return 'Chemweave has a window open (the person may be answering a question or changing settings). Try again in a moment.';
  if (s.structureBeingDrawn) return 'The person is drawing a structure in Chemweave (for a cell, a figure or the Knowledge Base). Try again when they have finished it.';
  return null;
}

/** Why nothing can be added to the drawing, slide or Design page in front now, or null (windowBusy(), and the drawing itself). */
export function drawingBusy(s: LiveWindowState): string | null {
  const why = windowBusy(s);
  if (why) return why;
  if (s.masterView) return 'Chemweave is showing the Slide Master, not a slide: a change would go onto the layouts. Ask the person to choose Close Master View, then try again.';
  if (s.slideView === 'sorter' || s.slideView === 'notes') return `Chemweave is showing slides in ${SLIDE_VIEW_NAMES[s.slideView]}, not one slide to draw on. Ask the person to switch to Normal view, then try again.`;
  if (s.editing) return 'The person is in the middle of an edit in Chemweave (dragging or typing). Try again in a moment.';
  if (s.paused) return 'The drawing in front is not taking changes now (the keys are with another part of the window). Try again in a moment.';
  return null;
}

/**
 * Why nothing can be added to the tab in front now, or null. The kind of tab comes first: a
 * Document, Spreadsheet or SI tab in front always has the drawing paused, and "not taking
 * changes" would then hide the real reason (drawings go only on a Canvas, a slide or a Design page).
 */
export function frontProblem(tab: { name: string; kind: string; drawable: boolean }, s: LiveWindowState): string | null {
  if (!tab.drawable) return `The tab in front, "${tab.name}", is a ${tab.kind}: drawings can be added only to a Canvas, a slide or a Design page. Ask the person to bring one to the front.`;
  return drawingBusy(s);
}

/**
 * The settings after the Live Link window is saved. `shown` is the assistants the window listed
 * (a checkbox each, in this order), `checked` which of those were left checked, and `now` the
 * settings as they are now: an assistant allowed while the window was open (Always Allow on its
 * question) has no checkbox and is kept; only one the window showed and the person unchecked goes.
 */
export function prefsFromWindow(now: LivePrefs, shown: string[], checked: boolean[], on: boolean): LivePrefs {
  const unchecked = new Set(shown.filter((_, i) => !checked[i]));
  return { on, allowed: now.allowed.filter((who) => !unchecked.has(who)) };
}

/** The settings once the link has been asked to start: when it couldn't, it is left off, not kept as on in the settings. */
export function prefsAfterStart(p: LivePrefs, problem: string | null): LivePrefs {
  return problem && p.on ? { ...p, on: false } : p;
}

/** What main.ts does for the link. Each may throw an Error whose message is told to the assistant. */
export interface LiveHost {
  prefs(): LivePrefs;
  savePrefs(p: LivePrefs): void;
  tabs(): LiveTab[];
  /** `tab`: a tab's name or its place (from 1); null for the front tab. */
  read(tab: string | number | null): Promise<LiveDrawing>;
  /**
   * Add a drawing (CDXML) to the front tab, in place of the selected structures when `replace`.
   * `notes`: what the file it was read from left out (atoms with no coordinates), said with the
   * change in the window too. What happened.
   */
  insert(cdxml: string, replace: boolean, who: string, notes?: string[]): Promise<string>;
  /** Add text to the front tab (a text box on a drawing, or after the selection in a document). */
  text(text: string, who: string): Promise<string>;
  /** An open SI Project (`tab` as for read; null: the one in front, or the only one open), or one compound or section of it (src/si/live-si.ts). */
  siRead(tab: string | number | null, what: SiReadWhat): Promise<Record<string, unknown>>;
  /** A change to the SI Project in front, as one step of Undo: what was done. `args` as the request gave them, checked there. */
  siChange(op: SiChange, args: Record<string, unknown>, who: string, stopped?: () => string | null): Promise<string>;
  /**
   * Ask the person whether this assistant may use the link; without `canRemember`, no Always Allow
   * (an assistant that gave no name). `stop` is aborted when the answer is no longer wanted (the
   * link was turned off): the question closes, answering 'closed'.
   */
  ask(who: string, canRemember: boolean, stop: AbortSignal): Promise<'once' | 'always' | 'deny' | 'closed'>;
}

/** The longest assistant name kept or shown. */
const NAME_MAX = 60;

/** The name an assistant gives, made safe to show. */
export function assistantName(v: unknown): string {
  const s = typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim() : '';
  return s ? s.slice(0, NAME_MAX) : UNNAMED;
}

/** What an assistant that gives no name is called. */
export const UNNAMED = 'An AI assistant';

/**
 * The requests the app answers: reading (tabs, read, si-read) and changing (insert, text, and
 * the SI Project's si-set-field, si-add-nmr and si-flag). Each needs the assistant allowed first.
 */
const OPS = ['tabs', 'read', 'insert', 'text', 'si-read', 'si-set-field', 'si-add-nmr', 'si-flag'];

/**
 * How long after a request arrives it may still be carried out: the app gives up on it after 120 s
 * (src-tauri/src/live.rs), so one that waited longer than this behind others is dropped, not done unseen.
 */
export const REQUEST_LIFE_MS = 110_000;

/** After a question is closed without an answer (Esc), how long before that assistant is asked again. */
export const PROMPT_REST_MS = 10_000;

/** Answers for this run of the app (Allow This Time, Don't Allow); forgotten when the link is turned off. */
export class LiveSession {
  allowedNow = new Set<string>();
  refused = new Set<string>();
  /** The question showing: at most one at a time, whichever assistants ask meanwhile. */
  prompt: { who: string; stop: AbortController } | null = null;
  /** When each assistant's question was last closed without an answer (it isn't asked again for PROMPT_REST_MS). */
  closedAt = new Map<string, number>();
  /** Counts clear(): an answer to a question asked before the link was turned off is not kept. */
  round = 0;
  clear(): void {
    this.allowedNow.clear(); this.refused.clear(); this.closedAt.clear();
    this.prompt?.stop.abort();
    this.prompt = null;
    this.round++;
  }
}

const allowedNow = (who: string, host: LiveHost, s: LiveSession): boolean => host.prefs().allowed.includes(who) || s.allowedNow.has(who);

/** Show the question about this assistant; its answer is kept unless the link was turned off meanwhile. */
function askAbout(who: string, host: LiveHost, s: LiveSession): void {
  const round = s.round;
  const named = who !== UNNAMED;
  const stop = new AbortController();
  s.prompt = { who, stop };
  void Promise.resolve().then(() => host.ask(who, named, stop.signal)).then((a) => {
    if (s.round !== round) return;
    if (a === 'always' && named) { const p = host.prefs(); host.savePrefs({ ...p, allowed: [...p.allowed.filter((x) => x !== who), who] }); }
    else if (a === 'once' || a === 'always') s.allowedNow.add(who);
    if (a === 'deny') s.refused.add(who);
    if (a === 'closed') s.closedAt.set(who, Date.now());
  }).catch(() => {}).finally(() => { if (s.prompt?.stop === stop) s.prompt = null; });
}

const isObject = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);

const OFF = 'The live link is off in Chemweave (Edit ▸ Settings ▸ AI and Online ▸ Live Link).';

/** The answer to a request from an assistant Chemweave is asking about now (sent with `waiting: true`; src/cli/live.ts). */
export const waitingFor = (who: string): string => `Waiting for approval: Chemweave is asking the person whether to allow ${who}, and nothing was done. Tell them to switch to the Chemweave window and allow this assistant, then to ask you to try again.`;

/** The same, while Chemweave can't ask yet (another question shows, or this one was just closed). */
export const waitingSoon = (who: string): string => `Waiting for approval: Chemweave hasn't asked the person yet whether to allow ${who} (it is asking about another assistant, or the question was just closed), and nothing was done. Tell them to switch to the Chemweave window, then try again in a few seconds so that the question appears.`;

/** The answer to a request from an assistant the person didn't allow (sent with `refused: true`). */
export const refusedFor = (who: string): string => `The person using Chemweave didn't allow ${who} to use the open window, so nothing was done. Don't send it again unless they ask: to allow it later, they turn Live Link off and on again in Edit ▸ Settings ▸ AI and Online.`;

/** A request let through, to be carried out in its turn. */
export interface Admitted { call: Record<string, unknown>; who: string; round: number }

/**
 * Whether a request may be carried out, decided as it arrives (`now`), so that one sent before the
 * person allowed its assistant is never carried out, even if they allow it while the request waits
 * behind others: { answer } to send at once, or the request let through. An assistant not asked
 * about yet is asked (one question at a time, none for PROMPT_REST_MS after one is closed), and
 * the answer is `waiting: true`; the person's answer applies to the requests sent after it.
 */
export function admit(call: unknown, host: LiveHost, s: LiveSession, now = Date.now()): { answer: Record<string, unknown> } | Admitted {
  if (!isObject(call)) return { answer: { error: 'The request was not understood.' } };
  if (!host.prefs().on) return { answer: { error: OFF } };
  // (a request the app doesn't know is answered without asking the person)
  if (!OPS.includes(String(call.op))) return { answer: { error: `Chemweave doesn't know "${String(call.op)}": it may be older than the command line. Update Chemweave.` } };
  const who = assistantName(call.client);
  if (allowedNow(who, host, s)) return { call, who, round: s.round };
  if (s.refused.has(who)) return { answer: { error: refusedFor(who), refused: true } };
  if (s.prompt) return { answer: { error: s.prompt.who === who ? waitingFor(who) : waitingSoon(who), waiting: true } };
  const closed = s.closedAt.get(who);
  if (closed !== undefined && now - closed < PROMPT_REST_MS) return { answer: { error: waitingSoon(who), waiting: true } };
  askAbout(who, host, s);
  return { answer: { error: waitingFor(who), waiting: true } };
}

/** Why a request admit() let through may no longer be carried out, as its answer, or null when it may. */
function stopped(a: Admitted, host: LiveHost, s: LiveSession, arrived: number): { error: string; refused?: true } | null {
  if (!host.prefs().on || s.round !== a.round) return { error: OFF };
  // (Always Allow unchecked in settings meanwhile)
  if (!allowedNow(a.who, host, s)) return { error: `${a.who} is no longer allowed to use the open window in Chemweave, so nothing was done.`, refused: true };
  if (Date.now() - arrived > REQUEST_LIFE_MS) return { error: 'This request waited too long in Chemweave, so it was not carried out. Send it again.' };
  return null;
}

/**
 * Carry out a request admit() let through: { ...result } or { error }. `arrived` is when it came
 * (Date.now()); one that waited behind others for more than REQUEST_LIFE_MS is not done, since the
 * app has stopped waiting for its answer, nor one whose link was turned off meanwhile.
 */
export async function carryOut(a: Admitted, host: LiveHost, s: LiveSession, arrived = Date.now()): Promise<Record<string, unknown>> {
  const { call, who } = a;
  const stop = stopped(a, host, s, arrived);
  if (stop) return stop;
  try {
    switch (call.op) {
      case 'tabs': return { tabs: host.tabs() };
      case 'read': {
        // (the name as it was asked for, spaces and all: tabNamed looks for that name first, and only then for a trimmed one, so a tab named " Sample.cdxml" is not read in place of "Sample.cdxml")
        const tab = typeof call.tab === 'string' && call.tab.trim() ? call.tab : typeof call.tab === 'number' ? call.tab : null;
        return { ...(await host.read(tab)) };
      }
      case 'insert': {
        if (typeof call.cdxml !== 'string' || !call.cdxml.trim()) return { error: 'There is no drawing to add.' };
        // (the reader's notes on the file, a few short lines of text: shown as text, never as markup)
        const notes = Array.isArray(call.notes) ? call.notes.filter((n): n is string => typeof n === 'string' && !!n.trim()).slice(0, 5).map((n) => n.slice(0, 300)) : [];
        return { done: await host.insert(call.cdxml, call.replace === true, who, notes) };
      }
      case 'text': {
        if (typeof call.text !== 'string' || !call.text.trim()) return { error: 'There is no text to add.' };
        return { done: await host.text(call.text, who) };
      }
      case 'si-read': {
        // (as above: the name as asked for, so an exact match wins over one whose name has spaces round it)
        const tab = typeof call.tab === 'string' && call.tab.trim() ? call.tab : typeof call.tab === 'number' ? call.tab : null;
        return { ...(await host.siRead(tab, { compound: call.compound, section: call.section, brief: call.brief === true })) };
      }
      case 'si-set-field': case 'si-add-nmr': case 'si-flag': {
        const { op, client: _client, ...args } = call;
        // (asked again when its turn comes in the project's own queue, just before anything is written)
        return { done: await host.siChange(op as SiChange, args, who, () => stopped(a, host, s, arrived)?.error ?? null) };
      }
      default: return { error: 'The request was not understood.' };
    }
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
}

/**
 * The answer to one request from the MCP server, admitted and carried out at once (admit(), then
 * carryOut()): with `waiting: true` while the person is being asked whether to allow the assistant,
 * and `refused: true` when they didn't.
 */
export async function handleCall(call: unknown, host: LiveHost, s: LiveSession, arrived = Date.now()): Promise<Record<string, unknown>> {
  const a = admit(call, host, s, arrived);
  return 'answer' in a ? a.answer : carryOut(a, host, s, arrived);
}

/** A new secret key: 32 random bytes as hex. */
export function newKey(): string {
  return [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** The link while the app runs: turned on and off to match the settings. */
export class LiveLink {
  readonly session = new LiveSession();
  /** Whether it listens now; null until first set (then it is told once even when off, to remove a file a crash left). */
  private running: boolean | null = null;
  /** Requests, carried out one at a time in the order they came. */
  private calls: Promise<unknown> = Promise.resolve();
  private unlisten: (() => void) | null = null;
  /** apply() calls, one after another, so a quick on-then-off ends off. */
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private host: LiveHost) {}

  /** Only the desktop app can listen. */
  static get available(): boolean {
    try { return isTauri(); } catch { return false; }
  }

  /**
   * One request from the app (src-tauri/src/live.rs). Whether it may be carried out is decided now,
   * as it arrives, and an answer that needs nothing done (waiting, refused) is sent at once; one let
   * through waits its turn behind the others. `at` is when the app took the request (ms since 1970).
   */
  arrive(p: { id: number; call: unknown; at?: unknown }): void {
    const now = Date.now();
    const arrived = typeof p.at === 'number' && Number.isFinite(p.at) && p.at > 0 ? Math.min(p.at, now) : now;
    const reply = (answer: Record<string, unknown>) => invoke('live_reply', { id: p.id, answer: JSON.stringify(answer) }).catch(() => {});
    const err = (e: unknown) => ({ error: e instanceof Error ? e.message : String(e) });
    let a: ReturnType<typeof admit>;
    try { a = admit(p.call, this.host, this.session, now); } catch (e) { void reply(err(e)); return; }
    if ('answer' in a) { void reply(a.answer); return; }
    const admitted = a;
    this.calls = this.calls.then(() => carryOut(admitted, this.host, this.session, arrived).catch(err).then(reply));
  }

  /** Start or stop listening to match `on`; a message when it couldn't start. */
  apply(on: boolean): Promise<string | null> {
    const done = this.queue.then(() => this.applyNow(on));
    this.queue = done.catch(() => null);
    return done;
  }

  private async applyNow(on: boolean): Promise<string | null> {
    if (!LiveLink.available || on === this.running) return null;
    if (!on) {
      this.running = false;
      this.session.clear();
      await invoke('live_set', { key: null }).catch(() => {});
      return null;
    }
    try {
      if (!this.unlisten) {
        const { listen } = await import('@tauri-apps/api/event');
        this.unlisten = await listen<{ id: number; call: unknown; at?: unknown }>('live-request', (e) => this.arrive(e.payload));
      }
      await invoke('live_set', { key: newKey() });
      this.running = true;
      return null;
    } catch (e) {
      return `The live link couldn't start: ${e instanceof Error ? e.message : String(e)}`;
    }
  }
}
