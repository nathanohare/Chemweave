// @vitest-environment jsdom
//
// Lows of the PowerPoint and Word readers and writers (coordinators #2167): text effects and shadows with values out of range,
// groups inside groups, copied and ungrouped in PowerPoint, curved arrows on a deleted shape, placeholders that hold a table or
// grow with their text, and alt text. Every file here is built in the test itself (simulated, not made by PowerPoint, Word or
// ChemDraw). The markup and its limits follow ECMA-376 Part 1 (DrawingML, PresentationML) and [MS-DOCX] 2.6 (Word 2010's text effects).
import { describe, expect, it } from 'vitest';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { Doc, type Arrow, type Shape, type TextRun } from '../src/model';
import { writePptx, type DeckData, type PptxOptions } from '../src/io/pptx-write';
import { readPptx, type PptxRead } from '../src/io/pptx-read';
import { runKept, soundLevels, withoutBadNumbers } from '../src/io/pptx-keep';
import { badW14, W14_NS } from '../src/io/docx-base';
import { contentsAlt } from '../src/accessibility';
import { readDocx, writeDocx, type DocxDeps } from '../src/io/docx';
import { newDocument, objectRun, type DocObject, type DocText } from '../src/document/document';
import { Deck } from '../src/deck/deck';
import { newDiagram, putDiagram } from '../src/design/diagrams';
import { POINTS } from '../src/editor/arrange';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 40, 0, 0, 0, 30]);
const opts: PptxOptions = {
  async picture(d) { const b = d.bounds(); return b ? { png: PNG, svg: '<svg xmlns="http://www.w3.org/2000/svg"/>', box: { x1: b.x1 - 1, y1: b.y1 - 1, x2: b.x2 + 1, y2: b.y2 + 1 } } : null; },
  async svgToPng() { return PNG; },
};
const PIC = `data:image/png;base64,${btoa(String.fromCharCode(...PNG))}`;
const S1 = 'ppt/slides/slide1.xml', E = 12700;
const docOf = (got: PptxRead): Doc => { const d = new Doc(); d.style = { ...got.master.drawing }; d.restoreContents(got.slides[0].contents); return d; };
/** A deck of one slide made by `make`, saved here (`from`: of the file it was opened from). */
async function saved(make: (d: Doc) => void, from?: PptxRead, layout: DeckData['slides'][number]['layout'] = 'blank', o: Partial<PptxOptions> = {}): Promise<Uint8Array> {
  const deck = Deck.blank(new Doc()), d = from ? docOf(from) : new Doc();
  d.bulk(() => make(d));
  return writePptx({ size: deck.size, master: from?.master ?? deck.master, ...(from ? { settings: from.settings, oleKept: from.oleKept } : {}), slides: [{ id: 1, layout, doc: d, notes: '' }] } as DeckData, { ...opts, ...o });
}
/** The file with its slide changed. */
function edited(bytes: Uint8Array, change: (x: string) => string): Uint8Array {
  const files = unzipSync(bytes), was = strFromU8(files[S1]), now = change(was);
  expect(now).not.toBe(was);
  return zipSync({ ...files, [S1]: strToU8(now) });
}
const slideOf = (b: Uint8Array) => strFromU8(unzipSync(b)[S1]);
const box = (x: number, more: Partial<Shape> = {}): Omit<Shape, 'id'> => ({ kind: 'geo', geo: 'rect', x1: x, y1: 100, x2: x + 80, y2: 160, ...more });
const g = { grp: 1, grpName: 'Mine' };
const spOf = (x: string, name: string) => x.match(/<p:sp>.*?<\/p:sp>/gs)!.find((k) => k.includes(`name="${name}"`))!;
const named = (d: Doc, name: string) => [...d.shapes.values()].filter((s) => s.name === name);
/** A copy of an element as PowerPoint pastes it: the same tags, a number of its own, moved `by` points down. */
const copyOf = (el: string, id: number, by = 0) => el.replace(/<p:cNvPr id="\d+"/, `<p:cNvPr id="${id}"`).replace(/(<a:off x="-?\d+" y=")(-?\d+)/, (_, a: string, y: string) => a + (Number(y) + by * E));

describe('text settings kept from PowerPoint with values they can\'t have', () => {
  const kept = (k: object) => runKept({ text: 'x', pfx: JSON.stringify(k) } as TextRun);
  const color = '<a:srgbClr val="FF0000"/>', grad500 = `<a:gradFill><a:gsLst><a:gs pos="500%">${color}</a:gs></a:gsLst></a:gradFill>`;
  it('a gradient\'s stop is a share of it, a tab a length', () => {
    const grad = (pos: string) => `<a:gradFill><a:gsLst><a:gs pos="${pos}">${color}</a:gs><a:gs pos="100000">${color}</a:gs></a:gsLst><a:lin ang="0"/></a:gradFill>`;
    for (const [pos, ok] of [['0', true], ['50%', true], ['100000', true], ['500%', false], ['-50%', false], ['100001', false], ['1in', false]] as const) expect(!!kept({ fill: grad(pos) })?.fill, pos).toBe(ok);
    for (const [pos, ok] of [['914400', true], ['1in', true], ['50%', false]] as const) expect(soundLevels(`<a:lvl1pPr><a:tabLst><a:tab pos="${pos}" algn="l"/></a:tabLst></a:lvl1pPr>`), pos).toBe(ok);
  });
  it('one effect out of range costs that one, not those beside it', () => {
    const shadow = '<a:outerShdw blurRad="38100" dist="38100" dir="2700000"><a:srgbClr val="000000"/></a:outerShdw>';
    expect(kept({ fx: `<a:effectLst><a:glow rad="-5">${color}</a:glow>${shadow}</a:effectLst>` })?.fx).toBe(`<a:effectLst>${shadow}</a:effectLst>`);
    expect(kept({ fx: `<a:effectLst><a:glow rad="63500">${color}</a:glow>${shadow.replace('38100"', '5pt"')}</a:effectLst>` })?.fx).toBe(`<a:effectLst><a:glow rad="63500">${color}</a:glow>${shadow.replace(' blurRad="38100"', '')}</a:effectLst>`);
    expect(kept({ fx: `<a:effectLst><a:softEdge rad="x"/></a:effectLst>` })?.fx).toBeUndefined();
    // (a shadow of a color that is none has the usual one)
    const fx = kept({ fx: `<a:effectLst><a:glow rad="63500">${color}</a:glow>${shadow.replace('000000', 'red')}</a:effectLst>` })?.fx;
    expect(fx).toContain(`<a:glow rad="63500">${color}</a:glow><a:outerShdw blurRad="38100"`);
    expect(fx).toContain('<a:prstClr val="black"><a:alpha val="40000"/></a:prstClr></a:outerShdw>');
    const level = withoutBadNumbers(new DOMParser().parseFromString(`<a:lvl1pPr xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" marL="100"><a:tabLst><a:tab pos="50%" algn="l"/><a:tab pos="914400" algn="r"/></a:tabLst><a:defRPr sz="1800">${grad500}<a:latin typeface="Arial"/></a:defRPr></a:lvl1pPr>`, 'application/xml').documentElement)!;
    expect([level.getAttribute('marL'), ...Array.from(level.getElementsByTagName('*')).map((e) => e.localName)]).toEqual(['100', 'tabLst', 'tab', 'defRPr', 'latin']);
  });
  it('a see-through edge may grow by less than nothing, or by a length with a unit', () => {
    const fx = (rad: string) => `<a:effectDag><a:alphaOutset rad="${rad}"/></a:effectDag>`;
    for (const rad of ['-12700', '3pt', '-0.5in', '12700']) expect(kept({ fx: fx(rad) })?.fx, rad).toBe(fx(rad));
    for (const rad of ['wide', ' ']) expect(kept({ fx: fx(rad) })?.fx, rad).toBeUndefined();
  });
});

describe('Word 2010\'s text effects with values they can\'t have', () => {
  const bad = (x: string) => badW14(new DOMParser().parseFromString(`<r xmlns:w14="${W14_NS}">${x}</r>`, 'application/xml').documentElement.firstElementChild!);
  it('are told from sound ones', () => {
    const shadow = (a: string) => `<w14:shadow ${a}><w14:srgbClr w14:val="000000"><w14:alpha w14:val="60000"/></w14:srgbClr></w14:shadow>`;
    for (const a of ['w14:blurRad="50800" w14:dist="38100" w14:dir="2700000" w14:sx="100000" w14:sy="-100000" w14:kx="0" w14:ky="-1200000" w14:algn="tl"', '']) expect(bad(shadow(a)), a).toBe(false);
    for (const a of ['w14:blurRad="-5"', 'w14:blurRad="5pt"', 'w14:dist="99999999999999"', 'w14:dir="21600000"', 'w14:kx="5400000"', 'w14:sx="big"']) expect(bad(shadow(a)), a).toBe(true);
    expect(bad('<w14:scene3d><w14:camera w14:prst="orthographicFront"/><w14:lightRig w14:rig="threePt" w14:dir="t"/></w14:scene3d>')).toBe(false);
    for (const x of ['<w14:alpha w14:val="500000"/>', '<w14:alpha w14:val="wide"/>', '<w14:lumMod w14:val="x"/>', '<w14:hueMod w14:val="2147483648"/>', '<w14:hueMod w14:val="-1"/>']) expect(bad(`<w14:textFill><w14:solidFill><w14:srgbClr w14:val="000000">${x}</w14:srgbClr></w14:solidFill></w14:textFill>`), x).toBe(true);
    expect(bad('<w14:glow w14:rad="100"><w14:srgbClr w14:val="red"/></w14:glow>')).toBe(true);
    expect(bad('<w14:textOutline w14:w="9525"/>')).toBe(false);
    expect(bad('<w14:textOutline w14:w="20116801"/>')).toBe(true);
    expect(bad('<w14:textFill><w14:gradFill><w14:gsLst><w14:gs w14:pos="100001"/></w14:gsLst></w14:gradFill></w14:textFill>')).toBe(true);
  });
});

describe('a shape\'s shadow, glow and soft edges far larger than a slide', () => {
  it('come in at 1,584 pt at most', async () => {
    const b = edited(await saved((d) => { d.addShape(box(100)); }), (x) => x.replace(/(<a:prstGeom prst="rect">.*?)(?:<a:effectLst>.*?<\/a:effectLst>)?<\/p:spPr>/s,
      `$1<a:effectLst><a:glow rad="27273042316900"><a:srgbClr val="FF0000"/></a:glow><a:outerShdw blurRad="27273042316900" dist="27273042316900"><a:srgbClr val="000000"/></a:outerShdw><a:softEdge rad="27273042316900"/></a:effectLst></p:spPr>`));
    const s = [...docOf(readPptx(b)).shapes.values()][0];
    expect([s.shadowSize, s.shadowBlur, s.glow?.size, s.softEdge]).toEqual([1584, 1584, 1584, 1584]);
  });
});

describe('a group with something else stacked among its things', () => {
  // (two pieces in PowerPoint: the group of A and B, and C over the box between them)
  const three = (d: Doc) => {
    d.addShape(box(100, { ...g, name: 'A', stack: 1 }));
    d.addShape(box(200, { ...g, name: 'B', stack: 1 }));
    d.addShape(box(90, { x2: 700, name: 'Between', stack: 2 }));
    d.addShape(box(600, { ...g, name: 'C', stack: 3 }));
  };
  const inGroup = (d: Doc) => [...d.shapes.values()].filter((s) => s.grp !== undefined).map((s) => s.name).sort();
  it('is in none here once ungrouped in PowerPoint', async () => {
    const b = await saved(three);
    expect(slideOf(b).split('<p:grpSp>')).toHaveLength(2);
    expect(inGroup(docOf(readPptx(b)))).toEqual(['A', 'B', 'C']);
    const ungroup = (x: string) => x.replace(/<p:grpSp>.*?<\/p:grpSpPr>/s, '').replace('</p:grpSp>', '');
    expect(inGroup(docOf(readPptx(edited(b, ungroup))))).toEqual([]);
    // (with one of them deleted, PowerPoint may have undone the group by itself: the others stay together)
    expect(inGroup(docOf(readPptx(edited(b, (x) => { const y = ungroup(x); return y.replace(spOf(y, 'B'), ''); }))))).toEqual(['A', 'C']);
  });
  it('keeps the thing itself, not a copy PowerPoint has behind it', async () => {
    const b = await saved(three);
    const got = docOf(readPptx(edited(b, (x) => { const c = spOf(x, 'C'); return x.replace('<p:grpSp>', `${copyOf(c, 90, 200)}<p:grpSp>`); })));
    const c = named(got, 'C');
    expect(c).toHaveLength(2);
    expect(c.filter((s) => s.grp !== undefined).map((s) => Math.round(s.y1))).toEqual([100]);
    // (the copy alone, the thing itself deleted: it takes its place)
    const moved = docOf(readPptx(edited(b, (x) => { const e = spOf(x, 'C'); return x.replace(e, copyOf(e, 90, 200)); })));
    expect(inGroup(moved)).toEqual(['A', 'B', 'C']);
  });
  it('keeps a picture itself, not a copy behind it', async () => {
    const b = await saved((d) => {
      d.addShape(box(100, { ...g, name: 'A', stack: 1 }));
      d.addShape(box(90, { x2: 700, name: 'Between', stack: 2 }));
      d.addShape({ kind: 'picture', x1: 300, y1: 100, x2: 340, y2: 130, src: PIC, name: 'Pic', ...g, stack: 3 });
    });
    const got = docOf(readPptx(edited(b, (x) => { const pic = /<p:pic>.*?<\/p:pic>/s.exec(x)![0], a = spOf(x, 'A'); return x.replace(a, copyOf(pic, 90, 200) + a); })));
    expect(named(got, 'Pic').filter((s) => s.grp !== undefined).map((s) => Math.round(s.y1))).toEqual([100]);
    expect(inGroup(got)).toEqual(['A', 'Pic']);
  });
  it('takes in a copy made inside it, and keeps the things outside the PowerPoint group', async () => {
    const b = await saved(three);
    for (const after of [true, false]) {
      const got = docOf(readPptx(edited(b, (x) => { const e = spOf(x, 'B'), c = copyOf(e, 90, 20); return x.replace(e, after ? e + c : c + e); })));
      expect(inGroup(got), String(after)).toEqual(['A', 'B', 'B', 'C']);
      expect(new Set([...got.shapes.values()].flatMap((s) => s.grp ?? [])).size).toBe(1);
    }
  });
  it('stays one of the things left when some of it is grouped with something else', async () => {
    const b = await saved((d) => { three(d); d.addShape(box(95, { x2: 710, name: 'Between 2', stack: 4 })); d.addShape(box(800, { ...g, name: 'D', stack: 5 })); });
    const got = docOf(readPptx(edited(b, (x) => {
      const grp = /<p:grpSp>.*?<\/p:grpSp>/s.exec(x)![0], other = spOf(x, 'Between'), props = '<p:nvGrpSpPr><p:cNvPr id="95" name="New"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>';
      return x.replace(other, '').replace(grp, `<p:grpSp>${props}${grp}${other}</p:grpSp>`);
    })));
    const of = (n: string) => named(got, n)[0].grp;
    expect(of('C')).toBeDefined();
    expect(of('D')).toBe(of('C'));
  });
  it('keeps the group inside it that a table, picture or structure is in', async () => {
    const path = { grp: 1, grpPath: [1, 2], grpName: 'Mine' };
    const make = (d: Doc) => {
      d.addShape(box(100, { ...path, name: 'A', stack: 1 }));
      d.addShape(box(90, { x2: 700, name: 'Between', stack: 2 }));
      d.addShape({ kind: 'picture', x1: 300, y1: 100, x2: 340, y2: 130, src: PIC, name: 'Pic', ...path, stack: 3 });
      d.addShape({ kind: 'table', x1: 400, y1: 100, x2: 500, y2: 140, name: 'Tab', table: { rows: [[{ runs: [{ text: 'a' }] }, { runs: [{ text: 'b' }] }]], cols: [50, 50], lines: 'grid' }, ...path, stack: 4 } as unknown as Omit<Shape, 'id'>);
    };
    let b = await saved(make);
    for (let k = 0; k < 2; k++) {
      const d = docOf(readPptx(b));
      for (const n of ['A', 'Pic', 'Tab']) expect(named(d, n).map((s) => s.grpPath?.length), `${n}, save ${k}`).toEqual([2]);
      expect(new Set(['A', 'Pic', 'Tab'].map((n) => named(d, n)[0].grpPath!.join())).size).toBe(1);
      b = await saved(() => {}, readPptx(b));
    }
  });
});

describe('a structure, ChemDraw object or diagram in a group with something else stacked among its things', () => {
  // (each beside the shapes A and B, with a box between A and the two others: B and it are the group in PowerPoint)
  const ethane = (d: Doc) => { const a = d.addAtom(300, 130), b = d.addAtom(330, 130); d.addBond(a.id, b.id); return [a, b]; };
  const rest = (d: Doc) => {
    d.addShape(box(100, { ...g, name: 'A', stack: 1 }));
    d.addShape(box(90, { x2: 700, name: 'Between', stack: 2 }));
    d.addShape(box(600, { ...g, name: 'B', stack: 3 }));
  };
  const structure = (d: Doc) => { rest(d); for (const a of ethane(d)) d.updateAtom(a.id, { ...g, stack: 4 } as never); };
  const diagram = (d: Doc) => {
    rest(d);
    const had = new Set(d.shapes.keys());
    putDiagram(d, POINTS, newDiagram('cycle', 'X\nY\nZ'), { x: 200, y: 200 });
    for (const s of [...d.shapes.values()]) if (!had.has(s.id)) d.updateShape(s.id, { ...g, stack: 4 });
    for (const r of [...d.arrows.values()]) d.updateArrow(r.id, { ...g, stack: 4 } as never);
  };
  const cases: [string, (d: Doc) => void, Partial<PptxOptions>, RegExp][] = [
    ['structure', structure, {}, /<p:pic>.*?<\/p:pic>/s],
    ['ChemDraw object', structure, { chemdrawObjects: true }, /<p:graphicFrame>.*?<\/p:graphicFrame>/s],
    ['diagram', diagram, {}, /<p:grpSp><p:nvGrpSpPr><p:cNvPr id="\d+" name="Diagram \d+".*?<\/p:grpSp>/s],
  ];
  const all = (d: Doc) => [...d.atoms.values(), ...d.shapes.values(), ...d.arrows.values()].filter((x) => (x as Shape).name !== 'Between');
  const groups = (d: Doc) => new Set(all(d).map((x) => x.grp));
  for (const [what, make, o, el] of cases) {
    it(`${what}: is in none once ungrouped in PowerPoint`, async () => {
      const b = await saved(make, undefined, 'blank', o), whole = docOf(readPptx(b));
      expect([...groups(whole)]).toEqual([1]);
      const got = docOf(readPptx(edited(b, (x) => { const at = x.indexOf('<p:grpSp>'), end = x.lastIndexOf('</p:grpSp>'); return x.slice(0, at) + x.slice(at, end).replace(/<p:grpSp>.*?<\/p:grpSpPr>/s, '') + x.slice(end + 10); })));
      expect(all(got)).toHaveLength(all(whole).length);
      expect([...groups(got)]).toEqual([undefined]);
    });
    it(`${what}: a copy made inside the group joins it`, async () => {
      const b = await saved(make, undefined, 'blank', o), whole = docOf(readPptx(b));
      const first = el.exec(slideOf(b))![0];
      for (const after of [true, false]) {
        const got = docOf(readPptx(edited(b, (x) => x.replace(first, () => (after ? first + copyOf(first, 90, 20) : copyOf(first, 90, 20) + first)))));
        expect(all(got).length, String(after)).toBeGreaterThan(all(whole).length);
        expect(groups(got).size, String(after)).toBe(1);
        expect([...groups(got)][0]).toBeDefined();
      }
    });
  }
});

describe('a curved arrow on a shape', () => {
  const file = () => saved((d) => {
    const a = d.addShape(box(100, { name: 'From' })), b = d.addShape(box(400, { name: 'To' }));
    d.addArrow({ tail: { x: 180, y: 130 }, head: { x: 400, y: 130 }, sweep: 60, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', from: { shape: a.id, port: 1 }, to: { shape: b.id, port: 3 }, name: 'Curve' } as unknown as Omit<Arrow, 'id'>);
  });
  const arrow = (b: Uint8Array) => { const d = docOf(readPptx(b)); return { r: [...d.arrows.values()][0], d }; };
  it('stays where it is when the shape is deleted in PowerPoint and only a copy elsewhere is left', async () => {
    const b = await file();
    expect(arrow(b).r.to?.shape).toBe(named(arrow(b).d, 'To')[0].id);
    const { r } = arrow(edited(b, (x) => { const to = spOf(x, 'To'); return x.replace(to, copyOf(to, 90, 200)); }));
    expect(r.to).toBeUndefined();
    expect([Math.round(r.head.x), Math.round(r.head.y)]).toEqual([400, 130]);
    expect(r.from).toBeDefined();
  });
  it('stays where it is when a picture is deleted and only a copy of it is left', async () => {
    const b = await saved((d) => {
      const a = d.addShape(box(100, { name: 'From' })), p = d.addShape({ kind: 'picture', x1: 400, y1: 100, x2: 440, y2: 130, src: PIC, name: 'Pic' });
      d.addArrow({ tail: { x: 180, y: 130 }, head: { x: 400, y: 115 }, sweep: 60, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', from: { shape: a.id, port: 1 }, to: { shape: p.id, port: 3 }, name: 'Curve' } as unknown as Omit<Arrow, 'id'>);
    });
    expect(arrow(b).r.to).toBeDefined();
    const { r } = arrow(edited(b, (x) => { const pic = /<p:pic>.*?<\/p:pic>/s.exec(x)![0]; return x.replace(pic, copyOf(pic, 90, 200)); }));
    expect([r.to, Math.round(r.head.y)]).toEqual([undefined, 115]);
  });
  it('stays where it is when a table is deleted and only a copy of it is left', async () => {
    const b = await saved((d) => {
      const a = d.addShape(box(100, { name: 'From' })), t = d.addShape({ kind: 'table', x1: 400, y1: 100, x2: 500, y2: 140, name: 'Tab', table: { rows: [[{ runs: [{ text: 'a' }] }, { runs: [{ text: 'b' }] }]], cols: [50, 50], lines: 'grid' } } as unknown as Omit<Shape, 'id'>);
      d.addArrow({ tail: { x: 180, y: 130 }, head: { x: 400, y: 120 }, sweep: 60, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', from: { shape: a.id, port: 1 }, to: { shape: t.id, port: 3 }, name: 'Curve' } as unknown as Omit<Arrow, 'id'>);
    });
    expect(arrow(b).r.to).toBeDefined();
    const { r } = arrow(edited(b, (x) => { const t = /<p:graphicFrame>.*?<\/p:graphicFrame>/s.exec(x)![0]; return x.replace(t, () => copyOf(t, 90, 200)); }));
    expect([r.to, Math.round(r.head.y)]).toEqual([undefined, 120]);
  });
  it('goes with the shape itself, moved, not with a copy behind it', async () => {
    const { r, d } = arrow(edited(await file(), (x) => { const to = spOf(x, 'To'); return x.replace(to, copyOf(to, 90, 200) + copyOf(to, Number(/id="(\d+)"/.exec(to)![1]), 50)); }));
    expect(Math.round(d.shapes.get(r.to!.shape)!.y1)).toBe(150);
    expect(Math.round(r.head.y)).toBe(180);
  });
});

describe('alt text', () => {
  const plus = (d: Doc) => { d.addShape({ kind: 'symbol', symbol: 'plus', x1: 100, y1: 100, x2: 110, y2: 110, alt: 'Plus charge' } as unknown as Omit<Shape, 'id'>); };
  it('taken off a ChemDraw object of a lone symbol in PowerPoint stays off', async () => {
    // (a structure's object, with the symbol's drawing in its tags: such as a ChemDraw file changed to it there)
    const el = async (make: (d: Doc) => void, o: Partial<PptxOptions> = {}) => unzipSync(await saved(make, undefined, 'blank', o));
    const files = await el((d) => { const a = d.addAtom(300, 300), b = d.addAtom(330, 300); d.addBond(a.id, b.id); }, { chemdrawObjects: true }), other = await el(plus);
    const tag = /(<p:tag name="CHEMILLUSTRATOR_CDXML" val=")([^"]*)/, tagsIn = (f: typeof files) => Object.keys(f).find((k) => k.startsWith('ppt/tags/') && tag.test(strFromU8(f[k])))!;
    const cdxml = tag.exec(strFromU8(other[tagsIn(other)]))![2], at = tagsIn(files);
    files[at] = strToU8(strFromU8(files[at]).replace(tag, (_, open: string) => open + cdxml));
    const alts = (descr: string) => [...docOf(readPptx(zipSync({ ...files, [S1]: strToU8(strFromU8(files[S1]).replace(/ descr="[^"]*"/g, descr)) }))).shapes.values()].map((s) => [s.kind, s.alt]);
    expect(strFromU8(files[S1])).toContain('<p:graphicFrame>');
    expect(alts(' descr="Plus charge"')).toEqual([['symbol', 'Plus charge']]);
    expect(alts('')).toEqual([['symbol', undefined]]);
  });
  it('of a drawing that is one shape alone is that shape\'s, in Word too', () => {
    const d = new Doc();
    d.bulk(() => plus(d));
    expect(contentsAlt(d.contents())).toBe('Plus charge');
    d.bulk(() => { d.addShape(box(200)); });
    expect(contentsAlt(d.contents())).toBeUndefined();
  });
  it('typed in Word on a drawing of one shape is the drawing\'s', async () => {
    const o = (alt?: string) => ({ kind: 'drawing', ...(alt ? { alt } : {}), contents: (() => { const d = new Doc(); d.bulk(() => plus(d)); return d.contents(); })() }) as unknown as DocObject;
    const doc = (alt?: string) => { const d = newDocument(); return { ...d, runs: [objectRun(1, d.runs[0] ?? {})], objects: { 1: o(alt) } } as DocText; };
    const deps = { picture: async () => ({ png: PNG, w: 40, h: 30, scale: 1 }) } as unknown as DocxDeps;
    const altOf = async (b: Uint8Array) => { const got = Object.values((await readDocx(b)).doc.objects)[0]; return got.kind === 'drawing' ? [got.alt, got.contents.shapes[0].alt] : got.kind; };
    const main = 'word/document.xml';
    const b = await writeDocx(doc(), deps), files = unzipSync(b);
    expect(strFromU8(files[main])).toContain('descr="Plus charge"');
    expect(await altOf(b)).toEqual([undefined, 'Plus charge']);
    expect(await altOf(zipSync({ ...files, [main]: strToU8(strFromU8(files[main]).replaceAll('descr="Plus charge"', 'descr="Typed in Word"')) }))).toEqual(['Typed in Word', undefined]);
    expect(await altOf(await writeDocx(doc('Of the drawing'), deps))).toEqual(['Of the drawing', 'Plus charge']);
  });
  it('that only a shape\'s own tag has, in a file of an earlier version, is kept', async () => {
    const files = unzipSync(await saved((d) => { d.addShape(box(100, { alt: 'A box' })); }));
    const without = (old: boolean) => zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, k === S1 ? strToU8(strFromU8(v).replace(' descr="A box"', '')) : old && k.startsWith('ppt/tags/') ? strToU8(strFromU8(v).replace(/&quot;el&quot;:\d+,/, '')) : v])));
    const alt = (b: Uint8Array) => [...docOf(readPptx(b)).shapes.values()][0].alt;
    expect(alt(without(true))).toBe('A box');
    expect(alt(without(false))).toBeUndefined();
  });
});

describe('placeholders', () => {
  const NVPR = '<p:nvPr><p:ph idx="1"/></p:nvPr>';
  it('a table in one with half a place of its own takes the layout\'s, as text does', async () => {
    const at = (xfrm: string) => {
      const cell = '<a:tc><a:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr lang="en-US"/><a:t>x</a:t></a:r></a:p></a:txBody><a:tcPr/></a:tc>';
      return (x: string) => x.replace('</p:spTree>', `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="70" name="Tab"/><p:cNvGraphicFramePr/>${NVPR}</p:nvGraphicFramePr>${xfrm}<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl><a:tblPr/><a:tblGrid><a:gridCol w="${100 * E}"/></a:tblGrid><a:tr h="${30 * E}">${cell}</a:tr></a:tbl></a:graphicData></a:graphic></p:graphicFrame></p:spTree>`);
    };
    const b = await saved((d) => { d.addShape(box(500, { y1: 400, y2: 420 })); }, undefined, 'title-content');
    const files = unzipSync(b);
    const layouts = Object.keys(files).filter((k) => /slideLayouts\/slideLayout\d+\.xml$/.test(k)).map((k) => strFromU8(files[k]));
    const rels = strFromU8(files['ppt/slides/_rels/slide1.xml.rels']), n = Number(/slideLayout(\d+)\.xml/.exec(rels)![1]);
    const layout = strFromU8(files[`ppt/slideLayouts/slideLayout${n}.xml`]);
    expect(layouts).toContain(layout);
    const ph = layout.match(/<p:sp>.*?<\/p:sp>/gs)!.find((k) => /<p:ph[^>]* idx="1"/.test(k))!;
    const [px, py] = /<a:off x="(\d+)" y="(\d+)"/.exec(ph)!.slice(1).map((v) => Number(v) / E);
    const place = (xfrm: string) => { const got = readPptx(edited(b, at(xfrm))); const s = [...docOf(got).shapes.values()].find((k) => k.kind === 'table')!; return { x: s.x1, y: s.y1, said: got.warnings.some((w) => /place|size/i.test(w)) }; };
    for (const xfrm of ['', '<p:xfrm/>', `<p:xfrm><a:off x="${7 * E}" y="${9 * E}"/></p:xfrm>`]) {
      const got = place(xfrm);
      expect([got.x, got.y, got.said], xfrm).toEqual([expect.closeTo(px, 1), expect.closeTo(py, 1), false]);
    }
    const own = place(`<p:xfrm><a:off x="${7 * E}" y="${9 * E}"/><a:ext cx="${100 * E}" cy="${30 * E}"/></p:xfrm>`);
    expect([own.x, own.y]).toEqual([expect.closeTo(7, 1), expect.closeTo(9, 1)]);
  });
  it('one that grows with its text still does after it is made narrower here', async () => {
    const title = (d: Doc) => { d.addCaption({ x: 60, y: 60, runs: [{ text: 'A title of several words that goes on for a while' }], justify: 'left', ph: 'title', wrap: 600, boxH: 60 } as Parameters<Doc['addCaption']>[0]); };
    const files = unzipSync(await saved(title, undefined, 'title-only'));
    // (as PowerPoint has it after Resize shape to fit text: no tag of ours, and a frame of its own)
    const x = strFromU8(files[S1]).replace(/<p:custDataLst>.*?<\/p:custDataLst>/gs, '').replace(/<a:(?:noAutofit|normAutofit[^>]*)\/>/, '<a:spAutoFit/>');
    expect(x).toContain('<a:spAutoFit/>');
    const got = readPptx(zipSync({ ...files, [S1]: strToU8(x) }));
    const height = (b: Uint8Array) => Number(/<a:ext cx="\d+" cy="(\d+)"/.exec(slideOf(b).slice(slideOf(b).indexOf('type="title"')))![1]) / E;
    const narrow = await saved((d) => { const c = [...d.captions.values()][0]; d.updateCaption(c.id, { wrap: c.wrap! / 3 }); }, got, 'title-only');
    expect(slideOf(narrow)).toContain('<a:spAutoFit/>');
    expect(slideOf(narrow)).not.toContain('<a:noAutofit/>');
    expect(height(narrow)).toBeGreaterThan(100);
  });
});
