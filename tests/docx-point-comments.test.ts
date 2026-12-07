// @vitest-environment jsdom
//
// A Word comment on a point, with no text in its range (commentRangeStart then commentRangeEnd
// straight after it, as Word saves a comment put in with nothing selected; ECMA-376 Part 1,
// 17.13.4.4 commentRangeStart): kept on the character before it when the file is opened (or the
// one after it, with none before it in its line), instead of being dropped, and saved back to Word
// as a point again. The text is made up.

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
    expect(textOf(again.runs, 0)).toBe('e');
    expect(textOf(again.runs, 1)).toBe('stirred');
  });

  it('is saved back to Word as a point, with nothing in its range, where it was', async () => {
    const bytes = await writeDocx((await readDocx(wordFile(body))).doc, deps);
    const xml = strFromU8(unzipSync(bytes)['word/document.xml']);
    const wid = commentWordId(bytes, 'Add the solvent here');
    // (its range starts and ends with no text between, just after "Benzene")
    const plain = xml.replace(/<w:commentReference[^>]*\/>/g, '').replace(/<w:t[^>]*>([^<]*)<\/w:t>/g, '$1').replace(/<(?!w:commentRange)[^>]+>/g, '');
    expect(plain).toContain(`Benzene<w:commentRangeStart w:id="${wid}"/><w:commentRangeEnd w:id="${wid}"/> was`);
  });
});

const para = (inner: string) => `<w:p>${inner}</w:p>`;
const point = (id: number) => `<w:commentRangeStart w:id="${id}"/><w:commentRangeEnd w:id="${id}"/><w:r><w:commentReference w:id="${id}"/></w:r>`;
const t = (s: string) => `<w:r><w:t xml:space="preserve">${s}</w:t></w:r>`;
/** Word's id of the comment with this text in a saved file. */
function commentWordId(bytes: Uint8Array, text: string): string {
  const xml = strFromU8(unzipSync(bytes)['word/comments.xml']);
  const m = new RegExp(`<w:comment [^>]*w:id="(\\d+)"[^>]*>(?:(?!</w:comment>)[\\s\\S])*${text}`).exec(xml);
  return m![1];
}

describe('a Word comment on a point with no character before it in its line', () => {
  it('at the start of a paragraph: on the character after it', async () => {
    const { doc } = await readDocx(wordFile(para(point(0) + t('Benzene was stirred.'))));
    expect(textOf(doc.runs, 0)).toBe('B');
    // (and saved back as a point before that character)
    const bytes = await writeDocx(doc, deps);
    const wid = commentWordId(bytes, 'Add the solvent here');
    const xml = strFromU8(unzipSync(bytes)['word/document.xml']).replace(/<w:t[^>]*>([^<]*)<\/w:t>/g, '$1').replace(/<(?!w:commentRange)[^>]+>/g, '');
    expect(xml).toContain(`<w:commentRangeStart w:id="${wid}"/><w:commentRangeEnd w:id="${wid}"/>Benzene`);
    expect(textOf((await readDocx(bytes)).doc.runs, 0)).toBe('B');
  });

  it('just after a line break: on the character after it', async () => {
    const { doc } = await readDocx(wordFile(para(t('Benzene') + '<w:r><w:br/></w:r>' + point(0) + t('Toluene'))));
    expect(textOf(doc.runs, 0)).toBe('T');
  });

  it('just after a line break that ends the paragraph: on the character before the break', async () => {
    const { doc } = await readDocx(wordFile(para(t('Benzene') + '<w:r><w:br/></w:r>' + point(0))));
    expect(textOf(doc.runs, 0)).toBe('e');
  });

  it('in an empty paragraph: on the paragraph before\'s last character, with a warning', async () => {
    const { doc, warnings } = await readDocx(wordFile(para(t('Benzene')) + para(point(0)) + para(t('Toluene'))));
    expect(textOf(doc.runs, 0)).toBe('e');
    expect(warnings.join(' ')).toMatch(/empty paragraph/);
  });

  it('in an empty first paragraph: on the next paragraph\'s first character', async () => {
    const { doc } = await readDocx(wordFile(para(point(0)) + para(t('Toluene'))));
    expect(textOf(doc.runs, 0)).toBe('T');
  });
});

describe('a Word comment\'s mark in odd places', () => {
  it('a mark inside its own range, before the range\'s text, marks only that text', async () => {
    const { doc } = await readDocx(wordFile(para(t('A') + '<w:commentRangeStart w:id="0"/><w:r><w:commentReference w:id="0"/></w:r>' + t('B') + '<w:commentRangeEnd w:id="0"/>' + t('C'))));
    expect(textOf(doc.runs, 0)).toBe('B');
  });

  it('a range over hidden text only: kept on the hidden text', async () => {
    const hidden = '<w:r><w:rPr><w:vanish/></w:rPr><w:t>note</w:t></w:r>';
    const { doc } = await readDocx(wordFile(para(t('Benzene') + '<w:commentRangeStart w:id="0"/>' + hidden + '<w:commentRangeEnd w:id="0"/><w:r><w:commentReference w:id="0"/></w:r>' + t(' was stirred.'))));
    const marked = doc.runs.filter((r) => cmtIds(r.cmt).includes(0));
    expect(marked).toHaveLength(1);
    expect(doc.objects[marked[0].obj!]).toMatchObject({ kind: 'field', code: 'hidden', text: 'note' });
  });
});
