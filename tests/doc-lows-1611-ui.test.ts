// @vitest-environment jsdom
//
// Document mode, small fixes run in the document window: inserting in a protected document, a comment
// reply without a name, captions and Make Editable's commands in cells and headers, folded headings,
// grouped figures, Clear Text Formatting, and changes made while a cell is typed into.
import { beforeEach, describe, expect, it, vi } from 'vitest';

type AskField = { name: string; value?: string; options?: { value: string; label: string }[] };
const win = vi.hoisted(() => ({ fields: [] as unknown[], reply: {} as Record<string, string>, choice: 'yes' }));
vi.mock('../src/ui/ask', async (orig) => ({
  ...(await orig<object>()),
  ask: async (_title: string, fields: AskField[]) => { win.fields = fields; return { ...Object.fromEntries(fields.map((f) => [f.name, f.value ?? ''])), ...win.reply }; },
  askChoice: async () => win.choice,
}));

const chart = vi.hoisted(() => ({ pane: null as { remove(): void } | null }));
vi.mock('../src/ui/chart-editor', async (orig) => ({ ...(await orig<object>()), openChartPane: (b: { remove(): void }) => { chart.pane = b; } }));

import { docMode, type } from './doc-mode-harness';
import type { TextRun } from '../src/model';
import * as rt from '../src/richtext';
import { COMPOUND, fieldTexts, objectOffsets, objectRun, type DocObject, type DocText } from '../src/document/document';
import { protection } from '../src/document/protect';
import { setReviewAuthor } from '../src/document/revisions';
import { docHolder } from '../src/ui/ref-holders';
import { blankRef } from '../src/document/references';
import { threadCard, type ThreadActions } from '../src/ui/comment-cards';
import { DocSiUI, type DocSiHost } from '../src/ui/doc-si';

const SLOW = 60000;
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const pic = (more: object = {}): DocObject => ({ kind: 'picture', src: PNG, w: 40, h: 30, px: { w: 40, h: 30 }, ...more }) as DocObject;
const floating = (x: number, more: object = {}) => pic({ float: { wrap: 'square', x, y: 0, group: 1, ...more } });
const table = (runs: TextRun[]): DocObject => ({ kind: 'table', table: { cols: [120], head: 0, rows: [[{ runs }]] } }) as never;
const cellRuns = (t: DocText, id: number): TextRun[] => (t.objects[id] as { table: { rows: { runs: TextRun[] }[][] } }).table.rows[0][0].runs;
type Priv = {
  startCell(id: number, r: number, c: number): boolean; startBox(id: number): boolean; startHf(page: number, kind: string): boolean;
  nav: { host: { apply(t: DocText, kind: string, para: number, moved: (p: number) => number): void } };
  insertCaption(): Promise<void>; insertToc(): Promise<void>; insertTof(): Promise<void>; compoundNumber(): Promise<void>;
  paste(e: null): Promise<void>; editChart(id: number): void; indexes: { insertIndex(): Promise<void>; insertToa(): Promise<void> };
};
const priv = (dm: unknown) => dm as Priv;
const settle = async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); };

beforeEach(() => { win.reply = {}; win.fields = []; win.choice = 'yes'; setReviewAuthor('Researcher'); });

describe('Document: inserting in a protected document', () => {
  it.each(['readOnly', 'comments', 'forms'] as const)('protected for %s leaves no unseen object and no step of Undo', async (kind) => {
    const { dm, f } = await docMode({ runs: [{ text: 'Benzene' }], paras: [{}], protect: protection(kind, '') });
    const before = f.t, edits = f.edits;
    f.ed.setCaret(3);
    dm.insertTextBox();
    dm.insertShape('rect');
    dm.run('insert-bibliography');
    for (const cmd of ['insertCaption', 'insertToc', 'insertTof'] as const) await priv(dm)[cmd]();
    await priv(dm).indexes.insertIndex();
    await priv(dm).indexes.insertToa();
    dm.run('insert-form-text');
    await settle();
    expect(f.t).toBe(before);
    expect(f.ed.canUndo).toBe(false);
    expect(f.edits).toBe(edits);
  }, SLOW);
  it('protected for tracked changes still takes a caption, as an insertion', async () => {
    const { dm, f } = await docMode({ runs: [{ text: 'Benzene' }], paras: [{}], track: true, protect: protection('trackedChanges', '') });
    await priv(dm).insertCaption();
    expect(Object.values(f.t.objects).map((o) => o.kind)).toEqual(['seq']);
  }, SLOW);
});

describe('Document: a picture paste turned away by a protected document', () => {
  it('keeps what was selected', async () => {
    const bytes = Uint8Array.from(atob(PNG.split(',')[1]), (c) => c.charCodeAt(0));
    const { dm, f } = await docMode({ runs: [{ text: 'Benzene' }], paras: [{}], protect: protection('readOnly', '') }, { readPaste: async () => ({ picture: { bytes, mime: 'image/png' } }) });
    f.ed.select(1, 4);
    await priv(dm).paste(null);
    expect([f.ed.start, f.ed.end]).toEqual([1, 4]);
  }, SLOW);
});

describe('Document: Delete Chart in a protected document', () => {
  it('says only that the document is protected', async () => {
    const flash = vi.fn();
    const { dm, f } = await docMode({ runs: [objectRun(1, {})], paras: [{}], objects: { 1: pic() } }, { flash });
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockImplementation(() => PNG);
    f.ed.setCaret(1);
    dm.run('insert-chart');
    f.ed.update({ ...f.t, protect: protection('readOnly', '') } as DocText, 'Restrict Editing');
    const before = f.t, refused = vi.spyOn(f, 'onRefused');
    flash.mockClear();
    chart.pane!.remove();
    expect(f.t).toBe(before);
    expect(refused).toHaveBeenCalled();
    expect(flash.mock.calls.filter(([m]) => /press Delete/.test(m))).toEqual([]);
  }, SLOW);
});

describe('A comment reply whose writer gave no name', () => {
  const card = (reply: ThreadActions['reply']) => {
    const none = () => undefined;
    const el = threadCard({ author: 'Researcher', date: '2026-12-01T00:00:00Z', text: 'Check this' } as never, { active: true, editing: false, actions: { edit: none, reply, removeReply: none, resolve: none, remove: none, focus: none } });
    document.body.replaceChildren(el);
    [...el.querySelectorAll('button')].find((b) => b.textContent === 'Reply')!.click();
    return el.querySelector<HTMLTextAreaElement>('textarea.cmt-input')!;
  };
  const enter = (el: HTMLElement) => el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  it('can be sent again from its box', async () => {
    const got: string[] = [];
    let named = false;
    const box = card(async (text) => { got.push(text); return named; });
    box.value = 'Done';
    enter(box);
    // (the window closes and gives the box its focus back before the answer is known)
    box.dispatchEvent(new FocusEvent('blur'));
    box.dispatchEvent(new FocusEvent('focus'));
    await settle();
    // (leaving the box alone asks nothing again)
    box.dispatchEvent(new FocusEvent('blur'));
    expect(got).toEqual(['Done']);
    named = true;
    enter(box);
    await settle();
    enter(box);
    expect(got).toEqual(['Done', 'Done']);
  });
});

describe('Document: Compound Number', () => {
  it('offers a compound whose first number was deleted while a later mention is left', async () => {
    const objects = { 1: { kind: 'seq', name: COMPOUND }, 2: { kind: 'ref', target: 1 }, 3: { kind: 'seq', name: COMPOUND } } as never;
    const { dm, f } = await docMode({ runs: [{ text: 'Ketone ' }, objectRun(2, {}), { text: ' and ester ' }, objectRun(3, {})], paras: [{}], objects });
    f.ed.setCaret(f.ed.text.length);
    win.reply = { which: '1' };
    await priv(dm).compoundNumber();
    const options = (win.fields as AskField[])[0].options!;
    expect(options.map((o) => o.label)).toEqual(['A new compound (3)', '1: …Ketone 1', '2: …Ketone 1 and ester 2']);
    // (and it is another mention of that compound that goes in)
    const shown = fieldTexts(f.t), ids = [...objectOffsets(f.t.runs).keys()];
    expect(ids.map((id) => shown.get(id))).toEqual(['1', '2', '1']);
  }, SLOW);
});

describe('Document: a heading moved in the Navigation Pane', () => {
  it('keeps the headings folded in Outline folded, and so does Undo', async () => {
    const { moveHeading } = await import('../src/document/navigation');
    const h = { style: 'Heading1' };
    const { dm, f } = await docMode({ runs: [{ text: 'One\na\nTwo\nb\nThree\nc' }], paras: [h, {}, h, {}, h, {}] });
    dm.run('view-outline');
    f.view = { ...f.view, outline: { ...f.view.outline!, collapsed: [4] } };
    const moved = moveHeading(f.t, 4, 0)!;
    priv(dm).nav.host.apply(moved.t, 'Move Heading', moved.para, moved.moved);
    expect(f.ed.text.startsWith('Three')).toBe(true);
    expect(f.view.outline!.collapsed).toEqual([0]);
    dm.run('undo');
    expect(f.view.outline!.collapsed).toEqual([4]);
  }, SLOW);
});

describe('Document: Clear Text Formatting (Ctrl+Space) with nothing selected', () => {
  it('leaves the paragraph and changes only what is typed next', async () => {
    const { dm, f, ta } = await docMode({ runs: [{ text: 'Bold words', bold: true, size: 20 }], paras: [{}] });
    const before = f.t.runs;
    f.ed.setCaret(5);
    dm.run('clear-char-formatting');
    expect(f.t.runs).toEqual(before);
    expect(f.ed.canUndo).toBe(false);
    type(ta, 'x');
    const x = f.t.runs.find((r) => r.text === 'x')!;
    expect(x.bold).toBeFalsy();
    expect(x.size).not.toBe(20);
    // in a link: what is typed is still shown as one
    f.ed.update({ ...f.t, runs: [{ text: 'site', link: 'https://example.org', color: '#0563C1', underline: true }] } as DocText, 'x');
    f.ed.setCaret(2);
    dm.run('clear-char-formatting');
    type(ta, 'y');
    expect(f.t.runs.every((r) => r.underline && r.color === '#0563C1')).toBe(true);
    f.ed.update({ ...f.t, runs: before } as DocText, 'x');
    // with words selected: those
    f.ed.select(0, 4);
    dm.run('clear-char-formatting');
    expect(f.t.runs[0].bold).toBeFalsy();
  }, SLOW);
});

describe('Document: a change from outside while a table cell is typed into', () => {
  it('Citation Style: what is typed next does not put the citation back as it was', async () => {
    const refs = [{ ...blankRef('article'), id: 'r1', title: 'A' }];
    const { dm, f, ta } = await docMode({ runs: [objectRun(1, {})], paras: [{}], references: refs as never, citeStyle: 'acs', objects: { 1: table([{ text: 'See ' }, objectRun(2, { sup: true })]), 2: { kind: 'cite', refs: ['r1'] } } as never });
    const h = docHolder('k', 'A.docx', f, () => dm.typingAgain(f));
    priv(dm).startCell(1, 0, 0);
    type(ta, 'x');
    const raised = () => cellRuns(f.t, 1).find((r) => r.obj === 2)!.sup;
    const was = !!raised();
    expect(was).toBe(true);
    h.setStyle('elsevier', {});
    expect(!!raised()).toBe(!was);
    type(ta, 'y');
    expect(!!raised()).toBe(!was);
    expect(rt.plainText(cellRuns(f.t, 1))).toContain('xy');
  }, SLOW);
  it('Update from SI: typing goes on in the text with its compound numbers', async () => {
    const { dm, f, ta } = await docMode({ runs: [objectRun(1, {})], paras: [{}], objects: { 1: table([{ text: 'Ketone ' }, { text: '12', bold: true }, { text: ' was made' }]) } as never });
    priv(dm).startCell(1, 0, 0);
    f.box!.ed.setCaret('Ketone 12 was'.length);
    const link = { path: '/x/a.chemsi', title: 'SI' };
    const view = { link, view: { targets: [{ key: 'c1', kind: 'compound', label: '12', caption: '' }], pages: new Map() } };
    const siUi = (dm as never as { siUi: DocSiUI }).siUi;
    (siUi as never as { view: () => unknown }).view = async () => view;
    await siUi.update(true, false);
    const made = cellRuns(f.t, 1).filter((r) => r.obj !== undefined).length;
    expect(made).toBe(1);
    type(ta, 'z');
    expect(cellRuns(f.t, 1).filter((r) => r.obj !== undefined).length).toBe(1);
    // (typed where the cursor was, though the number is one character now)
    expect(rt.plainText(cellRuns(f.t, 1))).toBe('Ketone \ufffc wasz made');
  }, SLOW);
});

describe('Document: Insert Caption on a figure picked in a table cell', () => {
  it('puts the caption in the cell, in one step of Undo', async () => {
    const { dm, f } = await docMode({ runs: [{ text: 'Before\n' }, objectRun(1, {})], paras: [{}, {}], objects: { 1: table([objectRun(2, {})]), 2: pic() } as never });
    const before = f.t;
    priv(dm).startCell(1, 0, 0);
    f.textEd.select(0, 1);
    dm.run('insert-caption');
    await settle();
    const runs = cellRuns(f.t, 1);
    expect(rt.plainText(runs)).toMatch(/^￼\nFigure ￼/);
    expect(rt.plainText(f.t.runs)).toBe('Before\n￼');
    const seq = Object.keys(f.t.objects).map(Number).find((id) => f.t.objects[id].kind === 'seq')!;
    expect(fieldTexts(f.t).get(seq)).toBe('1');
    expect((f.t.objects[1] as never as { table: { rows: { paras: { style?: string }[] }[][] } }).table.rows[0][0].paras[1].style).toBe('Caption');
    dm.run('undo');
    expect(f.t.objects).toEqual(before.objects);
  }, SLOW);
  it('in a footnote, which holds no number, it goes in the text as before', async () => {
    const { dm, f } = await docMode({ runs: [{ text: 'Text' }, objectRun(1, {})], paras: [{}], objects: { 1: { kind: 'note', runs: [objectRun(2, {})] }, 2: pic() } as never });
    expect(dm.goToObject(2)).toBe(true);
    dm.run('insert-caption');
    await settle();
    expect((f.t.objects[1] as { runs: TextRun[] }).runs.length).toBe(1);
    expect(rt.plainText(f.t.runs)).toContain('Figure');
  }, SLOW);
  it('above it for a scheme', async () => {
    const { dm, f } = await docMode({ runs: [objectRun(1, {})], paras: [{}], objects: { 1: table([objectRun(2, {})]), 2: pic() } as never });
    priv(dm).startCell(1, 0, 0);
    f.textEd.select(0, 1);
    win.reply = { name: 'Scheme' };
    dm.run('insert-caption');
    await settle();
    expect(rt.plainText(cellRuns(f.t, 1))).toMatch(/^Scheme ￼.*\n￼$/);
  }, SLOW);
});

describe('Document: a picture picked in a header', () => {
  it('Reset Picture resets that one, not the one picked in the text before', async () => {
    const fx = { bright: 0.3 };
    const { dm, f } = await docMode({ runs: [objectRun(1, {})], paras: [{}], objects: { 1: pic({ fx }), 2: pic({ fx }) } });
    const page = f.t;
    f.ed.update({ ...page, hf: { ...page.hf, bodies: { header: { runs: [objectRun(2, {})] } } } } as never, 'x');
    f.ed.select(0, 1);
    priv(dm).startHf(0, 'header');
    f.textEd.select(0, 1);
    expect(dm.pickedObject()).toBe(2);
    dm.run('pic-reset');
    expect((f.t.objects[2] as { fx?: object }).fx).toBeUndefined();
    expect((f.t.objects[1] as { fx?: object }).fx).toEqual(fx);
    expect(f.box?.hf).toBeTruthy();
  }, SLOW);
});

describe('Document: Wrap Text on a group', () => {
  it('changes every figure of it, in one step of Undo', async () => {
    const { dm, f } = await docMode({ runs: [objectRun(1, {}), objectRun(2, {}), { text: 'Text' }], paras: [{}], objects: { 1: floating(0), 2: floating(100) } });
    const wraps = () => [1, 2].map((id) => (f.t.objects[id] as { float: { wrap: string } }).float.wrap);
    dm.setWrap(1, 'behind');
    expect(wraps()).toEqual(['behind', 'behind']);
    dm.run('undo');
    expect(wraps()).toEqual(['square', 'square']);
    expect(f.ed.canUndo).toBe(false);
  }, SLOW);
});

describe('Document: going to an accessibility issue', () => {
  it('about a picture in a text box or note opens the box with the picture picked', async () => {
    const box = { kind: 'textbox', w: 120, runs: [{ text: 'See ' }, objectRun(3, {})], float: { wrap: 'square', x: 0, y: 0 } };
    const { dm, f } = await docMode({ runs: [objectRun(1, {}), { text: 'Text' }, objectRun(2, {})], paras: [{}], objects: { 1: box, 2: { kind: 'note', runs: [objectRun(4, {})] }, 3: pic(), 4: pic() } as never });
    expect(dm.goToObject(3)).toBe(true);
    expect([f.box?.id, dm.pickedObject()]).toEqual([1, 3]);
    expect(dm.goToObject(4)).toBe(true);
    expect([f.box?.id, dm.pickedObject()]).toEqual([2, 4]);
  }, SLOW);
});

describe('Document: Sort in a text box', () => {
  it('says why it can\'t, and leaves the text of the document alone', async () => {
    const flash = vi.fn();
    const { dm, f } = await docMode({ runs: [objectRun(1, {}), { text: 'b\na' }], paras: [{}, {}], objects: { 1: { kind: 'textbox', w: 120, runs: [{ text: 'z\ny' }], float: { wrap: 'square', x: 0, y: 0 } } } as never }, { flash });
    f.ed.selectAll();
    priv(dm).startBox(1);
    const before = f.t;
    dm.run('para-sort');
    await settle();
    expect(f.t).toBe(before);
    expect(f.box?.id).toBe(1);
    expect(String(flash.mock.calls.at(-1)?.[0])).toMatch(/^Sort is for/);
  }, SLOW);
});

describe('Document: a right-click on a picture in a text box', () => {
  it('opens the picture\'s menu, with the picture picked', async () => {
    const box = { kind: 'textbox', w: 160, runs: [{ text: 'See ' }, objectRun(3, {}), { text: ' here' }], float: { wrap: 'square', x: 0, y: 0 } };
    const { dm, f } = await docMode({ runs: [objectRun(1, {}), { text: 'Text' }], paras: [{}], objects: { 1: box, 3: pic() } as never });
    const v = (dm as unknown as { view: { scroller: HTMLElement; setZoom(z: number): void; toScreen(x: number, y: number): { x: number; y: number } } }).view;
    // (a window with room for the page, laid out before the click)
    Object.defineProperty(v.scroller, 'clientWidth', { value: 1600, configurable: true });
    Object.defineProperty(v.scroller, 'clientHeight', { value: 1200, configurable: true });
    v.setZoom(1);
    v.scroller.scrollTop = v.scroller.scrollLeft = 0;
    const o = f.layout().objects.find((x) => x.id === 3)!;
    const s = v.toScreen(o.x + o.w / 2, o.y + o.h / 2);
    v.scroller.dispatchEvent(new MouseEvent('contextmenu', { clientX: s.x, clientY: s.y, bubbles: true, cancelable: true }));
    expect([f.box?.id, dm.pickedObject()]).toEqual([1, 3]);
    expect([...document.querySelectorAll('[role="menuitem"]')].some((i) => i.textContent?.includes('Picture Format'))).toBe(true);
  }, SLOW);
});

describe('Document: a compound number whose letter follows deleted letters', () => {
  it('shows its SI link in No Markup, where the deleted letters are hidden', async () => {
    // (the number reads 1b: its old letter is tracked as deleted)
    const { dm, f } = await docMode({
      runs: [{ text: 'Ketone ' }, objectRun(2, {}), { text: 'a', rev: 'del|Researcher|2026-01-01T00:00:00Z' }, { text: 'b was' }], paras: [{}],
      siLink: { path: '/x/a.chemsi', title: 'SI' },
      objects: { 2: { kind: 'seq', name: COMPOUND, text: '1', si: { b: 'c1' } } },
    } as never);
    f.review = { mode: 'none' };
    const lay = f.layout().text;
    const g = lay.lines[0].pieces.find((x) => x.obj === 2)!;
    expect(DocSiUI.fieldAt(lay, f.t, g.x + g.w / 2, lay.lines[0].y - 2, f.gone)).toBe(2);
    expect((dm as never as { siUi: DocSiUI }).siUi.tip(2)).toMatch(/^Compound 1b/);
  }, SLOW);
});
