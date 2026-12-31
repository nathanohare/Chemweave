// @vitest-environment jsdom
//
// The Query Editor when its source changes: what the query reads is missing from the new file, a
// slow first read of the old source, another sheet of the workbook with other headings, and Get
// Data > From Web not showing a key held in the address.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { Workbook } from '../src/sheet/workbook';
import { SheetQueries } from '../src/ui/sheet-query-ui';
import { ToolWindow } from '../src/ui/tool-window';
import { firstSteps, htmlTables, jsonTable, rawTable, type Query, type QuerySource, type QueryStep } from '../src/sheet/query';
import { writeXlsx } from '../src/io/xlsx';

const files = vi.hoisted(() => ({ next: [] as { name: string; bytes: Uint8Array }[] }));
vi.mock('../src/io/files', async (orig) => ({
  ...(await orig<typeof import('../src/io/files')>()),
  openBytesDialog: async () => {
    const f = files.next.shift();
    return f ? { name: f.name, bytes: f.bytes, ref: { kind: 'none' } } : null;
  },
}));
const answers = vi.hoisted(() => ({ next: [] as Record<string, string>[] }));
vi.mock('../src/ui/ask', async (orig) => ({ ...(await orig<typeof import('../src/ui/ask')>()), ask: async () => answers.next.shift() ?? null }));

const D = HTMLDialogElement.prototype as unknown as Record<string, unknown>;
D.show ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
D.close ??= function (this: HTMLDialogElement) { if (!this.hasAttribute('open')) return; this.removeAttribute('open'); this.dispatchEvent(new Event('close')); };

const wait = (ms = 0) => new Promise((r) => setTimeout(r, ms));
const until = async (ok: () => boolean) => { for (let i = 0; i < 200 && !ok(); i++) await wait(10); expect(ok()).toBe(true); };
const bytesOf = (t: string) => new TextEncoder().encode(t);

beforeEach(() => { vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => setTimeout(() => cb(0), 0)); });
afterEach(() => { vi.unstubAllGlobals(); ToolWindow.open?.close(); document.body.replaceChildren(); files.next = []; answers.next = []; });

const PD = [['Catalyst', 'Yield'], ['Pd', '80'], ['Ni', '60']];
const RUNS = [['Run', 'Mass'], ['1', '5'], ['2', '6']];

async function xlsx(sheets: Record<string, string[][]>): Promise<Uint8Array> {
  const wb = new Workbook(Object.keys(sheets));
  wb.build(() => Object.values(sheets).forEach((rows, i) => rows.forEach((row, r) => row.forEach((v, c) => wb.sheets[i].setInput(r, c, v)))));
  return writeXlsx(wb, { box: () => ({ w: 1, h: 1 }), picture: async () => null });
}
/** The first steps the editor makes for some rows typed in a sheet. */
const stepsFor = (rows: string[][]): QueryStep[] => firstSteps(rawTable(rows.map((r) => r.map((v) => (/^\d+$/.test(v) ? Number(v) : v)))), false);

function editor(source: QuerySource, bytes: Uint8Array | null, steps: QueryStep[], book?: Workbook) {
  const wb = new Workbook(['Sheet1']);
  wb.build(() => {});
  const flash = vi.fn();
  const view = { wb, get sheet() { return wb.sheets[wb.active]; }, sel: { range: { r1: 0, c1: 0, r2: 0, c2: 0 }, active: { r: 0, c: 0 } }, commitEdit() {}, goSheet() {}, refresh() {}, focus() {}, place: () => undefined };
  const ui = new SheetQueries({ view: view as never, flash });
  const q: Query = { id: 1, name: 'Data', source, steps, table: null };
  wb.edit('query', () => wb.setQueries([q]));
  ui.editor(q, bytes ? { bytes, ...(book ? { book } : {}) } : null, false);
  const d = ToolWindow.open!.d;
  return {
    ui, wb, flash, d,
    list: (label: string) => d.querySelector<HTMLSelectElement>(`select[aria-label="${label}"]`),
    choose: (label: string, v: string) => { const s = d.querySelector<HTMLSelectElement>(`select[aria-label="${label}"]`)!; s.value = v; s.dispatchEvent(new Event('change')); },
    heads: () => [...d.querySelectorAll('.qe-table th:not(.qe-rn)')].map((x) => x.lastChild!.textContent),
    error: () => d.querySelector('.qe-error')?.textContent ?? null,
    change: async (name: string, b: Uint8Array) => { files.next.push({ name, bytes: b }); [...d.querySelectorAll('button')].find((x) => x.textContent === 'Change Source…')!.click(); },
  };
}
const bookOf = async (bytes: Uint8Array) => (await (await import('../src/io/xlsx')).readXlsx(bytes)).book;

describe('Change Source to a file without what the query reads', () => {
  it('a workbook\'s Item shows the old sheet as not found, and the only sheet there can be chosen', async () => {
    const old = await xlsx({ 'Batch 1': PD });
    const e = editor({ kind: 'workbook', file: 'old.xlsx', item: 'sheet:Batch 1' }, old, stepsFor(PD), await bookOf(old));
    expect(e.heads()).toEqual(['Catalyst', 'Yield']);
    await e.change('new.xlsx', await xlsx({ 'Batch 2': PD }));
    await until(() => !!e.error());
    const item = e.list('Item')!;
    expect(item.value).toBe('sheet:Batch 1');
    expect(item.selectedOptions[0].disabled).toBe(true);
    expect(item.selectedOptions[0].text).toBe('Sheet Batch 1 (not found)');
    e.choose('Item', 'sheet:Batch 2');
    expect(e.error()).toBeNull();
    expect(e.heads()).toEqual(['Catalyst', 'Yield']);
    expect([...e.list('Item')!.options].map((o) => o.text)).toEqual(['Sheet Batch 2']);
  });

  it('JSON Records offers the records there are, even when there is one list of them', async () => {
    const e = editor({ kind: 'json', file: 'a.json', path: 'runs' }, bytesOf('{"runs":[{"Yield":80}]}'), []);
    expect(e.list('Records')).toBeNull();
    await e.change('b.json', bytesOf('{"results":[{"Yield":70}]}'));
    await until(() => !!e.error());
    expect(e.list('Records')!.selectedOptions[0].text).toBe('runs (not found)');
    e.choose('Records', 'results');
    expect(e.error()).toBeNull();
    expect(e.heads()).toEqual(['Yield']);
  });

  it('a web page\'s Table offers the tables there are now', () => {
    const page = '<table><tr><th>Run</th></tr><tr><td>1</td></tr></table>';
    const e = editor({ kind: 'web', url: 'https://example.org/data', table: 2 }, bytesOf(page), []);
    expect(e.list('Table')!.selectedOptions[0].text).toBe('Table 3 (not found)');
    e.choose('Table', '0');
    expect(e.error()).toBeNull();
    expect(e.heads()).toEqual(['Run']);
  });
});

describe('a slow read of the old source', () => {
  it('does not replace a file chosen with Change Source meanwhile, whether it is read or fails', async () => {
    // (yes to connecting to it)
    vi.stubGlobal('confirm', () => true);
    for (const fails of [false, true]) {
      let answer: () => void = undefined!;
      vi.stubGlobal('fetch', () => new Promise((ok, no) => { answer = () => (fails ? no(new Error('offline')) : ok({ ok: true, arrayBuffer: async () => bytesOf('Old\n1\n').buffer })); }));
      // (a file whose address is on the web stands for one that takes long to read)
      const slow = editor({ kind: 'json', file: 'https://example.org/old.json', path: '' }, null, []);
      await slow.change('new.json', bytesOf('[{"New":2}]'));
      await until(() => slow.heads().includes('New') && !!answer);
      answer();
      await wait(20);
      expect(slow.error(), String(fails)).toBeNull();
      expect(slow.heads(), String(fails)).toEqual(['New']);
      ToolWindow.open!.close();
    }
  });
});

describe('another part of the file with other headings', () => {
  it('a workbook\'s other sheet gets first steps of its own while no step was added', async () => {
    const bytes = await xlsx({ Yields: PD, Runs: RUNS });
    const e = editor({ kind: 'workbook', file: 'a.xlsx', item: 'sheet:Yields' }, bytes, stepsFor(PD), await bookOf(bytes));
    e.choose('Item', 'sheet:Runs');
    expect(e.error()).toBeNull();
    expect(e.heads()).toEqual(['Run', 'Mass']);
  });

  it('an item chosen while Change Source still reads the new file is the one shown from it', async () => {
    const old = await xlsx({ Yields: PD, Runs: RUNS });
    const e = editor({ kind: 'workbook', file: 'a.xlsx', item: 'sheet:Yields' }, old, stepsFor(PD), await bookOf(old));
    // (the engine answers the new file's first reading only once the other item is chosen)
    let answer: (() => void) | null = null, held = false;
    e.wb.chem = { structure: () => null, prop: () => null, busy: true, settled: () => (held ? Promise.resolve() : new Promise<void>((ok) => { held = true; answer = ok; })) } as never;
    await e.change('b.xlsx', await xlsx({ Yields: PD, Runs: [['Run', 'Mass', 'Purity'], ['3', '7', '99']] }));
    await until(() => !!answer);
    e.choose('Item', 'sheet:Runs');
    answer!();
    await until(() => !e.error() && e.heads().includes('Purity'));
    expect(e.heads()).toEqual(['Run', 'Mass', 'Purity']);
  });

  it('of two files given to Change Source, the last one is shown, though the first takes longer to read', async () => {
    const old = await xlsx({ Yields: PD });
    const e = editor({ kind: 'workbook', file: 'a.xlsx', item: 'sheet:Yields' }, old, stepsFor(PD), await bookOf(old));
    let answer: (() => void) | null = null;
    e.wb.chem = { structure: () => null, prop: () => null, busy: true, settled: () => (answer ? Promise.resolve() : new Promise<void>((ok) => { answer = ok; })) } as never;
    await e.change('b.xlsx', await xlsx({ Yields: [['First'], ['1']] }));
    await until(() => !!answer);
    await e.change('c.xlsx', await xlsx({ Yields: [['Second'], ['2']] }));
    await until(() => e.heads().includes('Second'));
    answer!();
    await wait(50);
    expect(e.heads()).toEqual(['Second']);
  });

  it('the same when the item is read again for its chemistry, with nothing to load until it is', async () => {
    const bytes = await xlsx({ Yields: PD, Runs: RUNS });
    const e = editor({ kind: 'workbook', file: 'a.xlsx', item: 'sheet:Yields' }, bytes, stepsFor(PD), await bookOf(bytes));
    e.wb.chem = { structure: () => null, prop: () => null } as never;
    e.choose('Item', 'sheet:Runs');
    expect(e.error()).toContain('still being read');
    await until(() => !e.error());
    expect(e.heads()).toEqual(['Run', 'Mass']);
  });

  it('and when it is changed again after that, in the list first drawn too', async () => {
    const bytes = await xlsx({ Yields: PD, Runs: RUNS, More: [['Solvent'], ['THF']] });
    const e = editor({ kind: 'workbook', file: 'a.xlsx', item: 'sheet:Yields' }, bytes, stepsFor(PD), await bookOf(bytes));
    e.wb.chem = { structure: () => null, prop: () => null } as never;
    for (const [item, heads] of [['sheet:Runs', ['Run', 'Mass']], ['sheet:More', ['Solvent']], ['sheet:Yields', ['Catalyst', 'Yield']]] as const) {
      e.choose('Item', item);
      await until(() => !e.error());
      expect(e.heads()).toEqual(heads);
    }
  });

  it('steps added by hand stay', async () => {
    const bytes = await xlsx({ Yields: PD, More: [['Catalyst', 'Yield'], ['Cu', '50']] });
    const e = editor({ kind: 'workbook', file: 'a.xlsx', item: 'sheet:Yields' }, bytes, [...stepsFor(PD), { op: 'removeColumns', cols: ['Yield'] }], await bookOf(bytes));
    e.choose('Item', 'sheet:More');
    expect(e.heads()).toEqual(['Catalyst']);
  });

  it('JSON records and a page\'s other table too', () => {
    const text = '{"a":[{"Yield":80}],"b":[{"Mass":5}]}';
    const e = editor({ kind: 'json', file: 'a.json', path: 'a' }, bytesOf(text), firstSteps(jsonTable(text, 'a'), true));
    e.choose('Records', 'b');
    expect(e.error()).toBeNull();
    expect(e.heads()).toEqual(['Mass']);
    ToolWindow.open!.close();
    const page = '<table><tr><th>Yield</th></tr><tr><td>80</td></tr></table><table><tr><th>Mass</th></tr><tr><td>5</td></tr></table>';
    const w = editor({ kind: 'web', url: 'https://example.org/data', table: 0 }, bytesOf(page), firstSteps(htmlTables(page)[0].table, true));
    w.choose('Table', '1');
    expect(w.error()).toBeNull();
    expect(w.heads()).toEqual(['Mass']);
  });
});

describe('Get Data from the web', () => {
  it('names only the site while it reads, never the address with its key', async () => {
    vi.stubGlobal('fetch', async () => ({ ok: true, arrayBuffer: async () => bytesOf('Run,Mass\n1,5\n').buffer }));
    const e = editor({ kind: 'text', file: 'a.csv', delimiter: ',' }, bytesOf('A\n1\n'), []);
    answers.next.push({ url: 'https://example.org/data.csv?api_key=SECRET' });
    await e.ui.fromWeb();
    const said = e.flash.mock.calls.map((c) => String(c[0]));
    expect(said).toContain('Reading example.org…');
    expect(said.join('\n')).not.toContain('SECRET');
  });
});
