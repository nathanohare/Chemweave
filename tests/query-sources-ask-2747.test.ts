// @vitest-environment jsdom
//
// Queries that came with a workbook's file: a web page or another computer they name is read only once the person says so.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const app = vi.hoisted(() => ({ calls: [] as string[], asked: [] as string[], answer: false }));
vi.mock('@tauri-apps/api/core', async (orig) => ({
  ...(await orig<typeof import('@tauri-apps/api/core')>()),
  isTauri: () => true,
  invoke: async (cmd: string, args: { path?: string; url?: string }) => {
    // (a mapped drive, Z:, which only the desktop app can tell)
    if (cmd === 'path_on_network') return /^z:/i.test(args.path!);
    app.calls.push(args.url ?? args.path ?? cmd);
    return new TextEncoder().encode('Name,Yield\nAspirin,85\n').buffer;
  },
}));
vi.mock('../src/ui/confirm', async (orig) => ({ ...(await orig<typeof import('../src/ui/confirm')>()), askOpen: async (_title: string, message: string) => { app.asked.push(message); return app.answer; } }));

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
  beforeEach(() => { app.calls = []; app.asked = []; app.answer = false; });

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
