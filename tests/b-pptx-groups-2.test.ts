// @vitest-environment jsdom
//
// Lows of the PowerPoint reader and writer (coordinators #1990, #1969, #2003): groups with a diagram or a single object in them, groups
// ungrouped or copied in PowerPoint, gradients that fade out, and text and tables changed there. Every file here is built in the
// test itself (simulated, not made by PowerPoint or ChemDraw). The markup follows ECMA-376 Part 1 (DrawingML, PresentationML).
import { describe, expect, it } from 'vitest';
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';
import { Doc, type Caption, type Shape, type TableData } from '../src/model';
import { writePptx, type DeckData, type PptxOptions } from '../src/io/pptx-write';
import { readPptx, type PptxRead } from '../src/io/pptx-read';
import { soundLevels } from '../src/io/pptx-keep';
import { readChartXml } from '../src/io/xlsx-chart';
import { chemdrawObject } from '../src/io/ole-object';
import { REL } from '../src/io/ooxml';
import { Deck } from '../src/deck/deck';
import { POINTS } from '../src/editor/arrange';
import { newDiagram, putDiagram } from '../src/design/diagrams';
import { cellAlign } from '../src/table';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 40, 0, 0, 0, 30]);
const opts: PptxOptions = {
  async picture(d) { const b = d.bounds(); return b ? { png: PNG, svg: '<svg xmlns="http://www.w3.org/2000/svg"/>', box: { x1: b.x1 - 1, y1: b.y1 - 1, x2: b.x2 + 1, y2: b.y2 + 1 } } : null; },
  async svgToPng() { return PNG; },
};
const S1 = 'ppt/slides/slide1.xml', E = 12700;
const OLE_REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/oleObject';

const docOf = (got: PptxRead): Doc => { const d = new Doc(); d.style = { ...got.master.drawing }; d.restoreContents(got.slides[0].contents); return d; };
/** A deck of one blank slide made by `make`, saved here (`from`: of the file it was opened from). */
async function saved(make: (d: Doc) => void, from?: PptxRead): Promise<Uint8Array> {
  const deck = Deck.blank(new Doc()), d = from ? docOf(from) : new Doc();
  d.bulk(() => make(d));
  return writePptx({ size: deck.size, master: from?.master ?? deck.master, ...(from ? { settings: from.settings, oleKept: from.oleKept } : {}), slides: [{ id: 1, layout: 'blank', doc: d, notes: '' }] } as unknown as DeckData, opts);
}
/** The file with a part changed. */
function edited(bytes: Uint8Array, change: (x: string) => string, at = S1): Uint8Array {
  const files = unzipSync(bytes), was = strFromU8(files[at]), now = change(was);
  expect(now).not.toBe(was);
  return zipSync({ ...files, [at]: strToU8(now) });
}
const slideOf = (b: Uint8Array) => strFromU8(unzipSync(b)[S1]);
const box = (x: number, more: Partial<Shape> = {}): Omit<Shape, 'id'> => ({ kind: 'geo', geo: 'rect', x1: x, y1: 100, x2: x + 80, y2: 160, ...more });
const g = { grp: 1, grpName: 'Mine' };
/** Each group's name and what is in it: atoms (a), shapes (s), a diagram's frame (d), text (c), lines (r). */
const groups = (d: Doc) => {
  const out = new Map<string, string[]>();
  const add = (n: number | undefined, name: string | undefined, what: string) => { const k = n === undefined ? 'none' : `${n}`; out.set(k, [...(out.get(k) ?? [name ?? '']), what]); };
  for (const a of d.atoms.values()) add(a.grp, a.grpName, 'a');
  for (const s of d.shapes.values()) add(s.grp, s.grpName, s.diagram ? 'd' : 's');
  for (const c of d.captions.values()) add(c.grp, c.grpName, 'c');
  for (const r of d.arrows.values()) add(r.grp, r.grpName, 'r');
  const none = out.get('none')?.slice(1).sort().join('') ?? '';
  out.delete('none');
  return { none, in: [...out.values()].map(([name, ...x]) => `${name}:${x.sort().join('')}`).sort() };
};
/** The slide with its PowerPoint groups undone, their things left where they are (Shape Format > Group > Ungroup). */
const ungroup = (x: string) => x.replace(/<p:grpSp>(?:(?!<p:sp>|<p:pic>|<p:graphicFrame>).)*?(?:<\/p:grpSpPr>|<p:grpSpPr\/>)/gs, '').replaceAll('</p:grpSp>', '');

describe('a diagram in a group', () => {
  const diagram = (d: Doc, more: Partial<Shape>) => {
    putDiagram(d, POINTS, newDiagram('cycle', 'A\nB\nC'), { x: 50, y: 200 });
    for (const s of [...d.shapes.values()]) d.updateShape(s.id, more);
    for (const r of [...d.arrows.values()]) d.updateArrow(r.id, { grp: more.grp, grpName: more.grpName });
  };
  it('stays in it with the other things, saved once and again', async () => {
    const make = (d: Doc) => { diagram(d, g); d.addShape(box(600, g)); };
    const before = new Doc();
    before.bulk(() => make(before));
    let b = await saved(make);
    expect(slideOf(b).split('<p:grpSp>').length - 1).toBe(2);
    for (let k = 0; k < 2; k++) {
      const got = readPptx(b);
      expect(groups(docOf(got)), `save ${k}`).toEqual(groups(before));
      expect([...docOf(got).shapes.values()].filter((s) => s.diagram)).toHaveLength(1);
      b = await saved(() => {}, got);
    }
  });
  it('also where something else is stacked between them', async () => {
    const make = (d: Doc) => {
      diagram(d, g);
      const at = Math.max(...[...d.shapes.values()].map((s) => s.stack ?? 0)) + 1;
      for (const s of [...d.shapes.values()]) d.updateShape(s.id, { stack: at });
      for (const r of [...d.arrows.values()]) d.updateArrow(r.id, { stack: at });
      d.addShape(box(60, { x2: 700, y2: 500, stack: at + 1 }));
      d.addShape(box(600, { ...g, name: 'Other', stack: at + 2 }));
    };
    const before = new Doc();
    before.bulk(() => make(before));
    const b = await saved(make);
    expect(slideOf(b).split('<p:grpSp>').length - 1).toBe(1);
    expect(groups(docOf(readPptx(b)))).toEqual(groups(before));
    // (and is in no group once the other thing of its group is deleted there)
    const alone = edited(b, (x) => x.replace(x.match(/<p:sp>.*?<\/p:sp>/gs)!.find((k) => k.includes('name="Other"'))!, ''));
    expect(groups(docOf(readPptx(alone))).in).toEqual([]);
  });
});

describe('a diagram grouped here with Group', () => {
  it('stays in the group, as does one that is a group by itself', async () => {
    // (Group gives the group to the diagram's frame alone)
    const make = (alone: boolean) => (d: Doc) => {
      putDiagram(d, POINTS, newDiagram('cycle', 'A\nB\nC'), { x: 50, y: 200 });
      d.updateShape([...d.shapes.values()].find((s) => s.diagram)!.id, g);
      if (!alone) d.addShape(box(600, g));
    };
    let got = readPptx(await saved(make(false)));
    for (let k = 0; k < 2; k++) {
      expect(groups(docOf(got)).in, `save ${k}`).toEqual(['Mine:drrrssss']);
      got = readPptx(await saved(() => {}, got));
    }
    expect([...docOf(readPptx(await saved(make(true)))).shapes.values()].find((s) => s.diagram)!.grpName).toBe('Mine');
  });
});

describe('a group with a structure saved in one picture with something outside the group', () => {
  const ethane = (d: Doc, x: number, more = {}) => { const p = d.addAtom(x, 130, 6, more), q = d.addAtom(x + 14, 130, 6, more); d.addBond(p.id, q.id); };
  it('keeps all its things, saved once and again', async () => {
    const text = (x: number, more = {}) => ({ x, y: 134, runs: [{ text: 'Label' }], justify: 'left', ...more }) as Omit<Caption, 'id'>;
    const cases: [string, (d: Doc) => void, object][] = [
      ['a box', (d) => { ethane(d, 100, g); ethane(d, 130); d.addShape(box(600, g)); }, { none: 'aa', in: ['Mine:aas'] }],
      ['two boxes', (d) => { ethane(d, 100, g); ethane(d, 130); d.addShape(box(500, g)); d.addShape(box(600, g)); }, { none: 'aa', in: ['Mine:aass'] }],
      ['text', (d) => { ethane(d, 100, g); d.addCaption(text(120)); d.addCaption({ ...text(600, g), y: 400, wrap: 100 }); }, { none: 'c', in: ['Mine:aac'] }],
      ['two groups', (d) => { const h = { grp: 2, grpName: 'Other' }; ethane(d, 100, g); ethane(d, 130, h); d.addShape(box(500, g)); d.addShape(box(700, h)); }, { none: '', in: ['Mine:aas', 'Other:aas'] }],
    ];
    for (const [name, make, want] of cases) {
      let got = readPptx(await saved(make));
      for (let k = 0; k < 2; k++) {
        expect(groups(docOf(got)), `${name}, save ${k}`).toEqual(want);
        got = readPptx(await saved(() => {}, got));
      }
    }
  });
});

describe('a single atom left as a group', () => {
  it('is still one after saving and opening again', async () => {
    expect(groups(docOf(readPptx(await saved((d) => { d.addAtom(100, 130, 8, g); d.addShape(box(600)); }))))).toEqual({ none: 's', in: ['Mine:a'] });
  });
});

describe('a diagram in a group with one of its shapes in another', () => {
  it('leaves that shape in its own', async () => {
    const got = readPptx(await saved((d) => {
      putDiagram(d, POINTS, newDiagram('cycle', 'A\nB\nC'), { x: 50, y: 200 });
      const all = [...d.shapes.values()], frame = all.find((s) => s.diagram)!, inner = all.find((s) => !s.diagram)!;
      d.updateShape(frame.id, g);
      d.updateShape(inner.id, { grp: 2, grpName: 'Inner' });
      d.addShape(box(600, g));
      d.addShape(box(800, { grp: 2, grpName: 'Inner' }));
    }));
    expect(groups(docOf(got)).in).toEqual(['Inner:ss', 'Mine:drrrsss']);
  });
});

describe('a group taken apart in PowerPoint', () => {
  it('is no group here either, though its shapes\' own notes say it', async () => {
    const b = await saved((d) => { d.addShape(box(100, g)); d.addShape(box(300, g)); d.addCaption({ x: 100, y: 300, runs: [{ text: 'Text' }], justify: 'left', ...g } as Omit<Caption, 'id'>); });
    expect(groups(docOf(readPptx(b)))).toEqual({ none: '', in: ['Mine:css'] });
    expect(groups(docOf(readPptx(edited(b, ungroup))))).toEqual({ none: 'css', in: [] });
  });
  it('and those still grouped there stay one', async () => {
    const b = await saved((d) => { d.addShape(box(100, g)); d.addShape(box(300, g)); d.addShape(box(500, g)); d.addShape(box(700, g)); });
    // (the first two dragged out of it)
    const got = readPptx(edited(b, (x) => { const sp = x.match(/<p:sp>.*?<\/p:sp>/gs)!; return x.replace(sp[0] + sp[1], '').replace('<p:grpSp>', `${sp[0]}${sp[1]}<p:grpSp>`); }));
    expect(groups(docOf(got))).toEqual({ none: 'ss', in: ['Mine:ss'] });
  });
});

describe('a ChemDraw object of two molecules that is a group by itself', () => {
  const xf = (x: number) => `<a:off x="${x * E}" y="${200 * E}"/><a:ext cx="${120 * E}" cy="${60 * E}"/>`;
  // (two molecules of two atoms each, no value checked)
  const drawing = strToU8('<?xml version="1.0"?><CDXML><page><fragment><n id="1" p="100 100"/><n id="2" p="114 100"/><b id="3" B="1" E="2"/></fragment><fragment><n id="4" p="150 100"/><n id="5" p="164 100"/><b id="6" B="4" E="5"/></fragment></page></CDXML>');
  /** A slide saved here with such an object put on it, as PowerPoint writes one (ECMA-376 Part 1, 19.3.2.4 oleObj). */
  const file = async () => {
    const files = unzipSync(await saved((d) => { d.addShape(box(700)); }));
    files['ppt/embeddings/oleObject9.bin'] = chemdrawObject(drawing, 'ChemDraw.Document.6.0');
    files['ppt/media/image99.png'] = PNG;
    const rels = 'ppt/slides/_rels/slide1.xml.rels', types = '[Content_Types].xml';
    files[rels] = strToU8(strFromU8(files[rels]).replace('</Relationships>', `<Relationship Id="ole9" Type="${OLE_REL}" Target="../embeddings/oleObject9.bin"/><Relationship Id="pic9" Type="${REL.image}" Target="../media/image99.png"/></Relationships>`));
    files[types] = strToU8(strFromU8(files[types]).replace(/(<Types[^>]*>)/, '$1<Default Extension="bin" ContentType="application/vnd.openxmlformats-officedocument.oleObject"/>'));
    const frame = `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="90" name="Object 89"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr><p:xfrm>${xf(100)}</p:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/presentationml/2006/ole">` +
      `<p:oleObj name="Object" r:id="ole9" imgW="${120 * E}" imgH="${60 * E}" progId="ChemDraw.Document.6.0"><p:embed/><p:pic><p:nvPicPr><p:cNvPr id="0" name=""/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="pic9"/><a:stretch><a:fillRect/></a:stretch></p:blipFill>` +
      `<p:spPr><a:xfrm>${xf(100)}</a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic></p:oleObj></a:graphicData></a:graphic></p:graphicFrame>`;
    files[S1] = strToU8(strFromU8(files[S1]).replace('</p:spTree>', `${frame}</p:spTree>`));
    return readPptx(zipSync(files));
  };
  it('stays that group after saving and opening again, and a copy of it is its own', async () => {
    const got = await file();
    expect(groups(docOf(got))).toEqual({ none: 'aaaas', in: [] });
    const b = await saved((d) => { for (const a of [...d.atoms.values()]) d.updateAtom(a.id, { grp: 4, grpName: 'Pair' }); }, got);
    const back = readPptx(b);
    expect(groups(docOf(back))).toEqual({ none: 's', in: ['Pair:aaaa'] });
    expect(groups(docOf(readPptx(await saved(() => {}, back))))).toEqual({ none: 's', in: ['Pair:aaaa'] });
    const twice = docOf(readPptx(edited(b, (x) => x.replace('</p:spTree>', `${/<p:graphicFrame>.*?<\/p:graphicFrame>|<mc:AlternateContent.*?<\/mc:AlternateContent>/s.exec(x)![0]}</p:spTree>`))));
    expect(twice.atoms.size).toBe(8);
    expect(groups(twice).in.filter((k) => k.length > 'Pair:aaaa'.length)).toEqual([]);
  });
});

describe('a structure in a group in more than one piece, copied in PowerPoint', () => {
  it('is in no group as a copy, not in one of its own with the group\'s name', async () => {
    const b = await saved((d) => {
      const p = d.addAtom(100, 130), q = d.addAtom(114, 130);
      d.addBond(p.id, q.id);
      for (const a of [p, q]) d.updateAtom(a.id, { ...g, stack: 1 });
      d.addShape(box(90, { x2: 700, stack: 2 }));
      d.addShape(box(600, { ...g, stack: 3 }));
    });
    expect(groups(docOf(readPptx(b)))).toEqual({ none: 's', in: ['Mine:aas'] });
    const copied = edited(b, (x) => x.replace('</p:spTree>', `${/<p:pic>.*?<\/p:pic>/s.exec(x)![0]}</p:spTree>`));
    expect(groups(docOf(readPptx(copied)))).toEqual({ none: 'aas', in: ['Mine:aas'] });
  });
});

describe('a Summary Zoom in a group with something stacked among its things', () => {
  it('stays in it', async () => {
    const src = `data:image/png;base64,${btoa(String.fromCharCode(...PNG))}`;
    const deck = Deck.blank(new Doc()), a = new Doc();
    a.bulk(() => {
      a.addShape({ kind: 'picture', x1: 100, y1: 100, x2: 180, y2: 160, src, link: '#slide=2', zoom: { summary: true, back: true }, ...g, stack: 1 });
      a.addShape({ kind: 'picture', x1: 200, y1: 100, x2: 280, y2: 160, src, link: '#slide=3', zoom: { summary: true, back: true }, ...g, stack: 1 });
      a.addShape(box(90, { x2: 700, stack: 2 }));
      a.addShape(box(600, { ...g, stack: 3 }));
    });
    const b = await writePptx({ size: deck.size, master: deck.master, sections: [{ name: 'One', count: 1 }, { name: 'Two', count: 1 }, { name: 'Three', count: 1 }], slides: [a, new Doc(), new Doc()].map((doc, k) => ({ id: k + 1, layout: 'blank', doc, notes: '' })) } as unknown as DeckData, opts);
    expect(slideOf(b)).toContain('summaryZm');
    expect(groups(docOf(readPptx(b)))).toEqual({ none: 's', in: ['Mine:sss'] });
  });
});

describe('a structure\'s note of far too many groups', () => {
  it('is not read, and the structure is', async () => {
    const files = unzipSync(await saved((d) => {
      const p = d.addAtom(100, 130), q = d.addAtom(114, 130);
      d.addBond(p.id, q.id);
      for (const a of [p, q]) d.updateAtom(a.id, g);
    }));
    let found = 0;
    for (const f of Object.keys(files).filter((x) => x.startsWith('ppt/tags/'))) {
      const x = strFromU8(files[f]), y = x.replace(/&quot;p&quot;:\[1\]/, () => `&quot;p&quot;:[1],&quot;x&quot;:[${'1,'.repeat(600_000)}1]`);
      if (y !== x) { found++; files[f] = strToU8(y); }
    }
    expect(found).toBe(1);
    const d = docOf(readPptx(zipSync(files)));
    expect(d.atoms.size).toBe(2);
    expect(new Set([...d.atoms.values()].map((a) => a.grp)).size).toBe(1);
  });
});

describe('a hidden diagram with one arrow shown again in PowerPoint', () => {
  it('has its frame shown', async () => {
    const file = await saved((d) => {
      putDiagram(d, POINTS, newDiagram('cycle', 'A\nB\nC'), { x: 50, y: 40 });
      for (const s of [...d.shapes.values()]) d.updateShape(s.id, { hidden: true });
      for (const a of [...d.arrows.values()]) d.updateArrow(a.id, { hidden: true });
    });
    const frame = (b: Uint8Array) => [...docOf(readPptx(b)).shapes.values()].filter((s) => s.diagram).map((s) => !!s.hidden);
    expect(frame(file)).toEqual([true]);
    expect(frame(edited(file, (x) => x.replace(/(name="Curved Arrow 5") hidden="1"/, '$1')))).toEqual([false]);
  });
});

describe('a gradient that fades out', () => {
  const fades = '<a:gradFill><a:gsLst><a:gs pos="0"><a:srgbClr val="CC0000"/></a:gs><a:gs pos="100000"><a:srgbClr val="FFFFFF"><a:alpha val="0"/></a:srgbClr></a:gs></a:gsLst><a:lin ang="0"/></a:gradFill>';
  const bare = (x: string) => x.replace(/<p:nvPr><p:custDataLst>.*?<\/p:nvPr>/gs, '<p:nvPr/>');
  const file = () => saved((d) => { d.addShape(box(100, { filled: true, fillColor: '#00ff00', color: '#112233', lineWidth: 3 })); });
  it('gives an outline the color it shows, not that of its clear end', async () => {
    const s = [...docOf(readPptx(edited(await file(), (x) => bare(x.replace(/(<a:ln w="38100">)<a:solidFill>.*?<\/a:solidFill>/, `$1${fades}`))))).shapes.values()][0];
    expect(s.color).toBe('#cc0000');
  });
  it('and keeps the last color where that shows, and where a stop says none', async () => {
    const outline = async (stops: string) => { const s = [...docOf(readPptx(edited(await file(), (x) => bare(x.replace(/(<a:ln w="38100">)<a:solidFill>.*?<\/a:solidFill>/, `$1<a:gradFill><a:gsLst>${stops}</a:gsLst><a:lin ang="0"/></a:gradFill>`))))).shapes.values()][0]; return [s.color, s.lineWidth]; };
    expect(await outline('<a:gs pos="0"><a:srgbClr val="FFFFFF"/></a:gs><a:gs pos="100000"><a:srgbClr val="CC0000"><a:alpha val="80000"/></a:srgbClr></a:gs>')).toEqual(['#cc0000', 3]);
    expect(await outline('<a:gs pos="0"/><a:gs pos="100000"><a:srgbClr val="CC0000"><a:alpha val="40000"/></a:srgbClr></a:gs>')).toEqual(['#cc0000', 3]);
  });
});

describe('a cell of one paragraph with an alignment of its own', () => {
  it('takes the one PowerPoint gave it, in a file with no print of its text, and is saved with it', async () => {
    const table = { cols: [80, 80], head: 0, lines: 'grid', rows: [[{ runs: [{ text: 'A' }] }, { runs: [{ text: 'B' }], paras: [{ align: 'center' }] }]] } as TableData;
    const files = unzipSync(await saved((d) => { d.addShape({ kind: 'table', x1: 100, y1: 100, x2: 260, y2: 160, table } as Omit<Shape, 'id'>); }));
    for (const p of Object.keys(files)) if (/tags\/tag\d+\.xml$/.test(p)) files[p] = strToU8(strFromU8(files[p]).replace(/,&quot;pt&quot;:&quot;[^&]*&quot;/, ''));
    const got = readPptx(edited(zipSync(files), (x) => x.replace('<a:pPr algn="ctr"', '<a:pPr algn="r"')));
    const cell = [...docOf(got).shapes.values()].find((s) => s.table)!.table!;
    expect([cell.rows[0][1].paras?.[0]?.align ?? cellAlign(cell, 0, 1), cellAlign(cell, 0, 0)]).toEqual(['right', 'left']);
    expect([...slideOf(await saved(() => {}, got)).matchAll(/algn="(\w+)"/g)].map((m) => m[1])).toContain('r');
  });
});

describe('text that doesn\'t wrap in PowerPoint, made narrower here', () => {
  it('is saved as a box that wide, not one of no width', async () => {
    const b = await saved((d) => { d.addCaption({ x: 100, y: 100, runs: [{ text: 'A line of some length in the middle' }], justify: 'left', wrap: 40 } as Omit<Caption, 'id'>); });
    const got = readPptx(edited(b, (x) => x.replace('wrap="square"', 'wrap="none"').replace(/ anchor="t"/, ' anchor="b"')));
    const c = [...docOf(got).captions.values()][0];
    expect(c.wrap).toBeGreaterThan(100);
    const again = await saved((d) => { d.updateCaption([...d.captions.keys()][0], { wrap: 100 }); }, got);
    const sp = /<p:sp>.*?<\/p:sp>/s.exec(slideOf(again))![0];
    expect(Number(/<a:ext cx="(\d+)"/.exec(sp)![1])).toBeGreaterThan(90 * E);
    expect(sp).toContain('wrap="square"');
    expect(sp).toContain('anchor="b"');
    expect([...docOf(readPptx(again)).captions.values()][0].x).toBeCloseTo(c.x, 0);
    expect([...docOf(readPptx(again)).captions.values()][0].wrap).toBeCloseTo(100, 0);
  });
});

describe('a chart series colored by hue, parts or name', () => {
  // (hue 0 at full saturation and half luminance is pure red: ECMA-376 Part 1, 20.1.2.3.13)
  it('has that color', () => {
    const C = 'xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"';
    const chart = (kind: string, color: string) => {
      const sp = kind === 'barChart' ? color : `<a:ln w="19050">${color}</a:ln>`;
      const ax = '<c:catAx><c:axId val="1"/><c:crossAx val="2"/></c:catAx><c:valAx><c:axId val="2"/><c:crossAx val="1"/></c:valAx>';
      return readChartXml(new DOMParser().parseFromString(`<c:chartSpace ${C}><c:chart><c:plotArea><c:${kind}><c:ser><c:idx val="0"/><c:order val="0"/><c:spPr>${sp}</c:spPr><c:val><c:numRef><c:f>Sheet1!$B$1:$B$3</c:f></c:numRef></c:val></c:ser><c:axId val="1"/><c:axId val="2"/></c:${kind}>${ax}</c:plotArea></c:chart></c:chartSpace>`, 'application/xml'), { row: 0, col: 0, dx: 0, dy: 0 }, 300, 200, 1)!.chart.series[0].color;
    };
    for (const kind of ['barChart', 'lineChart']) {
      expect(chart(kind, '<a:solidFill><a:srgbClr val="00FF00"/></a:solidFill>'), kind).toBe('#00ff00');
      expect(chart(kind, '<a:solidFill><a:hslClr hue="0" sat="100000" lum="50000"/></a:solidFill>'), kind).toBe('#ff0000');
      expect(chart(kind, '<a:solidFill><a:scrgbClr r="0" g="0" b="100000"/></a:solidFill>'), kind).toBe('#0000ff');
      expect(chart(kind, '<a:solidFill><a:prstClr val="red"/></a:solidFill>'), kind).toBe('#ff0000');
      // (at half its luminance, 20.1.2.3.20 lumMod: pure red's is a half, so a quarter, which at full saturation is 80 00 00)
      for (const red of ['srgbClr val="FF0000"', 'hslClr hue="0" sat="100000" lum="50000"']) expect(chart(kind, `<a:solidFill><a:${red}><a:lumMod val="50000"/></a:${red.split(' ')[0]}></a:solidFill>`), red).toBe('#800000');
      expect(chart(kind, '<a:solidFill><a:schemeClr val="accent2"/></a:solidFill>'), kind).toBeUndefined();
    }
  });
});

describe('a chart marker with a gradient fill and a plain border', () => {
  it('gives its series the fill\'s color, not the border\'s', () => {
    const C = 'xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"';
    const marker = '<c:marker><c:spPr><a:gradFill><a:gsLst><a:gs pos="0"><a:srgbClr val="CC0000"/></a:gs><a:gs pos="100000"><a:srgbClr val="FFCCCC"/></a:gs></a:gsLst></a:gradFill><a:ln><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill></a:ln></c:spPr></c:marker>';
    const x = `<c:chartSpace ${C}><c:chart><c:plotArea><c:lineChart><c:ser><c:idx val="0"/><c:order val="0"/>${marker}<c:val><c:numRef><c:f>Sheet1!$B$1:$B$3</c:f></c:numRef></c:val></c:ser><c:axId val="1"/><c:axId val="2"/></c:lineChart><c:catAx><c:axId val="1"/><c:crossAx val="2"/></c:catAx><c:valAx><c:axId val="2"/><c:crossAx val="1"/></c:valAx></c:plotArea></c:chart></c:chartSpace>`;
    expect(readChartXml(new DOMParser().parseFromString(x, 'application/xml'), { row: 0, col: 0, dx: 0, dy: 0 }, 300, 200, 1)!.chart.series[0].color).toBe('#cc0000');
  });
});

describe('text styles kept from a file, with numbers past what they can be', () => {
  it('are not written back', () => {
    const level = (at: string, inside = '') => soundLevels(`<a:lvl1pPr ${at}>${inside}</a:lvl1pPr>`);
    // (dml-main.xsd of ECMA-376 Part 1: letter spacing from -400,000 to 400,000; lengths and percentages are 32-bit whole numbers)
    expect(level('defTabSz="914400"', '<a:defRPr spc="-300" baseline="30000"/>')).toBe(true);
    for (const [at, inside] of [['defTabSz="99999999999"', ''], ['lvl="0"', '<a:defRPr spc="400001"/>'], ['lvl="0"', '<a:defRPr baseline="-99999999999"/>'], ['lvl="0"', '<a:tabLst><a:tab pos="99999999999" algn="l"/></a:tabLst>']]) expect(level(at, inside), at + inside).toBe(false);
  });
});
