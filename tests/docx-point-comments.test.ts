// @vitest-environment jsdom
//
// A Word comment on a point, with no text in its range (commentRangeStart then commentRangeEnd
// straight after it, as Word saves a comment put in with nothing selected): kept on the character
// before it when the file is opened, instead of being dropped, and kept when saved back to Word.

import { describe, it, expect } from 'vitest';
import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate';
import { readDocx, writeDocx, type DocxDeps } from '../src/io/docx';
import { cmtIds } from '../src/document/comments';

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/';
const deps: DocxDeps = { async picture() { return null; } };
const u8 = (s: string) => new Uint8Array(strToU8(s));
const rels = (list: [string, string, string][]) => `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${list.map(([id, type, target]) => `<Relationship Id="${id}" Type="${type}" Target="${target}"/>`).join('')}</Relationships>`;
const comment = (id: number, text: string) => `<w:comment w:id="${id}" w:author="Researcher" w:date="2026-10-14T16:00:00Z"><w:p><w:r><w:t>${text}</w:t></w:r></w:p></w:comment>`;

function wordFile(body: string): Uint8Array {
  return zipSync({
    '[Content_Types].xml': u8('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/></Types>'),
    '_rels/.rels': u8(rels([['rId1', `${R}officeDocument`, 'word/document.xml']])),
    'word/_rels/document.xml.rels': u8(rels([['rId4', `${R}comments`, 'comments.xml']])),
    'word/document.xml': u8(`<?xml version="1.0"?><w:document ${W}><w:body>${body}<w:sectPr/></w:body></w:document>`),
    'word/comments.xml': u8(`<?xml version="1.0"?><w:comments ${W}>${comment(0, 'Add the solvent here')}${comment(1, 'Whole word')}</w:comments>`),
  });
}

// "Benzene was stirred." with a point comment just after "Benzene", and an ordinary comment on "stirred"
const body = '<w:p><w:r><w:t>Benzene</w:t></w:r><w:commentRangeStart w:id="0"/><w:commentRangeEnd w:id="0"/><w:r><w:commentReference w:id="0"/></w:r>'
  + '<w:r><w:t xml:space="preserve"> was </w:t></w:r><w:commentRangeStart w:id="1"/><w:r><w:t>stirred</w:t></w:r><w:commentRangeEnd w:id="1"/><w:r><w:commentReference w:id="1"/></w:r><w:r><w:t>.</w:t></w:r></w:p>';

const textOf = (runs: { text: string; cmt?: string }[], id: number) => runs.filter((r) => cmtIds(r.cmt).includes(id)).map((r) => r.text).join('');

describe('a Word comment on a point (a range with no text)', () => {
  it('is kept when the file is opened, on the character before it', async () => {
    const { doc } = await readDocx(wordFile(body));
    expect(Object.values(doc.comments ?? {}).map((c) => c.text).sort()).toEqual(['Add the solvent here', 'Whole word']);
    expect(textOf(doc.runs, 0)).toBe('e');
    // (the ordinary comment keeps its own range only)
    expect(textOf(doc.runs, 1)).toBe('stirred');
  });

  it('is still there after saving to Word and opening again', async () => {
    const bytes = await writeDocx((await readDocx(wordFile(body))).doc, deps);
    expect(strFromU8(unzipSync(bytes)['word/comments.xml'])).toContain('Add the solvent here');
    const again = (await readDocx(bytes)).doc;
    expect(Object.values(again.comments ?? {}).map((c) => c.text).sort()).toEqual(['Add the solvent here', 'Whole word']);
  });
});
