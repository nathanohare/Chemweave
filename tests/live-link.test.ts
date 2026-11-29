// The live link (src/live/link.ts, the app's side; src/cli/live.ts, the MCP server's): who may use
// it, what each request does, and how the server finds and talks to the app.

import { describe, it, expect, afterEach } from 'vitest';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { handleCall, LiveSession, parseLivePrefs, assistantName, newKey, REQUEST_LIFE_MS, UNNAMED, type LiveHost, type LivePrefs } from '../src/live/link';
import { exportText, importSettings, DEFAULT_SETTINGS } from '../src/settings';
import { liveFile, callApp, NOT_ON, APP_ID, running } from '../src/cli/live';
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
    ask: async (who, canRemember) => { asked.push(canRemember ? who : `${who} (once only)`); return reply; },
    ...over,
  };
  return { h, asked, made, prefs: () => p, answerWith: (a: typeof reply) => { reply = a; } };
}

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

  it('asks the first time; Allow This Time lasts until the link is turned off', async () => {
    const t = host();
    const s = new LiveSession();
    expect((await handleCall({ client: 'Claude Code', op: 'tabs' }, t.h, s)).tabs).toHaveLength(1);
    await handleCall({ client: 'Claude Code', op: 'tabs' }, t.h, s);
    expect(t.asked).toEqual(['Claude Code']);
    expect(t.prefs().allowed).toEqual([]);
    s.clear();
    await handleCall({ client: 'Claude Code', op: 'tabs' }, t.h, s);
    expect(t.asked).toEqual(['Claude Code', 'Claude Code']);
  });

  it('remembers Always Allow in settings, per assistant', async () => {
    const t = host();
    t.answerWith('always');
    const s = new LiveSession();
    await handleCall({ client: 'Claude Desktop', op: 'tabs' }, t.h, s);
    expect(t.prefs().allowed).toEqual(['Claude Desktop']);
    s.clear();
    await handleCall({ client: 'Claude Desktop', op: 'tabs' }, t.h, s);
    expect(t.asked).toEqual(['Claude Desktop']);
    // (another assistant is asked about on its own)
    await handleCall({ client: 'Other', op: 'tabs' }, t.h, s);
    expect(t.asked).toEqual(['Claude Desktop', 'Other']);
  });

  it('refuses after Don\'t Allow without asking again; closing the question refuses only that request', async () => {
    const t = host();
    const s = new LiveSession();
    t.answerWith('closed');
    expect((await handleCall({ client: 'A', op: 'tabs' }, t.h, s)).refused).toBe(true);
    t.answerWith('deny');
    expect((await handleCall({ client: 'A', op: 'tabs' }, t.h, s)).refused).toBe(true);
    expect((await handleCall({ client: 'A', op: 'tabs' }, t.h, s)).refused).toBe(true);
    expect(t.asked).toEqual(['A', 'A']);
  });

  it('asks once for requests that arrive while the question shows', async () => {
    let answerNow: (a: 'once') => void = () => {};
    const t = host({ ask: (who) => { t.asked.push(who); return new Promise((r) => { answerNow = r; }); } });
    const s = new LiveSession();
    const both = Promise.all([handleCall({ client: 'A', op: 'tabs' }, t.h, s), handleCall({ client: 'A', op: 'tabs' }, t.h, s)]);
    await Promise.resolve();
    answerNow('once');
    const [a, b] = await both;
    expect(a.tabs).toBeTruthy();
    expect(b.tabs).toBeTruthy();
    expect(t.asked).toEqual(['A']);
  });

  it('does not carry out a request allowed after it timed out, or after the link was turned off', async () => {
    const t = host();
    const s = new LiveSession();
    const r = await handleCall({ client: 'A', op: 'insert', cdxml: '<CDXML/>' }, t.h, s, Date.now() - REQUEST_LIFE_MS - 1);
    expect(r.error).toMatch(/timed out/);
    expect(t.made).toEqual([]);
    // (allowed now, so a request sent again is done)
    expect((await handleCall({ client: 'A', op: 'insert', cdxml: '<CDXML/>' }, t.h, s)).done).toBeTruthy();
    let off = false;
    const u = host({ prefs: () => ({ on: !off, allowed: [] }), ask: async () => { off = true; return 'once'; } });
    expect((await handleCall({ client: 'B', op: 'insert', cdxml: '<CDXML/>' }, u.h, new LiveSession())).error).toMatch(/off/);
    expect(u.made).toEqual([]);
  });

  it('keeps no answer given to a question asked before the link was turned off', async () => {
    let answerNow: (a: 'always') => void = () => {};
    const t = host({ ask: () => new Promise((r) => { answerNow = r; }) });
    const s = new LiveSession();
    const waiting = handleCall({ client: 'A', op: 'tabs' }, t.h, s);
    await Promise.resolve();
    s.clear();
    answerNow('always');
    expect((await waiting).refused).toBe(true);
    expect(t.prefs().allowed).toEqual([]);
    expect(s.allowedNow.size).toBe(0);
  });

  it('asks nothing for a request it doesn\'t know, and offers no Always Allow to an assistant that gives no name', async () => {
    const t = host();
    const s = new LiveSession();
    expect((await handleCall({ client: 'A', op: 'erase' }, t.h, s)).error).toMatch(/Update Chemweave/);
    expect(t.asked).toEqual([]);
    t.answerWith('always');
    await handleCall({ op: 'tabs' }, t.h, s);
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
    expect((await handleCall({ client: 'A', op: 'read', tab: ' Notes ' }, t.h, s)).name).toBe('Notes');
    expect(await handleCall({ client: 'A', op: 'insert', cdxml: '<CDXML/>', replace: true }, t.h, s)).toEqual({ done: 'Added the drawing.' });
    expect(t.made[0]).toEqual({ op: 'insert', args: ['<CDXML/>', true, 'A'] });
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
  async function fakeApp(reply: (q: IncomingMessage, body: string) => [number, unknown]): Promise<{ file: string; port: number; seen: { headers: IncomingMessage['headers']; body: string }[] }> {
    const seen: { headers: IncomingMessage['headers']; body: string }[] = [];
    const s = createServer((q, res) => {
      let body = '';
      q.on('data', (c) => { body += c; });
      q.on('end', () => {
        seen.push({ headers: q.headers, body });
        const [status, out] = reply(q, body);
        res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(out));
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
  });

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
});
