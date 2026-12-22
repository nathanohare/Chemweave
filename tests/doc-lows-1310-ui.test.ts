// @vitest-environment jsdom
//
// Document mode low-severity fixes (batch 1310), run in the document window or its panels: Undo
// steps in a table cell or text box, SI references in a box, references pasted from another
// document, counts of cells dragged across, the Ruler on a list, Page Setup's limits, the
// References window's hidden rows, and commands finished after another document was shown.
// Methane (one carbon) stands for any structure; no chemistry value is checked.
import { describe, expect, it, vi } from 'vitest';

const answers = vi.hoisted(() => ({ ask: null as Record<string, string> | null, during: null as (() => void) | null, fields: null as unknown, structure: null as unknown }));
vi.mock('../src/ui/ask', async (orig) => ({ ...(await orig<object>()), ask: async (_title: string, fields: unknown) => { answers.fields = fields; answers.during?.(); return answers.ask; } }));
vi.mock('../src/ui/structure-from-name', async (orig) => ({ ...(await orig<object>()), askStructureFromName: async () => answers.structure }));
vi.mock('../src/ui/references-dialog', async (orig) => ({ ...(await orig<object>()), chooseReferences: async () => ['r-a'] }));

import { docMode, press, type } from './doc-mode-harness';
import { fieldTexts, newDocument, objectRun, usedObjects, type DocObject, type DocText } from '../src/document/document';
import { DocFile } from '../src/document/doc-file';
import { blankRef, type Reference } from '../src/document/references';
import { sectionsOf } from '../src/document/sections';
import { ReferencesDialog, type RefHolder } from '../src/ui/references-dialog';
import { DocPanel, type DocPanelHost } from '../src/ui/doc-panel';
import { FigureOffer } from '../src/ui/doc-figure-offer';
import { DocComments } from '../src/ui/doc-comments';
import { Ruler } from '../src/ui/ruler';
import { SiPreview } from '../src/ui/si-preview';
import { setReviewAuthor } from '../src/document/revisions';
import { siField, type SiView } from '../src/si/manuscript';
import type { SiTarget } from '../src/si/compile-doc';
import type { TableData, TextRun } from '../src/model';
import * as rt from '../src/richtext';

(HTMLDialogElement.prototype as unknown as { showModal: () => void }).showModal = function (this: HTMLDialogElement) { this.open = true; };
(HTMLDialogElement.prototype as unknown as { close: () => void }).close = function (this: HTMLDialogElement) { this.open = false; this.dispatchEvent(new Event('close')); };
(HTMLElement.prototype as unknown as { scrollIntoView: () => void }).scrollIntoView ??= () => {};

type Private = {
  startCell(id: number, r: number, c: number): boolean; startBox(id: number): boolean; stopBox(): void;
  insertObject(o: DocObject, kind?: string): number;
  setPictureFx(id: number, patch: object): void;
  pasteOwn(own: object): void; pasteOwnInBox(own: object, kind: string): void;
  navLevel(para: number, op: string): void; navDelete(para: number): void;
  selectSimilar(): void; updateStatus(): void; fromName(): Promise<void>; layoutCommand(what: string, v: string): boolean;
  cellRange: object | null;
};
const priv = (dm: unknown) => dm as Private;
const PNG = 'data:image/png;base64,iVBORw0KGgo=';
const methane = { atoms: [{ id: 1, x: 0, y: 0, z: 6, label: null, charge: 0, isotope: 0, just: 'auto' }], bonds: [], captions: [], arrows: [], shapes: [] };
const cell = (t: DocText, id: number, r = 0, c = 0): TextRun[] => (t.objects[id] as { table: TableData }).table.rows[r][c].runs;
const status = () => document.querySelector('#doc-status')!.textContent ?? '';
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));

describe('Undo after a picture is changed between two stretches of typing', () => {
  const picture: DocObject = { kind: 'picture', src: PNG, w: 50, h: 40 };
  it('takes back the later typing, the picture\'s change and the earlier typing one at a time, in a table cell', async () => {
    const { dm, f, ta } = await docMode({ runs: [objectRun(2, {})], paras: [{}], objects: { 2: { kind: 'table', table: { cols: [100], head: 0, rows: [[{ runs: [{ text: 'A' }, objectRun(3, {})] }]] } }, 3: picture } as never });
    priv(dm).startCell(2, 0, 0);
    f.textEd.setCaret(1);
    type(ta, 'one');
    // (a picture's alt text: a command that does not say it was made in the cell)
    f.ed.update({ ...f.t, objects: { ...f.t.objects, 3: { ...picture, alt: 'Example' } } } as DocText, 'Alt Text');
    type(ta, 'two');
    const state = () => [rt.plainText(cell(f.t, 2)).replace('\uFFFC', ''), (f.t.objects[3] as { alt?: string } | undefined)?.alt];
    expect(state()).toEqual(['Aonetwo', 'Example']);
    dm.run('undo');
    expect(state()).toEqual(['Aone', 'Example']);
    dm.run('undo');
    expect(state()).toEqual(['Aone', undefined]);
    dm.run('undo');
    expect(state()).toEqual(['A', undefined]);
    dm.run('redo'); dm.run('redo'); dm.run('redo');
    expect(state()).toEqual(['Aonetwo', 'Example']);
  }, 60000);

  it('and the same with a text box open while a chart beside it changes', async () => {
    const { dm, f, ta } = await docMode({ runs: [{ text: 'x' }, objectRun(1, {}), objectRun(3, {})], paras: [{}], objects: { 1: { kind: 'textbox', runs: [{ text: 'Box' }], w: 100 }, 3: picture } as never });
    priv(dm).startBox(1);
    type(ta, ' one');
    f.ed.update({ ...f.t, objects: { ...f.t.objects, 3: { ...picture, w: 90 } } } as DocText, 'Chart');
    type(ta, ' two');
    const state = () => [rt.plainText((f.t.objects[1] as { runs: TextRun[] }).runs), (f.t.objects[3] as { w: number }).w];
    const was = state()[0] as string;
    expect(was).toContain(' one'); expect(was).toContain(' two');
    dm.run('undo');
    expect(state()).toEqual([was.replace(' two', ''), 90]);
    dm.run('undo');
    expect(state()).toEqual([was.replace(' two', ''), 50]);
    dm.run('undo');
    expect(state()).toEqual(['Box', 50]);
  }, 60000);
});

describe('Undo of a picture\'s change while a text box inside a table cell is typed in', () => {
  it('leaves the caret in the text box', async () => {
    const picture: DocObject = { kind: 'picture', src: PNG, w: 50, h: 40 };
    const { dm, f, ta } = await docMode({ runs: [{ text: 'x' }, objectRun(2, {}), objectRun(3, {})], paras: [{}], objects: { 1: { kind: 'textbox', runs: [{ text: 'Box' }], w: 60 }, 2: { kind: 'table', table: { cols: [100], head: 0, rows: [[{ runs: [{ text: 'A' }, objectRun(1, {})] }]] } }, 3: picture } as never });
    priv(dm).startBox(1);
    type(ta, ' one');
    f.ed.update({ ...f.t, objects: { ...f.t.objects, 3: { ...picture, w: 90 } } } as DocText, 'Chart');
    dm.run('undo');
    expect((f.t.objects[3] as { w: number }).w).toBe(50);
    expect(f.box?.id).toBe(1);
  }, 60000);
});

describe('References ▸ Compound Number', () => {
  const two = { 1: { kind: 'seq', name: 'Compound' }, 2: { kind: 'seq', name: 'Compound' } };
  /** The number the dialog offers for a new compound, then the one put in. */
  const offered = async (dm: unknown, f: DocFile) => {
    const had = new Set(Object.keys(f.t.objects));
    answers.ask = { which: 'new' };
    try { await (dm as { compoundNumber(): Promise<void> }).compoundNumber(); } finally { answers.ask = null; }
    const id = Number(Object.keys(f.t.objects).find((k) => !had.has(k)));
    const label = (answers.fields as { options: { label: string }[] }[])[0].options[0].label;
    return [/\((.*)\)/.exec(label)?.[1], fieldTexts(f.t).get(id)];
  };
  it('offers the number a text box\'s place gives, not the text\'s caret\'s', async () => {
    const { dm, f } = await docMode({ runs: [{ text: 'a' }, objectRun(1, {}), objectRun(3, {}), objectRun(2, {})], paras: [{}], objects: { ...two, 3: { kind: 'textbox', runs: [{ text: 'Box' }], w: 100 } } as never });
    f.ed.setCaret(0);
    priv(dm).startBox(3);
    expect(await offered(dm, f)).toEqual(['2', '2']);
    // (a second in the same box, after the first)
    expect(await offered(dm, f)).toEqual(['3', '3']);
  }, 60000);
  it('and counts those before it in the same table cell, and in the text with a footnote typed in', async () => {
    const { dm, f } = await docMode({ runs: [objectRun(4, {}), objectRun(1, {}), { text: 'b' }, objectRun(5, {})], paras: [{}], objects: { ...two, 4: { kind: 'table', table: { cols: [100], head: 0, rows: [[{ runs: [objectRun(2, {}), { text: 'c' }] }]] } }, 5: { kind: 'note', runs: [{ text: 'N' }] } } as never });
    priv(dm).startCell(4, 0, 0);
    f.textEd.setCaret(2);
    expect(await offered(dm, f)).toEqual(['2', '2']);
    priv(dm).stopBox();
    f.ed.setCaret(3);
    priv(dm).startBox(5);
    expect(await offered(dm, f)).toEqual(['4', '4']);
  }, 60000);
});

const target: SiTarget = { key: 't:1', kind: 'table', label: 'Table S1', caption: 'Example' } as never;
const view: SiView = { title: 'Example SI', targets: [target], pages: new Map([['t:1', 'S6']]), data: new Map() };

/** References ▸ SI Reference, its label and page, at the caret. */
async function siReference(dm: unknown): Promise<void> {
  const ui = (dm as { siUi: { view: () => Promise<unknown>; insertReference(): Promise<void> } }).siUi;
  ui.view = async () => ({ link: {}, view });
  answers.ask = { key: 't:1', what: 'both' };
  try { await ui.insertReference(); } finally { answers.ask = null; }
}
/** Text with its fields as the text they show. */
const shown = (t: DocText, runs: TextRun[]) => runs.map((r) => (r.obj !== undefined && t.objects[r.obj]?.kind === 'si' ? (t.objects[r.obj] as { text: string }).text : r.obj !== undefined ? '' : r.text)).join('');

describe('References ▸ SI Reference with the caret in a text box or a note', () => {
  it('puts the label, ", page " and the page into the text box, one step of Undo', async () => {
    expect(siField('label', target, view)).toMatchObject({ kind: 'si', text: 'Table S1' });
    const { dm, f, ta } = await docMode({ runs: [{ text: 'Body' }, objectRun(1, {})], paras: [{}], objects: { 1: { kind: 'textbox', runs: [{ text: 'See ' }], w: 200 } } as never });
    priv(dm).startBox(1);
    f.textEd.setCaret(4);
    await siReference(dm);
    const box = () => shown(f.t, (f.t.objects[1] as { runs: TextRun[] }).runs);
    expect(box()).toBe('See Table S1, page S6');
    expect(shown(f.t, f.t.runs)).toBe('Body');
    type(ta, '.');
    expect(box()).toBe('See Table S1, page S6.');
    dm.run('undo');
    expect(box()).toBe('See Table S1, page S6');
    dm.run('undo');
    expect(box()).toBe('See ');
  }, 60000);
  it('puts all of it in the text when a footnote, which holds no such fields, is typed in', async () => {
    const { dm, f } = await docMode({ runs: [{ text: 'Body' }, objectRun(1, {})], paras: [{}], objects: { 1: { kind: 'note', runs: [{ text: 'Note' }] } } as never });
    f.ed.setCaret(4);
    priv(dm).startBox(1);
    await siReference(dm);
    expect(rt.plainText((f.t.objects[1] as { runs: TextRun[] }).runs)).toBe('Note');
    expect(shown(f.t, f.t.runs)).toBe('BodyTable S1, page S6');
  }, 60000);
});

describe('ribbon and keyboard commands that insert into the text, in a text box, note, cell or header', () => {
  const start = () => docMode({
    runs: [{ text: 'Body' }, objectRun(1, {}), objectRun(2, {}), objectRun(3, {}), objectRun(5, {})], paras: [{}], references: [blankRef('article', 'r-a')],
    objects: { 1: { kind: 'textbox', runs: [{ text: 'Box' }], w: 200 }, 2: { kind: 'note', runs: [{ text: 'Note' }] }, 3: { kind: 'table', table: { cols: [100], head: 0, rows: [[{ runs: [{ text: 'Cell' }] }]] } }, 5: { kind: 'seq', name: 'Figure' } } as never,
  });
  /** What kind of object each command run through the ribbon puts in, and where: the box, or the text. */
  const put = async (into: (dm: Private) => void, cmd: string, answer: Record<string, string>) => {
    const { dm, f } = await start();
    const ui = (dm as unknown as { siUi: { view: () => Promise<unknown> } }).siUi;
    ui.view = async () => ({ link: {}, view: { ...view, targets: [target, { key: 'c:1', kind: 'compound', label: '1', caption: 'Methane' }] } });
    into(priv(dm));
    const b = f.box!;
    const had = new Set(Object.keys(f.t.objects));
    answers.ask = answer;
    try {
      dm.run(cmd);
      await vi.waitFor(() => expect(Object.keys(f.t.objects).some((k) => !had.has(k))).toBe(true));
      await tick();
    } finally { answers.ask = null; }
    const id = Number(Object.keys(f.t.objects).find((k) => !had.has(k)));
    const inBody = f.t.runs.some((r) => r.obj === id);
    if (inBody) expect(f.box).toBeNull();
    else expect(f.box!.ed.t.runs.some((r) => r.obj === id) && f.box!.id === b.id).toBe(true);
    dm.run('undo');
    expect(usedObjects(f.t).has(id)).toBe(false);
    return inBody ? 'text' : 'box';
  };
  const commands: [string, Record<string, string>][] = [
    ['compound-number', { which: 'new' }], ['cross-reference', { target: 'c:5', what: 'text' }], ['si-reference', { key: 't:1', what: 'label' }],
    ['si-compound', { key: 'c:1', as: 'new' }], ['insert-field', { code: 'date', format: '', target: '' }], ['doc-property', { code: 'title' }], ['insert-date', { format: 'd MMMM yyyy', own: '', update: 'true' }],
  ];
  it('put it in the text box or table cell', async () => {
    for (const [cmd, answer] of commands) {
      expect(await put((x) => x.startBox(1), cmd, answer), `${cmd} in a box`).toBe('box');
      expect(await put((x) => x.startCell(3, 0, 0), cmd, answer), `${cmd} in a cell`).toBe('box');
    }
  }, 120000);
  it('put a field in a header, and what a note can\'t hold in the text', async () => {
    const hf = (x: Private) => { (x as unknown as { startHf(page: number, kind: string): boolean }).startHf(0, 'header'); };
    expect(await put(hf, 'insert-field', { code: 'date', format: '', target: '' })).toBe('box');
    expect(await put((x) => x.startBox(2), 'si-reference', { key: 't:1', what: 'label' })).toBe('text');
    expect(await put((x) => x.startBox(2), 'compound-number', { which: 'new' })).toBe('text');
  }, 120000);
  it('Insert Citation goes into the text box and the footnote', async () => {
    for (const id of [1, 2]) {
      const { dm, f } = await start();
      priv(dm).startBox(id);
      dm.run('insert-citation');
      await vi.waitFor(() => expect(Object.values(f.t.objects).some((o) => o.kind === 'cite')).toBe(true));
      expect((f.t.objects[id] as { runs: TextRun[] }).runs.some((r) => r.obj !== undefined && f.t.objects[r.obj]?.kind === 'cite')).toBe(true);
      expect(f.box?.id).toBe(id);
    }
  }, 60000);
});

const ref = (id: string, title: string, over: Partial<Reference> = {}): Reference => ({ ...blankRef('article', id), title, year: '2020', journal: 'J. Example', authors: ['Doe, Jane'], ...over });

describe('a citation pasted from another document', () => {
  const copied = (r: Reference, refs = [r]) => ({ runs: [{ text: 'as shown' }, objectRun(9, {})], paras: [{}], objects: { 9: { kind: 'cite', refs: [r.id] } }, references: refs, from: 'another' });
  /** The title each citation in the document cites. */
  const cites = (f: DocFile) => Object.values(f.t.objects).flatMap((o) => (o.kind === 'cite' ? o.refs.map((id) => f.t.references?.find((r) => r.id === id)?.title) : []));

  it('cites its own paper when a different one has the same id here', async () => {
    const { dm, f } = await docMode({ runs: [{ text: 'Text ' }, objectRun(1, {}), { text: ' ' }], paras: [{}], objects: { 1: { kind: 'cite', refs: ['r-1'] } } as never, references: [ref('r-1', 'Paper here')] });
    f.ed.setCaret(5);
    priv(dm).pasteOwn(copied(ref('r-1', 'Paper there', { year: '1999' })));
    expect(cites(f).sort()).toEqual(['Paper here', 'Paper there']);
    expect(f.t.references!.map((r) => r.title)).toEqual(['Paper here', 'Paper there']);
    dm.run('undo');
    expect(f.t.references!.map((r) => r.title)).toEqual(['Paper here']);
  }, 60000);
  it('uses the reference here that is the same paper, under whatever id', async () => {
    const { dm, f } = await docMode({ runs: [{ text: 'Text ' }], paras: [{}], references: [ref('r-7', 'The same paper', { doi: '10.1000/xyz123' })] });
    priv(dm).pasteOwn(copied(ref('r-1', 'The same paper', { doi: 'https://doi.org/10.1000/XYZ123' })));
    expect(f.t.references).toHaveLength(1);
    expect(cites(f)).toEqual(['The same paper']);
  }, 60000);
  it('is so in a table cell and a footnote too, and shows no other paper for one its document no longer lists', async () => {
    const objects = { 1: { kind: 'note', runs: [{ text: 'N' }] }, 2: { kind: 'table', table: { cols: [100], head: 0, rows: [[{ runs: [{ text: 'C' }] }]] } } };
    const { dm, f } = await docMode({ runs: [objectRun(1, {}), objectRun(2, {})], paras: [{}], objects: objects as never, references: [ref('r-1', 'Paper here')] });
    priv(dm).startCell(2, 0, 0);
    priv(dm).pasteOwn(copied(ref('r-1', 'Paper there', { year: '1999' })));
    expect(cites(f)).toEqual(['Paper there']);
    priv(dm).startBox(1);
    priv(dm).pasteOwnInBox(copied(ref('r-1', 'A third paper', { year: '1988' })), 'note');
    expect(cites(f).sort()).toEqual(['A third paper', 'Paper there']);
    // (cited, but gone from its document's list)
    priv(dm).stopBox();
    priv(dm).pasteOwn(copied(ref('r-1', 'x'), []));
    expect(cites(f)).not.toContain('Paper here');
  }, 60000);
});

describe('the count of words selected another way than by the caret', () => {
  const table = { cols: [100, 100], head: 0, rows: [[{ runs: [{ text: 'Benzoic acid' }] }, { runs: [{ text: 'Methanol' }] }], [{ runs: [{ text: 'one two three' }] }, { runs: [{ text: '' }] }]] };
  const wordsBox = () => [...document.querySelectorAll('.word-count tr')].find((r) => r.textContent!.startsWith('Words'))!.textContent;

  it('is the words of the table cells dragged across, in the status bar and Word Count', async () => {
    const { dm, ta } = await docMode({ runs: [{ text: 'Body text ' }, objectRun(2, {})], paras: [{}], objects: { 2: { kind: 'table', table } } as never });
    priv(dm).startCell(2, 0, 0);
    priv(dm).cellRange = { id: 2, r0: 0, c0: 0, r1: 0, c1: 1 };
    priv(dm).updateStatus();
    expect(status()).toContain('3 of 8 words');
    dm.run('word-count');
    expect(document.querySelector('.word-count')!.textContent).toContain('Word Count (selection)');
    expect(wordsBox()).toBe('Words3');
    // Escape lets the cells go: the document's count again
    press(ta, 'Escape');
    expect(status()).not.toContain(' of 8');
    // (cells the table no longer has)
    priv(dm).cellRange = { id: 2, r0: 0, c0: 0, r1: 9, c1: 9 };
    priv(dm).updateStatus();
    expect(status()).not.toContain(' of 8');
  }, 60000);
  it('is every stretch Select Text with Similar Formatting selected', async () => {
    const { dm, f } = await docMode({ runs: [{ text: 'Bold one', bold: true }, { text: ' plain ' }, { text: 'bold', bold: true }, { text: 'er plain\n' }, { text: 'Last', bold: true }], paras: [{}, {}] });
    f.ed.setCaret(2);
    priv(dm).selectSimilar();
    expect(status()).toContain('4 of 6 words');
    dm.run('word-count');
    expect(wordsBox()).toBe('Words4');
    f.ed.setCaret(1);
    expect(status()).not.toContain(' of 6');
  }, 60000);
  it('still is every stretch after they are formatted', async () => {
    const { dm, f } = await docMode({ runs: [{ text: 'Bold one', bold: true }, { text: ' plain ' }, { text: 'bold', bold: true }, { text: 'er plain\n' }, { text: 'Last', bold: true }], paras: [{}, {}] });
    f.ed.setCaret(2);
    priv(dm).selectSimilar();
    dm.run('doc-italic');
    expect(f.t.runs.filter((r) => r.italic).map((r) => r.text)).toEqual(['Bold one', 'bold', 'Last']);
    expect(status()).toContain('4 of 6 words');
  }, 60000);
});

describe('a heading with a line break in it, in the Navigation pane', () => {
  const t = { runs: [{ text: 'Long\nheading\nText\nNext' }], paras: [{ style: 'Heading1' }, { style: 'Heading1', soft: true }, {}, { style: 'Heading1' }] };
  it('is demoted and deleted whole, with its text', async () => {
    const { dm, f } = await docMode(t as never);
    priv(dm).navLevel(0, 'demote');
    expect(f.t.paras!.map((p) => p.style)).toEqual(['Heading2', 'Heading2', undefined, 'Heading1']);
    dm.run('undo');
    priv(dm).navDelete(0);
    expect(rt.plainText(f.t.runs)).toBe('Next');
  }, 60000);
  it('takes the headings under it along when demoted and promoted', async () => {
    const { dm, f } = await docMode({ runs: [{ text: 'Long\nheading\nSub\nNext' }], paras: [{ style: 'Heading1' }, { style: 'Heading1', soft: true }, { style: 'Heading2' }, { style: 'Heading1' }] } as never);
    const styles = () => f.t.paras!.map((p) => p.style);
    priv(dm).navLevel(0, 'demote');
    expect(styles()).toEqual(['Heading2', 'Heading2', 'Heading3', 'Heading1']);
    priv(dm).navLevel(0, 'promote');
    expect(styles()).toEqual(['Heading1', 'Heading1', 'Heading2', 'Heading1']);
    dm.run('undo');
    expect(styles()).toEqual(['Heading2', 'Heading2', 'Heading3', 'Heading1']);
  }, 60000);
  it('and in Outline view its mark picks and folds it, and Level changes it, whole', async () => {
    const { dm, f } = await docMode({ runs: [{ text: 'Long\nheading\nNext' }], paras: [{ style: 'Heading1' }, { style: 'Heading1', soft: true }, { style: 'Heading1' }] } as never);
    const p = dm as unknown as { pickOutline(p: number): void; outlineFold(p: number): void; setOutlineLevel(L: number): void };
    f.view = { kind: 'outline', outline: { level: 0, collapsed: [], firstLine: false, formatting: true } };
    p.pickOutline(0);
    expect(f.ed.text.slice(f.ed.start, f.ed.end)).toBe('Long\nheading');
    // (nothing under it to fold)
    p.outlineFold(0);
    expect(f.view.outline!.collapsed).toEqual([]);
    f.ed.setCaret(7);
    p.setOutlineLevel(3);
    expect(f.t.paras!.map((x) => x.style)).toEqual(['Heading3', 'Heading3', 'Heading1']);
  }, 60000);
});

describe('Structure from Name in a protected document', () => {
  it('says why nothing went in, not what the name reader noted', async () => {
    const flash = vi.fn();
    const { dm, f } = await docMode({ runs: [{ text: 'Body' }], paras: [{}] }, { flash });
    answers.structure = { contents: methane, notes: ['Read as methane.'] };
    f.t.protect = { edit: 'readOnly' } as never;
    await priv(dm).fromName();
    expect(rt.plainText(f.t.runs)).toBe('Body');
    expect(flash.mock.calls.map((c) => c[0])).not.toContain('Read as methane.');
    // (unprotected: in it goes, and the note is said)
    delete f.t.protect;
    f.ed.setCaret(0);
    await priv(dm).fromName();
    expect(rt.plainText(f.t.runs)).toBe('\uFFFCBody');
    expect(flash.mock.calls.map((c) => c[0])).toContain('Read as methane.');
  }, 60000);
});

describe('Page Setup', () => {
  const boxes = (f: DocFile) => {
    document.body.replaceChildren();
    const flash = vi.fn();
    const host = { file: () => f, picked: () => null, focus: () => {}, run: () => false, flash } as unknown as DocPanelHost;
    const body = document.createElement('div');
    document.body.append(body);
    const panel = new DocPanel(body, host);
    panel.update();
    const input = (label: string) => [...document.querySelectorAll<HTMLLabelElement>('label')].filter((x) => x.textContent!.startsWith(label)).at(-1)!.querySelector('input')!;
    const set = (label: string, v: string) => { const i = input(label); i.focus(); i.value = v; i.dispatchEvent(new Event('change', { bubbles: true })); return i.value; };
    return { set, flash };
  };
  it('refuses a page with no room between its margins, or larger than 22 in, and says why', () => {
    const f = new DocFile(newDocument());
    const { set, flash } = boxes(f);
    const page = { ...f.t.page };
    for (const [label, v] of [['Width', '2'], ['Height', '1'], ['Left margin', '7.4'], ['Top margin', '99'], ['Width', '23'], ['Height', '1000000'], ['Width', '0']]) {
      flash.mockClear();
      // (and the box shows what the page has again)
      expect(set(label, v), `${label} ${v}`).toBe({ Width: '8.5', Height: '11' }[label] ?? '1');
      expect(f.t.page, `${label} ${v}`).toEqual(page);
      expect(flash, `${label} ${v}`).toHaveBeenCalledTimes(1);
    }
    // (not a length at all: left as it was, as before)
    set('Width', 'NaN');
    expect(f.t.page).toEqual(page);
    // what fits goes in: 22 in, and margins with 0.5 in between them
    set('Width', '22');
    expect(f.t.page.w).toBe(1584);
    set('Left margin', '20.5');
    expect(f.t.page.left).toBe(1476);
  });
  it('refuses Orientation for the whole document when one section has no room turned, and turns none', () => {
    const t = newDocument();
    const second = { ...t.page, w: 612, h: 200, left: 72, right: 72, top: 60, bottom: 60 };
    t.runs = [{ text: 'One\nTwo' }];
    t.paras = [{}, { section: { kind: 'nextPage', page: { ...second, w: 200, h: 612, left: 20, right: 20, top: 100, bottom: 100 } } }] as never;
    const f = new DocFile(t);
    const { flash } = boxes(f);
    const pick = (label: string, v: string) => { const i = [...document.querySelectorAll<HTMLLabelElement>('label')].filter((x) => x.textContent!.startsWith(label)).at(-1)!.querySelector('select')!; i.value = v; i.dispatchEvent(new Event('change', { bubbles: true })); return i; };
    pick('Apply to', 'all');
    const sizes = () => sectionsOf(f.t).map((x) => [x.page.w, x.page.h]);
    const was = sizes();
    expect(was).toEqual([[612, 792], [200, 612]]);
    // (612 × 200 leaves nothing between margins of 100 at the top and bottom)
    expect(pick('Orientation', 'landscape').value).toBe('portrait');
    expect(sizes()).toEqual(was);
    expect(flash).toHaveBeenCalledTimes(1);
  });
  it('still lets a page that came with too large margins be put right a step at a time', () => {
    const t = newDocument();
    t.page = { ...t.page, w: 144, left: 100, right: 100 };
    const f = new DocFile(t);
    const { set } = boxes(f);
    set('Left margin', '1');
    expect(f.t.page.left).toBe(72);
    set('Right margin', '1.5');
    expect(f.t.page.right).toBe(100);
  });
  it('and Layout ▸ Margins refuses a choice too wide for the page', async () => {
    const flash = vi.fn();
    const { dm, f } = await docMode({ page: { ...newDocument().page, w: 216, left: 36, right: 36 } }, { flash });
    priv(dm).layoutCommand('margins', 'wide');
    expect(f.t.page.left).toBe(36);
    expect(flash).toHaveBeenCalledTimes(1);
  }, 60000);
});

describe('the Ruler\'s First Line Indent on a list item', () => {
  const pointer = (type: string, offsetX: number, offsetY: number) => {
    const e = new MouseEvent(type, { bubbles: true, cancelable: true, button: 0 });
    Object.defineProperty(e, 'offsetX', { value: offsetX });
    Object.defineProperty(e, 'offsetY', { value: offsetY });
    return e;
  };
  const drag = (para: object, from: [number, number], x: number) => {
    const el = document.createElement('div');
    Object.defineProperty(el, 'clientWidth', { value: 800 });
    document.body.append(el);
    const setParas = vi.fn();
    new Ruler(el, { geometry: () => ({ colLeft: 100, colRight: 700, pageLeft: 50, pageRight: 750, zoom: 1, para } as never), setParas, focus: () => {} });
    const canvas = el.querySelector('canvas')!;
    Object.assign(canvas, { setPointerCapture() {}, releasePointerCapture() {} });
    canvas.dispatchEvent(pointer('pointerdown', ...from));
    canvas.dispatchEvent(pointer('pointermove', x, from[1]));
    canvas.dispatchEvent(pointer('pointerup', x, from[1]));
    return setParas.mock.calls;
  };
  it('moves the item, as its other indent grips do, and changes nothing else', () => {
    expect(drag({ list: 'number', indent: 36 }, [136, 5], 172)).toEqual([[{ indent: 72 }, 'indent']]);
    expect(drag({ list: 'bullet', indent: 36 }, [136, 12], 172)).toEqual([[{ indent: 72 }, 'indent']]);
    // (ordinary text as before)
    expect(drag({ indent: 36 }, [136, 5], 172)[0][0]).toMatchObject({ firstLine: 36 });
  });
});

describe('the References window', () => {
  it('lets go of a picked reference that the search or a filter hides', () => {
    document.body.replaceChildren();
    const list = [ref('a', 'Acids'), ref('b', 'Bases')];
    let only: string | null = null;
    const h = {
      key: '1', name: 'A.docx', kind: 'Document', refs: () => list, setRefs: () => {}, citeStyle: () => 'acs', citeOptions: () => undefined, setStyle: () => {},
      uses: () => new Map(), useText: () => 'not cited', deleteNote: () => '', shows: (r: Reference) => only === null || r.id === only,
    } as unknown as RefHolder;
    const w = new ReferencesDialog({ holders: () => [h], current: () => '1', flash: () => {}, pickFile: async () => null });
    void w.open();
    const d = document.querySelector<HTMLDialogElement>('dialog.refs-dialog')!;
    const pick = (id: string) => d.querySelector<HTMLElement>(`tr[data-id="${id}"]`)!.click();
    const edit = () => [...d.querySelectorAll('button')].find((b) => b.textContent === 'Edit…')!;
    pick('a');
    expect(edit().disabled).toBe(false);
    const search = d.querySelector<HTMLInputElement>('input[type="search"]')!;
    search.value = 'bases';
    search.dispatchEvent(new Event('input', { bubbles: true }));
    w.fill();
    expect(edit().disabled).toBe(true);
    search.value = '';
    w.fill();
    expect(edit().disabled).toBe(true);
    // (a collection or tag filter; a row still shown stays picked)
    pick('b');
    only = 'b'; w.fill();
    expect(edit().disabled).toBe(false);
    only = 'a'; w.fill();
    expect(edit().disabled).toBe(true);
    // a collapsed group, unless a search shows its rows
    only = null; w.fill();
    pick('b');
    d.querySelector<HTMLElement>('tr[data-group]')!.click();
    expect(d.querySelector('tr[data-id]')).toBeNull();
    expect(edit().disabled).toBe(true);
    search.value = 'bases'; w.fill();
    pick('b'); w.fill();
    expect(edit().disabled).toBe(false);
    // (adding one it has opens it, with that one picked)
    search.value = ''; w.fill();
    (w as unknown as { add(r: Reference): void }).add(ref('x', 'Acids'));
    expect(d.querySelector('tr.picked')?.getAttribute('data-id')).toBe('a');
    expect(edit().disabled).toBe(false);
    // (closed, as the search's timer would otherwise go off after the page is gone)
    d.dispatchEvent(new Event('close'));
  });
});

describe('a picture that loads after the SI\'s Live Preview was laid out', () => {
  it('has the preview laid out again with it', () => {
    const done: string[] = [];
    const pv = { file: { relayout: () => done.push('relayout') }, view: { sizeSpace: () => done.push('size'), redraw: () => done.push('redraw') } };
    SiPreview.prototype.picturesLoaded.call(pv as never);
    expect(done).toEqual(['relayout', 'size', 'redraw']);
    // (nothing shown yet)
    expect(() => SiPreview.prototype.picturesLoaded.call({ file: null } as never)).not.toThrow();
  });
});

describe('another document shown while a command waits', () => {
  it('leaves New Comment\'s comment out of both when the name is asked for meanwhile', async () => {
    const a = new DocFile({ ...newDocument(), runs: [{ text: 'First text' }], paras: [{}] } as DocText);
    const b = new DocFile({ ...newDocument(), runs: [{ text: 'Other text' }], paras: [{}] } as DocText);
    let now = a;
    const c = { get file() { return now; }, h: { askName: async () => { now = b; return true; }, flash: () => {} }, withComments: DocComments.prototype['withComments' as never], change: () => { throw new Error('changed a document'); }, update: () => {} };
    setReviewAuthor('');
    await DocComments.prototype.add.call(c as never);
    expect([a.t.comments, b.t.comments]).toEqual([undefined, undefined]);
  });
  it('keeps Convert to Figures out of the document shown then', async () => {
    const pane = document.createElement('div');
    const make = () => new DocFile({ ...newDocument(), runs: [{ text: 'A ' }, objectRun(1, {})], paras: [{}], objects: { 1: { kind: 'drawing', contents: methane } } } as never);
    const a = make(), b = make();
    let now = a;
    const applied: string[] = [];
    const offer = new FigureOffer(pane, { view: () => ({ zoom: 1, proposals: null, proposalLabel: () => null }) as never, apply: (_t, kind) => { applied.push(kind); }, redraw: () => {}, flash: () => {}, file: () => now });
    const convert = () => [...pane.querySelectorAll('button')].find((x) => x.textContent === 'Convert to Figures')!.click();
    offer.start(a);
    convert();
    now = b;
    await tick(50);
    expect(applied).toEqual([]);
    now = a;
    offer.start(a);
    convert();
    await tick(50);
    expect(applied).toEqual(['Convert Structure to Figure']);
  });
});
