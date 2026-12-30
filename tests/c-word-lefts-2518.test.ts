// @vitest-environment jsdom
//
// Small faults in reading and saving Word files, left of coordinators #2518 and #2432. The rules are Word's, from ECMA-376
// Part 1 (the sections are named beside each test). Every file is built here in code, with made-up text.

import { describe, it, expect } from 'vitest';
import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate';
import { readDocx, writeDocx, type DocxDeps } from '../src/io/docx';
import { readRtf, writeRtf } from '../src/io/rtf';
import { writeOdt } from '../src/io/odt';
import { charStylesOf, modifyCharStyle, newDocument, OBJECT_CHAR, type DocText } from '../src/document/document';
import { indexInstr, parseIndex } from '../src/document/index-toa';
import { markedWith, revText } from '../src/document/revisions';
import { TextEditing } from '../src/text/editing';
import type { TextRun } from '../src/model';

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/';
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const deps: DocxDeps = { async picture() { return { png: PNG, w: 10, h: 10 }; }, async svgToPng() { return PNG; } };
const HEAD = '<?xml version="1.0"?>';
const u8 = (s: string) => new Uint8Array(strToU8(s));

/** A Word file: its body, and its styles. */
function wordFile(body: string, styles = ''): Uint8Array {
  return zipSync({
    '[Content_Types].xml': u8(`${HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/></Types>`),
    '_rels/.rels': u8(`${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}officeDocument" Target="word/document.xml"/></Relationships>`),
    'word/_rels/document.xml.rels': u8(`${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="styles" Type="${REL}styles" Target="styles.xml"/></Relationships>`),
    'word/document.xml': u8(`${HEAD}<w:document ${W}><w:body>${body}<w:sectPr><w:pgSz w:w="12240" w:h="15840"/></w:sectPr></w:body></w:document>`),
    'word/styles.xml': u8(`${HEAD}<w:styles ${W}><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>${styles}</w:styles>`),
  });
}
const p = (text: string, pPr = '', rPr = '') => `<w:p>${pPr ? `<w:pPr>${pPr}</w:pPr>` : ''}<w:r>${rPr ? `<w:rPr>${rPr}</w:rPr>` : ''}<w:t xml:space="preserve">${text}</w:t></w:r></w:p>`;
const style = (type: string, id: string, rPr: string, basedOn = '') => `<w:style w:type="${type}" w:customStyle="1" w:styleId="${id}"><w:name w:val="${id}"/>${basedOn ? `<w:basedOn w:val="${basedOn}"/>` : ''}<w:rPr>${rPr}</w:rPr></w:style>`;
const read = async (f: Uint8Array) => (await readDocx(f)).doc;
const again = async (t: DocText) => read(await writeDocx(t, deps));
const runWith = (t: { runs: TextRun[] }, s: string) => t.runs.find((r) => r.text.includes(s))!;
const lines = (t: { runs: TextRun[] }) => t.runs.map((r) => r.text).join('').split('\n');

// 17.3.2.9 (dstrike) and 17.3.2.37 (strike): two settings, each its own
describe('a single strikethrough under a double one', () => {
  const ST = style('paragraph', 'Struck', '<w:strike/>') + style('paragraph', 'Twice', '<w:dstrike/>', 'Struck') + style('paragraph', 'Only', '<w:dstrike/>') + style('paragraph', 'Over', '<w:strike w:val="0"/><w:dstrike/>', 'Struck');
  it('is what stays where the double one is turned off, also from styles based on one another', async () => {
    const t = await read(wordFile(p('both', '<w:pStyle w:val="Twice"/>') + p('single', '<w:pStyle w:val="Twice"/>', '<w:dstrike w:val="0"/>') + p('none', '<w:pStyle w:val="Only"/>', '<w:dstrike w:val="0"/>'), ST));
    const look = (s: string) => [!!runWith(t, s).strike, !!runWith(t, s).dstrike];
    expect(look('both')).toEqual([true, true]);
    expect(look('single')).toEqual([true, false]);
    expect(look('none')).toEqual([false, false]);
    const off = await read(wordFile(p('off', '<w:pStyle w:val="Over"/>', '<w:dstrike w:val="0"/>'), ST));
    expect(!!runWith(off, 'off').strike).toBe(false);
  });
});

describe('a character style with a double strikethrough', () => {
  const ST = style('character', 'Gone', '<w:dstrike/>') + style('character', 'Less', '<w:strike/><w:dstrike w:val="0"/>', 'Gone');
  const run = (text: string, rPr: string) => `<w:r><w:rPr>${rPr}</w:rPr><w:t xml:space="preserve">${text}</w:t></w:r>`;
  const file = () => wordFile(`<w:p>${run('twice ', '<w:rStyle w:val="Gone"/>')}${run('once ', '<w:rStyle w:val="Gone"/><w:strike/><w:dstrike w:val="0"/>')}${run('never ', '<w:rStyle w:val="Gone"/><w:strike w:val="0"/><w:dstrike w:val="0"/>')}${run('less', '<w:rStyle w:val="Less"/>')}</w:p>`, ST);
  const look = (t: DocText) => ['twice', 'once', 'never', 'less'].map((s) => [!!runWith(t, s).strike, !!runWith(t, s).dstrike]);
  it('is saved as one, and text in it that has a single one or none keeps that', async () => {
    const t = await read(file()), want = [[true, true], [true, false], [false, false], [true, false]];
    expect(look(t)).toEqual(want);
    const saved = await writeDocx(t, deps), st = strFromU8(unzipSync(saved)['word/styles.xml']);
    expect(/w:styleId="Gone".*?<\/w:style>/s.exec(st)![0]).toContain('<w:dstrike/>');
    expect(/w:styleId="Less".*?<\/w:style>/s.exec(st)![0]).toContain('<w:strike/><w:dstrike w:val="0"/>');
    expect(look(await read(saved))).toEqual(want);
  });
  it('changes its text when the style is changed to a single one', async () => {
    const t = await read(file()), s = charStylesOf(t).Gone, next = modifyCharStyle(t, { ...s, dstrike: undefined });
    expect(look(next)[0]).toEqual([true, false]);
  });
});

// 17.3.1.23 (pageBreakBefore), 17.18.3 (ST_BrType: column)
describe('a column break first in a paragraph that starts a page', () => {
  const br = (type: string) => `<w:r><w:br w:type="${type}"/></w:r>`;
  it('leaves the page\'s first column empty, however the page was begun', async () => {
    for (const body of [
      p('one') + `<w:p><w:pPr><w:pageBreakBefore/></w:pPr>${br('column')}<w:r><w:t>two</w:t></w:r></w:p>`,
      p('one').replace('</w:p>', `${br('page')}</w:p>`) + `<w:p>${br('column')}<w:r><w:t>two</w:t></w:r></w:p>`,
    ]) {
      let t = await read(wordFile(body));
      for (let i = 0; i < 2; i++) {
        expect(lines(t)).toEqual(['one', '', 'two']);
        expect([!!t.paras[1]?.pageBreak, !!t.paras[1]?.colBreak, !!t.paras[2]?.pageBreak, !!t.paras[2]?.colBreak]).toEqual([true, false, false, true]);
        t = await again(t);
      }
    }
  });
  it('is not made of a paragraph with both boxes on, which starts at the page\'s first column here', async () => {
    const t: DocText = { ...newDocument(), runs: [{ text: 'one\ntwo' }], paras: [{}, { pageBreak: true, colBreak: true }] };
    expect(lines(await again(t))).toEqual(['one', 'two']);
  });
});

// 17.16.5.60 (SYMBOL): \j, the code is one of Shift-JIS. The codes are those of JIS X 0208 in Shift-JIS: 0x83BF is alpha, 0x82A0 hiragana A
describe('a SYMBOL field with a Japanese code', () => {
  it('gives the character of that code', async () => {
    const sym = (inst: string) => `<w:p><w:fldSimple w:instr=" SYMBOL ${inst} "/></w:p>`;
    const t = await read(wordFile(sym('0x83BF \\j') + sym('33440 \\j \\f &quot;MS Mincho&quot;') + sym('0x00E9')));
    // (each kept as its field, which shows the character)
    expect(Object.values(t.objects).map((o) => (o.kind === 'field' ? o.text : ''))).toEqual(['α', 'あ', 'é']);
    // (the same in Rich Text; a code that is no character of Shift-JIS shows the field's last result, here nothing)
    const rtf = (inst: string) => readRtf(new TextEncoder().encode(`{\\rtf1\\ansi {\\field{\\*\\fldinst SYMBOL ${inst}}{\\fldrslt }}\\par}`)).doc.runs.map((r) => r.text).join('').trim();
    // (a \j in a font's name is no switch: 0x83BF is then a character of its own)
    expect(rtf('0x83BF \\\\f "Arial\\\\j"')).toBe('\u83bf');
    expect([rtf('0x83BF \\\\j'), rtf('0x0141 \\\\j')]).toEqual(['α', '']);
  });
});

// 17.16.5.31 (INDEX): \e, what stands before the page numbers; \l, what stands between them
describe('an index with separators of its own', () => {
  it('keeps the one between its page numbers, and an empty one before them', () => {
    for (const [instr, want] of [
      [' INDEX \\e "" \\c "1" ', { sep: '' }],
      [' INDEX \\e " - " \\l "; " \\c "2" ', { sep: ' - ', between: '; ', cols: 2 }],
      [' INDEX \\e ", " \\l ", " ', {}],
    ] as const) {
      expect(parseIndex(instr)).toEqual(want);
      expect(parseIndex(indexInstr(parseIndex(instr)!))).toEqual(want);
    }
  });
  it('shows them in the file\'s index', async () => {
    const t = newDocument();
    t.objects = { 4: { kind: 'index', sep: ': ', between: '; ' } };
    t.runs = [{ text: 'gold\ngold\n' }, { text: OBJECT_CHAR, obj: 4 }];
    t.paras = [{ xe: [{ main: 'gold' }] }, { xe: [{ main: 'gold' }], pageBreak: true }, {}];
    const xml = strFromU8(unzipSync(await writeDocx(t, { ...deps, pages: () => ['1', '2', '2'] }))['word/document.xml']);
    expect(xml).toContain('INDEX \\e &quot;: &quot; \\l &quot;; &quot;');
    expect(xml.slice(xml.indexOf('INDEX')).replace(/<[^>]*>/g, '')).toContain('gold: 1; 2');
    expect(new TextDecoder('latin1').decode(await writeRtf(t))).toContain('INDEX \\\\e ": " \\\\l "; "');
  });
});

// 17.13.5.14 (del) and 17.13.5.18 (ins): content is in the change it stands in
describe('index entries of a paragraph or a table put in or deleted whole', () => {
  const rev = (kind: 'ins' | 'del') => revText({ kind, author: 'Researcher', date: '2026-01-02T03:04:05Z' });
  const table = (kind: 'ins' | 'del'): DocText => {
    const t = newDocument();
    t.objects = { 5: { kind: 'table', table: { cols: [60], rows: [[{ runs: [{ text: 'a' }], paras: [{ xe: [{ main: 'tin' }] }] }]] } } as never };
    t.runs = [{ text: 'one\n' }, { text: OBJECT_CHAR, obj: 5, rev: rev(kind) }, { text: '\nthree' }];
    t.paras = [{}, { xe: [{ main: 'gold' }] }, {}];
    return t;
  };
  const para = (kind: 'ins' | 'del'): DocText => ({ ...newDocument(), runs: [{ text: 'one\n' }, { text: 'two\n', rev: rev(kind) }, { text: 'three' }], paras: [{}, { xe: [{ main: 'gold' }] }, {}] });
  /** Typed after "one" with Enter: the end of "one" is put in, and the new paragraph's own is the old one of "one". */
  const typed = (): DocText => ({ ...newDocument(), runs: [{ text: 'one' }, { text: '\ntwo', rev: rev('ins') }, { text: '\nthree' }], paras: [{}, { xe: [{ main: 'gold' }] }, {}] });
  it('are in that change in a Word file, and in a Rich Text one', async () => {
    for (const [t, kind, n] of [[table('del'), 'del', 2], [table('ins'), 'ins', 2], [para('ins'), 'ins', 1], [typed(), 'ins', 1]] as const) {
      const file = await writeDocx(t, deps), xml = strFromU8(unzipSync(file)['word/document.xml']);
      const inside = xml.split(/<\/w:(?:ins|del)>/).filter((x) => x.includes('XE &quot;')).map((x) => /^<w:(ins|del) [^>]*[^/]><w:r><w:fldChar/.exec(x.slice(Math.max(x.lastIndexOf('<w:ins '), x.lastIndexOf('<w:del '))))?.[1]);
      expect(inside).toEqual(Array(n).fill(kind));
      const rtf = await writeRtf(t), text = new TextDecoder('latin1').decode(rtf);
      expect(text).toMatch(kind === 'del' ? /\{\\deleted[^{}]*\{\\field\{\\\*\\fldinst\{ XE "gold"/ : /\{\\revised[^{}]*\{\\field\{\\\*\\fldinst\{ XE "gold"/);
      // (and are still there when either file is read)
      for (const d of [await read(file), readRtf(rtf).doc]) expect(JSON.stringify([d.paras, d.objects])).toContain('"main":"gold"');
    }
  });
  it('are not in the change of text typed in the first cell, or before the paragraph', async () => {
    const t = table('ins'), cell = (t.objects as never as Record<number, { table: { rows: { runs: { text: string; rev?: string }[]; paras: object[] }[][] } }>)[5].table.rows[0][0];
    t.runs = t.runs.map((r) => ({ ...r, rev: undefined }));
    cell.runs = [{ text: 'a', rev: rev('ins') }, { text: '\n', rev: rev('ins') }, { text: 'b' }];
    cell.paras = [{}, {}];
    const xml = strFromU8(unzipSync(await writeDocx(t, deps))['word/document.xml']);
    expect(xml).toContain('XE &quot;gold');
    expect(/<w:ins [^>]*[^/]>(?:(?!<\/w:ins>).)*XE &quot;gold/.test(xml)).toBe(false);
    expect(new TextDecoder('latin1').decode(await writeRtf(t))).not.toMatch(/\{\\revised[^{}]*\{\\field\{\\\*\\fldinst\{ XE "gold"/);
    // (a table moved: the same entries in the copy taken out and the one put in, each in its own change)
    const moved = table('del');
    moved.objects = { ...moved.objects, 6: moved.objects[5] };
    moved.runs = [...moved.runs, { text: '\n' }, { text: OBJECT_CHAR, obj: 6, rev: rev('ins') }, { text: '\nend' }];
    moved.paras = [{}, moved.paras[1], {}, moved.paras[1], {}];
    const both = strFromU8(unzipSync(await writeDocx(moved, deps))['word/document.xml']);
    expect([...both.matchAll(/<w:(ins|del) [^>]*[^/]><w:r><w:fldChar[^>]*\/><\/w:r><w:r>(?:(?!<\/w:r>).)*XE &quot;gold/g)].map((m) => m[1])).toEqual(['del', 'ins']);
    expect([...new TextDecoder('latin1').decode(await writeRtf(moved)).matchAll(/\{\\(revised|deleted)[^{}]*\{\\field\{\\\*\\fldinst\{ XE "gold"/g)].map((m) => m[1])).toEqual(['deleted', 'revised']);
    // (an empty paragraph after one put in can be an old one)
    expect(markedWith([], undefined, rev('ins'))).toBe(undefined);
    expect(markedWith([], rev('ins'))).toBe(rev('ins'));
    // (words and Enter typed before a paragraph's own: they are the new paragraph, and the entry stays with the old one)
    const e = new TextEditing({ runs: [{ text: 'one\ntwo' }], paras: [{}, { xe: [{ main: 'gold' }] }], justify: 'left' }, {}, (x) => x.length, 10);
    e.track = () => ({ author: 'Researcher', date: '2026-01-02T03:04:05Z' });
    e.select(4, 4);
    e.type('new');
    e.enter(false, true);
    expect(e.t.paras.map((p) => p?.xe?.[0].main)).toEqual([undefined, undefined, 'gold']);
  });
});

describe('the count of pages once deleted text is left out of a file', () => {
  const total = async (labels: string[], gone: number, pageCount: number) => {
    const t = newDocument(), cut = revText({ kind: 'del', author: 'Researcher', date: '2026-01-02T03:04:05Z' });
    t.runs = labels.map((_, i) => ({ text: `p${i}${i < labels.length - 1 ? '\n' : ''}`, ...(i === gone ? { rev: cut } : {}) }));
    t.paras = labels.map(() => ({}));
    t.objects = { 9: { kind: 'field', code: 'numpages' } as never };
    t.hf = { ...t.hf, bodies: { footer: { runs: [{ text: OBJECT_CHAR, obj: 9 }], paras: [{}] } } } as never;
    const odt = unzipSync(await writeOdt(t, { pages: labels, pageCount } as never));
    return /<text:page-count[^>]*>(\d+)</.exec(strFromU8(odt['styles.xml']))?.[1];
  };
  it('takes off a page whose number comes up again in another section', async () => {
    // pages 1, 2 of one section, then 1, 2 of the next: the second paragraph is alone on its page
    expect(await total(['1', '2', '1', '2'], 1, 4)).toBe('3');
    // (a section that starts at page 10 has no pages between)
    expect(await total(['1', '1', '10', '11'], 1, 3)).toBe('3');
  });
});
