// @vitest-environment jsdom
//
// Document mode, small fixes: captions in table cells in a Table of Figures, Insert Caption in a header, index entries
// of cut cells and of copies, a cut still to be pasted, clicks on turned pictures, the Thesaurus and the Editor pane.
vi.mock('../src/document/revisions', async (orig) => { const m = await orig<typeof import('../src/document/revisions')>(); return { ...m, proofedRuns: vi.fn(m.proofedRuns) }; });
import { describe, expect, it, vi } from 'vitest';
import { unzipSync, strFromU8 } from 'fflate';
import { docMode } from './doc-mode-harness';
import type { ParaStyle, TextRun } from '../src/model';
import * as rt from '../src/richtext';
import { newDocument, objectRun, type DocObject, type DocText } from '../src/document/document';
import { tofEntries } from '../src/document/toc';
import { tableToText } from '../src/document/table-convert';
import { protection } from '../src/document/protect';
import { hasChangesAnywhere, revText } from '../src/document/revisions';
import * as revisions from '../src/document/revisions';
import { DocFile } from '../src/document/doc-file';
import { DocProofingUI } from '../src/ui/doc-proofing-ui';
import { itemsFromText } from '../src/document/form-items';
import { inTurned } from '../src/document/arrange';
import { writeRtf } from '../src/io/rtf';
import { readDocx, writeDocx, type DocxDeps } from '../src/io/docx';

const SLOW = 60000;
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const pic = (more: object = {}): DocObject => ({ kind: 'picture', src: PNG, w: 40, h: 30, px: { w: 40, h: 30 }, ...more }) as DocObject;
const cells = (...rows: { runs: TextRun[]; paras?: ParaStyle[] }[][]): DocObject => ({ kind: 'table', table: { cols: rows[0].map(() => 120), head: 0, rows } }) as never;
const doc = (t: Partial<DocText>): DocText => ({ ...newDocument(), ...t }) as DocText;
const seq = (name = 'Figure'): DocObject => ({ kind: 'seq', name }) as DocObject;
const settle = async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); };

describe('a Table of Figures', () => {
  // (Word's list reads the text layer, table cells with it, and not text boxes: Microsoft Knowledge Base article 157531)
  const sample = () => doc({
    runs: [{ text: 'Figure ' }, objectRun(1, {}), { text: '. First.\n' }, objectRun(2, {}), { text: '\nFigure ' }, objectRun(5, {}), { text: '. Last.\n' }, objectRun(6, {}), { text: '\n' }, objectRun(9, {})],
    paras: [{ style: 'Caption' }, {}, { style: 'Caption' }, {}, {}],
    objects: {
      1: seq(), 2: cells([{ runs: [{ text: 'Plain' }] }, { runs: [{ text: 'x\nFigure ' }, objectRun(3, {}), { text: '. In a cell.\n' }, objectRun(4, {})], paras: [{}, { style: 'Caption' }, {}] }]),
      3: seq(), 4: cells([{ runs: [{ text: 'Figure ' }, objectRun(7, {}), { text: '. Deeper.' }] }]), 5: seq(), 7: seq(),
      6: { kind: 'textbox', w: 100, h: 40, runs: [{ text: 'Figure ' }, objectRun(8, {}), { text: '. In a box.' }], paras: [{}] } as never, 8: seq(), 9: { kind: 'tof', name: 'Figure' } as never,
    },
  });
  it('lists a caption in a table cell in its place, on the page of the table', () => {
    expect(tofEntries(sample(), 'Figure').map((e) => [e.para, e.text])).toEqual([[0, 'Figure 1. First.'], [1, 'Figure 2. In a cell.'], [1, 'Figure 3. Deeper.'], [2, 'Figure 4. Last.']]);
    expect(tofEntries(sample(), 'Scheme')).toEqual([]);
  });
  it('is written to Word with those lines, each to a bookmark that is there, and opens as a live list', async () => {
    const deps: DocxDeps = { async picture() { return null as never; }, async svgToPng() { return new Uint8Array(); } } as never;
    const bytes = await writeDocx(sample(), deps);
    // (saved again too: each bookmark once)
    for (const b of [bytes, await writeDocx((await readDocx(bytes)).doc, deps)]) {
      const xml = strFromU8(unzipSync(b)['word/document.xml']);
      const anchors = [...xml.matchAll(/w:anchor="(_Toc\d+)"/g)].map((m) => m[1]);
      expect(anchors.length).toBe(4);
      for (const a of new Set(anchors)) expect(xml.split(`w:name="${a}"`).length).toBe(2);
    }
    const back = (await readDocx(bytes)).doc;
    expect(Object.values(back.objects).some((o) => o.kind === 'tof')).toBe(true);
    expect(tofEntries(back, 'Figure').map((e) => e.text)).toEqual(tofEntries(sample(), 'Figure').map((e) => e.text));
  });
});

describe('a Table of Figures saved as .rtf', () => {
  it('has a bookmark for a caption in a table cell', async () => {
    const t = doc({ runs: [objectRun(1, {}), { text: '\n' }, objectRun(3, {})], paras: [{}, {}], objects: { 1: cells([{ runs: [{ text: 'Figure ' }, objectRun(2, {}), { text: '. In a cell.' }] }]), 2: seq(), 3: { kind: 'tof', name: 'Figure' } as never } });
    const rtf = new TextDecoder().decode(await writeRtf(t));
    const to = /HYPERLINK \\\\l "(_Toc\d+)"/.exec(rtf)?.[1];
    expect(to).toBeTruthy();
    expect(rtf).toContain(`{\\*\\bkmkstart ${to}}`);
  });
});

describe('a damaged table that holds itself', () => {
  it('has its captions listed once, at once', () => {
    const inside = Array.from({ length: 12 }, () => objectRun(2, {}));
    const t = doc({ runs: [objectRun(2, {})], paras: [{}], objects: { 1: seq(), 2: cells([{ runs: [{ text: 'Figure ' }, objectRun(1, {}), { text: '. Once.\n' }, ...inside] }]) } });
    expect(tofEntries(t, 'Figure').length).toBe(1);
  });
});

describe('Insert Caption', () => {
  it('with a picture selected in a header says why not, and changes nothing', async () => {
    const said: string[] = [];
    const { dm, f } = await docMode({ runs: [{ text: 'Text' }], paras: [{}], objects: { 1: pic() } }, { flash: (m: string) => said.push(m) });
    f.ed.update({ ...f.t, hf: { ...f.t.hf, bodies: { header: { runs: [objectRun(1, {})] } } } } as never, 'x');
    (dm as never as { startHf(p: number, k: string): boolean }).startHf(0, 'header');
    f.textEd.select(0, 1);
    const was = f.t;
    expect(dm.cannotRun('insert-caption')).toMatch(/A caption can’t go in a header or footer/);
    dm.run('insert-caption');
    expect(said.join()).toMatch(/header or footer/);
    expect(f.box?.hf).toBeTruthy();
    expect(f.t).toBe(was);
  }, SLOW);
});

/** A document typed in, with its cut, copy and paste. */
async function open(t: Partial<DocText>) {
  let clip: { text?: string; html?: string } = {};
  const h = await docMode(t, { readPaste: async () => clip, flash: () => {} });
  const send = (kind: 'cut' | 'copy') => {
    const set: Record<string, string> = {}, e = new Event(kind, { bubbles: true, cancelable: true });
    Object.defineProperty(e, 'clipboardData', { value: { setData: (k: string, v: string) => { set[k] = v; }, getData: () => '', types: [], files: [] } });
    h.ta.dispatchEvent(e);
    clip = { text: set['text/plain'], html: set['text/html'] };
  };
  return { ...h, send, paste: async () => { await h.dm.paste(null); await settle(); } };
}
type Priv = { startCell(id: number, r: number, c: number): boolean; cellRange: unknown; clip: { moved?: { on: boolean } } | null };
const xe = (main: string): ParaStyle => ({ xe: [{ main }] });
const mains = (ps: (ParaStyle | undefined)[] | undefined) => (ps ?? []).flatMap((p) => (p?.xe ?? []).map((x) => x.main));

describe('index entries', () => {
  const table = () => cells([{ runs: [{ text: 'One' }], paras: [xe('Alkene')] }, { runs: [{ text: 'Two' }], paras: [xe('Arene')] }]);
  const inCells = (t: DocText) => (t.objects[1] as never as { table: { rows: { paras?: ParaStyle[] }[][] } }).table.rows[0].flatMap((c) => mains(c.paras));
  it('of cells cut as a block go with them, and come back with Undo', async () => {
    const { dm, f, send } = await open({ runs: [objectRun(1, {}), { text: '\n' }], paras: [{}, {}], objects: { 1: table() } });
    const p = dm as never as Priv;
    p.startCell(1, 0, 0);
    p.cellRange = { id: 1, r0: 0, c0: 0, r1: 0, c1: 1 };
    send('copy');
    expect(inCells(f.t)).toEqual(['Alkene', 'Arene']);
    send('cut');
    expect(inCells(f.t)).toEqual([]);
    dm.run('undo');
    expect(inCells(f.t)).toEqual(['Alkene', 'Arene']);
  }, SLOW);
  it('are there once after a paragraph is copied and pasted over itself', async () => {
    const { f, send, paste } = await open({ runs: [{ text: 'Benzene\nEnd' }], paras: [xe('Benzene'), {}] });
    f.ed.select(0, 8);
    send('copy');
    await paste();
    expect(rt.plainText(f.t.runs)).toBe('Benzene\nEnd');
    expect(mains(f.t.paras)).toEqual(['Benzene']);
    // (a copy put somewhere else has its own)
    f.ed.setCaret(f.ed.text.length);
    await paste();
    expect(mains(f.t.paras).length).toBeGreaterThanOrEqual(1);
  }, SLOW);
  it('are there once after paragraphs are copied and pasted over themselves, whole or up to partway through the last', async () => {
    for (const end of [11, 9]) {
      const { f, send, paste } = await open({ runs: [{ text: 'Benzene\nEnd' }], paras: [xe('Benzene'), xe('End')] });
      f.ed.select(0, end);
      send('copy');
      await paste();
      expect(rt.plainText(f.t.runs)).toBe('Benzene\nEnd');
      expect(mains(f.t.paras)).toEqual(['Benzene', 'End']);
    }
  }, SLOW);
  it('of an empty cell are cut with the block too', async () => {
    const { dm, f, send } = await open({ runs: [objectRun(1, {}), { text: '\n' }], paras: [{}, {}], objects: { 1: cells([{ runs: [], paras: [xe('Alkene')] }, { runs: [{ text: 'Two' }], paras: [{}] }]) } });
    const p = dm as never as Priv;
    p.startCell(1, 0, 0);
    p.cellRange = { id: 1, r0: 0, c0: 0, r1: 0, c1: 1 };
    send('cut');
    expect(inCells(f.t)).toEqual([]);
  }, SLOW);
  it('that say the same in two cells are there once in the row made text', () => {
    const t = doc({ runs: [objectRun(1, {}), { text: '\n' }], paras: [{}, {}], objects: { 1: cells([{ runs: [{ text: 'A' }], paras: [xe('Alkene')] }, { runs: [{ text: 'B' }], paras: [{ xe: [{ main: 'Alkene' }, { main: 'Arene' }] }] }]) } });
    expect(mains(tableToText(t, 1, 'tab')!.t.paras)).toEqual(['Alkene', 'Arene']);
  });
});

describe('text cut and still to be pasted', () => {
  const two = { runs: [{ text: 'Alpha one\nBeta two\nEnd' }], paras: [xe('A'), xe('B'), {}] };
  it('is still moved after a paste that a protected document turned away', async () => {
    const { dm, f, send, paste } = await open(two);
    f.ed.select(5, 14);
    send('cut');
    const cut = f.t;
    f.ed.update({ ...cut, protect: protection('readOnly', '') } as DocText, 'Protect');
    await paste();
    expect(rt.plainText(f.t.runs)).toBe(rt.plainText(cut.runs));
    expect((dm as never as Priv).clip?.moved?.on).toBe(true);
  }, SLOW);
  it('is moved by the next paste after Undo of one in a table cell', async () => {
    const { dm, f, send, paste } = await open({ runs: [...two.runs, { text: '\n' }, objectRun(1, {})], paras: [...two.paras, {}], objects: { 1: cells([{ runs: [{ text: 'cell' }] }]) } });
    const p = dm as never as Priv;
    f.ed.select(5, 14);
    send('cut');
    p.startCell(1, 0, 0);
    f.textEd.setCaret(4);
    await paste();
    expect(p.clip?.moved?.on).toBe(false);
    dm.run('undo');
    expect(p.clip?.moved?.on).toBe(true);
    dm.run('redo');
    expect(p.clip?.moved?.on).toBe(false);
  }, SLOW);
  it('is still moved after Undo in another document', async () => {
    const { dm, f, send, paste } = await open(two);
    f.ed.select(5, 14);
    send('cut');
    const other = new DocFile(doc({ runs: [{ text: 'Other' }], paras: [{}] }));
    const show = (id: number, d: unknown) => dm.show({ id, mode: 'document', name: 'T', document: d, sheetState: null } as never);
    show(2, other);
    other.ed.setCaret(0);
    other.ed.type('x');
    dm.run('undo');
    show(1, f);
    await paste();
    expect(f.t.paras.map((p) => mains([p]))).toEqual([['A'], ['B'], []]);
  }, SLOW);
});

describe('a turned picture', () => {
  it('is not under a click in the empty corner of its box', () => {
    const b = { x: 0, y: 0, w: 100, h: 20 };
    expect(inTurned(b, 0, { x: 1, y: 1 })).toBe(true);
    expect(inTurned(b, 90, { x: 1, y: 10 })).toBe(false);
    expect(inTurned(b, 90, { x: 50, y: -35 })).toBe(true);
    expect(inTurned(b, 45, { x: 2, y: 2 })).toBe(false);
  });
  it('is found where it is drawn, not in its box', async () => {
    const { dm, f } = await docMode({ runs: [objectRun(1, {}), { text: 'Text' }], paras: [{}], objects: { 1: pic({ w: 200, h: 20, rot: 90, float: { wrap: 'front', x: 100, y: 200 } }) } });
    const at = f.layout().objects.find((o) => o.id === 1)!;
    const p = dm as never as { view: { toDoc(x: number, y: number): { x: number; y: number } }; objectAt(x: number, y: number): number | null };
    p.view.toDoc = (x, y) => ({ x, y });
    expect(p.objectAt(at.x + 3, at.y + 10)).toBe(null);
    expect(p.objectAt(at.x + 100, at.y + 100)).toBe(1);
  }, SLOW);
});

describe('dragging a corner of a floating figure past its largest size', () => {
  it('stops there, and the corner across from it stays where it was', async () => {
    const { dm, f } = await docMode({ runs: [objectRun(1, {}), { text: 'Text' }], paras: [{}], objects: { 1: { kind: 'drawing', contents: { atoms: [], bonds: [], captions: [], arrows: [], shapes: [] }, scale: 90, float: { wrap: 'front', x: 500, y: 300 } } as never } });
    const p = dm as never as { dragging: unknown; view: { toDoc(): { x: number; y: number } }; pointerMove(e: MouseEvent): void; upDownFixed(x: unknown): boolean };
    p.upDownFixed = () => false;
    p.dragging = { kind: 'resize', id: 1, w0: 90, h0: 45, scale0: 90, x0: 590, left: true, top: true, float: { wrap: 'front', x: 500, y: 300 } };
    p.view.toDoc = () => ({ x: 390, y: 0 });
    p.pointerMove(new MouseEvent('pointermove'));
    const o = f.t.objects[1] as { scale: number; float: { x: number; y: number } };
    // (100 times is the largest: 90 wide at 90 times is 100 wide there, so its corner goes 10 to the left and 5 up)
    expect(o.scale).toBe(100);
    expect(o.float.x).toBeCloseTo(490);
    expect(o.float.y).toBeCloseTo(295);
  }, SLOW);
  it('stops at the width there is for it, and one shown smaller than its scale is dragged from what is shown', async () => {
    const drawing = { kind: 'drawing', contents: { atoms: [], bonds: [], captions: [], arrows: [], shapes: [] }, frame: { x: 0, y: 0, w: 300, h: 150 }, float: { wrap: 'front', x: 200, y: 300 } };
    const { dm, f } = await docMode({ runs: [objectRun(1, {}), objectRun(2, {}), { text: 'Text' }], paras: [{}], objects: { 1: drawing as never, 2: { ...drawing, scale: 10, float: { wrap: 'front', x: 0, y: 0 } } as never } });
    const p = dm as never as { dragging: unknown; view: { toDoc(): { x: number; y: number } }; pointerMove(e: MouseEvent): void; upDownFixed(x: unknown): boolean; scaleShown(id: number, w: number): { scale0: number; most?: number } };
    p.upDownFixed = () => false;
    const room = f.layout().rooms!.get(1)!;
    expect(room).toBeGreaterThan(300);
    const at = (id: number) => f.t.objects[id] as { scale: number; float: { x: number; y: number } };
    p.dragging = { kind: 'resize', id: 1, w0: 300, h0: 150, ...p.scaleShown(1, 300), x0: 500, left: true, top: true, float: { wrap: 'front', x: 200, y: 300 } };
    p.view.toDoc = () => ({ x: -400, y: 0 });
    p.pointerMove(new MouseEvent('pointermove'));
    // (its right and bottom edges stay at 500 and 450)
    expect(at(1).float.x + room).toBeCloseTo(500);
    expect(at(1).float.y + room / 2).toBeCloseTo(450);
    expect(f.layout().sizes.get(1)!.w).toBeCloseTo(room);
    // scale 10, shown as wide as the text: a corner dragged halfway makes it half as wide
    p.dragging = { kind: 'resize', id: 2, w0: room, ...p.scaleShown(2, room), x0: 0 };
    p.view.toDoc = () => ({ x: room / 2, y: 0 });
    p.pointerMove(new MouseEvent('pointermove'));
    expect(f.layout().sizes.get(2)!.w).toBeCloseTo(room / 2);
  }, SLOW);
});

describe('the Editor pane and the Thesaurus', () => {
  const pane = (f: DocFile, spell: [number, number][] = []) => {
    const checks = { spell, issues: [] };
    return new DocProofingUI({ file: () => f, speller: () => null, checks: () => checks, addWord() {}, ignoreWord() {}, show() {}, flash() {}, focus() {} } as never);
  };
  const file = (text: string) => new DocFile(doc({ runs: [{ text }], paras: [{}] }));
  it('looks up a word with letters of two units, and accents of their own, whole', async () => {
    const asked: string[] = [];
    vi.stubGlobal('fetch', async (url: string) => { asked.push(new URL(url).searchParams.get('rel_syn') ?? ''); return { ok: true, json: async () => [] }; });
    // (a mathematical italic small a, U+1D44E, is a letter; e and a combining acute accent, U+0301, are read as é)
    const f = file('An \u{1D44E}lpha cafe\u0301s');
    f.ed.setCaret(7);
    await pane(f).lookUp();
    f.ed.setCaret(12);
    await pane(f).lookUp();
    // (an emoji's variation selector, U+FE0F, before a word is not the word's)
    const g = file('\u26A0\uFE0Fwarning');
    g.ed.setCaret(5);
    await pane(g).lookUp();
    vi.unstubAllGlobals();
    expect(asked.filter(Boolean)).toEqual(['\u{1D44E}lpha', 'cafe\u0301s', 'warning']);
  });
  it('reads the text once for all the problems it shows', () => {
    const f = file('mixx one mixx two mixx');
    const ui = pane(f, [[0, 4], [9, 13], [18, 22]]);
    const read = vi.mocked(revisions.proofedRuns);
    read.mockClear();
    ui.spelling();
    const first = read.mock.calls.length;
    for (let i = 0; i < 2; i++) [...document.querySelectorAll('button')].find((b) => b.textContent === 'Ignore Once')!.click();
    expect(first).toBe(1);
    expect(read.mock.calls.length).toBe(1);
  });
});

describe('smaller ones', () => {
  it('an emptied list of items is empty, though the field had a blank one', () => {
    expect(itemsFromText('', ['a', ''])).toEqual([]);
    expect(itemsFromText('\n', ['a', ''])).toEqual([]);
    expect(itemsFromText('\n', ['', ''])).toEqual(['', '']);
  });
  it('a document with a change anywhere is told, in a cell, a note and a header', () => {
    const t = doc({ runs: [{ text: 'a' }], paras: [{}] });
    const run: TextRun = { text: 'b', rev: revText({ kind: 'ins', author: 'R', date: '2026-01-02T00:00:00Z' }) };
    expect(hasChangesAnywhere(t)).toBe(false);
    expect(hasChangesAnywhere({ ...t, runs: [run] })).toBe(true);
    expect(hasChangesAnywhere({ ...t, objects: { 1: cells([{ runs: [run] }]) } })).toBe(true);
    expect(hasChangesAnywhere({ ...t, hf: { ...t.hf, bodies: { header: { runs: [run] } } } } as never)).toBe(true);
  });
});
