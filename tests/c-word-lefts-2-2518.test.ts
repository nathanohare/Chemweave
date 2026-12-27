// @vitest-environment jsdom
//
// More small faults in Word, Rich Text and OpenDocument files, left of coordinators #2518. The rules are Word's, from
// ECMA-376 Part 1 (the sections are named beside each test). Every file is built here in code, with made-up text.

import { describe, it, expect } from 'vitest';
import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate';
import { readDocx, writeDocx, type DocxDeps } from '../src/io/docx';
import { readRtf } from '../src/io/rtf';
import { writeOdt } from '../src/io/odt';
import { applyCharStyle, newDocument, OBJECT_CHAR, type DocText } from '../src/document/document';
import { revText } from '../src/document/revisions';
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

// 17.16.5.31 (INDEX): \e, what stands before the page numbers; \l, what stands between them
describe('a Rich Text index with separators of its own', () => {
  const live = (switches: string, shown: string, entry = 'aspirin') => Object.values(readRtf(u8(`{\\rtf1 \\pard Text{\\v{\\xe ${entry}}}\\par{\\field{\\*\\fldinst INDEX ${switches}}{\\fldrslt \\pard ${shown}\\par}}\\pard End\\par}`)).doc.objects).filter((o) => o.kind === 'index').length;
  it('opens as a live index', () => {
    expect(live('\\\\l "; "', 'aspirin, 1; 3; 5')).toBe(1);
    expect(live('\\\\e " - " \\\\l "; "', 'aspirin - 1; 3')).toBe(1);
    expect(live('\\\\e " " \\\\l "; "', 'aspirin 1; 3')).toBe(1);
    expect(live('\\\\e ""', 'aspirin4')).toBe(1);
    expect(live('\\\\e ""', 'aspirin12, 14')).toBe(1);
    expect(live('\\\\e "" \\\\l " "', 'vitamin B1212 14', 'vitamin B12')).toBe(1);
    expect(live('\\\\e "" \\\\l ""', 'aspirin4')).toBe(1);
    expect(live('\\\\e " " \\\\l " "', 'aspirin 1 3')).toBe(1);
  });
  it('stays text where a line is no entry of the text', () => {
    expect(live('\\\\l "; "', 'aspirin; ibuprofen, 1; 3')).toBe(0);
    expect(live('\\\\e "" \\\\l "; "', 'ibuprofen4; 5')).toBe(0);
    // (a letter's heading has no page, a capital is likelier the entry's own, and a line without what stands before the pages is none)
    expect(live('\\\\e ""', 'a12')).toBe(0);
    expect(live('\\\\e ""', 'vitaminC', 'vitamin')).toBe(0);
    expect(live('\\\\l "; "', 'vitamin; C', 'vitamin')).toBe(0);
    expect(live('\\\\l "; "', 'aspirin; 4')).toBe(0);
    // (an entry of its own that ends like a page number)
    expect(live('\\\\l " "', 'vitamin C, 4 5', 'vitamin')).toBe(0);
  });
});

describe('the count of pages where only the end of a paragraph is deleted', () => {
  const count = async (own = {}) => {
    const t = newDocument(), cut = revText({ kind: 'del', author: 'Researcher', date: '2026-01-02T03:04:05Z' });
    t.runs = [{ text: 'one' }, { text: '\n', rev: cut }, { text: 'two\n' }, { text: 'three\n', rev: cut }, { text: 'four' }];
    t.paras = [{}, own, {}, {}];
    t.objects = { 9: { kind: 'field', code: 'numpages' } as never };
    t.hf = { ...t.hf, bodies: { footer: { runs: [{ text: OBJECT_CHAR, obj: 9 }], paras: [{}] } } } as never;
    const odt = unzipSync(await writeOdt(t, { pages: ['1', '2', '3', '4'], pageCount: 4 } as never));
    return /<text:page-count[^>]*>(\d+)</.exec(strFromU8(odt['styles.xml']))?.[1];
  };
  it('keeps the page the joined text is on', async () => {
    // (page 2 has "two" on it, joined to "one"; page 3 had only the deleted "three")
    expect(await count()).toBe('3');
    // (a page break of the joined paragraph's own goes with the join: "two" is then on page 1)
    expect(await count({ pageBreak: true })).toBe('2');
    // (as does a column break that started the page, but not a section that goes on on the same page)
    expect(await count({ colBreak: true })).toBe('2');
    expect(await count({ section: { kind: 'continuous' } })).toBe('3');
  });
  it('counts no page for a paragraph with only its end left, or after a break gone with another', async () => {
    const cut = revText({ kind: 'del', author: 'Researcher', date: '2026-01-02T03:04:05Z' });
    const of = async (runs: TextRun[], paras: DocText['paras'], pages: string[]) => {
      const t = { ...newDocument(), runs, paras };
      t.objects = { 9: { kind: 'field', code: 'numpages' } as never };
      t.hf = { ...t.hf, bodies: { footer: { runs: [{ text: OBJECT_CHAR, obj: 9 }], paras: [{}] } } } as never;
      const odt = unzipSync(await writeOdt(t, { pages, pageCount: 3 } as never));
      return /<text:page-count[^>]*>(\d+)</.exec(strFromU8(odt['styles.xml']))?.[1];
    };
    expect(await of([{ text: 'one' }, { text: '\ntwo', rev: cut }, { text: '\nthree' }], [{}, {}, {}], ['1', '2', '3'])).toBe('2');
    expect(await of([{ text: 'one' }, { text: '\nB\n', rev: cut }, { text: 'C\nD' }], [{}, { pageBreak: true }, {}, {}], ['1', '2', '2', '3'])).toBe('2');
  });
});

// 17.6.22 (type: nextPage), 17.18.3 (ST_BrType: column)
describe('a column break first in a section that starts on a new page', () => {
  it('leaves the page\'s first column empty', async () => {
    const body = (type: string) => p('one', `<w:sectPr><w:pgSz w:w="12240" w:h="15840"/></w:sectPr>`) + `<w:p><w:r><w:br w:type="column"/></w:r><w:r><w:t>two</w:t></w:r></w:p>` + `<w:p><w:pPr><w:sectPr><w:type w:val="${type}"/><w:pgSz w:w="12240" w:h="15840"/></w:sectPr></w:pPr></w:p>` + p('end');
    let t = await read(wordFile(body('nextPage')));
    for (let i = 0; i < 2; i++) {
      expect(lines(t).slice(0, 3)).toEqual(['one', '', 'two']);
      expect([!!t.paras[1]?.section, !!t.paras[1]?.colBreak, !!t.paras[2]?.section, !!t.paras[2]?.colBreak]).toEqual([true, false, false, true]);
      t = await again(t);
    }
    // (a paragraph with both here starts at the page's first column, and stays one paragraph)
    const both: DocText = { ...newDocument(), runs: [{ text: 'one\ntwo' }], paras: [{}, { section: { kind: 'nextPage' }, colBreak: true }] };
    expect(lines(await again(both))).toEqual(['one', 'two']);
    // (one that goes on on the same page has its column break in the column it is at)
    expect(lines(await read(wordFile(body('continuous')))).slice(0, 2)).toEqual(['one', 'two']);
  });
});

// 17.3.2.9 (dstrike) and 17.3.2.37 (strike): two settings, each its own
describe('a single strikethrough turned off beside a double one', () => {
  const ST = style('paragraph', 'Struck', '<w:strike/>') + style('paragraph', 'Twice', '<w:dstrike/>') + style('character', 'Off', '<w:strike w:val="0"/><w:dstrike/>') + style('paragraph', 'Chain', '<w:dstrike/>', 'Struck') + style('paragraph', 'Cut', '<w:strike w:val="0"/>', 'Chain') + style('character', 'Neither', '<w:strike w:val="0"/><w:dstrike w:val="0"/>') + style('character', 'NoSingle', '<w:strike w:val="0"/>');
  it('leaves the double one, and stays off when that is turned off', async () => {
    const t = await read(wordFile(
      p('left', '<w:pStyle w:val="Twice"/>', '<w:strike w:val="0"/>') + p('styled', '<w:pStyle w:val="Twice"/>', '<w:rStyle w:val="NoSingle"/>')
      + p('both', '<w:pStyle w:val="Struck"/>', '<w:strike w:val="0"/><w:dstrike/>') + p('none', '<w:pStyle w:val="Struck"/>', '<w:rStyle w:val="Off"/><w:dstrike w:val="0"/>')
      + p('bare', '<w:pStyle w:val="Twice"/>', '<w:strike w:val="0"/><w:dstrike w:val="0"/>') + p('plain', '<w:pStyle w:val="Twice"/>', '<w:rStyle w:val="Neither"/>') + p('chain', '<w:pStyle w:val="Cut"/>', '<w:dstrike w:val="0"/>'), ST));
    const look = (s: string) => [!!runWith(t, s).strike, !!runWith(t, s).dstrike];
    expect([look('left'), look('styled'), look('both'), look('none')]).toEqual([[true, true], [true, true], [true, true], [false, false]]);
    expect([look('bare'), look('plain'), look('chain')]).toEqual([[false, false], [false, false], [false, false]]);
  });
});

describe('a character style with a single strikethrough', () => {
  it('takes the place of a double one', () => {
    const t: DocText = { ...newDocument(), runs: [{ text: 'text', strike: true, dstrike: true }], paras: [{}], charStyles: { Gone: { id: 'Gone', name: 'Gone', custom: true, strike: true }, Bold: { id: 'Bold', name: 'Bold', custom: true, bold: true } } };
    const look = (id: string) => { const r = applyCharStyle(t, 0, 4, id).runs[0]; return [!!r.strike, !!r.dstrike]; };
    expect(look('Gone')).toEqual([true, false]);
    expect(look('Bold')).toEqual([true, true]);
  });
});

// 17.16.5.60 (SYMBOL): \j, the code is one of Shift-JIS; 0x8140 is the full-width space (JIS X 0208, row 1, cell 1)
describe('a SYMBOL field that gives a full-width space', () => {
  it('is saved with it in Word', async () => {
    const t = await read(wordFile(`<w:p><w:r><w:t>a</w:t></w:r><w:fldSimple w:instr=" SYMBOL 0x8140 \\j "/><w:r><w:t>b</w:t></w:r></w:p>`));
    const saved = await writeDocx(t, deps), xml = strFromU8(unzipSync(saved)['word/document.xml']);
    expect(xml).toContain('\u3000</w:t>');
    expect(xml).not.toContain('<w:vanish');
    expect(Object.values((await read(saved)).objects).map((o) => (o.kind === 'field' ? o.text : ''))).toEqual(['\u3000']);
  });
});

describe('index entries of a paragraph with new lines put in before its text, Track Changes on', () => {
  const editor = () => {
    const e = new TextEditing({ runs: [{ text: 'one\ntwo' }], paras: [{}, { xe: [{ main: 'gold' }] }], justify: 'left' }, {}, (x) => x.length, 10);
    e.track = () => ({ author: 'Researcher', date: '2026-01-02T03:04:05Z' });
    e.select(4, 4);
    return e;
  };
  const entries = (e: TextEditing) => e.t.paras.map((p) => p?.xe?.[0].main ?? '');
  it('go down with it after Shift+Enter, a paste of several lines, and Enter over part of the new words', async () => {
    const soft = editor(); soft.type('new'); soft.enter(true, true);
    expect(entries(soft)).toEqual(['', '', 'gold']);
    const xml = strFromU8(unzipSync(await writeDocx({ ...newDocument(), runs: soft.t.runs, paras: soft.t.paras }, deps))['word/document.xml']);
    expect(xml).toContain('XE &quot;gold');
    expect(/<w:ins [^>]*[^/]>(?:(?!<\/w:ins>).)*XE &quot;gold/.test(xml)).toBe(false);
    const paste = editor(); paste.pastePlain('new\nnewer\n');
    expect(entries(paste)).toEqual(['', '', '', 'gold']);
    const over = editor(); over.type('newer'); over.select(7, 9); over.enter(false, true);
    expect(entries(over)).toEqual(['', '', 'gold']);
  });
  it('go down with it after Enter before its text', () => {
    const e = editor(); e.enter(false);
    expect(entries(e)).toEqual(['', '', 'gold']);
    const first = editor(); first.t = { ...first.t, paras: [{ marks: ['Start'] }, {}] }; first.select(0, 0); first.enter(false);
    expect(first.t.paras.map((x) => x?.marks?.[0] ?? '')).toEqual(['', 'Start', '']);
  });
  it('stay where some of its own text is before the new line, or none after it', () => {
    const mid = editor(); mid.select(5, 5); mid.enter(false, true);
    expect(entries(mid)).toEqual(['', 'gold', '']);
    const over = editor(); over.select(4, 6); over.enter(false, true);
    expect(entries(over)).toEqual(['', 'gold', '']);
    const end = editor(); end.select(7, 7); end.pastePlain('\nmore');
    expect(entries(end)).toEqual(['', 'gold', '']);
  });
});
