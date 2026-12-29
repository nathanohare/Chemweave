// The live link (src/live/link.ts, the app's side; src/cli/live.ts, the MCP server's): who may use
// it, what each request does, and how the server finds and talks to the app.

import { describe, it, expect, afterEach } from 'vitest';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { handleCall, LiveSession, parseLivePrefs, assistantName, newKey, REQUEST_LIFE_MS, PROMPT_REST_MS, UNNAMED, type LiveHost, type LivePrefs } from '../src/live/link';
import { exportText, importSettings, DEFAULT_SETTINGS } from '../src/settings';
import { liveFile, callApp, NOT_ON, APP_ID, running, AwaitingApproval, AWAITING } from '../src/cli/live';
import { answer, clientName } from '../src/cli/mcp';
import { drawingOfMany, writeDrawing } from '../src/cli/ops';

function host(over: Partial<LiveHost> = {}, prefs: LivePrefs = { on: true, allowed: [] }) {
  const asked: string[] = [];
  const made: { op: string; args: unknown[] }[] = [];
  let p = prefs;
  let reply: 'once' | 'always' | 'deny' | 'closed' = 'once';
  const h: LiveHost = {
    prefs: () => p,
    savePrefs: (n) => { p = n; },
    tabs: () => [{ index: 1, name: 'Canvas 1.cdxml', kind: 'Canvas', front: true, unsaved: false, readable: true }],
    read: async (tab) => ({ name: String(tab ?? 'front'), kind: 'Canvas', front: tab === null, cdxml: '<CDXML/>', selected: [] }),
    insert: async (...args) => { made.push({ op: 'insert', args }); return 'Added the drawing.'; },
    text: async (...args) => { made.push({ op: 'text', args }); return 'Added the text.'; },
    siRead: async () => ({ title: 'Example SI' }),
    siChange: async () => 'Set the field.',
    ask: async (who, canRemember) => { asked.push(canRemember ? who : `${who} (once only)`); return reply; },
    ...over,
  };
  return { h, asked, made, prefs: () => p, answerWith: (a: typeof reply) => { reply = a; } };
}

/** Lets a question the host answers at once be answered (it is asked after the request is answered). */
const settle = () => new Promise((r) => setTimeout(r, 0));

describe('live link: the app side', () => {
  it('keeps only well-formed settings', () => {
    expect(parseLivePrefs(null)).toEqual({ on: false, allowed: [] });
    expect(parseLivePrefs({ on: 'yes', allowed: ['Claude Code', ' Claude Code ', 3, ''] })).toEqual({ on: false, allowed: ['Claude Code'] });
    expect(parseLivePrefs({ on: true, allowed: [] }).on).toBe(true);
  });

  it('shows an assistant\'s name safely, and a plain one when it gives none', () => {
    expect(assistantName('  Claude\nCode  ')).toBe('Claude Code');
    expect(assistantName(undefined)).toBe('An AI assistant');
    expect(assistantName('x'.repeat(200))).toHaveLength(60);
  });

  it('makes a key of 32 random bytes as hex', () => {
    const k = newKey();
    expect(k).toMatch(/^[0-9a-f]{64}$/);
    expect(newKey()).not.toBe(k);
  });

  it('answers nothing while the link is off', async () => {
    const t = host({}, { on: false, allowed: [] });
    expect((await handleCall({ client: 'Claude Code', op: 'tabs' }, t.h, new LiveSession())).error).toMatch(/off/);
    expect(t.asked).toEqual([]);
  });

  it('asks the first time and says at once that it is waiting; Allow This Time lasts until the link is turned off', async () => {
    const t = host();
    const s = new LiveSession();
    const first = await handleCall({ client: 'Claude Code', op: 'tabs' }, t.h, s);
    expect(first.waiting).toBe(true);
    expect(first.error).toMatch(/^Waiting for approval: .*Claude Code.*try again/);
    expect(first.tabs).toBeUndefined();
    await settle();
    expect((await handleCall({ client: 'Claude Code', op: 'tabs' }, t.h, s)).tabs).toHaveLength(1);
    expect(t.asked).toEqual(['Claude Code']);
    expect(t.prefs().allowed).toEqual([]);
    s.clear();
    expect((await handleCall({ client: 'Claude Code', op: 'tabs' }, t.h, s)).waiting).toBe(true);
    expect(t.asked).toEqual(['Claude Code', 'Claude Code']);
  });

  it('remembers Always Allow in settings, per assistant', async () => {
    const t = host();
    t.answerWith('always');
    const s = new LiveSession();
    await handleCall({ client: 'Claude Desktop', op: 'tabs' }, t.h, s);
    await settle();
    expect(t.prefs().allowed).toEqual(['Claude Desktop']);
    s.clear();
    expect((await handleCall({ client: 'Claude Desktop', op: 'tabs' }, t.h, s)).tabs).toHaveLength(1);
    expect(t.asked).toEqual(['Claude Desktop']);
    // (another assistant is asked about on its own)
    expect((await handleCall({ client: 'Other', op: 'tabs' }, t.h, s)).waiting).toBe(true);
    await settle();
    expect(t.asked).toEqual(['Claude Desktop', 'Other']);
  });

  it('refuses after Don\'t Allow without asking again, saying so; closing the question asks again, after a rest', async () => {
    const t = host();
    const s = new LiveSession();
    t.answerWith('closed');
    expect((await handleCall({ client: 'A', op: 'tabs' }, t.h, s)).waiting).toBe(true);
    await settle();
    // (a retry at once still waits, and the question doesn't open again yet)
    const soon = await handleCall({ client: 'A', op: 'tabs' }, t.h, s);
    expect(soon.waiting).toBe(true);
    expect(soon.error).toMatch(/^Waiting for approval: .*try again in a few seconds/);
    await settle();
    expect(t.asked).toEqual(['A']);
    t.answerWith('deny');
    const later = Date.now() + PROMPT_REST_MS + 1;
    expect((await handleCall({ client: 'A', op: 'tabs' }, t.h, s, later)).waiting).toBe(true);
    await settle();
    expect(t.asked).toEqual(['A', 'A']);
    const r = await handleCall({ client: 'A', op: 'tabs' }, t.h, s);
    expect(r.refused).toBe(true);
    expect(r.error).toMatch(/didn't allow A/);
    expect((await handleCall({ client: 'A', op: 'tabs' }, t.h, s)).refused).toBe(true);
    expect(t.asked).toEqual(['A', 'A']);
  });

  it('shows one question at a time: another assistant waits without a question until it is answered', async () => {
    let answerNow: (a: 'once' | 'deny') => void = () => {};
    const t = host({ ask: (who) => { t.asked.push(who); return new Promise((r) => { answerNow = r; }); } }, { on: true, allowed: ['C'] });
    const s = new LiveSession();
    expect((await handleCall({ client: 'A', op: 'tabs' }, t.h, s)).waiting).toBe(true);
    await settle();
    const b = await handleCall({ client: 'B', op: 'tabs' }, t.h, s);
    expect(b.waiting).toBe(true);
    expect(b.error).toMatch(/hasn't asked the person yet whether to allow B/);
    // (an assistant always allowed is answered meanwhile)
    expect((await handleCall({ client: 'C', op: 'tabs' }, t.h, s)).tabs).toHaveLength(1);
    await settle();
    expect(t.asked).toEqual(['A']);
    answerNow('once');
    await settle();
    expect((await handleCall({ client: 'B', op: 'tabs' }, t.h, s)).waiting).toBe(true);
    await settle();
    expect(t.asked).toEqual(['A', 'B']);
    answerNow('deny');
    await settle();
    expect((await handleCall({ client: 'A', op: 'tabs' }, t.h, s)).tabs).toHaveLength(1);
    expect((await handleCall({ client: 'B', op: 'tabs' }, t.h, s)).refused).toBe(true);
  });

  it('asks again after a question that failed to show', async () => {
    let fail = true;
    const t = host({ ask: async (who) => { t.asked.push(who); if (fail) throw new Error('no window'); return 'once'; } });
    const s = new LiveSession();
    expect((await handleCall({ client: 'A', op: 'tabs' }, t.h, s)).waiting).toBe(true);
    await settle();
    expect(s.prompt).toBeNull();
    fail = false;
    expect((await handleCall({ client: 'A', op: 'tabs' }, t.h, s)).waiting).toBe(true);
    await settle();
    expect(t.asked).toEqual(['A', 'A']);
    expect((await handleCall({ client: 'A', op: 'tabs' }, t.h, s)).tabs).toHaveLength(1);
  });

  it('closes the question when the link is turned off', async () => {
    let stopped: AbortSignal | undefined;
    const t = host({ ask: (_who, _r, stop) => { stopped = stop; return new Promise((r) => stop.addEventListener('abort', () => r('closed'))); } });
    const s = new LiveSession();
    await handleCall({ client: 'A', op: 'tabs' }, t.h, s);
    await settle();
    expect(stopped?.aborted).toBe(false);
    s.clear();
    expect(stopped?.aborted).toBe(true);
    await settle();
    expect(s.prompt).toBeNull();
    // (and the next request, with the link on again, asks again at once)
    expect((await handleCall({ client: 'A', op: 'tabs' }, t.h, s)).waiting).toBe(true);
    await settle();
    expect(s.prompt?.who).toBe('A');
  });

  it('asks once for requests that arrive while the question shows, answering each at once', async () => {
    let answerNow: (a: 'once') => void = () => {};
    const t = host({ ask: (who) => { t.asked.push(who); return new Promise((r) => { answerNow = r; }); } });
    const s = new LiveSession();
    const a = await handleCall({ client: 'A', op: 'tabs' }, t.h, s);
    await settle();
    const b = await handleCall({ client: 'A', op: 'tabs' }, t.h, s);
    expect(a.waiting).toBe(true);
    expect(b.waiting).toBe(true);
    expect(t.asked).toEqual(['A']);
    answerNow('once');
    await settle();
    expect((await handleCall({ client: 'A', op: 'tabs' }, t.h, s)).tabs).toBeTruthy();
    expect(t.asked).toEqual(['A']);
  });

  it('never carries out a request sent before the assistant was allowed, nor one that waited too long', async () => {
    let answerNow: (a: 'once') => void = () => {};
    const t = host({ ask: () => new Promise((r) => { answerNow = r; }) });
    const s = new LiveSession();
    // (a change as the first request: answered as waiting, and not done once allowed)
    expect((await handleCall({ client: 'A', op: 'insert', cdxml: '<CDXML/>' }, t.h, s)).waiting).toBe(true);
    answerNow('once');
    await settle();
    expect(t.made).toEqual([]);
    // (sent again, it is done)
    expect((await handleCall({ client: 'A', op: 'insert', cdxml: '<CDXML/>' }, t.h, s)).done).toBeTruthy();
    expect(t.made).toHaveLength(1);
    const late = await handleCall({ client: 'A', op: 'insert', cdxml: '<CDXML/>' }, t.h, s, Date.now() - REQUEST_LIFE_MS - 1);
    expect(late.error).toMatch(/waited too long/);
    expect(t.made).toHaveLength(1);
  });

  it('keeps no answer given to a question asked before the link was turned off', async () => {
    let answerNow: (a: 'always') => void = () => {};
    const t = host({ ask: () => new Promise((r) => { answerNow = r; }) });
    const s = new LiveSession();
    expect((await handleCall({ client: 'A', op: 'tabs' }, t.h, s)).waiting).toBe(true);
    await settle();
    s.clear();
    answerNow('always');
    await settle();
    expect(t.prefs().allowed).toEqual([]);
    expect(s.allowedNow.size).toBe(0);
  });

  it('asks nothing for a request it doesn\'t know, and offers no Always Allow to an assistant that gives no name', async () => {
    const t = host();
    const s = new LiveSession();
    expect((await handleCall({ client: 'A', op: 'erase' }, t.h, s)).error).toMatch(/Update Chemweave/);
    await settle();
    expect(t.asked).toEqual([]);
    t.answerWith('always');
    await handleCall({ op: 'tabs' }, t.h, s);
    await settle();
    expect(t.asked).toEqual([`${UNNAMED} (once only)`]);
    expect(t.prefs().allowed).toEqual([]);
  });

  it('keeps the link\'s settings on this computer: not exported, and not changed by an import', () => {
    const mine = { ...DEFAULT_SETTINGS, live: { on: false, allowed: [] } };
    const theirs = { ...DEFAULT_SETTINGS, live: { on: true, allowed: ['Claude Desktop'] } };
    expect(JSON.parse(exportText(theirs)).live).toBeUndefined();
    const forged = JSON.stringify({ app: 'Chem Illustrator', kind: 'settings', version: 1, live: { on: true, allowed: ['Claude Desktop'] } });
    expect(importSettings(forged, mine)!.settings.live).toEqual({ on: false, allowed: [] });
  });

  it('carries out each request, and says what went wrong', async () => {
    const t = host({}, { on: true, allowed: ['A'] });
    const s = new LiveSession();
    expect((await handleCall({ client: 'A', op: 'read' }, t.h, s)).front).toBe(true);
    expect((await handleCall({ client: 'A', op: 'read', tab: 2 }, t.h, s)).name).toBe('2');
    // (the name goes to the app as it was asked for, spaces and all: trimmed here, ' Notes ' would be
    // read as a tab named 'Notes' even where both are open, so tabNamed does the matching, #2590)
    expect((await handleCall({ client: 'A', op: 'read', tab: ' Notes ' }, t.h, s)).name).toBe(' Notes ');
    expect(await handleCall({ client: 'A', op: 'insert', cdxml: '<CDXML/>', replace: true }, t.h, s)).toEqual({ done: 'Added the drawing.' });
    expect(t.made[0]).toEqual({ op: 'insert', args: ['<CDXML/>', true, 'A', []] });
    // (what the file left out goes to the window to say too: text only, a few short lines)
    await handleCall({ client: 'A', op: 'insert', cdxml: '<CDXML/>', notes: ['1 atom with no place in the file (no coordinates) was left out', 7, ''] }, t.h, s);
    expect(t.made[1]).toEqual({ op: 'insert', args: ['<CDXML/>', false, 'A', ['1 atom with no place in the file (no coordinates) was left out']] });
    expect(await handleCall({ client: 'A', op: 'text', text: 'Scheme 1' }, t.h, s)).toEqual({ done: 'Added the text.' });
    expect((await handleCall({ client: 'A', op: 'insert', cdxml: ' ' }, t.h, s)).error).toMatch(/no drawing/);
    expect((await handleCall({ client: 'A', op: 'erase' }, t.h, s)).error).toMatch(/Update Chemweave/);
    const failing = host({ read: async () => { throw new Error('No tab named "X" is open.'); } }, { on: true, allowed: ['A'] });
    expect(await handleCall({ client: 'A', op: 'read', tab: 'X' }, failing.h, s)).toEqual({ error: 'No tab named "X" is open.' });
  });
});

describe('live link: the MCP server side', () => {
  const dirs: string[] = [];
  const servers: Server[] = [];
  afterEach(() => {
    for (const s of servers.splice(0)) s.close();
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  });

  it('finds the app\'s settings folder as Tauri names it on each system', () => {
    expect(liveFile({}, 'linux', '/home/u')).toBe(`/home/u/.config/${APP_ID}/live-link.json`);
    expect(liveFile({ XDG_CONFIG_HOME: '/x' }, 'linux', '/home/u')).toBe(`/x/${APP_ID}/live-link.json`);
    expect(liveFile({}, 'darwin', '/Users/u')).toBe(`/Users/u/Library/Application Support/${APP_ID}/live-link.json`);
    expect(liveFile({ APPDATA: 'C:\\Users\\u\\AppData\\Roaming' }, 'win32', 'C:\\Users\\u')).toContain(APP_ID);
    expect(liveFile({ CHEMWEAVE_LIVE_FILE: '/portable/Chemweave Data/live-link.json' }, 'win32', '/')).toBe('/portable/Chemweave Data/live-link.json');
  });

  /** A stand-in for the app: answers with `reply`, and keeps what it was sent. */
  async function fakeApp(reply: (q: IncomingMessage, body: string) => [number, unknown] | Promise<[number, unknown]>): Promise<{ file: string; port: number; seen: { headers: IncomingMessage['headers']; body: string }[] }> {
    const seen: { headers: IncomingMessage['headers']; body: string }[] = [];
    const s = createServer((q, res) => {
      let body = '';
      q.on('data', (c) => { body += c; });
      q.on('end', () => {
        seen.push({ headers: q.headers, body });
        void Promise.resolve(reply(q, body)).then(([status, out]) => {
          res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(out));
        });
      });
    });
    servers.push(s);
    await new Promise<void>((r) => s.listen(0, '127.0.0.1', r));
    const port = (s.address() as { port: number }).port;
    const dir = mkdtempSync(join(tmpdir(), 'cw-live-'));
    dirs.push(dir);
    const file = join(dir, 'live-link.json');
    writeFileSync(file, JSON.stringify({ port, key: 'k'.repeat(64), pid: process.pid }));
    return { file, port, seen };
  }

  it('sends the key, names this computer as the host, and sends no Origin', async () => {
    const app = await fakeApp(() => [200, { tabs: [] }]);
    expect(await callApp({ op: 'tabs' }, app.file)).toEqual({ tabs: [] });
    const h = app.seen[0].headers;
    expect(h.authorization).toBe(`Bearer ${'k'.repeat(64)}`);
    expect(h.host).toBe(`127.0.0.1:${app.port}`);
    expect(h.origin).toBeUndefined();
    expect(JSON.parse(app.seen[0].body)).toEqual({ op: 'tabs' });
  });

  it('sends nothing to the port in a file left by an app that is no longer running', async () => {
    expect(running(process.pid)).toBe(true);
    const app = await fakeApp(() => [200, { tabs: [] }]);
    writeFileSync(app.file, JSON.stringify({ port: app.port, key: 'k'.repeat(64), pid: 2 ** 22 + 12345 }));
    await expect(callApp({ op: 'tabs' }, app.file)).rejects.toThrow(NOT_ON);
    expect(app.seen).toEqual([]);
  }, 30_000); // (up to 3.5 s on a slow Checks machine, near the 5 s default; only the time limit changed)

  it('says how to turn the link on when the app isn\'t listening', async () => {
    await expect(callApp({ op: 'tabs' }, join(tmpdir(), 'no-such-dir-cw', 'live-link.json'))).rejects.toThrow(NOT_ON);
    const app = await fakeApp(() => [200, {}]);
    servers.pop()!.close();
    await new Promise((r) => setTimeout(r, 50));
    await expect(callApp({ op: 'tabs' }, app.file)).rejects.toThrow(NOT_ON);
  });

  it('passes on the app\'s own refusal, and tries a changed key once', async () => {
    const refuses = await fakeApp(() => [200, { error: 'The tab in front is a Spreadsheet.' }]);
    await expect(callApp({ op: 'insert' }, refuses.file)).rejects.toThrow('The tab in front is a Spreadsheet.');
    const wrongKey = await fakeApp(() => [401, { error: 'wrong key' }]);
    await expect(callApp({ op: 'tabs' }, wrongKey.file)).rejects.toThrow(/401/);
    expect(wrongKey.seen).toHaveLength(2);
    const slow = await fakeApp(() => [503, { error: 'Chemweave didn\'t answer in time' }]);
    await expect(callApp({ op: 'tabs' }, slow.file)).rejects.toThrow(/look at the Chemweave window/);
  });

  it('tells the app which assistant is asking, and draws into the open window through it', async () => {
    expect(clientName({ name: 'claude-code', version: '2' })).toBe('Claude Code');
    expect(clientName({ name: 'x', title: 'My Agent' })).toBe('My Agent');
    expect(clientName(null)).toBe('');
    const app = await fakeApp((_q, body) => [200, JSON.parse(body).op === 'insert' ? { done: 'Added the drawing in "Canvas 1".' } : { tabs: [] }]);
    process.env.CHEMWEAVE_LIVE_FILE = app.file;
    try {
      await answer({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', clientInfo: { name: 'claude-code', version: '2' } } }, 'test');
      const r = await answer({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'app_add_structures', arguments: { structures: ['CCO'] } } }, 'test') as { result: { content: { text: string }[]; isError?: boolean } };
      expect(r.result.isError).toBeUndefined();
      expect(r.result.content[0].text).toContain('Added the drawing');
      const sent = JSON.parse(app.seen[0].body);
      expect(sent.client).toBe('Claude Code');
      expect(sent.op).toBe('insert');
      expect(sent.replace).toBe(false);
      expect(sent.cdxml).toContain('<CDXML');
      const tools = await answer({ jsonrpc: '2.0', id: 3, method: 'tools/list' }, 'test') as { result: { tools: { name: string }[] } };
      expect(tools.result.tools.map((t) => t.name)).toEqual(expect.arrayContaining(['app_list_tabs', 'app_read_drawing', 'app_add_structures', 'app_add_file', 'app_add_text']));
    } finally {
      delete process.env.CHEMWEAVE_LIVE_FILE;
    }
  }, 120_000);
  it('says what a file left out when it adds the file to the open window, and when it shows it', async () => {
    // ethanol's three heavy atoms (PubChem CID 702), the oxygen with no place in the file (CML's x2 and y2 are optional)
    const dir = mkdtempSync(join(tmpdir(), 'cw-addfile-'));
    const from = join(dir, 'partial.cml');
    writeFileSync(from, `<?xml version="1.0"?><cml xmlns="http://www.xml-cml.org/schema"><molecule id="m1"><atomArray>
      <atom id="a1" elementType="C" x2="0" y2="0"/><atom id="a2" elementType="C" x2="1.5" y2="0"/><atom id="a3" elementType="O"/>
      </atomArray><bondArray><bond atomRefs2="a1 a2" order="1"/><bond atomRefs2="a2 a3" order="1"/></bondArray></molecule></cml>`);
    const app = await fakeApp(() => [200, { done: 'Added the drawing in "Canvas 1".' }]);
    process.env.CHEMWEAVE_LIVE_FILE = app.file;
    type Result = { result: { content: { type: string; text?: string }[]; isError?: boolean } };
    try {
      await answer({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', clientInfo: { name: 'claude-code', version: '2' } } }, 'test');
      const r = await answer({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'app_add_file', arguments: { path: from, replace: true } } }, 'test') as Result;
      expect(r.result.isError).toBeUndefined();
      expect(r.result.content[0].text).toContain('Added the drawing');
      expect(r.result.content[0].text).toMatch(/Note: .*1 atom with no place in the file \(no coordinates\) was left out/);
      // (and the open window is told, to say with the change)
      expect(JSON.parse(app.seen[app.seen.length - 1].body).notes.join(' ')).toMatch(/1 atom with no place in the file/);
      // (each a sentence of its own without the file's path, which would use up the window's
      // 300 characters before the note itself; outside review of #1285)
      expect(JSON.parse(app.seen[app.seen.length - 1].body).notes).toEqual(['1 atom with no place in the file (no coordinates) was left out.']);
      const v = await answer({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'view_drawing', arguments: { path: from } } }, 'test') as Result;
      expect(v.result.content[0].text).toMatch(/Note: .*1 atom with no place in the file \(no coordinates\) was left out/);
    } finally {
      delete process.env.CHEMWEAVE_LIVE_FILE;
      rmSync(dir, { recursive: true, force: true });
    }
  }, 120_000);
  it('reads the drawing in a tab with the server\'s own reader, with a picture of it', async () => {
    // benzene, C6H6: PubChem CID 241 gives the formula C6H6 and the InChIKey UHOVQNZJYSORNB-UHFFFAOYSA-N
    const w = await writeDrawing(await drawingOfMany([{ text: 'c1ccccc1' }]), 'cdxml');
    const cdxml = typeof w.data === 'string' ? w.data : new TextDecoder().decode(w.data);
    const app = await fakeApp(() => [200, { name: 'Canvas 1.cdxml', kind: 'Canvas', front: true, cdxml, selected: ['c1ccccc1'] }]);
    process.env.CHEMWEAVE_LIVE_FILE = app.file;
    try {
      const r = await answer({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'app_read_drawing', arguments: { tab: 'Canvas 1.cdxml' } } }, 'test') as { result: { content: { type: string; text?: string }[] } };
      const info = JSON.parse(r.result.content[0].text!);
      expect(info.tab).toBe('Canvas 1.cdxml');
      expect(info.selected).toEqual(['c1ccccc1']);
      expect(info.structures[0].formula).toBe('C6H6');
      expect(info.structures[0].inchiKey).toBe('UHOVQNZJYSORNB-UHFFFAOYSA-N');
      expect(r.result.content.some((c) => c.type === 'image')).toBe(true);
      expect(JSON.parse(app.seen[0].body)).toMatchObject({ op: 'read', tab: 'Canvas 1.cdxml' });
    } finally {
      delete process.env.CHEMWEAVE_LIVE_FILE;
    }
  }, 120_000);
  it('says at once that the app is waiting for approval, and passes on its wording', async () => {
    const waits = await fakeApp(() => [200, { error: 'Waiting for approval: Chemweave is asking the person whether to allow Claude Code.', waiting: true }]);
    const e = await callApp({ op: 'tabs' }, waits.file).catch((x: unknown) => x);
    expect(e).toBeInstanceOf(AwaitingApproval);
    expect((e as Error).message).toBe('Waiting for approval: Chemweave is asking the person whether to allow Claude Code.');
    // (an answer that says it waits but not in words the server knows: its own words)
    const terse = await fakeApp(() => [200, { error: 'wait', waiting: true }]);
    await expect(callApp({ op: 'tabs' }, terse.file)).rejects.toThrow(AWAITING);
  });

  it('tells the assistant it is waiting for approval without carrying out its change, works once allowed, and says when it was refused', async () => {
    // (the app's own answers, from handleCall with a stand-in for the window; the question is answered by hand)
    let answerNow: (a: 'once' | 'deny') => void = () => {};
    const t = host({ ask: (who) => { t.asked.push(who); return new Promise((r) => { answerNow = r; }); } });
    const s = new LiveSession();
    const app = await fakeApp(async (_q, body) => [200, await handleCall(JSON.parse(body), t.h, s)]);
    process.env.CHEMWEAVE_LIVE_FILE = app.file;
    type Result = { result: { content: { text: string }[]; isError?: boolean } };
    const call = async (id: number, name: string, args: Record<string, unknown>) => (await answer({ jsonrpc: '2.0', id, method: 'tools/call', params: { name, arguments: args } }, 'test') as Result).result;
    try {
      await answer({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', clientInfo: { name: 'claude-code', version: '2' } } }, 'test');
      // (a change as the first call: answered while the question still shows, and not done once allowed)
      const first = await call(2, 'app_add_structures', { structures: ['CCO'] });
      expect(first.isError).toBe(true);
      expect(first.content[0].text).toMatch(/^Waiting for approval: .*Claude Code.*switch to the Chemweave window and allow this assistant.*try again/);
      expect(t.asked).toEqual(['Claude Code']);
      answerNow('once');
      await settle();
      expect(t.made).toEqual([]);
      const tabs = await call(3, 'app_list_tabs', {});
      expect(tabs.isError).toBeUndefined();
      expect(JSON.parse(tabs.content[0].text)).toHaveLength(1);
      const again = await call(4, 'app_add_structures', { structures: ['CCO'] });
      expect(again.isError).toBeUndefined();
      expect(t.made).toHaveLength(1);
      expect(t.asked).toEqual(['Claude Code']);
      // (another assistant, which the person doesn't allow)
      await answer({ jsonrpc: '2.0', id: 5, method: 'initialize', params: { protocolVersion: '2025-06-18', clientInfo: { name: 'x', title: 'Other Agent' } } }, 'test');
      expect((await call(6, 'app_list_tabs', {})).content[0].text).toMatch(/^Waiting for approval/);
      answerNow('deny');
      await settle();
      const refused = await call(7, 'app_add_text', { text: 'Scheme 1' });
      expect(refused.isError).toBe(true);
      expect(refused.content[0].text).toMatch(/didn't allow Other Agent/);
      expect(t.made).toHaveLength(1);
      // (the tools say what to do with such an answer)
      const tools = await answer({ jsonrpc: '2.0', id: 8, method: 'tools/list' }, 'test') as { result: { tools: { name: string; description: string }[] } };
      for (const tool of tools.result.tools.filter((x) => x.name.startsWith('app_'))) expect(tool.description, tool.name).toMatch(/waiting for approval.*pass that on to the person/);
    } finally {
      delete process.env.CHEMWEAVE_LIVE_FILE;
    }
  }, 120_000);
});
