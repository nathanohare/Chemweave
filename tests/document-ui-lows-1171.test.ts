// @vitest-environment jsdom
//
// The Document window: typing in Outline when no heading has the level shown, what a paste into a
// header, note or table cell leaves out, and Insert Citation on a citation picked in a footnote.

import { describe, expect, it, vi } from 'vitest';

vi.mock('../src/ui/references-dialog', async (orig) => ({ ...(await orig<object>()), chooseReferences: async () => ['r-b'] }));
import { docMode, type as typeText } from './doc-mode-harness';
import { objectRun } from '../src/document/document';
import { newOutline } from '../src/document/doc-views';
import { revText } from '../src/document/revisions';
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
  it('shows all of each paragraph too, so what is typed next goes in the same place', async () => {
    const { f, ta } = await docMode({ runs: [{ text: 'Body one\nBody ' + 'long '.repeat(80) }], paras: [{}, {}] });
    f.view = { kind: 'outline', width: 400, outline: { ...newOutline(), level: 1, firstLine: true } };
    f.ed.setCaret(f.ed.text.length);
    typeText(ta, 'x');
    typeText(ta, 'y');
    expect(f.ed.text.endsWith('long xy')).toBe(true);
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
    }, { flash, copyPicture: async () => 'Copied.' });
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
    expect(said(flash)).toEqual(['Left out of the paste into a header or footer: notes and pictures. The numbers of the notes went in as text.']);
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

describe('What a paste says it left out', () => {
  const table = { cols: [100], head: 0, rows: [[{ runs: [{ text: 'Cell' }] }]] };
  const made = async (calls: Record<string, unknown>, more: object = {}) => {
    const { blankRef } = await import('../src/document/references');
    return docMode({
      runs: [{ text: 'See ' }, objectRun(4, { sup: true }), objectRun(7, {}), { text: ' here\n' }, objectRun(2, {}), { text: '\n' }, objectRun(3, { sup: true })], paras: [{}, {}, {}], references: [blankRef('article', 'r-a')],
      objects: { 2: { kind: 'table', table }, 3: { kind: 'note', runs: [{ text: 'A note.' }] }, 4: { kind: 'cite', refs: ['r-a'] }, 7: { kind: 'picture', src: 'data:image/png;base64,', w: 10, h: 10 } } as never, ...more,
    }, { copyPicture: async () => 'Copied.', ...calls });
  };
  const said = (flash: ReturnType<typeof vi.fn>) => flash.mock.calls.map((c) => String(c[0])).filter((m) => m.startsWith('Left out'));
  const copied = (f: Awaited<ReturnType<typeof made>>['f'], ta: HTMLTextAreaElement, a: number, b: number) => {
    f.ed.select(a, b);
    const c = clipEvent('copy');
    ta.dispatchEvent(c.e);
    return c.set;
  };
  it('names a citation put in a header, whose number goes in as text, and none in a note, where it stays a citation', async () => {
    for (const [name, open] of [['a header or footer', (p: Private) => p.startHf(0, 'header')], ['a note', (p: Private) => p.startBox(3)]] as const) {
      const flash = vi.fn();
      const { dm, f, ta } = await made({ flash });
      const set = copied(f, ta, 0, 5);
      expect(open(dm as never as Private)).toBe(true);
      ta.dispatchEvent(clipEvent('paste', set).e);
      await settle();
      expect(f.box!.ed.text).toContain(name === 'a note' ? 'See ' : 'See 1');
      const cites = f.box!.ed.t.runs.filter((r) => r.obj !== undefined && f.t.objects[r.obj]?.kind === 'cite');
      if (name === 'a note') { expect(cites).toHaveLength(1); expect(said(flash)).toEqual([]); continue; }
      expect(cites).toEqual([]);
      expect(said(flash)).toEqual([`Left out of the paste into ${name}: citations. The numbers of the citations went in as text.`]);
    }
  }, 60000);
  it('names a table, which goes into a header without its text', async () => {
    const flash = vi.fn();
    const { dm, f, ta } = await made({ flash });
    const set = copied(f, ta, 6, 13);
    expect((dm as never as Private).startHf(0, 'header')).toBe(true);
    ta.dispatchEvent(clipEvent('paste', set).e);
    await settle();
    expect(f.box!.ed.text).toContain('here');
    expect(f.box!.ed.text).not.toContain('Cell');
    expect(said(flash)).toEqual(['Left out of the paste into a header or footer: tables.']);
  }, 60000);
  it('is nothing where a protected document turned the paste away', async () => {
    for (const open of [(p: Private) => p.startHf(0, 'header'), (p: Private) => p.startBox(3), (p: Private) => p.startCell(2, 0, 0)]) {
      // (words with a citation, a picture and a note; then a picture and a note alone)
      for (const [a, b] of [[0, 15], [5, 6], [14, 15]]) {
        const flash = vi.fn();
        const { dm, f, ta } = await made({ flash });
        const set = copied(f, ta, a, b);
        expect(open(dm as never as Private)).toBe(true);
        f.unprotected(() => f.ed.update({ ...f.t, protect: { edit: 'readOnly' } } as never, 'Protect'));
        expect(f.t.protect).toBeTruthy();
        const was = f.box!.ed.text;
        ta.dispatchEvent(clipEvent('paste', set).e);
        await settle();
        expect(f.box!.ed.text).toBe(was);
        expect(said(flash)).toEqual([]);
      }
    }
  }, 60000);
  it('is not what the markup view hid when it was copied', async () => {
    const rev = revText({ kind: 'del', author: 'Researcher', date: '2026-01-01T00:00:00Z' });
    for (const [mode, want] of [['none', []], ['all', ['Left out of the paste into a header or footer: notes and pictures. The numbers of the notes went in as text.']]] as const) {
      const flash = vi.fn();
      const { dm, f, ta } = await made({ flash }, { runs: [{ text: 'See ' }, { ...objectRun(7, {}), rev }, { ...objectRun(3, { sup: true }), rev }, { text: ' here\n' }, objectRun(2, {})], paras: [{}, {}] });
      f.review = { mode };
      const set = copied(f, ta, 0, 11);
      expect((dm as never as Private).startHf(0, 'header')).toBe(true);
      ta.dispatchEvent(clipEvent('paste', set).e);
      await settle();
      expect(said(flash)).toEqual(want);
    }
  }, 60000);
});

describe('Replace All of a plain letter', () => {
  it('leaves the raised letters it found and says so; Replace still changes them', async () => {
    for (const track of [undefined, true]) {
      const flash = vi.fn();
      const { dm, f } = await docMode({ runs: [{ text: '98ᵃ and a' }], paras: [{}], ...(track ? { track } : {}) }, { flash });
      dm.run('replace');
      const box = document.querySelector<HTMLElement>('.doc-find')!;
      const type = (sel: string, v: string) => { const i = box.querySelector<HTMLInputElement>(sel)!; i.value = v; i.dispatchEvent(new Event('input', { bubbles: true })); };
      const click = (act: string) => box.querySelector<HTMLButtonElement>(`[data-act="${act}"]`)!.click();
      type('.df-find', 'a');
      expect(box.querySelector('.df-count')!.textContent).toBe('1 of 3');
      type('.df-with', 'b');
      click('all');
      expect(f.t.runs.filter((r) => !r.rev?.includes('del')).map((r) => r.text).join('')).toContain('98ᵃ ');
      expect(flash).toHaveBeenLastCalledWith('Replaced 2 matches. Ctrl+Z restores them. One match with a raised or lowered letter was left as it is: use Replace to change it.', 8000);
      if (track) continue;
      expect(f.ed.text).toBe('98ᵃ bnd b');
      click('all');
      expect(f.ed.text).toBe('98ᵃ bnd b');
      expect(flash).toHaveBeenLastCalledWith('Nothing replaced. One match with a raised or lowered letter was left as it is: use Replace to change it.', 6000);
      f.ed.select(2, 3);
      click('one');
      expect(f.ed.text).toBe('98b bnd b');
    }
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
  it('keeps the page numbers and words round each reference still cited', async () => {
    const { dm, f } = await noted();
    const live = { app: 'zotero', id: 'c1', items: { 'r-a': { locator: '7' }, 'r-b': { locator: '12', prefix: 'see ' } }, code: 'ITEM {}', text: '[1]', for: 'r-a r-b' };
    f.ed.update({ ...f.t, objects: { ...f.t.objects, 4: { kind: 'cite', refs: ['r-a', 'r-b'], live } } } as never, 'test');
    dm.run('insert-citation');
    await vi.waitFor(() => expect(f.t.objects[4]).toEqual({ kind: 'cite', refs: ['r-b'], live: { app: 'zotero', id: 'c1', items: { 'r-b': { locator: '12', prefix: 'see ' } } } }));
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
