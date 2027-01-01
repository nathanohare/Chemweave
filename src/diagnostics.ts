// Crash handling: errors the program didn't expect are written to a small log kept on this
// computer (in the app's "Kept" folder, or the browser's storage for the web version), with a
// notice offering to report them. Nothing is sent anywhere: a report goes through Help > Send
// Feedback, filled in for the person to read, change and send themselves.
//
// The desktop app also notices when it stopped without closing last time (a crash, or Windows
// ending it): each running app keeps a small marker file up to date, and a normal close deletes
// it. A Rust panic is written to "diagnostics/panic-<time>.txt" by src-tauri/src/lib.rs, and what
// else ended the app or its page to "diagnostics/stop-<time>-<n>.txt" by src-tauri/src/stopped.rs.
// The marker also says what the app was doing (the mode, how much is open, the memory used and the
// names of the last commands), never what is in a document.

import { cutAt } from './feedback';
import type { KeepStore } from './keep/store';
import { getChecked, putText, keyPart } from './keep/store';
import type { Feedback } from './feedback';
import { withoutPasswords } from './web-error';
import { commandWord, forReport } from './report-text';
import { fixedMessage } from './error-text';

export type LogLevel = 'error' | 'warning' | 'note';

export interface LogEntry {
  /** Milliseconds since 1970. */
  time: number;
  level: LogLevel;
  message: string;
  /** Where it happened (a stack trace), when known. */
  detail?: string;
  /** The message with a "…" in place of each value put into it, when the error was thrown with `said`. */
  safe?: string;
  /** How many times in a row it happened. */
  count: number;
}

/** A session that stopped without closing. */
export interface UnexpectedClose {
  started: number;
  /** When it last said it was running. */
  beat: number;
  version: string;
  /** What the Rust side wrote when it panicked, if it did. */
  panics: string[];
  /** What the app was doing, as the marker last had it. */
  state?: AppState;
  /** The last commands run, oldest first, with how long before it was last heard from (seconds). */
  commands?: { id: string; ago: number }[];
  /** What the desktop app noted at the time: "page ended: out of memory". */
  stops?: string[];
  /** The app itself went on for this long (ms) after the page was last heard from: the page had frozen. */
  frozen?: number;
  /** That session's part of the log. */
  log?: string;
}

/** What the app is doing, in numbers and fixed words only: it goes into reports. */
export type AppState = Record<string, string | number>;

const FOLDER = 'diagnostics';
const LOG = `${FOLDER}/log.txt`;
const SESSIONS = `${FOLDER}/sessions`;
/** How often a running app says it still is. */
export const BEAT_MS = 30_000;
/** A marker not updated for this long belongs to an app that stopped. */
export const STALE_MS = 4 * BEAT_MS;
/** Entries kept for this session (the oldest go first). */
const MAX_ENTRIES = 200;
/** How much of the log file is kept from earlier sessions. */
const MAX_LOG_CHARS = 200_000;
/** Logs kept beside a main log that can't be read, this session's included (the oldest go first). */
const MAX_SIDE_LOGS = 5;
/** The last commands kept in the marker. */
const MAX_COMMANDS = 15;
/** The marker is written as a command starts, then not again for this long. */
const COMMAND_MS = 500;
/** The same command again this soon is one: a mode passing it on, or a key held down. */
const REPEAT_MS = 100;
/** The page is taken to have frozen when the app went on this much longer (a hidden window's timers run only once a minute). */
export const FROZEN_MS = 3 * 60_000;
/** A log kept beside the main one, not written for this long, is from a copy of the app that has gone (where more than one can run). */
const SIDE_LOG_IDLE_MS = 24 * 3_600_000;

/**
 * File paths name the person (C:\Users\jdoe\…): shorten the home folder to ~. An account's folder can
 * have spaces in its name (C:\Users\Jane van der Berg\…): the whole name goes when a folder follows it
 * (on Windows the same kind of separator, so words and a "/" later in the sentence stay), or at most
 * four words of the Unix form; a name at the end of a path, with nothing after it to show where it
 * stops, goes as far as the words that look like part of a name (capitalized or van, de, von…).
 * A web address loses its user name and password.
 */
export function redact(s: string): string {
  return withoutPasswords(s)
    // redos-ok: \1 is the separator already read, one fixed text, not a repeat of its own
    .replace(/\b[A-Za-z]:([\\/]+)(?:Users|users|USERS)\1(?:[^\\/:"<>|\r\n]+(?=\1)|[^\\/:\s"'<>|]+(?: (?:[A-Z][^\s\\/:"'<>|.,;!?)]*|(?:van|der|den|de|la|le|von|da|di|del|bin|al|el|ter|du|dos)(?![^\s\\/:"'<>|.,;!?)])))*)/g, '~')
    .replace(/\/(?:Users|home)\/(?:[^/"<>:\s]+(?: [^/"<>:\s]+){0,3}(?=\/)|[^/\s"'<>:]+(?: (?:[A-Z][^\s/"'<>:.,;!?)]*|(?:van|der|den|de|la|le|von|da|di|del|bin|al|el|ter|du|dos)(?![^\s/"'<>:.,;!?)])))*)/g, '~');
}

/** The line a log keeps under a message for what a report carries in its place (src/report-text.ts). */
export const REPORTED_LINE = '    (for a report) ';
/** One of those lines inside a message or a trace: it is the log's to write, so it is taken out here. */
const FORGED = /^(?:[^\S\n]*\(for a report\) ?)+/gm;

/** The message and stack trace of anything thrown (an Error, a string, or something else), and what a report carries. */
export function describe(reason: unknown): { message: string; detail?: string; safe?: string } {
  const fixed = fixedMessage(reason);
  if (reason instanceof Error) {
    const stack = reason.stack ?? '';
    // Chromium's stack starts with the message again
    const detail = stack.startsWith(`${reason.name}: ${reason.message}`) ? stack.split('\n').slice(1).join('\n') : stack;
    return { message: `${reason.name}: ${reason.message}`, detail: detail.trim() || undefined, safe: fixed === undefined ? undefined : `${reason.name}: ${fixed}` };
  }
  if (typeof reason === 'string') return { message: reason };
  try { return { message: JSON.stringify(reason) ?? String(reason) }; } catch { return { message: String(reason) }; }
}

/** Errors that say nothing about the program: the browser's own noise, and other sites' scripts. */
export function ignorable(message: string): boolean {
  return /ResizeObserver loop/.test(message) || /^Script error\.?$/.test(message.trim());
}

const pad = (n: number) => String(n).padStart(2, '0');
export function stamp(t: number): string {
  const d = new Date(t);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

/** One entry as log text: time, level and message, then its stack trace indented. */
export function formatEntry(e: LogEntry, stackLines = Infinity): string {
  const start = `${stamp(e.time)} ${e.level.toUpperCase()}${e.count > 1 ? ` (×${e.count})` : ''} `;
  const [first, ...rest] = e.message.split('\n');
  // (what a report carries in place of the message goes on its own line right under the message's first
  // line, which is the line a report keeps: the rest of the message follows it)
  const said = e.safe !== undefined && e.safe !== e.message ? [`${REPORTED_LINE}${e.safe.split('\n')[0]}`] : [];
  const head = [start + first, ...said, ...rest].join('\n');
  if (!e.detail) return head;
  const lines = e.detail.split('\n').map((l) => l.trim()).filter(Boolean);
  const shown = lines.slice(0, stackLines);
  if (lines.length > shown.length) shown.push('…');
  return `${head}\n${shown.map((l) => `    ${l}`).join('\n')}`;
}

/** The end of a text, cut at a line break, at most `max` characters long. */
export function tail(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = text.slice(text.length - max);
  const nl = cut.indexOf('\n');
  return nl >= 0 ? cut.slice(nl + 1) : cut;
}

/**
 * `texts` joined in their order, at most `max` characters together: where they are more, the longest
 * give way first, each keeping its newest lines, so a short one is never cut away for a long one.
 */
export function joinTails(texts: readonly string[], max: number): string {
  const list = texts.filter(Boolean);
  // (a line break between each two is part of the count)
  let room = Math.max(0, max - Math.max(0, list.length - 1)), left = list.length, most = Infinity;
  for (const n of list.map((t) => t.length).sort((a, b) => a - b)) {
    if (n * left > room) { most = Math.floor(room / left); break; }
    room -= n; left--;
  }
  return list.map((t) => tail(t, most)).filter(Boolean).join('\n');
}

/** `at`: when it started as its log's heading has it (the computer's time zone may change before it is read). */
interface Marker { session: string; started: number; at?: string; beat: number; version: string; state?: AppState; commands?: { id: string; at: number }[] }

/** A marker's state: short words and numbers, whatever else the file holds. */
function readState(v: unknown): AppState | undefined {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return undefined;
  const out: AppState = {};
  for (const [k, x] of Object.entries(v).slice(0, 20)) {
    if (typeof x === 'string') out[k.slice(0, 40)] = x.slice(0, 80);
    else if (typeof x === 'number' && Number.isFinite(x)) out[k.slice(0, 40)] = x;
  }
  return Object.keys(out).length ? out : undefined;
}

function readCommands(v: unknown): Marker['commands'] {
  if (!Array.isArray(v)) return undefined;
  return v.filter((c): c is { id: string; at: number } => typeof c?.id === 'string' && Number.isFinite(c?.at))
    .slice(-MAX_COMMANDS).map((c) => ({ id: commandWord(c.id), at: c.at }));
}

/** A session's part of a log, without its heading: from "=== Started <time>" to the next heading. */
function sessionPart(log: string, started: string): string {
  const at = log.lastIndexOf(`=== Started ${started}`);
  // (a long log keeps only its end: with its heading gone, the newest session's is what comes before any other)
  if (at < 0) return /^=== /m.test(log) ? '' : log.trim();
  const from = log.indexOf('\n', at);
  if (from < 0) return '';
  const end = log.indexOf('\n=== ', from);
  return log.slice(from + 1, end < 0 ? undefined : end).trim();
}

function parseMarker(text: string | null): Marker | null {
  if (!text) return null;
  try {
    const o = JSON.parse(text) as Partial<Marker>;
    return typeof o.beat === 'number' ? { session: String(o.session ?? ''), started: Number(o.started) || o.beat, at: typeof o.at === 'string' ? o.at.slice(0, 19) : undefined, beat: o.beat, version: String(o.version ?? ''), state: readState(o.state), commands: readCommands(o.commands) } : null;
  } catch { return null; }
}

export interface DiagnosticsOptions {
  store: KeepStore;
  /** The program's version, for the log and the marker. */
  version?: string;
  /** Whether to watch for the app stopping without closing (the desktop app). */
  markers?: boolean;
  /**
   * Only one copy of the app can run at a time (the desktop app), so any other marker is from a
   * copy that stopped, however lately it wrote (it was ended from Task Manager and started again
   * straight away).
   */
  oneCopy?: boolean;
  /** What the app is doing, for the marker: numbers and fixed words, nothing from a document. */
  state?: () => AppState;
  now?: () => number;
}

/**
 * How the app runs its log, by where it is: the desktop app watches for stopping without closing and
 * runs one copy at a time; the iPad app runs one copy too, but the system ends it whenever it likes;
 * the browser version may be open in several tabs, each writing a log of its own.
 */
export function logOptions(where: { app: boolean; iPad: boolean }): Pick<DiagnosticsOptions, 'markers' | 'oneCopy'> {
  return { markers: where.app && !where.iPad, oneCopy: where.app };
}

/** When the last session started: the clock's own count, as a log's headings change with the time zone. */
const LAST_START = `${FOLDER}/last-start.txt`;
/** What the desktop app notes when it or its page failed. */
const FAILED = /^(?:page ended|browser ended|app fault)/;

export class Diagnostics {
  /** This session's entries, oldest first. */
  readonly entries: LogEntry[] = [];
  /** What earlier sessions wrote to the log. */
  private earlier = '';
  readonly session: string;
  readonly started: number;
  /** That time as the log's heading and the marker have it: worked out once, as the time zone may change while it runs. */
  private readonly startedAt: string;
  private readonly now: () => number;
  private writeTimer: ReturnType<typeof setTimeout> | null = null;
  private beatTimer: ReturnType<typeof setInterval> | null = null;
  private listeners = new Set<() => void>();
  private loaded = false;
  /**
   * The log kept from earlier sessions is there but couldn't be read: it is never written over,
   * and this session's log (with any crash report read at start) is kept beside it instead.
   */
  private unread = false;
  private commands: { id: string; at: number }[] = [];
  private markerTimer: ReturnType<typeof setTimeout> | null = null;
  /** More commands have come since the marker was written. */
  private markerLate = false;
  /** The state as last read: a command doesn't wait for it to be read again. */
  private lastState: AppState | undefined;
  /** The app is closing: no marker is written once it has been taken away. */
  private ended = false;
  version: string;

  constructor(private opts: DiagnosticsOptions) {
    this.now = opts.now ?? Date.now;
    this.started = this.now();
    this.startedAt = stamp(this.started);
    this.session = keyPart(`${this.started.toString(36)}-${Math.random().toString(36).slice(2, 8)}`);
    this.version = opts.version ?? '';
  }

  /** Call when the entries change (the Error Console). */
  onChange(f: () => void): () => void {
    this.listeners.add(f);
    return () => this.listeners.delete(f);
  }

  /** Write something to the log. The same message again straight after only counts up. */
  record(level: LogLevel, message: string, detail?: string, safe?: string): LogEntry {
    message = cutAt(redact(message).replace(FORGED, ''), 2000);
    detail = detail ? cutAt(redact(detail).replace(FORGED, ''), 4000) : undefined;
    safe = safe === undefined ? undefined : cutAt(redact(safe).replace(FORGED, '').replace(/\n[\s\S]*$/, ''), 2000);
    const last = this.entries[this.entries.length - 1];
    let e: LogEntry;
    if (last && last.level === level && last.message === message && last.detail === detail) {
      last.count++;
      last.time = this.now();
      // (the first of them may have been thrown the old way, and the next with the tag)
      if (last.safe === undefined) last.safe = safe;
      e = last;
    } else {
      e = { time: this.now(), level, message, detail, safe, count: 1 };
      this.entries.push(e);
      if (this.entries.length > MAX_ENTRIES) this.entries.splice(0, this.entries.length - MAX_ENTRIES);
    }
    for (const f of this.listeners) f();
    this.queueWrite();
    return e;
  }

  /** A command was run: its name goes in the marker, so a report can say what came before a close. */
  did(command: string): void {
    if (!this.opts.markers) return;
    const id = commandWord(command), at = this.now(), last = this.commands[this.commands.length - 1];
    if (last?.id === id && at - last.at < REPEAT_MS) { last.at = at; return; }
    this.commands.push({ id, at });
    if (this.commands.length > MAX_COMMANDS) this.commands.shift();
    if (!this.loaded || this.ended) return;
    if (this.markerTimer) { this.markerLate = true; return; }
    this.commandMarker();
  }

  /** Write the marker now (a command that hangs the window lets nothing run after it), and again later if more have come. */
  private commandMarker(): void {
    this.markerLate = false;
    void this.writeMarker(this.lastState);
    this.markerTimer = setTimeout(() => { this.markerTimer = null; if (this.markerLate) this.commandMarker(); }, COMMAND_MS);
  }

  /** Something thrown, as an error entry. */
  recordError(reason: unknown, where?: string): LogEntry {
    const { message, detail, safe } = describe(reason);
    return this.record('error', where ? `${where}: ${message}` : message, detail, safe === undefined ? undefined : where ? `${where}: ${safe}` : safe);
  }

  clear(): void {
    this.entries.length = 0;
    for (const f of this.listeners) f();
    this.queueWrite();
  }

  get errorCount(): number {
    return this.entries.reduce((n, e) => n + (e.level === 'error' ? e.count : 0), 0);
  }

  private sessionHeader(): string {
    return `=== Started ${this.startedAt}${this.version ? `, ${this.version}` : ''} ===`;
  }

  /** This session's log as text. */
  sessionText(stackLines = Infinity): string {
    return [this.sessionHeader(), ...this.entries.map((e) => formatEntry(e, stackLines))].join('\n');
  }

  /** The whole log: earlier sessions, then this one. */
  logText(): string {
    const earlier = this.earlier.trimEnd();
    return `${earlier ? `${earlier}\n` : ''}${this.sessionText()}\n`;
  }

  /** The newest entries as short text for a report (stack traces cut to a few lines). */
  reportText(max = 2500, from?: LogEntry): string {
    const at = from ? this.entries.indexOf(from) : -1;
    // (an entry that has aged out of the log is still the one the report is about: it goes last, after the newest few)
    const list = from && at < 0 ? [...this.entries.slice(-9), from] : from ? this.entries.slice(Math.max(0, at - 9), at + 1) : this.entries.slice(-10);
    return tail(list.map((e) => formatEntry(e, 6)).join('\n'), max);
  }

  private queueWrite(): void {
    if (this.writeTimer || !this.loaded) return;
    this.writeTimer = setTimeout(() => { this.writeTimer = null; void this.write(); }, 1000);
  }

  /** Save the log now. */
  async write(): Promise<void> { await this.put(); }

  /** Save the log now; whether it was. */
  private async put(): Promise<boolean> {
    if (this.writeTimer) { clearTimeout(this.writeTimer); this.writeTimer = null; }
    // (before start() has read the earlier log, writing would put this session alone over it)
    if (!this.loaded) return false;
    // (an earlier log that couldn't be read isn't written over: this session's goes beside it)
    const key = this.unread ? `${FOLDER}/log-${this.session}.txt` : LOG;
    try { await putText(this.opts.store, key, tail(this.logText(), MAX_LOG_CHARS + 50_000)); return true; } catch { return false; /* nowhere to keep it: the log stays in memory */ }
  }

  /** The markers being written (each begun at once, as a command may hang the page): closing waits for them, or one could land after it is taken away. */
  private readonly marking = new Set<Promise<void>>();
  private writeMarker(state?: AppState): Promise<void> {
    const put = this.putMarker(state);
    this.marking.add(put);
    void put.finally(() => this.marking.delete(put));
    return put;
  }
  private async putMarker(state?: AppState): Promise<void> {
    if (this.ended) return;
    if (!state) { try { state = this.lastState = this.opts.state?.(); } catch { /* the page is still starting: the time alone */ } }
    const m: Marker = { session: this.session, started: this.started, at: this.startedAt, beat: this.now(), version: this.version, state, commands: this.commands };
    try { await putText(this.opts.store, `${SESSIONS}/${this.session}.json`, JSON.stringify(m)); } catch { /* as above */ }
  }

  /** What the desktop app noted of how it or its page stopped (src-tauri/src/stopped.rs), read once; `shell`: when it last ran. */
  private async stopNotes(): Promise<{ notes: { time: number; text: string }[]; shell: { on: number; from: number } | null }> {
    const store = this.opts.store;
    const notes: { time: number; n: number; text: string }[] = [];
    let shell: { on: number; from: number } | null = null;
    if (!this.opts.markers) return { notes, shell };
    try {
      for (const e of await store.list(FOLDER)) {
        const stop = /^stop-(\d+)-(\d+)\.txt$/.exec(e.name);
        if (e.folder || !(stop || e.name === 'shell-last.txt')) continue;
        let b: Uint8Array | null;
        try { b = await getChecked(store, `${FOLDER}/${e.name}`); } catch { continue; } // (kept until it can be read)
        const text = b ? new TextDecoder().decode(b).trim() : '';
        if (stop) { if (text) notes.push({ time: Number(stop[1]), n: Number(stop[2]), 
          // (a library's name says whose fault it was; a program's is the app's own, which may have been renamed)
          text: text.slice(0, 300).replace(/ in [^\\/]*\.exe\+/i, ' in the app+') }); }
        else if (/^\d+ \d+$/.test(text)) { const [on, from] = text.split(' ').map(Number); shell = { on, from }; }
        await store.remove(`${FOLDER}/${e.name}`);
      }
    } catch { /* none */ }
    return { notes: notes.sort((a, b) => a.time - b.time || a.n - b.n), shell };
  }

  /**
   * Read the log kept from earlier sessions and start this session's marker. Returns the
   * session that stopped without closing last time, if one did (and forgets its marker). One that
   * Windows ended (shutting down, signing out, updating) is only logged: nothing went wrong.
   */
  async start(): Promise<UnexpectedClose | null> {
    const store = this.opts.store;
    // (the desktop store's plain read gives null when a read fails, as when nothing is kept)
    try {
      const b = await getChecked(store, LOG);
      this.earlier = tail(b ? new TextDecoder().decode(b) : '', MAX_LOG_CHARS);
    } catch { this.earlier = ''; this.unread = true; }
    const { texts, gone: beside } = await this.sideLogs();
    this.loaded = true;
    let found: UnexpectedClose | null = null, heading = '';
    const stops = await this.stopNotes();
    // what the Rust side wrote when it panicked
    const panics: { time: number; text: string }[] = [];
    try {
      for (const e of await store.list(FOLDER)) {
        if (e.folder || !/^panic-.*\.txt$/.test(e.name)) continue;
        let b: Uint8Array | null;
        try { b = await getChecked(store, `${FOLDER}/${e.name}`); } catch { continue; } // (kept until it can be read)
        const text = b ? new TextDecoder().decode(b).trim() : '';
        if (text) panics.push({ time: e.modified, text: redact(text) });
        await store.remove(`${FOLDER}/${e.name}`);
      }
    } catch { /* none */ }
    panics.sort((a, b) => a.time - b.time);
    if (this.opts.markers) {
      try {
        const now = this.now();
        for (const e of await store.list(SESSIONS)) {
          // (a command run while the page starts has written this session's own already)
          if (e.folder || e.name === `${this.session}.json`) continue;
          const key = `${SESSIONS}/${keyPart(e.name)}`;
          let text: string | null;
          // (a marker that can't be read now is left for the next start, not taken for a close)
          try { const b = await getChecked(store, key); text = b ? new TextDecoder().decode(b) : null; } catch { continue; }
          const m = parseMarker(text);
          const beat = m?.beat ?? e.modified;
          if (!this.opts.oneCopy && now - beat < STALE_MS) continue; // another copy of the app, still running
          await store.remove(key);
          if (!found || beat > found.beat) heading = m?.at || stamp(m?.started ?? beat), found = {
            started: m?.started ?? beat, beat, version: m?.version ?? '', panics: [], state: m?.state,
            commands: m?.commands?.map((c) => ({ id: c.id, ago: Math.max(0, Math.round((beat - c.at) / 1000)) })),
          };
        }
      } catch { /* none */ }
    }
    let last = '';
    if (panics.length) {
      found ??= { started: panics[0].time, beat: panics[panics.length - 1].time, version: '', panics: [] };
      found.panics = panics.map((p) => p.text);
      last += `\n${panics.map((p) => `${stamp(p.time)} ERROR (desktop app) ${p.text}`).join('\n')}`;
    }
    // (the app failed before its page had started: not one that failed as it was closing, whose page had)
    const run = stops.shell?.from;
    let began = 0;
    if (this.opts.markers) {
      try { began = Number(new TextDecoder().decode(await getChecked(store, LAST_START) ?? new Uint8Array())) || 0; } catch { began = Infinity; /* unknown: nothing is offered */ }
      try { await putText(store, LAST_START, String(this.started)); } catch { /* nowhere to keep it */ }
    }
    // (an earlier version kept no such time: its headings tell)
    const started = began || [this.earlier, ...texts].some((t) => [...t.matchAll(/^=== Started ([\d-]{10} [\d:]{8})/gm)].some((h) => h[1] >= stamp(run ?? 0)));
    if (run && !this.unread && stops.notes.some((n) => FAILED.test(n.text)) && !(typeof started === 'number' ? started >= run : started)) {
      found ??= { started: Math.min(run, stops.notes[0].time), beat: Math.max(stops.shell!.on, stops.notes[stops.notes.length - 1].time), version: '', panics: [] };
    }
    let byWindows = false;
    if (stops.notes.length) last += `\n${stops.notes.map((n) => `${stamp(n.time)} NOTE (desktop app) ${n.text}`).join('\n')}`;
    if (found) {
      // (kept beside the main log, when that one couldn't be read)
      for (const t of [this.earlier, ...texts]) if (heading) found.log ||= sessionPart(t, heading);
      const from = found.started;
      const said = found.stops = stops.notes.filter((n) => n.time >= from).map((n) => n.text);
      // the page went quiet long before the app did. (Not one that ended, nor a hidden window's, whose timers the
      // system may stop; and only if that was the app's last run, not one whose page never started)
      const on = stops.shell && stops.shell.from <= from ? stops.shell.on - found.beat : 0;
      if (on >= FROZEN_MS && found.state?.window !== 'hidden' && !said.some((t) => /^(?:page|browser) ended/.test(t))) found.frozen = on;
      // (a page that only stopped answering for a while, or a graphics process started again, went on; and what
      // Windows ends as it closes is not a fault)
      const closing = said.indexOf('windows closing');
      byWindows = closing >= 0 && !said.slice(0, closing).some((t) => FAILED.test(t)) && !found.frozen && !found.panics.length;
    }
    if (found && byWindows) last += `\n=== ${stamp(found.beat)}: ended by Windows closing ===`;
    else if (found) last += `\n=== ${stamp(found.beat)}: last heard from before it stopped without closing ===`;
    // (room is left for what this start adds, so it doesn't push out a log that has just joined)
    if (texts.length) this.earlier = joinTails(texts, Math.max(0, MAX_LOG_CHARS - last.length));
    this.earlier = tail(`${this.earlier}${last}`.replace(/^\n+/, ''), MAX_LOG_CHARS);
    if (this.opts.markers) {
      await this.writeMarker();
      this.beatTimer = setInterval(() => void this.writeMarker(), BEAT_MS);
      // (a hidden window's timers may stop: whether it is hidden is written as it changes)
      if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => void this.writeMarker());
    }
    // (the logs kept beside this one go once their text is saved in it, never before)
    if (await this.put()) for (const key of beside) { try { await store.remove(key); } catch { /* next time */ } }
    return byWindows ? null : found;
  }

  /**
   * The logs earlier sessions kept beside the main one while it couldn't be read. Once it can be,
   * their text joins it, in the order they were last written (`texts`, the main one's among them, for
   * joinTails; none when nothing joins), and these files are to be taken away (`gone`, their keys)
   * when it is saved. Of those that can't be read, or all of them while the main one can't be, only the newest are kept.
   */
  private async sideLogs(): Promise<{ texts: string[]; gone: string[] }> {
    const store = this.opts.store;
    try {
      const all = (await store.list(FOLDER)).filter((e) => !e.folder);
      const key = (e: { name: string }) => `${FOLDER}/${e.name}`;
      // (another copy of the app, in another browser tab, may still be writing one: left alone)
      const logs = all.filter((e) => /^log-.+\.txt$/.test(e.name) && (this.opts.oneCopy || this.now() - e.modified >= SIDE_LOG_IDLE_MS)).sort((a, b) => a.modified - b.modified);
      const past = (list: typeof logs, most: number) => list.slice(0, Math.max(0, list.length - most)).map(key);
      // (this session's own is one of them)
      if (this.unread) return { texts: [], gone: past(logs, MAX_SIDE_LOGS - 1) };
      const texts = [{ modified: all.find((e) => key(e) === LOG)?.modified ?? 0, text: this.earlier.trimEnd() }];
      const joined: string[] = [], unreadable: typeof logs = [];
      for (const e of logs) {
        let b: Uint8Array | null;
        try { b = await getChecked(store, key(e)); } catch { unreadable.push(e); continue; }
        texts.push({ modified: e.modified, text: b ? new TextDecoder().decode(b).trim() : '' });
        joined.push(key(e));
      }
      return {
        texts: joined.length ? texts.sort((a, b) => a.modified - b.modified).map((t) => t.text) : [],
        gone: [...joined, ...past(unreadable, MAX_SIDE_LOGS)],
      };
    } catch { return { texts: [], gone: [] }; }
  }

  /** The app is closing normally: save the log and take away the marker. */
  async end(): Promise<void> {
    if (this.beatTimer) { clearInterval(this.beatTimer); this.beatTimer = null; }
    this.ended = true;
    if (this.markerTimer) { clearTimeout(this.markerTimer); this.markerTimer = null; }
    await this.write();
    if (this.opts.markers) {
      await Promise.all(this.marking);
      try { await this.opts.store.remove(`${SESSIONS}/${this.session}.json`); } catch { /* it will look like a crash next time; harmless */ }
    }
  }
}

/** Whether the window's page or the browser part it runs in crashed, not the app itself, which loaded it again or offered to restart (src-tauri/src/stopped.rs). */
export const pageCrashed = (c: UnexpectedClose): boolean => !!c.stops?.some((t) => /^(?:page|browser) ended/.test(t)) && !c.stops.some((t) => t.startsWith('app fault'));

/** A problem report, filled in for Send Feedback, about an error or an unexpected close. */
export function errorReport(d: Diagnostics, about: { entry?: LogEntry; closed?: UnexpectedClose }): Pick<Feedback, 'title' | 'extra'> {
  if (about.closed) {
    const c = about.closed;
    const lines = [`Stopped without closing; last heard from at ${stamp(c.beat)} (started ${stamp(c.started)}${c.version ? `, ${c.version}` : ''}).`];
    for (const t of c.stops ?? []) lines.push(`Noted by the desktop app: ${t}.`);
    if (c.frozen) lines.push(`The window had stopped answering: the app went on for ${shortTime(c.frozen / 1000)} after it.`);
    const state = Object.entries(c.state ?? {});
    if (state.length) lines.push(`At that time: ${state.map(([k, v]) => `${k} ${v}`).join(', ')}.`);
    if (c.commands?.length) lines.push(`Last commands: ${c.commands.map((x) => `${x.id} (${shortTime(x.ago)} before)`).join(', ')}.`);
    for (const p of c.panics) lines.push('', tail(forReport(p), 1500));
    if (c.log) lines.push('', 'Log of that session:', tail(forReport(c.log), 2500));
    return { title: pageCrashed(c) ? 'Chemweave’s window crashed' : 'Chemweave closed unexpectedly', extra: lines.join('\n') };
  }
  const e = about.entry;
  // (the title too: the fixed form when the error was thrown with `said`, the cleaned message otherwise)
  const msg = (e?.safe ?? forReport(e?.message ?? '')).split('\n')[0].replace(/^(?:Uncaught )?Error:\s*/, '') || 'Error';
  return { title: `Error: ${msg.length > 80 ? `${cutAt(msg, 79)}…` : msg}`, extra: tail(forReport(d.reportText(Infinity, e)), 2500) };
}

/** A length of time in seconds, in short words. */
function shortTime(s: number): string {
  return s < 120 ? `${Math.round(s)} s` : s < 7200 ? `${Math.round(s / 60)} min` : `${Math.round(s / 3600)} h`;
}

export interface CatchHost {
  diagnostics: Diagnostics;
  /** An error worth telling the person about (not called more than once every half minute). */
  show(entry: LogEntry): void;
  now?: () => number;
}

/** How long after one notice before another is shown. */
export const NOTICE_GAP_MS = 30_000;

/**
 * Catch errors nothing else caught (and promises that failed with nobody waiting on them),
 * and copy console warnings and errors into the log. Returns a function that stops it.
 */
export function catchErrors(win: Window & typeof globalThis, host: CatchHost): () => void {
  const now = host.now ?? Date.now;
  let lastShown = -Infinity;
  const caught = (reason: unknown, fallback?: string): void => {
    const { message } = describe(reason ?? fallback);
    if (ignorable(message)) return;
    const entry = host.diagnostics.recordError(reason ?? fallback);
    if (now() - lastShown < NOTICE_GAP_MS) return;
    lastShown = now();
    host.show(entry);
  };
  const onError = (e: ErrorEvent): void => caught(e.error, e.message);
  const onRejection = (e: PromiseRejectionEvent): void => caught(e.reason, 'A promise failed');
  win.addEventListener('error', onError);
  win.addEventListener('unhandledrejection', onRejection);
  const con = win.console;
  const { warn, error } = con;
  const text = (args: unknown[]) => args.map((a) => (typeof a === 'string' ? a : describe(a).message)).join(' ');
  /**
   * What a report carries of a console line: an error thrown with `said` brings its own form, and what
   * was written beside it is left to the cleaning, as a message thrown the old way is. Nothing when no
   * error of the line carries one.
   */
  const safeText = (args: unknown[]) => (args.some((a) => describe(a).safe !== undefined)
    ? args.map((a) => (typeof a === 'string' ? a : describe(a).safe ?? describe(a).message)).join(' ')
    : undefined);
  const stackOf = (args: unknown[]) => args.find((a): a is Error => a instanceof Error)?.stack;
  con.warn = (...args: unknown[]) => { host.diagnostics.record('warning', text(args), stackOf(args), safeText(args)); warn.apply(con, args); };
  con.error = (...args: unknown[]) => { host.diagnostics.record('error', text(args), stackOf(args), safeText(args)); error.apply(con, args); };
  return () => {
    win.removeEventListener('error', onError);
    win.removeEventListener('unhandledrejection', onRejection);
    con.warn = warn;
    con.error = error;
  };
}
