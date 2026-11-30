// The live link (Edit > Settings > Live Link, desktop app only): AI assistants on this computer,
// through the command line's MCP server (`chemweave mcp`, src/cli/live.ts), read the open tabs and
// add to the one in front. Off until the person turns it on; then the first time each assistant
// connects, Chemweave asks (Allow This Time, Always Allow, Don't Allow) and answers that request at
// once, without carrying it out, that it is waiting for approval; once allowed, the next one works. Each change is one step of
// Undo, selected on the canvas, with a message saying which assistant made it.
//
// The app (src-tauri/src/live.rs) listens on this computer only and hands each request here as a
// "live-request" event; handleCall() answers it, so everything the link can do is decided in this
// file and in the host main.ts gives it.

import { invoke, isTauri } from '@tauri-apps/api/core';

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
  /** Its drawing can be read (a Canvas tab, or the slide or page showing in front). */
  readable: boolean;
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
}

/** What main.ts does for the link. Each may throw an Error whose message is told to the assistant. */
export interface LiveHost {
  prefs(): LivePrefs;
  savePrefs(p: LivePrefs): void;
  tabs(): LiveTab[];
  /** `tab`: a tab's name or its place (from 1); null for the front tab. */
  read(tab: string | number | null): Promise<LiveDrawing>;
  /** Add a drawing (CDXML) to the front tab, in place of the selected structures when `replace`. What happened. */
  insert(cdxml: string, replace: boolean, who: string): Promise<string>;
  /** Add text to the front tab (a text box on a drawing, or after the selection in a document). */
  text(text: string, who: string): Promise<string>;
  /** Ask the person whether this assistant may use the link; without `canRemember`, no Always Allow (an assistant that gave no name). */
  ask(who: string, canRemember: boolean): Promise<'once' | 'always' | 'deny' | 'closed'>;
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

/** The requests the app answers. */
const OPS = ['tabs', 'read', 'insert', 'text'];

/**
 * How long after a request arrives it may still be carried out: the app gives up on it after 120 s
 * (src-tauri/src/live.rs), so one that waited longer than this behind others is dropped, not done unseen.
 */
export const REQUEST_LIFE_MS = 110_000;

/** Answers for this run of the app (Allow This Time, Don't Allow); forgotten when the link is turned off. */
export class LiveSession {
  allowedNow = new Set<string>();
  refused = new Set<string>();
  /** A question showing, per assistant, so requests that arrive meanwhile don't ask again. */
  asking = new Map<string, Promise<void>>();
  /** Counts clear(): an answer to a question asked before the link was turned off is not kept. */
  round = 0;
  clear(): void { this.allowedNow.clear(); this.refused.clear(); this.asking.clear(); this.round++; }
}

/**
 * Whether this assistant may use the link now. Not asked yet: the question is shown and 'waiting'
 * is answered at once, so no request is held for the person's answer (the assistant tells them to
 * look at the window and then sends it again; nothing asked for before the answer is carried out).
 */
function permitted(who: string, host: LiveHost, s: LiveSession): 'yes' | 'no' | 'waiting' {
  if (host.prefs().allowed.includes(who) || s.allowedNow.has(who)) return 'yes';
  if (s.refused.has(who)) return 'no';
  if (!s.asking.has(who)) {
    const round = s.round;
    const named = who !== UNNAMED;
    const asked: Promise<void> = Promise.resolve().then(() => host.ask(who, named)).then((a) => {
      if (s.round !== round) return;
      if (a === 'always' && named) { const p = host.prefs(); host.savePrefs({ ...p, allowed: [...p.allowed.filter((x) => x !== who), who] }); }
      else if (a === 'once' || a === 'always') s.allowedNow.add(who);
      if (a === 'deny') s.refused.add(who);
    }).catch(() => {}).finally(() => { if (s.asking.get(who) === asked) s.asking.delete(who); });
    s.asking.set(who, asked);
  }
  return 'waiting';
}

const isObject = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);

const OFF = 'The live link is off in Chemweave (Edit ▸ Settings ▸ Live Link).';

/** The answer to a request from an assistant Chemweave is still asking about (sent with `waiting: true`; src/cli/live.ts). */
export const waitingFor = (who: string): string => `Waiting for approval: Chemweave is asking the person whether to allow ${who}, and nothing was done. Tell them to switch to the Chemweave window and allow this assistant, then to ask you to try again.`;

/** The answer to a request from an assistant the person didn't allow (sent with `refused: true`). */
export const refusedFor = (who: string): string => `The person using Chemweave didn't allow ${who} to use the open window, so nothing was done. Don't send it again unless they ask: to allow it later, they turn Edit ▸ Settings ▸ Live Link off and on again.`;

/**
 * The answer to one request from the MCP server: { ...result } or { error }, with `waiting: true`
 * while the person is being asked whether to allow the assistant and `refused: true` when they
 * didn't. `arrived` is when it came (Date.now()); one that waited behind others for more than
 * REQUEST_LIFE_MS is not done, since the app has stopped waiting for its answer.
 */
export async function handleCall(call: unknown, host: LiveHost, s: LiveSession, arrived = Date.now()): Promise<Record<string, unknown>> {
  if (!isObject(call)) return { error: 'The request was not understood.' };
  if (!host.prefs().on) return { error: OFF };
  // (a request the app doesn't know is answered without asking the person)
  if (!OPS.includes(String(call.op))) return { error: `Chemweave doesn't know "${String(call.op)}": it may be older than the command line. Update Chemweave.` };
  const who = assistantName(call.client);
  const may = permitted(who, host, s);
  if (may === 'waiting') return { error: waitingFor(who), waiting: true };
  if (may === 'no') return { error: refusedFor(who), refused: true };
  if (Date.now() - arrived > REQUEST_LIFE_MS) return { error: 'This request waited too long in Chemweave, so it was not carried out. Send it again.' };
  try {
    switch (call.op) {
      case 'tabs': return { tabs: host.tabs() };
      case 'read': {
        const tab = typeof call.tab === 'string' && call.tab.trim() ? call.tab.trim() : typeof call.tab === 'number' ? call.tab : null;
        return { ...(await host.read(tab)) };
      }
      case 'insert': {
        if (typeof call.cdxml !== 'string' || !call.cdxml.trim()) return { error: 'There is no drawing to add.' };
        return { done: await host.insert(call.cdxml, call.replace === true, who) };
      }
      case 'text': {
        if (typeof call.text !== 'string' || !call.text.trim()) return { error: 'There is no text to add.' };
        return { done: await host.text(call.text, who) };
      }
      default: return { error: 'The request was not understood.' };
    }
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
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
        this.unlisten = await listen<{ id: number; call: unknown }>('live-request', (e) => {
          const arrived = Date.now();
          this.calls = this.calls.then(() => handleCall(e.payload.call, this.host, this.session, arrived)
            .catch((err: unknown) => ({ error: err instanceof Error ? err.message : String(err) }))
            .then((answer) => invoke('live_reply', { id: e.payload.id, answer: JSON.stringify(answer) }))
            .catch(() => {}));
        });
      }
      await invoke('live_set', { key: newKey() });
      this.running = true;
      return null;
    } catch (e) {
      return `The live link couldn't start: ${e instanceof Error ? e.message : String(e)}`;
    }
  }
}
