// @vitest-environment jsdom
//
// Pictures exported with their drawing inside: exporting an SVG that already holds one again keeps a single
// block (not two with the same id), and a PDF whose attached-file dictionary has the word "stream" in a name
// still gives the drawing back. The drawing here is a made-up CDXML stub, not chemistry.
import { describe, it, expect } from 'vitest';
import { zlibSync } from 'fflate';
import { drawingInPdf, drawingInSvg, svgWithDrawing, SVG_ID, emfWithDrawing, drawingInPicture } from '../src/io/picture-drawing';
import { itemsToEmf } from '../src/render/emf';

const cdxml = (name: string) => `<?xml version="1.0"?>\n<CDXML CreationProgram="test"><page id="1"><t id="2" p="10 10"><s>${name}</s></t></page></CDXML>`;
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10"/></svg>';

describe('SVG exported again', () => {
  it('keeps one drawing block, the new drawing', () => {
    const once = svgWithDrawing(SVG, cdxml('first'));
    const twice = svgWithDrawing(once, cdxml('second'));
    expect(twice.split(`id="${SVG_ID}"`)).toHaveLength(2);
    expect(twice.match(/<metadata/g)).toHaveLength(1);
    expect(drawingInSvg(twice)).toBe(cdxml('second'));
    expect(twice).toContain('<rect');
  });
  it('leaves other metadata alone', () => {
    const other = SVG.replace('<rect', '<metadata><dc:title xmlns:dc="http://purl.org/dc/elements/1.1/">Ethanol</dc:title></metadata><rect');
    const twice = svgWithDrawing(svgWithDrawing(other, cdxml('a')), cdxml('b'));
    expect(twice).toContain('Ethanol');
    expect(drawingInSvg(twice)).toBe(cdxml('b'));
    expect(twice.split(`id="${SVG_ID}"`)).toHaveLength(2);
  });
});

describe('a PDF attachment found by its stream keyword', () => {
  it('is not thrown off by the word stream in the dictionary', () => {
    const body = cdxml('pdf');
    // the file specification names its file "upstream.cdxml": the first "stream" in the object is in a string
    const pdf = new TextEncoder().encode(`%PDF-1.7\n1 0 obj\n<< /Type /EmbeddedFile /Params << /Desc (the stream of data) >> /Length ${body.length} >>\nstream\n${body}\nendstream\nendobj\ntrailer\n<< >>\n%%EOF\n`);
    expect(drawingInPdf(pdf)).toBe(body);
  });
  it('still reads one compressed with Flate', () => {
    const body = cdxml('flate');
    const z = zlibSync(new TextEncoder().encode(body));
    const head = new TextEncoder().encode(`%PDF-1.7\n1 0 obj\n<< /Type /EmbeddedFile /Filter /FlateDecode /Length ${z.length} >>\nstream\n`);
    const tail = new TextEncoder().encode('\nendstream\nendobj\ntrailer\n<< >>\n%%EOF\n');
    const pdf = new Uint8Array(head.length + z.length + tail.length);
    pdf.set(head, 0); pdf.set(z, head.length); pdf.set(tail, head.length + z.length);
    expect(drawingInPdf(pdf)).toBe(body);
  });
});

describe('SVG exported again, other metadata', () => {
  it('removes our block when it is not the first thing in a metadata element, and keeps the rest', () => {
    const meta = `<metadata><dc:title xmlns:dc="http://purl.org/dc/elements/1.1/">Ethanol</dc:title><cw:drawing xmlns:cw="urn:x-chemweave:drawing" id="${SVG_ID}" encoding="zlib-base64">AAAA</cw:drawing><dc:creator xmlns:dc="http://purl.org/dc/elements/1.1/">Researcher</dc:creator></metadata>`;
    const old = SVG.replace('<rect', `${meta}<rect`);
    const out = svgWithDrawing(old, cdxml('new'));
    expect(out.split(`id="${SVG_ID}"`)).toHaveLength(2);
    expect(out).toContain('Ethanol');
    expect(out).toContain('Researcher');
    expect(drawingInSvg(out)).toBe(cdxml('new'));
  });
  it('removes a block in a metadata element of its own (single quotes, another prefix) with nothing left behind', () => {
    const old = SVG.replace('<rect', `<metadata><x:drawing xmlns:x="urn:x-chemweave:drawing" id='${SVG_ID}'>AAAA</x:drawing></metadata><rect`);
    const out = svgWithDrawing(old, cdxml('new'));
    expect(out.match(/<metadata/g)).toHaveLength(1);
    expect(out).not.toContain('x:drawing');
  });
});

describe('EMF exported again', () => {
  it('keeps one drawing comment (the new one), and the header counts stay true', () => {
    const emf = itemsToEmf([], { x1: 0, y1: 0, x2: 10, y2: 10 });
    const once = emfWithDrawing(emf, cdxml('first'));
    const twice = emfWithDrawing(once, cdxml('second'));
    expect(drawingInPicture(twice)).toBe(cdxml('second'));
    // the same size as an EMF given the second drawing directly (the first is gone, not left beside it)
    const direct = emfWithDrawing(emf, cdxml('second'));
    expect(twice.length).toBe(direct.length);
    const v = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset, b.byteLength);
    expect(v(twice).getUint32(48, true)).toBe(twice.length);
    expect(v(twice).getUint32(52, true)).toBe(v(direct).getUint32(52, true));
  });
});
