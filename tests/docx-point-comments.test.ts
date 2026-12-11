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
// The text of a document part with every tag dropped except the comment range marks, read one
// tag at a time (no pattern replace, so a "<" left behind by one pass can't turn into a new tag).
function textAndRanges(xml: string): string {
  let out = '';
  let i = 0;
  while (i < xml.length) {
    if (xml[i] !== '<') { out += xml[i++]; continue; }
    const end = xml.indexOf('>', i);
    if (end < 0) { out += xml.slice(i); break; }
    const tag = xml.slice(i, end + 1);
    if (tag.startsWith('<w:commentRange')) out += tag;
    i = end + 1;
  }
  return out;
}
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
    const plain = textAndRanges(xml);
    expect(plain).toContain(`Benzene<w:commentRangeStart w:id="${wid}"/><w:commentRangeEnd w:id="${wid}"/> was`);
  });
});

const para = (inner: string) => `<w:p>${inner}</w:p>`;
const point = (id: number) => `<w:commentRangeStart w:id="${id}"/><w:commentRangeEnd w:id="${id}"/><w:r><w:commentReference w:id="${id}"/></w:r>`;
const t = (s: string) => `<w:r><w:t xml:space="preserve">${s}</w:t></w:r>`;
/** Word's id of the comment with this text in a saved file. */
function commentWordId(bytes: Uint8Array, text: string): string {
  const xml = strFromU8(unzipSync(bytes)['word/comments.xml']);
  const one = xml.split('<w:comment ').find((c) => c.includes(text))!;
  const m = /w:id="(\d+)"/.exec(one);
  return m![1];
}

describe('a Word comment on a point with no character before it in its line', () => {
  it('at the start of a paragraph: on the character after it', async () => {
    const { doc } = await readDocx(wordFile(para(point(0) + t('Benzene was stirred.'))));
    expect(textOf(doc.runs, 0)).toBe('B');
    // (and saved back as a point before that character)
    const bytes = await writeDocx(doc, deps);
    const wid = commentWordId(bytes, 'Add the solvent here');
    const xml = textAndRanges(strFromU8(unzipSync(bytes)['word/document.xml']));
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

// Outside review of the point comments (Chemweave #1058): each test below failed before its fix.
const tbl = (cell: string) => `<w:tbl><w:tblPr/><w:tblGrid><w:gridCol w:w="2000"/></w:tblGrid><w:tr><w:tc><w:tcPr><w:tcW w:w="2000" w:type="dxa"/></w:tcPr>${para(cell)}</w:tc></w:tr></w:tbl>`;
const NS_DRAW = 'xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"';
const textBox = (inner: string) => `<w:r><w:drawing ${NS_DRAW}><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="1828800" cy="457200"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:docPr id="1" name="Text Box 1"/><wp:cNvGraphicFramePr/>`
  + '<a:graphic><a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"><wps:wsp><wps:cNvSpPr txBox="1"/><wps:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="1828800" cy="457200"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></wps:spPr>'
  + `<wps:txbx><w:txbxContent>${inner}</w:txbxContent></wps:txbx><wps:bodyPr/></wps:wsp></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`;
const kindOf = (doc: { objects: Record<number, { kind: string } | undefined>; runs: { obj?: number; cmt?: string }[] }, id: number) =>
  doc.runs.filter((r) => cmtIds(r.cmt).includes(id)).map((r) => (r.obj !== undefined ? doc.objects[r.obj]?.kind : 'text'));

describe('a Word comment on a point: outside review', () => {
  it('in an empty paragraph after another empty one: on the last text before them both', async () => {
    const { doc } = await readDocx(wordFile(para(t('Benzene')) + para('') + para(point(0))));
    expect(textOf(doc.runs, 0)).toBe('e');
    expect(doc.comments?.[0]).toBeDefined();
  });

  // (kept since the outside review of #844: on the first paragraph's break, as a comment on just that break, which saves back as it was)
  it('in a file with no text at all: kept on the first paragraph break, and the warning does not say it was left out', async () => {
    const { doc, warnings } = await readDocx(wordFile(para(point(0)) + para('')));
    expect(doc.comments?.[0]).toBeDefined();
    expect(doc.runs.filter((r) => r.cmt).map((r) => r.text)).toEqual(['\n']);
    expect(warnings.join(' ')).not.toMatch(/empty paragraphs? .*left out/i);
  });

  it('in an empty first paragraph before a table: kept on the table, not lost in its first cell', async () => {
    const { doc } = await readDocx(wordFile(para(point(0)) + tbl(t('A')) + para(t('Toluene'))));
    expect(doc.comments?.[0]).toBeDefined();
    expect(kindOf(doc, 0)).toEqual(['table']);
  });

  it('in an empty text box paragraph: kept on the text box, never on the body text after it', async () => {
    const { doc } = await readDocx(wordFile(para(t('Benzene') + textBox(para(point(0)))) + para(t('Toluene'))));
    expect(textOf(doc.runs, 0)).not.toContain('T');
    expect(kindOf(doc, 0)).toEqual(['textbox']);
  });

  it('next to an emoji (two UTF-16 code units): saved back as a point, not a range round the emoji', async () => {
    const bytes = await writeDocx((await readDocx(wordFile(para(t('Benzene \u{1F600}') + point(0) + t(' was stirred.'))))).doc, deps);
    const wid = commentWordId(bytes, 'Add the solvent here');
    const xml = textAndRanges(strFromU8(unzipSync(bytes)['word/document.xml']));
    expect(xml).toContain(`\u{1F600}<w:commentRangeStart w:id="${wid}"/><w:commentRangeEnd w:id="${wid}"/> was`);
  });

  it('a mark waiting for its range\'s text, and a point that splits the run before it: each on its own character', async () => {
    const own = '<w:commentRangeStart w:id="1"/><w:r><w:commentReference w:id="1"/></w:r>';
    const { doc } = await readDocx(wordFile(para(t('AB') + own + point(0) + '<w:commentRangeEnd w:id="1"/>' + t('CD'))));
    expect(textOf(doc.runs, 0)).toBe('B');
    expect(textOf(doc.runs, 1)).toBe('C');
  });

  it('between two hidden runs that look the same: the hidden text after it is not joined to the text before', async () => {
    const hidden = (s: string) => `<w:r><w:rPr><w:vanish/></w:rPr><w:t>${s}</w:t></w:r>`;
    const { doc } = await readDocx(wordFile(para(t('X') + hidden('AB') + point(0) + hidden('CD') + t('Y'))));
    const marked = doc.runs.filter((r) => cmtIds(r.cmt).includes(0));
    expect(marked).toHaveLength(1);
    expect(doc.objects[marked[0].obj!]).toMatchObject({ kind: 'field', code: 'hidden', text: 'AB' });
  });

  it('in a table cell: moved to the whole table as an ordinary comment, no longer a point', async () => {
    const { doc } = await readDocx(wordFile(para(t('Benzene')) + tbl(t('A') + point(0)) + para(t('Toluene'))));
    expect(kindOf(doc, 0)).toEqual(['table']);
    expect(doc.comments?.[0]?.point).toBeUndefined();
  });

  it('many points at the starts of lines before the text: read in linear time', async () => {
    // 20,000 lines, each a line break and a point, then one word: quadratic work took about 45 s
    // here, against under 3 s now
    const n = 20000;
    const comments = Array.from({ length: n }, (_, i) => comment(i, 'c')).join('');
    const doc = `<w:p>${Array.from({ length: n }, (_, i) => `<w:r><w:br/></w:r>${point(i)}`).join('')}${t('Benzene')}</w:p>`;
    const file = zipSync({
      ...unzipSync(wordFile(doc)),
      'word/comments.xml': u8(`<?xml version="1.0"?><w:comments ${W}>${comments}</w:comments>`),
    });
    const t0 = performance.now();
    const { doc: read } = await readDocx(file);
    const took = performance.now() - t0;
    expect(textOf(read.runs, n - 1)).toBe('B');
    expect(took).toBeLessThan(12000);
  }, 90000);
});
