// @vitest-environment jsdom
//
// Document mode fixes from one batch of small review findings, run in the document window (each
// describe block names what was wrong). Those that need no window are in doc-lows-1368.test.ts.

import { describe, expect, it, vi } from 'vitest';

type Field = { name: string; value?: string };
// (each window answers with what it holds, or with `reply`, after `during` ran while it was open)
const win = vi.hoisted(() => ({ reply: {} as Record<string, string>, choice: 'no', during: () => {}, asked: [] as string[] }));
vi.mock('../src/ui/ask', async (orig) => ({
  ...(await orig<object>()),
  ask: async (title: string, fields: Field[]) => { win.asked.push(title); win.during(); return { ...Object.fromEntries(fields.map((f) => [f.name, f.value ?? ''])), ...win.reply }; },
  askChoice: async (title: string) => { win.asked.push(title); win.during(); return win.choice; },
}));

import { docMode } from './doc-mode-harness';
import type { TextRun } from '../src/model';
import * as rt from '../src/richtext';
import { DocFile } from '../src/document/doc-file';
import { newDocument, objectRun, type DocText } from '../src/document/document';
import { sectionsOf } from '../src/document/sections';
import { protection } from '../src/document/protect';
import { revText, setTrackFormatting } from '../src/document/revisions';
import type { SiFinding, SiView } from '../src/si/manuscript';
import { DocSiUI, useSiLabel, type DocSiHost } from '../src/ui/doc-si';
import { DocTablesUI } from '../src/ui/doc-tables-ui';

const del = revText({ kind: 'del', author: 'Researcher', date: '2026-12-16T10:00:00Z' });
const cellTable = (...cells: string[]) => ({ kind: 'table', table: { cols: cells.map(() => 90), head: 0, rows: [cells.map((text) => ({ runs: [{ text }] }))] } });
const field = (id: string) => document.querySelector<HTMLInputElement>(id)!;
const key = (el: HTMLElement, k: string) => el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));

/** Two sections, the second showing the header of the first. */
const linked = (): Partial<DocText> => {
  const page = newDocument().page;
  return { runs: [{ text: 'First section\nSecond section' }], paras: [{}, { section: { kind: 'nextPage', page: { ...page } } } as never] };
};

describe('Header from Top while a header linked to the section before is typed into', () => {
  it('changes the section whose page it is, not the one before', async () => {
    const { dm, f } = await docMode(linked());
    (dm as never as { startHf(page: number, kind: string): boolean }).startHf(1, 'header');
    expect(f.box?.hf).toBeTruthy();
    const was = sectionsOf(f.t).map((s) => s.page.header);
    const el = field('#doc-hf-top');
    el.focus();
    el.value = '1 in';
    el.dispatchEvent(new Event('change', { bubbles: true }));
    // (1 inch is 72 points)
    expect(sectionsOf(f.t).map((s) => s.page.header)).toEqual([was[0], 72]);
    // (Undo with a header just opened takes back its opening first)
    (dm as never as { closeHf(): void }).closeHf();
    dm.run('undo');
    expect(sectionsOf(f.t).map((s) => s.page.header)).toEqual(was);
  }, 60000);
});

describe('Escape in Header from Top and Footer from Bottom', () => {
  it('puts the distance back and changes nothing; Enter applies it once', async () => {
    const { f } = await docMode({ runs: [{ text: 'Text' }], paras: [{}] });
    for (const [id, name] of [['#doc-hf-top', 'header'], ['#doc-hf-bottom', 'footer']] as const) {
      const el = field(id), was = f.t.page[name], shown = el.value;
      el.dispatchEvent(new FocusEvent('focus'));
      el.value = '1.25 in';
      key(el, 'Escape');
      el.dispatchEvent(new Event('change', { bubbles: true }));
      expect(f.t.page[name]).toBe(was);
      expect(el.value).toBe(shown);
      for (const bad of ['', 'abc', '-1 in']) {
        el.value = bad;
        key(el, 'Enter');
        expect(f.t.page[name]).toBe(was);
      }
      el.value = '1.25 in';
      key(el, 'Enter');
      expect(f.t.page[name]).toBe(90);
    }
  }, 60000);
});

describe('formatting all text with similar formatting', () => {
  it('goes over the text once, and is tracked like other formatting', async () => {
    setTrackFormatting(true);
    const runs: TextRun[] = Array.from({ length: 40 }, (_v, i) => ({ text: 'word ', ...(i % 2 ? { italic: true } : {}) }));
    const { dm, f } = await docMode({ runs, paras: [{}], track: true } as never);
    f.ed.setCaret(7);
    (dm as never as { selectSimilar(): void }).selectSimilar();
    const one = vi.spyOn(rt, 'applyStyle');
    dm.run('doc-bold');
    expect(one.mock.calls.length).toBeLessThan(3);
    one.mockRestore();
    const bold = f.t.runs.filter((r) => r.bold);
    expect(bold).toHaveLength(20);
    expect(bold.every((r) => r.italic && r.fmt)).toBe(true);
    dm.run('undo');
    expect(f.t.runs.some((r) => r.bold || r.fmt)).toBe(false);
  }, 60000);
});

describe('scrolling a document with many comments', () => {
  it('does not look for each comment\'s place again until the page is laid out again', async () => {
    const n = 30;
    const thread = (i: number) => ({ author: 'Researcher', date: '2026-12-16T10:00:00Z', text: `Note ${i}` });
    const runs = Array.from({ length: n }, (_v, i) => ({ text: `word${i} `, cmt: String(i + 1) }));
    const { dm, f } = await docMode({ runs, paras: [{}], comments: Object.fromEntries(runs.map((_r, i) => [i + 1, thread(i + 1)])) } as never);
    dm.comments.update();
    const looked = vi.spyOn((dm as never as { view: { rangeRects(a: number, b: number): unknown[] } }).view, 'rangeRects');
    for (let i = 0; i < 5; i++) dm.comments.update();
    expect(document.querySelectorAll('.doc-comments > *').length).toBeGreaterThanOrEqual(n);
    expect(looked.mock.calls.length).toBe(0);
    // (the text changed: looked for again)
    f.ed.setCaret(0);
    f.ed.type('More ');
    dm.comments.update();
    expect(looked.mock.calls.length).toBeGreaterThanOrEqual(n);
  }, 60000);
});

describe('text from the Assistant for a protected document', () => {
  it('is said not to have gone in, and the selection stays', async () => {
    for (const edit of ['comments', 'readOnly', 'forms'] as const) {
      const { dm, f } = await docMode({ runs: [{ text: 'Some text' }], paras: [{}], protect: protection(edit, '') } as never);
      f.ed.select(2, 4);
      const mark = dm.undoMark();
      expect(dm.writeText('Added', false)).toBe(false);
      expect(dm.writeText('Added', true)).toBe(false);
      expect(rt.plainText(f.t.runs)).toBe('Some text');
      expect([f.ed.start, f.ed.end]).toEqual([2, 4]);
      expect(dm.undoMark()).toBe(mark);
    }
    const { dm, f } = await docMode({ runs: [{ text: 'Some text' }], paras: [{}] });
    expect(dm.writeText('Added', false)).toBe(true);
    expect(rt.plainText(f.t.runs)).toContain('Added');
  }, 60000);
});

describe('the Use SI Value button\'s label', () => {
  const make = (text: string): DocText => ({ ...newDocument(), runs: [{ text: 'T\n' }, objectRun(2, {})], paras: [{}, {}], objects: { 2: cellTable('2a', text) } as never });
  const finding = (manuscript: string, start: number, end: number) => ({ level: 'problem', key: 'k', id: '2a', what: 'yield', manuscript, si: '85', where: '', message: '', at: { table: 2, row: 0, col: 1, start, end } }) as SiFinding;
  it('says what goes into the cell', () => {
    expect(useSiLabel(finding('80', 0, 2), make('80'))).toBe('Use 85 Here');
    expect(useSiLabel(finding('80%', 0, 3), make('80%'))).toBe('Use 85% Here');
    // (the cell changed since, or the table is gone: as the panel shows the SI's value)
    expect(useSiLabel(finding('80', 0, 2), make('70'))).toBe('Use 85% Here');
    expect(useSiLabel(finding('80', 0, 2), newDocument())).toBe('Use 85% Here');
  });
});

describe('Restrict Editing to filling in forms', () => {
  const protect = async (runs: TextRun[]) => {
    const said: string[] = [];
    const { dm, f } = await docMode({ runs, paras: [{}], objects: { 3: { kind: 'form', type: 'text', name: 'Name' } } as never }, { flash: (m: string) => { said.push(m); } });
    win.reply = { edit: 'forms', pw: '', pw2: '' };
    await (dm as never as { indexes: { restrictEditing(): Promise<void> } }).indexes.restrictEditing();
    win.reply = {};
    return { dm, f, said };
  };
  it('does not count a field deleted with Track Changes as one to fill in', async () => {
    const gone = await protect([{ text: 'Name: ' }, { ...objectRun(3, {}), rev: del }]);
    expect(gone.f.t.protect).toBeUndefined();
    expect(gone.said.join(' ')).toContain('no form fields');
    const there = await protect([{ text: 'Name: ' }, objectRun(3, {})]);
    expect(there.f.t.protect?.edit).toBe('forms');
    // (nor does Tab go to a deleted one)
    const next = (x: typeof gone) => (x.dm as never as { indexes: { nextField(back: boolean): boolean } }).indexes.nextField(false);
    expect([next(gone), next(there)]).toEqual([false, true]);
  }, 60000);
});

describe('another document shown while a window of the first is open', () => {
  const view: SiView = { title: 'Example SI', pages: new Map(), targets: [{ key: 'c1', kind: 'compound', label: '1', caption: 'Aspirin', mark: 'm1' }], data: new Map([['c1', { yield: '85' }]]) } as never;
  const table = { kind: 'table', table: { cols: [90, 90], head: 1, rows: [['Compound', 'Yield (%)'], ['1', '80']].map((row) => row.map((text) => ({ runs: [{ text, bold: true }] }))) } };
  const file = () => new DocFile({ ...newDocument(), runs: [{ text: 'T\n' }, objectRun(2, {})], paras: [{}, {}], objects: { 2: structuredClone(table) } as never, siLink: { path: 'si', title: 'Example SI' } } as never);
  const pair = () => {
    const a = file(), b = file();
    let shown = a;
    win.during = () => { shown = b; };
    return { a, b, now: () => shown };
  };

  it('Cell Margins: the table in it is left as it was', async () => {
    const { a, b, now } = pair();
    const set = vi.fn();
    const target = () => ({ id: 2, t: (now().t.objects[2] as never as typeof table).table, r: 0, c: 0 });
    const host = { file: now, target, setTable: set, inCell: () => false, focus: () => undefined, flash: () => undefined };
    win.reply = { top: '0.5 in' };
    await new DocTablesUI(host as never).cellMarginsDialog();
    win.reply = {};
    win.during = () => {};
    expect(set).not.toHaveBeenCalled();
    for (const f of [a, b]) expect((f.t.objects[2] as never as { table: { pad?: unknown } }).table.pad).toBeUndefined();
  });
  it('Check Against SI: the values found in the first are not put into it', async () => {
    const { a, b, now } = pair();
    const host = { file: now, ed: () => now().ed, insertObject: () => 1, flash: () => {}, focus: () => {}, si: () => null } as unknown as DocSiHost;
    const ui = new DocSiUI(host);
    (ui as never as { view: unknown }).view = async () => ({ link: { path: 'si', title: 'Example SI' }, view });
    win.choice = 'fix';
    await ui.showCheck();
    win.choice = 'no';
    win.during = () => {};
    expect(win.asked).toContain('Check Against SI');
    for (const f of [a, b]) expect(JSON.stringify(f.t.objects[2])).toContain('"80"');
  });
});
