// @vitest-environment jsdom
//
// Word, RTF and OpenDocument lows (batch 1380): one describe block for each item taken. Every file here is built in the
// test itself (simulated, not made by Word or any other program). The shape XML is ECMA-376 Part 1 (20.1.7.6 xfrm,
// 20.1.9.15 path, 20.1.4.2.10 fillRef); the group XML is [MS-ODRAWXML] 2.4 (wpg:wgp); RTF is the 1.9.1 spec; the .doc
// structures are [MS-DOC]; OpenDocument is ODF 1.3 Part 3.

import { docMode } from './doc-mode-harness';
import { describe, it, expect } from 'vitest';
import { zipSync, unzipSync, strFromU8, strToU8 } from 'fflate';
import { readDocx, writeDocx, type DocxDeps } from '../src/io/docx';
import { readRtf, writeRtf } from '../src/io/rtf';
import { readOdt, writeOdt } from '../src/io/odt';
import { readDoc } from '../src/io/doc-binary';
import { cfbStreams, writeCfb } from '../src/io/cfb';
import { emuOf } from '../src/io/ooxml';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { writePptx, type DeckData, type PptxOptions } from '../src/io/pptx-write';
import { PICTURE_EFFECTS_NOTE } from '../src/io/picture-note';
import { compoundPathId, geoDef, type GeoStep } from '../src/design/geo';
import { bookmarkPara, bookmarksOf, removeBookmark } from '../src/document/bookmarks';
import { fieldTexts, newDocument, objectRun, paraFromStyle, runStyleOf, type DocObject, type DocText } from '../src/document/document';
import { htmlToRich } from '../src/text/html';
import { listMarkers } from '../src/text/paragraphs';
import { Doc, type ParaStyle, type Shape, type TableData, type TextRun } from '../src/model';
import type { Vec } from '../src/geom';
import { Deck } from '../src/deck/deck';
import { makeDoc } from './doc-binary-maker';

const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" '
  + 'xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" '
  + 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape" '
  + 'xmlns:wpg="http://schemas.microsoft.com/office/word/2010/wordprocessingGroup"';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/';
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 2, 0, 0, 0, 1]);
const deps: DocxDeps = { async picture() { return { png: PNG, w: 10, h: 10 }; }, async svgToPng() { return PNG; } };
const EMU = 12700;
const latin = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0));
const text = (d: Pick<DocText, 'runs'>) => d.runs.map((r) => r.text).join('');
const partOf = (file: Uint8Array, name = 'word/document.xml') => strFromU8(unzipSync(file)[name]);

/** A Word file of a body, on a Letter page with 1 in margins; `rels`: relationships of the document part. */
function wordFile(body: string, extra: Record<string, string> = {}, rels = '', sect = ''): Uint8Array {
  return zipSync({
    '[Content_Types].xml': strToU8('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/></Types>'),
    '_rels/.rels': strToU8(`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}officeDocument" Target="word/document.xml"/></Relationships>`),
    'word/_rels/document.xml.rels': strToU8(`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rels}</Relationships>`),
    'word/document.xml': strToU8(`<?xml version="1.0"?><w:document ${NS}><w:body>${body}<w:sectPr>${sect}<w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr></w:body></w:document>`),
    ...Object.fromEntries(Object.entries(extra).map(([k, v]) => [k, strToU8(v)])),
  });
}

const xf = (x: number, y: number, w: number, h: number, more = '') => `<a:xfrm${more}><a:off x="${x * EMU}" y="${y * EMU}"/><a:ext cx="${w * EMU}" cy="${h * EMU}"/></a:xfrm>`;
/** A group's own a:xfrm: at (x, y), w × h, its children's space cw × ch from 0. */
const gxf = (x: number, y: number, w: number, h: number, cw: number, ch: number, more = '') => `<a:xfrm${more}><a:off x="${x * EMU}" y="${y * EMU}"/><a:ext cx="${w * EMU}" cy="${h * EMU}"/><a:chOff x="0" y="0"/><a:chExt cx="${cw * EMU}" cy="${ch * EMU}"/></a:xfrm>`;
const FILL = '<a:solidFill><a:srgbClr val="DDEEFF"/></a:solidFill>';
const wsp = (spPr: string, words = '', style = '') => `<wps:wsp><wps:cNvPr id="5" name="Shape 5"/><wps:cNvSpPr/><wps:spPr>${spPr}</wps:spPr>${style}${words ? `<wps:txbx><w:txbxContent><w:p><w:r><w:t>${words}</w:t></w:r></w:p></w:txbxContent></wps:txbx>` : ''}<wps:bodyPr/></wps:wsp>`;
const rect = (x: number, y: number, w: number, h: number, words = 'Box') => wsp(`${xf(x, y, w, h)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>${FILL}`, words);
const inGroup = (members: string, grp = gxf(0, 0, 300, 100, 300, 100)) => `<w:p><w:r><w:drawing><wp:anchor distT="0" distB="0" distL="114300" distR="114300" simplePos="0" relativeHeight="3" behindDoc="0" locked="0" layoutInCell="1" allowOverlap="1">`
  + `<wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="column"><wp:posOffset>0</wp:posOffset></wp:positionH><wp:positionV relativeFrom="paragraph"><wp:posOffset>0</wp:posOffset></wp:positionV>`
  + `<wp:extent cx="${300 * EMU}" cy="${100 * EMU}"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:wrapTopAndBottom/><wp:docPr id="9" name="Group 9"/><wp:cNvGraphicFramePr/>`
  + `<a:graphic><a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingGroup"><wpg:wgp><wpg:cNvGrpSpPr/><wpg:grpSpPr>${grp}</wpg:grpSpPr>${members}</wpg:wgp></a:graphicData></a:graphic></wp:anchor></w:drawing></w:r></w:p>`;
const subgroup = (grp: string, members: string) => `<wpg:grpSp><wpg:cNvPr id="7" name="Inner"/><wpg:cNvGrpSpPr/><wpg:grpSpPr>${grp}</wpg:grpSpPr>${members}</wpg:grpSp>`;

type Box = Extract<DocObject, { kind: 'textbox' }>;
const boxes = (objs: Record<number, DocObject>) => Object.values(objs).filter((o): o is Box => o.kind === 'textbox');

/** A document with these paragraphs, each its runs and style. */
function docOf(paras: { runs: TextRun[]; ps?: Partial<ParaStyle> }[], objects: Record<number, DocObject> = {}): DocText {
  const d = newDocument();
  const N = runStyleOf(d.styles.Normal);
  const runs: TextRun[] = [];
  paras.forEach((p, i) => { if (i) runs.push({ ...N, text: '\n' }); for (const r of p.runs) runs.push({ ...N, ...r }); });
  return { ...d, runs, paras: paras.map((p) => paraFromStyle(d.styles.Normal, (p.ps ?? {}) as never)), objects };
}
const obj = (id: number): TextRun => objectRun(id, {});
const oneCell = (words = 'A'): TableData => ({ cols: [60, 60], head: 0, lines: 'grid', rows: [[{ runs: [{ text: words }] }, { runs: [{ text: 'B' }] }]] });
const captioned = (name = 'Figure'): DocText => docOf([
  { runs: [{ text: 'See ' }, obj(2), { text: '.' }] },
  { runs: [{ text: `${name} ` }, obj(1), { text: ' Benzene' }] },
], { 1: { kind: 'seq', name }, 2: { kind: 'ref', target: 1 } });
/** What the first live reference in a document shows, or null when there is none. */
const liveRef = (d: DocText): string | null => {
  const id = Object.keys(d.objects).map(Number).find((k) => d.objects[k].kind === 'ref');
  return id === undefined ? null : fieldTexts(d).get(id) ?? '';
};

/** Whether a point is filled by the winding rule, which the program's canvas fills by, in a shape's outline w × h. */
function filledAt(steps: GeoStep[], x: number, y: number): boolean {
  let wind = 0, at: Vec = { x: 0, y: 0 }, from = at;
  const line = (to: Vec) => {
    if ((at.y <= y) !== (to.y <= y)) { const cx = at.x + ((y - at.y) / (to.y - at.y)) * (to.x - at.x); if (cx > x) wind += to.y > at.y ? 1 : -1; }
    at = to;
  };
  for (const s of steps) {
    if (s[0] === 'M') { at = from = { x: s[1], y: s[2] }; continue; }
    if (s[0] === 'Z') { line(from); continue; }
    line(s[0] === 'C' ? { x: s[5], y: s[6] } : { x: s[1] as number, y: s[2] as number });
  }
  return wind !== 0;
}

// ---------------------------------------------------------------- Word shapes

/** A square of a:path points (EMU of a pt), clockwise or not. */
const square = (x: number, y: number, s: number, back = false) => {
  const pts = [[x, y], [x + s, y], [x + s, y + s], [x, y + s]];
  if (back) pts.reverse();
  return pts.map(([a, b], i) => `<a:${i ? 'lnTo' : 'moveTo'}><a:pt x="${a * EMU}" y="${b * EMU}"/></a:${i ? 'lnTo' : 'moveTo'}>`).join('') + '<a:close/>';
};
const freeform = (path: string, words = '') => wsp(`${xf(0, 0, 60, 60)}<a:custGeom><a:avLst/><a:gdLst/><a:ahLst/><a:cxnLst/><a:rect l="0" t="0" r="r" b="b"/><a:pathLst><a:path w="${60 * EMU}" h="${60 * EMU}">${path}</a:path></a:pathLst></a:custGeom>${FILL}`, words);

describe('Word ▸ a freeform with a hole', () => {
  it('opens as one shape with its hole empty, whichever way round the hole is drawn, and an island in it filled', async () => {
    for (const back of [false, true]) {
      for (const words of ['', 'Ring']) {
        const { doc } = await readDocx(wordFile(inGroup(freeform(square(0, 0, 60) + square(10, 10, 40, back) + square(25, 25, 10), words))), deps);
        const b = boxes(doc.objects);
        expect(b).toHaveLength(1);
        const body = geoDef(b[0].geo!).draw(60, 60).body;
        expect([filledAt(body, 5, 30), filledAt(body, 15, 30), filledAt(body, 30, 30)]).toEqual([true, false, true]);
        // (and saved and opened again)
        const again = boxes((await readDocx(await writeDocx(doc, deps))).doc.objects);
        expect(again.map((x) => x.geo)).toEqual([b[0].geo]);
      }
    }
  });
  it('keeps two outlines side by side both filled', async () => {
    const { doc } = await readDocx(wordFile(inGroup(freeform(square(0, 0, 20) + square(40, 40, 20, true)))), deps);
    const body = geoDef(boxes(doc.objects)[0].geo!).draw(60, 60).body;
    expect([filledAt(body, 10, 10), filledAt(body, 50, 50), filledAt(body, 30, 30)]).toEqual([true, true, false]);
  });
  it('is written to a ChemDraw file with the hole painted white over the fill, as an icon\'s is', () => {
    const curve = (x: number, y: number, s: number): Vec[] => { const c = [[x, y], [x + s, y], [x + s, y + s], [x, y + s], [x, y]].map(([a, b]) => ({ x: a, y: b })); return c.flatMap((p, i) => (i ? [c[i - 1], p, p] : [p])); };
    const geo = compoundPathId([curve(0, 0, 60), curve(20, 20, 20)], { x1: 0, y1: 0, x2: 60, y2: 60 });
    const d = new Doc();
    d.edit('x', () => { d.addShape({ kind: 'geo', geo, x1: 100, y1: 100, x2: 160, y2: 160, filled: true, color: '#336699' } as never); });
    const xml = writeCdxml(d);
    // (colors 0 and 1 of a CDXML file are always black and white; its own table's start at 2)
    const curves = [...xml.matchAll(/<curve\b[^>]*FillType="Solid"[^>]*>/g)].map((m) => m[0]);
    expect(curves.map((c) => [/BoundingBox="([^"]+)"/.exec(c)![1], /color="(\d+)"/.exec(c)![1] === '1'])).toEqual([['100.00 100.00 160.00 160.00', false], ['120.00 120.00 140.00 140.00', true]]);
    // (and it is the same shape when the file is opened here again)
    const back = [...readCdxml(xml).doc.shapes.values()].filter((x) => x.kind === 'geo');
    expect(back.map((x) => x.geo)).toEqual([geo]);
  });
});

describe('Word ▸ a group inside a group with its own turn or flip', () => {
  const place = async (inner: string, outer?: string) => {
    const { doc } = await readDocx(wordFile(inGroup(inner, outer)), deps);
    return boxes(doc.objects).map((b) => ({ x: Math.round(b.float.x), y: Math.round(b.float.y) || 0, w: Math.round(b.w), h: Math.round(b.h ?? 0) }));
  };
  it('puts what is in it where the flip does', async () => {
    // a 100 x 100 group at (100, 0), flipped: a 20 x 20 box at its left edge is at its right edge, 180 to 200
    expect(await place(subgroup(gxf(100, 0, 100, 100, 100, 100, ' flipH="1"'), rect(0, 0, 20, 20)))).toEqual([{ x: 180, y: 0, w: 20, h: 20 }]);
  });
  it('puts what is in it where a quarter turn does', async () => {
    // (the same box, its middle 40 left of and 40 above the group's, (150, 50): a quarter turn clockwise puts it 40 right of and 40 above it)
    expect(await place(subgroup(gxf(100, 0, 100, 100, 100, 100, ' rot="5400000"'), rect(0, 0, 20, 20)))).toEqual([{ x: 180, y: 0, w: 20, h: 20 }]);
  });
  it('does so with the turn of the group round it as well: two half turns leave it where it was', async () => {
    const half = ' rot="10800000"';
    // (turned about the inner group's middle (150, 50), then about the outer's, the same point)
    expect(await place(subgroup(gxf(100, 0, 100, 100, 100, 100, half), rect(0, 0, 20, 20)), gxf(0, 0, 300, 100, 300, 100, half))).toEqual([{ x: 100, y: 0, w: 20, h: 20 }]);
  });
});

describe('Word ▸ a shape whose style asks for one of the theme\'s background fills', () => {
  // (a:fillRef idx 1001 is the first of a:bgFillStyleLst, 1002 the second: ECMA-376 Part 1, 20.1.4.2.10)
  const theme = `<?xml version="1.0"?><a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="Example"><a:themeElements><a:clrScheme name="x"><a:dk1><a:srgbClr val="000000"/></a:dk1><a:lt1><a:srgbClr val="FFFFFF"/></a:lt1><a:dk2><a:srgbClr val="111111"/></a:dk2><a:lt2><a:srgbClr val="EEEEEE"/></a:lt2><a:accent1><a:srgbClr val="4472C4"/></a:accent1></a:clrScheme>`
    + `<a:fontScheme name="x"><a:majorFont><a:latin typeface="Arial"/></a:majorFont><a:minorFont><a:latin typeface="Arial"/></a:minorFont></a:fontScheme><a:fmtScheme name="x"><a:fillStyleLst/><a:lnStyleLst/><a:effectStyleLst/><a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:srgbClr val="ABCDEF"/></a:solidFill><a:noFill/><a:blipFill/></a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>`;
  const read = (idx: number) => readDocx(wordFile(inGroup(wsp(`${xf(0, 0, 100, 40)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>`, 'Words', `<wps:style><a:lnRef idx="0"><a:srgbClr val="000000"/></a:lnRef><a:fillRef idx="${idx}"><a:srgbClr val="FF8800"/></a:fillRef><a:effectRef idx="0"><a:srgbClr val="000000"/></a:effectRef><a:fontRef idx="minor"/></wps:style>`)),
    { 'word/theme/theme1.xml': theme }, `<Relationship Id="rId9" Type="${REL}theme" Target="theme/theme1.xml"/>`), deps);
  it('is filled with it: the style\'s own color where the theme\'s fill takes one, else the theme\'s', async () => {
    expect(boxes((await read(1001)).doc.objects)[0].fill).toBe('#ff8800');
    expect(boxes((await read(1002)).doc.objects)[0].fill).toBe('#abcdef');
  });
  it('has no fill, and no note, for one that is none; and a note for a picture', async () => {
    const said = (w: string[]) => w.some((x) => x.includes('Some fills on Word text boxes'));
    const none = await read(1003), blip = await read(1004);
    expect(boxes(none.doc.objects)[0].fill).toBeUndefined();
    expect(said(none.warnings)).toBe(false);
    expect(said(blip.warnings)).toBe(true);
  });
});

describe('Word ▸ a shape with text and no geometry at all', () => {
  it('opens as a box, and says so', async () => {
    const { doc, warnings } = await readDocx(wordFile(inGroup(wsp(`${xf(0, 0, 100, 40)}${FILL}`, 'Words'))), deps);
    expect(boxes(doc.objects)).toHaveLength(1);
    expect(warnings.join(' ')).toContain('Some Word shapes came in as boxes.');
    const plain = await readDocx(wordFile(inGroup(rect(0, 0, 100, 40))), deps);
    expect(plain.warnings.join(' ')).not.toContain('came in as boxes');
  });
});

describe('Office files ▸ a length written as no Office file writes one', () => {
  // (ST_CoordinateUnqualified is a whole number: ECMA-376 Part 1, 20.1.10.16)
  it('is no number in hexadecimal or with an exponent, and is as before otherwise', () => {
    expect(emuOf('0x1F')).toBeNaN();
    expect(emuOf('1e5')).toBeNaN();
    expect(emuOf('12700')).toBe(12700);
    expect(emuOf('-12700')).toBe(-12700);
  });
});

// ---------------------------------------------------------------- .doc

describe('.doc ▸ links after many fields that never end', () => {
  it('keeps their addresses, and shows none of their codes', () => {
    const link = '\x13 HYPERLINK "https://example.org/" \x14Go\x15';
    const { doc } = readDoc(makeDoc([{ text: `${'\x13 A \x14'.repeat(70)}${link} after\r` }]));
    expect(doc.runs.find((r) => r.link)).toMatchObject({ link: 'https://example.org/', text: 'Go' });
    expect(text(doc)).not.toContain('HYPERLINK');
  });
});

describe('.doc ▸ a bookmark in a footnote', () => {
  // [MS-DOC] FibRgFcLcb97 entries 21 (fcSttbfBkmk) and 22 (fcPlcfBkf); the footnotes' characters come after the text's (2.4.1)
  const u16 = (n: number) => [n & 255, (n >> 8) & 255];
  const u32 = (n: number) => [...u16(n & 0xffff), ...u16(n >>> 16)];
  it('is on the note\'s paragraph, so a link to it goes to the note; a hidden one nothing goes to is left out', () => {
    const main = 'First\rText\x02 and \x13 HYPERLINK \\l "InNote" \x14a link\x15\r', note = 'One\rTwo';
    const marks: [string, number][] = [['InNote', main.length + 2 + 4], ['_Toc5', main.length + 2]];
    const streams = cfbStreams(makeDoc([{ text: main }], [{ at: main.indexOf('\x02'), text: note }]));
    const wd = streams.get('WordDocument')!.slice();
    const key = streams.has('1Table') ? '1Table' : '0Table';
    const tbl = streams.get(key)!;
    const names = [...u16(0xffff), ...u16(marks.length), ...u16(0), ...marks.flatMap(([n]) => [...u16(n.length), ...[...n].flatMap((c) => u16(c.charCodeAt(0)))])];
    const bkf = [...marks.flatMap(([, cp]) => u32(cp)), ...u32(main.length + 20), ...marks.flatMap((_, i) => [...u16(i), ...u16(0)])];
    const fcl = 34 + (wd[32] | (wd[33] << 8)) * 2 + 2 + 22 * 4 + 2;
    wd.set([...u32(tbl.length), ...u32(names.length), ...u32(tbl.length + names.length), ...u32(bkf.length)], fcl + 8 * 21);
    const { doc } = readDoc(writeCfb([...streams].map(([k, v]): [string, Uint8Array] => [k, k === 'WordDocument' ? wd : k === key ? Uint8Array.from([...tbl, ...names, ...bkf]) : v])));
    const got = Object.values(doc.objects).find((o) => o.kind === 'note');
    expect(got?.kind === 'note' && got.paras?.map((p) => p.marks ?? null)).toEqual([null, ['InNote']]);
    expect(bookmarkPara(doc, 'InNote')).toBe(1);
  });
});

// ---------------------------------------------------------------- RTF

describe('RTF ▸ a cross-reference to a caption', () => {
  it('is a live reference again when a saved file is opened, also one before the caption', async () => {
    for (const name of ['Figure', 'Compound']) {
      const back = readRtf(await writeRtf(captioned(name), {})).doc;
      expect(liveRef(back)).toBe(name === 'Compound' ? '1' : 'Figure 1');
      expect(text(back)).not.toContain('REF');
    }
  });
  it('keeps the text it showed where that is not the caption\'s label and number', () => {
    // (a REF to a bookmark round the whole caption, as Word's Insert Cross-reference makes for Entire caption)
    const rtf = String.raw`{\rtf1\ansi See {\field{\*\fldinst{ REF _Ref7 \\h }}{\fldrslt{Figure 1 Benzene}}}.\par {\*\bkmkstart _Ref7}Figure {\field{\*\fldinst{ SEQ Figure \\* ARABIC }}{\fldrslt{1}}} Benzene{\*\bkmkend _Ref7}\par}`;
    const { doc } = readRtf(latin(rtf));
    expect(liveRef(doc)).toBeNull();
    expect(text(doc)).toContain('See Figure 1 Benzene.');
  });
  // (a caption whose number a reference can go to, after a paragraph with a reference that shows `shown`)
  const refTo = (shown: string) => readRtf(latin(String.raw`{\rtf1\ansi See {\field{\*\fldinst{ REF _Ref7 \\h }}{\fldrslt ${shown}}} here.\par {\*\bkmkstart _Ref7}Figure {\field{\*\fldinst{ SEQ Figure \\* ARABIC }}{\fldrslt{1}}}{\*\bkmkend _Ref7} Benzene\par}`)).doc;
  it('keeps each part of that text in its own look, with a tracked change in it', () => {
    const doc = refTo(String.raw`{Figure 1 }{\i Benzene}{\b  (top)}`);
    expect(text(doc)).toContain('See Figure 1 Benzene (top) here.');
    const look = (t: string) => { const r = doc.runs.find((x) => x.text.includes(t))!; return [!!r.bold, !!r.italic]; };
    expect([look('Figure 1'), look('Benzene'), look('(top)')]).toEqual([[false, false], [false, true], [true, false]]);
    const tracked = refTo(String.raw`{Figure }{\deleted 1}`);
    expect(liveRef(tracked)).toBeNull();
    expect(tracked.runs.find((r) => r.text.startsWith('1'))!.rev).toBeTruthy();
  });
  it('keeps the order of what it shows when a field, a line break or a note stands in it', () => {
    expect(text(refTo(String.raw`{Figure 1 }{\field{\*\fldinst{ QUOTE x }}{\fldrslt{and}}}{ more}`))).toContain('See Figure 1 and more here.');
    expect(text(refTo(String.raw`{Figure 1}\line{ more}`))).toContain('See Figure 1\n more here.');
    expect(text(refTo(String.raw`{Figure 1}{\super\chftn{\footnote A note}}{ more}`))).toMatch(/See Figure 1\ufffc more here\./);
  });
});

describe('RTF ▸ a drop-down form field', () => {
  // (RTF 1.9.1, Form Fields: \fftype2 a list box, \ffres the entry chosen, each {\*\ffl} an entry)
  it('opens as one with its entries and its choice, and is saved as one', async () => {
    const rtf = String.raw`{\rtf1\ansi Solvent: {\field{\*\fldinst FORMDROPDOWN {\*\formfield{\fftype2\ffres1\ffhaslistbox1{\*\ffname Solvent}{\*\ffl Water}{\*\ffl Ethanol}{\*\ffl Hexane}}}}{\fldrslt }}\par}`;
    const { doc } = readRtf(latin(rtf));
    const want = { kind: 'form', type: 'drop', items: ['Water', 'Ethanol', 'Hexane'], value: 'Ethanol' };
    expect(Object.values(doc.objects)).toEqual([expect.objectContaining(want)]);
    expect(Object.values(readRtf(await writeRtf(doc, {})).doc.objects)).toEqual([expect.objectContaining(want)]);
  });
});

describe('RTF ▸ the DOS character sets \\pc and \\pca', () => {
  it('reads bytes past 127 as code page 437 and 850', () => {
    // IBM code pages 437 and 850: 0x82 is e-acute in both; 0x9B is the cent sign in 437 and o with a stroke in 850
    expect(text(readRtf(latin("{\\rtf1\\pc \x82\\'9b}")).doc)).toBe('é¢');
    expect(text(readRtf(latin("{\\rtf1\\pca \x82\\'9b}")).doc)).toBe('éø');
    // (a code page the file names itself wins)
    expect(text(readRtf(latin("{\\rtf1\\pc\\ansicpg1252 \\'e9}")).doc)).toBe('é');
  });
});

describe('RTF ▸ a paragraph marked as in a table (\\intbl) with no table row round it', () => {
  it('stays after the table before it, with its list numbers and bookmarks', () => {
    const item = (n: number, mark = '') => String.raw`\pard\intbl\ls1{\listtext ${n}.\tab}${mark}Item\par `;
    // (a list from 5: RTF 1.9.1, List Tables, \levelstartat)
    const lists = String.raw`{\*\listtable{\list\listtemplateid1{\listlevel\levelnfc0\levelstartat5{\leveltext\'02\'00.;}{\levelnumbers\'01;}\fi-360\li720}\listid5}}{\*\listoverridetable{\listoverride\listid5\listoverridecount0\ls1}}`;
    const rtf = String.raw`{\rtf1\ansi${lists}\trowd\cellx1000\pard\intbl A\cell\row ${item(5, String.raw`{\*\bkmkstart Later}{\*\bkmkend Later}`)}${item(6)}\pard Last\par}`;
    const { doc } = readRtf(latin(rtf));
    expect(Object.values(doc.objects).filter((o) => o.kind === 'table')).toHaveLength(1);
    expect(text(doc).split('\n').slice(1, 4)).toEqual(['Item', 'Item', 'Last']);
    expect(listMarkers(doc.paras).slice(1, 3)).toEqual(['5.', '6.']);
    expect(bookmarkPara(doc, 'Later')).toBe(1);
  });
});

// ---------------------------------------------------------------- OpenDocument

describe('OpenDocument ▸ caption numbers and cross-references', () => {
  // (text:sequence and text:sequence-ref, ODF 1.3 Part 3, 7.4 and 7.7; text:formula's ooow: namespace as LibreOffice writes and reads it)
  it('are saved as live fields and are live again when the file is opened', async () => {
    const file = await writeOdt(captioned());
    const xml = partOf(file, 'content.xml');
    expect(xml).toContain('<text:sequence-decl text:display-outline-level="0" text:name="Figure"/>');
    expect(xml).toMatch(/<text:sequence text:name="Figure" text:ref-name="seq1" text:formula="ooow:Figure\+1" style:num-format="1">1<\/text:sequence>/);
    expect(xml).toContain('<text:sequence-ref text:ref-name="seq1" text:reference-format="category-and-value">Figure 1</text:sequence-ref>');
    expect(liveRef(readOdt(file).doc)).toBe('Figure 1');
    expect(liveRef(readOdt(await writeOdt(captioned('Compound'))).doc)).toBe('1');
  });
  it('are written as text where the numbers would not count the same in another program', async () => {
    const t = captioned();
    t.objects[1] = { kind: 'seq', name: 'Figure', switches: '\\r 7', text: '7' };
    const file = await writeOdt(t);
    expect(partOf(file, 'content.xml')).not.toContain('<text:sequence');
    expect(text(readOdt(file).doc)).toBe('See Figure 7.\nFigure 7 Benzene');
  });
  it('show the numbers the file shows, whichever of a label\'s numbers count by one', async () => {
    const seq = (n: number) => `<text:sequence text:name="Figure" text:formula="ooow:Figure+1" style:num-format="1">${n}</text:sequence>`;
    const files = unzipSync(await writeOdt(docOf([{ runs: [{ text: 'Here' }] }])));
    for (const shown of [[1, 3, 2], [4, 5, 1], [1, 2, 4, 5, 3]]) {
      const xml = strFromU8(files['content.xml']).replace(/<text:p\b[\s\S]*<\/text:p>/, shown.map((n) => `<text:p>Figure ${seq(n)}</text:p>`).join(''));
      const { doc } = readOdt(zipSync({ ...files, 'content.xml': strToU8(xml) }));
      const now = fieldTexts(doc);
      const got = (d: DocText, f = fieldTexts(d)) => d.runs.map((r) => (r.obj !== undefined ? f.get(r.obj) : r.text)).join('').split('\n');
      expect(got(doc, now)).toEqual(shown.map((n) => `Figure ${n}`));
      expect(got(readOdt(await writeOdt(doc)).doc)).toEqual(shown.map((n) => `Figure ${n}`));
    }
  });
  it('keep the text they show for a chapter\'s number, a formula of their own, or a reference of another kind', async () => {
    const files = unzipSync(await writeOdt(captioned()));
    const xml = strFromU8(files['content.xml']);
    const with_ = (f: (x: string) => string) => readOdt(zipSync({ ...files, 'content.xml': strToU8(f(xml)) })).doc;
    const chapter = with_((x) => x.replace('style:num-format="1">1<', 'style:num-format="1">2.1<').replace('>Figure 1<', '>Figure 2.1<'));
    expect(text(chapter)).toBe('See Figure 2.1.\nFigure 2.1 Benzene');
    const page = with_((x) => x.replace('text:reference-format="category-and-value">Figure 1<', 'text:reference-format="page">12<'));
    expect(text(page)).toContain('See 12.');
    expect(liveRef(page)).toBeNull();
  });
});

// ---------------------------------------------------------------- saving as Word

describe('Word ▸ a bookmark whose name Word does not take', () => {
  it('is saved under one it does, the same in the links to it, and never another bookmark\'s', async () => {
    const long = 'L'.repeat(50);
    const t = docOf([
      { runs: [{ text: 'First', link: '#1 place' }], ps: { marks: ['1 place'] } },
      { runs: [{ text: 'Second', link: '#B_1_place' }], ps: { marks: ['B_1_place'] } },
      { runs: [{ text: 'Third', link: `#${long}` }, obj(1)], ps: { marks: [long, `${long}x`] } },
    ], { 1: { kind: 'field', code: 'pageref', target: '1 place' } });
    const xml = partOf(await writeDocx(t, deps));
    const names = [...xml.matchAll(/<w:bookmarkStart w:id="\d+" w:name="([^"]+)"/g)].map((m) => m[1]);
    expect(names).toHaveLength(4);
    expect(new Set(names.map((n) => n.toLowerCase())).size).toBe(4);
    for (const n of names) expect(n).toMatch(/^[A-Za-z_]\S{0,39}$/);
    const anchors = [...xml.matchAll(/w:anchor="([^"]+)"/g)].map((m) => m[1]);
    expect(anchors).toEqual([names[0], 'B_1_place', names[2]]);
    expect(xml).toContain(` PAGEREF ${names[0]} \\h `);
  });
  it('is saved in reasonable time for very many like names', async () => {
    const t = docOf([{ runs: [{ text: 'Many' }], ps: { marks: Array.from({ length: 20000 }, (_, i) => `${'x'.repeat(45)} ${i}`) } }]);
    const t0 = performance.now();
    const xml = partOf(await writeDocx(t, deps));
    expect(performance.now() - t0).toBeLessThan(20000);
    expect(new Set([...xml.matchAll(/w:name="([^"]+)"/g)].map((m) => m[1])).size).toBeGreaterThanOrEqual(20000);
  }, 60000);
});

describe('Word ▸ a bookmark in a footnote', () => {
  it('is saved with the note and found again', async () => {
    const t = docOf([{ runs: [{ text: 'Text' }, obj(1)] }], { 1: { kind: 'note', runs: [{ text: 'A note' }], paras: [{ marks: ['InNote'] }] } });
    const { doc } = await readDocx(await writeDocx(t, deps));
    expect(bookmarksOf(doc).map((b) => b.name)).toEqual(['InNote']);
  });
});

describe('Word ▸ index entries and citations marked on a table', () => {
  const marks = { xe: [{ main: 'benzene $& ring' }], ta: [{ short: 'Example Act', long: 'Example Act', cat: 1 }] };
  const firstCell = (xml: string) => xml.slice(xml.indexOf('<w:tc>'), xml.indexOf('</w:tc>'));
  it('are saved in its first cell, with no paragraph added, and are listed again', async () => {
    const t = docOf([{ runs: [obj(1)], ps: marks as never }, { runs: [{ text: 'After' }] }], { 1: { kind: 'table', table: oneCell() } });
    const file = await writeDocx(t, deps);
    expect(firstCell(partOf(file))).toMatch(/ XE &quot;benzene \$&amp; ring&quot;[\s\S]* TA /);
    const { doc } = await readDocx(file);
    expect(text(doc)).toBe(text(t));
    const table = Object.values(doc.objects).find((o) => o.kind === 'table');
    expect(table?.kind === 'table' && table.table.rows[0][0].paras?.[0]).toMatchObject({ xe: marks.xe, ta: [{ short: 'Example Act' }] });
  });
  it('are so for a table drawn as a figure too, and are on its paragraph again', async () => {
    const contents = { atoms: [], bonds: [], captions: [], arrows: [], shapes: [{ id: 1, kind: 'table' as const, x1: 0, y1: 0, x2: 120, y2: 40, table: oneCell() }] };
    const t = docOf([{ runs: [obj(1)], ps: marks as never }, { runs: [{ text: 'After' }] }], { 1: { kind: 'drawing', contents } });
    const file = await writeDocx(t, deps);
    expect(firstCell(partOf(file))).toContain(' XE ');
    const { doc } = await readDocx(file);
    expect(doc.paras[0]).toMatchObject({ xe: marks.xe, ta: [{ short: 'Example Act' }] });
    expect(Object.values(doc.objects).map((o) => o.kind)).toEqual(['drawing']);
  });
  it('are kept in an RTF file as well', async () => {
    const t = docOf([{ runs: [obj(1)], ps: marks as never }, { runs: [{ text: 'After' }] }], { 1: { kind: 'table', table: oneCell() } });
    const { doc } = readRtf(await writeRtf(t, {}));
    const table = Object.values(doc.objects).find((o) => o.kind === 'table');
    expect(table?.kind === 'table' && table.table.rows[0][0].paras?.[0].xe).toEqual(marks.xe);
  });
});

describe('Saving ▸ a picture whose removed background or sharpening can not be worked in', () => {
  const src = `data:image/png;base64,${btoa(String.fromCharCode(...PNG))}`;
  const failing = { null: async () => null, throwing: async () => { throw new Error('no'); } };
  it('is said in a Word file', async () => {
    for (const bakePicture of Object.values(failing)) {
      const notes: string[] = [];
      await writeDocx(docOf([{ runs: [obj(1)] }], { 1: { kind: 'picture', src, w: 20, h: 10, fx: { sharpen: 0.5 } } as never }), { ...deps, bakePicture, warn: (n) => notes.push(n) });
      expect(notes).toEqual([PICTURE_EFFECTS_NOTE]);
    }
  });
  it('is said in a PowerPoint file, and not when it is worked in', async () => {
    const host = new Doc();
    const d = Deck.blank(host);
    d.attach();
    d.addSlide('blank');
    host.edit('x', () => { host.addShape({ kind: 'picture', src, x1: 100, y1: 100, x2: 200, y2: 150, fx: { sharpen: 0.5 } } as Omit<Shape, 'id'>); });
    const data: DeckData = { size: d.size, master: d.master, slides: d.slides.map((s, i) => ({ id: i + 1, layout: s.layout, doc: d.docOf(i), notes: s.notes })) };
    const save = async (bakePicture: PptxOptions['bakePicture']) => {
      const notes: string[] = [];
      await writePptx(data, { async picture() { return null; }, async svgToPng() { return PNG; }, bakePicture, notes });
      return notes;
    };
    expect(await save(failing.null)).toContain(PICTURE_EFFECTS_NOTE);
    expect(await save(async () => PNG)).not.toContain(PICTURE_EFFECTS_NOTE);
  });
});

// ---------------------------------------------------------------- bookmarks

describe('Bookmarks ▸ in headers and footers', () => {
  const withHeader = (): DocText => {
    const t = docOf([{ runs: [{ text: 'Body' }] }, { runs: [{ text: 'Later' }] }], { 1: { kind: 'table', table: { ...oneCell(), rows: [[{ runs: [{ text: 'A' }], paras: [{ marks: ['InCell'] }] }, { runs: [{ text: 'B' }] }]] } } });
    t.hf = { ...t.hf, bodies: { header: { runs: [{ text: 'Head\n' }, obj(1)], paras: [{ marks: ['Head'] }, {}] } } };
    t.paras[1] = { ...t.paras[1], section: { kind: 'nextPage', hf: { ...t.hf, bodies: { footer: { runs: [{ text: 'Foot' }], paras: [{ marks: ['Foot'] }] } } } } as never };
    return t;
  };
  it('are found, a table\'s there too, at the start of their section, and can be deleted', () => {
    const t = withHeader();
    expect(bookmarksOf(t).map((b) => [b.name, b.para])).toEqual([['Head', 0], ['InCell', 0], ['Foot', 1]]);
    expect([bookmarkPara(t, 'head'), bookmarkPara(t, 'INCELL'), bookmarkPara(t, 'Foot'), bookmarkPara(t, 'None')]).toEqual([0, 0, 1, -1]);
    for (const name of ['Head', 'InCell', 'Foot']) expect(bookmarkPara(removeBookmark(t, name), name)).toBe(-1);
    expect(bookmarkPara(t, 'Head')).toBe(0);
  });
  it('are kept when a Word file is opened, and saved again', async () => {
    const header = `<?xml version="1.0"?><w:hdr ${NS}><w:p><w:bookmarkStart w:id="1" w:name="Head"/><w:bookmarkEnd w:id="1"/><w:bookmarkStart w:id="2" w:name="_Toc9"/><w:bookmarkEnd w:id="2"/><w:r><w:t>Example</w:t></w:r></w:p></w:hdr>`;
    const file = wordFile('<w:p><w:r><w:t>Body</w:t></w:r></w:p>', { 'word/header1.xml': header }, `<Relationship Id="rId8" Type="${REL}header" Target="header1.xml"/>`, '<w:headerReference w:type="default" r:id="rId8"/>');
    const { doc } = await readDocx(file);
    expect(bookmarksOf(doc).map((b) => b.name)).toEqual(['Head']);
    expect(bookmarksOf((await readDocx(await writeDocx(doc, deps))).doc).map((b) => b.name)).toEqual(['Head']);
  });
});

describe('Go To ▸ a bookmark in a table\'s cell or a text box', () => {
  it('puts the cursor in it, at the bookmark\'s paragraph', async () => {
    const table: TableData = { cols: [60, 60], head: 0, lines: 'grid', rows: [[{ runs: [{ text: 'A' }] }, { runs: [{ text: 'B\nC' }], paras: [{}, { marks: ['InCell'] }] }]] };
    const { dm, f } = await docMode(docOf([{ runs: [{ text: 'Before' }] }, { runs: [obj(1)] }, { runs: [obj(2), { text: 'End' }], ps: { marks: ['Plain'] } }], {
      1: { kind: 'table', table },
      2: { kind: 'textbox', runs: [{ text: 'One\nTwo' }], paras: [{}, { marks: ['InBox'] }], w: 100, float: { x: 0, y: 0, wrap: 'square' } } as never,
    }));
    expect(dm.goToPlace('#InCell')).toBe(true);
    expect(f.box).toMatchObject({ id: 1, cell: { r: 0, c: 1 } });
    expect(f.textEd.start).toBe(2);
    expect(dm.goToPlace('#InBox')).toBe(true);
    expect(f.box?.id).toBe(2);
    expect(f.textEd.start).toBe(4);
    expect(dm.goToPlace('#Plain')).toBe(true);
    expect(f.box ?? null).toBeNull();
  }, 60000);
});

// ---------------------------------------------------------------- pasting

describe('Paste ▸ a lettered or Roman-numbered list from Word', () => {
  // (Word's own HTML: paragraphs with mso-list, the number in front)
  const item = (marker: string, level = 1, list = 'l0') => `<p class=MsoListParagraph style='mso-list:${list} level${level} lfo1'><![if !supportLists]><span style='mso-list:Ignore'>${marker}<span>&nbsp;&nbsp; </span></span><![endif]>Item</p>`;
  const shown = (...items: string[]) => listMarkers(htmlToRich(`<html><body>${items.join('')}</body></html>`)!.paras);
  it('keeps its letters and where they start', () => {
    expect(shown(item('c.'), item('c.'), item('d.'))).toEqual(['c.', 'c.', 'd.']);
    expect(shown(item('A)'), item('B)'), item('1)', 2), item('2)', 2), item('C)'))).toEqual(['A)', 'B)', '1)', '2)', 'C)']);
    expect(shown(item('(a)'), item('(b)'))).toEqual(['(a)', '(b)']);
  });
  it('tells a letter from a Roman number by the list it is in', () => {
    expect(shown(item('h.'), item('i.'), item('j.'))).toEqual(['h.', 'i.', 'j.']);
    expect(shown(item('i.'), item('ii.'), item('iii.'), item('iv.'), item('v.'))).toEqual(['i.', 'ii.', 'iii.', 'iv.', 'v.']);
    expect(shown(item('1.'), item('a.', 2), item('i.', 3), item('ii.', 3), item('2.'))).toEqual(['1.', 'a.', 'i.', 'ii.', '2.']);
  });
  it('keeps long Roman numbers (XXXVIII)', () => {
    const items = ['XXXVII.', 'XXXVIII.', 'XXXIX.', 'XL.'];
    expect(shown(...items.map((m) => item(m)))).toEqual(items);
  });
  it('takes i. at the second level for a Roman one, so its items count i, ii, iii, iv', () => {
    const items = [item('1.'), ...['i.', 'ii.', 'iii.', 'iv.'].map((m) => item(m, 2)), item('2.')];
    expect(shown(...items)).toEqual(['1.', 'i.', 'ii.', 'iii.', 'iv.', '2.']);
    // (counted on from the one before: none has a number of its own)
    expect(htmlToRich(`<html><body>${items.join('')}</body></html>`)!.paras.map((p) => p.startAt)).toEqual(Array(6).fill(undefined));
  });
  it('keeps the usual 1. a. i. as the usual list, and starts another list at its own number', () => {
    const got = htmlToRich(item('1.') + item('a.', 2) + item('2.'))!;
    expect(got.paras.map((p) => p.scheme)).toEqual([undefined, undefined, undefined]);
    expect(shown(item('1.'), item('2.'), item('C.', 1, 'l1'), item('D.', 1, 'l1'))).toEqual(['1.', '2.', 'C.', 'D.']);
  });
});
