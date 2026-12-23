// @vitest-environment jsdom
//
// Compound numbers with a tracked prime, page references to a caption in a text box or a table row, and commands
// started from a table cell. No chemistry values.
import { beforeEach, describe, expect, it, vi } from 'vitest';

type Field = { name: string; value?: string; options?: { value: string; label: string }[] };
const win = vi.hoisted(() => ({ reply: {} as Record<string, string> }));
vi.mock('../src/ui/ask', async (orig) => ({
  ...(await orig<object>()),
  ask: async (_t: string, fields: Field[]) => ({ ...Object.fromEntries(fields.map((f) => [f.name, f.value ?? ''])), ...win.reply }),
  askChoice: async () => 'yes',
}));

import { docMode, type } from './doc-mode-harness';
import { COMPOUND, objectRun, type DocObject, type DocText } from '../src/document/document';
import { bookmarkInner } from '../src/document/bookmarks';
import { protection } from '../src/document/protect';
import { goneInView, revText, setReviewAuthor } from '../src/document/revisions';
import { manuscriptIds, nextLetter, numberKey, type SiView } from '../src/si/manuscript';
import type { DocSiUI } from '../src/ui/doc-si';
import type { TextRun } from '../src/model';
import { readDocx } from '../src/io/docx-read';
import { writeDocx } from '../src/io/docx-write';
import { readOdt, writeOdt } from '../src/io/odt';
import { readRtf, writeRtf } from '../src/io/rtf';
import * as rt from '../src/richtext';

const SLOW = 60000;
const ins = revText({ kind: 'ins', author: 'Researcher', date: '2026-01-01T00:00:00Z' }), del = revText({ kind: 'del', author: 'Researcher', date: '2026-01-01T00:00:00Z' });
const settle = async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); };
type Priv = { startCell(id: number, r: number, c: number): boolean; startBox(id: number): boolean; inserts: { crossReference(): Promise<void> }; siUi: DocSiUI };
const priv = (dm: unknown) => dm as Priv;
const inner = (t: DocText, id: number, r = 0): string => { const o = t.objects[id] as { runs?: TextRun[]; table?: { rows: { runs: TextRun[] }[][] } }; return rt.plainText(o.table ? o.table.rows[r][0].runs : o.runs!); };

beforeEach(() => { win.reply = {}; setReviewAuthor('Researcher'); });

describe('a compound number with a tracked prime', () => {
  const number = (after: TextRun[], si: Record<string, string> = { b: 'c-b', 'b′': 'c-prime' }): Pick<DocText, 'runs' | 'objects'> & DocText =>
    ({ runs: [{ text: 'Ester ' }, objectRun(1, { bold: true }), ...after], paras: [{}], objects: { 1: { kind: 'seq', name: COMPOUND, si } } } as never);
  const hides = (r: TextRun) => goneInView(r, { mode: 'none' });
  it('is the SI compound of the whole number, in every view', () => {
    const t = number([{ text: 'b', bold: true }, { text: '′', bold: true, rev: ins }, { text: ' was' }]);
    expect(numberKey(t, 1)).toEqual({ key: 'c-prime', id: '1b′' });
    expect(numberKey(t, 1, hides)).toEqual({ key: 'c-prime', id: '1b′' });
  });
  it('is the one shown in No Markup after a tracked replacement of its letter', () => {
    const t = number([{ text: 'a', bold: true, rev: del }, { text: 'b', bold: true, rev: ins }, { text: '′', bold: true }, { text: ' was' }], { 'a′': 'c-a', 'b′': 'c-prime' });
    expect(numberKey(t, 1, hides)).toEqual({ key: 'c-prime', id: '1b′' });
  });
  it('is the number as it was in the Original view', () => {
    const t = number([{ text: 'a', bold: true, rev: del }, { text: 'b', bold: true, rev: ins }, { text: '′', bold: true }], { 'a′': 'c-a', 'b′': 'c-prime' });
    expect(numberKey(t, 1, (r) => goneInView(r, { mode: 'original' }))).toEqual({ key: 'c-a', id: '1a′' });
    expect(numberKey(t, 1, (r) => goneInView(r, { mode: 'all' }))).toEqual({ key: 'c-prime', id: '1b′' });
  });
  it('takes no footnote letter or word in another look for its own', () => {
    expect(numberKey(number([{ text: 'b', bold: true }, { text: 'a', sup: true }]), 1)).toEqual({ key: 'c-b', id: '1b' });
    expect(numberKey(number([{ text: 'b', bold: true }, { text: 'c', italic: true }]), 1)).toEqual({ key: 'c-b', id: '1b' });
  });
  it('is read the same by Check Against SI in the Original view', () => {
    const t = number([{ text: 'a', bold: true, rev: del }, { text: 'b', bold: true, rev: ins }, { text: ' was' }], { a: 'c-a', b: 'c-b' });
    const view = { targets: [{ key: 'c-a', kind: 'compound', label: '1a', caption: '' }, { key: 'c-b', kind: 'compound', label: '1b', caption: '' }], pages: new Map() } as unknown as SiView;
    const ids = (mode: 'original' | 'none') => [...manuscriptIds(t, view, (r) => goneInView(r, { mode })).entries()].flatMap(([k, v]) => [k, ...v]);
    expect(ids('original')).toEqual(['c-a', '1a']);
    expect(ids('none')).toEqual(['c-b', '1b']);
  });
  it('is without a raised footnote letter right after it, and with every prime', () => {
    expect(numberKey(number([{ text: 'a', sup: true }, { text: ' was' }], { a: 'c-a', '': 'c-1' }), 1)).toEqual({ key: 'c-1', id: '1' });
    expect(numberKey(number([{ text: 'b', bold: true }, { text: '′', rev: ins }, { text: '′', rev: ins }, { text: ' was' }], { 'b′′': 'c-two' }), 1)).toEqual({ key: 'c-two', id: '1b′′' });
  });
  it('that is deleted itself is read without a letter put in after that', () => {
    const t = number([{ text: 'a', rev: del }, { text: 'b', rev: ins }], { a: 'c-a' });
    t.runs = t.runs.map((r) => (r.obj ? { ...r, rev: del } : r));
    expect(numberKey(t, 1)).toEqual({ key: 'c-a', id: '1a' });
  });
  it('is found in a table cell too', () => {
    const t = number([{ text: 'b' }]);
    expect(numberKey({ ...t, runs: [objectRun(5, {})], objects: { ...t.objects, 5: { kind: 'table', table: { cols: [100], head: 0, rows: [[{ runs: t.runs }]] } } as never } }, 1)).toEqual({ key: 'c-b', id: '1b' });
  });
  it('a letter only in deleted text is still used', () => {
    const view = { targets: [], pages: new Map() } as unknown as SiView;
    expect(nextLetter(number([{ text: 'a', bold: true, rev: del }, { text: 'b', bold: true, rev: ins }], {}), 1, view)).toBe('c');
    expect(nextLetter(number([{ text: 'a', bold: true, rev: del }, { text: 'b', italic: true, rev: del }, { text: 'c', bold: true, rev: ins }], {}), 1, view)).toBe('d');
  });
});

/** A caption's text: the figure number `id`, and its words. */
const caption = (id: number): TextRun[] => [{ text: 'Figure ' }, objectRun(id, {}), { text: '. Setup' }];
const long = (n: number): string => Array.from({ length: n }, (_x, i) => `Line ${i + 1}`).join('\n');

describe('a page reference to a caption inside an object', () => {
  const refer = async (t: Partial<DocText>) => {
    const { dm, f } = await docMode(t);
    f.ed.setCaret(0);
    win.reply = { target: 'c:9', what: 'page' };
    await priv(dm).inserts.crossReference();
    const [id] = Object.entries(f.t.objects).find(([, o]) => o.kind === 'field')!;
    return { f, id: Number(id) };
  };
  const tall = (rows: number): DocObject => ({ kind: 'table', table: { cols: [200], head: 0, rows: Array.from({ length: rows }, (_x, i) => [i === rows - 1 ? { runs: caption(9) } : { runs: [{ text: `Row ${i + 1}` }] }]) } }) as never;
  it('in a table row on a later page is that row\'s page', async () => {
    const { f, id } = await refer({ runs: [{ text: 'See \n' }, objectRun(1, {})], paras: [{}, {}], objects: { 1: tall(120), 9: { kind: 'seq', name: 'Figure' } } as never });
    const lay = f.layout(), page = lay.pages[lay.tables.get(1)!.rows.at(-1)!.page].number;
    expect(Number(page)).toBeGreaterThan(1);
    expect(lay.fields.get(id)).toBe(page);
    expect(bookmarkInner(f.t, '_Cap9')).toMatchObject({ id: 1, cell: { r: 119, c: 0 } });
  }, SLOW);
  it('in a text box is the page the box is on', async () => {
    const box = { kind: 'textbox', w: 200, h: 60, runs: caption(9), paras: [{}], float: { wrap: 'square', x: 0, y: 0 } };
    const { f, id } = await refer({ runs: [{ text: `See \n${long(150)}\n` }, objectRun(1, {}), { text: 'End' }], paras: Array.from({ length: 152 }, () => ({})), objects: { 1: box, 9: { kind: 'seq', name: 'Figure' } } as never });
    const lay = f.layout(), page = lay.pages[lay.objects.find((o) => o.id === 1)!.page].number;
    expect(Number(page)).toBeGreaterThan(1);
    expect(lay.fields.get(id)).toBe(page);
  }, SLOW);
  it('is right in a saved Word, RTF and OpenDocument file, and its bookmark comes back', async () => {
    const { f, id } = await refer({ runs: [{ text: 'See \n' }, objectRun(1, {})], paras: [{}, {}], objects: { 1: tall(120), 9: { kind: 'seq', name: 'Figure' } } as never });
    const shown = f.layout().fields.get(id)!;
    const { innerPages, paragraphPages } = await import('../src/document/doc-file');
    const inside = innerPages.get(f.t)!, pages = paragraphPages.get(f.t)!;
    const docx = await writeDocx(f.t, { picture: async () => null as never, svgToPng: async () => new Uint8Array(), pages: () => pages, pageCount: () => 9, innerPages: () => inside } as never);
    const back = [await readDocx(docx, {} as never), await readRtf(await writeRtf(f.t, { pages, pageCount: 9, innerPages: inside } as never)), await readOdt(await writeOdt(f.t, { pages, pageCount: 9, innerPages: inside } as never))];
    const { strFromU8, unzipSync } = await import('fflate');
    const xml = strFromU8(unzipSync(docx)['word/document.xml']), field = xml.slice(xml.indexOf('PAGEREF'));
    expect(Number(shown)).toBeGreaterThan(1);
    expect(field.slice(0, field.indexOf('</w:p>'))).toContain(`>${shown}</w:t>`);
    for (const got of back) {
      const t = ('doc' in got ? got.doc : got) as DocText;
      expect(bookmarkInner(t, '_Cap9')?.cell).toEqual({ r: 119, c: 0 });
      // (Word's is a field, checked above; the others have the page as text)
      if (got !== back[0]) expect(rt.plainText(t.runs).split('\n')[0]).toBe(`${shown}See `);
    }
  }, SLOW);
});

describe('Document: commands started from a table cell', () => {
  const cell = (runs: TextRun[]): DocObject => ({ kind: 'table', table: { cols: [120], head: 0, rows: [[{ runs }]] } }) as never;
  it.each(['si-link', 'si-update'])('%s: typing goes on in the cell', async (cmd) => {
    const { dm, f, ta } = await docMode({ runs: [objectRun(1, {}), { text: '\nEnd' }], paras: [{}, {}], objects: { 1: cell([{ text: 'Ketone' }]) } as never });
    (priv(dm).siUi as never as { view: () => unknown }).view = async () => null;
    priv(dm).startCell(1, 0, 0);
    f.box!.ed.setCaret(6);
    dm.run(cmd);
    await settle();
    type(ta, 'z');
    expect(inner(f.t, 1)).toBe('Ketonez');
    expect(rt.plainText(f.t.runs)).toBe('￼\nEnd');
  }, SLOW);
  it.each(['insert-bibliography', 'insert-text-box'])('%s turned away in a protected document keeps the cell and what is selected', async (cmd) => {
    const { dm, f } = await docMode({ runs: [objectRun(1, {}), { text: '\nEnd' }], paras: [{}, {}], objects: { 1: cell([{ text: 'Ketone' }]) } as never, protect: protection('readOnly', '') });
    const before = f.t;
    priv(dm).startCell(1, 0, 0);
    f.box!.ed.select(1, 4);
    dm.run(cmd);
    await settle();
    expect(f.t).toBe(before);
    expect(f.box?.id).toBe(1);
    expect([f.box!.ed.start, f.box!.ed.end]).toEqual([1, 4]);
  }, SLOW);
});
