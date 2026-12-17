// @vitest-environment jsdom
//
// Document mode fixes from one batch of review findings, run in the document window (each
// describe block names what was wrong).

import { describe, it, expect, vi } from 'vitest';

// (Insert Citation's window answers with the second reference)
// (the traced picture as made: a stand-in, its drawing recorded below)
vi.mock('../src/ui/trace', async (orig) => ({ ...(await orig<object>()), traceImage: () => ({ traced: true }) }));
// (Edit Link's window: what it was shown, answered with the text as it came)
const linkAsked = vi.hoisted(() => [] as (string | null | undefined)[]);
vi.mock('../src/ui/links-ui', async (orig) => ({ ...(await orig<object>()), askLink: async (q: { text?: string | null }) => { linkAsked.push(q.text); return { link: 'https://example.org/b', text: q.text ?? '' }; } }));
vi.mock('../src/ui/references-dialog', async (orig) => ({ ...(await orig<object>()), chooseReferences: async () => ['r-b'] }));
import { docMode } from './doc-mode-harness';
import { objectRun, type DocText } from '../src/document/document';
import { revText } from '../src/document/revisions';
import * as rt from '../src/richtext';
import type { TextRun } from '../src/model';
import { TextEditing } from '../src/text/editing';
import { DocSiUI, type DocSiHost } from '../src/ui/doc-si';

type Private = { startCell(id: number, r: number, c: number): boolean; startBox(id: number): boolean; stopBox(): void };
const rev = (kind: 'ins' | 'del') => revText({ kind, author: 'Researcher', date: '2026-12-16T10:00:00Z' });
const cellRuns = (t: DocText, id: number, r: number, c: number): TextRun[] => (t.objects[id] as { table: { rows: { runs: TextRun[] }[][] } }).table.rows[r][c].runs;

describe('Accept and Reject in a table cell', () => {
  it('decide the cell\'s change, not one selected in the text before the cell was clicked', async () => {
    const table = { cols: [100, 100], head: 0, rows: [[{ runs: [{ text: 'Yield ' }, { text: '95%', rev: rev('ins') }] }, { runs: [{ text: 'B' }] }]] };
    const { dm, f } = await docMode({ runs: [{ text: 'Body ' }, { text: 'added', rev: rev('ins') }, { text: '\n' }, objectRun(2, {})], paras: [{}, {}], objects: { 2: { kind: 'table', table } } as never });
    // the body's change selected, then the cell typed in
    f.ed.select(5, 10);
    (dm as never as Private).startCell(2, 0, 0);
    f.textEd.select(6, 9);
    dm.run('reject-change');
    expect(rt.plainText(cellRuns(f.t, 2, 0, 0))).toBe('Yield ');
    // the body's change is still there
    expect(f.t.runs.some((r) => r.rev && r.text === 'added')).toBe(true);
  }, 60000);
});

describe('a compound number\'s letter put in a table cell', () => {
  it('is typed into the cell\'s typing as it is after the number went in (the cell starts its typing again then)', () => {
    const make = (text: string) => new TextEditing({ runs: [{ text }], justify: 'left' }, { size: 10 }, (x, z) => x.length * z * 0.5, 10);
    const body = make('Body');
    const before = make('Cell ');
    const after = make('Cell \uFFFC');
    after.setCaret(6);
    let current = before;
    const host = {
      file: () => ({ ed: body, t: {} }),
      ed: () => current,
      insertObject: () => { current = after; return 5; },
      flash: () => undefined, focus: () => undefined, si: () => null,
    } as unknown as DocSiHost;
    (new DocSiUI(host) as unknown as { mention(seq: number, letters: string, key: string, link: boolean): void }).mention(5, 'a', 'k', false);
    expect(after.text).toBe('Cell \uFFFCa');
    expect(before.text).toBe('Cell ');
  });
  it('is one step of Undo with the number, in the document window (outside review)', async () => {
    const table = { cols: [100, 100], head: 0, rows: [[{ runs: [{ text: 'Cell ' }] }, { runs: [{ text: 'B' }] }]] };
    const { dm, f } = await docMode({ runs: [{ text: 'Body\n' }, objectRun(2, {})], paras: [{}, {}], objects: { 2: { kind: 'table', table } } as never });
    (dm as never as Private).startCell(2, 0, 0);
    f.textEd.setCaret(5);
    (dm.siUi as unknown as { mention(seq: number, letters: string, key: string, link: boolean): void }).mention(1, 'a', 'k', false);
    expect(rt.plainText(cellRuns(f.t, 2, 0, 0))).toBe('Cell \uFFFCa');
    dm.run('undo');
    expect(rt.plainText(cellRuns(f.t, 2, 0, 0))).toBe('Cell ');
    dm.run('redo');
    expect(rt.plainText(cellRuns(f.t, 2, 0, 0))).toBe('Cell \uFFFCa');
  }, 60000);
});

describe('Plain Text for headers and footers', () => {
  it('keeps the text of a header that held a picture, taking out only the picture', async () => {
    const { dm, f } = await docMode({ runs: [{ text: 'Body' }], paras: [{}] });
    const hf = { ...f.t.hf, header: ['Old title', '', ''] as [string, string, string], bodies: { header: { runs: [{ text: 'New title' }, objectRun(7, {}), { text: '\tDraft' }] } } };
    f.ed.update({ ...f.t, hf, objects: { ...f.t.objects, 7: { kind: 'picture', src: 'data:image/png;base64,', w: 10, h: 10 } } } as never, 'Set up');
    dm.run('hf-plain');
    expect(f.t.hf.bodies).toBeUndefined();
    expect(f.t.hf.header).toEqual(['New title', 'Draft', '']);
  }, 60000);
});

const clipEvent = (kind: string, data: Record<string, string> = {}) => {
  const set: Record<string, string> = {};
  const e = new Event(kind, { bubbles: true, cancelable: true });
  Object.defineProperty(e, 'clipboardData', { value: { setData: (k: string, v: string) => { set[k] = v; }, getData: (k: string) => data[k] ?? '' } });
  return { e, set };
};

describe('Cut and Paste in a header', () => {
  it('brings back the header\'s picture with its text', async () => {
    const { dm, f, ta } = await docMode({ runs: [{ text: 'Body' }], paras: [{}] });
    const hf = { ...f.t.hf, bodies: { header: { runs: [{ text: 'Logo ' }, objectRun(7, {}), { text: ' Lab' }] } } };
    f.ed.update({ ...f.t, hf, objects: { ...f.t.objects, 7: { kind: 'picture', src: 'data:image/png;base64,', w: 10, h: 10 } } } as never, 'Set up');
    expect((dm as never as Private & { startHf(page: number, kind: string): boolean }).startHf(0, 'header')).toBe(true);
    const ed = f.box!.ed;
    ed.select(0, ed.text.length);
    const cut = clipEvent('cut');
    ta.dispatchEvent(cut.e);
    expect(ed.t.runs.some((r) => r.obj !== undefined)).toBe(false);
    ta.dispatchEvent(clipEvent('paste', cut.set).e);
    await new Promise((r) => setTimeout(r, 0));
    const runs = f.box!.ed.t.runs;
    const id = runs.find((r) => r.obj !== undefined)?.obj;
    expect(id === undefined ? undefined : f.t.objects[id]?.kind).toBe('picture');
    expect(rt.plainText(runs.filter((r) => r.obj === undefined))).toBe('Logo  Lab');
  }, 60000);
});

describe('Insert Citation in a table cell', () => {
  it('puts a citation in the cell and leaves a citation picked in the text before as it was', async () => {
    const { blankRef } = await import('../src/document/references');
    const table = { cols: [100, 100], head: 0, rows: [[{ runs: [{ text: 'Cell' }] }, { runs: [{ text: 'B' }] }]] };
    const { dm, f } = await docMode({
      runs: [{ text: 'Body' }, objectRun(1, { sup: true }), { text: '\n' }, objectRun(2, {})], paras: [{}, {}],
      references: [blankRef('article', 'r-a'), blankRef('article', 'r-b')],
      objects: { 1: { kind: 'cite', refs: ['r-a'] }, 2: { kind: 'table', table } } as never,
    });
    // the body's citation picked, then the cell typed in
    f.ed.select(4, 5);
    (dm as never as Private).startCell(2, 0, 0);
    f.textEd.setCaret(4);
    dm.run('insert-citation');
    await vi.waitFor(() => expect(cellRuns(f.t, 2, 0, 0).some((r) => r.obj !== undefined)).toBe(true));
    expect((f.t.objects[1] as { refs: string[] }).refs).toEqual(['r-a']);
    const id = cellRuns(f.t, 2, 0, 0).find((r) => r.obj !== undefined)!.obj!;
    expect((f.t.objects[id] as { refs: string[] }).refs).toEqual(['r-b']);
  }, 60000);
});

describe('Trace on a structure made from a turned or mirrored picture', () => {
  it('draws the picture turned and flipped as it was shown, as the structures were', async () => {
    const { dm, f } = await docMode({ runs: [{ text: 'Body' }], paras: [{}] });
    const picture = { kind: 'picture', src: 'data:image/png;base64,', w: 100, h: 50, rot: 90, flipH: true };
    const o = { kind: 'drawing', contents: { atoms: [], bonds: [], captions: [], arrows: [], shapes: [] }, fromPicture: { picture, at: { x: 10, y: 20, w: 100, h: 50 }, style: 'acs', parts: [], px: { w: 100, h: 50 }, trace: { on: true } } };
    f.ed.update({ ...f.t, objects: { ...f.t.objects, 3: o } } as never, 'Set up');
    const calls: string[] = [];
    const ctx = new Proxy({}, { get: (_t, k) => (...a: unknown[]) => { calls.push(`${String(k)}(${a.filter((x) => typeof x === 'number').map((x) => Math.round((x as number) * 1000) / 1000).join(',')})`); } }) as CanvasRenderingContext2D;
    (dm as unknown as { originalPictures: string }).originalPictures = 'all';
    (dm as unknown as { paintTrace(c: CanvasRenderingContext2D, id: number, px: number, again: () => void): void }).paintTrace(ctx, 3, 1, () => undefined);
    // about the middle (60, 45): a quarter turn, mirrored left to right, drawn centred there
    expect(calls).toEqual(['save()', 'translate(60,45)', `rotate(${Math.round((Math.PI / 2) * 1000) / 1000})`, 'scale(-1,1)', 'drawImage(-50,-25,100,50)', 'restore()']);
  }, 60000);
});

describe('Paste into a header or note of a copy made in the text (review of the Cut and Paste fix)', () => {
  it('a citation copied in the text comes into a header as its number, as Insert puts none there', async () => {
    const { blankRef } = await import('../src/document/references');
    const { dm, f, ta } = await docMode({ runs: [{ text: 'As shown' }, objectRun(1, { sup: true }), { text: ' here' }], paras: [{}], references: [blankRef('article', 'r-a')], objects: { 1: { kind: 'cite', refs: ['r-a'] } } as never });
    f.ed.select(0, f.ed.text.length);
    const copy = clipEvent('copy');
    ta.dispatchEvent(copy.e);
    expect((dm as never as { startHf(page: number, kind: string): boolean }).startHf(0, 'header')).toBe(true);
    const objectsBefore = Object.keys(f.t.objects).length;
    ta.dispatchEvent(clipEvent('paste', copy.set).e);
    await vi.waitFor(() => expect(rt.plainText(f.box!.ed.t.runs)).toContain('As shown1 here'));
    expect(f.box!.ed.t.runs.some((r) => r.obj !== undefined)).toBe(false);
    expect(Object.keys(f.t.objects).length).toBe(objectsBefore);
  }, 60000);

  it('a picture copied in the text does not go into a footnote (Word keeps none there), and adds nothing unused', async () => {
    const { dm, f, ta } = await docMode({
      runs: [{ text: 'Fig ' }, objectRun(7, {}), { text: '\nBody' }, objectRun(3, { sup: true })], paras: [{}, {}],
      objects: { 7: { kind: 'picture', src: 'data:image/png;base64,', w: 10, h: 10 }, 3: { kind: 'note', runs: [{ text: '' }] } } as never,
    });
    f.ed.select(0, 5);
    const copy = clipEvent('copy');
    ta.dispatchEvent(copy.e);
    expect((dm as never as Private).startBox(3)).toBe(true);
    const objectsBefore = Object.keys(f.t.objects).length;
    ta.dispatchEvent(clipEvent('paste', copy.set).e);
    await vi.waitFor(() => expect(rt.plainText(f.box!.ed.t.runs)).toContain('Fig'));
    expect(f.box!.ed.t.runs.some((r) => r.obj !== undefined)).toBe(false);
    expect(Object.keys(f.t.objects).length).toBe(objectsBefore);
  }, 60000);
});

describe('Cut and Paste in a header (review of the fix)', () => {
  const withLogo = async (calls: Record<string, unknown> = {}, extra: TextRun[] = []) => {
    const got = await docMode({ runs: [{ text: 'Body' }], paras: [{}] }, calls);
    const { dm, f } = got;
    const hf = { ...f.t.hf, bodies: { header: { runs: [{ text: 'Logo ' }, ...extra, objectRun(7, {}), { text: ' Lab' }] } } };
    f.ed.update({ ...f.t, hf, objects: { ...f.t.objects, 7: { kind: 'picture', src: 'data:image/png;base64,', w: 10, h: 10 } } } as never, 'Set up');
    expect((dm as never as { startHf(page: number, kind: string): boolean }).startHf(0, 'header')).toBe(true);
    return got;
  };
  it('does not bring back text a tracked deletion hid when it was cut', async () => {
    const { f, ta } = await withLogo({}, [{ text: 'GONE', rev: rev('del') }]);
    f.review = { mode: 'simple' };
    const ed = f.box!.ed;
    ed.select(0, ed.text.length);
    const cut = clipEvent('cut');
    ta.dispatchEvent(cut.e);
    ta.dispatchEvent(clipEvent('paste', cut.set).e);
    await new Promise((r) => setTimeout(r, 0));
    const runs = f.box!.ed.t.runs;
    expect(runs.some((r) => r.obj !== undefined)).toBe(true);
    expect(rt.plainText(runs)).not.toContain('GONE');
  }, 60000);

  it('Paste from the menu brings the picture back as Ctrl+V does', async () => {
    let clipText = '';
    const { dm, f, ta } = await withLogo({ readPaste: async () => ({ text: clipText }) });
    const ed = f.box!.ed;
    ed.select(0, ed.text.length);
    const cut = clipEvent('cut');
    ta.dispatchEvent(cut.e);
    clipText = cut.set['text/plain'];
    await dm.paste(null);
    const id = f.box!.ed.t.runs.find((r) => r.obj !== undefined)?.obj;
    expect(id === undefined ? undefined : f.t.objects[id]?.kind).toBe('picture');
  }, 60000);

  it('Paste from the menu does not put this window\'s copy in place of another copy of the same text (another window\'s logo) (outside review)', async () => {
    let clip: { text?: string; html?: string } = {};
    const { dm, f, ta } = await withLogo({ readPaste: async () => clip });
    const ed = f.box!.ed;
    ed.select(0, ed.text.length);
    const cut = clipEvent('cut');
    ta.dispatchEvent(cut.e);
    // another window's copy of a header with the same words and another picture: the same plain text, its own HTML
    clip = { text: cut.set['text/plain'], html: '<div data-chemweave-copy="otherwindow"><p>Logo  Lab</p></div>' };
    await dm.paste(null);
    expect(f.box!.ed.t.runs.some((r) => r.obj !== undefined)).toBe(false);
    // this window's own copy, read back with its HTML: the picture comes back
    f.box!.ed.select(0, f.box!.ed.text.length);
    clip = { text: cut.set['text/plain'], html: `<meta charset="utf-8">${cut.set['text/html']}` };
    await dm.paste(null);
    const id = f.box!.ed.t.runs.find((r) => r.obj !== undefined)?.obj;
    expect(id === undefined ? undefined : f.t.objects[id]?.kind).toBe('picture');
  }, 60000);

  it('puts the text a field shows on the clipboard for other programs, not a stand-in character (outside review)', async () => {
    const { f, ta } = await withLogo();
    const ed = f.box!.ed;
    ed.select(0, ed.text.length);
    const copy = clipEvent('copy');
    ta.dispatchEvent(copy.e);
    expect(copy.set['text/plain']).toBe('Logo  Lab');
    expect(copy.set['text/html']).not.toContain('\uFFFC');
  }, 60000);

  it('Paste from the menu asks for the clipboard\'s HTML, where the browser gives it, after a copy made in a box (Claude review of the outside-review repair)', async () => {
    const asked: (boolean | undefined)[] = [];
    let clip: { text?: string; html?: string } = {};
    const { dm, f, ta } = await withLogo({ readPaste: async (_e: unknown, html?: boolean) => { asked.push(html); return clip; } });
    const ed = f.box!.ed;
    ed.select(0, ed.text.length);
    const cut = clipEvent('cut');
    ta.dispatchEvent(cut.e);
    clip = { text: cut.set['text/plain'], html: cut.set['text/html'] };
    await dm.paste(null);
    expect(asked).toEqual([true]);
  }, 60000);

  it('Ctrl+V with no copy of this window\'s own type does not take another copy of the same text for this one: its HTML\'s mark says (Claude review of the outside-review repair)', async () => {
    const { f, ta } = await withLogo();
    const ed = f.box!.ed;
    ed.select(0, ed.text.length);
    const cut = clipEvent('cut');
    ta.dispatchEvent(cut.e);
    // (a browser that keeps no own types: only the text and HTML; another window's copy of the same words)
    ta.dispatchEvent(clipEvent('paste', { 'text/plain': cut.set['text/plain'], 'text/html': '<div data-chemweave-copy="otherwindow"><p>Logo  Lab</p></div>' }).e);
    await new Promise((r) => setTimeout(r, 0));
    expect(f.box!.ed.t.runs.some((r) => r.obj !== undefined)).toBe(false);
    // this window's own copy, with its mark: the picture comes back
    f.box!.ed.select(0, f.box!.ed.text.length);
    ta.dispatchEvent(clipEvent('paste', { 'text/plain': cut.set['text/plain'], 'text/html': cut.set['text/html'] }).e);
    await vi.waitFor(() => expect(f.box!.ed.t.runs.some((r) => r.obj !== undefined && f.t.objects[r.obj]?.kind === 'picture')).toBe(true));
  }, 60000);

  it('puts the text of a header\'s page number and title fields on the clipboard for other programs (Claude review of the outside-review repair)', async () => {
    const got = await docMode({ runs: [{ text: 'Body' }], paras: [{}] });
    const { dm, f, ta } = got;
    const hf = { ...f.t.hf, bodies: { header: { runs: [objectRun(8, {}), { text: '\tPage ' }, objectRun(9, {})] } } };
    f.ed.update({ ...f.t, hf, props: { ...f.t.props, title: 'Example Report' }, objects: { ...f.t.objects, 8: { kind: 'field', code: 'title' }, 9: { kind: 'field', code: 'page' } } } as never, 'Set up');
    expect((dm as never as { startHf(page: number, kind: string): boolean }).startHf(0, 'header')).toBe(true);
    const ed = f.box!.ed;
    ed.select(0, ed.text.length);
    const copy = clipEvent('copy');
    ta.dispatchEvent(copy.e);
    expect(copy.set['text/plain']).toBe('Example Report\tPage 1');
    expect(copy.set['text/html']).toContain('Example Report');
  }, 60000);
});

describe('Cut and Paste in a note (outside review of the fix)', () => {
  it('is one step of Undo: Undo takes the pasted citation out of the note and the document, and Redo puts it back', async () => {
    const { blankRef } = await import('../src/document/references');
    const { dm, f, ta } = await docMode({
      runs: [{ text: 'Body' }, objectRun(3, { sup: true })], paras: [{}], references: [blankRef('article', 'r-a')],
      objects: { 3: { kind: 'note', runs: [{ text: 'See ' }, objectRun(4, { sup: true })] }, 4: { kind: 'cite', refs: ['r-a'] } } as never,
    });
    expect((dm as never as Private).startBox(3)).toBe(true);
    const ed = f.box!.ed;
    ed.select(0, ed.text.length);
    const copy = clipEvent('copy');
    ta.dispatchEvent(copy.e);
    f.box!.ed.setCaret(f.box!.ed.text.length);
    const objectsBefore = Object.keys(f.t.objects).length;
    ta.dispatchEvent(clipEvent('paste', copy.set).e);
    const noteRuns = () => (f.t.objects[3] as { runs: TextRun[] }).runs;
    const cites = () => noteRuns().filter((r) => r.obj !== undefined).length;
    await vi.waitFor(() => expect(cites()).toBe(2));
    expect(Object.keys(f.t.objects).length).toBe(objectsBefore + 1);
    dm.run('undo');
    expect(cites()).toBe(1);
    expect(Object.keys(f.t.objects).length).toBe(objectsBefore);
    dm.run('redo');
    expect(cites()).toBe(2);
    expect(Object.keys(f.t.objects).length).toBe(objectsBefore + 1);
  }, 60000);
});

describe('Plain Text for a header with a date (review of the fix)', () => {
  it('leaves the header as it is and says why, rather than dropping the date', async () => {
    const flash = vi.fn();
    const { dm, f } = await docMode({ runs: [{ text: 'Body' }], paras: [{}] }, { flash });
    const hf = { ...f.t.hf, bodies: { header: { runs: [{ text: 'Lab' }, objectRun(7, {}), { text: '\tPrinted ' }, objectRun(8, {})] } } };
    f.ed.update({ ...f.t, hf, objects: { ...f.t.objects, 7: { kind: 'picture', src: 'data:image/png;base64,', w: 10, h: 10 }, 8: { kind: 'field', code: 'date' } } } as never, 'Set up');
    dm.run('hf-plain');
    expect(f.t.hf.bodies?.header).toBeDefined();
    expect(flash.mock.calls.map((c) => String(c[0])).join(' ')).toContain('left as they are');
  }, 60000);
});

describe('Edit Link after the link\'s text was changed with Track Changes on', () => {
  it('shows the link\'s text as it now reads, not the deleted and new text run together', async () => {
    const L = { link: 'https://example.org/a' };
    const { dm, f } = await docMode({ runs: [{ text: 'Add ' }, { ...L, text: '5 mg', rev: rev('del') }, { ...L, text: '50 mg', rev: rev('ins') }, { text: ' now' }], paras: [{}] });
    f.ed.setCaret(10);
    dm.run('insert-link');
    await vi.waitFor(() => expect(linkAsked.length).toBeGreaterThan(0));
    // (the text left as it read: the tracked change is kept as it was, only the address changed)
    await vi.waitFor(() => expect(f.t.runs.find((r) => r.text === '50 mg')?.link).toBe('https://example.org/b'));
    expect(f.t.runs.find((r) => r.text === '5 mg')?.rev).toBeDefined();
    expect(linkAsked[0]).toBe('50 mg');
  }, 60000);
});

describe('Paste in a text box of a compound number copied there (review of the box paste)', () => {
  it('pastes another mention of the same compound, not a reference to itself', async () => {
    const { dm, f, ta } = await docMode({
      runs: [{ text: 'Body ' }, objectRun(4, {})], paras: [{}],
      objects: { 5: { kind: 'seq', name: 'Compound' }, 4: { kind: 'textbox', runs: [{ text: 'See ' }, objectRun(5, {})], paras: [{}], w: 100, h: 50, float: {} } } as never,
    });
    expect((dm as never as Private).startBox(4)).toBe(true);
    const ed = f.box!.ed;
    ed.select(0, ed.text.length);
    const copy = clipEvent('copy');
    ta.dispatchEvent(copy.e);
    ed.setCaret(ed.text.length, false);
    ta.dispatchEvent(clipEvent('paste', copy.set).e);
    await vi.waitFor(() => expect(f.box!.ed.t.runs.filter((r) => r.obj !== undefined).length).toBe(2));
    const pasted = f.box!.ed.t.runs.filter((r) => r.obj !== undefined)[1].obj!;
    expect(f.t.objects[pasted]).toEqual({ kind: 'ref', target: 5 });
  }, 60000);

  it('a reference whose caption came with the copy but not into the box points at nothing, not at an id of the other document', async () => {
    const { dm, f } = await docMode({
      runs: [{ text: 'Body ' }, objectRun(4, {})], paras: [{}],
      objects: { 4: { kind: 'textbox', runs: [{ text: '' }], paras: [{}], w: 100, h: 50, float: {} } } as never,
    });
    expect((dm as never as Private).startBox(4)).toBe(true);
    const own = { runs: [{ text: 'see ' }, objectRun(1, {})], paras: [{}], objects: { 1: { kind: 'ref', target: 2 }, 2: { kind: 'seq', name: 'Figure' } }, from: 'another', box: 'textbox' };
    (dm as never as { pasteOwnInBox(o: unknown, k: string): void }).pasteOwnInBox(own, 'textbox');
    const id = f.box!.ed.t.runs.find((r) => r.obj !== undefined)!.obj!;
    expect(f.t.objects[id]).toEqual({ kind: 'ref', target: -1 });
  }, 60000);
});
