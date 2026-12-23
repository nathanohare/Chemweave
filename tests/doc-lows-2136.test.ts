// @vitest-environment jsdom
//
// Text moved with Track Changes on in RTF files, moves decided one at a time, cut cells pasted as paragraphs, moves into a header, commands canceled when
// started from a cell, page numbers copied from a header, and small finds in words and compound numbers. No chemistry values.
import { beforeEach, describe, expect, it, vi } from 'vitest';

type Field = { name: string; value?: string };
const win = vi.hoisted(() => ({ reply: null as Record<string, string> | null }));
vi.mock('../src/ui/ask', async (orig) => ({
  ...(await orig<object>()),
  ask: async (_t: string, fields: Field[]) => (win.reply ? { ...Object.fromEntries(fields.map((f) => [f.name, f.value ?? ''])), ...win.reply } : null),
}));

import { docMode, type } from './doc-mode-harness';
import { newDocument, objectRun, type DocObject, type DocText } from '../src/document/document';
import { bookmarksOf } from '../src/document/bookmarks';
import { findAll } from '../src/document/find';
import { paragraphsWith } from '../src/document/index-toa';
import { changesIn, decide, decideEverywhere, revText, setReviewAuthor } from '../src/document/revisions';
import { readDocumentFile, writeDocumentFile } from '../src/io/doc-files';
import type { ParaStyle, TextRun } from '../src/model';
import * as rt from '../src/richtext';
import { linkTypedIds, type SiView } from '../src/si/manuscript';
import { writeRtf } from '../src/io/rtf';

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

const headers = (t: DocText): string[][] => Object.values(t.hf.bodies ?? {}).map((b) => lines(b!));
const W = 'Ketone reacts with a base';

describe.each(['a.docx', 'a.rtf'])('%s with tracked changes, opened again', (name) => {
  it('has a deleted paragraph back as its own one when that is rejected', async () => {
    const { f, take } = await open({ runs: [{ text: `${W}\nMiddle\nEnd` }], paras: [marked('A'), {}, {}] });
    f.ed.select(0, W.length + 1);
    take('cut');
    const back = await reopened(f.t, name);
    expect(lines(decideEverywhere(back, false))).toEqual([`${W}[A|A|A]`, 'Middle[||]', 'End[||]']);
    expect(lines(decideEverywhere(back, true))).toEqual(['Middle[||]', 'End[||]']);
  }, SLOW);
  it.runIf(name === 'a.rtf').each([
    ['at the end', [{ text: 'One' }, { text: '\n', rev: rev('ins') }], ['One', ''], ['One']],
    ['at the end, after spaces', [{ text: 'One  ' }, { text: '\n', rev: rev('del') }], ['One  '], ['One  ', '']],
    ['at the start', [{ text: '\n', rev: rev('del') }, { text: 'One' }], ['One'], ['', 'One']],
    ['alone', [{ text: '\n', rev: rev('ins') }], ['', ''], ['']],
  ] as [string, TextRun[], string[], string[]][])('has a tracked paragraph end %s of a note, a text box, a header and a cell', async (_what, runs, yes, no) => {
    const paras = rt.plainText(runs).split('\n').map(() => ({}));
    const back = await reopened(doc({
      runs: [{ text: 'Text' }, objectRun(1, {}), objectRun(2, {}), { text: '\n' }, objectRun(3, {}), objectRun(4, {}), { text: '\nEnd' }], paras: [{}, {}, {}],
      objects: { 1: { kind: 'note', runs, paras }, 2: { kind: 'note', end: true, runs, paras }, 3: { kind: 'textbox', runs, paras, w: 100, h: 50, float: { wrap: 'square', x: 0, y: 0 } }, 4: table({ runs, paras }) } as never,
      hf: { ...newDocument().hf, bodies: { header: { runs, paras } } },
    }), name);
    const texts = (t: DocText) => [...Object.values(t.objects).flatMap((o): Cell[] => (o.kind === 'table' ? o.table.rows.flat() : o.kind === 'note' || o.kind === 'textbox' ? [o] : [])), ...Object.values(t.hf.bodies ?? {})].map((x) => rt.plainText(x!.runs).split('\n'));
    for (const [accept, want] of [[true, yes], [false, no]] as const) {
      const got = texts(decideEverywhere(back, accept));
      // (a header with no words in it is none)
      expect(got).toHaveLength(rt.plainText(runs).trim() ? 5 : 4);
      for (const x of got) expect(x).toEqual(want);
    }
  }, SLOW);
  it('has the marks of text moved into a cell where it is, accepted or rejected', async () => {
    const { f, p, take, paste } = await open({ runs: [objectRun(1, {}), { text: `\n${W}\nMiddle\nEnd` }], paras: [{}, marked('A'), {}, {}], objects: { 1: table({ runs: [{ text: 'Cell' }] }) } });
    f.ed.select(2, W.length + 3);
    take('cut');
    p.startCell(1, 0, 0);
    f.box!.ed.setCaret(0);
    await paste();
    p.stopBox();
    const back = await reopened(f.t, name), yes = decideEverywhere(back, true), no = decideEverywhere(back, false);
    expect(lines(yes)).toEqual(['\ufffc[||]', 'Middle[||]', 'End[||]']);
    expect(cellsOf(yes)).toEqual([[`${W}[A|A|A]`, 'Cell[||]']]);
    expect(lines(no)).toEqual(['\ufffc[||]', `${W}[A|A|A]`, 'Middle[||]', 'End[||]']);
    expect(cellsOf(no)[0].at(-1)).toBe('Cell[||]');
  }, SLOW);
  it('knows a moved paragraph that was edited after it was pasted by its bookmark', async () => {
    const { f, take, paste } = await open({ runs: [{ text: `Start\n${W}\nMiddle\nEnd` }], paras: [{}, marked('A'), marked('B'), {}] });
    f.ed.select(6, 7 + W.length);
    take('cut');
    f.ed.setCaret(f.ed.text.length - 3);
    await paste();
    f.ed.setCaret(f.ed.text.lastIndexOf('base'));
    f.ed.type('strong ');
    const back = await reopened(f.t, name);
    expect(lines(decideEverywhere(back, true))).toEqual(['Start[||]', 'Middle[B|B|B]', 'Ketone reacts with a strong base[A|A|A]', 'End[||]']);
    expect(lines(decideEverywhere(back, false))).toEqual(['Start[||]', `${W}[A|A|A]`, 'Middle[B|B|B]', 'End[||]']);
  }, SLOW);
  it('has the marks of a cut cell pasted as paragraphs where its text is', async () => {
    const { f, p, take, paste } = await open({ runs: [{ text: 'Start\n' }, objectRun(1, {}), { text: '\nEnd' }], paras: [{}, {}, {}], objects: { 1: table({ runs: [{ text: `${W}\nmore` }], paras: [marked('A'), {}] }) } });
    p.startCell(1, 0, 0);
    f.box!.ed.select(0, W.length + 5);
    take('cut');
    p.stopBox();
    f.ed.setCaret(f.ed.text.length - 3);
    await paste();
    const back = await reopened(f.t, name), yes = decideEverywhere(back, true), no = decideEverywhere(back, false);
    for (const t of [yes, no]) expect(bookmarksOf(t).map((b) => b.name)).toEqual(['A']);
    expect(lines(yes)).toContain(`${W}[A|A|A]`);
    expect(new Set(cellsOf(yes).flat())).toEqual(new Set(['[||]']));
    expect(cellsOf(no)).toEqual([[`${W}[A|A|A]`, 'more[||]']]);
  }, SLOW);
  it('has the marks of a cut cell pasted in front of other text where its text is', async () => {
    const { f, p, take, paste } = await open({ runs: [{ text: 'Start\n' }, objectRun(1, {}), { text: '\nEnd' }], paras: [{}, {}, {}], objects: { 1: table({ runs: [{ text: `One\n${W}` }], paras: [{}, marked('A')] }) } });
    p.startCell(1, 0, 0);
    f.box!.ed.select(0, W.length + 4);
    take('cut');
    p.stopBox();
    f.ed.setCaret(f.ed.text.length - 3);
    await paste();
    const back = await reopened(f.t, name), yes = decideEverywhere(back, true), no = decideEverywhere(back, false);
    expect(lines(yes).at(-1)).toBe(`${W}End[A|A|A]`);
    expect(new Set(cellsOf(yes).flat())).toEqual(new Set(['[||]']));
    expect(cellsOf(no)).toEqual([['One[||]', `${W}[A|A|A]`]]);
    expect(lines(no).at(-1)).toBe('End[||]');
  });
  it.each(['note', 'textbox'] as const)('has the bookmark of text moved into a %s where the text is', async (kind) => {
    const inner = { runs: [{ text: 'Inner' }], paras: [{}] };
    const { f, p, take, paste } = await open({ runs: [{ text: `Start\n${W}\nEnd` }, objectRun(1, {})], paras: [{}, marked('A'), marked('B')], objects: { 1: kind === 'note' ? { kind, ...inner } : { kind, w: 200, h: 60, ...inner, float: { wrap: 'square', x: 0, y: 0 } } } as never });
    f.ed.select(6, 7 + W.length);
    take('cut');
    p.startBox(1);
    f.box!.ed.setCaret(0);
    await paste();
    p.stopBox();
    const back = await reopened(f.t, name);
    const box = (t: DocText) => Object.values(t.objects).filter((o) => o.kind === kind).map((o) => lines(o as unknown as DocText).map((l) => l.replace(/\|.*/, '')))[0];
    const yes = decideEverywhere(back, true), no = decideEverywhere(back, false);
    expect(box(yes)).toEqual([`${W}[A`, 'Inner[']);
    expect(lines(yes).map((l) => l.replace('\ufffc', ''))).toEqual(['Start[||]', 'End[B|B|B]']);
    expect(box(no).at(-1)).toBe('Inner[');
    expect(box(no).join()).not.toContain('[A');
    expect(lines(no)[1]).toBe(`${W}[A|A|A]`);
  });
  it('has the bookmark of text moved into a header, which is in no index, where the text is', async () => {
    const { f, p, take, paste } = await open({ runs: [{ text: `Start\n${W}\nEnd` }], paras: [{}, marked('A'), {}], hf: { ...newDocument().hf, bodies: { header: { runs: [{ text: 'Head' }], paras: [{}] } } } });
    f.ed.select(6, 7 + W.length);
    take('cut');
    p.startHf(0, 'header');
    f.box!.ed.setCaret(0);
    await paste();
    p.stopBox();
    for (const t of [f.t, await reopened(f.t, name)]) {
      const yes = decideEverywhere(t, true), no = decideEverywhere(t, false);
      expect(headers(yes)).toEqual([[`${W}[A||]`, 'Head[||]']]);
      expect(lines(yes)).toEqual(['Start[||]', 'End[||]']);
      expect(headers(no)).toEqual([[`${W}[||]`, 'Head[||]']]);
      expect(lines(no)[1]).toBe(`${W}[A|A|A]`);
    }
  }, SLOW);
});

it('RTF marks a changed paragraph end and line break in cells, notes, text boxes and headers too, and nothing is lost beside a table or a section', async () => {
  const runs = (): TextRun[] => [{ text: 'One' }, { text: '\n', rev: rev('del') }, { text: 'Two' }, { text: '\n', rev: rev('ins') }, { text: 'Three' }], paras = (): ParaStyle[] => [{}, {}, { soft: true } as ParaStyle];
  const t = doc({
    runs: [...runs(), { text: '\n', rev: rev('del') }, objectRun(1, {}), { text: '\n', rev: rev('ins') }, { text: 'Last' }, objectRun(2, {}), objectRun(3, {})], paras: [...paras(), {}, {}],
    objects: { 1: table({ runs: runs(), paras: paras() }), 2: { kind: 'note', runs: runs(), paras: paras() }, 3: { kind: 'textbox', w: 200, h: 60, runs: runs(), paras: paras(), float: { wrap: 'square', x: 0, y: 0 } } } as never,
    hf: { ...newDocument().hf, bodies: { header: { runs: runs(), paras: [{}, {}, {}] } } },
  });
  const warned: string[] = [], file = await writeRtf(t, { warn: (n) => warned.push(n) }), back = (await readDocumentFile(file, 'a.rtf')).doc;
  const said = (rs: TextRun[]) => rs.flatMap((r) => [...r.text].flatMap((c) => (c === '\n' ? [(r.rev ?? 'none').slice(0, 3)] : [])));
  const inner = Object.values(back.objects).flatMap((o): TextRun[][] => (o.kind === 'table' ? [o.table.rows[0][0].runs] : 'runs' in o ? [o.runs as TextRun[]] : []));
  expect(inner).toHaveLength(3);
  for (const rs of [...inner, back.hf.bodies!.header!.runs]) { expect(rt.plainText(rs).trim()).toBe('One\nTwo\nThree'); expect(said(rs).slice(0, 2)).toEqual(['del', 'ins']); }
  expect(said(back.runs).slice(0, 2)).toEqual(['del', 'ins']);
  expect(rt.plainText(back.runs)).toMatch(/^One\nTwo\nThree\n\ufffc\nLast/);
  expect(warned.join()).toContain('beside a table');
});

it('text moved from a part of a cell into a header takes its bookmark along', async () => {
  const { f, p, take, paste } = await open({ runs: [objectRun(1, {}), { text: '\nEnd' }], paras: [{}, {}], objects: { 1: table({ runs: [{ text: `${W}\nmore` }], paras: [marked('A'), {}] }) }, hf: { ...newDocument().hf, bodies: { header: { runs: [{ text: 'Head' }], paras: [{}] } } } });
  p.startCell(1, 0, 0);
  f.box!.ed.select(0, W.length + 1);
  take('cut');
  p.stopBox();
  p.startHf(0, 'header');
  f.box!.ed.setCaret(0);
  await paste();
  p.stopBox();
  const yes = decideEverywhere(f.t, true), no = decideEverywhere(f.t, false);
  expect(headers(yes)).toEqual([[`${W}[A||]`, 'Head[||]']]);
  expect(cellsOf(yes)).toEqual([['more[||]']]);
  expect(headers(no)).toEqual([[`${W}[||]`, 'Head[||]']]);
  expect(cellsOf(no)).toEqual([[`${W}[A|A|A]`, 'more[||]']]);
}, SLOW);

it('a name a file has twice stays as it was when another change is accepted', () => {
  const t = doc({ runs: [{ text: 'One\nTwo\nThree' }, { text: ' more', rev: rev('ins') }], paras: [{ marks: ['X'] }, { marks: ['X'] }, {}] });
  expect(decideEverywhere(t, true).paras.map((p) => p.marks)).toEqual([['X'], ['X'], undefined]);
});

it('RTF keeps the settings of a cell paragraph whose end is deleted before an empty one', async () => {
  const t = doc({ runs: [objectRun(1, {}), { text: '\nEnd' }], paras: [{}, {}], objects: { 1: table({ runs: [{ text: 'One' }, { text: '\n', rev: rev('del') }], paras: [{ align: 'center' }, { align: 'right' }] }) } });
  const back = await reopened(t, 'a.rtf'), cell = Object.values(back.objects).flatMap((o) => (o.kind === 'table' ? [o.table.rows[0][0]] : []))[0];
  expect(cell.runs.map((r) => [r.text, r.rev?.slice(0, 3)])).toEqual([['One', undefined], ['\n', 'del']]);
  expect(cell.paras?.map((p) => p.align)).toEqual(['center', 'right']);
});

it('moves accepted or rejected one at a time leave each bookmark with its text, at one place', async () => {
  // (no selection has text in it that is deleted already: that is a copy)
  const names = ['A', 'B', 'C'], words = ['Alpha one', 'Beta two', 'Gamma three'];
  for (const [[from, to], [from2, to2]] of [[[2, 1], [2, 4]], [[0, 3], [1, 1]], [[1, 1], [3, 1]], [[2, 0], [1, 3]]]) {
    const { f, take, paste } = await open({ runs: [{ text: `${words.join('\n')}\nEnd` }], paras: [...names.map(marked), {}] });
    const at = (p: number) => f.ed.text.split('\n').slice(0, p).reduce((n, l) => n + l.length + 1, 0);
    for (const [a, b] of [[from, to], [from2, to2]]) { f.ed.select(at(a), at(a + 1)); take('cut'); f.ed.setCaret(at(b)); await paste(); }
    for (let mask = 0; mask < 16; mask++) for (const last of [false, true]) {
      let t = f.t, k = 0;
      while (changesIn(t.runs).length) { const all = changesIn(t.runs), c = all[last ? all.length - 1 : 0]; t = decide(t, !!((mask >> k++ % 4) & 1), c.start, c.end); }
      const marks = t.paras.flatMap((p) => p?.marks ?? []), text = rt.plainText(t.runs);
      names.forEach((n, i) => { if (text.includes(words[i])) expect(marks.filter((m) => m === n), `${from}-${to} ${from2}-${to2} ${mask} ${last}: ${lines(t)}`)
          .toHaveLength(1); });
      // (and each accepted or rejected as a whole, on its own paragraph)
      if (mask === 0 || mask === 15) for (const l of lines(t)) names.forEach((n, i) => { if (l.startsWith(words[i])) expect(l).toBe(`${words[i]}[${n}|${n}|${n}]`); });
    }
  }
}, SLOW);

describe('a command canceled when it was started from a table cell', () => {
  it.each(['insert-bookmark', 'cross-reference', 'insert-caption', 'insert-field', 'insert-index', 'insert-toc', 'insert-tof', 'insert-toa', 'insert-form-text', 'restrict-editing', 'doc-go-to', 'insert-date', 'page-number-format', 'watermark-custom', 'design-default', 'hf-picture'])('%s: typing goes on in the cell', async (cmd) => {
    const { dm, f, ta } = await docMode({ runs: [objectRun(1, {}), { text: '\nEnd' }], paras: [{}, {}], objects: { 1: table({ runs: [{ text: 'Ketone' }] }) } }, { flash: () => {} });
    priv(dm).startCell(1, 0, 0);
    f.box!.ed.setCaret(6);
    dm.run(cmd);
    await settle();
    type(ta, 'z');
    expect(cellsOf(f.t)[0][0]).toBe('Ketonez[||]');
  }, SLOW);
  it.each([['doc-go-to', { what: 'page', n: '1' }], ['doc-go-to', { what: 'bookmark', n: 'A' }], ['insert-bookmark', { name: 'A', what: 'go' }]])('%s goes to a place the cursor of the text is at already', async (cmd, reply) => {
    const { dm, f } = await docMode({ runs: [{ text: 'Start\n' }, objectRun(1, {}), { text: '\nEnd' }], paras: [marked('A'), {}, {}], objects: { 1: table({ runs: [{ text: 'Ketone' }] }) }, hf: { ...newDocument().hf, bodies: { header: { runs: [{ text: 'Head' }], paras: [{}] } } } }, { flash: () => {} });
    f.ed.setCaret(0);
    (dm as unknown as { startHf(page: number, kind: string): boolean }).startHf(0, 'header');
    expect(f.box?.hf).toBeTruthy();
    win.reply = reply;
    dm.run(cmd);
    await settle();
    expect(f.box).toBeFalsy();
    expect(f.ed.start).toBe(0);
  }, SLOW);
  it('used, it goes where it puts something', async () => {
    const { dm, f } = await docMode({ runs: [objectRun(1, {}), { text: '\nEnd' }], paras: [{}, {}], objects: { 1: table({ runs: [{ text: 'Ketone' }] }) } }, { flash: () => {} });
    priv(dm).startCell(1, 0, 0);
    win.reply = {};
    dm.run('insert-toc');
    await settle();
    expect(Object.values(f.t.objects).some((o) => o.kind === 'toc')).toBe(true);
    expect(f.box).toBeFalsy();
  }, SLOW);
});

it('a page number copied from the header of a later page is that page\'s', async () => {
  const { f, p, take } = await open({ track: false, runs: [{ text: Array.from({ length: 150 }, (_x, i) => `Line ${i + 1}`).join('\n') }], paras: Array.from({ length: 150 }, () => ({})),
    objects: { 1: { kind: 'field', code: 'page' } } as never, hf: { ...newDocument().hf, bodies: { header: { runs: [{ text: 'Page ' }, objectRun(1, {})], paras: [{}] } } } });
  const page = f.layout().pages[2];
  expect(p.startHf(2, 'header')).toBe(true);
  f.box!.ed.select(0, 6);
  expect(take('copy').text).toBe(`Page ${page.number}`);
  expect(page.number).toBe('3');
}, SLOW);

it('a zero width no-break space is no edge of a word', () => {
  const text = 'co\ufeffoperate\nmini\ufeffco\na co\ufeff b';
  expect(findAll(text, 'co', { wholeWord: true }).map(([a]) => a)).toEqual([text.indexOf(' co') + 1]);
  expect(paragraphsWith({ runs: [{ text }] }, 'co')).toEqual([2]);
});

it('Make Compound Numbers leaves a number with a deleted digit as typed where the view hides the digit', () => {
  const view = { targets: [{ key: 'c-1', kind: 'compound', label: '1', caption: '' }, { key: 'c-2', kind: 'compound', label: '2', caption: '' }], pages: new Map() } as unknown as SiView;
  const b = (text: string, r?: 'ins' | 'del'): TextRun => ({ text, bold: true, ...(r ? { rev: rev(r) } : {}) });
  const hides = (r: TextRun) => !!r.rev?.startsWith('del');
  for (const digits of [[b('1'), b('2', 'del')], [b('1', 'del'), b('2')]]) {
    const all = [{ text: 'Ester ' }, ...digits, { text: ' was made.' }];
    expect(linkTypedIds(doc({ runs: all, paras: [{}] }), view, hides).t.runs).toEqual(all);
  }
  // (a number replaced whole is one)
  const whole = linkTypedIds(doc({ runs: [{ text: 'Ester ' }, b('2', 'del'), b('1', 'ins'), { text: ' was made.' }], paras: [{}] }), view, hides).t;
  expect(whole.runs.some((r) => r.obj !== undefined)).toBe(true);
});
