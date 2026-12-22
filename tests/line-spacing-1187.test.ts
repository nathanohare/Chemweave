// @vitest-environment jsdom
//
// Line spacing a damaged or hostile Word, OpenDocument or RTF file gives (negative, zero, endless) is
// held to what a paragraph can have: Word's Paragraph box takes up to 132 lines or 1584 points.

import { describe, it, expect } from 'vitest';
import { strToU8 } from 'fflate';
import { readDocx } from '../src/io/docx-read';
import { readOdt, zipFiles } from '../src/io/odt';
import { readRtf } from '../src/io/rtf';
import { Package, REL } from '../src/io/ooxml';

const docx = (line: string, rule: string) => {
  const pkg = new Package();
  pkg.relate('', REL.officeDocument, 'word/document.xml');
  pkg.add('word/document.xml', `<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:pPr><w:spacing w:line="${line}" w:lineRule="${rule}"/></w:pPr><w:r><w:t>Text</w:t></w:r></w:p><w:sectPr/></w:body></w:document>`, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml');
  return readDocx(pkg.build()).then((r) => r.doc.paras[0]);
};
const odt = (attrs: string) => {
  const ns = ['office', 'text', 'style'].map((n) => `xmlns:${n}="urn:oasis:names:tc:opendocument:xmlns:${n}:1.0"`).join(' ') + ' xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0"';
  const content = `<?xml version="1.0"?><office:document-content ${ns}><office:automatic-styles><style:style style:name="P1" style:family="paragraph"><style:paragraph-properties ${attrs}/></style:style></office:automatic-styles><office:body><office:text><text:p text:style-name="P1">Text</text:p></office:text></office:body></office:document-content>`;
  return readOdt(zipFiles([['mimetype', strToU8('application/vnd.oasis.opendocument.text'), false], ['content.xml', strToU8(content), true]])).doc.paras[0];
};

describe('line spacing out of range', () => {
  it('in a Word file is held to 1584 points, and a negative one is none', async () => {
    expect((await docx('480', 'exact')).linePt).toBe(24);
    expect((await docx('2000000000', 'exact')).linePt).toBe(1584);
    expect((await docx('-480', 'atLeast')).linePt).toBeUndefined();
  });

  it('in an OpenDocument file is held to 132 lines or 1584 points, and a negative one is none', () => {
    expect(odt('fo:line-height="150%"').line).toBe(1.5);
    expect(odt('fo:line-height="99999999%"').line).toBe(132);
    expect(odt('fo:line-height="-50%"').line).toBeUndefined();
    expect(odt('fo:line-height="24pt"')).toMatchObject({ linePt: 24, lineRule: 'exact' });
    expect(odt('fo:line-height="9999999pt"').linePt).toBe(1584);
    expect(odt('style:line-height-at-least="-12pt"').linePt).toBeUndefined();
    expect(odt('style:line-height-at-least="9999999pt"').linePt).toBe(1584);
  });

  it('in an RTF file is held to 1584 points', () => {
    const para = (sl: string) => (readRtf(strToU8(`{\\rtf1\\ansi\\pard${sl} Text\\par}`)).doc).paras[0];
    expect(para('\\sl-480\\slmult0').linePt).toBe(24);
    expect(para('\\sl-2000000000\\slmult0').linePt).toBe(1584);
  });
});
