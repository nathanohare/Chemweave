// @vitest-environment jsdom
// Structures made from pictures in a table cell, a text box or the text: Revert to Picture (the
// card's menu and the command) and the other commands on the object picked change that object, as
// one step of Undo, and leave the cell open for typing.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { docMode } from './doc-mode-harness';
import { objectRun, type DocObject } from '../src/document/document';
import * as rt from '../src/richtext';
import { embedFile } from '../src/io/ole-object';
import { newChartBox } from '../src/sheet/chart-box';
import { chartPaneBinding, closeChartPane } from '../src/ui/chart-editor';
import type { Contents } from '../src/model';
import type { DocFile } from '../src/document/doc-file';
import type { DocumentMode } from '../src/ui/doc-mode';

vi.mock('../src/ui/picture-dialog', async (real) => ({ ...(await real<object>()), pictureFormat: async () => ({ fx: { bright: 0.4 } }) }));

type Private = { startCell(id: number, r: number, c: number): boolean; startBox(id: number): boolean; originalPictureMenu(id: number, x: number, y: number): void };
const picture = { kind: 'picture', src: 'data:image/png;base64,iVBORw0KGgo=', w: 40, h: 30, alt: 'A ring' };
const structure = () => ({
  kind: 'drawing',
  contents: { atoms: [{ id: 1, x: 0, y: 0, z: 6, charge: 0 }, { id: 2, x: 14, y: 0, z: 6, charge: 0 }], bonds: [{ id: 3, a1: 1, a2: 2, order: 1, display: 'solid' }], captions: [], arrows: [], shapes: [] },
  fromPicture: { picture, at: { x: 0, y: 0, w: 40, h: 30 }, style: 'match', look: { bondLength: 14.4, lineWidth: 0.6, labelSize: null } },
});
const open = async (where: 'cell' | 'text' | 'textbox', calls: Record<string, unknown> = {}) => {
  const said: string[] = [];
  const inside = [{ text: 'In ' }, objectRun(5, {})];
  const holder = where === 'cell' ? { kind: 'table', table: { cols: [100, 100], head: 0, rows: [[{ runs: [{ text: 'A' }] }, { runs: inside }]] } } : { kind: 'textbox', runs: inside, w: 100 };
  const { dm, f } = await docMode({
    runs: where === 'text' ? [{ text: 'Body ' }, objectRun(5, {})] : [{ text: 'Body ' }, objectRun(2, {})], paras: [{}],
    objects: { ...(where === 'text' ? {} : { 2: holder }), 5: structure() } as never,
  }, { flash: (m: string) => { said.push(m); }, ...calls });
  const p = dm as never as Private;
  const kind = () => (f.t.objects[5] as DocObject).kind;
  /** The structure picked, as a click on it does. */
  const pick = () => {
    if (where === 'text') { f.ed.select(5, 6); return; }
    if (where === 'cell') p.startCell(2, 0, 1); else p.startBox(2);
    f.textEd.select(3, 4);
  };
  return { dm, f, p, kind, pick, said };
};
const choose = (name: string) => [...document.querySelectorAll<HTMLButtonElement>('.popup-menu button')].find((b) => b.textContent === name)!.click();

describe('Revert to Picture', () => {
  for (const where of ['cell', 'text', 'textbox'] as const) {
    it(`from the original picture's card, the structure in the ${where}, and one Undo`, async () => {
      const { dm, f, p, kind } = await open(where);
      p.originalPictureMenu(5, 10, 10);
      choose('Revert to Picture');
      expect(f.t.objects[5]).toEqual(picture);
      dm.run('undo');
      expect(kind()).toBe('drawing');
    }, 60000);
  }

  it('from the card, says so when the structure is no longer there', async () => {
    const { f, p, said } = await open('cell');
    p.originalPictureMenu(5, 10, 10);
    const { 5: _gone, ...objects } = f.t.objects;
    f.ed.update({ ...f.t, objects } as never, 'Take out');
    choose('Revert to Picture');
    expect(said.at(-1)).toMatch(/Click a structure made from a picture first/);
  }, 60000);

  for (const where of ['cell', 'textbox'] as const) {
    it(`the command on a structure picked in a ${where}: Undo takes back only that, not the typing before it`, async () => {
      const { dm, f, kind, pick } = await open(where);
      pick();
      f.textEd.setCaret(0);
      f.textEd.type('So ');
      f.textEd.select(6, 7);
      dm.run('revert-to-picture');
      expect(kind()).toBe('picture');
      expect(f.box).toBeTruthy();
      expect(dm.pickedObject()).toBe(5);
      // typing afterwards is a step of its own
      f.textEd.setCaret(0);
      f.textEd.type('X');
      dm.run('undo');
      expect(kind()).toBe('picture');
      dm.run('undo');
      expect(kind()).toBe('drawing');
      const o = f.t.objects[2] as { runs?: never; table?: { rows: { runs: never }[][] } };
      expect(rt.plainText(o.table ? o.table.rows[0][1].runs : o.runs!)).toMatch(/^So In /);
    }, 60000);
  }
});

describe('the other commands on a structure or picture picked in a table cell', () => {
  it('Trace and Convert Structure to Figure work on it', async () => {
    const { dm, f, pick } = await open('cell');
    pick();
    dm.run('trace-original');
    expect((f.t.objects[5] as { fromPicture: { trace?: { on: boolean } } }).fromPicture.trace?.on).toBe(true);
    dm.run('make-figure');
    expect((f.t.objects[5] as { frame?: object }).frame).toBeDefined();
    dm.run('remove-figure');
    expect((f.t.objects[5] as { frame?: object }).frame).toBeUndefined();
    expect(f.box?.cell).toEqual({ r: 0, c: 1 });
  }, 60000);

  it('Use Default Style and Make Editable find it', async () => {
    const { dm, f, pick, said, kind } = await open('cell');
    // (a figure with no reading: only its look changes)
    pick();
    dm.run('make-editable-default');
    await new Promise((r) => setTimeout(r, 0));
    expect((f.t.objects[5] as { fromPicture: { style: string } }).fromPicture.style).toBe('default');
    dm.run('revert-to-picture');
    expect(kind()).toBe('picture');
    said.length = 0;
    dm.run('make-editable');
    await new Promise((r) => setTimeout(r, 0));
    expect(said).not.toContain('Click a picture of a structure first.');
  }, 60000);

  it('Edit Chart… and Open Object find theirs', async () => {
    const { dm, f, pick, said } = await open('cell');
    f.ed.update({ ...f.t, objects: { ...f.t.objects, 5: picture } } as never, 'Put in');
    pick();
    dm.run('edit-chart');
    dm.run('open-object');
    // (a plain picture is neither, but the cell and what is picked in it are left as they were)
    expect(said).toHaveLength(2);
    expect(f.box?.cell).toEqual({ r: 0, c: 1 });
    expect(dm.pickedObject()).toBe(5);
  }, 60000);

  it('a protected document keeps the structure', async () => {
    const { dm, f, pick, kind } = await open('cell');
    f.ed.update({ ...f.t, protect: { edit: 'readOnly' } } as never, 'Protect');
    pick();
    dm.run('revert-to-picture');
    expect(kind()).toBe('drawing');
  }, 60000);
});

describe('changes to a picture in a cell or text box typed into: Undo takes back each change where it was made', () => {
  afterEach(() => closeChartPane());
  const bright = { ...picture, fx: { bright: 0.2 } };
  const chart = { ...picture, chart: newChartBox('column') };
  const embedded = { ...picture, embed: embedFile('notes.txt', new TextEncoder().encode('one')) };
  const wait = () => new Promise((r) => setTimeout(r, 0));
  type Case = [string, object, (dm: DocumentMode, f: DocFile) => unknown];
  const cases: Case[] = [
    ['Reset Picture', bright, (dm) => dm.run('pic-reset')],
    ['Picture Format…', bright, (dm) => dm.run('picture-format')],
    ['a chart changed in its pane', chart, (dm) => { dm.run('edit-chart'); const b = chartPaneBinding()!; b.commit({ ...b.current()!, chart: { ...b.current()!.chart, title: 'Yield' } }, true); }],
    ['an object saved in its program', embedded, (dm, f) => (dm as never as { objectSaved(f: DocFile, id: number, name: string, b: Uint8Array): Promise<void> }).objectSaved(f, 5, 'notes.txt', new TextEncoder().encode('two'))],
  ];
  for (const where of ['cell', 'textbox'] as const) for (const [what, obj, change] of cases) {
    it(`${what}, in a ${where}`, async () => {
      const { dm, f, pick } = await open(where);
      f.ed.update({ ...f.t, objects: { ...f.t.objects, 5: obj } } as never, 'Put in');
      const text = () => { const o = f.t.objects[2] as { runs?: never; table?: { rows: { runs: never }[][] } }; return rt.plainText(o.table ? o.table.rows[0][1].runs : o.runs!); };
      pick();
      const was = f.t.objects[5];
      f.textEd.setCaret(0);
      f.textEd.type('So ');
      f.textEd.select(6, 7);
      await change(dm, f);
      await wait();
      const now = f.t.objects[5];
      expect(now).not.toEqual(was);
      expect(dm.pickedObject()).toBe(5);
      f.textEd.setCaret(0);
      f.textEd.type('X');
      dm.run('undo');
      expect([text().slice(0, 3), f.t.objects[5]]).toEqual(['So ', now]);
      dm.run('undo');
      expect([text().slice(0, 3), f.t.objects[5]]).toEqual(['So ', was]);
      dm.run('undo');
      expect([text().slice(0, 3), f.t.objects[5]]).toEqual(['In ', was]);
    }, 60000);
  }

  it('typing undone before the change leaves no empty step', async () => {
    const { dm, f, pick, kind } = await open('cell');
    const first = f.ed.lastStep;
    pick();
    f.textEd.setCaret(0);
    f.textEd.type('So ');
    dm.run('undo');
    f.textEd.select(3, 4);
    dm.run('revert-to-picture');
    expect(kind()).toBe('picture');
    dm.run('undo');
    expect(kind()).toBe('drawing');
    expect(f.ed.lastStep).toBe(first);
  }, 60000);

  it('Edit Drawing opens a structure picked in a text box, and what was drawn is one step', async () => {
    let done: ((c: Contents) => void) | null = null;
    const editDrawing = (_c: Contents, _n: string, d: (c: Contents) => void) => { done = d; };
    const { dm, f, pick, said } = await open('textbox', { editDrawing, editInPlace: undefined });
    pick();
    dm.run('edit-figure');
    expect(said).toEqual([]);
    const before = (f.t.objects[5] as { contents: Contents }).contents;
    done!({ ...before, atoms: before.atoms.map((a) => ({ ...a, y: 5 })) });
    expect((f.t.objects[5] as { contents: Contents }).contents.atoms[0].y).toBe(5);
    expect(dm.pickedObject()).toBe(5);
    dm.run('undo');
    expect((f.t.objects[5] as { contents: Contents }).contents).toEqual(before);
  }, 60000);
});
