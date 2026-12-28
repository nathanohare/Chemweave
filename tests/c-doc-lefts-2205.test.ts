// @vitest-environment jsdom
//
// What was left of Documents' paragraphs, styles and marks, and of reagents in Make Editable (coordinators #2205). One describe for
// each line of the change file. (no source needed: what is typed, set and kept)
import { describe, expect, it } from 'vitest';
import { docMode } from './doc-mode-harness';
import { changeCharStyle, newDocument, objectRun, type CharStyle, type DocObject, type DocText } from '../src/document/document';
import { DocFile } from '../src/document/doc-file';
import { readOdt, writeOdt } from '../src/io/odt';
import type { ParaStyle, TextRun } from '../src/model';
import { chemWord } from '../src/recognise/scheme-extras';
import * as rt from '../src/richtext';

/** A document of these paragraphs: text or an object's id, each with its settings. */
const text = (ps: [string | number, ParaStyle?][], objects: Record<number, DocObject> = {}): DocText => ({
  ...newDocument(),
  runs: ps.flatMap(([x], i): TextRun[] => [...(i ? [{ text: '\n' }] : []), typeof x === 'number' ? objectRun(x) : { text: x }]),
  paras: ps.map(([, p]) => p ?? {}),
  objects,
});
const table: DocObject = { kind: 'table', table: { cols: [100], rows: [[{ runs: [{ text: 'cell' }] }]], head: 0, lines: 'grid', align: ['left'] } };
const entry = { main: 'amine' };

describe('Enter at the end of a paragraph that holds only ink', () => {
  it('leaves its bookmarks and index entries there', () => {
    const f = new DocFile(text([['before'], [1, { marks: ['here'], xe: [entry] }], ['after']], { 1: { kind: 'ink', w: 10, h: 10, strokes: [] } as unknown as DocObject }));
    f.ed.isAnchor = (r) => r.obj === 1;
    f.ed.setCaret(8);
    f.ed.enter(false);
    expect(f.t.paras[1]).toMatchObject({ marks: ['here'], xe: [entry] });
    expect([f.t.paras[2]?.marks, f.t.paras[2]?.xe]).toEqual([undefined, undefined]);
  });
});

describe('plain text with line breaks pasted at the start of a paragraph', () => {
  it('leaves its bookmarks, index entries and citations with its own words', () => {
    for (const [put, at] of [['\nnew ', 1], ['one\ntwo ', 1], ['one\ntwo\n', 2]] as const) {
      const f = new DocFile(text([['words', { marks: ['here'], xe: [entry] }]]));
      f.ed.setCaret(0);
      f.ed.pastePlain(put);
      const where = f.t.paras.map((p, i) => (p?.marks || p?.xe ? [i, p.marks, p.xe] : null)).filter(Boolean);
      expect(where, JSON.stringify(put)).toEqual([[at, ['here'], [entry]]]);
      expect(f.ed.text.split('\n')[at]).toContain('words');
    }
    // (put in after some of its words, the start is where it was)
    const f = new DocFile(text([['words', { marks: ['here'] }]]));
    f.ed.setCaret(3);
    f.ed.pastePlain('x\ny');
    expect(f.t.paras.map((p) => p?.marks)).toEqual([['here'], undefined]);
  });
});

describe('a line after a line break under a table', () => {
  const own: ParaStyle = { soft: true, spaceBefore: 30, firstLine: 20 };
  /** Where a line of the text begins. */
  const at = (t: DocText, n: number) => { const l = new DocFile(t).layout().text.lines[n]; return { x: l.pieces[0]?.x ?? 0, y: l.y }; };
  it('has its own space before and first-line indent', () => {
    const soft = at(text([[1], ['After', own]], { 1: table }), 1), plain = at(text([[1], ['After', { ...own, soft: undefined }]], { 1: table }), 1);
    expect(soft).toEqual(plain);
    // (a line of text's own next line has neither)
    const line = at(text([['Before'], ['After', own]]), 1), para = at(text([['Before'], ['After', { ...own, soft: undefined }]]), 1);
    expect(line.x).toBeLessThan(para.x);
    expect(line.y).toBeLessThan(para.y);
  });
});

describe('bookmarks and index entries after a line break in an .odt file', () => {
  it('stay on their line', async () => {
    const t = text([['first', { marks: ['a'] }], ['second', { soft: true, marks: ['b'], xe: [entry] }], ['third', { soft: true, marks: ['c'] }], ['other', { marks: ['d'] }]]);
    const got = readOdt(await writeOdt(t)).doc;
    expect(rt.plainText(got.runs)).toBe('first\nsecond\nthird\nother');
    expect(got.paras.map((p) => p?.marks)).toEqual([['a'], ['b'], ['c'], ['d']]);
    expect(got.paras.map((p) => p?.xe?.map((x) => x.main))).toEqual([undefined, ['amine'], undefined, undefined]);
  });
});

describe('a character style whose underline is turned off', () => {
  const N = newDocument();
  const change = (cs: Record<string, CharStyle>, to: CharStyle, run: Partial<TextRun>) => changeCharStyle({ ...N, charStyles: cs, runs: [{ text: 'x', cstyle: 'B', ...run }] }, to);
  it('takes the kind of underline with it, from the styles based on it too', () => {
    const base = { custom: true, underline: true, ukind: 'double' as const };
    const cs: Record<string, CharStyle> = { A: { id: 'A', name: 'A', ...base }, B: { id: 'B', name: 'B', basedOn: 'A', ...base } };
    const t = change(cs, { ...cs.A, underline: false }, { underline: true, ukind: 'double' });
    for (const s of [t.charStyles!.A, t.charStyles!.B, t.runs[0]]) expect([!!s.underline, s.ukind]).toEqual([false, undefined]);
  });
  it('passes a color on that is written in capitals in one of the two', () => {
    const cs: Record<string, CharStyle> = { A: { id: 'A', name: 'A', custom: true, color: '#AABBCC' }, B: { id: 'B', name: 'B', custom: true, basedOn: 'A', color: '#aabbcc' } };
    expect(change(cs, { ...cs.A, color: '#445566' }, { color: '#aabbcc' }).charStyles!.B.color).toBe('#445566');
  });
});

describe('paragraph settings given to one line of a paragraph with line breaks', () => {
  const lines = () => text([['one'], ['two', { soft: true }], ['three', { soft: true }], ['four']]);
  it('are the whole paragraph\'s: tabs, alignment and spacing, borders, line numbers and hyphenation', async () => {
    const { dm, f } = await docMode(lines());
    const d = dm as unknown as { layoutCommand(what: string, v: string): boolean; paragraphs: { border(c: string): void } };
    f.ed.setCaret(5);
    f.ed.setSelectedParas({ tabs: [{ at: 50, align: 'left' }] as ParaStyle['tabs'], align: 'center' });
    d.paragraphs.border('outside');
    expect(f.t.paras.slice(0, 3).map((p) => [p?.align, p?.tabs?.length, !!p?.border])).toEqual([['center', 1, true], ['center', 1, true], ['center', 1, true]]);
    expect([f.t.paras[3]?.align, f.t.paras[3]?.border]).toEqual([undefined, undefined]);
    // (one step of Undo each)
    f.ed.undo();
    expect(f.t.paras.some((p) => p?.border)).toBe(false);
    d.layoutCommand('linenums', 'suppress');
    d.layoutCommand('hyphen', 'para');
    expect(f.t.paras.map((p) => [!!p?.noLineNumbers, !!p?.noHyphen])).toEqual([[true, true], [true, true], [true, true], [false, false]]);
  }, 60000);
  it('but a page or column break goes before one line only', () => {
    for (const k of ['pageBreak', 'colBreak'] as const) {
      const f = new DocFile(lines());
      f.ed.setCaret(5);
      f.ed.setSelectedParas({ [k]: true, spaceAfter: 4 }, 'break');
      expect(f.t.paras.map((p) => !!p?.[k]), k).toEqual([false, true, false, false]);
    }
  });
  it('are, for the text bar too: alignment and space before', () => {
    const f = new DocFile(lines());
    f.ed.setCaret(5);
    f.ed.align('center');
    f.ed.paraSpacing({ spaceBefore: 12 });
    expect(f.t.paras.map((p) => [p?.align, p?.spaceBefore])).toEqual([['center', 12], ['center', 12], ['center', 12], [undefined, undefined]]);
  });
  it('do not reach a table that the line is under', () => {
    const f = new DocFile(text([[1], ['After', { soft: true }]], { 1: table }));
    f.ed.setCaret(4);
    f.ed.setSelectedParas({ align: 'center' });
    expect(f.t.paras.map((p) => p?.align)).toEqual([undefined, 'center']);
  });
});

describe('two reagents joined by a comma after a silanol or silyl ether', () => {
  it('stay two reagents', () => {
    for (const w of ['Me3SiOH,THF', 'Me3SiOK,THF', 'Et3SiOTf,DCM', 'Me3SiOEt;NH4Cl', 'tBuMe2SiOH,THF', 'PhMe2SiOH,THF', 'Me2PhSiOH,THF', 'Ph2MeSiOMe,THF', 'iPr2MeSiOH,THF', 'Ph2tBuSiOH,THF', 'Me2iPrSiOH,THF', 'MeH2SiOH,THF', 'MeEtPhSiOH,THF']) expect(chemWord(w), w).toBe(w);
    // (where the comma is a subscript it still is one)
    expect(chemWord('POPh,Cl')).toBe('POPh2Cl');
    expect(chemWord('Et,O')).toBe('Et2O');
    expect(chemWord('CH3SiOEt,Cl')).toBe('CH3SiOEt2Cl');
  });
});
