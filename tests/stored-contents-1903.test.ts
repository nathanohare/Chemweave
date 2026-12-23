// @vitest-environment jsdom
//
// What a Word, Excel or PowerPoint file saved here keeps of its drawings, tables and charts is
// checked field by field when the file is opened, as a pasted drawing is: with anything in it that
// isn't sound (a file damaged or changed by hand), what the file itself shows is read instead, and
// that is said. Sound ones come back as they were made.

import { describe, expect, it } from 'vitest';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { Doc, type Contents, type Shape, type TableData } from '../src/model';
import { newDocument, objectRun, paraFromStyle, runStyleOf, type DocObject, type DocText } from '../src/document/document';
import * as rt from '../src/richtext';
import { readDocx, writeDocx, type DocxDeps } from '../src/io/docx';
import { readXlsx, writeXlsx, type XlsxPictures } from '../src/io/xlsx';
import { readPptx } from '../src/io/pptx-read';
import { writePptx, type PptxOptions } from '../src/io/pptx-write';
import { Workbook } from '../src/sheet/workbook';
import { chartFromRange } from '../src/sheet/chart';
import { newChartBox } from '../src/sheet/chart-box';
import { chartBoxPng } from '../src/render/chart-box-paint';
import { Deck } from '../src/deck/deck';
import { syncCamera } from '../src/deck/canvas';
import { newPlate } from '../src/design/plates';
import { emptyTable } from '../src/table';
import { soundContents } from '../src/io/clip-check';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 2, 0, 0, 0, 1]);
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="80" height="40"/>';
const docxDeps: DocxDeps = { async picture() { return { png: PNG, svg: SVG, w: 80, h: 40 }; }, async svgToPng() { return PNG; }, async smiles() { return null; } };
const xlsxDeps: XlsxPictures = { box: () => ({ w: 60, h: 40 }), picture: async () => PNG };
const pptxDeps: PptxOptions = { async picture(d) { const b = d.bounds(); return b ? { png: PNG, svg: SVG, box: b } : null; }, async svgToPng() { return PNG; } };

/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;

/** Ethanol's heavy atoms, with a caption, a TLC plate and a box. */
function drawing(): Contents {
  const d = new Doc();
  d.edit('draw', () => {
    const [a, b, c] = [[0, 0, 6], [14.4, 8, 6], [28.8, 0, 8]].map(([x, y, z]) => d.addAtom(x, y, z));
    d.addBond(a.id, b.id);
    d.addBond(b.id, c.id);
    d.addCaption({ x: 0, y: 40, runs: [{ text: 'ethanol' }], justify: 'left' });
    d.addShape({ kind: 'rect', x1: 60, y1: 0, x2: 120, y2: 80, plate: newPlate('tlc', 14.4) });
    d.addShape({ kind: 'geo', geo: 'ellipse', x1: 130, y1: 0, x2: 160, y2: 30, filled: true, fillColor: '#ffd966', pattern: 'dkDnDiag' as never });
  });
  return JSON.parse(JSON.stringify(d.contents()));
}

/** Ways a stored drawing can be damaged. */
const SPOIL: [string, (c: Any) => void][] = [
  ['an atom placed by a word', (c) => { c.atoms[0].x = 'left'; }],
  ['an atom far off any page', (c) => { c.atoms[0].y = 1e9; }],
  ['an atom without its element', (c) => { delete c.atoms[1].z; }],
  ['two atoms with one id', (c) => { c.atoms[1].id = c.atoms[0].id; }],
  ['a bond drawn as nothing known', (c) => { c.bonds[0].display = 5; }],
  ['a text of no size', (c) => { c.captions[0].runs[0].size = 0; }],
  ['a text that is no text', (c) => { c.captions[0].runs = 'ethanol'; }],
  ['a plate whose lanes are no list', (c) => { c.shapes[0].plate.lanes = 7; }],
  ['a list that is none', (c) => { c.arrows = {}; }],
];

describe('Word: drawings, tables and charts stored in the file', () => {
  const docOf = (o: DocObject): DocText => {
    const d = newDocument(), n = runStyleOf(d.styles.Normal), N = paraFromStyle(d.styles.Normal, {});
    return { ...d, runs: rt.normalizeRuns([{ ...n, text: 'Before\n' }, objectRun(1, n)]), paras: [N, N], objects: { 1: o } };
  };
  const reopened = async (o: DocObject, edit: (stored: Any) => void = () => {}) => {
    const files = unzipSync(await writeDocx(docOf(o), docxDeps));
    const part = Object.keys(files).find((k) => /^customXml\/item\d+\.xml$/.test(k) && strFromU8(files[k]).includes('Chem Illustrator'))!;
    const xml = new DOMParser().parseFromString(strFromU8(files[part]), 'application/xml');
    const stored = JSON.parse(xml.documentElement.textContent!);
    edit(stored);
    xml.documentElement.textContent = JSON.stringify(stored);
    files[part] = strToU8(new XMLSerializer().serializeToString(xml));
    const got = await readDocx(zipSync(files));
    return { o: Object.values(got.doc.objects)[0] as Any, warnings: got.warnings };
  };
  const DAMAGED = 'Some drawings, tables or charts saved in this file are too large or damaged to open as they were made, so they came in as Word shows them.';
  const first = (m: Any) => Object.values(m.drawings)[0] as Any;

  it('a sound drawing comes back as it was made', async () => {
    const contents = drawing(), got = await reopened({ kind: 'drawing', contents });
    expect(got.o.kind).toBe('drawing');
    expect(got.o.contents).toEqual(contents);
    expect(got.warnings).toEqual([]);
  });

  it('a damaged drawing comes in as the picture Word shows, and that is said', async () => {
    for (const [what, spoil] of SPOIL) {
      const got = await reopened({ kind: 'drawing', contents: drawing() }, (m) => spoil(first(m).contents));
      expect([what, got.o.kind]).toEqual([what, 'picture']);
      expect(got.warnings).toEqual([DAMAGED]);
    }
  });

  it('so does one whose size, or whose figure\'s area, is no size', async () => {
    for (const spoil of [(d: Any) => { d.w = 'wide'; }, (d: Any) => { d.h = -4; }, (d: Any) => { d.frame = { x: 0, y: 0, w: 1e12, h: 5 }; }]) {
      const got = await reopened({ kind: 'drawing', contents: drawing() }, (m) => spoil(first(m)));
      expect(got.o.kind).toBe('picture');
      expect(got.warnings).toEqual([DAMAGED]);
    }
  });

  it('a hybrid\'s look, where hybrids are not on the page, is left off and the drawing stays', async () => {
    const got = await reopened({ kind: 'drawing', contents: drawing() }, (m) => { first(m).contents.bonds[0].hybrid = 1.5; });
    expect(got.o.kind).toBe('drawing');
    expect(got.o.contents).toEqual(drawing());
  });

  it('a bond to an atom that isn\'t there is left out', async () => {
    const got = await reopened({ kind: 'drawing', contents: drawing() }, (m) => { first(m).contents.bonds[0].a1 = 999; });
    expect(got.o.contents.bonds).toHaveLength(1);
  });

  it('the picture a drawing was made from is left out when it is damaged, and that is said', async () => {
    const fromPicture = { picture: { kind: 'picture', src: 'data:image/png;base64,iVBORw0KGgo=', w: 10, h: 10 }, at: { x: 0, y: 0, w: 10, h: 10 }, style: 'match' } as Any;
    const kept = await reopened({ kind: 'drawing', contents: drawing(), fromPicture });
    expect(kept.o.fromPicture).toEqual(fromPicture);
    const got = await reopened({ kind: 'drawing', contents: drawing(), fromPicture }, (m) => { first(m).fromPicture.at = { x: 'a' }; });
    expect(got.o.kind).toBe('drawing');
    expect(got.o.fromPicture).toBeUndefined();
    expect(got.warnings).toEqual(['The picture some drawings were made from is damaged in this file, so those drawings came in without it.']);
  });

  it('a drawn table with a damaged setting is read from Word\'s own table', async () => {
    const table = { ...emptyTable(2, 2, 10), rows: [[{ runs: [{ text: 'Entry' }] }, { runs: [{ text: 'Yield' }] }], [{ runs: [{ text: '1' }] }, { runs: [{ text: '95%' }] }]] } as TableData;
    const o: DocObject = { kind: 'drawing', contents: { atoms: [], bonds: [], captions: [], arrows: [], shapes: [{ id: 1, kind: 'table', x1: 0, y1: 0, x2: 100, y2: 40, table }] } };
    const spoil: ((t: Any) => void)[] = [(t) => { t.cols[0] = 'wide'; }, (t) => { t.size = 1e300; }, (t) => { t.rows[0][0].span = 40; }, (t) => { t.rows[1][1].runs[0].color = 7; }];
    for (const f of spoil) {
      const got = await reopened(o, (m) => f((Object.values(m.tables)[0] as Any).table));
      const t = got.o.contents.shapes[0].table as TableData;
      expect(t.rows.map((r) => r.map((c) => rt.plainText(c.runs)))).toEqual([['Entry', 'Yield'], ['1', '95%']]);
      expect(t.cols.every((w) => typeof w === 'number')).toBe(true);
      expect(got.warnings).toEqual([DAMAGED]);
    }
  });

  it('a chart with a damaged setting is read from Word\'s own chart', async () => {
    const chart = newChartBox('column');
    const o = { kind: 'picture', src: chartBoxPng(chart, 360, 216), w: 360, h: 216, px: { w: 480, h: 288 }, chart } as DocObject;
    const mark = (m: Any) => { (Object.values(m.charts)[0] as Any).chart.note = 'kept'; };
    expect((await reopened(o, mark)).o.chart.chart.note).toBe('kept');
    const got = await reopened(o, (m) => { mark(m); (Object.values(m.charts)[0] as Any).chart.fontSize = 'big'; });
    expect(got.o.chart.chart.note).toBeUndefined();
    expect(got.warnings).toEqual([DAMAGED]);
    expect(got.o.chart.chart.fontSize).not.toBe('big');
    expect(got.o.chart.chart.series).toHaveLength(chart.chart.series.length);
  });
});

describe('Excel: structures and charts stored in the file', () => {
  const reopened = async (edit: (sheet: Any) => void = () => {}) => {
    const wb = new Workbook(['Data']), s = wb.sheet;
    wb.build(() => {
      s.setStructure(0, 0, drawing());
      s.setStructure(1, 0, drawing());
      [['Run', 'Yield'], ['1', '72'], ['2', '81']].forEach((row, r) => row.forEach((t, c) => s.setInput(r, c + 2, t)));
      s.setCharts([{ ...chartFromRange(s, { r1: 0, c1: 2, r2: 2, c2: 3 }, 'column'), at: { row: 4, col: 0, dx: 0, dy: 0 } }]);
    });
    const files = unzipSync(await writeXlsx(wb, xlsxDeps));
    const part = Object.keys(files).find((k) => /^customXml\/item\d*\.xml$/.test(k) && strFromU8(files[k]).includes('Chem Illustrator'))!;
    const xml = new DOMParser().parseFromString(strFromU8(files[part]), 'application/xml');
    const stored = JSON.parse(xml.documentElement.textContent!);
    edit(stored.sheets[0]);
    xml.documentElement.textContent = JSON.stringify(stored);
    files[part] = strToU8(new XMLSerializer().serializeToString(xml));
    return readXlsx(zipSync(files));
  };

  it('sound ones come back as they were made', async () => {
    const got = await reopened();
    expect(got.book.sheet.cell(0, 0)?.structure?.contents).toEqual(drawing());
    expect(got.book.sheet.charts).toHaveLength(1);
    expect(got.warnings.filter((w) => /damaged/.test(w))).toEqual([]);
  });

  it('a damaged structure is no structure, the others stay, and that is said', async () => {
    for (const [what, spoil] of SPOIL) {
      const got = await reopened((sheet) => spoil(sheet.cells.find((c: Any) => c.structure && c.r === 0).structure));
      expect([what, !!got.book.sheet.cell(0, 0)?.structure, !!got.book.sheet.cell(1, 0)?.structure]).toEqual([what, false, true]);
      expect(got.warnings.filter((w) => /damaged/.test(w))).toHaveLength(1);
    }
  });

  it('a damaged chart is read from Excel\'s own', async () => {
    for (const spoil of [(c: Any) => { c.series = 5; }, (c: Any) => { c.x = null; }, (c: Any) => { c.w = 'wide'; }]) {
      const got = await reopened((sheet) => spoil(sheet.charts[0]));
      expect(got.book.sheet.charts).toHaveLength(1);
      expect(got.book.sheet.charts[0].series.map((x) => x.y)).toEqual(['=Data!$C$1:$C$3', '=Data!$D$1:$D$3']);
      expect(got.warnings.filter((w) => /damaged/.test(w))).toHaveLength(1);
    }
  });
});

describe('PowerPoint: what the tags of a slide keep', () => {
  const DAMAGED = 'Some charts, tables, text or canvas slides saved in this file are damaged, so they came in as PowerPoint shows them.';
  /** The slide drawn by `draw`, opened again with the JSON of the tag `name` changed by `edit`. */
  const reopened = async (draw: (d: Doc) => void, name: string, edit: (tag: Any) => void): Promise<Contents> => {
    const deck = Deck.design(new Doc(), { w: 720, h: 405 }), slide = deck.docOf(0);
    slide.edit('draw', () => draw(slide));
    const files = unzipSync(await writePptx({ size: deck.size, master: deck.master, slides: [{ layout: 'blank', doc: slide, notes: '' }] }, pptxDeps));
    let met = 0;
    for (const k of Object.keys(files)) {
      if (!/^ppt\/tags\/tag\d+\.xml$/.test(k)) continue;
      const xml = new DOMParser().parseFromString(strFromU8(files[k]), 'application/xml');
      for (const t of Array.from(xml.documentElement.children)) {
        if (t.getAttribute('name') !== name) continue;
        const tag = JSON.parse(t.getAttribute('val')!);
        edit(tag);
        t.setAttribute('val', JSON.stringify(tag));
        met++;
      }
      files[k] = strToU8(new XMLSerializer().serializeToString(xml));
    }
    expect(met).toBeGreaterThan(0);
    return readPptx(zipSync(files)).slides[0].contents;
  };

  it('a shape: a damaged setting is left off, the others kept', async () => {
    const draw = (d: Doc) => { d.addShape({ kind: 'geo', geo: 'ellipse', x1: 100, y1: 100, x2: 200, y2: 160, filled: true, fillColor: '#ffd966', name: 'Key', locked: true } as Omit<Shape, 'id'>); };
    const got = await reopened(draw, 'CHEMILLUSTRATOR_GEO', (t) => { t.s.radius = 'round'; t.s.shadowSize = 1e300; t.s.energy = { paths: 5 }; t.s.table = { rows: [] }; });
    const s = got.shapes.find((x) => x.geo === 'ellipse')!;
    expect(s).toMatchObject({ fillColor: '#ffd966', locked: true });
    for (const k of ['radius', 'shadowSize', 'energy', 'table'] as const) expect(s[k]).toBeUndefined();
  });

  it('a text: a damaged setting is left off; one without its place or words is read from PowerPoint', async () => {
    const draw = (d: Doc) => { d.addCaption({ x: 100, y: 100, runs: [{ text: 'Yield 95%' }], justify: 'center' }); };
    const one = await reopened(draw, 'CHEMILLUSTRATOR_TEXT', (t) => { t.c.lineHeight = 'tall'; t.c.paras = 4; });
    expect(rt.plainText(one.captions[0].runs)).toBe('Yield 95%');
    expect([one.captions[0].lineHeight, one.captions[0].paras]).toEqual([undefined, undefined]);
    for (const spoil of [(c: Any) => { c.x = 'left'; }, (c: Any) => { c.runs = [{ text: 'Yield 95%', size: 0 }]; }, (c: Any) => { c.runs = 5; }]) {
      const got = await reopened(draw, 'CHEMILLUSTRATOR_TEXT', (t) => spoil(t.c));
      expect(rt.plainText(got.captions[0].runs)).toBe('Yield 95%');
      expect(Number.isFinite(got.captions[0].x)).toBe(true);
      expect(got.captions[0].runs.every((r) => r.size === undefined || r.size > 1)).toBe(true);
    }
  });

  it('a connector: a damaged setting is left off; one without its ends is read from PowerPoint', async () => {
    const draw = (d: Doc) => {
      const [a, b] = [100, 300].map((x) => d.addShape({ kind: 'geo', geo: 'rect', x1: x, y1: 100, x2: x + 60, y2: 140 }));
      d.addArrow({ tail: { x: 160, y: 120 }, head: { x: 300, y: 120 }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5, from: { shape: a.id, port: 1 }, to: { shape: b.id, port: 3 } });
    };
    const one = await reopened(draw, 'CHEMILLUSTRATOR_CONNECTOR', (t) => { t.a.hashSpacing = 0; t.a.boldWidth = 'thick'; });
    expect(one.arrows).toHaveLength(1);
    expect([one.arrows[0].hashSpacing, one.arrows[0].boldWidth, one.arrows[0].from?.port]).toEqual([undefined, undefined, 1]);
    const two = await reopened(draw, 'CHEMILLUSTRATOR_CONNECTOR', (t) => { t.a.tail = { x: 'left' }; });
    expect(two.arrows.every((r) => Number.isFinite(r.tail.x) && Number.isFinite(r.head.x))).toBe(true);
  });

  it('a canvas slide whose kept drawing is damaged comes in as its keyframes\' slides', async () => {
    const open = async (edit: (c: Any) => void) => {
      const doc = new Doc();
      doc.edit('draw', () => { doc.addCaption({ x: 100, y: 100, runs: [{ text: 'One' }], justify: 'left' }); doc.addCaption({ x: 1100, y: 100, runs: [{ text: 'Two' }], justify: 'left' }); });
      const deck = Deck.design(new Doc(), { w: 720, h: 405 }), keys = [{ id: 1, x: 0, y: 0, zoom: 1 }, { id: 2, x: 1000, y: 0, zoom: 1 }];
      const files = unzipSync(await writePptx({ size: deck.size, master: deck.master, slides: [{ layout: 'blank', doc, notes: '', canvas: { keys }, anims: syncCamera([], keys) }] }, pptxDeps));
      let met = 0;
      for (const k of Object.keys(files).filter((n) => /^ppt\/tags\/tag\d+\.xml$/.test(n))) {
        const xml = new DOMParser().parseFromString(strFromU8(files[k]), 'application/xml');
        for (const t of Array.from(xml.documentElement.children)) {
          const val = t.getAttribute('val') ?? '';
          if (!/"canvas":/.test(val) || !/"contents":/.test(val)) continue;
          const tag = JSON.parse(val);
          edit(tag.contents);
          t.setAttribute('val', JSON.stringify(tag));
          met++;
        }
        files[k] = strToU8(new XMLSerializer().serializeToString(xml));
      }
      expect(met).toBe(1);
      return readPptx(zipSync(files));
    };
    expect((await open(() => {})).slides).toHaveLength(1);
    const got = await open((c) => { c.captions[0].x = 'left'; });
    expect(got.warnings).toEqual([DAMAGED]);
    expect(got.slides.map((s) => s.contents.captions.map((c) => rt.plainText(c.runs)))).toEqual([['One'], ['Two']]);
  });

  it('a chart with a damaged setting is read from PowerPoint\'s own', async () => {
    const chart = newChartBox('column');
    const draw = (d: Doc) => { d.addShape({ kind: 'picture', x1: 50, y1: 50, x2: 410, y2: 266, src: chartBoxPng(chart, 360, 216), px: { w: 480, h: 288 }, chart }); };
    const got = await reopened(draw, 'CHEMILLUSTRATOR_CHART', (t) => { t.chart.note = 'kept'; t.chart.fontSize = 'big'; });
    const back = got.shapes.find((s) => s.chart)!.chart!.chart as Any;
    expect([back.note, back.fontSize === 'big', back.series.length]).toEqual([undefined, false, chart.chart.series.length]);
  });

  it('a table with a damaged setting is read from PowerPoint\'s own, its title with it', async () => {
    const table = { ...emptyTable(2, 2, 10), title: [{ text: 'Table 1' }], rows: [[{ runs: [{ text: 'Entry' }] }, { runs: [{ text: 'Yield' }] }], [{ runs: [{ text: '1' }] }, { runs: [{ text: '95%' }] }]] } as TableData;
    const draw = (d: Doc) => { d.addShape({ kind: 'table', x1: 50, y1: 50, x2: 250, y2: 120, table }); };
    const got = await reopened(draw, 'CHEMILLUSTRATOR_TABLE', (t) => { t.table.rows[1][1].pad = 'wide'; t.table.lineW = 'thick'; });
    const t = got.shapes.find((s) => s.table)!.table!;
    expect(t.rows.map((r) => r.map((c) => rt.plainText(c.runs)))).toEqual([['Entry', 'Yield'], ['1', '95%']]);
    expect(rt.plainText(t.title ?? [])).toBe('Table 1');
    expect([typeof t.lineW === 'string', t.rows[1][1].pad]).toEqual([false, undefined]);
  });
});

describe('a pasted drawing', () => {
  it('with a PowerPoint pattern fill Chemweave has none of is sound, its pattern kept', () => {
    expect(soundContents(drawing())?.shapes.find((s) => s.geo === 'ellipse')?.pattern).toBe('dkDnDiag');
  });
});
