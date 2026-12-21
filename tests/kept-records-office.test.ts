// @vitest-environment jsdom
//
// The ChemDraw objects a drawing keeps though they are not shown (Doc.kept) go with the drawing's
// contents into the files that hold it whole: a figure in a Word document, a structure in an Excel cell.

import { describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { readCdxml } from '../src/io/cdxml';
import { readDocx, writeDocx, type DocxDeps } from '../src/io/docx';
import { readXlsx, writeXlsx, type XlsxPictures } from '../src/io/xlsx';
import { newDocument, objectRun, paraFromStyle, runStyleOf, type DocText } from '../src/document/document';
import * as rt from '../src/richtext';
import { Workbook } from '../src/sheet/workbook';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 40, 0, 0, 0, 30]);
const propane = (): Doc => readCdxml('<?xml version="1.0"?><CDXML><page><fragment id="9"><n id="1" p="100 100"/><n id="2" p="112.5 92.8"/><n id="3" p="125 100"/><b id="4" B="1" E="2"/><b id="5" B="2" E="3"/></fragment>'
  + '<bracketedgroup id="40" BracketedObjectIDs="1 2 9"/></page></CDXML>').doc;

describe('kept ChemDraw objects', () => {
  it('come back with a figure in a Word document', async () => {
    const contents = propane().contents();
    expect(contents.kept).toHaveLength(1);
    const base = newDocument(), n = runStyleOf(base.styles.Normal), N = paraFromStyle(base.styles.Normal, {});
    const t: DocText = { ...base, runs: rt.normalizeRuns([objectRun(1, n)]), paras: [N], objects: { 1: { kind: 'drawing', contents } } };
    const deps: DocxDeps = { async picture() { return { png: PNG, w: 80, h: 40 }; }, async svgToPng() { return PNG; } };
    const o = Object.values((await readDocx(await writeDocx(t, deps))).doc.objects)[0];
    expect(o.kind === 'drawing' && o.contents.kept).toEqual(contents.kept);
  });

  it('come back with a structure in an Excel cell', async () => {
    const contents = propane().contents();
    const wb = new Workbook(['Sheet1']);
    wb.build(() => wb.sheet.setStructure(0, 0, contents));
    const deps: XlsxPictures = { box: () => ({ w: 60, h: 40 }), picture: async () => null };
    const back = (await readXlsx(await writeXlsx(wb, deps))).book.sheet.cell(0, 0)!.structure!.contents;
    expect(back.kept).toEqual(contents.kept);
  });
});
