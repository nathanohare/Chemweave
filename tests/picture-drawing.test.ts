// @vitest-environment jsdom
//
// The drawing kept inside exported pictures and PDFs (src/io/picture-drawing.ts): it comes back
// from PNG, SVG, PDF and EMF files as the same drawing, the files stay valid for every other
// program (PNG chunk CRCs, one SVG root, a PDF whose catalog names the attachment), and a picture
// without one, a damaged one or one that unpacks to too much gives nothing back.

import { describe, it, expect } from 'vitest';
import { zlibSync, deflateSync } from 'fflate';
import { inflateCapped } from '../src/io/inflate-capped';
import { Doc } from '../src/model';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { rgbaToPng, crc32 } from '../src/render/emf-read';
import { itemsToEmf } from '../src/render/emf';
import { writePdf } from '../src/io/pdf';
import { pictureDrawing } from '../src/io/clipboard';
import { writeBatchItem } from '../src/io/batch-convert';
import {
  PDF_FILE_NAME, drawingInPdf, drawingInPicture, drawingInPng, drawingInSvg, emfWithDrawing, isPictureFile, pngWithDrawing,
  svgWithDrawing, unzlibCapped,
} from '../src/io/picture-drawing';

/** Ethanol (CH3CH2OH) with a caption, as our own CDXML. */
function ethanol(): string {
  const doc = new Doc();
  doc.bulk(() => {
    const c1 = doc.addAtom(100, 100), c2 = doc.addAtom(112.5, 92.8), o = doc.addAtom(125, 100, 8);
    doc.addBond(c1.id, c2.id);
    doc.addBond(c2.id, o.id);
    doc.addCaption({ x: 95, y: 120, runs: [{ text: 'Ethanol – 99 % ' }, { text: 'é', bold: true }], justify: 'left' });
  });
  return writeCdxml(doc, { name: 'Picture.cdxml', own: true });
}

const counts = (cdxml: string) => { const d = readCdxml(cdxml).doc; return { atoms: d.atoms.size, bonds: d.bonds.size, captions: d.captions.size }; };

/** A 2 × 2 picture. */
const png = () => rgbaToPng(new Uint8Array(16).fill(200), 2, 2);

/** The chunks of a PNG, each with whether its CRC is right. */
function chunks(b: Uint8Array): { type: string; ok: boolean }[] {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const out: { type: string; ok: boolean }[] = [];
  for (let at = 8; at + 12 <= b.length;) {
    const n = v.getUint32(at);
    out.push({ type: String.fromCharCode(...b.subarray(at + 4, at + 8)), ok: crc32(b.subarray(at + 4, at + 8 + n)) === v.getUint32(at + 8 + n) });
    at += 12 + n;
  }
  return out;
}

describe('the drawing inside a PNG', () => {
  it('comes back as the same drawing, in a valid file', () => {
    const cdxml = ethanol();
    const out = pngWithDrawing(png(), cdxml);
    expect(drawingInPng(out)).toBe(cdxml);
    expect(counts(drawingInPng(out)!)).toEqual({ atoms: 3, bonds: 2, captions: 1 });
    const cs = chunks(out);
    expect(cs.every((c) => c.ok)).toBe(true);
    expect(cs[0].type).toBe('IHDR');
    expect(cs[cs.length - 1].type).toBe('IEND');
    expect(cs.filter((c) => c.type === 'iTXt')).toHaveLength(1);
  });

  it('is replaced, not added to, when the picture is exported again', () => {
    const once = pngWithDrawing(png(), ethanol());
    const twice = pngWithDrawing(once, '<CDXML></CDXML>');
    expect(chunks(twice).filter((c) => c.type === 'iTXt')).toHaveLength(1);
    expect(drawingInPng(twice)).toBe('<CDXML></CDXML>');
  });

  it('is pasted back as the drawing', () => {
    const d = pictureDrawing(pngWithDrawing(png(), ethanol()), 'image/png');
    expect(d?.atoms.size).toBe(3);
  });

  it('is nothing in a plain PNG, or in a PNG cut short', () => {
    expect(drawingInPng(png())).toBeNull();
    const out = pngWithDrawing(png(), ethanol());
    expect(drawingInPng(out.subarray(0, out.length - 40))).toBeNull();
    expect(pictureDrawing(png(), 'image/png')).toBeNull();
  });
});

describe('the drawing inside an SVG', () => {
  const svg = '<?xml version="1.0"?>\n<svg xmlns="http://www.w3.org/2000/svg" width="10pt" height="10pt" viewBox="0 0 10 10"><path d="M0 0L10 10"/></svg>';

  it('comes back as the same drawing, and the SVG still reads as one picture', () => {
    const cdxml = ethanol();
    const out = svgWithDrawing(svg, cdxml);
    expect(drawingInSvg(out)).toBe(cdxml);
    const parsed = new DOMParser().parseFromString(out, 'image/svg+xml');
    expect(parsed.getElementsByTagName('parsererror')).toHaveLength(0);
    expect(parsed.documentElement.localName).toBe('svg');
    expect(parsed.documentElement.firstElementChild?.localName).toBe('metadata');
    expect(parsed.getElementsByTagName('path')).toHaveLength(1);
  });

  it('survives the text being wrapped differently (an editor saving it again)', () => {
    const out = svgWithDrawing(svg, ethanol()).replace(/\n/g, '\r\n  ');
    expect(counts(drawingInSvg(out)!).atoms).toBe(3);
  });

  it('is pasted back as the drawing', () => {
    expect(pictureDrawing(new TextEncoder().encode(svgWithDrawing(svg, ethanol())), 'image/svg+xml')?.bonds.size).toBe(2);
  });

  it('is nothing in a plain SVG or a damaged one', () => {
    expect(drawingInSvg(svg)).toBeNull();
    const out = svgWithDrawing(svg, ethanol());
    expect(drawingInSvg(out.replace(/(id="chemweave-drawing"[^>]*>\s*)\S{10}/, '$1!!!!!!!!!!'))).toBeNull();
  });
});

describe('the drawing attached to a PDF', () => {
  const page = { w: 100, h: 50, items: [] };
  const write = (cdxml: string) => writePdf([page], { image: async () => null, attachments: [{ name: PDF_FILE_NAME, mime: 'application/xml', description: 'The drawing', data: new TextEncoder().encode(cdxml) }] });

  it('is named in the catalog and comes back as the same drawing', async () => {
    const cdxml = ethanol();
    const pdf = await write(cdxml);
    const text = new TextDecoder('latin1').decode(pdf);
    expect(text).toMatch(/\/Type \/Catalog [^]*\/Names << \/EmbeddedFiles << \/Names \[\(Chemweave drawing\.cdxml\) \d+ 0 R\] >> >> \/AF \[\d+ 0 R\]/);
    expect(text).toContain('/Subtype /application#2Fxml');
    expect(drawingInPdf(pdf)).toBe(cdxml);
    expect(drawingInPicture(pdf)).toBe(cdxml);
  });

  it('is found when the stream is written uncompressed with its length in an object of its own', () => {
    const cdxml = ethanol();
    const body = new TextEncoder().encode(cdxml);
    const pdf = new TextEncoder().encode(`%PDF-1.7\n1 0 obj\n<< /Type /EmbeddedFile /Length 2 0 R >>\nstream\n${cdxml}\nendstream\nendobj\n2 0 obj\n${body.length}\nendobj\ntrailer\n<< >>\n%%EOF\n`);
    expect(drawingInPdf(pdf)).toBe(cdxml);
  });

  it('is nothing in a PDF without one, and the catalog has no Names then', async () => {
    const pdf = await writePdf([page], { image: async () => null });
    expect(new TextDecoder('latin1').decode(pdf)).not.toContain('/EmbeddedFiles');
    expect(drawingInPdf(pdf)).toBeNull();
  });
});

describe('the drawing inside an EMF', () => {
  it('comes back from an exported metafile', () => {
    const emf = itemsToEmf([], { x1: 0, y1: 0, x2: 10, y2: 10 });
    expect(drawingInPicture(emfWithDrawing(emf, ethanol()))).toBe(ethanol());
  });
});

describe('Batch Convert', () => {
  it('keeps the drawing in SVG pictures when asked, and not otherwise', async () => {
    const it0 = { name: 'ethanol', doc: readCdxml(ethanol()).doc };
    const kept = await writeBatchItem(it0, 'svg', 300, true) as string;
    expect(counts(drawingInSvg(kept)!).atoms).toBe(3);
    expect(drawingInSvg(await writeBatchItem(it0, 'svg') as string)).toBeNull();
  });
});

describe('guards', () => {
  it('stops unpacking past the limit', () => {
    const big = zlibSync(new Uint8Array(100_000));
    expect(unzlibCapped(big, 1000)).toBeNull();
    expect(unzlibCapped(big)?.length).toBe(100_000);
    expect(unzlibCapped(new Uint8Array([1, 2, 3]))).toBeNull();
  });

  it('stops a small file that unpacks to a lot before it is all unpacked', () => {
    // 64 MB of zeros packs to about 64 KB; one push would hand all 64 MB over at once
    const bomb = zlibSync(new Uint8Array(64 * 1024 * 1024));
    const out = inflateCapped(bomb, { most: 1024 * 1024 });
    expect(out).toBeNull();
    // (the same through raw deflate, as the EMF comment record packs it)
    expect(inflateCapped(deflateSync(new Uint8Array(8 * 1024 * 1024)), { raw: true, most: 1024 * 1024 })).toBeNull();
    expect(inflateCapped(deflateSync(new Uint8Array(5000)), { raw: true })?.length).toBe(5000);
  });

  it('keeps an SVG well formed when its root is empty or has ">" in an attribute', () => {
    for (const svg of ['<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>', '<svg xmlns="http://www.w3.org/2000/svg" data-x="a>b"><path d="M0 0"/></svg>']) {
      const out = svgWithDrawing(svg, ethanol());
      const parsed = new DOMParser().parseFromString(out, 'image/svg+xml');
      expect(parsed.getElementsByTagName('parsererror')).toHaveLength(0);
      expect(parsed.documentElement.firstElementChild?.localName).toBe('metadata');
      expect(counts(drawingInSvg(out)!).atoms).toBe(3);
    }
  });

  it('decides quickly whether text with many comments is an SVG', () => {
    const t0 = performance.now();
    expect(isPictureFile(new TextEncoder().encode('<!---->'.repeat(500) + 'x'))).toBe(false);
    expect(isPictureFile(new TextEncoder().encode('<?xml version="1.0"?><!-- a --><!DOCTYPE svg><svg/>'))).toBe(true);
    expect(performance.now() - t0).toBeLessThan(200);
  });

  it('finds the drawing in an SVG written with single quotes', () => {
    const out = svgWithDrawing('<svg xmlns="http://www.w3.org/2000/svg"></svg>', ethanol()).replace(/"/g, "'");
    expect(counts(drawingInSvg(out)!).atoms).toBe(3);
  });

  it('tells pictures from drawings', () => {
    expect(isPictureFile(png())).toBe(true);
    expect(isPictureFile(new TextEncoder().encode('%PDF-1.7\n'))).toBe(true);
    expect(isPictureFile(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>'))).toBe(true);
    expect(isPictureFile(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe(true);
    expect(isPictureFile(new TextEncoder().encode(ethanol()))).toBe(false);
    // a molfile whose title starts like a BMP's "BM"
    expect(isPictureFile(new TextEncoder().encode('BMS-ethanol\n  Chemweave\n\n  3  2  0  0  0  0  0  0  0  0999 V2000\n'))).toBe(false);
  });
});

describe('pictures changed elsewhere', () => {
  it('a PNG made another size after export no longer gives the drawing', () => {
    const out = pngWithDrawing(png(), ethanol());
    const changed = out.slice();
    const v = new DataView(changed.buffer);
    v.setUint32(16, 3); // width 2 → 3
    v.setUint32(29, crc32(changed.subarray(12, 29)));
    expect(drawingInPng(out)).not.toBeNull();
    expect(drawingInPng(changed)).toBeNull();
  });

  it('a PDF whose attached file has no /Type is still read, through the /EF entry', () => {
    const cdxml = ethanol();
    const body = new TextEncoder().encode(cdxml);
    const pdf = new TextEncoder().encode(`%PDF-1.7\n1 0 obj\n<< /Type /Filespec /F (a.cdxml) /EF << /F 2 0 R >> >>\nendobj\n2 0 obj\n<< /Length ${body.length} >>\nstream\n${cdxml}\nendstream\nendobj\ntrailer\n<< >>\n%%EOF\n`);
    expect(drawingInPdf(pdf)).toBe(cdxml);
  });

  it('a PDF full of /EmbeddedFile names with no streams is given up on quickly', () => {
    const pdf = new TextEncoder().encode('%PDF-1.7\n1 0 obj\n' + '/EmbeddedFile '.repeat(200_000) + '\nendobj\n%%EOF\n');
    const t0 = performance.now();
    expect(drawingInPdf(pdf)).toBeNull();
    expect(performance.now() - t0).toBeLessThan(1000);
  });
});
