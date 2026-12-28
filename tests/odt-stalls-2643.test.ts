// @vitest-environment jsdom
//
// Small OpenDocument files that took seconds to open: a tall merged cell with borders, a long caption
// referred to from a row repeated many times, and one picture cropped in many frames.
import { describe, expect, it } from 'vitest';
import { zipSync, strToU8 } from 'fflate';
import { readOdt } from '../src/io/odt';

const NS = 'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0" xmlns:draw="urn:oasis:names:tc:opendocument:xmlns:drawing:1.0" xmlns:svg="urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0" xmlns:xlink="http://www.w3.org/1999/xlink"';
const file = (body: string, styles = '', parts: Record<string, Uint8Array> = {}) => zipSync({ ...parts, mimetype: strToU8('application/vnd.oasis.opendocument.text'), 'content.xml': strToU8(`<?xml version="1.0"?><office:document-content ${NS}><office:automatic-styles>${styles}</office:automatic-styles><office:body><office:text>${body}</office:text></office:body></office:document-content>`) });
const timed = (bytes: Uint8Array) => { const t = performance.now(); const { doc } = readOdt(bytes); return { doc, ms: performance.now() - t }; };

describe('an OpenDocument text', () => {
  it('with a very tall merged cell with borders opens quickly', () => {
    const n = 30_000, st = '<style:style style:name="c" style:family="table-cell"><style:table-cell-properties fo:border="1pt solid #000000"/></style:style>';
    const { ms } = timed(file(`<table:table><table:table-column table:number-columns-repeated="2"/><table:table-row><table:table-cell table:style-name="c" table:number-rows-spanned="${n}"><text:p>a</text:p></table:table-cell><table:table-cell><text:p>b</text:p></table:table-cell></table:table-row><table:table-row table:number-rows-repeated="${n - 1}"><table:covered-table-cell/><table:table-cell><text:p>b</text:p></table:table-cell></table:table-row></table:table>`, st));
    expect(ms).toBeLessThan(6000);
  }, 60_000);

  it('with a long caption referred to from a repeated row opens quickly', () => {
    const { ms } = timed(file(`<text:p>${'w '.repeat(100_000)}<text:sequence text:ref-name="r0" text:name="Table" text:formula="ooow:Table+1" style:num-format="1">1</text:sequence></text:p><table:table><table:table-column/><table:table-row table:number-rows-repeated="8000"><table:table-cell><text:p><text:sequence-ref text:reference-format="category-and-value" text:ref-name="r0">Table 1</text:sequence-ref></text:p></table:table-cell></table:table-row></table:table>`));
    expect(ms).toBeLessThan(6000);
  }, 60_000);

  it('with one picture cropped in many places opens quickly', () => {
    const svg = `<?xml version="1.0"?><!--${' '.repeat(8_000_000 - 500)}--><svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"/>`;
    const st = '<style:style style:name="g" style:family="graphic"><style:graphic-properties fo:clip="rect(0.1in, 0.1in, 0.1in, 0.1in)"/></style:style>';
    const frame = '<draw:frame draw:style-name="g" svg:width="1in" svg:height="1in"><draw:image xlink:href="Pictures/a.svg"/></draw:frame>';
    const { ms } = timed(file(`<text:p>${frame.repeat(4000)}</text:p>`, st, { 'Pictures/a.svg': strToU8(svg) }));
    expect(ms).toBeLessThan(6000);
  }, 120_000);
});
