// @vitest-environment jsdom
//
// Files read in part or as another thing, found by the second sweep of coordinators #2521. One describe for each line of
// changes/c-file-sweep-2521.md, in its order. Every file is built here (no source needed for chemistry: the drawings are
// two or three atoms).

import { describe, expect, it } from 'vitest';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { Doc } from '../src/model';
import { defaultMaster } from '../src/deck/deck';
import { fieldTexts, type DocText } from '../src/document/document';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { readOdt, zipFiles } from '../src/io/odt';
import { readPptx } from '../src/io/pptx-read';
import { writePptx, type PptxOptions } from '../src/io/pptx-write';
import { boxOf } from '../src/objects';
import { newChartBox } from '../src/sheet/chart-box';

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 40, 0, 0, 0, 30];

describe('a chart\'s data in a ChemDraw file saved here, damaged since', () => {
  it('is left out, its picture kept', () => {
    const saved = (chart: unknown, math?: unknown) => {
      const doc = new Doc();
      doc.edit('Insert', () => { doc.addShape({ kind: 'picture', x1: 0, y1: 0, x2: 300, y2: 200, src: `data:image/png;base64,${btoa(String.fromCharCode(...PNG))}`, px: { w: 40, h: 30 }, chart, math } as never); });
      const { doc: got, stats } = readCdxml(writeCdxml(doc));
      said = (stats.notes ?? []).some((n) => n.includes('damaged'));
      return [...got.shapes.values()].find((x) => x.kind === 'picture');
    };
    let said = false;
    const box = newChartBox('column', 300, 200);
    expect(saved(box)?.chart?.chart.kind).toBe('column');
    expect(said).toBe(false);
    for (const bad of [{ ...box, chart: { ...box.chart, series: 7 } }, { ...box, cells: [7] }, { ...box, chart: { ...box.chart, x: null } }, { ...box, cells: [[{}]] }, { ...box, chart: { ...box.chart, title: 'A', titleRuns: [{}] } }, { ...box, chart: { ...box.chart, y: { ...box.chart.y, titleRuns: [{ bold: true }] } } }]) {
      const got = saved(bad);
      expect(got, JSON.stringify(bad).slice(0, 80)).toBeTruthy();
      expect([got!.chart, said]).toEqual([undefined, true]);
    }
    // (an equation's too)
    expect([saved(undefined, { tex: 'E=mc^2', size: 12, color: '#ff0000' })?.math?.tex, said]).toEqual(['E=mc^2', false]);
    for (const color of ['black', '#f00', 'rgb(1, 2, 3)']) expect([saved(undefined, { tex: 'x', size: 12, color })?.math?.color, said]).toEqual([color, false]);
    for (const bad of [{ tex: 'x', size: 10, font: 7 }, { tex: 'x', size: 10, color: 7 }, { tex: 'x', size: '10' }, { tex: 'x' }]) expect([saved(undefined, bad)?.math, said], JSON.stringify(bad)).toEqual([undefined, true]);
  });
});

describe('a table cell that an .odt file repeats', () => {
  it('has its cross-references in every copy', () => {
    const NS = 'office style text table'.split(' ').map((n) => `xmlns:${n}="urn:oasis:names:tc:opendocument:xmlns:${n}:1.0"`).join(' ');
    // (text:sequence and text:sequence-ref, ODF 1.3 part 3, 7.4 and 7.7; table:number-columns-repeated, 19.677)
    const body = '<table:table><table:table-column table:number-columns-repeated="3"/><table:table-row table:number-rows-repeated="2"><table:table-cell table:number-columns-repeated="3"><text:p>See <text:sequence-ref text:ref-name="ref1" text:reference-format="category-and-value">Figure 1</text:sequence-ref></text:p></table:table-cell></table:table-row></table:table>'
      + '<text:p>Figure <text:sequence text:ref-name="ref1" text:name="Figure" text:formula="ooow:Figure+1" style:num-format="1">1</text:sequence></text:p>';
    const { doc } = readOdt(zipFiles([['mimetype', strToU8('application/vnd.oasis.opendocument.text'), false], ['content.xml', strToU8(`<?xml version="1.0" encoding="UTF-8"?><office:document-content ${NS}><office:body><office:text>${body}</office:text></office:body></office:document-content>`), true]]));
    const table = Object.values((doc as DocText).objects).find((o) => o.kind === 'table')!, now = fieldTexts(doc);
    if (table.kind !== 'table') throw new Error('no table');
    expect(table.table.rows.map((row) => row.map((c) => c.runs.map((r) => (r.obj !== undefined ? now.get(r.obj) : r.text)).join('')))).toEqual([0, 1].map(() => Array(3).fill('See Figure 1')));
    // (each its own live reference)
    const refs = table.table.rows.flat().flatMap((c) => c.runs.flatMap((r) => (r.obj !== undefined ? [r.obj] : [])));
    expect(new Set(refs).size).toBe(6);
    for (const id of refs) expect(doc.objects[id]).toMatchObject({ kind: 'ref', target: expect.any(Number) });
  });

  it('holds no more text than a table may, and opens quickly', () => {
    const NS = 'office style text table'.split(' ').map((n) => `xmlns:${n}="urn:oasis:names:tc:opendocument:xmlns:${n}:1.0"`).join(' ');
    const read = (rows: number, name: string, text: string) => {
      const body = `<table:table><table:table-column table:number-columns-repeated="10"/><table:table-row table:number-rows-repeated="${rows}"><table:table-cell table:number-columns-repeated="10"><text:p>See <text:sequence-ref text:ref-name="${name}" text:reference-format="category-and-value">${text}</text:sequence-ref></text:p></table:table-cell></table:table-row></table:table>`
        + '<text:p>Figure <text:sequence text:ref-name="ref1" text:name="Figure" text:formula="ooow:Figure+1" style:num-format="1">1</text:sequence></text:p>';
      const { doc } = readOdt(zipFiles([['mimetype', strToU8('application/vnd.oasis.opendocument.text'), false], ['content.xml', strToU8(`<?xml version="1.0" encoding="UTF-8"?><office:document-content ${NS}><office:body><office:text>${body}</office:text></office:body></office:document-content>`), true]]));
      const o = Object.values(doc.objects).find((x) => x.kind === 'table')!;
      return { doc, text: o.kind === 'table' ? o.table.rows.reduce((n, r) => n + r.reduce((m, c) => m + c.runs.reduce((q, x) => q + x.text.length, 0), 0), 0) : -1 };
    };
    // (a reference that goes nowhere is its text, 100,000 characters in each of 10,000 cells)
    const long = read(1000, 'none', 'x'.repeat(100_000)).text;
    expect(long).toBeGreaterThan(100_000);
    expect(long).toBeLessThan(65_000_000);
    // (thousands of live ones cost no more each than a hundred do)
    const time = (rows: number) => { const { doc } = read(rows, 'ref1', 'Figure 1'); const t = performance.now(); fieldTexts(doc); return performance.now() - t; };
    time(10);
    expect(time(900)).toBeLessThan(1000);
  }, 60_000);
});

describe('a structure on a PowerPoint layout', () => {
  it('is not taken for the picture of the slide\'s own', async () => {
    const doc = new Doc();
    doc.edit('Draw', () => { const L = doc.style.bondLength, a = doc.addAtom(300, 300), b = doc.addAtom(300 + L, 300); doc.addBond(a.id, b.id); });
    let drawn = 0;
    const opts: PptxOptions = {
      async picture(d) { const b = boxOf([...d.atoms.values()]); drawn++; return { svg: '<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0"/></svg>', png: new Uint8Array(PNG), box: { x1: b.x1 - 5, y1: b.y1 - 5, x2: b.x2 + 5, y2: b.y2 + 5 } }; },
      async svgToPng() { return new Uint8Array(PNG); },
    };
    const size = { w: 960, h: 540 }, bytes = await writePptx({ size, master: defaultMaster(), slides: [{ layout: 'blank', doc, notes: '' }] }, opts);
    expect(readPptx(bytes).picKept?.size).toBe(1);
    // the same structure on its layout too, larger there, in a file that doesn't say it was made here
    const files = unzipSync(bytes), slide = strFromU8(files['ppt/slides/slide1.xml']), rels = strFromU8(files['ppt/slides/_rels/slide1.xml.rels']);
    for (const name of Object.keys(files)) if (name.startsWith('ppt/tags/')) files[name] = strToU8(strFromU8(files[name]).replace(/<p:tag name="CHEMILLUSTRATOR_(?:MASTER|LAYOUT)"[^>]*>/, ''));
    const pic = /<p:pic>[\s\S]*?<\/p:pic>/.exec(slide)![0], layout = /slideLayouts\/(slideLayout\d+\.xml)/.exec(rels)![1];
    const larger = pic.replace(/r:(embed|id)="([^"]+)"/g, 'r:$1="$2x"').replace(/<a:ext cx="(\d+)" cy="(\d+)"\/>/, (_, w: string, h: string) => `<a:ext cx="${2 * +w}" cy="${2 * +h}"/>`);
    const own = [...rels.matchAll(/<Relationship [^>]*Target="\.\.\/(?:media|tags)\/[^>]*>/g)].map((m) => m[0].replace(/Id="([^"]+)"/, 'Id="$1x"'));
    const at = `ppt/slideLayouts/${layout}`, relsAt = `ppt/slideLayouts/_rels/${layout}.rels`;
    files[at] = strToU8(strFromU8(files[at]).replace('</p:spTree>', `${larger}</p:spTree>`));
    files[relsAt] = strToU8(strFromU8(files[relsAt]).replace('</Relationships>', `${own.join('')}</Relationships>`));
    const got = readPptx(zipSync(files));
    expect(got.slides[0].contents.atoms).toHaveLength(2);
    expect(Object.values(got.master.art?.layouts ?? {}).map((l) => l.contents.atoms.length)).toEqual([2]);
    expect(got.picKept?.size).toBe(1);
    // (so a save draws nothing again)
    const again = new Doc();
    again.style = { ...got.master.drawing };
    again.restoreContents(got.slides[0].contents);
    drawn = 0;
    await writePptx({ size, master: defaultMaster(), slides: [{ layout: 'blank', doc: again, notes: '' }], picKept: got.picKept }, opts);
    expect(drawn).toBe(0);
  });
});
