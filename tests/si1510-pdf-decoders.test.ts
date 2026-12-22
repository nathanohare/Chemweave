// @vitest-environment jsdom
//
// Scanned PDFs: their pages are pictures packed as JPEG 2000 or fax (CCITT Group 4), which PDF.js
// unpacks with decoder files it fetches, and PDFs in Japanese, whose character maps it fetches too.
// The real PDF.js runs here, on PDFs built below; fetch answers from the package's own files.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { pdfDrawings } from '../src/ui/import-structures';
import { openPdf, pdfFirstPage, pdfPages, pdfPagesKept, pdfText } from '../src/render/pdf-page';
import { readPdf } from '../src/si/ms-read';
import { readSiPdf } from '../src/si/si-import-read';
import { PdfPages } from '../src/si/si-import-pdf';

const PKG = path.resolve('node_modules/pdfjs-dist');
pdfjs.GlobalWorkerOptions.workerSrc = path.join(PKG, 'legacy/build/pdf.worker.mjs');

beforeEach(() => {
  vi.stubGlobal('fetch', async (url: string) => {
    const name = String(url).split('/').pop()!;
    const file = ['wasm', 'cmaps'].map((d) => path.join(PKG, d, name)).find((f) => existsSync(f));
    if (!file || !/\/pdfjs-[\d.]+\/[^/]+$/.test(String(url))) return new Response(null, { status: 404 });
    return new Response(new Uint8Array(readFileSync(file)));
  });
  const create = document.createElement.bind(document);
  vi.spyOn(document, 'createElement').mockImplementation(((tag: string) => (tag === 'canvas' ? createCanvas(1, 1) : create(tag))) as typeof document.createElement);
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const latin = (s: string): number[] => [...s].map((c) => c.charCodeAt(0));
const be = (n: number, bytes: number): number[] => Array.from({ length: bytes }, (_, i) => (n >>> (8 * (bytes - 1 - i))) & 255);

/** A PDF from its objects (the first is the catalog); a stream object is its dictionary and its bytes. */
function pdf(objects: (string | { dict: string; data: number[] })[]): Uint8Array {
  const out = latin('%PDF-1.7\n');
  const at: number[] = [];
  objects.forEach((o, i) => {
    at.push(out.length);
    const body = typeof o === 'string' ? latin(o) : [...latin(`<< ${o.dict} /Length ${o.data.length} >>\nstream\n`), ...o.data, ...latin('\nendstream')];
    for (const b of [...latin(`${i + 1} 0 obj\n`), ...body, ...latin('\nendobj\n')]) out.push(b);
  });
  const xref = out.length;
  const rows = at.map((n) => `${String(n).padStart(10, '0')} 00000 n \n`).join('');
  return new Uint8Array([...out, ...latin(`xref\n0 ${at.length + 1}\n0000000000 65535 f \n${rows}trailer\n<< /Size ${at.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`)]);
}

/**
 * A gray square as a JPEG 2000 codestream (ITU-T T.800, Annex A): one tile, one component of 8
 * bits, no wavelet levels, and its one packet empty. With nothing coded every sample is 0, which
 * the level shift of unsigned samples (Annex G) turns into 128, middle gray.
 */
function grayJpx(side: number): number[] {
  return [
    0xff, 0x4f,                                                                      // SOC
    0xff, 0x51, ...be(41, 2), ...be(0, 2), ...be(side, 4), ...be(side, 4), ...be(0, 8), // SIZ
    ...be(side, 4), ...be(side, 4), ...be(0, 8), ...be(1, 2), 7, 1, 1,
    0xff, 0x52, ...be(12, 2), 0, 0, ...be(1, 2), 0, 0, 4, 4, 0, 1,                   // COD
    0xff, 0x5c, ...be(4, 2), 0x40, 0x40,                                             // QCD
    0xff, 0x90, ...be(10, 2), ...be(0, 2), ...be(15, 4), 0, 1,                       // SOT
    0xff, 0x93, 0x00,                                                                // SOD, the empty packet
    0xff, 0xd9,                                                                      // EOC
  ];
}

/** A black square, 64 pixels wide, as a Group 4 fax (ITU-T T.6). */
function blackFax(rows: number): number[] {
  // the first row: horizontal mode, a white run of 0, a black run of 64 (make-up 64, then 0); each
  // row after it is the same as the one above (vertical mode, twice); then the end of the page
  let bits = '001' + '00110101' + '0000001111' + '0000110111' + '11'.repeat(rows - 1) + '000000000001'.repeat(2);
  while (bits.length % 8) bits += '0';
  return bits.match(/.{8}/g)!.map((b) => parseInt(b, 2));
}

const JPX = { dict: '/Type /XObject /Subtype /Image /Width 64 /Height 64 /ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /JPXDecode', data: grayJpx(64) };
/** One that can't be unpacked: cut off after its size. */
const DAMAGED = { ...JPX, data: JPX.data.slice(0, 45) };
const FAX = { dict: '/Type /XObject /Subtype /Image /Width 64 /Height 64 /ColorSpace /DeviceGray /BitsPerComponent 1 /Filter /CCITTFaxDecode /DecodeParms << /K -1 /Columns 64 /Rows 64 >>', data: blackFax(64) };

/** A PDF whose pages each show the picture over the whole page, with `also` drawn after it. */
function scan(image: { dict: string; data: number[] }, pages = 1, also = ''): Uint8Array {
  const kids = Array.from({ length: pages }, (_, i) => `${5 + i} 0 R`).join(' ');
  return pdf([
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Kids [${kids}] /Count ${pages} >>`,
    image,
    { dict: '', data: latin(`q 200 0 0 200 0 0 cm /Im0 Do Q ${also}`) },
    ...Array.from({ length: pages }, () => '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Resources << /XObject << /Im0 3 0 R >> >> /Contents 4 0 R >>'),
  ]);
}

/** The color in the middle of a picture (a data: address). */
async function middle(src: string): Promise<number[]> {
  const img = await loadImage(Buffer.from(src.split(',')[1], 'base64'));
  const ctx = createCanvas(img.width, img.height).getContext('2d');
  ctx.drawImage(img, 0, 0);
  return [...ctx.getImageData(img.width >> 1, img.height >> 1, 1, 1).data].slice(0, 3);
}

describe('scanned PDF pages', () => {
  it('draws a page stored as a JPEG 2000 picture', async () => {
    const pages = await pdfPages(scan(JPX));
    expect(await middle(pages![0].src)).toEqual([128, 128, 128]);
    expect(await middle((await pdfFirstPage(scan(JPX)))!.src)).toEqual([128, 128, 128]);
  });

  it('draws a page stored as a fax picture', async () => {
    expect(await middle((await pdfPages(scan(FAX)))![0].src)).toEqual([0, 0, 0]);
  });

  it('marks a page whose picture cannot be decoded as not drawn, on every page that shows it', async () => {
    const bytes = scan(DAMAGED, 4);
    // (marked, not null: the file opened, and its pages keep their places and numbers)
    expect((await pdfPages(bytes))!.map((p) => [p.failed, p.of])).toEqual(Array(4).fill([true, 4]));
    expect(await pdfFirstPage(bytes)).toBeNull();
    const reader = await openPdf(bytes);
    expect(await reader!.picture(1)).toBeNull();
    reader!.close();
  });

  it('keeps a page that has more on it than the picture that is missing, and says so', async () => {
    const pages = await pdfPages(scan(DAMAGED, 3, '0 0 200 100 re f'));
    expect(pages!.map((p) => [!!p.failed, !!p.incomplete])).toEqual([[false, true], [false, true], [false, true]]);
    // (shown alone too: an embedded PDF's first page, and an attachment's page)
    expect((await pdfFirstPage(scan(DAMAGED, 1, '0 0 200 100 re f')))!.incomplete).toBe(true);
    const reader = (await openPdf(scan(DAMAGED, 2, '0 0 200 100 re f')))!;
    expect(await reader.picture(2)).not.toBeNull();
    expect([...reader.incomplete!]).toEqual([2]);
    reader.close();
  });

  it('notices a one-color stencil that cannot be decoded, and no other fault', async () => {
    const stencil = (o: typeof JPX) => ({ ...o, dict: o.dict.replace('/ColorSpace /DeviceGray /BitsPerComponent 8', '/ImageMask true /BitsPerComponent 1').replace('/ColorSpace /DeviceGray', '/ImageMask true') });
    const marks = async (b: Uint8Array) => (await pdfPages(b))!.map((p) => [!!p.failed, !!p.incomplete]);
    expect(await marks(scan(stencil(DAMAGED), 2))).toEqual([[true, false], [true, false]]);
    expect(await marks(scan(stencil(DAMAGED), 1, '0 0 200 100 re f'))).toEqual([[false, true]]);
    // (its names written with letters as codes: ISO 32000-1, 7.3.5)
    const coded = stencil(DAMAGED);
    expect(await marks(scan({ ...coded, dict: coded.dict.replace('/ImageMask', '/Image#4Dask').replace('/JPXDecode', '/JPX#44ecode') }, 1, '0 0 200 100 re f'))).toEqual([[false, true]]);
    // (one that can be, with text over it in a font that is not in the file or not even named, as an OCR layer)
    const layer = 'BT /F1 12 Tf 3 Tr 20 20 Td (scan) Tj ET /Fx 9 Tf';
    expect(await marks(scan(stencil(FAX), 2, layer))).toEqual([[false, false], [false, false]]);
  });

  it('is drawn once for the Live Preview when its picture cannot be decoded', async () => {
    const opened = async (bytes: Uint8Array): Promise<boolean> => {
      const one = pdfPagesKept(bytes);
      await one;
      await new Promise((ok) => setTimeout(ok, 0));
      return pdfPagesKept(bytes) === one;
    };
    expect(await opened(scan(DAMAGED))).toBe(true);
    expect(await opened(scan(DAMAGED, 1, '0 0 200 100 re f'))).toBe(true);
  });

  it('Import Structures from PDF names the pages with a picture it could not read', async () => {
    const got = await pdfDrawings(scan(DAMAGED, 2), async () => [1, 2], () => undefined);
    expect(got!.leftOut).toEqual([1, 2]);
  });
});

describe('a PDF in Japanese without its font inside', () => {
  it('is read through its character map', async () => {
    const bytes = pdf([
      '<< /Type /Catalog /Pages 2 0 R >>',
      '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',
      { dict: '', data: latin('BT /F1 20 Tf 20 100 Td <82A082A2> Tj ET') },
      '<< /Type /Font /Subtype /Type0 /BaseFont /Ryumin-Light-90ms-RKSJ-H /Encoding /90ms-RKSJ-H /DescendantFonts [6 0 R] >>',
      '<< /Type /Font /Subtype /CIDFontType0 /BaseFont /Ryumin-Light /CIDSystemInfo << /Registry (Adobe) /Ordering (Japan1) /Supplement 2 >> /FontDescriptor 7 0 R /DW 1000 >>',
      '<< /Type /FontDescriptor /FontName /Ryumin-Light /Flags 6 /FontBBox [0 -200 1000 900] /ItalicAngle 0 /Ascent 850 /Descent -150 /CapHeight 700 /StemV 80 >>',
    ]);
    // (the two hiragana letters of Shift JIS 82A0 and 82A2)
    expect(await pdfText(bytes)).toBe('あい');
    // (Manuscript Check, Import SI and its pictures read PDFs their own way)
    expect((await readPdf('Example.pdf', bytes)).tokens.join('')).toBe('あい');
    expect(JSON.stringify((await readSiPdf('Example.pdf', bytes)).paras)).toContain('あい');
    const pages = (await PdfPages.open(bytes))!;
    expect((await pages.spans(1)).map((x) => x.text).join('')).toBe('あい');
    pages.close();
  });
});
