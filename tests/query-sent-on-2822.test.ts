// @vitest-environment jsdom
//
// In a browser: a query whose site sends on to another address, which a browser doesn't name, is asked about before that one is read.
import { afterEach, describe, expect, it, vi } from 'vitest';

const app = vi.hoisted(() => ({ asked: [] as string[], answers: [] as boolean[] }));
vi.mock('../src/ui/confirm', async (orig) => ({ ...(await orig<typeof import('../src/ui/confirm')>()), askOpen: async (_title: string, message: string) => { app.asked.push(message); return app.answers.shift() ?? false; } }));

import { Workbook } from '../src/sheet/workbook';
import { SheetQueries, fetchWebSource } from '../src/ui/sheet-query-ui';

afterEach(() => { vi.unstubAllGlobals(); });

describe('a web query in a browser', () => {
  it('follows a site that sends on only after a second yes', async () => {
    const calls: (string | undefined)[] = [];
    vi.stubGlobal('fetch', async (_url: string, init?: RequestInit) => {
      calls.push(init?.redirect);
      return init?.redirect === 'manual' ? { type: 'opaqueredirect', ok: false, status: 0 } : { type: 'cors', ok: true, status: 200, arrayBuffer: async () => new TextEncoder().encode('Name,Yield\nAspirin,85\n').buffer };
    });
    const wb = new Workbook(['Sheet1']);
    wb.setQueries([{ id: 1, name: 'Q1', source: { kind: 'text', file: 'https://example.org/a.csv', delimiter: 'auto' }, steps: [], table: null }]);
    const view = { wb, sheet: wb.sheets[0], commitEdit: () => true, refresh: () => {}, place: () => undefined };
    const ui = new SheetQueries({ view: view as never, flash: () => {} });
    app.answers = [true, false, true];
    expect(await ui.refresh(wb.queries[0])).toMatch(/chose not to connect/);
    expect(calls).toEqual(['manual']);
    expect(await ui.refresh(wb.queries[0])).toBeNull();
    expect(calls).toEqual(['manual', 'manual', undefined]);
    expect(app.asked.map((m) => m.split('\n')[2])).toEqual(['example.org', 'another address that example.org sends on to', 'another address that example.org sends on to']);
    // (an address the person typed is followed, as any page is)
    await fetchWebSource('https://example.org/a.csv');
    expect(calls.at(-1)).toBeUndefined();
  });
});
