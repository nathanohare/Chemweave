// @vitest-environment jsdom
//
// Pictures exported with their drawing inside: exporting an SVG that already holds one again keeps a single
// block (not two with the same id), and a PDF whose attached-file dictionary has the word "stream" in a name
// still gives the drawing back. The drawing here is a made-up CDXML stub, not chemistry.
import { describe, it, expect } from 'vitest';
import { zlibSync } from 'fflate';
import { drawingInPdf, drawingInSvg, svgWithDrawing, SVG_ID } from '../src/io/picture-drawing';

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
