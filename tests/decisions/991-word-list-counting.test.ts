// @vitest-environment jsdom
//
// Decision (coordinators #991, maintainer 2026-12-11): Word lists are counted as Word counts them.
// Numbering instances (w:num) that share a numbering definition (w:abstractNum) count on together,
// past other text, unless a start override (w:lvlOverride/w:startOverride) starts that level again
// where the instance is first used; an instance of another definition is a list of its own.
// (ECMA-376 Part 1, 17.9.8 lvlOverride, 17.9.15 num, 17.9.27 startOverride.)
import { describe, it, expect } from 'vitest';
import { zipSync, strToU8 } from 'fflate';
import { readDocx } from '../../src/io/docx';
import { listMarkers } from '../../src/text/paragraphs';

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/';
const file = (body: string, numbering: string): Uint8Array => zipSync({
  '[Content_Types].xml': strToU8('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/></Types>'),
  '_rels/.rels': strToU8(`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${R}officeDocument" Target="word/document.xml"/></Relationships>`),
  'word/_rels/document.xml.rels': strToU8(`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId2" Type="${R}numbering" Target="numbering.xml"/></Relationships>`),
  'word/document.xml': strToU8(`<?xml version="1.0"?><w:document ${W}><w:body>${body}<w:sectPr/></w:body></w:document>`),
  'word/numbering.xml': strToU8(`<?xml version="1.0"?><w:numbering ${W}>${numbering}</w:numbering>`),
});
const lvl = `<w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1."/></w:lvl>`;
const item = (t: string, numId: number) => `<w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="${numId}"/></w:numPr></w:pPr><w:r><w:t>${t}</w:t></w:r></w:p>`;
const para = (t: string) => `<w:p><w:r><w:t>${t}</w:t></w:r></w:p>`;

describe('decision: Word lists count as Word counts them (coordinators #991)', () => {
  it('two instances of one definition count on together; a start override or another definition starts again', async () => {
    const nb = `<w:abstractNum w:abstractNumId="0">${lvl}</w:abstractNum><w:abstractNum w:abstractNumId="1">${lvl}</w:abstractNum>`
      + '<w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>'
      + '<w:num w:numId="2"><w:abstractNumId w:val="0"/></w:num>'
      + '<w:num w:numId="3"><w:abstractNumId w:val="0"/><w:lvlOverride w:ilvl="0"><w:startOverride w:val="1"/></w:lvlOverride></w:num>'
      + '<w:num w:numId="4"><w:abstractNumId w:val="1"/></w:num>';
    const body = item('A', 1) + item('B', 1) + para('Between') + item('C', 2) + item('D', 3) + item('E', 4);
    const { doc } = await readDocx(file(body, nb));
    expect(listMarkers(doc.paras)).toEqual(['1.', '2.', null, '3.', '1.', '1.']);
  });
});
