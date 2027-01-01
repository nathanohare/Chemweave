// @vitest-environment jsdom
// Crash handling: the error log, the unexpected-close marker and the problem report it fills in.

import { describe, it, expect, vi } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { Diagnostics, catchErrors, errorReport, formatEntry, redact, stamp, describe as describeError, tail, BEAT_MS, STALE_MS, NOTICE_GAP_MS, FROZEN_MS } from '../src/diagnostics';
import { forReport } from '../src/report-text';
import { memoryStore, putText, getText } from '../src/keep/store';
import { feedbackIssue } from '../src/feedback';
import { said } from '../src/error-text';

describe('what a problem report carries', () => {
  // (coordinators #2823: a name made of everyday words in small letters reads as the program's own, so
  // the cleaning kept "the new figure is damaged." whole. An error thrown with the `said` tag of
  // src/error-text.ts gives the log the same message with a "…" in place of the name, on its own line,
  // which is what a report carries. Here the two forms are given to the log as the tag gives them.)
  it('carries the message a thrown error gave for it, in place of a name the cleaning would keep', () => {
    const d = new Diagnostics({ store: memoryStore(), now: () => 0 });
    const entry = d.record('error', 'Error: the new figure is damaged.', undefined, 'Error: … is damaged.');
    const report = forReport(formatEntry(entry));
    expect(report).toBe('1970-01-01 00:00:00 ERROR Error: … is damaged.');
    expect(report).not.toContain('the new figure');
  });
});

describe('the log', () => {
  it('hides the person\'s user name in file paths', () => {
    expect(redact('at C:\\Users\\jdoe\\OneDrive\\x.cdxml')).toBe('at ~\\OneDrive\\x.cdxml');
    expect(redact('file:///Users/robin/Desktop/a.js /home/lab/b')).toBe('file://~/Desktop/a.js ~/b');
  });
  it('describes errors, strings and other things thrown', () => {
    const e = new TypeError('x is undefined');
    e.stack = 'TypeError: x is undefined\n    at draw (main.js:1:2)';
    expect(describeError(e)).toEqual({ message: 'TypeError: x is undefined', detail: 'at draw (main.js:1:2)' });
    expect(describeError('plain')).toEqual({ message: 'plain' });
    expect(describeError({ code: 3 }).message).toBe('{"code":3}');
  });
  it('counts the same error in a row once, and saves the log', async () => {
    const store = memoryStore();
    const d = new Diagnostics({ store, version: 'Version 1.0' });
    await d.start();
    d.record('error', 'boom');
    d.record('error', 'boom');
    d.record('warning', 'careful');
    expect(d.entries).toHaveLength(2);
    expect(d.entries[0].count).toBe(2);
    expect(d.errorCount).toBe(2);
    await d.write();
    const log = await getText(store, 'diagnostics/log.txt');
    expect(log).toContain('Version 1.0');
    expect(log).toContain('ERROR (×2) boom');
    expect(log).toContain('WARNING careful');
  });
  it('keeps earlier sessions\' log, and only the end of a long one', async () => {
    const store = memoryStore();
    await putText(store, 'diagnostics/log.txt', 'x'.repeat(10) + '\n' + 'old line\n'.repeat(40_000));
    const d = new Diagnostics({ store });
    await d.start();
    d.record('error', 'new');
    const text = d.logText();
    expect(text.length).toBeLessThan(260_000);
    expect(text).toContain('old line');
    expect(text.trimEnd().endsWith('ERROR new')).toBe(true);
  });
  it('cuts text at a line break', () => {
    expect(tail('aaa\nbbb\nccc', 6)).toBe('ccc');
    expect(tail('short', 10)).toBe('short');
  });
});

describe('closing unexpectedly', () => {
  it('notices a session that never closed, and not one that did', async () => {
    let now = 1_000_000;
    const store = memoryStore(() => now);
    const first = new Diagnostics({ store, markers: true, now: () => now, version: 'Version 1.0' });
    expect(await first.start()).toBeNull();
    // the app is ended without closing
    now += STALE_MS + BEAT_MS;
    const second = new Diagnostics({ store, markers: true, now: () => now });
    const closed = await second.start();
    expect(closed?.version).toBe('Version 1.0');
    expect(second.logText()).toContain('stopped without closing');
    await second.end();
    now += STALE_MS * 2;
    const third = new Diagnostics({ store, markers: true, now: () => now });
    expect(await third.start()).toBeNull();
    await third.end();
  });
  it('leaves alone another copy of the app that is still running', async () => {
    let now = 5_000_000;
    const store = memoryStore(() => now);
    const running = new Diagnostics({ store, markers: true, now: () => now });
    await running.start();
    now += BEAT_MS;
    expect(await new Diagnostics({ store, markers: true, now: () => now }).start()).toBeNull();
    await running.end();
  });
  it('notices a desktop app ended from Task Manager and started again straight away', async () => {
    let now = 7_000_000;
    const store = memoryStore(() => now);
    await new Diagnostics({ store, markers: true, oneCopy: true, now: () => now, version: 'Version 2.0' }).start();
    now += 5_000;
    const again = new Diagnostics({ store, markers: true, oneCopy: true, now: () => now });
    expect((await again.start())?.version).toBe('Version 2.0');
    // its own marker isn't taken for one left behind
    now += 5_000;
    await again.end();
    expect(await new Diagnostics({ store, markers: true, oneCopy: true, now: () => now }).start()).toBeNull();
  });
  it('reads what the desktop app wrote when it panicked, once', async () => {
    const store = memoryStore();
    await putText(store, 'diagnostics/panic-123.txt', "Version 1.0, thread 'main' panicked at src/lib.rs:4:5:\noops");
    const d = new Diagnostics({ store });
    const closed = await d.start();
    expect(closed?.panics[0]).toContain('oops');
    expect(d.logText()).toContain('panicked at src/lib.rs');
    expect(await new Diagnostics({ store }).start()).toBeNull();
  });
});

describe('how it stopped, and what it was doing', () => {
  const at = Date.UTC(2026, 0, 5, 12);
  /** A session that stopped without closing, `minutes` after it started, then the next start. */
  async function crashed(files: Record<string, string> = {}) {
    let now = at;
    const store = memoryStore(() => now);
    const opts = { store, markers: true, oneCopy: true, now: () => now };
    const first = new Diagnostics({ ...opts, version: 'Version 1.0', state: () => ({ mode: 'drawing', atoms: 12, 'memory (MB)': 340 }) });
    first.did('add-ring');
    now += 5_000;
    first.did('atom-label:Ph');
    await first.start();
    first.record('error', 'RangeError: too deep', 'at draw (main.js:1:2)');
    await first.write();
    now += 60_000;
    for (const [k, v] of Object.entries(files)) await putText(store, `diagnostics/${k}`, v);
    const second = new Diagnostics(opts);
    return { closed: await second.start(), second, store };
  }
  it('puts the last session\'s log, its state and its last commands in the report', async () => {
    const { closed, second } = await crashed();
    const text = errorReport(second, { closed: closed! }).extra!;
    expect(text).toContain('RangeError: too deep');
    expect(text).toContain('at draw (main.js:1:2)');
    expect(text).toContain('mode drawing, atoms 12, memory (MB) 340');
    // (the marker was written when the second command had just run)
    expect(text).toContain('add-ring (5 s before), atom-label (0 s before)');
    expect(text).not.toContain('Ph');
  });
  it('says what the desktop app noted, once', async () => {
    const { closed, second, store } = await crashed({ [`stop-${at + 9_000}-0.txt`]: 'page ended: out of memory (0xE0000008)' });
    expect(errorReport(second, { closed: closed! }).extra).toContain('Noted by the desktop app: page ended: out of memory (0xE0000008).');
    expect(second.logText()).toContain('NOTE (desktop app) page ended: out of memory');
    expect(await getText(store, `diagnostics/stop-${at + 9_000}-0.txt`)).toBeNull();
  });
  it('says when the window had frozen: the app went on long after the page', async () => {
    const { closed, second } = await crashed({ 'shell-last.txt': `${at + 5_000 + FROZEN_MS + 60_000} ${at - 1_000}` });
    expect(errorReport(second, { closed: closed! }).extra).toContain('The window had stopped answering: the app went on for 4 min after it.');
    const soon = await crashed({ 'shell-last.txt': `${at + 65_000} ${at - 1_000}` });
    expect(soon.closed!.frozen).toBeUndefined();
    // a later run of the app, whose page never started, says nothing of this one; nor does one left open after its page ended
    const later = await crashed({ 'shell-last.txt': `${at + 9 * FROZEN_MS} ${at + 8 * FROZEN_MS}` });
    expect(later.closed!.frozen).toBeUndefined();
    const dead = await crashed({ 'shell-last.txt': `${at + 9 * FROZEN_MS} ${at - 1_000}`, [`stop-${at + 9_000}-0.txt`]: 'page ended: crashed' });
    expect(dead.closed!.frozen).toBeUndefined();
  });
  it('does not call Windows shutting down an unexpected close, unless something had failed before it', async () => {
    const shut = await crashed({ [`stop-${at + 60_000}-0.txt`]: 'windows closing' });
    expect(shut.closed).toBeNull();
    expect(shut.second.logText()).toContain('ended by Windows closing');
    const both = await crashed({ [`stop-${at + 9_000}-0.txt`]: 'page ended: crashed', [`stop-${at + 60_000}-1.txt`]: 'windows closing' });
    expect(both.closed?.stops).toEqual(['page ended: crashed', 'windows closing']);
    // a page that was only slow for a while is not a failure, nor is what Windows ends as it closes
    expect((await crashed({ [`stop-${at + 9_000}-0.txt`]: 'page not answering', [`stop-${at + 60_000}-1.txt`]: 'windows closing', [`stop-${at + 60_100}-2.txt`]: 'browser ended: terminated' })).closed).toBeNull();
    // a note from an earlier session is not this one's
    expect((await crashed({ [`stop-${at - 60_000}-0.txt`]: 'windows closing' })).closed).not.toBeNull();
  });
  it('does not take its own marker for one left behind, when a command runs while the page starts', async () => {
    const inner = memoryStore(() => at);
    // (the desktop's store does things in the order they were asked for)
    let queue: Promise<unknown> = Promise.resolve();
    const inTurn = <T>(f: () => Promise<T>): Promise<T> => { const p = queue.then(f); queue = p.catch(() => {}); return p; };
    const store = { ...inner, put: (k: string, b: Uint8Array) => inTurn(() => inner.put(k, b)), list: (k: string) => inTurn(() => inner.list(k)) };
    const begin = async () => {
      const d = new Diagnostics({ store, markers: true, oneCopy: true, now: () => at + 1000 });
      const started = d.start();
      for (let i = 0; i < 40; i++) { d.did(`c${'abcdefgh'[i % 8]}`); await Promise.resolve(); }
      return { d, found: await started };
    };
    expect((await begin()).found).toBeNull();
    // after a crash the report is of the session that crashed
    await putText(inner, 'diagnostics/sessions/old.json', JSON.stringify({ session: 'old', started: 1, beat: 2, version: 'Version 0.9' }));
    const files = await inner.list('diagnostics/sessions');
    for (const f of files) if (f.name !== 'old.json') await inner.remove(`diagnostics/sessions/${f.name}`);
    expect((await begin()).found?.version).toBe('Version 0.9');
  });
  it('offers a report of a failure before the page had started, and not of one as it was closing', async () => {
    const start = async (log: string | null, began?: number) => {
      const store = memoryStore(() => at);
      if (log) await putText(store, 'diagnostics/log.txt', log);
      if (began) await putText(store, 'diagnostics/last-start.txt', String(began));
      await putText(store, 'diagnostics/shell-last.txt', `${at + 9_000} ${at}`);
      await putText(store, `diagnostics/stop-${at + 9_000}-1.txt`, 'app fault: 0xC0000005 in My Name.exe+0x10');
      const d = new Diagnostics({ store, markers: true, oneCopy: true, now: () => at + 60_000 });
      const closed = await d.start();
      return closed && errorReport(d, { closed }).extra;
    };
    expect(await start(null)).toContain('app fault: 0xC0000005 in the app+0x10');
    expect(await start(`=== Started ${stamp(at + 2_000)} ===`)).toBeNull();
    // (by the clock's own count, whatever the headings say after a time zone change)
    expect(await start(`=== Started ${stamp(at + 5 * 3_600_000)} ===`, at - 90_000)).toContain('app fault');
    expect(await start(`=== Started ${stamp(at - 5 * 3_600_000)} ===`, at + 2_000)).toBeNull();
  });
  it('does not call a window whose browser process ended frozen, and finds its log in another time zone', async () => {
    const { closed } = await crashed({ 'shell-last.txt': `${at + 9 * FROZEN_MS} ${at - 1_000}`, [`stop-${at + 9_000}-0.txt`]: 'browser ended: crashed' });
    expect(closed!.frozen).toBeUndefined();
    const store = memoryStore(() => at);
    await putText(store, 'diagnostics/log.txt', `=== Started ${stamp(at - 5 * 3_600_000)} ===\nRangeError: too deep`);
    await putText(store, 'diagnostics/sessions/a.json', JSON.stringify({ session: 'a', started: at, at: stamp(at - 5 * 3_600_000), beat: at + 1 }));
    expect((await new Diagnostics({ store, markers: true, oneCopy: true }).start())!.log).toContain('too deep');
  });
  it('writes the marker as a command starts, and never after closing', async () => {
    vi.useFakeTimers();
    try {
      const store = memoryStore();
      const d = new Diagnostics({ store, markers: true });
      await d.start();
      const marker = `diagnostics/sessions/${d.session}.json`;
      d.did('clean-up');
      // (no timer has run: the command may hang the window)
      expect(await getText(store, marker)).toContain('clean-up');
      d.did('copy');
      d.did('paste');
      expect(await getText(store, marker)).not.toContain('paste');
      await vi.advanceTimersByTimeAsync(500);
      expect(await getText(store, marker)).toContain('paste');
      d.did('undo');
      await d.end();
      d.did('redo');
      await vi.advanceTimersByTimeAsync(BEAT_MS * 2);
      expect(await getText(store, marker)).toBeNull();
    } finally { vi.useRealTimers(); }
  });
});

describe('the report', () => {
  it('has the end of a log so long that its heading was cut off', async () => {
    const store = memoryStore(() => 1);
    await putText(store, 'diagnostics/log.txt', '2026-01-05 12:00:00 ERROR RangeError: too deep');
    await putText(store, 'diagnostics/sessions/a.json', JSON.stringify({ session: 'a', started: 1, beat: 2 }));
    expect((await new Diagnostics({ store, markers: true, oneCopy: true }).start())!.log).toContain('RangeError');
  });
  it('an error\'s report and its title leave them out too', () => {
    const d = new Diagnostics({ store: memoryStore() });
    const r = errorReport(d, { entry: d.record('error', 'Error: Could not open My new route.cdxml') });
    expect(r.title).toBe('Error: Could not open ….cdxml');
    expect(r.extra).not.toContain('route');
  });
  it('leaves out a name on a later line of the message, wherever the text is cut', () => {
    const d = new Diagnostics({ store: memoryStore() });
    const r = errorReport(d, { entry: d.recordError(new Error(`No style "${'x '.repeat(700)}\nDesign code" is missing\nDesign`)) });
    expect(`${r.title}\n${r.extra}`).not.toMatch(/Design|code/);
  });
  it('finds its log when the time zone changed while it ran', async () => {
    const zone = process.env.TZ, store = memoryStore();
    try {
      process.env.TZ = 'America/New_York';
      const d = new Diagnostics({ store, markers: true, oneCopy: true });
      await d.start();
      d.record('error', 'too deep');
      await d.write();
      process.env.TZ = 'America/Chicago';
      d.did('save');
      await new Promise((r) => setTimeout(r, 5));
      expect((await new Diagnostics({ store, markers: true, oneCopy: true }).start())!.log).toContain('too deep');
    } finally { if (zone === undefined) delete process.env.TZ; else process.env.TZ = zone; }
  });
  it('leaves no marker behind when one is being written as the app closes', async () => {
    const store = memoryStore(), put = store.put.bind(store);
    const d = new Diagnostics({ store, markers: true });
    await d.start();
    store.put = async (key, data) => { if (key.includes('sessions/')) await new Promise((r) => setTimeout(r, 20)); return put(key, data); };
    d.did('save');
    await d.end();
    await new Promise((r) => setTimeout(r, 40));
    expect(await store.list('diagnostics/sessions')).toEqual([]);
  });
  it('fills in a problem report with the error and the entries before it', async () => {
    const d = new Diagnostics({ store: memoryStore() });
    d.record('warning', 'first');
    const e = d.record('error', 'TypeError: a is null', 'at x (y.js:1:1)');
    const r = errorReport(d, { entry: e });
    expect(r.title).toBe('Error: TypeError: a is null');
    expect(r.extra).toContain('WARNING first');
    expect(r.extra).toContain('at x (y.js:1:1)');
    const issue = feedbackIssue({ kind: 'problem', title: r.title, details: '', extra: r.extra });
    expect(issue.body).toContain('**Error details**\n\n```\n');
  });
  it('does not double the word Error in the report title', () => {
    const d = new Diagnostics({ store: memoryStore() });
    expect(errorReport(d, { entry: d.record('error', 'Error: the file could not be read') }).title).toBe('Error: the file could not be read');
    expect(errorReport(d, { entry: d.record('error', 'Uncaught Error: stream closed') }).title).toBe('Error: stream closed');
    expect(errorReport(d, { entry: d.record('error', 'RangeError: too deep') }).title).toBe('Error: RangeError: too deep');
  });
  it('describes an unexpected close', () => {
    const r = errorReport(new Diagnostics({ store: memoryStore() }), { closed: { started: 0, beat: 1000, version: 'Version 2', panics: ['panicked at a.rs:1:2'] } });
    expect(r.title).toBe('Chemweave closed unexpectedly');
    expect(r.extra).toContain('Version 2');
    expect(r.extra).toContain('panicked at a.rs:1:2');
  });
  it('says the window crashed when the app itself went on', () => {
    const title = (stops: string[]) => errorReport(new Diagnostics({ store: memoryStore() }), { closed: { started: 0, beat: 1000, version: '', panics: [], stops } }).title;
    expect(title(['page ended: crashed'])).toBe('Chemweave’s window crashed');
    expect(title(['page ended: crashed', 'app fault: 0xC0000005 in example.dll+0x10'])).toBe('Chemweave closed unexpectedly');
  });
});

describe('catching errors', () => {
  it('leaves what is written beside an error, but for the first text, out of a report, and that text is fixed in each call', () => {
    const d = new Diagnostics({ store: memoryStore() });
    const quiet = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const stop = catchErrors(window, { diagnostics: d, show: () => {}, now: () => 0 });
    try { console.warn('SI structure not read', 'the new figure', said`${'the last sample'} is damaged.`, 'more of it'); } finally { stop(); quiet.mockRestore(); }
    const report = forReport(d.entries.map((e) => formatEntry(e)).join('\n'));
    expect(report).toContain('SI structure not read … Error: … is damaged. …');
    expect(report).not.toMatch(/figure|sample|more of/);
    const files = (readdirSync('src', { recursive: true }) as string[]).filter((f) => f.endsWith('.ts') && !/^cli\b/.test(f));
    const calls = files.flatMap((f) => [...readFileSync(`src/${f}`, 'utf8').matchAll(/\bconsole\.(?:warn|error)\((?!'[^']*'[,)])[^\n]{0,80}/g)].map((m) => `${f}: ${m[0]}`));
    expect(calls).toEqual([]);
  });
  it('logs uncaught errors, failed promises and console errors, and shows at most one notice per half minute', () => {
    let now = 0;
    const d = new Diagnostics({ store: memoryStore() });
    const show = vi.fn();
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    const stop = catchErrors(window, { diagnostics: d, show, now: () => now });
    window.dispatchEvent(new ErrorEvent('error', { message: 'Uncaught Error: one', error: new Error('one') }));
    const rejected = new Event('unhandledrejection') as PromiseRejectionEvent;
    Object.assign(rejected, { reason: new Error('two') });
    window.dispatchEvent(rejected);
    window.dispatchEvent(new ErrorEvent('error', { message: 'ResizeObserver loop completed with undelivered notifications.' }));
    console.error('three');
    expect(d.entries.map((e) => e.message)).toEqual(['Error: one', 'Error: two', 'three']);
    expect(show).toHaveBeenCalledTimes(1);
    now += NOTICE_GAP_MS;
    window.dispatchEvent(new ErrorEvent('error', { message: 'four', error: new Error('four') }));
    expect(show).toHaveBeenCalledTimes(2);
    stop();
    quiet.mockRestore();
  });
});
