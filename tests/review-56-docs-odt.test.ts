// @vitest-environment jsdom
//
// Shape groups, links and other shapes anchored to the page in an OpenDocument text: LibreOffice writes them
// beside the paragraphs (ODF 1.3 Part 3, 10.3 and 19.874 text:anchor-type). Every file here is built in the test.
import { describe, expect, it } from 'vitest';
import { strToU8, zipSync } from 'fflate';
import { readOdt } from '../src/io/odt';

const ODF = 'urn:oasis:names:tc:opendocument:xmlns';
// (a 1×1 PNG: PNG Specification, 2nd ed., 5.2 signature, 11.2 IHDR, IDAT, IEND)
const PNG = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0));
const read = (body: string) => {
  const { doc, warnings } = readOdt(zipSync({
    mimetype: strToU8('application/vnd.oasis.opendocument.text'),
    'content.xml': strToU8(`<?xml version="1.0"?><office:document-content xmlns:office="${ODF}:office:1.0" xmlns:text="${ODF}:text:1.0" xmlns:table="${ODF}:table:1.0" xmlns:draw="${ODF}:drawing:1.0" xmlns:svg="${ODF}:svg-compatible:1.0" xmlns:xlink="http://www.w3.org/1999/xlink"><office:body><office:text>${body}</office:text></office:body></office:document-content>`),
    'Pictures/a.png': PNG,
  }));
  const objects = doc.runs.filter((r) => r.obj !== undefined).map((r) => ({ link: r.link, ...doc.objects[r.obj!] })) as { kind: string; link?: string; w: number; float?: Record<string, unknown> }[];
  return { objects, kinds: objects.map((o) => o.kind), text: doc.runs.map((r) => r.text).join(''), warnings: warnings.join(' '), all: JSON.stringify(doc.objects) };
};
const picture = (cm: number) => `<draw:frame svg:width="${cm}cm" svg:height="1cm"><draw:image xlink:href="Pictures/a.png"/></draw:frame>`;
const box = '<draw:frame svg:width="3cm" svg:height="1cm" svg:x="2cm" svg:y="4cm"><draw:text-box><text:p>Boxed words</text:p></draw:text-box></draw:frame>';
const shape = '<draw:custom-shape text:anchor-type="page"><text:p>Shape text</text:p><draw:enhanced-geometry draw:type="rectangle"/></draw:custom-shape>';
const group = (inner: string) => `<draw:g text:anchor-type="page" text:anchor-page-number="1">${inner}</draw:g>`;

describe('ODT reader ▸ shapes anchored to the page', () => {
  it('reads the pictures and text boxes of a group, once each, before the text, after it and in a section', () => {
    const g = group(`${picture(2)}<draw:g>${picture(1)}${box}</draw:g>`);
    for (const body of [`${g}<text:p>Words</text:p>`, `<text:p>Words</text:p>${g}`, `<text:section>${g}<text:p>Words</text:p></text:section>`]) {
      const got = read(body);
      expect(got.kinds, body).toEqual(['picture', 'picture', 'textbox']);
      expect(got.objects[0].w, body).toBeCloseTo(2 * 72 / 2.54, 0);
      expect(got.objects[1].w, body).toBeCloseTo(72 / 2.54, 0);
      // (the box is placed from the page, as its group is)
      expect(got.objects[2].float, body).toMatchObject({ xFrom: 'page', yFrom: 'page' });
      expect(got.text.replace(/\ufffc|\n/g, ''), body).toBe('Words');
      expect(got.all.split('Boxed words').length, body).toBe(2);
      expect(got.warnings, body).toBe('');
    }
  });

  it('keeps the link round a picture', () => {
    const got = read(`<draw:a xlink:type="simple" xlink:href="https://example.org/a">${picture(2)}</draw:a><text:p>Words</text:p>`);
    expect(got.objects.map((o) => [o.kind, o.link])).toEqual([['picture', 'https://example.org/a']]);
  });

  it('says other shapes were left out, on their own and in a group', () => {
    for (const body of [shape, group(shape), '<draw:rect text:anchor-type="page"/>']) {
      const got = read(`${body}<text:p>Words</text:p>`);
      expect(got.kinds, body).toEqual([]);
      expect(got.text.trim(), body).toBe('Words');
      expect(got.warnings, body).toMatch(/Drawn shapes were left out/);
    }
    expect(read(`${group(shape + picture(1))}<text:p>Words</text:p>`)).toMatchObject({ kinds: ['picture'], warnings: expect.stringMatching(/Drawn shapes were left out/) });
  });

  it('says so in a table cell, where such pictures are not read', () => {
    const cell = (inner: string) => read(`<table:table><table:table-row><table:table-cell>${inner}<text:p>Cell</text:p></table:table-cell></table:table-row></table:table>`).warnings;
    expect(cell(group(picture(1)))).toMatch(/anchored to the page inside a table cell/);
    expect(cell(shape)).toMatch(/Drawn shapes were left out/);
    // (a group with both says both; what is inside a text box is no shape of its own)
    expect(cell(group(shape + picture(1)))).toMatch(/Drawn shapes were left out/);
    expect(cell(group(shape + picture(1)))).toMatch(/anchored to the page inside a table cell/);
    expect(cell(group(box + picture(1)))).not.toMatch(/Drawn shapes were left out/);
    expect(cell('')).toBe('');
  });

  it('reads groups past the depth lists are followed to, and groups nested very deep', () => {
    const lists = (n: number, inner: string) => `${'<text:list><text:list-item>'.repeat(n)}${inner}${'</text:list-item></text:list>'.repeat(n)}`;
    expect(read(`${lists(80, `${group(picture(1))}<text:p>Deep</text:p>`)}<text:p>Words</text:p>`)).toMatchObject({ kinds: ['picture'], text: expect.stringContaining('Deep') });
    expect(read(`${'<draw:g>'.repeat(2000)}${picture(1)}${box}${'</draw:g>'.repeat(2000)}<text:p>Words</text:p>`).kinds).toEqual(['picture', 'textbox']);
  }, 60_000);
});
