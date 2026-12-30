// @vitest-environment jsdom
// Small faults of Document mode, Word, PowerPoint and RTF files: work that grew with the square of a long text or a big table,
// what a flipped figure's labels and a turned header picture do, and settings read from damaged or unusual files.
import { docMode } from './doc-mode-harness';
import { describe, expect, it, vi } from 'vitest';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { Deck } from '../src/deck/deck';
import { marksOnce } from '../src/document/bookmarks';
import { DocLayouter } from '../src/document/doc-layout';
import { changeCharStyle, changeStyle, newDocument, objectRun, type DocObject, type DocText, type NamedStyle } from '../src/document/document';
import { findAll } from '../src/document/find';
import { pagesLeft, type PageText } from '../src/document/pages-left';
import { decide, noteCut } from '../src/document/revisions';
import { shownFigure } from '../src/document/shown-figure';
import { setThemeFonts, THEME_FONTS } from '../src/document/themes';
import { parseToc, tocIsPart } from '../src/document/toc';
import { snapshot, transform } from '../src/editor/arrange';
import { plainMeasure } from '../src/chem/reaction';
import { SIGN_FONT } from '../src/io/doc-build';
import { readDocx } from '../src/io/docx-read';
import { readPptx } from '../src/io/pptx-read';
import { writePptx } from '../src/io/pptx-write';
import { readRtf } from '../src/io/rtf';
import { Doc, type ParaStyle, type TextRun } from '../src/model';
import { rgbaToPng } from '../src/render/emf-read';
import { crc32, pngChunk } from '../src/render/image-header';
import { shownDpi } from '../src/render/images';
import { bulletIn } from '../src/text/paragraphs';
import * as rt from '../src/richtext';
import type { TableData } from '../src/model';
import { arialWidth } from '../src/text-metrics';
import { dropHidden, styleDecl } from '../src/text/html';

const del = 'del|Researcher|2026-01-01T00:00:00Z';
const layouter = () => new DocLayouter({ measure: (s, size) => s.length * size * 0.5, drawingSize: () => ({ w: 40, h: 30 }) });
const rtf = (s: string) => readRtf(Uint8Array.from(s, (c) => c.charCodeAt(0))).doc;

describe('a figure list’s field code', () => {
  it('keeps a switch after a word that ends in a quote mark of its own', () => {
    expect(tocIsPart('TOC \\c Figure" \\b Chapter1')).toBe(true);
    expect(tocIsPart('TOC \\c Figure"" \\b Chapter1')).toBe(true);
    expect(parseToc('TOC \\c Figure" \\h \\z')).toEqual({ kind: 'tof', name: 'Figure' });
    // (letters in a quoted argument are no switch still, right after its switch too)
    expect(tocIsPart('TOC \\t "Style \\b x,1"\\o "1-3"')).toBe(false);
  });
});

describe('a tracked cut of a table cell accepted in two steps', () => {
  it('leaves no bookmark in the cell, as when it is accepted at once', () => {
    const cell = (): { runs: TextRun[]; paras: ParaStyle[] } => ({ runs: [{ text: 'One\nTwo', rev: del }], paras: noteCut([{ marks: ['m1'], xe: [{ text: 'a' }] } as ParaStyle, { marks: ['m2'] }]) });
    const marks = (x: { paras?: ParaStyle[] }) => (x.paras ?? []).flatMap((p) => [...(p.marks ?? []), ...(p.xe ?? [])]);
    expect(marks(decide(cell(), true))).toEqual([]);
    const step = decide(cell(), true, 3, 4);
    expect(rt.plainText(step.runs)).toBe('OneTwo');
    expect(marks(step).length).toBeGreaterThan(0);
    expect(marks(decide(step, true))).toEqual([]);
  });
});

describe('Find with Whole Words', () => {
  it('goes over a long run of characters that aren’t seen once, not for each of them', () => {
    const n = 4000, text = `a${'\u00ad'.repeat(n)}b ${'\u00ad'.repeat(3)} c`;
    let asked = 0;
    const test = RegExp.prototype.test, spy = vi.spyOn(RegExp.prototype, 'test').mockImplementation(function (this: RegExp, s: string) { asked++; return test.call(this, s); });
    let got: [number, number][];
    try { got = findAll(text, '\u00ad', { wholeWord: true }); } finally { spy.mockRestore(); }
    expect(got).toHaveLength(3);
    expect(asked).toBeLessThan(20 * n);
    // (a word beside such characters is found by itself only)
    expect(findAll('no\u00ad x\u00adno no', 'no', { wholeWord: true })).toEqual([[0, 2], [9, 11]]);
  });
});

describe('bookmarks with one name in two tables', () => {
  it('are looked for once, however many there are', () => {
    const n = 200, table = (): TableData => ({ cols: [100], head: 0, lines: 'grid', rows: Array.from({ length: n }, (_, i) => [{ runs: [{ text: 'x' }], paras: [{ marks: [`m${i}`] }] }]) });
    const t: DocText = { ...newDocument(), runs: [objectRun(1, {}), { text: '\n' }, objectRun(2, {})], paras: [{}, {}], objects: { 1: { kind: 'table', table: table() }, 2: { kind: 'table', table: table() } } as DocText['objects'] };
    let walked = 0;
    const objects = new Proxy(t.objects, { get: (o, k) => { if (k === '2') walked++; return Reflect.get(o, k) as unknown; } });
    const out = marksOnce({ ...t, objects });
    const marks = (id: number) => (out.objects[id] as { table: TableData }).table.rows.flat().flatMap((c) => c.paras?.flatMap((p) => p.marks ?? []) ?? []);
    expect([marks(1).length, marks(2).length]).toEqual([n, 0]);
    expect(walked).toBeLessThan(20);
  });
});

describe('a style many others are based on', () => {
  it('changes them all in one pass over the text', () => {
    const n = 60, base = newDocument(), styles: Record<string, NamedStyle> = { ...base.styles };
    for (let i = 0; i < n; i++) styles[`s${i}`] = { ...base.styles.Normal, id: `s${i}`, name: `Style ${i}`, basedOn: 'Normal' } as NamedStyle;
    const size = base.styles.Normal.size, look = { font: base.styles.Normal.font, size };
    // (a text box in a style of its own is looked at once in each pass)
    styles.Own = { ...base.styles.Normal, id: 'Own', name: 'Own', basedOn: 'Own', font: 'Courier New' } as NamedStyle;
    let passes = 0;
    const box = { kind: 'textbox', w: 100, paras: [{ style: 'Own' }], get runs() { passes++; return [{ text: 'x' }]; } };
    const t: DocText = { ...base, styles, runs: Array.from({ length: n }, (_, i): TextRun => ({ ...look, text: `x${i < n - 1 ? '\n' : ''}` })), paras: Array.from({ length: n }, (_, i) => ({ style: `s${i}` })), objects: { 1: box } as never };
    const out = changeStyle(t, { ...base.styles.Normal, size: size + 2 });
    expect(passes).toBeLessThan(10);
    expect(out.runs.every((r) => r.size === size + 2)).toBe(true);
    expect(Object.values(out.styles).filter((s) => /^s\d/.test(s.id)).every((s) => s.size === size + 2)).toBe(true);
    // (a theme's fonts too)
    passes = 0;
    const fonts = THEME_FONTS.find((x) => x.body !== look.font)!, themed = setThemeFonts(t, fonts.name);
    expect(themed.styles.s0.font).toBe(fonts.body);
    expect(passes).toBeLessThan(10);
  });
  it('does so for character styles, each with its own text', () => {
    const base = newDocument(), look = { font: base.styles.Normal.font, size: base.styles.Normal.size };
    const t: DocText = { ...base, charStyles: { A: { id: 'A', name: 'A', bold: true }, B: { id: 'B', name: 'B', basedOn: 'A', bold: true, italic: true } } as DocText['charStyles'],
      runs: [{ ...look, text: 'a', bold: true, cstyle: 'A' }, { ...look, text: 'b', bold: true, italic: true, cstyle: 'B' }, { ...look, text: 'c' }], paras: [{}] };
    const out = changeCharStyle(t, { ...t.charStyles!.A, color: '#ff0000' });
    expect(out.runs.map((r) => [r.text, r.color, !!r.italic])).toEqual([['a', '#ff0000', false], ['b', '#ff0000', true], ['c', undefined, false]]);
  });
});

describe('pages left without the deleted text', () => {
  const doc = (kind: 'oddPage' | 'evenPage' | 'nextPage'): DocText => {
    const base = newDocument();
    return { ...base, runs: [{ text: 'One\n' }, { text: 'Gone', rev: del }, { text: '\nThree' }], paras: [{}, { pageBreak: true }, { section: { kind, hf: base.hf! } }] as ParaStyle[] };
  };
  const all = [[[0, 4]], [[4, 9]], [[9, 14]]] as unknown as PageText;
  it('count the blank one an Odd Page break then leaves, and not one it no longer needs', () => {
    const cut = (kind: 'oddPage' | 'evenPage' | 'nextPage', text: PageText) => { const t = doc(kind); return pagesLeft({ ...t, runs: [t.runs[0], { text: 'Gone\n', rev: del }, { text: 'Three' }] }, undefined, text.length, text); };
    expect(cut('oddPage', all)).toBe(3);
    expect(cut('nextPage', all)).toBe(2);
    expect(cut('evenPage', [all[0], all[1], [], all[2]])).toBe(2);
  });
  it('are as many as the document has when it is laid out without that text', () => {
    // (each paragraph: its break, the number its section starts at, and "gone" for one deleted whole, "text" for its text only)
    type P = [kind: '' | 'pageBreak' | 'nextPage' | 'continuous' | 'evenPage' | 'oddPage', restart?: number, cut?: 'gone' | 'text'];
    const same = (...ps: P[]) => {
      const base = newDocument(), nl = (i: number) => (i < ps.length - 1 ? '\n' : '');
      const t = { ...base, runs: ps.flatMap(([, , how], i): TextRun[] => (how === 'gone' ? [{ text: `x${nl(i)}`, rev: del }] : how ? [{ text: 'x', rev: del }, { text: nl(i) }].filter((r) => r.text) : [{ text: `x${nl(i)}` }])),
        paras: ps.map(([kind, restart]) => (!kind ? {} : kind === 'pageBreak' ? { pageBreak: true } : { section: { kind, hf: base.hf!, restart } })) as ParaStyle[] } as DocText;
      const l = layouter().layout(t), lines = l.text.lines, first = l.pages.map((p) => (p.end > p.first ? lines[p.first].start : -1));
      const text = first.map((at, i) => (at < 0 ? [] : [[at, first.slice(i + 1).find((x) => x >= 0) ?? l.text.length + 1]])) as unknown as PageText;
      return [pagesLeft(t, undefined, l.pages.length, text), layouter().layout(decide(t, true)).pages.length];
    };
    // (numbers started again by a section that begins on the page)
    expect(same(['', , 'text'], ['continuous', 1], ['pageBreak'], ['oddPage'])).toEqual([4, 4]);
    expect(same(['', , 'text'], ['continuous', 1], ['pageBreak'], ['evenPage'])).toEqual([3, 3]);
    // (the first page has the document's own number, whatever break its paragraph had)
    expect(same(['', , 'gone'], ['oddPage'])).toEqual([1, 1]);
    expect(same(['', , 'gone'], ['evenPage', 1], ['nextPage', , 'gone'], ['oddPage'])).toEqual([3, 3]);
    // (of two breaks joined, the later section's counts)
    expect(same([''], ['nextPage', , 'gone'], ['continuous'])).toEqual([1, 1]);
  });
});

// ---------------------------------------------------------------- figures, pictures and layout

describe('a figure flipped one way', () => {
  it('has its atom numbers and stereo labels where the mirror takes them', () => {
    const d = new Doc();
    d.edit('Draw', () => {
      const a = d.addAtom(0, 0), b = d.addAtom(14.4, 0), c = d.addBond(a.id, b.id, 2);
      d.updateAtom(a.id, { atomNumber: '1', showNumber: true, numberLabel: { dx: -3, dy: -10, size: 7 }, stereoLabel: { text: '(R)', dx: 4, dy: 12, size: 7, manual: true } });
      d.updateBond(c.id, { stereoLabel: { text: '(E)', dx: -5, dy: -6, size: 7, manual: true } });
    });
    const atoms = [...d.atoms.values()], bonds = [...d.bonds.values()], style = d.style;
    const contents = { atoms, bonds, captions: [], arrows: [], shapes: [] };
    const middle = (l: { dx: number; dy: number; size: number }, text: string) => [l.dx + arialWidth(text, l.size) / 2, l.dy - 0.358 * l.size].map((v) => Math.round(v * 1000) / 1000);
    for (const [flip, sx, sy] of [['flipH', -1, 1], ['flipV', -1, 1]] as const) {
      // (a figure flipped up and down is turned over left for right too, its text upright: see shownFigure)
      const o = shownFigure({ kind: 'drawing', contents, [flip]: true } as never, style), a = [...o.atoms.values()][0], b = [...o.bonds.values()][0], was = atoms[0];
      const turned = (l: { dx: number; dy: number; size: number }, text: string) => { const [x, y] = middle(l, text); return [x * sx, y * sy]; };
      expect(middle(a.numberLabel!, '1')).toEqual(turned(was.numberLabel!, '1'));
      expect(middle(a.stereoLabel!, '(R)')).toEqual(turned(was.stereoLabel!, '(R)'));
      expect(middle(b.stereoLabel!, '(E)')).toEqual(turned(bonds[0].stereoLabel!, '(E)'));
    }
    // (on the canvas up and down)
    const all = { atoms: new Set(d.atoms.keys()), bonds: new Set(d.bonds.keys()), captions: new Set<number>(), arrows: new Set<number>(), shapes: new Set<number>() };
    const [x, y] = middle(atoms[0].numberLabel!, '1');
    d.edit('Flip', () => transform(d, snapshot(d, all, plainMeasure(d)), (p) => ({ x: p.x, y: -p.y }), true));
    expect(middle(d.atoms.get(atoms[0].id)!.numberLabel!, '1')).toEqual([x, -y]);
  });
});

describe('an Even Page break', () => {
  it('leaves a blank page after a page whose number a section on it set, where the next is odd', () => {
    const base = newDocument(), t = { ...base, runs: [{ text: 'A\nB\nC' }], paras: [{}, { section: { kind: 'continuous', hf: base.hf!, restart: 5 } }, { section: { kind: 'evenPage', hf: base.hf! } }] as ParaStyle[] };
    expect(layouter().layout(t).pages.map((p) => p.n)).toEqual([1, 5, 6]);
  });
});

describe('a picture’s resolution', () => {
  it('is not taken from a PNG chunk whose checksum is wrong', () => {
    // (pHYs: pixels a meter across and down, unit 1; 11811 is 300 dots an inch. PNG, third edition, 11.3.4.3)
    const png = rgbaToPng(new Uint8Array(4).fill(255), 1, 1), chunk = new Uint8Array(21), v = new DataView(chunk.buffer);
    v.setUint32(0, 9); chunk.set(strToU8('pHYs'), 4); v.setUint32(8, 11811); v.setUint32(12, 11811); chunk[16] = 1; v.setUint32(17, crc32(chunk.subarray(4, 17)));
    const at = 33, own = pngChunk(png, 'pHYs'), rest = own ? new Uint8Array([...png.subarray(0, own.at), ...png.subarray(own.end + 4)]) : png;
    const file = (c: Uint8Array) => new Uint8Array([...rest.subarray(0, at), ...c, ...rest.subarray(at)]);
    expect(Math.round(shownDpi(file(chunk), 'image/png')!.x)).toBe(300);
    const bad = chunk.slice();
    new DataView(bad.buffer).setUint32(12, 5906);
    expect(shownDpi(file(bad), 'image/png')).toBeNull();
  });
});

describe('a table laid out beside a floating figure', () => {
  it('has the row of each line found without going back over the rows before it', () => {
    const n = 40_000, table: TableData = { cols: [100], head: 0, lines: 'grid', rows: Array.from({ length: n }, () => [{ runs: [{ text: 'x' }] }]) };
    const time = (float?: object) => Math.min(...[1, 2, 3].map(() => {
      const t: DocText = { ...newDocument(), page: { ...newDocument().page, h: 5e6 }, runs: [objectRun(2, {}), { text: '\n' }, objectRun(1, {})], paras: [{}, {}], objects: { 1: { kind: 'table', table }, 2: { kind: 'picture', src: '', w: 40, h: 40, ...(float ? { float } : {}) } } as DocText['objects'] };
      const at = performance.now();
      expect(layouter().layout(t).tables.get(1)!.rows).toHaveLength(n);
      return performance.now() - at;
    }));
    // (on one long page, as the views without pages lay a document out: about as long as beside a figure in line with the text; it was sixteen times as long)
    const plain = time();
    expect(time({ wrap: 'front', x: 0, y: 0 }) / plain).toBeLessThan(3);
  }, 60_000);
});

describe('a heading kept with a table whose first cell goes over several rows', () => {
  it('goes to the next page with it when a footnote of a later row leaves no room', () => {
    const table: TableData = { cols: [120, 120], head: 0, lines: 'grid', rows: [[{ runs: [{ text: 'a\nb' }], rowSpan: 2 }, { runs: [{ text: 'c' }] }], [{ runs: [] }, { runs: [{ text: 'd' }, objectRun(2, {})] }]] };
    let apart = 0;
    for (let k = 15; k < 60; k++) {
      const t: DocText = { ...newDocument(), runs: [{ text: `${'Filler\n'.repeat(k)}Heading\n` }, objectRun(1, {})], paras: [...Array<ParaStyle>(k).fill({}), { keepNext: true }, {}],
        objects: { 1: { kind: 'table', table }, 2: { kind: 'note', runs: [{ text: 'Note one\nNote two\nNote three' }] } } as DocText['objects'] };
      const lay = layouter().layout(t);
      if (lay.paraTops[k].page !== lay.tables.get(1)!.rows[0].page) apart++;
    }
    expect(apart).toBe(0);
  });
});

// ---------------------------------------------------------------- the window

describe('Document mode', () => {
  it('finds a turned picture in a header where it is drawn', async () => {
    const base = newDocument();
    const { dm, f } = await docMode({ hf: { ...base.hf!, bodies: { header: { runs: [{ text: 'Head ' }, objectRun(1, {})], paras: [{}] } } }, objects: { 1: { kind: 'picture', src: 'data:image/png;base64,', w: 120, h: 20, rot: 90 } } } as never);
    const d = dm as never as { startHf(page: number, kind: string): boolean; figureInHf(e: { clientX: number; clientY: number }): number | null; view: { toDoc(x: number, y: number): { x: number; y: number } } };
    expect(d.startHf(0, 'header')).toBe(true);
    d.view.toDoc = (x, y) => ({ x, y });
    const o = f.layout().hfs.find((h) => h.page === 0 && h.kind === 'header')!.objects.find((x) => x.id === 1)!;
    const mid = { x: o.x + o.w / 2, y: o.y + o.h / 2 };
    expect(d.figureInHf({ clientX: mid.x, clientY: mid.y - 40 })).toBe(1);
    expect(d.figureInHf({ clientX: mid.x + 40, clientY: mid.y })).toBeNull();
  }, 60_000);

  it('has each paragraph selected indented by the room in its own section', async () => {
    const base = newDocument(), narrow = { ...base.page, left: 270, right: 270 };
    const { dm, f } = await docMode({ runs: [{ text: 'Wide\nNarrow' }], paras: [{ indent: 39 }, { indent: 39, section: { kind: 'nextPage', hf: base.hf, page: narrow } }] } as never);
    const panel = (dm as never as { panel: { indentRoom(f: unknown, p: (p: ParaStyle) => Partial<ParaStyle>): boolean[] } }).panel;
    for (const [a, b] of [[0, 11], [11, 0]]) {
      f.ed.select(a, b);
      expect(panel.indentRoom(f, (p) => ({ indent: (p.indent ?? 0) + 18 }))).toEqual([true, false]);
    }
  }, 60_000);

  it('does not say that a deleted picture in a table inside a table was left out of a copy', async () => {
    const pic = { kind: 'picture', src: 'data:image/png;base64,', w: 10, h: 10 } as DocObject;
    const cell = (runs: TextRun[]) => ({ cols: [100], head: 0, lines: 'grid', rows: [[{ runs }]] });
    const said = async (rev: string | undefined) => {
      const { f, ta } = await docMode({ runs: [{ text: 'a' }, objectRun(1, {}), { text: '\nb' }], paras: [{}, {}], objects: { 1: { kind: 'table', table: cell([objectRun(2, {})]) }, 2: { kind: 'table', table: cell([{ ...objectRun(3, {}), ...(rev ? { rev } : {}) }]) }, 3: pic } } as never);
      f.review = { mode: 'none' };
      f.ed.selectAll();
      const set: Record<string, string> = {}, e = new Event('copy', { bubbles: true, cancelable: true });
      Object.defineProperty(e, 'clipboardData', { value: { setData: (k: string, v: string) => { set[k] = v; }, getData: (k: string) => set[k] ?? '', types: [], files: [], items: [] } });
      ta.dispatchEvent(e);
      return /data-cw-left-out="[^"]*"/.exec(set['text/html'] ?? '')?.[0] ?? '';
    };
    expect(await said(undefined)).toContain('1 picture');
    expect(await said(del)).toBe('');
  }, 60_000);
});

// ---------------------------------------------------------------- files

const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships', W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const word = (body: string) => readDocx(zipSync({
  '[Content_Types].xml': strToU8('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'),
  '_rels/.rels': strToU8(`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="word/document.xml"/></Relationships>`),
  'word/document.xml': strToU8(`<?xml version="1.0"?><w:document xmlns:w="${W}"><w:body>${body}<w:sectPr/></w:body></w:document>`),
}));
const run = (s: string) => `<w:r><w:t xml:space="preserve">${s}</w:t></w:r>`;
const mark = (type: string) => `<w:r><w:fldChar w:fldCharType="${type}"/></w:r>`;
const start = (instr: string) => `${mark('begin')}<w:r><w:instrText xml:space="preserve"> ${instr} </w:instrText></w:r>${mark('separate')}`;
const field = (instr: string, shown: string) => `${start(instr)}${run(shown)}${mark('end')}`;

describe('a Word file', () => {
  it('has a reference to part of a paragraph of page numbers stay as it showed', async () => {
    const [open, close] = ['<w:bookmarkStart w:id="1" w:name="Here"/>', '<w:bookmarkEnd w:id="1"/>'];
    const shown = async (text: string, own = `${open}${field('PAGE', '3')}${run('/')}${close}${field('NUMPAGES', '9')}`) => {
      const { doc } = await word(`<w:p>${own}</w:p><w:p>${run('See ')}${field('REF Here', text)}</w:p>`);
      return doc.runs.map((r) => (r.obj === undefined ? r.text : `[${doc.objects[r.obj].kind}]`)).join('').split('\n')[1];
    };
    expect(await shown('3/')).toBe('See 3/');
    expect(await shown('/9', `${field('PAGE', '3')}${open}${run('/')}${field('NUMPAGES', '9')}${close}`)).toBe('See /9');
    expect(await shown('3/9')).toBe('See [field]');
  });
  it('keeps the text of a field that ends past the rows a table is cut to', async () => {
    const cols = 60, plain = `<w:tr>${`<w:tc><w:p>${run('x')}</w:p></w:tc>`.repeat(cols)}</w:tr>`;
    const last = `<w:tr><w:tc><w:p>${run('42')}</w:p></w:tc></w:tr>`;
    const { doc } = await word(`<w:p>${run('See ')}${start('REF Here')}</w:p><w:tbl><w:tblGrid>${'<w:gridCol w:w="200"/>'.repeat(cols)}</w:tblGrid>${plain}${`<w:tr><w:tc><w:p>${run('x')}</w:p></w:tc></w:tr>`.repeat(17_200)}${last}</w:tbl><w:p>${mark('end')}${run(' end')}</w:p>`);
    expect(rt.plainText(doc.runs)).toContain('42');
  }, 120_000);
  it('has the letters of an ordinary font whose name starts as a sign font’s does', () => {
    for (const name of ['MT Extra', 'MT Extra Tiger', 'Wingdings', 'Wingdings 2', 'Wingdings2', 'ZapfDingbats', 'ZapfDingbatsITC', 'ITC Zapf Dingbats', 'ZapfDingbatsBT', 'ZapfDingbatsStd', 'Marlett', 'MarlettMT', 'WingdingsRegular', 'MS Reference 1']) expect(SIGN_FONT.test(name), name).toBe(true);
    for (const name of ['MT ExtraBold', 'Marlettia', 'Webdingsworth']) expect(SIGN_FONT.test(name), name).toBe(false);
  });
  it('has a list’s bullet in such a font as its own character', () => {
    // (U+00B7 in Symbol is the bullet, and U+00A7 a square in Wingdings; in Symbola it is the section sign)
    expect([bulletIn('\u00a7', 'Symbola'), bulletIn('\u00b7', 'SymbolMT'), bulletIn('\u00b7', 'Symbol')]).toEqual(['\u00a7', '•', '•']);
  });
});

describe('an .rtf file', () => {
  it('keeps the document’s paper when a section break in a cell is in braces with the cell’s start', () => {
    const file = (cell: string) => rtf(`{\\rtf1\\ansi\\paperw12240\\paperh15840 Before\\par \\trowd\\cellx3000\\cellx6000 ${cell} b\\cell c\\cell\\row \\pard After\\par}`).page.w;
    expect(file('{\\intbl a\\sect}\\pgwsxn9000')).toBe(612);
    expect(file('\\intbl a\\sect\\pgwsxn9000')).toBe(612);
    // (and a section of the body has its own still)
    expect(rtf('{\\rtf1\\ansi\\paperw12240 A\\par\\sect\\sectd\\pgwsxn9000 B\\par}').paras[1].section?.page?.w).toBe(450);
  });
  it('has page numbers go on where the section says so, after one with nothing in it that starts them again', () => {
    const at = (last: string) => rtf(`{\\rtf1\\ansi A\\par\\sect\\sectd\\pgnrestart\\pgnstarts5 B\\par\\sect\\sectd\\pgnrestart\\pgnstarts5\\sect\\sectd${last} C\\par}`).paras.map((p) => p.section?.restart);
    expect(at('\\pgncont')).toEqual([undefined, 5, undefined]);
    // (one that says nothing has the empty one's)
    expect(at('')).toEqual([undefined, 5, 5]);
  });
});

describe('a PowerPoint file', () => {
  it('shows the slide’s picture where the original kept for it is damaged', async () => {
    const png = (v: number) => `data:image/png;base64,${btoa(String.fromCharCode(...rgbaToPng(new Uint8Array([v, 0, 0, 255]), 1, 1)))}`;
    const shown = png(9), bytes = rgbaToPng(new Uint8Array([9, 0, 0, 255]), 1, 1);
    const host = new Doc(), d = Deck.blank(host);
    d.attach();
    host.edit('Picture', () => host.addShape({ kind: 'picture', x1: 100, y1: 100, x2: 300, y2: 200, src: png(200), px: { w: 1, h: 1 }, fx: { sharpen: 0.5 } }));
    const saved = unzipSync(await writePptx({ size: d.size, master: d.master, slides: d.slides.map((s, i) => ({ layout: s.layout, doc: d.docOf(i), notes: s.notes })) }, { async picture() { return null; }, async svgToPng() { return bytes; }, async bakePicture() { return bytes; } }));
    for (const original of ['image/dib;base64,AAAA', 'image/png;base64,AAAA', 'image/jpeg;base64,AAAA', `image/png;base64,${png(200).split(',')[1].slice(0, 24)}`]) {
    let damaged = 0;
    const files = { ...saved };
    for (const k of Object.keys(files).filter((f) => f.startsWith('ppt/tags/'))) {
      const t = strFromU8(files[k]), next = t.replace(/(name="CHEMILLUSTRATOR_PICTURE_ORIG" val=")[^"]*"/, `$1data:${original}"`);
      if (next !== t) { damaged++; files[k] = new Uint8Array(strToU8(next)); }
    }
    expect(damaged).toBe(1);
    const pic = readPptx(zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, new Uint8Array(v)])))).slides[0].contents.shapes.find((s) => s.kind === 'picture')!;
    expect(pic.src, original).toBe(shown);
    }
  });
});

describe('pasted text whose style is written with escapes', () => {
  it('is read as a browser reads it', () => {
    const el = document.createElement('span');
    el.setAttribute('style', 'display:none;display:\\69nline');
    expect(styleDecl(el, 'display')).toBe('inline');
    el.setAttribute('style', 'd\\69 splay:n\\6f ne');
    expect(styleDecl(el, 'display')).toBe('none');
    el.setAttribute('style', 'display:n\\6F\r\nne');
    expect(styleDecl(el, 'display')).toBe('none');
    const page = new DOMParser().parseFromString('<meta name="Generator" content="Microsoft Word 15"><p>a<span style="mso-h\\69 de:all">b</span></p>', 'text/html');
    dropHidden(page);
    expect(page.body.textContent).toBe('a');
    // (a string or an address is left as it is)
    el.setAttribute('style', 'background-image:url(a\\29 b.png)');
    expect(styleDecl(el, 'background-image')).toBe('url(a\\29 b.png)');
  });
});
