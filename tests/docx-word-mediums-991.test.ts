// @vitest-environment jsdom
//
// Word reader and writer mediums (batch #991): merges down in an ordinary table, table titles in a
// list item, list restarts, tracked changes in a drawn table's cells, and turned or flipped pictures.

import { describe, it, expect } from 'vitest';
import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate';
import { readDocx, writeDocx, type DocxDeps } from '../src/io/docx';
import { newDocument, objectRun, paraFromStyle, runStyleOf, type DocText } from '../src/document/document';
import { Doc, type TableData } from '../src/model';
import { itemsToEmf, withDrawing } from '../src/render/emf';
import { VecPath } from '../src/render/vector';
import { dataUrl } from '../src/render/images';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/';
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
export const deps: DocxDeps = { async picture() { return { png: PNG, w: 10, h: 10 }; }, async svgToPng() { return PNG; } };

export function wordFile(body: string, parts: Record<string, string> = {}, rels = ''): Uint8Array {
  const files: Record<string, Uint8Array> = {
    '[Content_Types].xml': strToU8('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/></Types>'),
    '_rels/.rels': strToU8(`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${R}officeDocument" Target="word/document.xml"/></Relationships>`),
    'word/document.xml': strToU8(`<?xml version="1.0"?><w:document ${W}><w:body>${body}<w:sectPr><w:pgSz w:w="12240" w:h="15840"/></w:sectPr></w:body></w:document>`),
  };
  for (const [k, v] of Object.entries(parts)) files[k] = strToU8(v);
  if (rels) files['word/_rels/document.xml.rels'] = strToU8(`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rels}</Relationships>`);
  return zipSync(files);
}

const tableOf = (d: DocText): TableData => Object.values(d.objects).find((o) => o.kind === 'table')!.table as TableData;
const tc = (t: string, pr = '') => `<w:tc><w:tcPr><w:tcW w:w="1440" w:type="dxa"/>${pr}</w:tcPr><w:p><w:r><w:t>${t}</w:t></w:r></w:p></w:tc>`;

describe('ordinary Word table: a merge down carries on only in a cell as wide as its first', () => {
  // ECMA-376 Part 1, 17.4.85 vMerge: a continuing cell carries on the merge of the cell above it
  // in the same grid columns; a cell one column wide under a two-column merged cell is not part of it.
  it('ends the merge at a narrower continuing cell, and keeps the cell beside it in place', async () => {
    const grid = '<w:tblGrid><w:gridCol w:w="1440"/><w:gridCol w:w="1440"/><w:gridCol w:w="1440"/></w:tblGrid>';
    const r1 = `<w:tr>${tc('A')}${tc('B', '<w:gridSpan w:val="2"/><w:vMerge w:val="restart"/>')}</w:tr>`;
    const r2 = `<w:tr>${tc('C')}${tc('', '<w:vMerge/>')}${tc('Z')}</w:tr>`;
    const { doc } = await readDocx(wordFile(`<w:tbl><w:tblPr/>${grid}${r1}${r2}</w:tbl><w:p/>`), deps);
    const t = tableOf(doc);
    expect(t.rows[0][1].rowSpan ?? 1).toBe(1);
    expect(t.rows[0][1].span).toBe(2);
    expect(t.rows[1][2].runs.map((r) => r.text).join('')).toBe('Z');
  });
});

describe('tracked changes in a table drawn here', () => {
  // ECMA-376 Part 1, 17.13.5.14 ins and 17.13.5.12 del: inserted and deleted runs are written inside
  // w:ins and w:del (deleted text as w:delText), so Word shows them as tracked changes to accept or reject.
  const del = 'del|Researcher|2026-01-01T00:00:00Z', ins = 'ins|Researcher|2026-01-01T00:00:00Z';
  const drawn = (): DocText => {
    const d = newDocument();
    const table: TableData = { cols: [60, 60], head: 1, lines: 'acs', rows: [[{ runs: [{ text: 'A' }] }, { runs: [{ text: 'B' }] }], [{ runs: [{ text: 'x = 1', rev: del }, { text: 'x = 2', rev: ins }] }, { runs: [{ text: 'C' }] }]] };
    const contents = { atoms: [], bonds: [], captions: [], arrows: [], shapes: [{ id: 1, kind: 'table', x1: 0, y1: 0, x2: 120, y2: 40, table }] } as never;
    return { ...d, runs: [objectRun(1, runStyleOf(d.styles.Normal))], paras: [paraFromStyle(d.styles.Normal, {})], objects: { 1: { kind: 'drawing', contents } } };
  };
  const cellOf = (d: DocText) => {
    const o = Object.values(d.objects).find((x) => x.kind === 'drawing');
    return (o?.kind === 'drawing' ? o.contents.shapes[0]?.table : undefined)!.rows[1][0];
  };

  it('saves them as Word\'s tracked changes, and opens them again after the table was changed in Word', async () => {
    const files = unzipSync(await writeDocx(drawn(), deps));
    const x = strFromU8(files['word/document.xml']);
    expect(x).toMatch(/<w:del w:id="\d+" w:author="Researcher" w:date="2026-01-01T00:00:00Z"><w:r>.*?<w:delText[^>]*>x = 1<\/w:delText><\/w:r><\/w:del>/);
    expect(x).toMatch(/<w:ins w:id="\d+" w:author="Researcher" w:date="2026-01-01T00:00:00Z"><w:r>.*?<w:t[^>]*>x = 2<\/w:t><\/w:r><\/w:ins>/);
    // another cell's text changed in Word: the table is read from Word's cells
    files['word/document.xml'] = strToU8(x.replace(/(<w:t[^>]*>)C<\/w:t>/, '$1D</w:t>'));
    const runs = cellOf((await readDocx(zipSync(files), deps)).doc).runs;
    expect(runs.map((r) => [r.text, r.rev])).toEqual([['x = 1', del], ['x = 2', ins]]);
  });
});

describe('pictures turned and flipped in Word, on every path', () => {
  const NS = 'xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" '
    + 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture" '
    + 'xmlns:wpg="http://schemas.microsoft.com/office/word/2010/wordprocessingGroup" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office"';
  const EMU = 12700;
  const IMG = `<Relationship Id="rId5" Type="${R}image" Target="media/image1.png"/>`;
  const PIC = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 2, 0, 0, 0, 1]);
  const file = (body: string, extra: Record<string, Uint8Array> = {}, rels = IMG): Uint8Array => {
    const files: Record<string, Uint8Array> = {
      '[Content_Types].xml': strToU8('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/></Types>'),
      '_rels/.rels': strToU8(`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${R}officeDocument" Target="word/document.xml"/></Relationships>`),
      'word/media/image1.png': PIC,
      'word/_rels/document.xml.rels': strToU8(`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rels}</Relationships>`),
      'word/document.xml': strToU8(`<?xml version="1.0"?><w:document ${W} ${NS}><w:body>${body}<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="0" w:footer="0" w:gutter="0"/></w:sectPr></w:body></w:document>`),
      ...extra,
    };
    return zipSync(files);
  };
  type Turned = { kind: string; rot?: number; flipH?: boolean; flipV?: boolean; float?: { x: number; y: number } };
  const objs = (d: DocText) => Object.values(d.objects) as unknown as Turned[];

  // ECMA-376 Part 4, 19.1.2.19 (VML style): rotation in degrees clockwise, flip "x" (across the
  // vertical axis) and/or "y"
  it('reads an older (VML) picture\'s rotation and flip', async () => {
    const { doc } = await readDocx(file('<w:p><w:r><w:pict><v:shape style="width:60pt;height:30pt;rotation:90;flip:x"><v:imagedata r:id="rId5"/></v:shape></w:pict></w:r></w:p>'), deps);
    expect(objs(doc)[0]).toMatchObject({ kind: 'picture', rot: 90, flipH: true });
    expect(objs(doc)[0].flipV).toBeUndefined();
  });

  it('reads a ChemDraw object\'s rotation and flip when it is opened as a structure, and an embedded object\'s too, and saves them back', async () => {
    const cdx = new Uint8Array([0x56, 0x6a, 0x43, 0x44, 0x30, 0x31, 0x30, 0x30, 4, 3, 2, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    const obj = (prog: string, rel: string) => `<w:p><w:r><w:object><v:shape style="width:60pt;height:30pt;rotation:180;flip:y"><v:imagedata r:id="rId5"/></v:shape><o:OLEObject Type="Embed" ProgID="${prog}" r:id="${rel}"/></w:object></w:r></w:p>`;
    const rels = IMG + `<Relationship Id="rIdO" Type="${R}oleObject" Target="embeddings/oleObject1.bin"/><Relationship Id="rIdX" Type="${R}oleObject" Target="embeddings/oleObject2.bin"/>`;
    const bytes = file(obj('ChemDraw.Document.6.0', 'rIdO') + obj('Excel.Sheet.12', 'rIdX'), { 'word/embeddings/oleObject1.bin': cdx, 'word/embeddings/oleObject2.bin': new Uint8Array(600) }, rels);
    const contents = { atoms: [], bonds: [], captions: [], arrows: [], shapes: [] } as never;
    const { doc } = await readDocx(bytes, { convertChemDraw: true, chemdraw: () => contents, drawingSize: () => ({ w: 60, h: 30 }) });
    const [chem, other] = objs(doc);
    expect(chem).toMatchObject({ kind: 'drawing', rot: 180, flipV: true });
    expect(other).toMatchObject({ kind: 'picture', rot: 180, flipV: true });
    // the embedded object saved with its turn, and opened with it again
    const out = strFromU8(unzipSync(await writeDocx(doc, deps))['word/document.xml']);
    expect(out).toMatch(/<v:shape [^>]*style="[^"]*rotation:180;flip:y"/);
    const again = objs((await readDocx(await writeDocx(doc, deps), deps)).doc).find((o) => o.kind === 'picture');
    expect(again).toMatchObject({ rot: 180, flipV: true });
  });

  // ECMA-376 Part 1, 20.1.7.6 xfrm: a group's rot turns it, with all it holds, about its middle.
  // A 100 × 50 pt group turned 90° clockwise: the 50 × 50 pt picture filling its left half, whose
  // middle was 25 pt left of the group's, ends up 25 pt above it, turned 90° too.
  const group = (xfrm: string) => `<w:p><w:r><mc:AlternateContent><mc:Choice Requires="wpg"><w:drawing>`
    + `<wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="3" behindDoc="0" locked="0" layoutInCell="1" allowOverlap="1">`
    + `<wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="column"><wp:posOffset>${20 * EMU}</wp:posOffset></wp:positionH><wp:positionV relativeFrom="paragraph"><wp:posOffset>${40 * EMU}</wp:posOffset></wp:positionV>`
    + `<wp:extent cx="${100 * EMU}" cy="${50 * EMU}"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:wrapTopAndBottom/><wp:docPr id="3" name="Group 3"/><wp:cNvGraphicFramePr/>`
    + `<a:graphic><a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingGroup"><wpg:wgp><wpg:cNvGrpSpPr/>`
    + `<wpg:grpSpPr><a:xfrm${xfrm}><a:off x="0" y="0"/><a:ext cx="${100 * EMU}" cy="${50 * EMU}"/><a:chOff x="0" y="0"/><a:chExt cx="${100 * EMU}" cy="${50 * EMU}"/></a:xfrm></wpg:grpSpPr>`
    + [0, 50].map((x, i) => `<pic:pic><pic:nvPicPr><pic:cNvPr id="${31 + i}" name="Picture ${31 + i}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rId5"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>`
      + `<pic:spPr><a:xfrm><a:off x="${x * EMU}" y="0"/><a:ext cx="${50 * EMU}" cy="${50 * EMU}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic>`).join('')
    + `</wpg:wgp></a:graphicData></a:graphic></wp:anchor></w:drawing></mc:Choice><mc:Fallback/></mc:AlternateContent></w:r></w:p>`;

  it('turns the pictures of a Word group turned as a whole, each where the turn puts it', async () => {
    const [left, right] = objs((await readDocx(file(group(` rot="${90 * 60000}"`)), deps)).doc);
    expect(left).toMatchObject({ kind: 'picture', rot: 90, float: { x: 45, y: 15 } });
    expect(right).toMatchObject({ kind: 'picture', rot: 90, float: { x: 45, y: 65 } });
  });

  it('flips the pictures of a Word group flipped as a whole, each to the other side', async () => {
    const [left, right] = objs((await readDocx(file(group(' flipH="1"')), deps)).doc);
    expect(left).toMatchObject({ kind: 'picture', flipH: true, float: { x: 70, y: 40 } });
    expect(right).toMatchObject({ kind: 'picture', flipH: true, float: { x: 20, y: 40 } });
    expect(left.rot).toBeUndefined();
  });
});

describe('a picture pasted from here into Word, read back as its structure', () => {
  /** Ethanol, as CDXML (textbook structure). */
  const ethanol = (): string => {
    const doc = new Doc();
    doc.bulk(() => {
      const c1 = doc.addAtom(100, 100), c2 = doc.addAtom(112.5, 92.8), o = doc.addAtom(125, 100, 8);
      doc.addBond(c1.id, c2.id);
      doc.addBond(c2.id, o.id);
    });
    return writeCdxml(doc, { name: 'Clipboard.cdxml' });
  };
  const emf = (): Uint8Array => {
    const p = new VecPath();
    p.moveTo(10, 10); p.lineTo(40, 10);
    return withDrawing(itemsToEmf([{ kind: 'path', segs: p.segs, stroke: { color: '#000000', width: 0.6, cap: 'round', join: 'round' } }], { x1: 0, y1: 0, x2: 60, y2: 20 }), ethanol());
  };

  it('keeps the turn, flip, cropping and alt text Word gave the picture', async () => {
    const d = newDocument();
    const crop = { l: 0.1, t: 0, r: 0.2, b: 0 };
    d.objects = { 1: { kind: 'picture', src: dataUrl(emf(), 'image/x-emf'), w: 60, h: 20, px: { w: 80, h: 27 }, rot: 30, flipH: true, crop, alt: 'Ethanol, as pasted' } };
    d.runs = [objectRun(1, runStyleOf(d.styles.Normal))];
    d.paras = [paraFromStyle(d.styles.Normal, {})];
    const { doc } = await readDocx(await writeDocx(d, deps), { cdxml: (text) => readCdxml(text).doc.contents(), drawingSize: () => ({ w: 75, h: 20 }) });
    const o = Object.values(doc.objects)[0];
    expect(o.kind).toBe('drawing');
    expect(o).toMatchObject({ rot: 30, flipH: true, alt: 'Ethanol, as pasted', wordLook: { crop } });
  });
});
