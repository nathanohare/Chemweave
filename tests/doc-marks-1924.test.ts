// @vitest-environment jsdom
//
// Bookmarks, index entries and marked citations of text moved with Track Changes on (after opening the file again, one change
// at a time, between the text and a table cell), typed compound numbers over several runs, copied page numbers, commands
// started from a cell or a header, and small finds in words, bookmarks and Grayscale. No chemistry values.
import { beforeEach, describe, expect, it, vi } from 'vitest';

type Field = { name: string; value?: string };
const win = vi.hoisted(() => ({ reply: null as Record<string, string> | null }));
vi.mock('../src/ui/ask', async (orig) => ({
  ...(await orig<object>()),
  ask: async (_t: string, fields: Field[]) => (win.reply ? { ...Object.fromEntries(fields.map((f) => [f.name, f.value ?? ''])), ...win.reply } : null),
}));

import { docMode, press, type } from './doc-mode-harness';
import { newDocument, objectRun, type DocObject, type DocText } from '../src/document/document';
import { addInnerBookmark, bookmarksOf } from '../src/document/bookmarks';
import { DocFile } from '../src/document/doc-file';
import { paragraphsWith } from '../src/document/index-toa';
import { protection } from '../src/document/protect';
import { changesIn, decide, decideEverywhere, noteCut, revText, setReviewAuthor } from '../src/document/revisions';
import { readDocumentFile, writeDocumentFile } from '../src/io/doc-files';
import type { ParaStyle, TextRun } from '../src/model';
import * as rt from '../src/richtext';
import { compoundNumbers, linkTypedIds, type SiView } from '../src/si/manuscript';
import { DocProofingUI } from '../src/ui/doc-proofing-ui';
import { graySvgUrl } from '../src/ui/print-pictures';

const SLOW = 60000;
const doc = (t: Partial<DocText>): DocText => ({ ...newDocument(), ...t }) as DocText;
const rev = (kind: 'ins' | 'del') => revText({ kind, author: 'Researcher', date: '2026-01-01T00:00:00Z' });
const settle = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); };
const marked = (n: string): ParaStyle => ({ marks: [n], xe: [{ main: n }], ta: [{ short: n, long: `Citation ${n}`, cat: 1 }] });
type Cell = { runs: TextRun[]; paras?: ParaStyle[] };
const table = (...cells: Cell[]): DocObject => ({ kind: 'table', table: { cols: cells.map(() => 100), head: 0, rows: [cells] } }) as never;
/** Each paragraph's text, with its bookmarks, index entries and citations. */
const lines = (t: { runs: TextRun[]; paras?: ParaStyle[] }): string[] => rt.plainText(t.runs).split('\n').map((s, i) => {
  const p = t.paras?.[i] ?? {};
  return `${s}[${(p.marks ?? []).join('+')}|${(p.xe ?? []).map((x) => x.main).join('+')}|${(p.ta ?? []).map((x) => x.short).join('+')}]`;
});
const cellsOf = (t: DocText): string[][] => Object.values(t.objects).flatMap((o) => (o.kind === 'table' ? o.table.rows.flat().map(lines) : []));
type Priv = { startCell(id: number, r: number, c: number): boolean; startBox(id: number): boolean; startHf(page: number, kind: 'header' | 'footer'): boolean; stopBox(): void; cellRange: unknown };
const priv = (dm: unknown) => dm as Priv;

const open = async (t: Partial<DocText>) => {
  let clip: { text?: string; html?: string } = {};
  const { f, ta, dm } = await docMode({ track: true, ...t }, { readPaste: async () => clip, flash: () => {} });
  const take = (kind: 'cut' | 'copy') => {
    const set: Record<string, string> = {}, e = new Event(kind, { bubbles: true, cancelable: true });
    Object.defineProperty(e, 'clipboardData', { value: { setData: (k: string, v: string) => { set[k] = v; }, getData: () => '', types: [], files: [] } });
    ta.dispatchEvent(e);
    clip = { text: set['text/plain'], html: set['text/html'] };
    return clip;
  };
  return { f, dm, ta, p: priv(dm), take, paste: () => dm.paste(null) };
};
const reopened = async (t: DocText, name: string): Promise<DocText> =>
  (await readDocumentFile(await writeDocumentFile(t, name, { picture: async () => null as never, svgToPng: async () => new Uint8Array() } as never), name)).doc;

beforeEach(() => { win.reply = null; setReviewAuthor('Researcher'); });

describe('text moved with Track Changes on, saved and opened again', () => {
  const on = (n: string) => `[${n}|${n}|${n}]`, off = '[||]';
  it.each(['a.docx', 'a.rtf'])('%s: its bookmark, index entry and citation are there once, accepted or rejected', async (name) => {
    const { f, take, paste } = await open({ runs: [{ text: 'Alpha one\nBeta two\nEnd here' }], paras: [marked('A'), {}, {}] });
    f.ed.select(0, 10);
    take('cut');
    f.ed.setCaret(19);
    await paste();
    const t = await reopened(f.t, name);
    expect(lines(decideEverywhere(t, true))).toEqual([`Beta two${off}`, `Alpha one${on('A')}`, `End here${off}`]);
    // (an RTF file does not say that the end of a paragraph was deleted)
    const no = lines(decideEverywhere(t, false));
    if (name === 'a.rtf') expect(no.join(' ').split(on('A'))).toHaveLength(2);
    else expect(no).toEqual([`Alpha one${on('A')}`, `Beta two${off}`, `End here${off}`]);
  }, SLOW);
  it('a rejected copy leaves the entries of the text it was copied from', async () => {
    const { f, take, paste } = await open({ runs: [{ text: 'Alpha one\nBeta two\nEnd here' }], paras: [marked('A'), {}, {}] });
    f.ed.select(0, 10);
    take('copy');
    f.ed.setCaret(19);
    await paste();
    const t = await reopened(f.t, 'a.docx');
    expect(lines(decideEverywhere(t, false))).toEqual([`Alpha one${on('A')}`, `Beta two${off}`, `End here${off}`]);
  }, SLOW);
  it('entries that say the same in paragraphs nothing was moved between all stay', async () => {
    const ins = rev('ins'), del = rev('del'), benzene = (): ParaStyle => ({ xe: [{ main: 'benzene' }] });
    const kept = async (runs: TextRun[], paras: ParaStyle[], accept: boolean) => lines(decideEverywhere(await reopened(doc({ runs, paras }), 'a.docx'), accept));
    // (a word deleted in one, and put in in the other: what Mark All marked)
    const word = [{ text: 'Benzene is ' }, { text: 'the ', rev: del }, { text: 'solvent\nIn benzene ' }, { text: 'the ', rev: ins }, { text: 'rate is low' }];
    for (const yes of [true, false]) for (const s of await kept(word, [benzene(), benzene()], yes)) expect(s).toContain('[|benzene|]');
    // (a paragraph typed before a marked one has its entry until it is rejected)
    const typed = [{ text: 'benzene\n', rev: ins }, { text: 'Aldehydes\nmore on benzene here' }];
    expect(await kept(typed, [benzene(), {}, benzene()], false)).toEqual(['Aldehydes[|benzene|]', 'more on benzene here[|benzene|]']);
    // (a phrase deleted in one, and in a paragraph put in with the entry: the first keeps its own)
    const phrase = [{ text: 'The reaction ', rev: del }, { text: 'Benzene stays\n' }, { text: 'The reaction of benzene\n', rev: ins }, { text: 'End' }];
    expect(await kept(phrase, [benzene(), benzene(), {}], true)).toEqual(['Benzene stays[|benzene|]', 'The reaction of benzene[|benzene|]', 'End[||]']);
  }, SLOW);
  it('the bookmark of a cell cut and pasted into another table is listed once', async () => {
    const t = doc({ runs: [objectRun(1, {}), { text: '\n' }, objectRun(2, {}), { text: '\nEnd' }], paras: [{}, {}, {}], objects: { 1: table({ runs: [{ text: 'One', rev: rev('del') }], paras: [marked('A')] }), 2: table({ runs: [{ text: 'One', rev: rev('ins') }], paras: [marked('A')] }) } });
    const back = await reopened(t, 'a.docx');
    expect(bookmarksOf(back).map((b) => [b.name, b.para])).toEqual([['A', 1]]);
    expect(cellsOf(decideEverywhere(back, true)).flat()).toEqual(['[||]', `One${on('A')}`]);
  }, SLOW);
  it('cells cut and pasted leave nothing where they were cut', async () => {
    const { f, take, paste, p } = await open({ runs: [objectRun(1, {}), { text: '\nEnd\n' }], paras: [{}, {}, {}], objects: { 1: table({ runs: [{ text: 'One' }], paras: [marked('A')] }, { runs: [{ text: 'Two' }], paras: [marked('B')] }) } });
    p.startCell(1, 0, 0);
    p.cellRange = { id: 1, r0: 0, c0: 0, r1: 0, c1: 1 };
    take('cut');
    p.stopBox();
    f.ed.setCaret(f.ed.text.length);
    await paste();
    const t = await reopened(f.t, 'a.docx');
    expect(bookmarksOf(t).map((b) => b.name)).toEqual(['A', 'B']);
    expect(cellsOf(decideEverywhere(t, true)).flat().filter((s) => s !== off).sort()).toEqual([`One${on('A')}`, `Two${on('B')}`]);
  }, SLOW);
});

describe('text moved with Track Changes on', () => {
  it('keeps the marks of a second move when the changes are rejected one at a time', async () => {
    const { f, take, paste } = await open({ runs: [{ text: 'Alpha\nBeta\nGamma\nDelta\nEnd' }], paras: [{}, {}, marked('C'), {}, {}] });
    const was = lines(f.t);
    const move = async (words: string, before: string) => {
      const a = f.ed.text.indexOf(words);
      f.ed.select(a, a + words.length);
      take('cut');
      f.ed.setCaret(f.ed.text.indexOf(before));
      await paste();
    };
    await move('Alpha\n', 'Gamma');
    await move('Gamma\n', 'End');
    let t = f.t;
    for (let c = changesIn(t.runs), n = 0; c.length && n < 20; c = changesIn(t.runs), n++) t = { ...t, ...decide(t, false, c[0].start, c[0].end) };
    expect(lines(t)).toEqual(was);
  }, SLOW);
  it('from the text into a table cell and back has its marks in one place, accepted or rejected', async () => {
    const start = (): Partial<DocText> => ({ runs: [{ text: 'Alpha\nBeta\n' }, objectRun(1, {}), { text: '\nEnd' }], paras: [marked('A'), {}, {}, {}], objects: { 1: table({ runs: [{ text: 'Cell\nTwo' }], paras: [marked('C'), {}] }) } });
    const all = (t: DocText) => [...lines(t), ...cellsOf(t).flat()].join(' ');
    for (const from of ['text', 'cell']) {
      const { f, take, paste, p } = await open(start());
      const was = all(f.t);
      if (from === 'cell') p.startCell(1, 0, 0);
      const ed = f.textEd;
      ed.select(0, ed.text.indexOf('\n') + 1);
      take('cut');
      if (from === 'cell') { p.stopBox(); f.ed.setCaret(6); } else { p.startCell(1, 0, 0); f.box!.ed.setCaret(5); }
      await paste();
      const yes = all(decideEverywhere(f.t, true));
      for (const n of ['A', 'C']) expect(yes.split(`[${n}|${n}|${n}]`)).toHaveLength(2);
      expect(all(decideEverywhere(f.t, false))).toBe(was);
    }
  }, SLOW);
});

it('a section break rejected with its header leaves the bookmarks of the header after it', () => {
  const head = (n: string, r?: 'ins' | 'del') => ({ bodies: { header: { runs: [{ text: n, ...(r ? { rev: rev(r) } : {}) }], paras: [{ marks: [n] }] } } });
  const section = (n: string, r?: 'ins' | 'del') => ({ section: { page: newDocument().page, hf: head(n, r) } }) as never as ParaStyle;
  const t = doc({ runs: [{ text: 'One\n' }, { text: 'Two\n', rev: rev('ins') }, { text: 'Three\nEnd' }], paras: [{ marks: ['C'] }, section('B'), section('C'), {}] });
  const no = decideEverywhere(t, false), left = no.paras.flatMap((p) => (p as { section?: { hf?: { bodies: { header: { paras: ParaStyle[] } } } } }).section?.hf?.bodies.header.paras[0].marks ?? []);
  expect(left).toContain('C');
});

describe('Make Compound Numbers', () => {
  const target = (key: string, label: string) => ({ key, kind: 'compound', label, caption: '' });
  const view = { targets: [target('c-b', '1b'), target('c-prime', '1b′'), target('c-12', '12')], pages: new Map() } as unknown as SiView;
  const linked = (runs: TextRun[]) => { const { t } = linkTypedIds(doc({ runs, paras: [{}] }), view); return { t, si: compoundNumbers(t).map((n) => n.si) }; };
  const b = (text: string, r?: 'ins' | 'del'): TextRun => ({ text, bold: true, ...(r ? { rev: rev(r) } : {}) });
  it('links a typed number with a tracked prime as the compound with the prime', () => {
    const { t, si } = linked([{ text: 'Ester ' }, b('1b'), b('′', 'ins'), { text: ' was made.' }]);
    expect(si).toEqual([{ 'b′': 'c-prime' }]);
    // (the prime is still a tracked change)
    expect(t.runs.filter((r) => r.rev).map((r) => r.text)).toEqual(['′']);
  });
  it('links a number whose letter was replaced with Track Changes on by its new letter', () => {
    expect(linked([{ text: 'Ester ' }, b('1'), b('a', 'del'), b('b', 'ins'), { text: ' was made.' }]).si).toEqual([{ b: 'c-b' }]);
  });
  it('leaves a number of which some digits are a tracked change as typed', () => {
    for (const runs of [[b('1', 'ins'), b('2')], [b('1'), b('2', 'ins')], [b('1'), { text: 'a', rev: rev('del') }, b('2')],
      [b('1'), b('2', 'del')], [b('1', 'del'), b('2')], [b('1'), b('2', 'del'), b('a')], [b('1'), b('2', 'del'), b('5', 'ins')], [b('1', 'del'), b('3', 'ins'), b('2')]]) {
      const all = [{ text: 'Ester ' }, ...runs, { text: ' was made.' }], { t } = linked(all);
      expect(t.runs).toEqual(all);
    }
  });
  it('links a number replaced whole with Track Changes on, before and after', () => {
    const { t } = linked([{ text: 'Ester ' }, b('3', 'del'), b('12', 'ins'), { text: ' was made.' }]);
    expect(t.runs.filter((r) => r.obj !== undefined).map((r) => r.rev)).toEqual([rev('del'), rev('ins')]);
  });
  it('links a number whose digits are in two runs as one number', () => {
    expect(linked([{ text: 'Ester ' }, b('1'), { ...b('2'), color: '#ff0000' }, { text: ' was made.' }]).si).toEqual([{ '': 'c-12' }]);
  });
});

it('a page number copied for another program is the page, in the text and in a cell', async () => {
  const long = Array.from({ length: 150 }, (_x, i) => `Line ${i + 1}`).join('\n');
  const { f, take, p } = await open({
    runs: [{ text: 'On ' }, objectRun(2, {}), { text: '\n' }, objectRun(1, {}), { text: `\n${long}\nHere` }], paras: [...Array.from({ length: 152 }, () => ({})), { marks: ['Here'] }],
    objects: { 1: table({ runs: [{ text: 'At ' }, objectRun(3, {})] }), 2: { kind: 'field', code: 'pageref', target: 'Here' }, 3: { kind: 'field', code: 'pageref', target: 'Here' } } as never,
  });
  const page = f.layout().pages.at(-1)!.number;
  expect(Number(page)).toBeGreaterThan(1);
  f.ed.select(0, 4);
  expect(take('copy').text).toBe(`On ${page}`);
  p.startCell(1, 0, 0);
  f.box!.ed.select(0, 4);
  expect(take('copy').text).toBe(`At ${page}`);
}, SLOW);

describe('a command started from a table cell or a header', () => {
  const start = (more: Partial<DocText> = {}) => docMode({ runs: [objectRun(1, {}), { text: '\nEnd' }], paras: [{}, {}], objects: { 1: table({ runs: [{ text: 'Ketone' }] }) }, ...more }, { flash: () => {}, openReferences: async () => {} });
  it.each(['track-changes', 'doc-properties', 'note-options', 'page-borders', 'manage-references', 'review-name'])('%s: typing goes on in the cell, whether it is used or canceled', async (cmd) => {
    for (const reply of [{}, null]) {
      win.reply = reply;
      const { dm, f, ta } = await start();
      priv(dm).startCell(1, 0, 0);
      f.box!.ed.setCaret(6);
      dm.run(cmd);
      await settle();
      type(ta, 'z');
      expect(cellsOf(f.t)[0][0]).toBe('Ketonez[||]');
      expect(rt.plainText(f.t.runs)).toBe('￼\nEnd');
    }
  }, SLOW);
  it.each(['text box', 'header'])('goes on in a %s too', async (where) => {
    const box = { kind: 'textbox', w: 200, h: 60, runs: [{ text: 'Note' }], paras: [{}], float: { wrap: 'square', x: 0, y: 0 } };
    const { dm, f, ta } = await docMode({ runs: [objectRun(1, {}), { text: '\nEnd' }], paras: [{}, {}], objects: { 1: box } as never, hf: { bodies: { header: { runs: [{ text: 'Note' }], paras: [{}] } } } as never }, { flash: () => {} });
    expect(where === 'header' ? priv(dm).startHf(0, 'header') : priv(dm).startBox(1)).toBe(true);
    f.box!.ed.setCaret(4);
    dm.run('doc-properties');
    await settle();
    type(ta, 'z');
    expect(f.box!.ed.text).toBe('Notez');
    expect(rt.plainText(f.t.runs)).toBe('￼\nEnd');
  }, SLOW);
  it('is not gone back to once a key was pressed in the text', async () => {
    const { dm, f, ta } = await start();
    priv(dm).startCell(1, 0, 0);
    dm.run('doc-properties');
    press(ta, 'Shift');
    await settle();
    expect(f.box).toBeFalsy();
  }, SLOW);
  it('that asks first and is turned away in a protected document keeps the cell and what is selected', async () => {
    win.reply = { on: 'true' };
    const { dm, f } = await start({ protect: protection('readOnly', '') });
    const before = f.t;
    priv(dm).startCell(1, 0, 0);
    f.box!.ed.select(1, 4);
    dm.run('page-borders');
    await settle();
    expect(f.t).toBe(before);
    expect(f.box?.id).toBe(1);
    expect([f.box!.ed.start, f.box!.ed.end]).toEqual([1, 4]);
  }, SLOW);
  it('and turned away in a protected document keeps the header open', async () => {
    const { dm, f } = await start({ hf: { bodies: { header: { runs: [{ text: 'Report' }], paras: [{}] } } } as never, protect: protection('readOnly', '') });
    expect(priv(dm).startHf(0, 'header')).toBe(true);
    f.box!.ed.select(1, 4);
    dm.run('insert-text-box');
    await settle();
    expect(f.box?.hf?.kind).toBe('header');
    expect([f.box!.ed.start, f.box!.ed.end]).toEqual([1, 4]);
  }, SLOW);
});

describe('small finds', () => {
  it('Mark All takes a hyphen or joiner that does not show as part of the word', () => {
    for (const c of ['\u00ad', '\u200c', '\u200d', '\u2060']) {
      expect(paragraphsWith({ runs: [{ text: `co${c}operate\nmini${c}co\na co${c} b` }] }, 'co')).toEqual([2]);
    }
  });
  it('a bookmark added to a cell that was cut goes with it when that is accepted', () => {
    const cut = { runs: [{ text: 'One', rev: rev('del') }], paras: noteCut([{ marks: ['Alkene'] }]) };
    const t = addInnerBookmark(doc({ runs: [objectRun(1, {}), { text: '\nEnd' }], paras: [{}, {}], objects: { 1: table(cut) } }), { id: 1, cell: { r: 0, c: 0 }, para: 0 }, 'Extra');
    expect(bookmarksOf(decideEverywhere(t, true))).toEqual([]);
  });
  it('the bookmark of a cell that was cut is listed once, where it was pasted in the text or a header', () => {
    const cut = () => ({ runs: [{ text: 'One', rev: rev('del') }], paras: noteCut([{ marks: ['Alkene'] }]) });
    const inText = doc({ runs: [objectRun(1, {}), { text: '\nOne' }], paras: [{}, { marks: ['Alkene'] }], objects: { 1: table(cut()) } });
    expect(bookmarksOf(inText).map((b) => [b.name, b.para])).toEqual([['Alkene', 1]]);
    // (and is the cell's again once the pasted text is gone)
    expect(bookmarksOf({ ...inText, paras: [{}, {}] }).map((b) => b.para)).toEqual([0]);
    const inHeader = doc({ runs: [objectRun(1, {}), { text: '\nEnd' }], paras: [{}, {}], objects: { 1: table(cut()) }, hf: { bodies: { header: { runs: [{ text: 'One' }], paras: [{ marks: ['Alkene'] }] } } } as never });
    expect(bookmarksOf(inHeader)).toHaveLength(1);
    expect(bookmarksOf(inHeader)[0].hf).toBe(true);
  });
  it('the Thesaurus leaves a word joiner beside the word it replaces', async () => {
    vi.stubGlobal('fetch', async () => ({ ok: true, json: async () => [{ word: 'fresh' }] }));
    const f = new DocFile(doc({ runs: [{ text: 'a \u2060known\u2060\ufeff b' }], paras: [{}] }));
    const pane = new DocProofingUI({ file: () => f, speller: () => null, checks: () => ({ spell: [], issues: [] }), addWord() {}, ignoreWord() {}, show() {}, flash() {}, focus() {} } as never);
    f.ed.setCaret(5);
    await pane.lookUp();
    vi.unstubAllGlobals();
    [...document.querySelectorAll<HTMLButtonElement>('.th-list button')].at(-1)!.click();
    expect(f.ed.text).toBe('a \u2060fresh\u2060\ufeff b');
  });
  it('Grayscale takes pictures with a space before the address or the address broken over lines', async () => {
    const png = 'data:image/png;base64,iVBORw0KGgo=';
    const gray = async (style: string) => decodeURIComponent((await graySvgUrl(`data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg"><style>.a{background:${style}}</style></svg>`)}`, async (s) => `${s}GRAY`)).split(',').slice(1).join(','));
    expect(await gray(`image-set(" ${png}" 1x)`)).toContain(`"${png}GRAY"`);
    // (a backslash and a line break in a text are nothing: CSS Syntax Level 3, 4.3.5)
    // (a form feed can't be in an SVG file: XML 1.0, 2.2, Char)
    for (const nl of ['\n', '\r\n', '\r']) expect(await gray(`url("data\\${nl}:image/png;base64,iVBOR\\${nl}w0KGgo=")`)).toContain(`"${png}GRAY"`);
  });
});
