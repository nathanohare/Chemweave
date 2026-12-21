// @vitest-environment jsdom
//
// The Document window: typing in Outline when no heading has the level shown, what a paste into a
// header, note or table cell leaves out, and Insert Citation on a citation picked in a footnote.

import { describe, expect, it, vi } from 'vitest';

vi.mock('../src/ui/references-dialog', async (orig) => ({ ...(await orig<object>()), chooseReferences: async () => ['r-b'] }));
import { docMode, type as typeText } from './doc-mode-harness';
import { objectRun } from '../src/document/document';
import { newOutline } from '../src/document/doc-views';
import * as rt from '../src/richtext';
import type { TextRun } from '../src/model';

type Private = { startCell(id: number, r: number, c: number): boolean; startBox(id: number): boolean; startHf(page: number, kind: string): boolean };
const clipEvent = (kind: string, data: Record<string, string> = {}) => {
  const set: Record<string, string> = {};
  const e = new Event(kind, { bubbles: true, cancelable: true });
  Object.defineProperty(e, 'clipboardData', { value: { setData: (k: string, v: string) => { set[k] = v; }, getData: (k: string) => data[k] ?? '' } });
  return { e, set };
};
const settle = () => new Promise((r) => setTimeout(r, 0));

describe('Outline with no heading at the level shown', () => {
  it('shows every level once something is typed, so it is seen, and Undo takes only the typing back', async () => {
    const flash = vi.fn();
    const { dm, f, ta } = await docMode({ runs: [{ text: 'Body one\nBody two' }], paras: [{}, {}] }, { flash });
    f.view = { kind: 'outline', width: 400, outline: { ...newOutline(), level: 1 } };
    f.ed.setCaret(f.ed.text.length);
    expect(f.view.outline!.level).toBe(1);
    typeText(ta, 'x');
    expect(f.ed.text).toBe('Body one\nBody twox');
    expect(f.view.outline!.level).toBe(0);
    expect(f.layout().text.lines.some((l) => l.pieces.some((g) => g.text.includes('twox')))).toBe(true);
    expect(flash).toHaveBeenCalledTimes(1);
    dm.run('undo');
    expect(f.ed.text).toBe('Body one\nBody two');
  }, 60000);
  it('keeps the level while a heading shows', async () => {
    const { newDocument, paraFromStyle } = await import('../src/document/document');
    const { f, ta } = await docMode({ runs: [{ text: 'Results\nBody' }], paras: [paraFromStyle(newDocument().styles.Heading1, {}), {}] });
    f.view = { kind: 'outline', width: 400, outline: { ...newOutline(), level: 1 } };
    f.ed.setCaret(7);
    typeText(ta, '!');
    expect(f.ed.text).toBe('Results!\nBody');
    expect(f.view.outline!.level).toBe(1);
  }, 60000);
});

describe('Paste of this window\'s own copy where not all of it can go', () => {
  const doc = async (flash: unknown) => {
    const table = { cols: [100], head: 0, rows: [[{ runs: [{ text: 'Cell' }] }]] };
    return docMode({
      runs: [{ text: 'See ' }, objectRun(3, { sup: true }), objectRun(7, {}), { text: ' here\n' }, objectRun(2, {})], paras: [{}, {}],
      objects: { 2: { kind: 'table', table }, 3: { kind: 'note', runs: [{ text: 'A note.' }] }, 7: { kind: 'picture', src: 'data:image/png;base64,', w: 10, h: 10 } } as never,
    }, { flash });
  };
  const said = (flash: ReturnType<typeof vi.fn>) => flash.mock.calls.map((c) => String(c[0])).filter((m) => m.startsWith('Left out'));
  it('says what a header left out, and nothing when it takes it all', async () => {
    const flash = vi.fn();
    const { dm, f, ta } = await doc(flash);
    f.ed.select(0, 11);
    const copy = clipEvent('copy');
    ta.dispatchEvent(copy.e);
    f.ed.select(0, 4);
    const words = clipEvent('copy');
    ta.dispatchEvent(words.e);
    expect((dm as never as Private).startHf(0, 'header')).toBe(true);
    ta.dispatchEvent(clipEvent('paste', words.set).e);
    await settle();
    expect(said(flash)).toEqual([]);
    ta.dispatchEvent(clipEvent('paste', copy.set).e);
    await settle();
    expect(f.box!.ed.text).toContain('here');
    expect(said(flash)).toEqual(['Left out of the paste into a header or footer: notes and pictures.']);
  }, 60000);
  it('says what a table cell left out, not the picture it took', async () => {
    const flash = vi.fn();
    const { dm, f, ta } = await doc(flash);
    f.ed.select(0, 11);
    const copy = clipEvent('copy');
    ta.dispatchEvent(copy.e);
    expect((dm as never as Private).startCell(2, 0, 0)).toBe(true);
    ta.dispatchEvent(clipEvent('paste', copy.set).e);
    await settle();
    const runs = (f.t.objects[2] as unknown as { table: { rows: { runs: TextRun[] }[][] } }).table.rows[0][0].runs;
    expect(runs.filter((r) => r.obj !== undefined).length).toBe(1);
    expect(said(flash)).toEqual(['Left out of the paste into a table cell: notes.']);
  }, 60000);
  it('says which figure of a text box\'s copy a header\'s kind of box does not take', async () => {
    const flash = vi.fn();
    const { dm, f, ta } = await docMode({
      runs: [{ text: 'Body' }, objectRun(3, { sup: true })], paras: [{}],
      objects: { 3: { kind: 'note', runs: [{ text: 'Seen ' }, objectRun(7, {})] }, 7: { kind: 'picture', src: 'data:image/png;base64,', w: 10, h: 10 } } as never,
    }, { flash });
    expect((dm as never as Private).startBox(3)).toBe(true);
    f.box!.ed.select(0, f.box!.ed.text.length);
    const copy = clipEvent('copy');
    ta.dispatchEvent(copy.e);
    ta.dispatchEvent(clipEvent('paste', copy.set).e);
    await settle();
    expect(rt.plainText((f.t.objects[3] as unknown as { runs: TextRun[] }).runs)).toBe('Seen ');
    expect(said(flash)).toEqual(['Left out of the paste into a note: pictures.']);
  }, 60000);
});

describe('Insert Citation on a citation picked in a footnote', () => {
  const noted = async (calls: Record<string, unknown> = {}) => {
    const { blankRef } = await import('../src/document/references');
    const got = await docMode({
      runs: [{ text: 'Body' }, objectRun(3, { sup: true })], paras: [{}], references: [blankRef('article', 'r-a'), blankRef('article', 'r-b')],
      objects: { 3: { kind: 'note', runs: [{ text: 'See ' }, objectRun(4, { sup: true }), { text: ' too' }] }, 4: { kind: 'cite', refs: ['r-a'] } } as never,
    }, calls);
    expect((got.dm as never as Private).startBox(3)).toBe(true);
    got.f.box!.ed.select(4, 5);
    return got;
  };
  const cites = (objects: object) => Object.values(objects).filter((o) => (o as { kind: string }).kind === 'cite').length;
  it('changes that citation, not adding one in the text', async () => {
    const { dm, f } = await noted();
    dm.run('insert-citation');
    await vi.waitFor(() => expect((f.t.objects[4] as { refs: string[] }).refs).toEqual(['r-b']));
    expect(cites(f.t.objects)).toBe(1);
    expect(f.t.runs.filter((r) => r.obj !== undefined).map((r) => r.obj)).toEqual([3]);
    dm.run('undo');
    expect((f.t.objects[4] as { refs: string[] }).refs).toEqual(['r-a']);
  }, 60000);
  it('is the one Zotero\'s Add/Edit Citation finds at the cursor', async () => {
    const answers: unknown[] = [];
    const steps = [['Application.getActiveDocument', []], ['Document.cursorInField', ['x', 'Http']], ['Document.complete', ['x']]];
    const { dm } = await noted({ zoteroPost: async (_e: string, body: string) => {
      answers.push(JSON.parse(body));
      const [command, args] = steps.shift()!;
      return { status: 200, text: JSON.stringify({ command, arguments: args }) };
    } });
    dm.run('zotero-cite');
    await vi.waitFor(() => expect(steps.length).toBe(0));
    expect(answers[2]).toMatchObject({ id: '4' });
  }, 60000);
});
