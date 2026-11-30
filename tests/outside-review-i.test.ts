// @vitest-environment jsdom
//
// Word, RTF, ODT and Word 97 files: fixes from an outside review (batch I). Every test file is
// built here from strings; the spec section each case follows is named with it.

import { describe, it, expect } from 'vitest';
import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate';
import { readDocx, writeDocx, type DocxDeps } from '../src/io/docx';
import type { DocText } from '../src/document/document';
import type { TableData } from '../src/model';
import { cfbStreams, writeCfb } from '../src/io/cfb';
import { readDoc } from '../src/io/doc-binary';
import { makeDoc } from './doc-binary-maker';
import * as rt from '../src/richtext';

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/';
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const deps: DocxDeps = { async picture() { return { png: PNG, w: 10, h: 10 }; }, async svgToPng() { return PNG; } };

function wordFile(body: string, styles?: string, extra: Record<string, string> = {}, rels = ''): Uint8Array {
  const files: Record<string, Uint8Array> = {
    '[Content_Types].xml': strToU8('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/></Types>'),
    '_rels/.rels': strToU8(`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${R}officeDocument" Target="word/document.xml"/></Relationships>`),
    'word/document.xml': strToU8(`<?xml version="1.0"?><w:document ${W}><w:body>${body}<w:sectPr><w:pgSz w:w="12240" w:h="15840"/></w:sectPr></w:body></w:document>`),
  };
  let relXml = rels;
  if (styles) {
    files['word/styles.xml'] = strToU8(`<?xml version="1.0"?><w:styles ${W}>${styles}</w:styles>`);
    relXml += `<Relationship Id="rIdS" Type="${R}styles" Target="styles.xml"/>`;
  }
  for (const [k, v] of Object.entries(extra)) files[k] = strToU8(v);
  if (relXml) files['word/_rels/document.xml.rels'] = strToU8(`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${relXml}</Relationships>`);
  return zipSync(files);
}

const tableOf = (d: DocText): TableData => Object.values(d.objects).find((o) => o.kind === 'table')!.table as TableData;
const wellFormed = (x: string) => !new DOMParser().parseFromString(x, 'application/xml').getElementsByTagName('parsererror').length;
const cell = (t: string) => `<w:tc><w:tcPr><w:tcW w:w="2880" w:type="dxa"/></w:tcPr><w:p><w:r><w:t>${t}</w:t></w:r></w:p></w:tc>`;

describe('#220 names with & in them are written escaped', () => {
  // ECMA-376 Part 1, 17.7.4.17 (w:styleId is an ST_String) and 17.4.63 (w:tblStyle); XML 1.0 §3.1: & in an attribute must be &amp;
  const STYLE = '<w:style w:type="table" w:styleId="R&amp;D"><w:name w:val="R&amp;D"/><w:tblStylePr w:type="firstRow"><w:rPr><w:b/></w:rPr></w:tblStylePr></w:style>';
  const TABLE = `<w:tbl><w:tblPr><w:tblStyle w:val="R&amp;D"/><w:tblW w:w="5760" w:type="dxa"/></w:tblPr><w:tblGrid><w:gridCol w:w="2880"/><w:gridCol w:w="2880"/></w:tblGrid><w:tr>${cell('a')}${cell('b')}</w:tr></w:tbl><w:p/>`;

  it('saves a table style id with & as well-formed XML and opens it again', async () => {
    const { doc } = await readDocx(wordFile(TABLE, STYLE));
    expect(tableOf(doc).style).toBe('R&D');
    const out = unzipSync(await writeDocx(doc, deps));
    expect(wellFormed(strFromU8(out['word/document.xml']))).toBe(true);
    expect(wellFormed(strFromU8(out['word/styles.xml']))).toBe(true);
    expect(tableOf((await readDocx(await writeDocx(doc, deps))).doc).style).toBe('R&D');
  });

  it('saves a paragraph border distance that was not a number as well-formed XML', async () => {
    // ECMA-376 Part 1, 17.3.1.24 (pBdr) and 17.18.68: w:space is ST_PointMeasure, a whole number of points
    const P = '<w:p><w:pPr><w:pBdr><w:top w:val="single" w:sz="4" w:space="1&quot;x" w:color="000000"/></w:pBdr></w:pPr><w:r><w:t>boxed</w:t></w:r></w:p>';
    const { doc } = await readDocx(wordFile(P));
    const x = strFromU8(unzipSync(await writeDocx(doc, deps))['word/document.xml']);
    expect(wellFormed(x)).toBe(true);
  });
});

describe('#221 a damaged .doc cannot hang the importer', () => {
  // [MS-DOC] 2.5.5 FibRgFcLcb97: each fc/lcb pair says where a structure is in the table stream and
  // how long it is; 2.8.6 PlcBteChpx and 2.8.12 PlcffndRef are that long. A damaged header can say
  // anything, so a reader goes no further than the stream itself.
  const FCL = 154; // FibBase (32) + csw + 14 rgW words + cslw + 22 rgLw longs + cbRgFcLcb (makeDoc's layout)
  const damaged = (k: number, lcb: number, notes = false) => {
    const s = cfbStreams(makeDoc([{ text: 'Ethanol\r' }], notes ? [{ at: 3, text: 'a note' }] : []));
    const wd = s.get('WordDocument')!.slice();
    new DataView(wd.buffer).setUint32(FCL + 8 * k + 4, lcb, true);
    return writeCfb([['WordDocument', wd], ['1Table', s.get('1Table')!]]);
  };

  it('reads a file whose character bin table claims to be 4 GB long', () => {
    const t0 = performance.now();
    const { doc } = readDoc(damaged(12, 0xfffffff0));
    expect(performance.now() - t0).toBeLessThan(3000);
    expect(rt.plainText(doc.runs)).toContain('Ethanol');
  }, 120000);

  it('reads a file whose footnote table claims to be 4 GB long', () => {
    const t0 = performance.now();
    readDoc(damaged(2, 0xfffffff0, true));
    expect(performance.now() - t0).toBeLessThan(3000);
  }, 120000);
});
