// @vitest-environment jsdom
//
// Pictures in Excel files, alt text of ChemDraw objects in Word files, dotted lines from ChemDraw, and
// recovery copies. Every file and drawing is made here.

import { describe, expect, it } from 'vitest';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { Doc, type Contents } from '../src/model';
import * as rt from '../src/richtext';
import { contentsAlt } from '../src/accessibility';
import { readDocx, writeDocx, type DocxDeps } from '../src/io/docx';
import { newDocument, objectRun, paraFromStyle, runStyleOf, type DocText } from '../src/document/document';
import { readXlsx, writeXlsx } from '../src/io/xlsx';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { cdxmlToCdx } from '../src/io/cdx';
import { Workbook } from '../src/sheet/workbook';
import { lostFrozen } from '../scripts/frozen-check.mjs';

const PNG = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0));
/** Ethane, with this alt text on its first carbon. */
const ethane = (alt?: string, length = 20): Contents => {
  const d = new Doc();
  d.bulk(() => { const a = d.addAtom(0, 0), b = d.addAtom(length, 0); d.addBond(a.id, b.id); if (alt) a.alt = alt; });
  return d.contents();
};

describe('A structure on several sheets', () => {
  it('is drawn and saved once, and opens on each', async () => {
    const wb = new Workbook(['Sheet1', 'Sheet2', 'Sheet3']);
    wb.edit('structures', () => { wb.sheets.forEach((s) => s.setStructure(0, 0, ethane())); wb.sheets[2].setStructure(1, 0, ethane(undefined, 30)); });
    let drawn = 0;
    const file = await writeXlsx(wb, { box: () => ({ w: 60, h: 40 }), picture: async () => { drawn++; return new Uint8Array([...PNG, drawn]); } });
    const names = Object.keys(unzipSync(file)).filter((n) => n.startsWith('xl/media/'));
    expect(drawn).toBe(2);
    expect(names).toHaveLength(2);
    const { book } = await readXlsx(file);
    expect(book.sheets.map((s) => [0, 1].map((r) => s.cell(r, 0)?.structure?.contents.atoms.length ?? 0))).toEqual([[2, 0], [2, 0], [2, 2]]);
  });
  it('is asked for once when its picture can\'t be made', async () => {
    const wb = new Workbook(['Sheet1', 'Sheet2']);
    wb.edit('structures', () => wb.sheets.forEach((s) => s.setStructure(0, 0, ethane())));
    let drawn = 0;
    await writeXlsx(wb, { box: () => ({ w: 60, h: 40 }), picture: async () => { drawn++; return null; } });
    expect(drawn).toBe(1);
  });
});

describe('Two ChemDraw objects of one structure in a Word file', () => {
  it('keep their own alt text when one\'s is changed to the other\'s', async () => {
    const d = newDocument(), n = runStyleOf(d.styles.Normal), N = paraFromStyle(d.styles.Normal, {});
    const doc: DocText = { ...d, runs: rt.normalizeRuns([{ ...n, text: 'Before\n' }, objectRun(1, n), { ...n, text: ' and ' }, objectRun(2, n)]), paras: [N, N],
      objects: { 1: { kind: 'drawing', contents: ethane('Feed'), alt: 'Figure 1' }, 2: { kind: 'drawing', contents: ethane('Product'), alt: 'Figure 2' } } };
    const cdx = cdxmlToCdx('<?xml version="1.0"?><CDXML><page id="1"><fragment id="2"><n id="3" p="0 0"/><n id="4" p="14 0"/><b id="5" B="3" E="4"/></fragment></page></CDXML>');
    const deps = { async picture() { return { png: PNG, svg: '<svg xmlns="http://www.w3.org/2000/svg" width="60" height="40"/>', w: 60, h: 40 }; }, async svgToPng() { return PNG; }, chemdrawObjects: true, cdx: () => cdx } as unknown as DocxDeps;
    const files = unzipSync(await writeDocx(doc, deps)), xml = strFromU8(files['word/document.xml']);
    const alts = async (now: string) => Object.values((await readDocx(zipSync({ ...files, 'word/document.xml': strToU8(now) }))).doc.objects).map((o) => (o.kind === 'drawing' ? [o.alt, contentsAlt(o.contents)] : [o.kind]));
    expect(await alts(xml)).toEqual([['Figure 1', 'Feed'], ['Figure 2', 'Product']]);
    // (the second is still the second: the first one's alt text of its atoms is not its own)
    expect(await alts(xml.replace('alt="Figure 2"', 'alt="Figure 1"'))).toEqual([['Figure 1', 'Feed'], ['Figure 1', undefined]]);
    expect(await alts(xml.replace('alt="Figure 1"', 'alt="Figure 2"'))).toEqual([['Figure 2', undefined], ['Figure 2', 'Product']]);
    // (moved past each other in Word, each is still itself)
    expect(await alts(xml.replace('alt="Figure 1"', 'alt="F"').replace('alt="Figure 2"', 'alt="Figure 1"').replace('alt="F"', 'alt="Figure 2"'))).toEqual([['Figure 2', 'Product'], ['Figure 1', 'Feed']]);
    // (and a copy made in Word of the first one, put before the second, is one of the first)
    const object = /<w:r>(?:(?!<w:r>).)*?<w:object.*?<\/w:object><\/w:r>/s.exec(xml)![0];
    expect(await alts(xml.replace(object, object + object))).toEqual([['Figure 1', 'Feed'], ['Figure 1', 'Feed'], ['Figure 2', 'Product']]);
  });
});

describe('A dotted line made solid in ChemDraw', () => {
  it('opens solid, and one still dashed there dotted', () => {
    const d = new Doc();
    d.bulk(() => d.addShape({ kind: 'line', x1: 0, y1: 0, x2: 60, y2: 0, dotted: true } as never));
    const file = writeCdxml(d);
    expect(file).toMatch(/LineType="Dashed"/);
    const dotted = (x: string) => [...readCdxml(x).doc.shapes.values()].map((s) => !!s.dotted);
    expect(dotted(file)).toEqual([true]);
    expect(dotted(file.replace('LineType="Dashed"', 'LineType="Solid"'))).toEqual([false]);
  });
});

it('the frozen-print check finds the pairs of renamed lists that lose less in all than the closest pair first', () => {
  const lists = (...l: [string, string[]][]) => `const F = [${l.map(([what, frozen]) => `{ what: '${what}', frozen: ${JSON.stringify(frozen)} }`).join(', ')}];`;
  // a list whose values the other has too: it is d, and c is the longer one with 3 gone
  expect(lostFrozen(lists(['a', ['1']], ['b', ['1', '2', '3']]), lists(['c', ['1', '2']], ['d', ['1']]))).toEqual(['3']);
  expect(lostFrozen(lists(['b', ['1', '2', '3']], ['a', ['1']]), lists(['d', ['1']], ['c', ['1', '2']]))).toEqual(['3']);
});
