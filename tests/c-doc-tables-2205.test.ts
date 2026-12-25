// @vitest-environment jsdom
//
// Documents: a line under a table (Shift+Enter) in headings, contents and files, Outline's first
// lines, styles based on one another, justified Chinese and Japanese, bookmarks at Enter, groups as
// authors and Convert Text to Table; and two reagents joined by a semicolon in Make Editable.
import { describe, expect, it } from 'vitest';
import { docMode, type as typeText } from './doc-mode-harness';
import * as docs from '../src/document/document';
import { newDocument, objectRun, type CharStyle, type DocObject, type DocText, type NamedStyle } from '../src/document/document';
import { hiddenParas, levelsOf, newOutline } from '../src/document/doc-views';
import { headingsOf, moveHeading } from '../src/document/navigation';
import { tocEntries } from '../src/document/toc';
import { shortLabel, surname, type Reference } from '../src/document/references';
import { chemWord } from '../src/recognise/scheme-extras';
import { layoutText, pieceX, stretchesAt } from '../src/text/layout';
import { drawLayout } from '../src/text/draw';
import { readRtf, writeRtf } from '../src/io/rtf';
import { readOdt, writeOdt } from '../src/io/odt';
import * as rt from '../src/richtext';
import type { ParaStyle, TextRun } from '../src/model';

HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) { this.removeAttribute('open'); this.dispatchEvent(new Event('close')); };
const H1: ParaStyle = { style: 'Heading1' };
/** A document of these paragraphs: text or an object's id, each with its settings. */
const text = (ps: [string | number, ParaStyle?][], objects: Record<number, DocObject> = {}): DocText => ({
  ...newDocument(),
  runs: ps.flatMap(([x], i): TextRun[] => [...(i ? [{ text: '\n' }] : []), typeof x === 'number' ? objectRun(x) : { text: x }]),
  paras: ps.map(([, p]) => p ?? {}),
  objects,
});
const table: DocObject = { kind: 'table', table: { cols: [100], rows: [[{ runs: [{ text: 'cell' }] }]], head: 0, lines: 'grid', align: ['left'] } };

describe('A line after a line break (Shift+Enter) under a table', () => {
  // (no source needed: a table takes a paragraph's place, so no line goes on from it)
  const t = text([[1, H1], ['Results', { ...H1, soft: true }], ['Body']], { 1: table });
  it('is a heading of its own in the Navigation pane and the contents', () => {
    expect(headingsOf(t).map((h) => [h.para, h.text])).toEqual([[0, ''], [1, 'Results']]);
    expect(levelsOf(t)[1]).toBe(1);
    expect(tocEntries(t).map((e) => [e.para, e.text])).toEqual([[1, 'Results']]);
  });
  it('folds and moves as a heading of its own', () => {
    expect([...hiddenParas(t, { ...newOutline(), collapsed: [1] })]).toEqual([2]);
    const two = text([[1, H1], ['Results', { ...H1, soft: true }], ['Body'], ['Methods', H1]], { 1: table });
    expect(moveHeading(two, 3, 1)?.t.runs.map((r) => r.text).join('')).toBe('￼\nMethods\nResults\nBody');
  });
  it('is a paragraph of its own in an .rtf file, under a reference list too', async () => {
    const got = readRtf(await writeRtf(text([['Before'], [1], ['After', { soft: true }]], { 1: { kind: 'toa', cat: 0 } as unknown as DocObject }))).doc;
    expect(rt.plainText(got.runs)).toMatch(/\nAfter$/);
    expect(got.paras.some((p) => p?.soft)).toBe(false);
  });
});

describe('Outline ▸ Show First Line Only', () => {
  it('leaves out the lines after a line break of body text, not of a heading', async () => {
    const { f } = await docMode(text([['Head', H1], ['more', { ...H1, soft: true }], ['one'], ['two', { soft: true }], ['three']]));
    f.view = { kind: 'outline', width: 400, outline: { ...newOutline(), firstLine: true } };
    expect(f.layout().text.lines.map((l) => l.pieces.map((g) => g.text).join(''))).toEqual(['Head', 'more', 'one', 'three']);
  }, 60000);
  it('shows all lines once one is typed out of sight', async () => {
    const { f, ta } = await docMode(text([['one'], ['three']]));
    f.view = { kind: 'outline', width: 400, outline: { ...newOutline(), firstLine: true } };
    f.ed.setCaret(3);
    f.ed.enter(true, true);
    typeText(ta, 'XY');
    expect(f.ed.text).toBe('one\nXY\nthree');
    expect(f.view.outline!.firstLine).toBe(false);
  }, 60000);
});

describe('A style changed by hand', () => {
  const N = newDocument().styles.Normal;
  const styled = (): DocText => {
    const d = newDocument(), base: NamedStyle = { ...N, id: 'Base', name: 'Base', custom: true, size: 11, color: '#112233' };
    return { ...d, styles: { ...d.styles, Base: base, Note: { ...base, id: 'Note', name: 'Note', basedOn: 'Base', italic: true }, Deep: { ...base, id: 'Deep', name: 'Deep', basedOn: 'Note', size: 9 } },
      runs: [{ text: 'words', font: N.font, size: 11, italic: true, color: '#112233' }], paras: [{ style: 'Note' }] };
  };
  // ISO/IEC 29500-1 17.7.4.3 (basedOn): a style has the settings of the one it is based on, but for those it sets itself
  it('passes on to the styles based on it, and their text, but for what those set themselves', () => {
    const t0 = styled(), t = docs.changeStyle(t0, { ...t0.styles.Base, size: 14, color: '#445566' });
    expect(t.styles.Note).toMatchObject({ size: 14, color: '#445566', italic: true });
    expect(t.styles.Deep).toMatchObject({ size: 9, color: '#445566' });
    expect(t.runs[0]).toMatchObject({ size: 14, color: '#445566', italic: true });
  });
  it('passes Normal on to the styles made here, not to the headings', () => {
    const t0 = styled(), t = docs.changeStyle(t0, { ...N, font: 'Georgia' });
    expect(t.styles.Deep.font).toBe('Georgia');
    expect(t.styles.Heading1).toBe(t0.styles.Heading1);
  });
  it('passes Normal on to a style read from a Word file too, which does not say it was made here', () => {
    const t0 = styled(), { custom: _, ...read } = t0.styles.Base;
    expect(docs.changeStyle({ ...t0, styles: { ...t0.styles, Base: read } }, { ...N, font: 'Georgia' }).styles.Base.font).toBe('Georgia');
  });
  it('passes on what the Style panel changes', async () => {
    const t0 = styled(), { dm, f } = await docMode({ ...t0, paras: [{ style: 'Base' }] });
    const size = (dm as unknown as { panel: { fields: Map<string, HTMLInputElement> } }).panel.fields.get('s-size')!;
    size.value = '16';
    size.dispatchEvent(new Event('change'));
    expect(f.t.styles.Base.size).toBe(16);
    expect(f.t.styles.Note.size).toBe(16);
  }, 60000);
  it('ends where two styles are based on each other', () => {
    const t0 = styled();
    t0.styles.Base = { ...t0.styles.Base, basedOn: 'Note' };
    expect(docs.changeStyle(t0, { ...t0.styles.Base, size: 14 }).styles.Note.size).toBe(14);
  });
  it('passes a character style on too', () => {
    const cs: Record<string, CharStyle> = { A: { id: 'A', name: 'A', custom: true, color: '#112233' }, B: { id: 'B', name: 'B', custom: true, basedOn: 'A', color: '#112233', bold: true } };
    const t = docs.changeCharStyle({ ...newDocument(), charStyles: cs, runs: [{ text: 'x', cstyle: 'B', color: '#112233', bold: true }] }, { ...cs.A, color: '#445566' });
    expect(t.charStyles!.B).toMatchObject({ color: '#445566', bold: true });
    expect(t.runs[0].color).toBe('#445566');
  });
});

describe('A justified line of Chinese or Japanese', () => {
  // W3C CSS Text Module Level 3, 6.4 Justification Method (text-justify): CJK is justified between its characters, as it has no spaces
  const measure = (s: string, size: number) => [...s].length * size;
  const lay = (runs: TextRun[], wrap: number) => layoutText({ runs, paras: [{ align: 'justify' }], justify: 'left', wrap, boxes: true }, 10, measure);
  it('reaches the right edge, its characters evenly apart', () => {
    const l = lay([{ text: '化学反応化学反応化学' }], 45), g = l.lines[0].pieces[0];
    expect(l.lines[0].width).toBeCloseTo(45, 5);
    expect([1, 2, 3].map((k) => +pieceX(l, g, k).toFixed(3))).toEqual([11.667, 23.333, 35]);
    expect(l.lines[l.lines.length - 1].pieces[0].wide).toBeUndefined();
  });
  it('is stretched between two pieces of it as well, and not inside a Latin word', () => {
    const l = lay([{ text: '化学' }, { text: '反応', bold: true }, { text: '化学反応' }], 45).lines[0];
    expect(l.width).toBeCloseTo(45, 5);
    expect(l.pieces[1].x).toBeCloseTo(23.333, 2);
    const m = lay([{ text: '化学NaOH反応化学反応' }], 85), g = m.lines[0].pieces[0];
    expect(pieceX(m, g, 4) - pieceX(m, g, 3)).toBeCloseTo(10, 5);
  });
  it('is drawn where the caret goes', () => {
    const l = lay([{ text: '化学反応化学反応化学' }], 45), drawn: [string, number][] = [];
    const ctx = { fillText: (s: string, x: number) => { drawn.push([s, +x.toFixed(2)]); }, fillRect() {}, save() {}, restore() {}, measureText: () => ({ width: 0 }) };
    drawLayout(ctx as never, l, 0, 0);
    expect(drawn.slice(0, 4)).toEqual([['化', 0], ['学', 11.67], ['反', 23.33], ['応', 35]]);
  });
  it('is not opened up just inside a bracket, nor before a comma or full stop', () => {
    // W3C Requirements for Japanese Text Layout: no space is added after an opening bracket, or before a closing one, a comma or a full stop
    expect(['化（学', '化「学'].map((s) => [stretchesAt(s, 1), stretchesAt(s, 2)])).toEqual([[true, false], [true, false]]);
    expect(['化）', '化」', '化、', '化。'].map((s) => stretchesAt(s, 1))).toEqual([false, false, false, false]);
    const l = lay([{ text: '化（学反）応化学化学' }], 75), drawn: [string, number][] = [], dots: number[] = [];
    expect(l.lines[0].width).toBeCloseTo(75, 5);
    const ctx = { fillText: (s: string, x: number) => { drawn.push([s, +x.toFixed(2)]); }, arc: (x: number) => { dots.push(+x.toFixed(2)); }, beginPath() {}, fill() {}, stroke() {}, fillRect() {}, save() {}, restore() {}, measureText: () => ({ width: 0 }) };
    drawLayout(ctx as never, l, 0, 0);
    expect(drawn.slice(0, 5)).toEqual([['化', 0], ['（学', 11.25], ['反）', 32.5], ['応', 53.75], ['化', 65]]);
    // (emphasis marks: over the middle of each character, not of it and the room after it)
    l.lines[0].pieces[0].look = { em: 'dot' };
    drawLayout(ctx as never, l, 0, 0);
    delete l.lines[0].pieces[0].look;
    expect(dots.slice(0, 3)).toEqual([5, 16.25, 26.25]);
    // (a piece in a right-to-left line: from its right end)
    drawn.length = 0;
    l.lines[0].pieces[0].rtl = true;
    drawLayout(ctx as never, l, 0, 0);
    expect(drawn[0]).toEqual(['化', 65]);
    expect(drawn[4]).toEqual(['化', 0]);
  });
});

describe('Enter at the start of a paragraph', () => {
  // (no source needed: a link to the bookmark is to go to the words it was put on)
  it('takes its bookmark and index entries down with its text', async () => {
    const { f } = await docMode({ runs: [{ text: 'one\ntwo' }], paras: [{}, { marks: ['here'], xe: [{ text: 'Two' } as never], pageBreak: true }] });
    f.ed.setCaret(4);
    f.ed.enter(false);
    expect(f.t.paras.map((p) => [p.marks, p.xe?.length, p.pageBreak])).toEqual([[undefined, undefined, undefined], [undefined, undefined, true], [['here'], 1, undefined]]);
    f.ed.undo();
    expect(f.t.paras[1].marks).toEqual(['here']);
    // (Shift+Enter makes a line of the same paragraph, which keeps them)
    f.ed.setCaret(4);
    f.ed.enter(true, true);
    expect(f.t.paras[1].marks).toEqual(['here']);
    f.ed.undo();
    // (in the middle of its text, it stays with the start)
    f.ed.setCaret(5);
    f.ed.enter(false);
    expect(f.t.paras[1].marks).toEqual(['here']);
  }, 60000);
});

describe('A bookmark on a line after a line break', () => {
  // OpenDocument 1.3 Part 3, 6.2.1 (text:bookmark): it stands anywhere in a paragraph's text
  it('is kept in an .odt file', async () => {
    const got = readOdt(await writeOdt(text([['one'], ['two', { soft: true, marks: ['here'] }]]))).doc;
    expect(got.paras.flatMap((p) => p?.marks ?? [])).toEqual(['here']);
  });
});

describe('A group as an author', () => {
  // (no source needed: made-up names)
  const label = (a: string) => shortLabel({ authors: [a], title: 'T', year: '2020' } as Reference);
  it('is named in full by more of the words only a group has', () => {
    for (const g of ['Example Research Group', 'Museum of Example Minerals', 'Example Kinetics Network']) expect(label(g)).toBe(`${g} 2020`);
    expect(surname('Jane Q. Roe')).toBe('Roe');
    expect(surname('Jane Center')).toBe('Center');
    expect(surname('Vincent van der Berg')).toBe('Berg');
  });
});

describe('Make Editable ▸ two reagents with no space between', () => {
  // (no source needed: an alkoxide or a hydroxide takes no subscript after its group)
  it('keeps the semicolon or comma', () => {
    expect(chemWord('NaOEt;NH4Cl')).toBe('NaOEt;NH4Cl');
    expect(chemWord('NaOPh;PPh3')).toBe('NaOPh;PPh3');
    expect(chemWord('KOH,MeOH')).toBe('KOH,MeOH');
    for (const two of ['KOtBu,THF', 'NaOiPr,THF', 'NaOTf,THF', 'tBuOK,NH4Cl']) expect(chemWord(two)).toBe(two);
    // (still a subscript where one belongs)
    expect(chemWord('Et;N')).toBe('Et3N');
    expect(chemWord('Ph;P')).toBe('Ph3P');
    expect(chemWord('POPh,Cl')).toBe('POPh2Cl');
    expect(chemWord('Pd(OAc),')).toBe('Pd(OAc),');
  });
});

describe('Convert Text to Table with one line of a paragraph selected', () => {
  // (no source needed: the window counts whole paragraphs, so the table takes whole paragraphs)
  it('takes the whole paragraph', async () => {
    const { dm, f } = await docMode({ runs: [{ text: 'a\tb\nc\td\nlast' }], paras: [{}, { soft: true }, {}] });
    f.ed.select(0, 2);
    const done = (dm as unknown as { tables: { textToTableDialog(): Promise<void> } }).tables.textToTableDialog();
    document.querySelector<HTMLFormElement>('dialog:has([data-field="cols"]) form')!.requestSubmit();
    await done;
    expect(rt.plainText(f.t.runs)).toBe('￼\nlast');
  }, 60000);
});
