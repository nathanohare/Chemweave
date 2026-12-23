// @vitest-environment jsdom
//
// Word, RTF and PowerPoint lows (batch Word 10): one describe block for each item taken. Every file
// here is built in the test itself (simulated, not made by Word or any other program).
// The shape XML is ECMA-376 Part 1 (20.1.9.3 arcTo, 20.1.9.8 custGeom, 20.1.4.2.10 fillRef, 20.1.4.2.19
// lnRef, 20.1.7.6 xfrm, 20.1.9.12 prstGeom's avLst); the group XML is [MS-ODRAWXML] 2.4 (wpg:wgp);
// RTF is the 1.9.1 spec (Bookmarks, Fields); Word's SEQ field is its field reference (\r, \s, \* CardText).

import { describe, it, expect } from 'vitest';
import { zipSync, unzipSync, strFromU8, strToU8 } from 'fflate';
import { readDocx, type DocxDeps } from '../src/io/docx';
import { readRtf, writeRtf } from '../src/io/rtf';
import { readPptx } from '../src/io/pptx-read';
import { writePptx, type DeckData, type PptxOptions } from '../src/io/pptx-write';
import { emuOf } from '../src/io/ooxml';
import { readParaKept } from '../src/io/pptx-keep';
import { wordShapePaths, MAX_PATHS, MAX_PATH_POINTS } from '../src/io/word-shape-path';
import { vmlTurn } from '../src/io/docx-read';
import { captionRuns, newDocument, numberWords, objectRun, paraFromStyle, runStyleOf, seqStep, type DocObject, type DocText } from '../src/document/document';
import { hasTitlePg, sectionsOf } from '../src/document/sections';
import { Doc, type Shape } from '../src/model';
import { Deck } from '../src/deck/deck';

const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" '
  + 'xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" '
  + 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape" '
  + 'xmlns:wpg="http://schemas.microsoft.com/office/word/2010/wordprocessingGroup" xmlns:v="urn:schemas-microsoft-com:vml"';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/';
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 2, 0, 0, 0, 1]);
const deps: DocxDeps = { async picture() { return { png: PNG, w: 10, h: 10 }; }, async svgToPng() { return PNG; } };
const EMU = 12700;
const bytes = (s: string) => new TextEncoder().encode(s);
const text = (b: Uint8Array) => Array.from(b, (c) => String.fromCharCode(c)).join('');

/** A Letter page with 1 in margins. */
function wordFile(body: string, extra: Record<string, string> = {}): Uint8Array {
  return zipSync({
    '[Content_Types].xml': strToU8('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/></Types>'),
    '_rels/.rels': strToU8(`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}officeDocument" Target="word/document.xml"/></Relationships>`),
    'word/document.xml': strToU8(`<?xml version="1.0"?><w:document ${NS}><w:body>${body}<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="0" w:footer="0" w:gutter="0"/></w:sectPr></w:body></w:document>`),
    ...Object.fromEntries(Object.entries(extra).map(([k, v]) => [k, strToU8(v)])),
  });
}

const xf = (x: number, y: number, w: number, h: number, more = '') => `<a:xfrm${more}><a:off x="${x * EMU}" y="${y * EMU}"/><a:ext cx="${w * EMU}" cy="${h * EMU}"/></a:xfrm>`;
const box = (id: number, words: string, prst: string, x = 0, y = 0) => `<wps:wsp><wps:cNvPr id="${id}" name="Box ${id}"/><wps:cNvSpPr/><wps:spPr>${xf(x, y, 100, 40)}<a:prstGeom prst="${prst}"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val="DDEEFF"/></a:solidFill></wps:spPr>`
  + `<wps:txbx><w:txbxContent><w:p><w:r><w:t>${words}</w:t></w:r></w:p></w:txbxContent></wps:txbx><wps:bodyPr/></wps:wsp>`;
/** A 40 × 30 pt triangle of its own geometry at (x, y), with the spPr fill/line markup and the shape style given. */
const tri = (id: number, x: number, y: number, props: string, style = '') => `<wps:wsp><wps:cNvPr id="${id}" name="Freeform ${id}"/><wps:cNvSpPr/><wps:spPr>${xf(x, y, 40, 30)}<a:custGeom><a:avLst/><a:gdLst/><a:ahLst/><a:cxnLst/><a:rect l="0" t="0" r="r" b="b"/><a:pathLst>`
  + `<a:path w="${40 * EMU}" h="${30 * EMU}"><a:moveTo><a:pt x="0" y="${30 * EMU}"/></a:moveTo><a:lnTo><a:pt x="${20 * EMU}" y="0"/></a:lnTo><a:lnTo><a:pt x="${40 * EMU}" y="${30 * EMU}"/></a:lnTo><a:close/></a:path>`
  + `</a:pathLst></a:custGeom>${props}</wps:spPr>${style}<wps:bodyPr/></wps:wsp>`;

/** The group's own a:xfrm and the drawing round it. */
const groupXml = (members: string, grp = '<a:xfrm><a:off x="0" y="0"/><a:ext cx="3810000" cy="1270000"/><a:chOff x="0" y="0"/><a:chExt cx="3810000" cy="1270000"/></a:xfrm>', inner = '') => `<wpg:wgp><wpg:cNvGrpSpPr/><wpg:grpSpPr>${grp}</wpg:grpSpPr>${members}${inner}</wpg:wgp>`;
const drawing = (wgp: string) => `<w:drawing><wp:anchor distT="0" distB="0" distL="114300" distR="114300" simplePos="0" relativeHeight="3" behindDoc="0" locked="0" layoutInCell="1" allowOverlap="1">`
  + `<wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="column"><wp:posOffset>0</wp:posOffset></wp:positionH><wp:positionV relativeFrom="paragraph"><wp:posOffset>0</wp:posOffset></wp:positionV>`
  + `<wp:extent cx="${300 * EMU}" cy="${100 * EMU}"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:wrapTopAndBottom/><wp:docPr id="9" name="Group 9"/><wp:cNvGraphicFramePr/>`
  + `<a:graphic><a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingGroup">${wgp}</a:graphicData></a:graphic></wp:anchor></w:drawing>`;
const para = (inner: string) => `<w:p><w:r>${inner}</w:r></w:p>`;
const inGroup = (members: string, grp?: string) => para(drawing(groupXml(members, grp)));

type Box = Extract<DocObject, { kind: 'textbox' }>;
type Drawing = Extract<DocObject, { kind: 'drawing' }>;
const boxes = (objs: Record<number, DocObject>) => Object.values(objs).filter((o): o is Box => o.kind === 'textbox');

const dom = (xml: string): Element => new DOMParser().parseFromString(`<root ${NS}>${xml}</root>`, 'application/xml').documentElement.firstElementChild!;

// ---------------------------------------------------------------- RTF cross-references

describe('RTF export: a reference to a caption number is a REF field', () => {
  /** A paragraph that refers to Figure 1, and the caption "Figure 1 Benzene" (the paragraph mark `marks` on the caption). */
  const sample = (marks?: string[], name = 'Figure') => {
    const d = newDocument();
    const n = runStyleOf(d.styles.Normal), c = runStyleOf(d.styles.Caption);
    const t: DocText = {
      ...d,
      runs: [{ ...n, text: 'See ' }, objectRun(2, n), { ...n, text: '.\n' }, ...captionRuns(name, '', 1, c), { ...c, text: ' Benzene' }],
      paras: [paraFromStyle(d.styles.Normal, {}), paraFromStyle(d.styles.Caption, { style: 'Caption', ...(marks ? { marks } : {}) })],
      objects: { 1: { kind: 'seq', name }, 2: { kind: 'ref', target: 1 } },
    };
    return t;
  };
  /** The visible words of RTF text between two points: its groups and control words taken out. */
  const words = (rtf: string) => rtf.replace(/\{\\\*\\fldinst\{[^}]*\}\}/g, '').replace(/\{\\\*\\bkmk(?:start|end) [^}]*\}/g, '').replace(/\\[a-z]+-?\d* ?/g, '').replace(/[{}]/g, '');

  it('writes the bookmark round the caption\'s label and number, so the REF field shows what it shows here', async () => {
    const out = text(await writeRtf(sample()));
    // (RTF 1.9.1, Bookmarks and Fields: the bookmark starts before the label and ends after the number's SEQ field, the reference is a REF field naming it)
    const m = /\{\\\*\\bkmkstart _Ref100000001\}([^]*?)\{\\\*\\bkmkend _Ref100000001\}/.exec(out);
    expect(m).not.toBeNull();
    expect(m![1]).toContain(' SEQ Figure ');
    // (the words in the bookmark are the words the reference shows, "Figure 1": Word's Update Field gives the label and number, not the number alone)
    const inMark = words(m![1]).trim();
    expect(inMark).toBe('Figure 1');
    const ref = /\{\\field\{\\\*\\fldinst\{ REF _Ref100000001 \\\\h \\\\\* CHARFORMAT \}\}\{\\fldrslt\{([^]*?)\}\}\}/.exec(out);
    expect(ref).not.toBeNull();
    expect(words(ref![1]).trim()).toBe(inMark);
    // the text round it in the paragraph: "See " and the reference only, no doubled label
    expect(words(out)).toContain('See Figure 1.');
    // and it reads back with the number as this program's own caption number
    const back = readRtf(bytes(out)).doc;
    expect(Object.values(back.objects).filter((o) => o.kind === 'seq')).toHaveLength(1);
  });

  it('bookmarks only the number of a compound number, as a label is no part of it', async () => {
    const out = text(await writeRtf(sample(undefined, 'Compound')));
    const m = /\{\\\*\\bkmkstart _Ref100000001\}([^]*?)\{\\\*\\bkmkend _Ref100000001\}/.exec(out);
    expect(m).not.toBeNull();
    expect(words(m![1]).trim()).not.toContain('Compound');
  });

  it('writes a caption mark of the same name once, from an earlier save, not twice, and drops a stale one', async () => {
    const out = text(await writeRtf(sample(['_Ref100000001', '_Ref100000077', 'KeepMe'])));
    expect(out.split('\\bkmkstart _Ref100000001}').length - 1).toBe(1);
    expect(out).toContain(' REF _Ref100000001 ');
    expect(out).not.toContain('_Ref100000077');
    expect(out).toContain('\\bkmkstart KeepMe}');
    // and saved again after being read back, still once
    const again = text(await writeRtf(readRtf(bytes(out)).doc));
    expect(again.split('\\bkmkstart _Ref100000001}').length - 1).toBeLessThanOrEqual(1);
  });

  it('writes a caption number nothing points at without a bookmark', async () => {
    const d = newDocument();
    const c = runStyleOf(d.styles.Caption);
    const t: DocText = { ...d, runs: [...captionRuns('Figure', '', 1, c), { ...c, text: ' Benzene' }], paras: [paraFromStyle(d.styles.Caption, { style: 'Caption' })], objects: { 1: { kind: 'seq', name: 'Figure' } } };
    expect(text(await writeRtf(t))).not.toContain('_Ref1000');
  });
});

// ---------------------------------------------------------------- SEQ restart in words

describe('SEQ fields: a restart shown in words', () => {
  // (Word's field reference, SEQ: \s starts again at the number the field showed; \* CardText and \* OrdText show it in words)
  it('takes the number from a restart shown as cardinal words', () => {
    expect(seqStep({ switches: '\\s 1 \\* CardText', text: 'Three' }, 9)).toBe(3);
    expect(seqStep({ switches: '\\s 1 \\* CardText', text: 'twenty-one' }, 9)).toBe(21);
    expect(seqStep({ switches: '\\s 1 \\* CardText', text: 'one hundred five' }, 9)).toBe(105);
  });
  it('takes the number from a restart shown as ordinal words', () => {
    expect(seqStep({ switches: '\\s 1 \\* OrdText', text: 'third' }, 9)).toBe(3);
    expect(seqStep({ switches: '\\s 1 \\* OrdText', text: 'Twenty-first' }, 9)).toBe(21);
    expect(seqStep({ switches: '\\s 1 \\* OrdText', text: 'fortieth' }, 9)).toBe(40);
  });
  it('counts on from words it can not read', () => {
    expect(seqStep({ switches: '\\s 1 \\* CardText', text: 'Dreizehn' }, 9)).toBe(10);
  });
  it('takes a name of the object prototype, in a file, for no number', () => {
    for (const text of ['constructor one', '__proto__ two', 'constructorth', 'toString', 'one hasOwnProperty', 'valueOf']) {
      expect(numberWords(text)).toBeNull();
      const step = seqStep({ switches: '\\s 1 \\* CardText', text }, 9);
      expect(typeof step).toBe('number');
      expect(step).toBe(10);
    }
  });
  it('reads words joined by a non-breaking hyphen', () => {
    expect(numberWords('twenty\u2011one')).toBe(21);
    expect(numberWords('Twenty\u2011first')).toBe(21);
  });
});

// ---------------------------------------------------------------- linked sections (already read as Word has them)

describe('linked sections: Different First Page is each section\'s own', () => {
  const R = REL;
  const hdr = (t: string) => `<?xml version="1.0"?><w:hdr ${NS}><w:p><w:r><w:t>${t}</w:t></w:r></w:p></w:hdr>`;
  const PG = '<w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/>';
  const sect = (t: string, s: string) => `<w:p><w:pPr><w:sectPr>${s}</w:sectPr></w:pPr><w:r><w:t>${t}</w:t></w:r></w:p>`;
  const file = () => wordFile(
    sect('one', `<w:headerReference w:type="default" r:id="rH1"/><w:headerReference w:type="first" r:id="rH2"/>${PG}<w:titlePg/>`) + sect('two', PG) + '<w:p><w:r><w:t>three</w:t></w:r></w:p>',
    {
      'word/_rels/document.xml.rels': `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rH1" Type="${R}header" Target="header1.xml"/><Relationship Id="rH2" Type="${R}header" Target="header2.xml"/></Relationships>`,
      'word/header1.xml': hdr('Running head'),
      'word/header2.xml': hdr('Title page head'),
    },
  );
  it('a linked section with no Different First Page after one with it shows the usual header on its first page, not the owner\'s first-page one', async () => {
    const { doc } = await readDocx(file());
    const secs = sectionsOf(doc);
    expect(secs.map((s) => hasTitlePg(s.hf))).toEqual([true, false, false]);
    expect(secs[1].linked).toBe(true);
    expect(secs[1].hf.header).toEqual(secs[0].hf.header);
    expect(secs[1].hf.firstPage).toBeFalsy();
  });
});

// ---------------------------------------------------------------- the shape reader

describe('wordShapePaths: elliptical arcs', () => {
  const spPr = (path: string, w: number, h: number) => dom(`<wps:spPr>${xf(0, 0, w, h)}<a:custGeom><a:avLst/><a:gdLst/><a:ahLst/><a:cxnLst/><a:rect l="0" t="0" r="r" b="b"/><a:pathLst><a:path w="${w * EMU}" h="${h * EMU}">${path}</a:path></a:pathLst></a:custGeom></wps:spPr>`);
  it('takes the arc\'s angles as the visual angles the preset definitions use, so an ellipse of unequal radii ends where Word ends it', () => {
    // an ellipse 200 × 100 pt radii, from the point at 45 degrees (the direction, not the ellipse's parameter) sweeping 90 degrees to 135
    // (ECMA-376 Part 1, 20.1.9.3 arcTo and presetShapeDefinitions.xml's arc: the point at an angle is on the ray at that angle).
    // The ray at 45 degrees meets the ellipse x²/200² + y²/100² = 1 at x = y = 1 / sqrt(1/200² + 1/100²) = 89.44 pt from the middle;
    // at 135 degrees at x = -89.44, y = 89.44: so the arc ends 178.885 pt left of where it starts, level with it.
    const sx = 89.4427191 + 200, sy = 89.4427191 + 100;
    const path = `<a:moveTo><a:pt x="${Math.round(sx * EMU)}" y="${Math.round(sy * EMU)}"/></a:moveTo><a:arcTo wR="${200 * EMU}" hR="${100 * EMU}" stAng="${45 * 60000}" swAng="${90 * 60000}"/>`;
    const got = wordShapePaths(spPr(path, 400, 200), 400, 200, { w: 400 * EMU, h: 200 * EMU })!;
    const pts = got[0].pts;
    const end = pts[pts.length - 1], start = pts[0];
    expect(end.x - start.x).toBeCloseTo(-178.885, 1);
    expect(end.y - start.y).toBeCloseTo(0, 1);
  });
  it('keeps a circle\'s arc as it was', () => {
    const path = `<a:moveTo><a:pt x="${200 * EMU}" y="${100 * EMU}"/></a:moveTo><a:arcTo wR="${100 * EMU}" hR="${100 * EMU}" stAng="0" swAng="${90 * 60000}"/>`;
    const pts = wordShapePaths(spPr(path, 400, 200), 400, 200, { w: 400 * EMU, h: 200 * EMU })![0].pts;
    expect(pts[pts.length - 1].x).toBeCloseTo(100, 3);
    expect(pts[pts.length - 1].y).toBeCloseTo(200, 3);
  });
});

describe('wordShapePaths: an arc in a path of another size than its shape', () => {
  // (a regression guard for the angle conversion: the same on origin/staging, which takes the angle as it is)
  it('ends a circle\'s arc where it ends when the path is stretched to the shape (a 100 x 100 path drawn 200 x 100 pt)', () => {
    // in the path's own space the arc is a circle of radius 50 from 45 to 135 degrees, so its angles are the ellipse's parameters
    // (the stretch keeps them): it ends 2 * 50 * sin(45 deg) = 70.71 path units left of where it starts, x doubled by the stretch = 141.42 pt
    const sp = dom(`<wps:spPr>${xf(0, 0, 200, 100)}<a:custGeom><a:avLst/><a:gdLst/><a:ahLst/><a:cxnLst/><a:rect l="0" t="0" r="r" b="b"/><a:pathLst><a:path w="${100 * EMU}" h="${100 * EMU}">`
      + `<a:moveTo><a:pt x="${Math.round((50 + 35.355339) * EMU)}" y="${Math.round((50 + 35.355339) * EMU)}"/></a:moveTo><a:arcTo wR="${50 * EMU}" hR="${50 * EMU}" stAng="${45 * 60000}" swAng="${90 * 60000}"/>`
      + '</a:path></a:pathLst></a:custGeom></wps:spPr>');
    const pts = wordShapePaths(sp, 200, 100, { w: 100 * EMU, h: 100 * EMU })![0].pts;
    expect(pts[pts.length - 1].x - pts[0].x).toBeCloseTo(-141.421, 2);
    expect(pts[pts.length - 1].y - pts[0].y).toBeCloseTo(0, 2);
  });
  it('does not turn the angle of an arc with a radius of none', () => {
    const sp = dom(`<wps:spPr>${xf(0, 0, 100, 100)}<a:custGeom><a:avLst/><a:gdLst/><a:ahLst/><a:cxnLst/><a:rect l="0" t="0" r="r" b="b"/><a:pathLst><a:path w="${100 * EMU}" h="${100 * EMU}">`
      + `<a:moveTo><a:pt x="0" y="0"/></a:moveTo><a:arcTo wR="0" hR="${50 * EMU}" stAng="0" swAng="${90 * 60000}"/></a:path></a:pathLst></a:custGeom></wps:spPr>`);
    const pts = wordShapePaths(sp, 100, 100, { w: 100 * EMU, h: 100 * EMU })![0].pts;
    expect(pts.every((q) => Number.isFinite(q.x) && Number.isFinite(q.y))).toBe(true);
  });
});

describe('wordShapePaths: a shape with more paths than are read', () => {
  const tris = (n: number) => Array.from({ length: n }, () => '<a:moveTo><a:pt x="0" y="100"/></a:moveTo><a:lnTo><a:pt x="50" y="0"/></a:lnTo><a:lnTo><a:pt x="100" y="100"/></a:lnTo><a:close/>').join('');
  const shape = (path: string) => dom(`<wps:spPr>${xf(0, 0, 10, 10)}<a:custGeom><a:avLst/><a:gdLst/><a:ahLst/><a:cxnLst/><a:rect l="0" t="0" r="r" b="b"/><a:pathLst><a:path w="100" h="100">${path}</a:path></a:pathLst></a:custGeom></wps:spPr>`);
  it('keeps the first paths and says it cut the rest, rather than leaving the whole shape out', () => {
    const got = wordShapePaths(shape(tris(MAX_PATHS + 50)), 10, 10, { w: 100, h: 100 });
    expect(got).not.toBeNull();
    expect(got!.length).toBe(MAX_PATHS);
    expect(got!.cut).toBe(true);
  });
  it('keeps the paths before one with more points than are read, and as much of that one as fits', () => {
    // (a closed path of 40,000 straight segments: 120,000 Bézier points, past the limit; the triangle before it stays)
    const big = '<a:moveTo><a:pt x="0" y="0"/></a:moveTo>' + Array.from({ length: 40000 }, (_, i) => `<a:lnTo><a:pt x="${i % 100}" y="${(i * 7) % 100}"/></a:lnTo>`).join('') + '<a:close/>';
    const got = wordShapePaths(shape(tris(1) + big), 10, 10, { w: 100, h: 100 });
    expect(got?.length).toBe(2);
    expect(got![0].closed).toBe(true);
    // (it was to be closed: cut, and still closed, so a fill-only shape shows)
    expect(got![1].closed).toBe(true);
    expect(got?.cut).toBe(true);
  }, 60_000);
  const hugePath = '<a:moveTo><a:pt x="0" y="0"/></a:moveTo>' + Array.from({ length: 40000 }, (_, i) => `<a:lnTo><a:pt x="${i % 100}" y="${(i * 7) % 100}"/></a:lnTo>`).join('') + '<a:close/>';
  // (a path past the limit is thinned, its whole run kept with less detail, rather than cut short and closed with a chord: coordinators #1399)
  it('keeps a single path with more points than are read, thinned to its whole run and kept closed', () => {
    const got = wordShapePaths(shape(hugePath), 10, 10, { w: 100, h: 100 });
    expect(got).not.toBeNull();
    expect(got!.length).toBe(1);
    expect(got!.cut).toBe(true);
    expect(got![0].closed).toBe(true);
    const n = got![0].pts.length;
    expect(n).toBeLessThanOrEqual(MAX_PATH_POINTS);
    // (a start and three points to each segment: it ends on a segment's end)
    expect((n - 1) % 3).toBe(0);
    // (the last point before the close, (99, 93) in the path's 100 units, a tenth of that here, is kept)
    expect(got![0].pts.some((p) => Math.abs(p.x - 9.9) < 1e-9 && Math.abs(p.y - 9.3) < 1e-9)).toBe(true);
  }, 60_000);
  it('keeps the thinned path and the small ones after it, with the lost detail said', () => {
    const got = wordShapePaths(shape(hugePath + tris(3)), 10, 10, { w: 100, h: 100 });
    expect(got?.length).toBe(4);
    expect(got?.cut).toBe(true);
  }, 60_000);
  it('does not mark a shape within the limits', () => {
    const got = wordShapePaths(shape(tris(3)), 10, 10, { w: 100, h: 100 });
    expect(got!.length).toBe(3);
    expect(got!.cut).toBeUndefined();
  });
});

describe('Word shapes read in a group: warnings and fills', () => {
  it('says a shape cut for its detail was cut', async () => {
    const big = '<a:moveTo><a:pt x="0" y="0"/></a:moveTo>' + Array.from({ length: 40000 }, (_, i) => `<a:lnTo><a:pt x="${i % 100}" y="${(i * 7) % 100}"/></a:lnTo>`).join('') + '<a:close/>';
    const shape = `<wps:wsp><wps:cNvPr id="3" name="Freeform 3"/><wps:cNvSpPr/><wps:spPr>${xf(0, 0, 40, 30)}<a:custGeom><a:avLst/><a:gdLst/><a:ahLst/><a:cxnLst/><a:rect l="0" t="0" r="r" b="b"/><a:pathLst>`
      + `<a:path w="100" h="100"><a:moveTo><a:pt x="0" y="100"/></a:moveTo><a:lnTo><a:pt x="50" y="0"/></a:lnTo><a:lnTo><a:pt x="100" y="100"/></a:lnTo><a:close/></a:path><a:path w="100" h="100">${big}</a:path></a:pathLst></a:custGeom><a:solidFill><a:srgbClr val="FF0000"/></a:solidFill></wps:spPr><wps:bodyPr/></wps:wsp>`;
    const { doc, warnings } = await readDocx(wordFile(inGroup(shape)), deps);
    // (the triangle, and the closed path that was cut)
    expect(boxes(doc.objects)).toHaveLength(2);
    expect(warnings.some((w) => w.includes('more detail than can be kept'))).toBe(true);
  }, 60_000);

  it('says a Word freeform of one path with more detail than is kept was cut, and keeps it', async () => {
    const big = '<a:moveTo><a:pt x="0" y="0"/></a:moveTo>' + Array.from({ length: 40000 }, (_, i) => `<a:lnTo><a:pt x="${i % 100}" y="${(i * 7) % 100}"/></a:lnTo>`).join('') + '<a:close/>';
    const line = '<a:ln w="12700"><a:solidFill><a:srgbClr val="000000"/></a:solidFill></a:ln>';
    const shape = `<wps:wsp><wps:cNvPr id="3" name="Freeform 3"/><wps:cNvSpPr/><wps:spPr>${xf(0, 0, 40, 30)}<a:custGeom><a:avLst/><a:gdLst/><a:ahLst/><a:cxnLst/><a:rect l="0" t="0" r="r" b="b"/><a:pathLst><a:path w="100" h="100">${big}</a:path></a:pathLst></a:custGeom>${line}</wps:spPr><wps:bodyPr/></wps:wsp>`;
    const { doc, warnings } = await readDocx(wordFile(inGroup(shape)), deps);
    // (closed, so a shape of its own, with the outline it has)
    expect(boxes(doc.objects)).toHaveLength(1);
    expect(boxes(doc.objects)[0].look?.frame).toBeGreaterThan(0);
    expect(warnings.some((w) => w.includes('more detail than can be kept'))).toBe(true);
  }, 60_000);

  it('opens a text shape with a preset the library lacks as a box, and says so', async () => {
    const { doc, warnings } = await readDocx(wordFile(inGroup(box(1, 'Wavy', 'wave'))), deps);
    expect(boxes(doc.objects).map((b) => b.runs.map((r) => r.text).join(''))).toEqual(['Wavy']);
    expect(warnings.some((w) => w.includes('came in as boxes'))).toBe(true);
  });
  it('does not say so for a plain rectangle or a preset the library has', async () => {
    const { warnings } = await readDocx(wordFile(inGroup(box(1, 'Plain', 'rect') + box(2, 'Arrow', 'rightArrow', 120))), deps);
    expect(warnings.some((w) => w.includes('came in as boxes'))).toBe(false);
  });

  const fillRef = (idx: number) => `<wps:style><a:lnRef idx="0"><a:srgbClr val="000000"/></a:lnRef><a:fillRef idx="${idx}"><a:srgbClr val="4472C4"/></a:fillRef><a:effectRef idx="0"><a:srgbClr val="000000"/></a:effectRef><a:fontRef idx="minor"/></wps:style>`;
  it('reads a closed freeform whose fill comes only from the shape style', async () => {
    const { doc } = await readDocx(wordFile(inGroup(tri(3, 10, 10, '<a:ln><a:noFill/></a:ln>', fillRef(1)))), deps);
    const b = boxes(doc.objects);
    expect(b).toHaveLength(1);
    expect(b[0].fill).toBe('#4472c4');
  });
  it('leaves a freeform whose style has fill index 0 and no outline unfilled and gone, as Word draws nothing', async () => {
    const { doc } = await readDocx(wordFile(inGroup(tri(3, 10, 10, '', fillRef(0)))), deps);
    expect(boxes(doc.objects)).toHaveLength(0);
  });
  it('draws no outline for a freeform with no a:ln whose style line index is 0', async () => {
    const { doc } = await readDocx(wordFile(inGroup(tri(3, 10, 10, '<a:solidFill><a:srgbClr val="FF0000"/></a:solidFill>', fillRef(1)))), deps);
    const b = boxes(doc.objects);
    expect(b).toHaveLength(1);
    expect(b[0].look?.frame).toBeUndefined();
  });
  it('still draws the style\'s outline when its line index is above 0', async () => {
    const style = '<wps:style><a:lnRef idx="2"><a:srgbClr val="112233"/></a:lnRef><a:fillRef idx="0"><a:srgbClr val="000000"/></a:fillRef><a:effectRef idx="0"><a:srgbClr val="000000"/></a:effectRef><a:fontRef idx="minor"/></wps:style>';
    const { doc } = await readDocx(wordFile(inGroup(tri(3, 10, 10, '<a:solidFill><a:srgbClr val="FF0000"/></a:solidFill>', style))), deps);
    const b = boxes(doc.objects);
    expect(b[0].look?.frame).toBeGreaterThan(0);
    expect(b[0].look?.frameColor).toBe('#112233');
  });
});

describe('Word shapes read in a group: the shape style\'s fill and line', () => {
  // (ECMA-376 Part 1, 20.1.4.2.10 fillRef and 20.1.4.2.19 lnRef: idx 0 is none, 1 to 999 the theme's styles, 1001 and up its background fills)
  const sty = (ln: string, fill: string) => `<wps:style><a:lnRef${ln}><a:srgbClr val="112233"/></a:lnRef><a:fillRef${fill}><a:srgbClr val="4472C4"/></a:fillRef><a:effectRef idx="0"><a:srgbClr val="000000"/></a:effectRef><a:fontRef idx="minor"/></wps:style>`;
  const idx = (n: number | null) => (n === null ? '' : ` idx="${n}"`);
  /** A shape of a preset in a group, `words` in it when there are any; `props`: its own fill and line in a:spPr, `style`: its wps:style. */
  const shape = (words: string, prst: string, props: string, style: string) => `<wps:wsp><wps:cNvPr id="5" name="Shape 5"/><wps:cNvSpPr/><wps:spPr>${xf(0, 0, 100, 40)}<a:prstGeom prst="${prst}"><a:avLst/></a:prstGeom>${props}</wps:spPr>${style}`
    + `${words ? `<wps:txbx><w:txbxContent><w:p><w:r><w:t>${words}</w:t></w:r></w:p></w:txbxContent></wps:txbx>` : ''}<wps:bodyPr/></wps:wsp>`;
  const said = (w: string[]) => w.some((x) => x.includes('drawn shapes were left out'));
  // (a freeform kept without the fill it asks for says so another way: it was not left out)
  const saidUnfilled = (w: string[]) => w.some((x) => x.includes('fills on Word text boxes and shapes are not supported'));

  // the closed freeform
  it('reads no fill from a style reference with no index, and a line it has none of its own from none either', async () => {
    const { doc } = await readDocx(wordFile(inGroup(tri(3, 10, 10, '<a:solidFill><a:srgbClr val="FF0000"/></a:solidFill><a:ln w="12700"/>', sty('', '')))), deps);
    const b = boxes(doc.objects);
    expect(b).toHaveLength(1);
    // (no reference to take the line's colour from: the plain black line a:ln alone gives)
    expect(b[0].look?.frame).toBeGreaterThan(0);
    expect(b[0].look?.frameColor).toBeUndefined();
  });
  it('does not read a fill from a style reference with no index', async () => {
    const { doc, warnings } = await readDocx(wordFile(inGroup(tri(3, 10, 10, '<a:ln w="12700"><a:solidFill><a:srgbClr val="000000"/></a:solidFill></a:ln>', sty(' idx="1"', '')))), deps);
    expect(boxes(doc.objects)[0].fill).toBeUndefined();
    expect(said(warnings)).toBe(false);
  });
  it('leaves a freeform unfilled, and says so, when its style fill is one of the theme\'s background fills (index 1001 and up)', async () => {
    const { doc, warnings } = await readDocx(wordFile(inGroup(tri(3, 10, 10, '<a:ln w="12700"><a:solidFill><a:srgbClr val="000000"/></a:solidFill></a:ln>', sty(' idx="1"', ' idx="1001"')))), deps);
    expect(boxes(doc.objects)[0].fill).toBeUndefined();
    expect(saidUnfilled(warnings)).toBe(true);
    expect(said(warnings)).toBe(false);
  });
  it('says a freeform that is gone, as its fill is one that can not be read and it has no outline, was left out', async () => {
    const { doc, warnings } = await readDocx(wordFile(inGroup(tri(3, 10, 10, '<a:ln><a:noFill/></a:ln>', sty(' idx="0"', ' idx="1003"')))), deps);
    expect(boxes(doc.objects)).toHaveLength(0);
    expect(said(warnings)).toBe(true);
  });
  it('says a freeform with a pattern fill of its own, which is not read, was left unfilled', async () => {
    const { warnings } = await readDocx(wordFile(inGroup(tri(3, 10, 10, '<a:pattFill prst="ltUpDiag"><a:fgClr><a:srgbClr val="FF0000"/></a:fgClr></a:pattFill><a:ln><a:noFill/></a:ln>'))), deps);
    expect(said(warnings)).toBe(true);
  });
  it('says nothing for a freeform whose fill is read', async () => {
    const { warnings } = await readDocx(wordFile(inGroup(tri(3, 10, 10, '<a:solidFill><a:srgbClr val="FF0000"/></a:solidFill>'))), deps);
    expect(said(warnings)).toBe(false);
  });

  // text boxes and shapes with no text
  it('fills a text box, and gives it an outline, from the shape style it has no fill or line of its own for', async () => {
    const { doc } = await readDocx(wordFile(inGroup(shape('Words', 'rect', '', sty(' idx="2"', ' idx="1"')))), deps);
    const b = boxes(doc.objects);
    expect(b).toHaveLength(1);
    expect(b[0].fill).toBe('#4472c4');
    expect(b[0].look?.frame).toBeGreaterThan(0);
    expect(b[0].look?.frameColor).toBe('#112233');
  });
  it('fills a shape with no text, as Word draws an inserted rectangle with only its style', async () => {
    const { doc } = await readDocx(wordFile(inGroup(shape('', 'rect', '', sty(' idx="2"', ' idx="1"')))), deps);
    const b = boxes(doc.objects);
    expect(b).toHaveLength(1);
    expect(b[0].fill).toBe('#4472c4');
    expect(b[0].look?.frameColor).toBe('#112233');
  });
  it('draws nothing of a style of index 0 on a text box or shape', async () => {
    for (const words of ['Words', '']) {
      const { doc } = await readDocx(wordFile(inGroup(shape(words, 'rect', '', sty(' idx="0"', ' idx="0"')))), deps);
      const b = boxes(doc.objects);
      expect(b).toHaveLength(1);
      expect(b[0].fill).toBeUndefined();
      expect(b[0].look?.frame).toBeUndefined();
    }
  });
  it('keeps what a text box has of its own over its style', async () => {
    const props = '<a:noFill/><a:ln w="9525"><a:solidFill><a:srgbClr val="00FF00"/></a:solidFill></a:ln>';
    const { doc } = await readDocx(wordFile(inGroup(shape('Words', 'rect', props, sty(' idx="2"', ' idx="1"')))), deps);
    const b = boxes(doc.objects);
    expect(b[0].fill).toBeUndefined();
    expect(b[0].look?.frameColor).toBe('#00ff00');
  });
});

describe('Word groups: a Word group that is not ours is read from its shapes', () => {
  const connector = `<wps:wsp><wps:cNvPr id="4" name="Straight Arrow Connector 4"/><wps:cNvCnPr/><wps:spPr>${xf(100, 20, 100, 0)}<a:prstGeom prst="straightConnector1"><a:avLst/></a:prstGeom><a:ln w="12700"><a:solidFill><a:srgbClr val="000000"/></a:solidFill><a:tailEnd type="triangle"/></a:ln></wps:spPr><wps:bodyPr/></wps:wsp>`;
  const vml = '<w:pict><v:group id="g" style="position:absolute;width:300pt;height:100pt" coordsize="300,100"><v:rect id="r1" style="position:absolute;left:0;top:0;width:100pt;height:40pt" fillcolor="#ff0000"/></v:group></w:pict>';
  it('reads a group of shapes from the wpg choice, not the VML fallback', async () => {
    const group = groupXml(box(1, 'Mix', 'rect') + connector);
    const body = `<w:p><w:r><mc:AlternateContent><mc:Choice Requires="wpg">${drawing(group)}</mc:Choice><mc:Fallback>${vml}</mc:Fallback></mc:AlternateContent></w:r></w:p>`;
    const { doc } = await readDocx(wordFile(body), deps);
    // (the text box with its words, and the connector as an arrow: neither comes from the fallback's one red rectangle)
    expect(boxes(doc.objects).map((b) => b.runs.map((r) => r.text).join(''))).toContain('Mix');
    expect(Object.values(doc.objects).some((o): o is Drawing => o.kind === 'drawing' && o.contents.arrows.length === 1)).toBe(true);
  });
});

describe('Word groups: turns', () => {
  const grpXf = (more: string) => `<a:xfrm${more}><a:off x="0" y="0"/><a:ext cx="3810000" cy="1270000"/><a:chOff x="0" y="0"/><a:chExt cx="3810000" cy="1270000"/></a:xfrm>`;

  it('places what is in a group inside a group by the inner group\'s own turn, and says the box came in upright', async () => {
    const innerGrp = `<wpg:grpSp><wpg:nvGrpSpPr><wpg:cNvPr id="7" name="Inner"/><wpg:cNvGrpSpPr/></wpg:nvGrpSpPr><wpg:grpSpPr>${grpXf(' rot="5400000"')}</wpg:grpSpPr>${box(1, 'Inside', 'rect')}</wpg:grpSp>`;
    const { doc, warnings } = await readDocx(wordFile(para(drawing(groupXml('', grpXf(''), innerGrp)))), deps);
    // (the 100 x 40 box at the top left of the 300 x 100 group: its middle, 100 left of and 30 above the group's, is 30 right of and 100 above it
    // after a quarter turn clockwise, so at (180, -50), and its top left at (130, -70))
    const b = boxes(doc.objects);
    expect(b).toHaveLength(1);
    expect(b[0].float.x).toBeCloseTo(130, 0);
    expect(b[0].float.y).toBeCloseTo(-70, 0);
    expect(warnings.some((w) => w.includes('automatically aligned upright'))).toBe(true);
  });
  it('does not say it for a nested group that is not turned', async () => {
    const innerGrp = `<wpg:grpSp><wpg:nvGrpSpPr><wpg:cNvPr id="7" name="Inner"/><wpg:cNvGrpSpPr/></wpg:nvGrpSpPr><wpg:grpSpPr>${grpXf('')}</wpg:grpSpPr>${box(1, 'Inside', 'rect')}</wpg:grpSp>`;
    const { warnings } = await readDocx(wordFile(para(drawing(groupXml('', grpXf(''), innerGrp)))), deps);
    expect(warnings.some((w) => w.includes('automatically aligned upright'))).toBe(false);
  });
  it('says an arrow or triangle in a flipped group, and a box in a quarter-turned one, came in upright', async () => {
    const flipped = await readDocx(wordFile(inGroup(box(1, 'Arrow', 'rightArrow'), grpXf(' flipH="1"'))), deps);
    expect(flipped.warnings.some((w) => w.includes('automatically aligned upright'))).toBe(true);
    const turned = await readDocx(wordFile(inGroup(box(1, 'Plain', 'rect'), grpXf(' rot="5400000"'))), deps);
    expect(turned.warnings.some((w) => w.includes('automatically aligned upright'))).toBe(true);
  });
  it('says the text of a box in a group turned half way round came in upright, as Word turns it with the shape', async () => {
    const half = await readDocx(wordFile(inGroup(box(1, 'Words', 'rect'), grpXf(' rot="10800000"'))), deps);
    expect(half.warnings.some((w) => w.includes('automatically aligned upright'))).toBe(true);
  });
  const says = async (members: string, grp: string) => (await readDocx(wordFile(inGroup(members, grp)), deps)).warnings.some((w) => w.includes('automatically aligned upright'));
  it('says nothing for the text of a box that Word keeps upright (bodyPr upright), in a half-turned group', async () => {
    const kept = box(1, 'Words', 'rect').replace('<wps:bodyPr/>', '<wps:bodyPr upright="1"/>');
    expect(await says(kept, grpXf(' rot="10800000"'))).toBe(false);
    expect(await says(box(1, 'Words', 'rect'), grpXf(' rot="10800000"'))).toBe(true);
  });
  it('says the text of a box in a vertically flipped group came in upright, as Word turns it half way round', async () => {
    expect(await says(box(1, 'Words', 'rect'), grpXf(' flipV="1"'))).toBe(true);
  });
  it('says nothing when the half turn and the vertical flip turn the text back (a group half turned and flipped vertically)', async () => {
    expect(await says(box(1, 'Words', 'rect'), grpXf(' rot="10800000" flipV="1"'))).toBe(false);
  });
  it('counts the box\'s own half turn with its group\'s: both together are a whole turn, the text is as it was', async () => {
    const own = box(1, 'Words', 'rect').replace('<a:xfrm>', '<a:xfrm rot="10800000">');
    expect(await says(own, grpXf(' rot="10800000"'))).toBe(false);
    expect(await says(own, grpXf(''))).toBe(true);
  });
  it('says nothing for an empty box in a half-turned group, which looks the same turned', async () => {
    const empty = box(1, '', 'rect');
    const { warnings } = await readDocx(wordFile(inGroup(empty, grpXf(' rot="10800000"'))), deps);
    expect(warnings.some((w) => w.includes('automatically aligned upright'))).toBe(false);
  });
});

describe('PowerPoint groups: a group with no size on a side where its children have one', () => {
  // (the same rule as docx-read's groupSpace: the children keep their own size on that side, rather than all collapsing to nothing)
  const grp = (ext: string, chExt: string) => grouped(gx('x="0" y="0"', ext, 'x="0" y="0"', chExt));
  const SIZE = [100, 100, 300, 200];
  it('keeps a shape at its own size where the group has no height of its own', async () => {
    const got = await pptxWith(grp('cx="12700000" cy="0"', 'cx="12700000" cy="6350000"'), 'cy="6350000"');
    const sh = got.shapes.find((x) => x.kind === 'geo')!;
    expect([sh.x1, sh.y1, sh.x2, sh.y2]).toEqual(SIZE);
  });
  it('keeps a shape at its own size where the group has neither width nor height', async () => {
    const got = await pptxWith(grp('cx="0" cy="0"', 'cx="12700000" cy="6350000"'), 'cx="12700000" cy="6350000"');
    const sh = got.shapes.find((x) => x.kind === 'geo')!;
    expect([sh.x1, sh.y1, sh.x2, sh.y2]).toEqual(SIZE);
  });
  it('still scales a shape by a group\'s size over its children\'s', async () => {
    const got = await pptxWith(grp('cx="25400000" cy="12700000"', 'cx="12700000" cy="6350000"'), 'cx="25400000"');
    const sh = got.shapes.find((x) => x.kind === 'geo')!;
    expect([sh.x1, sh.y1, sh.x2, sh.y2]).toEqual([200, 200, 600, 400]);
  });
});

describe('Word groups: a group with no height of its own', () => {
  // ECMA-376 Part 1, 20.1.7.6 xfrm: a group's children are drawn in chOff/chExt's space and mapped to off/ext
  const noHeight = `<a:xfrm rot="5400000"><a:off x="0" y="0"/><a:ext cx="3810000" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="3810000" cy="1270000"/></a:xfrm>`;
  const none = '<a:xfrm><a:off x="0" y="0"/><a:chOff x="0" y="0"/><a:chExt cx="3810000" cy="1270000"/></a:xfrm>';
  // (measured in Word 16 with a file built for it: a group of a:ext cy="0" with a:chExt cy above 0 shows its shapes with no height)
  it('gives the children no height where the group\'s own is written as 0, as Word 16 does', async () => {
    const { doc } = await readDocx(wordFile(inGroup(box(1, 'Tall', 'rect', 0, 0), noHeight)), deps);
    const b = boxes(doc.objects);
    expect(b).toHaveLength(1);
    expect(b[0].h).toBeCloseTo(0, 0);
    expect(b[0].w).toBeCloseTo(100, 0);
  });
  it('turns a group with no height about the middle of the line it is', async () => {
    // a 300 pt wide group with no height, turned 90 degrees: a box 100 wide at its left end (middle 50, 0) is 100 left of the group's
    // middle (150, 0); turned a quarter, that is 100 above it: the box's middle at (150, -100), so its top left at (100, -100)
    const flat = para(drawing(groupXml(box(1, 'Tall', 'rect', 0, 0), noHeight)).replace(`<wp:extent cx="${300 * EMU}" cy="${100 * EMU}"/>`, `<wp:extent cx="${300 * EMU}" cy="0"/>`));
    const { doc } = await readDocx(wordFile(flat), deps);
    const b = boxes(doc.objects);
    expect(b).toHaveLength(1);
    expect(b[0].float.x).toBeCloseTo(100, 0);
    expect(b[0].float.y).toBeCloseTo(-100, 0);
  });
  it('keeps its shapes where the group says neither width nor height', async () => {
    const { doc } = await readDocx(wordFile(inGroup(box(1, 'Kept', 'rect', 0, 0), none)), deps);
    const b = boxes(doc.objects);
    expect(b).toHaveLength(1);
    expect(b[0].w).toBeCloseTo(100, 0);
    expect(b[0].h).toBeCloseTo(40, 0);
  });
});

// ---------------------------------------------------------------- numbers

/** A deck of one slide with a rounded rectangle on it, as the parts of a .pptx written here (an input of the PowerPoint tests below). */
async function oneShapeDeck(): Promise<Record<string, Uint8Array>> {
  const host = new Doc();
  const d = Deck.blank(host);
  d.attach();
  d.addSlide('blank');
  host.edit('x', () => { host.addShape({ kind: 'geo', geo: 'roundRect', x1: 100, y1: 100, x2: 300, y2: 200, color: '#000000', filled: true, fillColor: '#4472c4' } as Omit<Shape, 'id'>); });
  const data: DeckData = { size: d.size, master: d.master, slides: d.slides.map((s, i) => ({ id: i + 1, layout: s.layout, doc: d.docOf(i), notes: s.notes })) };
  const opts: PptxOptions = { async picture() { return null; }, async svgToPng() { return PNG; } };
  return unzipSync(await writePptx(data, opts));
}

/** The deck of oneShapeDeck with its slide's XML edited (`needle`: what the edit must have put in), read. */
async function pptxWith(edit: (xml: string) => string, needle: string) {
  const parts = await oneShapeDeck();
  const slide = 'ppt/slides/slide2.xml';
  const xml = edit(strFromU8(parts[slide]));
  expect(xml).toContain(needle);
  return readPptx(zipSync(Object.fromEntries(Object.entries({ ...parts, [slide]: strToU8(xml) }).map(([k, x]) => [k, new Uint8Array(x)])))).slides[1].contents;
}

/** An edit of the slide's XML that puts its rounded rectangle in a group (p:grpSp) with this a:xfrm's contents. */
const grouped = (xfrm: string) => (xml: string) => {
  const at = xml.indexOf('<p:sp><p:nvSpPr><p:cNvPr id="2" name="Rounded rectangle 1"/>');
  const end = xml.indexOf('</p:sp>', at) + '</p:sp>'.length;
  expect(at).toBeGreaterThan(0);
  return `${xml.slice(0, at)}<p:grpSp><p:nvGrpSpPr><p:cNvPr id="90" name="Group 90"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm>${xfrm}</a:xfrm></p:grpSpPr>${xml.slice(at, end)}</p:grpSp>${xml.slice(end)}`;
};
const gx = (off: string, ext: string, chOff: string, chExt: string) => `<a:off ${off}/><a:ext ${ext}/><a:chOff ${chOff}/><a:chExt ${chExt}/>`;

describe('emuOf: lengths that are not numbers', () => {
  it('is NaN, not Infinity, for a number hundreds of digits long', () => {
    expect(Number.isNaN(emuOf('9'.repeat(400)))).toBe(true);
    expect(Number.isNaN(emuOf(`${'9'.repeat(400)}pt`))).toBe(true);
    expect(Number.isNaN(emuOf('Infinity'))).toBe(true);
    expect(Number.isNaN(emuOf(Infinity))).toBe(true);
  });
  it('still reads ordinary lengths', () => {
    expect(emuOf('12700')).toBe(12700);
    expect(emuOf('2in')).toBe(1828800);
    expect(emuOf('-1pt')).toBe(-12700);
  });
  it('is NaN for a length past ST_Coordinate\'s range (27273042316900, ECMA-376 Part 1, 20.1.10.16), and reads that one', () => {
    expect(Number.isNaN(emuOf('1' + '0'.repeat(29)))).toBe(true);
    expect(Number.isNaN(emuOf(-1e29))).toBe(true);
    expect(emuOf('27273042316900')).toBe(27273042316900);
    expect(emuOf('-27273042316900')).toBe(-27273042316900);
    expect(Number.isNaN(emuOf('27273042316901'))).toBe(true);
  });
  const floatsOf = (doc: { objects: Record<number, DocObject> }) => boxes(doc.objects).map((b) => b.float);
  const finiteAndNear = (f: { x: number; y: number }) => Number.isFinite(f.x) && Number.isFinite(f.y) && Math.abs(f.x) < 1e7 && Math.abs(f.y) < 1e7;
  const big = '9'.repeat(400);
  it('keeps a Word group where it is when a member of it has a huge offset', async () => {
    const member = box(1, 'Kept', 'rect').replace('<a:off x="0"', `<a:off x="${big}"`);
    const { doc } = await readDocx(wordFile(inGroup(member + box(2, 'Other', 'rect', 120))), deps);
    const f = floatsOf(doc);
    expect(f).toHaveLength(2);
    expect(f.every(finiteAndNear)).toBe(true);
  });
  it('keeps a Word group where it is when a group inside it has a huge offset', async () => {
    const inner = `<wpg:grpSp><wpg:nvGrpSpPr><wpg:cNvPr id="7" name="Inner"/><wpg:cNvGrpSpPr/></wpg:nvGrpSpPr><wpg:grpSpPr><a:xfrm><a:off x="${big}" y="0"/><a:ext cx="3810000" cy="1270000"/><a:chOff x="0" y="0"/><a:chExt cx="3810000" cy="1270000"/></a:xfrm></wpg:grpSpPr>${box(1, 'Inside', 'rect')}</wpg:grpSp>`;
    const { doc } = await readDocx(wordFile(para(drawing(groupXml('', undefined, inner)))), deps);
    const f = floatsOf(doc);
    expect(f).toHaveLength(1);
    expect(f.every(finiteAndNear)).toBe(true);
  });
  it('keeps a Word group where it is when a member has an offset of 30 digits (past what a length can be)', async () => {
    const member = box(1, 'Kept', 'rect').replace('<a:off x="0"', `<a:off x="${'1' + '0'.repeat(29)}"`);
    const { doc } = await readDocx(wordFile(inGroup(member)), deps);
    const f = floatsOf(doc);
    expect(f).toHaveLength(1);
    expect(f.every(finiteAndNear)).toBe(true);
  });
  it('places a floating Word figure with a position offset of 400 digits as one with none', async () => {
    const huge = drawing(groupXml(box(1, 'Kept', 'rect'))).replace('<wp:posOffset>0</wp:posOffset>', `<wp:posOffset>${big}</wp:posOffset>`);
    expect(huge).toContain(big);
    const { doc } = await readDocx(wordFile(para(huge)), deps);
    const f = floatsOf(doc);
    expect(f).toHaveLength(1);
    expect(f.every(finiteAndNear)).toBe(true);
  });
  const inSlide = (got: { shapes: Shape[] }) => got.shapes.every((sh) => [sh.x1, sh.y1, sh.x2, sh.y2].every((n) => Number.isFinite(n) && Math.abs(n) < 1e7));
  it('reads a PowerPoint shape with an offset of 400 digits without a place past any slide', async () => {
    const got = await pptxWith((xml) => xml.replace('<a:off x="1270000"', `<a:off x="${big}"`), big);
    expect(inSlide(got)).toBe(true);
  });
  it('reads a PowerPoint shape in a group with an offset of 400 digits without a place past any slide', async () => {
    const got = await pptxWith(grouped(gx(`x="${big}" y="0"`, 'cx="12700000" cy="6350000"', 'x="0" y="0"', 'cx="12700000" cy="6350000"')), big);
    expect(got.shapes.length).toBeGreaterThan(0);
    expect(inSlide(got)).toBe(true);
  });
  it('reads a PowerPoint shape in a group with a child offset of 30 digits without a place past any slide', async () => {
    const got = await pptxWith(grouped(gx('x="0" y="0"', 'cx="12700000" cy="6350000"', `x="${big.slice(0, 30)}" y="0"`, 'cx="12700000" cy="6350000"')), big.slice(0, 30));
    expect(got.shapes.length).toBeGreaterThan(0);
    expect(inSlide(got)).toBe(true);
  });
});

describe('Watermarks: a VML rotation of none, written with a sign', () => {
  const PG = '<w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/>';
  const withRotation = (style: string) => wordFile(`<w:p><w:pPr><w:sectPr><w:headerReference w:type="default" r:id="rH1"/>${PG}</w:sectPr></w:pPr><w:r><w:t>one</w:t></w:r></w:p>`, {
    'word/_rels/document.xml.rels': `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rH1" Type="${REL}header" Target="header1.xml"/></Relationships>`,
    'word/header1.xml': `<?xml version="1.0"?><w:hdr ${NS}><w:p><w:r><w:pict><v:shape id="PowerPlusWaterMarkObject1" type="#_x0000_t136" style="position:absolute;width:400pt;height:100pt;${style}" fillcolor="silver"><v:textpath style="font-family:&quot;Calibri&quot;" string="DRAFT"/></v:shape></w:pict></w:r></w:p></w:hdr>`,
  });
  const layout = async (style: string) => (await readDocx(withRotation(style), deps)).doc.watermark?.layout;
  it('keeps a watermark turned by none horizontal, with or without a sign', async () => {
    expect(await layout('rotation:0')).toBe('horizontal');
    expect(await layout('rotation:+0')).toBe('horizontal');
    expect(await layout('rotation:-0')).toBe('horizontal');
    expect(await layout('rotation:+0.0;z-index:-1')).toBe('horizontal');
  });
  it('still reads a turned watermark as diagonal', async () => {
    expect(await layout('rotation:315')).toBe('diagonal');
    expect(await layout('rotation:+315;z-index:-1')).toBe('diagonal');
    expect(await layout('rotation:0.5')).toBe('diagonal');
  });
});

describe('DrawingML numbers with a leading plus', () => {
  // (xsd:long and xsd:decimal, which ST_Coordinate and the like are of, allow a leading plus)
  it('reads a universal measure with a plus', () => {
    expect(emuOf('+1in')).toBe(914400);
    expect(emuOf('+12700')).toBe(12700);
  });
  it('reads a connector\'s adjust value with a plus (bentConnector3 adj1)', () => {
    const sp = (v: string) => dom(`<wps:spPr>${xf(0, 0, 100, 40)}<a:prstGeom prst="bentConnector3"><a:avLst><a:gd name="adj1" fmla="val ${v}"/></a:avLst></a:prstGeom></wps:spPr>`);
    const at = (v: string) => wordShapePaths(sp(v), 100, 40, { w: 100 * EMU, h: 40 * EMU })![0].pts.map((p) => p.x);
    // the corner at 25% of the width
    expect(at('+25000')).toEqual(at('25000'));
    expect(at('+25000')).toContain(25);
  });
  it('reads a VML rotation with a plus', () => {
    expect(vmlTurn('position:absolute;rotation:+45').rot).toBe(45);
    expect(vmlTurn('rotation:+90').rot).toBe(90);
  });
  it('reads the size of a VML shape with a plus', async () => {
    // (a figure's size from its style, the width and height with a plus: the box is 100 pt wide, as it is without the plus)
    const vml = (w: string) => `<w:pict><v:shape id="s1" type="#_x0000_t75" style="position:absolute;width:${w};height:+40pt" fillcolor="#ffffff"><v:imagedata r:id="rI"/></v:shape></w:pict>`;
    const size = async (w: string) => {
      const { doc } = await readDocx(wordFile(`<w:p><w:r>${vml(w)}</w:r></w:p>`, {
        'word/_rels/document.xml.rels': `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rI" Type="${REL}image" Target="media/p.png"/></Relationships>`,
        'word/media/p.png': 'x',
      }), deps);
      return Object.values(doc.objects).map((o) => (o.kind === 'picture' ? [o.w, o.h] : null)).find(Boolean);
    };
    expect(await size('100pt')).toEqual([100, 40]);
    expect(await size('+100pt')).toEqual([100, 40]);
  });
  it('keeps a PowerPoint paragraph\'s margin and indent written with a plus (xsd:int), as the plain number', () => {
    const kept = readParaKept(dom('<a:pPr marL="+457200" indent="+228600"/>'), false);
    expect(kept?.marL).toBe('457200');
    expect(kept?.indent).toBe('228600');
    expect(readParaKept(dom('<a:pPr marL="457200" indent="-228600"/>'), false)).toMatchObject({ marL: '457200', indent: '-228600' });
    expect(readParaKept(dom('<a:pPr marL="1e3"/>'), false)?.marL).toBeUndefined();
  });
  it('keeps the exact slide size when it is written with a plus (A4 is not a whole number of points)', async () => {
    const parts = await oneShapeDeck();
    const edit = (cx: string, cy: string) => {
      const xml = strFromU8(parts['ppt/presentation.xml']).replace(/<p:sldSz cx="\d+" cy="\d+"/, `<p:sldSz cx="${cx}" cy="${cy}"`);
      expect(xml).toContain(`cx="${cx}"`);
      return readPptx(zipSync(Object.fromEntries(Object.entries({ ...parts, 'ppt/presentation.xml': strToU8(xml) }).map(([k, x]) => [k, new Uint8Array(x)]))));
    };
    expect(edit('10692130', '7560310').size.emu).toEqual({ cx: 10692130, cy: 7560310 });
    expect(edit('+10692130', '+7560310').size.emu).toEqual({ cx: 10692130, cy: 7560310 });
  });
  it('keeps a rounded rectangle\'s adjust value written with a plus', async () => {
    const parts = await oneShapeDeck();
    const slide = 'ppt/slides/slide2.xml';
    const edit = (v: string) => {
      const xml = strFromU8(parts[slide]).replace(/<a:prstGeom prst="roundRect"><a:avLst(\/>|><\/a:avLst>)/, `<a:prstGeom prst="roundRect"><a:avLst><a:gd name="adj" fmla="val ${v}"/></a:avLst>`);
      expect(xml).toContain(`val ${v}`);
      return zipSync(Object.fromEntries(Object.entries({ ...parts, [slide]: strToU8(xml) }).map(([k, x]) => [k, new Uint8Array(x)])));
    };
    const read = (v: string) => readPptx(edit(v)).slides[1].contents.shapes.find((s) => s.kind === 'geo')!;
    // (kept to write back as the plain value: the same as without the plus)
    expect(read('+30000').adjust).toEqual({ prst: 'roundRect', gd: '<a:gd name="adj" fmla="val 30000"/>' });
  });
});

describe('Word groups of shapes: their place in the stack', () => {
  const withHeight = (d: string, rh: number) => d.replace('relativeHeight="3"', `relativeHeight="${rh}"`);
  it('keeps the members of each group together when groups have the same relativeHeight, so every save numbers them the same', async () => {
    const group = (id: number, rh: number) => para(withHeight(drawing(groupXml(box(id, `A${id}`, 'rect', 0, 0) + box(id + 1, `B${id}`, 'rect', 120, 0))), rh));
    // two groups at one height (a tie, as a file saved with every figure at one height has), then one lower down in the stack
    const file = wordFile(group(10, 5) + group(20, 5) + group(30, 1));
    const { doc } = await readDocx(file, deps);
    const zs = Object.values(doc.objects).filter((o) => o.kind === 'textbox').map((o) => (o as { float: { z?: number; group?: number } }).float);
    expect(zs.length).toBe(6);
    expect(zs.every((f) => f.z !== undefined)).toBe(true);
    // (each group's members are next to each other in the stack)
    for (const g of new Set(zs.map((f) => f.group))) {
      const own = zs.filter((f) => f.group === g).map((f) => f.z!).sort((a, b) => a - b);
      expect(own[own.length - 1] - own[0]).toBe(own.length - 1);
    }
  });
});
