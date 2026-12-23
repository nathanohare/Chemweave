// @vitest-environment jsdom
//
// Ink made in Word, PowerPoint and Excel (InkML in a part of the file): shown as ink here, and saved
// as the file had it while its lines are as they were; changed ones are saved as lines.
// The files are made here, with ink added as [MS-ODRAWXML] 2.1.4 and 2.2.2 and the W3C's InkML
// (Recommendation, 20 September 2011) describe it.

import { describe, it, expect, vi } from 'vitest';
import { strToU8, strFromU8, unzipSync, zipSync } from 'fflate';
import { Doc } from '../src/model';
import { Deck } from '../src/deck/deck';
import { inkLine, isPenInk } from '../src/design/ink';
import { newDocument, type DocText } from '../src/document/document';
import { DocLayouter } from '../src/document/doc-layout';
import { restacked, stackOrder } from '../src/document/arrange';
import { inkObjectLine, isInkObject, moveInk, recolorInk, removeInk, type InkObject } from '../src/document/ink-objects';
import { readDocx, writeDocx } from '../src/io/docx';
import { readPptx } from '../src/io/pptx-read';
import { writePptx } from '../src/io/pptx-write';
import { readXlsx, writeXlsx } from '../src/io/xlsx';
import { PackageReader } from '../src/io/ooxml';
import { readInkml, readOfficeInk, traceValues } from '../src/io/inkml';
import { isSheetInk, recolorSheetInk, sheetInkLine, type SheetInk } from '../src/sheet/sheet-ink';
import { DEFAULT_COL_W, DEFAULT_ROW_H } from '../src/sheet/layout';
import { Workbook } from '../src/sheet/workbook';
import * as rt from '../src/richtext';

const INK_NS = 'http://www.w3.org/2003/InkML', EMU = 12700;
/** Two lines, a red pen's and a yellow highlighter's, in thousandths of a centimeter with the pen's pressure. */
const INK = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<inkml:ink xmlns:inkml="${INK_NS}"><inkml:definitions>
<inkml:context xml:id="ctx0"><inkml:inkSource xml:id="src0"><inkml:traceFormat><inkml:channel name="X" type="integer" units="cm"/><inkml:channel name="Y" type="integer" units="cm"/><inkml:channel name="F" type="integer" max="32767" units="dev"/></inkml:traceFormat>
<inkml:channelProperties><inkml:channelProperty channel="X" name="resolution" value="1000" units="1/cm"/><inkml:channelProperty channel="Y" name="resolution" value="1000" units="1/cm"/><inkml:channelProperty channel="F" name="resolution" value="0" units="1/dev"/></inkml:channelProperties></inkml:inkSource></inkml:context>
<inkml:brush xml:id="br0"><inkml:brushProperty name="width" value="0.1" units="cm"/><inkml:brushProperty name="height" value="0.1" units="cm"/><inkml:brushProperty name="color" value="#E71224"/></inkml:brush>
<inkml:brush xml:id="br1"><inkml:brushProperty name="width" value="0.4" units="cm"/><inkml:brushProperty name="height" value="0.8" units="cm"/><inkml:brushProperty name="color" value="#FFFC00"/><inkml:brushProperty name="tip" value="rectangle"/><inkml:brushProperty name="rasterOp" value="maskPen"/></inkml:brush>
</inkml:definitions>
<inkml:trace contextRef="#ctx0" brushRef="#br0">1000 2000 9000,'1000'0'100,0 1000 0</inkml:trace>
<inkml:traceGroup><inkml:trace contextRef="#ctx0" brushRef="#br1">2000 4000 9000,'1000'0'0</inkml:trace></inkml:traceGroup></inkml:ink>`;
/** Its lines from their corner, in points: 1000 units to the centimeter. */
const CM = 72 / 2.54;
const LINES = [[[0, 0], [CM, 0], [CM, CM]], [[CM, 2 * CM], [CM * 2, 2 * CM]]];
const SIZE = Math.round(2 * CM * EMU);
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/customXml';
const MC = 'xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"';
/** One line, the red pen's, and the same line pressed differently. */
const ONE = INK.replace(/<inkml:traceGroup>.*<\/inkml:traceGroup>/, ''), PRESSED = ONE.replaceAll('9000', '4000');
const root = (xml: string) => new DOMParser().parseFromString(xml, 'application/xml').documentElement;

type Files = Record<string, Uint8Array>;
const text = (f: Files, name: string) => strFromU8(f[name]);
/** A file with an ink part added, related from `from`, and `put` making the change to that part that shows it. */
function withInk(bytes: Uint8Array, from: string, part: string, put: (xml: string) => string, ink = INK): Uint8Array {
  const f = unzipSync(bytes), rels = from.replace(/([^/]+)$/, '_rels/$1.rels');
  f[part] = strToU8(ink);
  f[from] = strToU8(put(text(f, from)));
  const rel = `<Relationship Id="rIdInk" Type="${REL}" Target="/${part}"/></Relationships>`;
  f[rels] = strToU8(f[rels] ? text(f, rels).replace('</Relationships>', rel) : `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rel}`);
  f['[Content_Types].xml'] = strToU8(text(f, '[Content_Types].xml').replace('</Types>', `<Override PartName="/${part}" ContentType="application/inkml+xml"/></Types>`));
  return zipSync(f);
}
/** The ink parts of a saved file, each with what says so: its content type and a relationship. */
function inkParts(bytes: Uint8Array): string[] {
  const f = unzipSync(bytes), names = Object.keys(f).filter((n) => /\/ink\/ink\d+\.xml$/.test(n));
  for (const n of names) {
    expect(text(f, '[Content_Types].xml')).toContain(`<Override PartName="/${n}" ContentType="application/inkml+xml"/>`);
    expect(Object.keys(f).some((r) => r.endsWith('.rels') && text(f, r).includes(REL) && text(f, r).includes(n.slice(n.indexOf('ink/'))))).toBe(true);
  }
  return names.map((n) => text(f, n));
}
/** Every XML part can be read, and no drawing has two things with one id. */
function sound(bytes: Uint8Array, part: string): void {
  const f = unzipSync(bytes);
  for (const n of Object.keys(f)) if (/\.(xml|rels)$/.test(n)) expect([n, root(text(f, n)).getElementsByTagName('parsererror').length]).toEqual([n, 0]);
  const ids = [...root(text(f, part)).getElementsByTagNameNS('*', part.startsWith('word') ? 'docPr' : 'cNvPr')].map((e) => e.getAttribute('id'));
  expect(new Set(ids).size).toBe(ids.length);
}
/** Whether any part of a saved file, however it is named, still holds this text. */
const holds = (bytes: Uint8Array, what: string) => Object.entries(unzipSync(bytes)).filter(([, b]) => strFromU8(b).includes(what)).map(([n]) => n);
const traces = (xml: string) => [...root(xml).getElementsByTagNameNS(INK_NS, 'trace')].map((t) => t.textContent);
const near = (got: { x: number; y: number }[], want: number[][], x = 0, y = 0) => {
  expect(got.length).toBe(want.length);
  got.forEach((p, i) => { expect(Math.abs(p.x - want[i][0] - x)).toBeLessThan(0.15); expect(Math.abs(p.y - want[i][1] - y)).toBeLessThan(0.15); });
};

describe('InkML', () => {
  it('reads explicit values, differences and differences of differences, each going on until the next mark (InkML 3.2.1)', () => {
    expect(traceValues('1125 18432,\'23\'43,"7"-8,3-5,7 -3,6 2,6 8,3 6', 2)).toEqual([
      // (the Recommendation's own example, its button channels left out)
      [1125, 18432], [1148, 18475], [1178, 18510], [1211, 18540], [1251, 18567], [1297, 18596], [1349, 18633], [1404, 18676],
    ]);
    expect(traceValues('10 20, * 21, \'5 !*, * *', 2)).toEqual([[10, 20], [10, 21], [15, 21], [20, 21]]);
    expect(traceValues('.5 -1.5,#1F -#a', 2)).toEqual([[0.5, -1.5], [31, -10]]);
  });

  it('reads each line in its pen: color, thickness and a highlighter\'s transparency', () => {
    const got = readInkml(root(INK));
    expect(got.map((s) => [s.look.color, Math.round(s.look.width * 100) / 100, s.look.transparency, s.highlighter])).toEqual([['#e71224', 2.83, 0, false], ['#fffc00', 22.68, 0.5, true]]);
  });

  it.each([
    ['nothing', ''], ['another kind of part', '<a/>'], ['no lines', `<ink xmlns="${INK_NS}"/>`], ['a line of words', `<ink xmlns="${INK_NS}"><trace>far away</trace></ink>`],
    ['places past any number', `<ink xmlns="${INK_NS}"><trace>${'9'.repeat(400)} 1, 2 2</trace></ink>`],
    ['no place across', INK.replace(/name="X"/, 'name="Z"')],
  ])('is no ink with %s', (_n, xml) => {
    expect(readOfficeInk(xml ? root(xml) : null, xml, { w: 10, h: 10 })).toBe(null);
  });

  it('is not ink with any one line damaged, too many of them, or one far off any page: no line is lost in silence', () => {
    const ink = (inside: string) => `<ink xmlns="${INK_NS}">${inside}</ink>`, one = '<trace>1 1, 5 5</trace>';
    const got = (inside: string) => readInkml(root(ink(inside))).length;
    expect(got(one + one)).toBe(2);
    expect(got(`${one}<trace/><trace type="penUp">3 3</trace>`)).toBe(1);
    expect(got(`${one}<trace>1 1; 5 5</trace>`)).toBe(0);
    expect(got(`${one}<trace>1 1, 1e60 5</trace>`)).toBe(0);
    expect(got(one.repeat(10_001))).toBe(0);
    expect(traceValues('1e3 2.5E-1', 2)).toEqual([[1000, 0.25]]);
  });

  it('is read in one go, however many its lines and pens\' settings', () => {
    const many = `<ink xmlns="${INK_NS}"><definitions>${'<context/>'.repeat(5000)}</definitions>${'<trace>1 1, 5 5</trace>'.repeat(9000)}</ink>`, el = root(many), t0 = performance.now();
    expect(readInkml(el).length).toBe(9000);
    expect(performance.now() - t0).toBeLessThan(4000);
  });

  it('is turned and flipped with its box', () => {
    const at = (box: object) => {
      const p = readOfficeInk(root(INK), INK, { w: 2 * CM, h: 2 * CM, ...box })!.pieces[0];
      return inkLine({ kind: 'geo', geo: p.geo, x1: p.x, y1: p.y, x2: p.x + p.w, y2: p.y + p.h })!.pts;
    };
    near(at({}), LINES[0]);
    near(at({ flipH: true }), LINES[0].map(([x, y]) => [2 * CM - x, y]));
    near(at({ rot: 90 }), LINES[0].map(([x, y]) => [2 * CM - y, x]));
  });
});

describe('InkML other programs may write', () => {
  const strokes = (ink: string) => readInkml(root(ink));
  it('takes the brush of its context where the line names none', () => {
    const by = (ctx: string) => strokes(ONE.replace(' brushRef="#br0"', '').replace('<inkml:context xml:id="ctx0">', `<inkml:context xml:id="ctx0"${ctx}`));
    expect(by(' brushRef="#br0">')[0].look.color).toBe('#e71224');
    expect(by('><inkml:brush><inkml:brushProperty name="color" value="#00AA00"/></inkml:brush>')[0].look.color).toBe('#00aa00');
  });
  it('leaves out a line in a group among the definitions', () => {
    expect(strokes(ONE.replace('</inkml:definitions>', '<inkml:traceGroup><inkml:trace>1 1,2 2</inkml:trace></inkml:traceGroup></inkml:definitions>')).length).toBe(1);
  });
  it('gives a pen whose width is in no unit of length the usual width', () => {
    const usual = strokes(ONE.replaceAll(/<inkml:brushProperty name="(width|height)"[^>]*>/g, ''))[0].look.width;
    expect(strokes(ONE.replaceAll('value="0.1" units="cm"', 'value="4" units="dev"'))[0].look.width).toBe(usual);
  });
  it('can\'t be read where a point has no Y', () => {
    expect(strokes(ONE.replace(/1000 2000 9000,.*?</, '1000 2000 9000,1500<'))).toEqual([]);
    expect(strokes(ONE.replace(/1000 2000 9000,.*?</, '1000 2000,1500 2000<')).length).toBe(1);
  });
  it('turned by no number is not turned, and by many times round is by what is left', () => {
    const at = (rot: number) => readOfficeInk(root(INK), INK, { w: 60, h: 60, rot })!;
    expect(at(Infinity).pieces.every((p) => Number.isFinite(p.x) && Number.isFinite(p.w))).toBe(true);
    expect(at(Infinity).box.rot).toBeUndefined();
    expect(at(360 * 4 + 90).box.rot).toBe(90);
  });
  it('with thousands of contexts naming one big source is read quickly', () => {
    const many = ONE.replace('</inkml:channelProperties>', `${'<inkml:channelProperty channel="F" name="x" value="1"/>'.repeat(4000)}</inkml:channelProperties>`)
      .replace('</inkml:definitions>', `${Array.from({ length: 4000 }, (_, i) => `<inkml:context xml:id="c${i}" inkSourceRef="#src0"/>`).join('')}</inkml:definitions>`)
      .replace('</inkml:ink>', `${Array.from({ length: 4000 }, (_, i) => `<inkml:trace contextRef="#c${i}">1 1 1</inkml:trace>`).join('')}</inkml:ink>`);
    const el = root(many), t0 = performance.now();
    expect(readInkml(el).length).toBe(4001);
    expect(performance.now() - t0).toBeLessThan(5000);
  }, 20_000);
});

describe('ink made in Word', () => {
  const picture = { picture: async () => ({ png: new Uint8Array(), w: 1, h: 1 }) };
  /** `put` places the ink's run in the text; `more` are other files' contents. */
  const file = async (ink = INK, box = 'anchor', put = (x: string, run: string) => x.replace('</w:p>', `${run}</w:p>`), t: Partial<DocText> = {}, part = 'word/document.xml') => {
    const place = box === 'anchor'
      ? '<wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="251659264" behindDoc="0" locked="0" layoutInCell="1" allowOverlap="1"><wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="page"><wp:posOffset>1270000</wp:posOffset></wp:positionH><wp:positionV relativeFrom="page"><wp:posOffset>2540000</wp:posOffset></wp:positionV>'
      : '<wp:inline distT="0" distB="0" distL="0" distR="0">';
    const run = `<w:r><mc:AlternateContent><mc:Choice xmlns:wpi="http://schemas.microsoft.com/office/word/2010/wordprocessingInk" Requires="wpi"><w:drawing>${place}<wp:extent cx="${SIZE}" cy="${SIZE}"/>${box === 'anchor' ? '<wp:wrapNone/>' : ''}<wp:docPr id="901" name="Ink 1"/><wp:cNvGraphicFramePr/>`
      + `<a:graphic><a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingInk"><w14:contentPart bwMode="auto" r:id="rIdInk"><w14:nvContentPartPr><w14:cNvContentPartPr/></w14:nvContentPartPr><w14:xfrm><a:off x="0" y="0"/><a:ext cx="${SIZE}" cy="${SIZE}"/></w14:xfrm></w14:contentPart></a:graphicData></a:graphic></wp:${box}></w:drawing></mc:Choice><mc:Fallback/></mc:AlternateContent></w:r>`;
    const bytes = await writeDocx({ ...newDocument(), runs: [{ text: 'Some text', size: 12 }], ...t } as DocText, picture);
    return withInk(bytes, part, 'word/ink/ink1.xml', (x) => put(x, run), ink);
  };
  const inks = (t: DocText) => Object.entries(t.objects).filter(([, o]) => isInkObject(o)).map(([id, o]) => ({ id: Number(id), o: o as InkObject }));
  const shown = (t: DocText) => inks(t).map(({ o }) => inkObjectLine(o, { x: o.float.x, y: o.float.y, w: o.w, h: o.h! }).pts);

  it('is ink here, where it was on the page, and is saved as the file had it', async () => {
    const { doc } = await readDocx(await file());
    expect(shown(doc).length).toBe(2);
    shown(doc).forEach((p, i) => near(p, LINES[i], 100, 200));
    const saved = await writeDocx(doc, picture);
    sound(saved, 'word/document.xml');
    expect(inkParts(saved).map(traces)).toEqual([traces(INK)]);
    const again = (await readDocx(saved)).doc;
    shown(again).forEach((p, i) => near(p, LINES[i], 100, 200));
    expect(inkParts(await writeDocx(again, picture)).length).toBe(1);
  });

  it('gives each of its lines a name of a sensible length', async () => {
    const { doc } = await readDocx(await file(INK, 'anchor', (x, run) => x.replace('</w:p>', `${run.replace('name="Ink 1"', `name="${'q'.repeat(50_000)}"`)}</w:p>`)));
    expect(inks(doc).map(({ o }) => o.float.name?.length)).toEqual([1000, 1000]);
  });

  it('moved as a whole is still that ink; recolored or with a line erased, it is saved as lines', async () => {
    const { doc } = await readDocx(await file());
    const moved = { ...doc, objects: Object.fromEntries(Object.entries(doc.objects).map(([id, o]) => [id, isInkObject(o) ? { ...o, float: { ...o.float, x: o.float.x + 30 } } : o])) } as DocText;
    const saved = await writeDocx(moved, picture);
    expect(inkParts(saved).length).toBe(1);
    shown((await readDocx(saved)).doc).forEach((p, i) => near(p, LINES[i], 130, 200));
    const [a, b] = inks(doc);
    const red = await writeDocx(recolorInk(doc, [b.id], { color: '#1e5bd8' }), picture);
    expect(inkParts(red).length).toBe(0);
    expect(inks((await readDocx(red)).doc).map(({ o }) => o.fill)).toEqual(['#e71224', '#1e5bd8']);
    const one = await writeDocx(removeInk({ t: doc, anchor: 0, focus: 0 }, [a.id]).t, picture);
    expect(inkParts(one).length).toBe(0);
    expect(inks((await readDocx(one)).doc).length).toBe(1);
  });

  it('of one line is saved as the file had it, with its alt text', async () => {
    const bytes = await file(ONE, 'anchor', (x, run) => x.replace('</w:p>', `${run.replace('name="Ink 1"', 'name="Ink 1" descr="A &amp; B" title="Mark"')}</w:p>`));
    const { doc } = await readDocx(bytes);
    expect(inks(doc).length).toBe(1);
    const saved = await writeDocx(doc, picture);
    expect(inkParts(saved).map(traces)).toEqual([traces(ONE)]);
    expect(text(unzipSync(saved), 'word/document.xml')).toMatch(/<wp:docPr id="\d+" name="Ink \d+" descr="A &amp; B" title="Mark"\/>/);
  });

  it('moved over other paragraphs, or with text typed between its lines, is still that ink', async () => {
    const { doc } = await readDocx(await file(INK, 'anchor', undefined, { runs: [{ text: Array.from({ length: 30 }, (_, i) => `Line ${i}`).join('\n'), size: 12 }] } as Partial<DocText>));
    const lay = (t: DocText) => new DocLayouter({ measure: (x: string, size: number) => x.length * size * 0.5, drawingSize: () => ({ w: 200, h: 100 }) }).layout(t);
    const moved = moveInk({ t: doc, anchor: 0, focus: 0 }, lay(doc), inks(doc).map(({ id }) => id), 20, 100).t;
    const paras = rt.plainText(moved.runs).split('\n').filter((l) => l.includes('\uFFFC')).length;
    // (in one place in the text, though its lines are beside different paragraphs)
    expect(paras).toBe(1);
    const at = moved.runs.findIndex((r) => r.obj !== undefined) + 1;
    expect(inkParts(await writeDocx({ ...moved, runs: [...moved.runs.slice(0, at), { text: 'typed', size: 12 }, ...moved.runs.slice(at)] } as DocText, picture)).length).toBe(1);
    const saved = await writeDocx(moved, picture);
    expect(inkParts(saved).length).toBe(1);
    shown((await readDocx(saved)).doc).forEach((p, i) => near(p, LINES[i], 120, 300));
    // (one line of it moved alone is not)
    expect(inkParts(await writeDocx(moveInk({ t: doc, anchor: 0, focus: 0 }, lay(doc), [inks(doc)[1].id], 20, 100).t, picture)).length).toBe(0);
  });

  it('erased is nowhere in the file saved, nor in one saved again, though an older save kept it', async () => {
    const f = unzipSync(await file(INK, 'anchor', undefined, undefined));
    // (as a file saved before had it: the ink among the custom XML)
    f['customXml/item7.xml'] = f['word/ink/ink1.xml'];
    f['customXml/item8.xml'] = strToU8('<mine xmlns="urn:example">kept</mine>');
    const { doc } = await readDocx(zipSync(f)), mark = '2000 9000';
    const whole = await writeDocx(doc, picture);
    expect(holds(whole, mark)).toEqual(['word/ink/ink1.xml']);
    const gone = await writeDocx(removeInk({ t: (await readDocx(whole)).doc, anchor: 0, focus: 0 }, inks((await readDocx(whole)).doc).map(({ id }) => id)).t, picture);
    expect(holds(gone, mark)).toEqual([]);
    expect(holds(gone, INK_NS)).toEqual([]);
    expect(holds(gone, 'urn:example').length).toBe(1);
  });

  it('with its lines in paragraphs of their own, which may be on other pages, is saved as lines there', async () => {
    const { doc } = await readDocx(await file()), [a, b] = inks(doc);
    const runs = doc.runs.filter((r) => r.obj === undefined), of = (id: number) => doc.runs.find((r) => r.obj === id)!;
    const apart = { ...doc, runs: [of(a.id), ...runs, { text: '\n', size: 12 }, of(b.id), { text: 'Next page', size: 12 }], paras: [{}, { pageBreakBefore: true }] } as unknown as DocText;
    const saved = await writeDocx(apart, picture);
    expect(inkParts(saved).length).toBe(0);
    const again = (await readDocx(saved)).doc, text = rt.plainText(again.runs);
    expect(text.slice(text.indexOf('\n')).includes('\uFFFC')).toBe(true);
  });

  it('with one line brought in front of the other keeps that order', async () => {
    const { doc } = await readDocx(await file()), [a, b] = inks(doc);
    const saved = await writeDocx(restacked(doc, a.id, 'front'), picture);
    expect(inkParts(saved).length).toBe(0);
    const again = (await readDocx(saved)).doc, color = new Map(inks(again).map(({ id, o }) => [id, o.fill]));
    expect(stackOrder(again).map((id) => color.get(id))).toEqual([b.o.fill, a.o.fill]);
  });

  it('one hundredth more or less see-through is saved so', async () => {
    const { doc } = await readDocx(await file()), [, b] = inks(doc);
    const saved = await writeDocx(recolorInk(doc, [b.id], { transparency: b.o.clear! + 0.01 }), picture);
    expect(inks((await readDocx(saved)).doc)[1].o.clear).toBeCloseTo(b.o.clear! + 0.01, 5);
  });

  it('shown many times over in a small file does not make a huge one', async () => {
    const big = ONE.replace('</inkml:ink>', `<inkml:annotation>${'x'.repeat(1_000_000)}</inkml:annotation></inkml:ink>`);
    const { doc } = await readDocx(await file(big, 'anchor', (x, run) => x.replace('</w:p>', `${run.repeat(60)}</w:p>`)));
    expect(inks(doc).length).toBe(60);
    const saved = await writeDocx(doc, picture), parts = inkParts(saved);
    expect(parts.length).toBeLessThan(8);
    expect(text(unzipSync(saved), 'word/document.xml').match(/<w14:contentPart/g)!.length).toBe(60);
    expect(inks((await readDocx(saved)).doc).length).toBe(60);
  }, 20_000);

  it('that can\'t be read is tried once, however many places show it under however many names', async () => {
    const f = unzipSync(await file('<ink', 'anchor', (x, run) => x.replace('</w:p>', `${Array.from({ length: 20 }, (_, i) => run.replace('rIdInk', `rIdInk${i}`)).join('')}</w:p>`)));
    const name = (i: number) => `/word/ink/${[...'ink1'].map((c, k) => ((i >> k) & 1 ? c.toUpperCase() : c)).join('')}.xml`;
    f['word/_rels/document.xml.rels'] = strToU8(text(f, 'word/_rels/document.xml.rels').replace('</Relationships>', `${Array.from({ length: 20 }, (_, i) => `<Relationship Id="rIdInk${i}" Type="${REL}" Target="${name(i)}"/>`).join('')}</Relationships>`));
    const xml = vi.spyOn(PackageReader.prototype, 'text');
    await readDocx(zipSync(f));
    expect(xml.mock.calls.filter(([p]) => /ink1\.xml$/i.test(p)).length).toBeLessThan(6);
    xml.mockRestore();
  });

  it('in a table\'s cell, or inside a text box, leaves what is round it as it was', async () => {
    const cell = await readDocx(await file(INK, 'anchor', (x, run) => x.replace('<w:sectPr', `<w:tbl><w:tblPr/><w:tblGrid><w:gridCol w:w="3000"/></w:tblGrid><w:tr><w:tc><w:p><w:r><w:t>In</w:t></w:r>${run.replace('<mc:Fallback/>', '<mc:Fallback><w:t>its picture</w:t></mc:Fallback>')}</w:p></w:tc></w:tr></w:tbl><w:p/><w:sectPr`)));
    const table = Object.values(cell.doc.objects).find((o) => o.kind === 'table')!;
    expect(JSON.stringify(table)).toContain('its picture');
    const boxed = await readDocx(await file(INK, 'anchor', (x, run) => x.replace('</w:p>', `<w:r><mc:AlternateContent><mc:Choice Requires="wps"><w:drawing><wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="5" behindDoc="0" locked="0" layoutInCell="1" allowOverlap="1"><wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="page"><wp:posOffset>0</wp:posOffset></wp:positionH><wp:positionV relativeFrom="page"><wp:posOffset>0</wp:posOffset></wp:positionV><wp:extent cx="2540000" cy="2540000"/><wp:wrapNone/><wp:docPr id="902" name="Text Box 1"/><a:graphic><a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"><wps:wsp><wps:cNvSpPr txBox="1"/><wps:spPr><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></wps:spPr><wps:txbx><w:txbxContent><w:p><w:r><w:t>Words in the box</w:t></w:r>${run}</w:p></w:txbxContent></wps:txbx><wps:bodyPr/></wps:wsp></a:graphicData></a:graphic></wp:anchor></w:drawing></mc:Choice><mc:Fallback/></mc:AlternateContent></w:r></w:p>`)));
    expect(JSON.stringify(Object.values(boxed.doc.objects))).toContain('Words in the box');
  });

  it('keeps its place in the stack, between what is behind it and in front', async () => {
    // (two inks in the text's order, the first one in front)
    const f = await file(INK, 'anchor', (x, run) => x.replace('</w:p>', `${run.replace('251659264', '900')}${run.replace('251659264', '100').replace('id="901"', 'id="903"')}</w:p>`));
    const { doc } = await readDocx(f), ids = inks(doc).map(({ id }) => id);
    expect(stackOrder(doc)).toEqual([ids[2], ids[3], ids[0], ids[1]]);
    const saved = await writeDocx(doc, picture);
    expect(inkParts(saved).length).toBe(2);
    const again = (await readDocx(saved)).doc, now = inks(again).map(({ id }) => id);
    expect(stackOrder(again)).toEqual([now[2], now[3], now[0], now[1]]);
  });

  it('in a header is ink there, and saved as the file had it', async () => {
    const t = { hf: { ...newDocument().hf, bodies: { header: { runs: [{ text: 'Example Lab', size: 12 }] } } } } as unknown as Partial<DocText>;
    const { doc } = await readDocx(await file(INK, 'anchor', undefined, t, 'word/header1.xml'));
    expect(inks(doc).length).toBe(2);
    const saved = await writeDocx(doc, picture);
    expect(inkParts(saved).length).toBe(1);
  });

  it('copied, or beside another drawn just alike, is each saved as its own', async () => {
    const f = unzipSync(await file(ONE, 'anchor', (x, run) => x.replace('</w:p>', `${run}${run.replace('rIdInk', 'rIdInk2').replace('id="901"', 'id="904"')}</w:p>`)));
    f['word/ink/ink2.xml'] = strToU8(PRESSED);
    f['word/_rels/document.xml.rels'] = strToU8(text(f, 'word/_rels/document.xml.rels').replace('</Relationships>', `<Relationship Id="rIdInk2" Type="${REL}" Target="/word/ink/ink2.xml"/></Relationships>`));
    const { doc } = await readDocx(zipSync(f));
    expect(inkParts(await writeDocx(doc, picture)).map(traces)).toEqual([traces(ONE), traces(PRESSED)]);
    const [a] = inks(doc), copy = { ...doc, runs: [...doc.runs, { text: '\uFFFC', size: 12, obj: 9999 }], objects: { ...doc.objects, 9999: { ...a.o, float: { ...a.o.float, x: a.o.float.x + 50 } } } } as DocText;
    expect(inkParts(await writeDocx(copy, picture)).map(traces)).toEqual([traces(ONE), traces(PRESSED), traces(ONE)]);
  });

  it('shown thousands of times over is read up to a limit, and saved, quickly', async () => {
    const dot = ONE.replace(/1000 2000 9000,.*?</, '5 5 5<');
    const f = await file(dot, 'anchor', (x, run) => x.replace('</w:p>', `${run.repeat(1500)}</w:p>`)), t0 = performance.now();
    const { doc } = await readDocx(f);
    expect(inks(doc).length).toBe(1500);
    expect(inkParts(await writeDocx(doc, picture)).length).toBe(1500);
    expect(performance.now() - t0).toBeLessThan(15_000);
  }, 30_000);

  it('damaged, or in line with the text, is left to its picture, and the text is kept', async () => {
    for (const bytes of [await file('<ink'), await file(`<ink xmlns="${INK_NS}"/>`), await file(INK, 'inline')]) {
      const { doc } = await readDocx(bytes);
      expect(inks(doc).length).toBe(0);
      expect(rt.plainText(doc.runs)).toContain('Some text');
    }
  });
});

describe('ink made in PowerPoint', () => {
  const deckOf = (docs: Doc[]) => {
    const d = new Deck(new Doc());
    d.load(docs.map((x) => d.makeSlide('blank', x.contents())), d.size, d.master);
    return writePptx({ size: d.size, master: d.master, slides: d.slides.map((x, i) => ({ layout: x.layout, doc: d.docOf(i), notes: x.notes })) } as never, { async picture() { return null; } } as never, () => 0);
  };
  const file = async (ink = INK) => withInk(await deckOf([new Doc()]), 'ppt/slides/slide1.xml', 'ppt/ink/ink1.xml', (x) => x.replace('</p:spTree>',
    `<mc:AlternateContent ${MC}><mc:Choice xmlns:p14="http://schemas.microsoft.com/office/powerpoint/2010/main" Requires="p14"><p:contentPart p14:bwMode="auto" r:id="rIdInk"><p14:nvContentPartPr><p14:cNvPr id="77" name="Ink 76"/><p14:cNvContentPartPr/><p14:nvPr/></p14:nvContentPartPr>`
    + `<p14:xfrm><a:off x="1270000" y="2540000"/><a:ext cx="${SIZE}" cy="${SIZE}"/></p14:xfrm></p:contentPart></mc:Choice><mc:Fallback><p:sp><p:nvSpPr><p:cNvPr id="77" name="Plain"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="127000" cy="127000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val="FF0000"/></a:solidFill></p:spPr></p:sp></mc:Fallback></mc:AlternateContent></p:spTree>`), ink);
  const open = (bytes: Uint8Array) => { const d = new Doc(); d.restoreContents(readPptx(bytes).slides[0].contents); return d; };
  const inks = (d: Doc) => [...d.shapes.values()].filter(isPenInk);

  it('is ink here, where it was on the slide, and is saved as the file had it', async () => {
    const d = open(await file());
    expect(d.shapes.size).toBe(2);
    expect(inks(d).map((s) => s.name)).toEqual(['Ink', 'Highlighter ink']);
    inks(d).forEach((s, i) => near(inkLine(s)!.pts, LINES[i], 100, 200));
    const saved = await deckOf([d]);
    sound(saved, 'ppt/slides/slide1.xml');
    expect(inkParts(saved).map(traces)).toEqual([traces(INK)]);
    inks(open(saved)).forEach((s, i) => near(inkLine(s)!.pts, LINES[i], 100, 200));
    expect(inks(open(saved)).length).toBe(2);
  });

  it('of one line is ink by its own name, and is saved as the file had it', async () => {
    const d = open(await file(ONE));
    expect(inks(d).map((s) => s.name)).toEqual(['Ink']);
    expect(inkParts(await deckOf([d])).map(traces)).toEqual([traces(ONE)]);
  });

  it('in a group that something is stacked among stays in it, and stays ink', async () => {
    const d = open(await file()), box = { kind: 'geo', geo: 'rect', x1: 90, y1: 190, x2: 300, y2: 270, filled: true } as const;
    d.bulk(() => {
      d.addShape({ ...box, name: 'Between' });
      const top = d.addShape({ ...box, x2: 200 });
      for (const s of [...inks(d), top]) d.updateShape(s.id, { grp: 1, grpName: 'Mine' });
    });
    const saved = await deckOf([d]);
    expect(text(unzipSync(saved), 'ppt/slides/slide1.xml')).not.toContain('<p:grpSp>');
    expect(inkParts(saved).map(traces)).toEqual([traces(INK)]);
    expect([...open(saved).shapes.values()].map((s) => [s.name === 'Between', s.grpName])).toEqual(expect.arrayContaining([[true, undefined], [false, 'Mine'], [false, 'Mine'], [false, 'Mine']]));
    expect(open(saved).shapes.size).toBe(4);
  });

  it('stays ink where a group put together round it goes under one of its lines only', async () => {
    // (the group's first thing is under the second line and clear of the first: the two are one thing all the same)
    const d = open(await file()), box = { kind: 'geo', geo: 'rect', y1: 240, y2: 300, filled: true, grp: 1 } as const;
    d.bulk(() => {
      const under = d.addShape({ ...box, x1: 120, x2: 180 }), far = d.addShape({ ...box, x1: 500, x2: 560 });
      [under, ...inks(d), far].forEach((s, i) => d.updateShape(s.id, { stack: i + 1 }));
    });
    expect(inkParts(await deckOf([d])).map(traces)).toEqual([traces(INK)]);
  });

  /** The slide with its ink played by an animation, aimed at `spid`; `put` changes the slide. */
  const played = async (ink: string, spid = '77', put = (x: string) => x) => {
    const f = unzipSync(await file(ink)), slide = 'ppt/slides/slide1.xml';
    f[slide] = strToU8(put(text(f, slide).replace(/(<\/p:clrMapOvr>|<\/p:cSld>)(?![\s\S]*<\/p:clrMapOvr>)/, `$1<p:timing><p:tnLst><p:par><p:cTn id="1" dur="indefinite" restart="never" nodeType="tmRoot"><p:childTnLst><p:seq><p:cTn id="2" dur="indefinite" nodeType="mainSeq"><p:childTnLst><p:par><p:cTn id="3" fill="hold"><p:childTnLst><p:par><p:cTn id="4" fill="hold"><p:childTnLst><p:par><p:cTn id="5" presetID="1" presetClass="entr" presetSubtype="0" fill="hold" nodeType="clickEffect"><p:childTnLst><p:set><p:cBhvr><p:cTn id="6" dur="1" fill="hold"/><p:tgtEl><p:spTgt spid="${spid}"/></p:tgtEl></p:cBhvr></p:set></p:childTnLst></p:cTn></p:par></p:childTnLst></p:cTn></p:par></p:childTnLst></p:cTn></p:par></p:childTnLst></p:cTn></p:seq></p:childTnLst></p:cTn></p:par></p:tnLst></p:timing>`)));
    return open(zipSync(f));
  };
  it('that an animation plays is its picture, played whole; of one line, it is ink that is played', async () => {
    expect([...(await played(INK)).shapes.values()].map((s) => isPenInk(s))).toEqual([false]);
    expect(inks(await played(ONE)).length).toBe(1);
  });

  it('that an animation plays is ink where the file has no picture of it, and found by the number of its id', async () => {
    expect(inks(await played(INK, '77', (x) => x.replace(/<mc:Fallback>.*?<\/mc:Fallback>/s, '<mc:Fallback/>'))).length).toBe(2);
    expect([...(await played(INK, '077')).shapes.values()].map((s) => isPenInk(s))).toEqual([false]);
  });

  it('keeps the name and the alt text it was given', async () => {
    const f = unzipSync(await file()), slide = 'ppt/slides/slide1.xml', named = 'name="Arrow to the ester" descr="An arrow"';
    f[slide] = strToU8(text(f, slide).replace('name="Ink 76"', named));
    expect(text(unzipSync(await deckOf([open(zipSync(f))])), slide)).toContain(named);
    const d = await played(ONE, '77', (x) => x.replace('name="Ink 76"', named));
    expect(inks(d)[0].alt).toBe('An arrow');
  });

  it('erased is nowhere in the file saved', async () => {
    const d = open(await file());
    d.edit('Erase', () => { for (const s of inks(d)) d.shapes.delete(s.id); });
    expect(holds(await deckOf([d]), '2000 9000')).toEqual([]);
  });

  it('with one line moved is saved as lines, and is ink again', async () => {
    const d = open(await file()), s = inks(d)[1];
    d.edit('Move', () => d.updateShape(s.id, { x1: s.x1 + 40, x2: s.x2 + 40 }));
    const saved = await deckOf([d]);
    expect(inkParts(saved).length).toBe(0);
    near(inkLine(inks(open(saved))[1])!.pts, LINES[1], 140, 200);
  });

  it('damaged is what the file has for programs that don\'t know ink', async () => {
    const d = open(await file('<ink'));
    expect(inks(d).length).toBe(0);
    expect(d.shapes.size).toBe(1);
  });
});

describe('ink made in Excel', () => {
  const book = () => {
    const b = new Workbook();
    b.sheets[0].objects = [{ id: 900001, kind: 'shape', shape: 'rect', at: { row: 30, col: 1, dx: 0, dy: 0 }, w: 40, h: 40 }];
    return b;
  };
  const save = (b: Workbook) => writeXlsx(b, {} as never);
  const DRAWING = 'xl/drawings/drawing1.xml';
  const file = async (ink = INK, put = (anchor: string) => anchor) => withInk(await save(book()), DRAWING, 'xl/ink/ink1.xml', (x) => x.replace('</xdr:wsDr>', put(
    `<xdr:oneCellAnchor><xdr:from><xdr:col>2</xdr:col><xdr:colOff>95250</xdr:colOff><xdr:row>3</xdr:row><xdr:rowOff>47625</xdr:rowOff></xdr:from><xdr:ext cx="${SIZE}" cy="${SIZE}"/><mc:AlternateContent ${MC}><mc:Choice xmlns:xdr14="http://schemas.microsoft.com/office/excel/2010/spreadsheetDrawing" Requires="xdr14">`
    + `<xdr:contentPart bwMode="auto" r:id="rIdInk"><xdr14:nvContentPartPr><xdr14:cNvPr id="77" name="Ink 76"/><xdr14:cNvContentPartPr/></xdr14:nvContentPartPr><xdr14:nvPr macro=""/><xdr14:xfrm><a:off x="0" y="0"/><a:ext cx="${SIZE}" cy="${SIZE}"/></xdr14:xfrm></xdr:contentPart></mc:Choice><mc:Fallback/></mc:AlternateContent><xdr:clientData/></xdr:oneCellAnchor>`) + '</xdr:wsDr>'), ink);
  const open = async (bytes: Uint8Array) => (await readXlsx(bytes)).book;
  const inks = (b: Workbook) => b.sheets[0].objects!.filter(isSheetInk);
  /** A line's points on the sheet, in points, from the corner of the ink's own place. */
  const shown = (b: Workbook, o: SheetInk) => {
    const s = b.sheets[0], sum = (n: number, of: (i: number) => number) => Array.from({ length: n }, (_, i) => of(i)).reduce((a, v) => a + v, 0);
    const x = sum(o.at.col, (c) => s.colWidths.get(c) ?? DEFAULT_COL_W) + o.at.dx, y = sum(o.at.row, (r) => s.rowHeights.get(r) ?? DEFAULT_ROW_H) + o.at.dy;
    return sheetInkLine(o).pts.map((p) => ({ x: p.x + x * 0.75, y: p.y + y * 0.75 }));
  };

  it('is ink over the cells it was over, and is saved as the file had it', async () => {
    const b = await open(await file()), got = inks(b).map((o) => shown(b, o));
    expect(got.length).toBe(2);
    const [x, y] = [got[0][0].x, got[0][0].y];
    got.forEach((p, i) => near(p, LINES[i], x, y));
    expect(inks(b).every((o) => o.placement === 'oneCell')).toBe(true);
    const saved = await save(b);
    sound(saved, DRAWING);
    expect(inkParts(saved).map(traces)).toEqual([traces(INK)]);
    const c = await open(saved);
    expect(c.sheets[0].objects!.length).toBe(3);
    inks(c).forEach((o, i) => near(shown(c, o), LINES[i], x, y));
  });

  it('of one line, or with no choice round it, is saved as the file had it', async () => {
    expect(inkParts(await save(await open(await file(ONE)))).map(traces)).toEqual([traces(ONE)]);
    const bare = await open(await file(INK, (a) => a.replace(/<mc:AlternateContent.*?(<xdr:contentPart)/, '$1').replace(/<\/mc:Choice>.*?<\/mc:AlternateContent>/, '').replace('<xdr:contentPart', '<xdr:contentPart xmlns:xdr14="http://schemas.microsoft.com/office/excel/2010/spreadsheetDrawing"')));
    expect(inks(bare).length).toBe(2);
  });

  it('at the very corner of the sheet keeps its lines as they are to each other', async () => {
    const b = await open(await file(INK, (a) => a.replace(/<xdr:from>.*?<\/xdr:from>/, '<xdr:from><xdr:col>0</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>0</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from>')));
    const got = inks(b).map((o) => shown(b, o)), [x, y] = [got[0][0].x, got[0][0].y];
    got.forEach((p, i) => near(p, LINES[i], x, y));
    expect(inkParts(await save(b)).length).toBe(1);
  });

  it('spread over a damaged file\'s million rows, many times, opens quickly', async () => {
    const wide = (a: string) => a.replace('oneCellAnchor>', 'twoCellAnchor>').replace('</xdr:oneCellAnchor>', '</xdr:twoCellAnchor>').replace(/<xdr:ext cx="\d+" cy="\d+"\/>/, '<xdr:to><xdr:col>9</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>1048575</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:to>');
    const f = await file(INK, (a) => wide(a).repeat(20)), t0 = performance.now();
    expect((await open(f)).sheets[0].objects!.length).toBeGreaterThan(0);
    expect(performance.now() - t0).toBeLessThan(8000);
  }, 20_000);

  it('erased is nowhere in the file saved', async () => {
    const b = await open(await file());
    b.sheets[0].objects = b.sheets[0].objects!.filter((o) => !isSheetInk(o));
    expect(holds(await save(b), '2000 9000')).toEqual([]);
  });

  it('over rows that grew to fit what is in them is still that ink, whole', async () => {
    const grown = (b: Workbook) => writeXlsx(b, { rowHeights: () => [[4, 60]] } as never);
    const b = await open(await file()), saved = await grown(b);
    expect(inkParts(saved).map(traces)).toEqual([traces(INK)]);
    // (from the cell it was over, and as big as it was)
    const c = await open(saved);
    expect(inks(c)[0].at).toEqual(inks(b)[0].at);
    expect(inks(c).map((o) => [o.w, o.h])).toEqual(inks(b).map((o) => [o.w, o.h]));
  });

  it('hidden is not shown, and is counted with what is left out', async () => {
    const b = await readXlsx(await file(INK, (a) => a.replace('name="Ink 76"', 'name="Ink 76" hidden="1"')));
    expect(inks(b.book).length).toBe(0);
    expect(b.warnings.join(' ')).toContain('1 picture or chart');
  });

  it('turned by no number is shown unturned', async () => {
    const b = await open(await file(INK, (a) => a.replace('<xdr14:xfrm>', '<xdr14:xfrm rot="1e309">')));
    expect(inks(b).map((o) => [o.w, o.h, o.at.dx].every(Number.isFinite))).toEqual([true, true]);
    expect(holds(await save(b), 'NaN')).toEqual([]);
  });

  it('recolored is saved as lines, and is ink again', async () => {
    const b = await open(await file()), [one] = inks(b);
    b.sheets[0].objects = b.sheets[0].objects!.map((o) => (o === one ? recolorSheetInk(one, { color: '#2e8b57' }) : o));
    const saved = await save(b);
    expect(inkParts(saved).length).toBe(0);
    expect(inks(await open(saved)).map((o) => o.line)).toEqual(['#2e8b57', '#fffc00']);
  });

  it('damaged is counted as a picture that is not shown, and the rest is read', async () => {
    const b = await open(await file('<ink'));
    expect(b.sheets[0].objects!.length).toBe(1);
  });
});
