// @vitest-environment jsdom
//
// Document mode fixes from one batch of small review findings, run in the document window (each
// describe block names what was wrong). Those that need no window are in doc-lows-1368.test.ts.

import { describe, expect, it, vi } from 'vitest';

type Field = { name: string; value?: string; options?: { value: string; label: string }[] };
// (each window answers with what it holds, or with `reply`, after `during` ran while it was open)
const win = vi.hoisted(() => ({ reply: {} as Record<string, string>, choice: 'no', during: () => {}, asked: [] as string[], fields: [] as Field[] }));
vi.mock('../src/ui/ask', async (orig) => ({
  ...(await orig<object>()),
  ask: async (title: string, fields: Field[]) => { win.asked.push(title); win.fields = fields; win.during(); return { ...Object.fromEntries(fields.map((f) => [f.name, f.value ?? ''])), ...win.reply }; },
  askChoice: async (title: string) => { win.asked.push(title); win.during(); return win.choice; },
}));

import { docMode } from './doc-mode-harness';
import type { TextRun } from '../src/model';
import * as rt from '../src/richtext';
import { DocFile } from '../src/document/doc-file';
import { COMPOUND, newDocument, objectRun, type DocText } from '../src/document/document';
import { blankRef } from '../src/document/references';
import { sectionsOf } from '../src/document/sections';
import { protection } from '../src/document/protect';
import { revText, setTrackFormatting, type ReviewView } from '../src/document/revisions';
import type { SiFinding, SiView } from '../src/si/manuscript';
import { DocSiPanel, DocSiUI, useSiLabel, type DocSiHost } from '../src/ui/doc-si';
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

describe('leaving Header from Top after typing in it', () => {
  it('for another box leaves the focus there, for nothing gives it back to the document', async () => {
    const { dm, f } = await docMode({ runs: [{ text: 'Text' }], paras: [{}] });
    const focus = vi.spyOn(dm as never as { focus(): void }, 'focus');
    const el = field('#doc-hf-top');
    // (a browser sends the change as the box loses the focus, before blur; jsdom sends none for a value set by a script)
    el.addEventListener('blur', () => { el.dispatchEvent(new Event('change', { bubbles: true })); }, { capture: true });
    const order: string[] = [];
    el.addEventListener('change', () => order.push(document.activeElement === el ? 'in' : 'leaving'));
    el.focus();
    el.value = '1 in';
    focus.mockClear();
    field('#doc-hf-bottom').focus();
    expect(order).toEqual(['leaving']);
    expect(f.t.page.header).toBe(72);
    expect(focus).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(field('#doc-hf-bottom'));
    el.focus();
    el.value = '0.75 in';
    focus.mockClear();
    el.blur();
    expect(f.t.page.header).toBe(54);
    expect(focus).toHaveBeenCalled();
  }, 60000);
});

describe('Print Selection with a caption deleted while changes are tracked', () => {
  it('numbers its fields as the markup it is printed in shows them', async () => {
    const rev = del;
    const seq = { kind: 'seq', name: 'Figure' };
    const { dm, f } = await docMode({
      runs: [{ text: 'Figure ', rev }, { text: '\uFFFC', obj: 1, rev }, { text: '\n', rev }, { text: 'Figure ' }, { text: '\uFFFC', obj: 2 }],
      paras: [{}, {}], objects: { 1: seq, 2: seq },
    } as never);
    f.ed.selectAll();
    // (the words as they are laid out to print, its numbers with them)
    const said = (review: ReviewView) => {
      const part = dm.selectionAsDoc()!, { fields } = f.layoutApart(part, review);
      return part.runs.filter((r) => !r.rev).map((r) => (r.obj !== undefined ? fields.get(r.obj) : r.text)).join('');
    };
    expect(said({ mode: 'none' })).toBe('Figure 1');
    expect(said({ mode: 'all' })).toBe('Figure 2');
    // (whatever markup the screen shows)
    f.review = { mode: 'none' };
    expect(said({ mode: 'all' })).toBe('Figure 2');
    expect(said({ mode: 'none' })).toBe('Figure 1');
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
  it('Enter with something that is no distance shows the distance again', async () => {
    const { dm, f } = await docMode({ runs: [{ text: 'Text' }], paras: [{}] });
    (dm as never as { startHf(page: number, kind: string): boolean }).startHf(0, 'header');
    for (const [id, name] of [['#doc-hf-top', 'header'], ['#doc-hf-bottom', 'footer']] as const) {
      const el = field(id), was = f.t.page[name], shown = el.value;
      expect(shown).not.toBe('');
      for (const bad of ['', 'abc', '-1 in']) {
        el.focus();
        el.value = bad;
        key(el, 'Enter');
        expect([el.value, f.t.page[name]]).toEqual([shown, was]);
      }
    }
    // (Layout ▸ Indent works the same way)
    (dm as never as { closeHf(): void }).closeHf();
    const el = field('#doc-ind-left'), shown = el.value;
    el.focus();
    el.value = 'abc';
    key(el, 'Enter');
    expect(el.value).toBe(shown);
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

describe('the Use SI Value button after the table changed', () => {
  it('says so and checks again, instead of doing nothing', async () => {
    const compounds = [['c1', '2a', '85'], ['c2', '2b', '90']] as const;
    const view = { title: 'Example SI', pages: new Map(), targets: compounds.map(([k, label]) => ({ key: k, kind: 'compound', label, caption: 'Example', mark: k })), data: new Map(compounds.map(([k, , y]) => [k, { yield: y }])) } as never as SiView;
    const rows = (...ids: string[]) => ({ kind: 'table', table: { cols: [90, 90], head: 1, rows: [['Compound', 'Yield (%)'], ...ids.map((id) => [id, '80'])].map((row) => row.map((text, i) => ({ runs: [{ text, ...(i ? {} : { bold: true }) }] }))) } });
    const f = new DocFile({ ...newDocument(), runs: [{ text: 'T\n' }, objectRun(2, {})], paras: [{}, {}], objects: { 2: rows('2a', '2b') } as never, siLink: { path: 'si', title: 'Example SI' } } as never);
    const said: string[] = [];
    const link = { path: 'si', title: 'Example SI' };
    const si = { view: async () => view, open: () => [link], openCompound: () => {}, pick: async () => null, renumber: async () => null };
    const host = { file: () => f, ed: () => f.ed, insertObject: () => 1, flash: (m: string) => { said.push(m); }, focus: () => {}, si: () => si, picture: async () => null } as never;
    const sec = document.createElement('section'), body = document.createElement('div');
    const panel = new DocSiPanel(sec, body, new DocSiUI(host), host);
    const settle = () => new Promise((r) => setTimeout(r, 5));
    (panel as never as { picked: string }).picked = 'c1';
    panel.refresh();
    await settle();
    const use = () => [...body.querySelectorAll('button')].find((b) => b.textContent?.startsWith('Use '))!;
    expect(use().textContent).toBe('Use 85 Here');
    // (sorted before the panel is drawn again)
    const old = use();
    f.ed.update({ ...f.t, objects: { 2: rows('2b', '2a') } as never }, 'Sort');
    old.click();
    expect(said.join(' ')).toContain('Not replaced');
    expect(JSON.stringify(f.t.objects[2])).not.toContain('"85"');
    await settle();
    expect(use()).not.toBe(old);
    use().click();
    expect(JSON.stringify(f.t.objects[2])).toContain('"85"');
  });
});

describe('numbers given to people in No Markup, with the first caption deleted', () => {
  const reviewed = (): Partial<DocText> => ({
    runs: [
      { text: 'Figure ', rev: del }, { ...objectRun(1, {}), rev: del }, { text: '. Old ', rev: del }, { ...objectRun(4, {}), rev: del }, { ...objectRun(6, {}), rev: del }, { text: '\n', rev: del },
      { text: 'Figure ' }, objectRun(2, {}), { text: '. New ' }, objectRun(5, {}), objectRun(7, {}),
    ],
    paras: [{}, {}],
    objects: {
      1: { kind: 'seq', name: 'Figure' }, 2: { kind: 'seq', name: 'Figure' }, 4: { kind: 'seq', name: COMPOUND }, 5: { kind: 'seq', name: COMPOUND },
      6: { kind: 'cite', refs: ['r1'] }, 7: { kind: 'cite', refs: ['r2'] },
    } as never,
    references: ['r1', 'r2'].map((id) => ({ ...blankRef(), id, title: `Title ${id}` })),
  });
  const shown = async (mode: string) => {
    const { dm, f } = await docMode(reviewed());
    f.review = { mode } as never;
    return { dm: dm as never as Record<string, (...x: unknown[]) => unknown> & { inserts: { crossReference(): Promise<void> } }, f };
  };
  const labels = () => win.fields[0].options!.map((o) => o.label);

  it('are the page\'s in copied text', async () => {
    for (const [mode, said] of [['none', 'Figure 1. New'], ['all', 'Figure 2. New']]) {
      const { dm, f } = await shown(mode);
      f.ed.select(f.ed.text.indexOf('\n') + 1, f.ed.text.length);
      const data = new Map<string, string>();
      dm.copy({ preventDefault: () => {}, clipboardData: { setData: (k: string, v: string) => data.set(k, v) } }, false);
      expect(data.get('text/plain')).toContain(said);
      expect(data.get('text/html')!.replace(/<[^>]*>/g, '')).toContain(said);
    }
  }, 60000);
  it('are the page\'s in Cross-reference and Compound Number, which leave the deleted ones out', async () => {
    const none = await shown('none');
    await none.dm.inserts.crossReference();
    expect(labels().filter((x) => x.startsWith('Caption'))).toEqual([expect.stringContaining('Figure 1. New')]);
    await none.dm.compoundNumber();
    expect(labels().slice(1).map((x) => x.split(':')[0])).toEqual(['1']);
    const all = await shown('all');
    await all.dm.inserts.crossReference();
    expect(labels().filter((x) => x.startsWith('Caption'))).toHaveLength(2);
  }, 60000);
  it('are the page\'s in Insert Citation', async () => {
    // (jsdom has no modal windows)
    HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.open = true; };
    HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) { this.open = false; this.dispatchEvent(new Event('close')); };
    for (const [mode, nums] of [['none', ['', '1']], ['all', ['1', '2']]] as const) {
      const { dm } = await shown(mode);
      const done = dm.insertCitation();
      expect([...document.querySelectorAll('.cite-row .cite-num')].map((x) => x.textContent)).toEqual(nums);
      const d = document.querySelector('.cite-list')!.closest('dialog')!;
      [...d.querySelectorAll('button')].find((b) => b.textContent === 'Cancel')!.click();
      await done;
    }
  }, 60000);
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
