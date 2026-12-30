// @vitest-environment jsdom
//
// Queries that came with a workbook's file: a web page or another computer they name is read only once the person says so.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const app = vi.hoisted(() => ({ calls: [] as string[], asked: [] as string[], answer: false as boolean | boolean[], sendsOn: {} as Record<string, string> }));
vi.mock('@tauri-apps/api/core', async (orig) => ({
  ...(await orig<typeof import('@tauri-apps/api/core')>()),
  isTauri: () => true,
  invoke: async (cmd: string, args: { path?: string; url?: string; stay?: boolean }) => {
    // (a mapped drive, Z:, which only the desktop app can tell)
    if (cmd === 'path_on_network') return /^z:|^\/Volumes\/(?:one|two)(?:\/|$)/i.test(args.path!) || args.path!.startsWith('//');
    app.calls.push(args.url ?? args.path ?? cmd);
    // (as web.rs answers: only where it is told to stay on the site)
    if (args.stay && app.sendsOn[args.url!]) throw `sent-on:${app.sendsOn[args.url!]}`;
    return new TextEncoder().encode('Name,Yield\nAspirin,85\n').buffer;
  },
}));
vi.mock('../src/ui/confirm', async (orig) => ({ ...(await orig<typeof import('../src/ui/confirm')>()), askOpen: async (_title: string, message: string) => { app.asked.push(message); return Array.isArray(app.answer) ? app.answer.shift()! : app.answer; } }));

import { Workbook } from '../src/sheet/workbook';
import type { Query, QuerySource } from '../src/sheet/query';
import { SheetQueries } from '../src/ui/sheet-query-ui';

// (jsdom shows no dialogs)
const D = HTMLDialogElement.prototype as unknown as Record<string, unknown>;
for (const k of ['show', 'showModal']) D[k] ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
D.close ??= function (this: HTMLDialogElement) { this.removeAttribute('open'); };

const text = (file: string): QuerySource => ({ kind: 'text', file, delimiter: 'auto' });
const query = (id: number, source: QuerySource): Query => ({ id, name: `Q${id}`, source, steps: [], table: null });
function made(...sources: QuerySource[]) {
  Object.assign(window, { __TAURI_INTERNALS__: { invoke: async () => null } });
  const wb = new Workbook(['Sheet1']);
  wb.setQueries(sources.map((s, i) => query(i + 1, s)));
  const view = { wb, sheet: wb.sheets[0], commitEdit: () => true, refresh: () => {}, place: () => undefined };
  return { wb, ui: new SheetQueries({ view: view as never, flash: () => {} }) };
}

describe('the sources of a workbook\'s queries', () => {
  // (on Windows, but where a test says)
  beforeEach(() => { vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (Windows NT 10.0)'); });
  afterEach(() => { vi.restoreAllMocks(); });
  beforeEach(() => { app.calls = []; app.asked = []; app.answer = false; app.sendsOn = {}; });

  it('on the web or on another computer are not read when the person says no', async () => {
    const far = [text('\\\\server\\share\\a.csv'), text('//server/share/b.csv'), text('Z:\\c.csv'), text('https://example.org/d.csv'), { kind: 'json', url: 'https://example.com/e.json?key=secret', path: '' } as QuerySource,
      { kind: 'web', url: 'https://example.net/f', table: 0 } as QuerySource, { kind: 'workbook', file: '\\\\server\\share\\g.xlsx', item: 'sheet:Sheet1' } as QuerySource, { kind: 'json', file: '\\\\server\\share\\h.json', path: '' } as QuerySource];
    const { ui, wb } = made(...far);
    const { problems } = await ui.readQueries();
    expect(app.calls).toEqual([]);
    expect(problems).toHaveLength(far.length);
    // (one question for all, with no address's key in it)
    expect(app.asked).toHaveLength(1);
    expect(app.asked[0]).toContain('example.com');
    expect(app.asked[0]).not.toContain('secret');
    for (const q of wb.queries) expect(await ui.refresh(q), q.name).toMatch(/not read/);
    expect(app.calls).toEqual([]);
    ui.editor(wb.queries[0], null, false);
    await new Promise((r) => setTimeout(r, 20));
    expect(app.calls).toEqual([]);
  });

  it('are read after a yes, which is asked for once', async () => {
    app.answer = true;
    const { ui, wb } = made(text('\\\\server\\share\\a.csv'), text('https://example.org/d.csv'));
    expect((await ui.readQueries()).problems).toEqual([]);
    expect(app.calls).toHaveLength(2);
    await ui.readQueries();
    expect(await ui.refresh(wb.queries[0])).toBeNull();
    expect(app.asked).toHaveLength(1);
  });

  it('are named by the site or server each would really reach, and one yes covers all on it', async () => {
    app.answer = true;
    const { ui, wb } = made(text('https://user@one.example.net/y?c=@'), text('https://two.example.org:81/a@b'), text('\\\\server\\share\\a.csv'), text('//SERVER/other/b.csv'), text('Z:\\c.csv'), text('https://two.example.org:81/c'));
    for (const q of wb.queries.slice(1)) expect(await ui.refresh(q)).toBeNull();
    expect(app.asked.map((m) => m.split('\n')[2])).toEqual(['two.example.org:81', '\\\\server', 'z:\\']);
    await ui.refresh(wb.queries[0]);
    expect(app.asked[3]).toContain('\none.example.net\n');
  });

  it('are all named before a yes, ten at a time', async () => {
    app.answer = true;
    const { ui } = made(...Array.from({ length: 11 }, (_, i) => text(`https://a${i}.example.org/x`)), text('https://zz.example.net/x'));
    await ui.readQueries();
    expect(app.asked).toHaveLength(2);
    expect(app.asked.join('\n')).toContain('zz.example.net');
  });

  it('two refreshes at once ask one question', async () => {
    const { ui, wb } = made(text('https://example.org/a.csv'));
    await Promise.all([ui.readQueries(), ui.readQueries(), ui.refresh(wb.queries[0])]);
    expect(app.asked).toHaveLength(1);
    expect(app.calls).toEqual([]);
  });

  it('a site that sends on to another one: that one is asked about too, and once', async () => {
    app.sendsOn = { 'https://example.org/a.csv': 'https://files.example.net/a.csv?key=secret' };
    app.answer = [true, false, true];
    const { ui, wb } = made(text('https://example.org/a.csv'));
    expect(await ui.refresh(wb.queries[0])).toMatch(/example\.org sends on to files\.example\.net, which was not read/);
    expect(app.calls).toEqual(['https://example.org/a.csv']);
    expect(await ui.refresh(wb.queries[0])).toBeNull();
    expect(await ui.refresh(wb.queries[0])).toBeNull();
    expect(app.asked.map((m) => m.split('\n')[2])).toEqual(['example.org', 'files.example.net', 'files.example.net']);
    expect(app.asked.join()).not.toContain('secret');
    expect(app.calls.filter((c) => c.includes('files.example.net'))).toHaveLength(2);
    // (one that sends on without end)
    app.answer = true;
    app.sendsOn = { 'https://example.org/a.csv': 'https://files.example.net/b', 'https://files.example.net/b': 'https://example.org/a.csv' };
    expect(await ui.refresh(wb.queries[0])).toMatch(/without end/);
  });

  it('a site sent on to is asked about once for all queries, and never for an address the person gave', async () => {
    const to = 'https://files.example.net/x';
    app.sendsOn = { 'https://example.org/a.csv': to, 'https://example.org/b.csv': to, 'https://example.org/c.csv': 'file:///x', 'https://example.com/own.csv': to };
    app.answer = [true, false, true, true];
    const { ui, wb } = made(text('https://example.org/a.csv'), text('https://example.org/b.csv'), text('https://example.org/c.csv'));
    expect((await ui.readQueries()).problems).toHaveLength(3);
    expect(app.asked.map((m) => m.split('\n')[2])).toEqual(['example.org', 'files.example.net']);
    // (the next refresh asks again)
    expect((await ui.readQueries()).problems).toEqual([expect.stringContaining("isn't on the web")]);
    expect(app.asked).toHaveLength(3);
    const own = made(), q = query(9, text('https://example.com/own.csv'));
    own.ui.editor(q, { bytes: new TextEncoder().encode('a,b\n1,2\n') } as never, true);
    own.wb.setQueries([q]);
    expect((await own.ui.readQueries()).problems).toEqual([]);
    expect(app.asked).toHaveLength(3);
  });

  it('a "//" path on Mac and Linux is a folder of this computer, and each share mounted is asked about', async () => {
    app.answer = [true, false];
    const { ui, wb } = made(text('//Volumes/one/a.csv'), text('//Volumes/one/b.csv'), text('//Volumes/two/c.csv'), text('//Users/jdoe/d.csv'));
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (Macintosh)');
    const got = [];
    for (const q of wb.queries) got.push(await ui.refresh(q) === null);
    expect(got).toEqual([true, true, false, true]);
    expect(app.asked.map((m) => m.split('\n')[2])).toEqual(['/Volumes/one', '/Volumes/two']);
  });

  it('a damaged query stops no other', async () => {
    const { ui } = made({ kind: 'text' } as QuerySource, text('C:\\data\\a.csv'));
    await ui.readQueries();
    expect(app.calls).toEqual(['C:\\data\\a.csv']);
  });

  it('on this computer are read with no question, beside one that is refused', async () => {
    const { ui } = made(text('C:\\data\\a.csv'), text('\\\\server\\share\\a.csv'));
    expect((await ui.readQueries()).problems).toHaveLength(1);
    expect(app.calls).toEqual(['C:\\data\\a.csv']);
  });

  it('that the person just gave need no question', async () => {
    const { ui, wb } = made();
    const q = query(9, text('https://example.org/new.csv'));
    ui.editor(q, { bytes: new TextEncoder().encode('a,b\n1,2\n') } as never, true);
    wb.setQueries([q]);
    expect((await ui.readQueries()).problems).toEqual([]);
    expect(app.asked).toEqual([]);
    expect(app.calls).toEqual(['https://example.org/new.csv']);
  });
});
