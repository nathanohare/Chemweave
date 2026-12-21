// @vitest-environment jsdom
//
// Document mode fixes from the outside review of one batch of low-severity fixes. Each describe
// block names what was wrong; every test fails on the code before its fix.

import { describe, it, expect, vi } from 'vitest';

// (Zotero's commands: run here by the test, through the document's calls)
const zoteroDoes = vi.hoisted(() => [] as ((h: { change(t: unknown): void; insert(o: unknown, sup: boolean): number }) => void)[]);
vi.mock('../src/document/zotero-live', async (orig) => ({
  ...(await orig<object>()),
  runZotero: async (_c: string, h: { change(t: unknown): void; insert(o: unknown, sup: boolean): number }) => { zoteroDoes.shift()?.(h); return 'done'; },
}));
import { docMode } from './doc-mode-harness';
import { objectRun, newDocument, type DocText } from '../src/document/document';
import type { DocumentMode } from '../src/ui/doc-mode';
import { revText } from '../src/document/revisions';
import * as rt from '../src/richtext';
import { mathProblems } from '../src/document/math';

type Any = Record<string, never> & { [k: string]: never };
const priv = (dm: DocumentMode) => dm as never as Record<string, (...a: unknown[]) => unknown> & Any;
const rev = (kind: 'ins' | 'del') => revText({ kind, author: 'Researcher', date: '2026-12-21T10:00:00Z' });
const isDel = (r: { rev?: string }) => !!r.rev && /del/.test(r.rev);
const PIC = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

describe('Delete Table with Track Changes on', () => {
  it('marks the table deleted without saying it can\'t be deleted', async () => {
    const flash = vi.fn();
    const table = { cols: [100], head: 0, rows: [[{ runs: [{ text: 'Cell' }] }]] };
    const { dm, f } = await docMode({ runs: [{ text: 'Body\n' }, objectRun(2, {})], paras: [{}, {}], objects: { 2: { kind: 'table', table } } as never, track: true } as never, { flash });
    expect((priv(dm).startCell as (id: number, r: number, c: number) => boolean).call(dm, 2, 0, 0)).toBe(true);
    dm.run('table-delete');
    // the table's character is still there, marked deleted (as Word keeps a tracked deletion)
    const run = f.t.runs.find((r) => r.obj === 2);
    expect(run && isDel(run)).toBe(true);
    expect(flash.mock.calls.map((c) => String(c[0])).filter((m) => /can't be deleted/.test(m))).toEqual([]);
  }, 60000);
});

describe('the equation check after \\left and \\right', () => {
  it('reports \\langle and \\rangle the reader shows as typed', () => {
    // (\left takes the very next token as its bracket, whatever it is: here \right, so \rangle is typed text)
    expect(mathProblems('\\left\\right\\rangle').unknown).toEqual(['\\rangle']);
    // (\left\left: the second \left is the first's bracket, so \langle is typed text)
    expect(mathProblems('\\left\\left\\langle x').unknown).toEqual(['\\langle']);
    // (a closing brace ends the \left's part: the \right after it closes nothing)
    expect(mathProblems('{\\left( x} \\right\\rangle').unknown).toEqual(['\\rangle']);
  });
  it('still knows the brackets the reader draws', () => {
    expect(mathProblems('\\left\\langle x \\right\\rangle').unknown).toEqual([]);
    expect(mathProblems('{\\left\\langle x \\right\\rangle}').unknown).toEqual([]);
    expect(mathProblems('\\left( {x} \\right\\rangle').unknown).toEqual([]);
    expect(mathProblems('\\left\\langle \\left( x \\right) \\right\\rangle').unknown).toEqual([]);
  });
});

describe('the Spelling & Grammar pane over letters deleted with Track Changes', () => {
  type Pane = { spelling(): void; proofed(): { list: { kind: string; start: number; end: number }[] }; change(p: unknown, to: string): void; changeAll(p: unknown, to: string): void };
  // (a speller that finds "teh" and the same letters with deleted ones between)
  const fake = (re: RegExp) => ({
    misspelled: (text: string): [number, number][] => [...text.matchAll(re)].map((m) => [m.index!, m.index! + m[0].length]),
    suggestions: () => ['the'], setPersonal: () => undefined, ignore: () => undefined,
  });
  async function pane(t: Partial<DocText>, re: RegExp) {
    const got = await docMode(t);
    (got.dm as never as { speller: unknown }).speller = fake(re);
    const pr = (got.dm as never as { proofing: Pane }).proofing;
    pr.spelling();
    const list = pr.proofed().list.filter((x) => x.kind === 'spelling');
    const at = (p: { start: number; end: number }) => { (pr as unknown as { shownIn: unknown }).shownIn = { file: got.f, t: got.f.t, text: rt.plainText(got.f.t.runs).slice(p.start, p.end) }; };
    const shown = () => rt.plainText(got.f.t.runs.filter((r) => !isDel(r)));
    return { ...got, pr, list, at, shown };
  }
  it('Change keeps the case of the word as it reads, not counting a deleted letter', async () => {
    // "TE[x]H" reads "TEH", all capitals, so it becomes "THE", not "The"
    const { pr, list, at, shown } = await pane({ runs: [{ text: 'See TE' }, { text: 'x', rev: rev('del') }, { text: 'H cat.' }], paras: [{}] }, /TEx?H/g);
    expect(list).toHaveLength(1);
    at(list[0]);
    pr.change(list[0], 'the');
    expect(shown()).toBe('See THE cat.');
  }, 60000);
  it('Change All changes the same word as it reads', async () => {
    // "te[xx]h" reads "teh", as the second word does
    const { pr, list, at, shown } = await pane({ runs: [{ text: 'See te' }, { text: 'xx', rev: rev('del') }, { text: 'h and teh.' }], paras: [{}] }, /te(xx)?h/g);
    expect(list).toHaveLength(2);
    at(list[0]);
    pr.changeAll(list[0], 'the');
    expect(shown()).toBe('See the and the.');
  }, 60000);
});

describe('dragging a right-aligned figure with a shadow', () => {
  it('moves from where the alignment put it, shadow and all', async () => {
    const { dm, f } = await docMode({
      runs: [{ text: 'Text ' }, objectRun(1, {}), { text: ' more' }], paras: [{}],
      objects: { 1: { kind: 'picture', src: PIC, w: 100, h: 50, look: { shadow: 'soft' }, float: { wrap: 'square', x: 0, y: 0, align: 'right' } } } as never,
    });
    const v = (dm as never as { view: { scroller: HTMLElement; setZoom(z: number): void; toScreen(x: number, y: number): { x: number; y: number } } }).view;
    Object.defineProperty(v.scroller, 'clientWidth', { value: 1600, configurable: true });
    Object.defineProperty(v.scroller, 'clientHeight', { value: 1200, configurable: true });
    v.setZoom(1);
    const o = f.layout().objects.find((x) => x.id === 1)!;
    const s = v.toScreen(o.x + o.w / 2, o.y + o.h / 2);
    const e = new MouseEvent('pointerdown', { clientX: s.x, clientY: s.y, bubbles: true, button: 0, buttons: 1 });
    Object.defineProperty(e, 'pointerId', { value: 1 });
    (Element.prototype as unknown as Record<string, unknown>).setPointerCapture ??= () => undefined;
    v.scroller.dispatchEvent(e);
    const d = (dm as never as { dragging: { kind: string; float: { x: number; align?: string } } }).dragging;
    expect(d.kind).toBe('move');
    const page = newDocument().page;
    // a soft shadow reaches 3 + 6 = 9 pt to the right (its offset and blur): the box lined up on the right margin is that much wider
    expect(d.float.x).toBeCloseTo(page.w - page.left - page.right - o.w - 9, 1);
  }, 60000);
});

describe('a Zotero citation put in after typing while Zotero waited', () => {
  it('is a step of Undo of its own, so Undo leaves the typing', async () => {
    const { dm, f } = await docMode({ runs: [{ text: 'Text' }], paras: [{}] }, { zoteroPost: async () => ({ status: 200, text: '' }) });
    zoteroDoes.push((h) => {
      h.change({ ...f.t, runs: [{ text: 'Text.' }] } as DocText);
      // (typed while Zotero's window was open)
      f.ed.setCaret(5);
      f.ed.type(' Typed');
      h.insert({ kind: 'cite', ids: ['r1'] } as never, false);
    });
    await (priv(dm).zotero as (c: string) => Promise<void>).call(dm, 'addEditCitation');
    expect(rt.plainText(f.t.runs)).toBe('Text. Typed\uFFFC');
    dm.run('undo');
    expect(rt.plainText(f.t.runs)).toBe('Text. Typed');
  }, 60000);
});
