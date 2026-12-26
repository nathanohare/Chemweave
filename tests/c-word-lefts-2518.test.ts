// @vitest-environment jsdom
//
// Small faults in reading and saving Word files, left of coordinators #2518 and #2432. The rules are Word's, from ECMA-376
// Part 1 (the sections are named beside each test). Every file is built here in code, with made-up text.

import { describe, it, expect } from 'vitest';
import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate';
import { readDocx, writeDocx, type DocxDeps } from '../src/io/docx';
import { charStylesOf, modifyCharStyle, type DocText } from '../src/document/document';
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
  const ST = style('paragraph', 'Struck', '<w:strike/>') + style('paragraph', 'Twice', '<w:dstrike/>', 'Struck') + style('paragraph', 'Only', '<w:dstrike/>');
  it('is what stays where the double one is turned off, also from styles based on one another', async () => {
    const t = await read(wordFile(p('both', '<w:pStyle w:val="Twice"/>') + p('single', '<w:pStyle w:val="Twice"/>', '<w:dstrike w:val="0"/>') + p('none', '<w:pStyle w:val="Only"/>', '<w:dstrike w:val="0"/>'), ST));
    const look = (s: string) => [!!runWith(t, s).strike, !!runWith(t, s).dstrike];
    expect(look('both')).toEqual([true, true]);
    expect(look('single')).toEqual([true, false]);
    expect(look('none')).toEqual([false, false]);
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
});

// 17.16.5.60 (SYMBOL): \j, the code is one of Shift-JIS. The codes are those of JIS X 0208 in Shift-JIS: 0x83BF is alpha, 0x82A0 hiragana A
describe('a SYMBOL field with a Japanese code', () => {
  it('gives the character of that code', async () => {
    const sym = (inst: string) => `<w:p><w:fldSimple w:instr=" SYMBOL ${inst} "/></w:p>`;
    const t = await read(wordFile(sym('0x83BF \\j') + sym('33440 \\j \\f &quot;MS Mincho&quot;') + sym('0x00E9')));
    // (each kept as its field, which shows the character)
    expect(Object.values(t.objects).map((o) => (o.kind === 'field' ? o.text : ''))).toEqual(['α', 'あ', 'é']);
  });
});
