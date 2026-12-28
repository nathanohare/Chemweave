// @vitest-environment jsdom
//
// A small Word file with many bookmarks on one long paragraph of a table cell, and a cross-reference,
// took gigabytes of memory to open: the paragraph's words were copied for each bookmark.
import { describe, expect, it } from 'vitest';
import { zipSync, strToU8 } from 'fflate';
import { readDocx } from '../src/io/docx-read';

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';

describe('a Word file with thousands of bookmarks in a table cell', () => {
  it('opens without copying the paragraph for each one', async () => {
    const marks = Array.from({ length: 4000 }, (_, i) => `<w:bookmarkStart w:id="${i}" w:name="_Ref${i}"/><w:bookmarkEnd w:id="${i}"/>`).join('');
    // (two runs, so their words must be joined into new text each time they are read)
    const cell = `<w:p>${marks}<w:r><w:t>${'w '.repeat(100_000)}</w:t></w:r><w:r><w:rPr><w:b/></w:rPr><w:t>end</w:t></w:r></w:p>`;
    const body = `<w:tbl><w:tr><w:tc>${cell}</w:tc></w:tr></w:tbl><w:p><w:fldSimple w:instr=" REF _Ref1 \\h "><w:r><w:t>w</w:t></w:r></w:fldSimple></w:p>`;
    const bytes = zipSync({ 'word/document.xml': strToU8(`<?xml version="1.0"?><w:document ${W}><w:body>${body}</w:body></w:document>`) });
    const before = process.memoryUsage().heapUsed;
    const { doc } = await readDocx(bytes);
    const grown = process.memoryUsage().heapUsed - before;
    expect(Object.keys(doc.objects ?? {}).length).toBeGreaterThan(0);
    expect(grown).toBeLessThan(400e6);
  }, 60_000);

  it('and thousands of references to one long caption open quickly', async () => {
    const caption = `<w:p><w:bookmarkStart w:id="1" w:name="_Ref1"/><w:r><w:t xml:space="preserve">${'w '.repeat(200_000)}Table </w:t></w:r><w:fldSimple w:instr=" SEQ Table "><w:r><w:t>1</w:t></w:r></w:fldSimple><w:r><w:t xml:space="preserve"> end</w:t></w:r><w:bookmarkEnd w:id="1"/></w:p>`;
    const ref = '<w:p><w:fldSimple w:instr=" REF _Ref1 \\h "><w:r><w:t>Table 1</w:t></w:r></w:fldSimple></w:p>';
    const bytes = zipSync({ 'word/document.xml': strToU8(`<?xml version="1.0"?><w:document ${W}><w:body>${caption}${ref.repeat(3000)}</w:body></w:document>`) });
    const t = performance.now();
    await readDocx(bytes);
    expect(performance.now() - t).toBeLessThan(6000);
  }, 120_000);
});
