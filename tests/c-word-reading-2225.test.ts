// @vitest-environment jsdom
//
// How Word files are read and saved (coordinators #2225). The rules are Word's, from ECMA-376 Part 1 (the sections are named
// beside each test). Every file is built here in code, with made-up text.

import { describe, it, expect } from 'vitest';
import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate';
import { readDocx, writeDocx, type DocxDeps } from '../src/io/docx';
import { readRtf, writeRtf } from '../src/io/rtf';
import { writeOdt } from '../src/io/odt';
import { writeCml } from '../src/io/cml';
import { newDocument, OBJECT_CHAR, type DocText } from '../src/document/document';
import { decide, decideEverywhere, goneInView, parseRev, showChanges } from '../src/document/revisions';
import { tablesApart } from '../src/document/split-tables';
import { tocEntries } from '../src/document/toc';
import { resolveTable } from '../src/document/table-styles';
import { Doc, type TableData, type TextRun } from '../src/model';

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/';
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const deps: DocxDeps = { async picture() { return { png: PNG, w: 10, h: 10 }; }, async svgToPng() { return PNG; } };
const HEAD = '<?xml version="1.0"?>';
const u8 = (s: string) => new Uint8Array(strToU8(s));

/** A Word file: its body, the last section's settings, and other parts by name (styles, numbering, settings, comments, header1, fontTable). */
function wordFile(body: string, parts: Record<string, string> = {}, sect = '<w:pgSz w:w="12240" w:h="15840"/>'): Uint8Array {
  const type = (n: string) => n.replace(/\d+$/, '');
  return zipSync({
    '[Content_Types].xml': u8(`${HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/></Types>`),
    '_rels/.rels': u8(`${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}officeDocument" Target="word/document.xml"/></Relationships>`),
    'word/_rels/document.xml.rels': u8(`${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${Object.keys(parts).map((n) => `<Relationship Id="${n}" Type="${REL}${type(n)}" Target="${n}.xml"/>`).join('')}</Relationships>`),
    'word/document.xml': u8(`${HEAD}<w:document ${W}><w:body>${body}<w:sectPr>${sect}</w:sectPr></w:body></w:document>`),
    ...Object.fromEntries(Object.entries(parts).map(([n, x]) => [`word/${n}.xml`, u8(HEAD + x)])),
  });
}
const p = (text: string, pPr = '', rPr = '') => `<w:p>${pPr ? `<w:pPr>${pPr}</w:pPr>` : ''}<w:r>${rPr ? `<w:rPr>${rPr}</w:rPr>` : ''}<w:t xml:space="preserve">${text}</w:t></w:r></w:p>`;
const styles = (x: string) => ({ styles: `<w:styles ${W}><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>${x}</w:styles>` });
const read = async (f: Uint8Array) => (await readDocx(f)).doc;
const again = async (t: DocText) => read(await writeDocx(t, deps));
const part = async (t: DocText, name: string) => strFromU8(unzipSync(await writeDocx(t, deps))[name]);
const textOf = (t: { runs: TextRun[] }) => t.runs.map((r) => r.text).join('');
const runWith = (t: { runs: TextRun[] }, s: string) => t.runs.find((r) => r.text.includes(s))!;

describe('a hapto complex in a Chem4Word structure', () => {
  // (no source needed: which bonds the CML written has)
  it('is said to lose its bonds to several atoms', () => {
    const c = new Doc().contents();
    const at = (id: number, z: number, x: number, y: number, more = {}) => ({ id, z, x, y, charge: 0, ...more });
    // chromium on the middle of a benzene ring
    c.atoms = [...[0, 1, 2, 3, 4, 5].map((i) => at(i + 1, 6, 20 * Math.cos((i * Math.PI) / 3), 20 * Math.sin((i * Math.PI) / 3))), at(7, 6, 0, 0, { multi: [1, 2, 3, 4, 5, 6] }), at(8, 24, 0, 40)] as never;
    c.bonds = [...[0, 1, 2, 3, 4, 5].map((i) => ({ id: i + 1, a1: i + 1, a2: ((i + 1) % 6) + 1, order: i % 2 ? 1 : 2, display: 'plain' })), { id: 7, a1: 8, a2: 7, order: 1, display: 'plain' }] as never;
    const notes: string[] = [];
    const cml = writeCml(c, 'x', undefined, (n) => notes.push(n));
    expect(cml.match(/<(?:cml:)?bond\b/g)).toHaveLength(6);
    expect(notes).toHaveLength(1);
    expect(notes[0]).toContain('hapto');
    const plain = { ...c, atoms: c.atoms.slice(0, 6), bonds: c.bonds.slice(0, 6) };
    writeCml(plain, 'x', undefined, (n) => notes.push(n));
    expect(notes).toHaveLength(1);
  });
});

// ECMA-376 Part 1, 17.7.3 (toggle properties): bold, italic and the like set in both styles cancel
describe('a character style in a paragraph style that is italic too', () => {
  const st = styles('<w:style w:type="paragraph" w:customStyle="1" w:styleId="Note1"><w:name w:val="Note1"/><w:rPr><w:b/><w:i/></w:rPr></w:style>'
    + '<w:style w:type="character" w:customStyle="1" w:styleId="Species"><w:name w:val="Species"/><w:rPr><w:i/></w:rPr></w:style>');
  const body = `<w:p><w:pPr><w:pStyle w:val="Note1"/></w:pPr><w:r><w:t xml:space="preserve">Growth of </w:t></w:r><w:r><w:rPr><w:rStyle w:val="Species"/></w:rPr><w:t>E. coli</w:t></w:r>`
    + '<w:r><w:rPr><w:rStyle w:val="Species"/><w:i/></w:rPr><w:t xml:space="preserve"> forced</w:t></w:r></w:p>' + p('S. aureus', '', '<w:rStyle w:val="Species"/>');

  it('is upright, as in Word, and says so when saved', async () => {
    const t = await read(wordFile(body, st));
    expect(!!runWith(t, 'Growth').italic).toBe(true);
    expect(!!runWith(t, 'coli').italic).toBe(false);
    expect(!!runWith(t, 'coli').bold).toBe(true);
    expect(!!runWith(t, 'forced').italic).toBe(true);
    expect(!!runWith(t, 'aureus').italic).toBe(true);
    const back = await again(t);
    expect(!!runWith(back, 'coli').italic).toBe(false);
    expect(!!runWith(back, 'forced').italic).toBe(true);
    // (made italic here: written on the text itself, as the two styles alone would leave it upright)
    const xml = await part(t, 'word/document.xml');
    expect(xml).toMatch(/<w:rStyle w:val="Species"\/><w:i\/>(?:(?!<w:t[ >]).)*<w:t[^>]*> forced/);
    expect(xml).toMatch(/<w:rStyle w:val="Species"\/>(?:(?!<w:t[ >]|<w:i\b).)*<w:t[^>]*>E\. coli/);
  });

  it('stays struck where one of the two is a double strikethrough', async () => {
    // (17.7.3 lists strike and not dstrike among the toggle properties)
    const two = (a: string, b: string) => styles(`<w:style w:type="paragraph" w:customStyle="1" w:styleId="Old1"><w:name w:val="Old1"/><w:rPr><w:${a}/></w:rPr></w:style><w:style w:type="character" w:customStyle="1" w:styleId="Gone"><w:name w:val="Gone"/><w:rPr><w:${b}/></w:rPr></w:style>`);
    for (const [a, b, struck] of [['strike', 'dstrike', true], ['dstrike', 'strike', true], ['dstrike', 'dstrike', true], ['strike', 'strike', false]] as const) {
      const t = await read(wordFile(p('x', '<w:pStyle w:val="Old1"/>', '<w:rStyle w:val="Gone"/>'), two(a, b)));
      expect(!!runWith(t, 'x').strike, `${a} ${b}`).toBe(struck);
    }
  });

  it('is not struck where both styles strike it and the text sets a double strikethrough off', async () => {
    const st2 = styles('<w:style w:type="paragraph" w:customStyle="1" w:styleId="Old1"><w:name w:val="Old1"/><w:rPr><w:strike/></w:rPr></w:style><w:style w:type="character" w:customStyle="1" w:styleId="Gone"><w:name w:val="Gone"/><w:rPr><w:strike/></w:rPr></w:style>');
    const t = await read(wordFile(p('x', '<w:pStyle w:val="Old1"/>', '<w:rStyle w:val="Gone"/><w:dstrike w:val="0"/>'), st2));
    expect(!!runWith(t, 'x').strike).toBe(false);
  });

  it('stays bold where the whole document is bold by default', async () => {
    const t = await read(wordFile(p('x', '', '<w:rStyle w:val="B1"/>'), { styles: `<w:styles ${W}><w:docDefaults><w:rPrDefault><w:rPr><w:b/></w:rPr></w:rPrDefault></w:docDefaults><w:style w:type="character" w:customStyle="1" w:styleId="B1"><w:name w:val="B1"/><w:rPr><w:b/></w:rPr></w:style></w:styles>` }));
    expect(!!runWith(t, 'x').bold).toBe(true);
  });
});

// 17.10.1 (evenAndOddHeaders) and 17.10.5 (headerReference)
describe('Different Odd & Even Pages with no header for even pages', () => {
  const header = (x: string) => `<w:hdr ${W}>${x}</w:hdr>`;
  const settings = `<w:settings ${W}><w:evenAndOddHeaders/></w:settings>`;
  const sect = '<w:headerReference w:type="default" r:id="header1"/><w:pgSz w:w="12240" w:h="15840"/>';
  it('leaves even pages blank, also after saving', async () => {
    const t = await read(wordFile(p('Body'), { settings, header1: header(p('Example Lab')) }, sect));
    expect(t.hf.oddEven).toBe(true);
    expect(t.hf.header.join('')).toBe('Example Lab');
    expect(t.hf.even?.header.join('')).toBe('');
    const back = await again(t);
    expect(back.hf.oddEven).toBe(true);
    expect(back.hf.even?.header.join('')).toBe('');
  });
  it('shows no page number on them either', async () => {
    const page = '<w:p><w:pPr><w:jc w:val="right"/></w:pPr><w:fldSimple w:instr=" PAGE "><w:r><w:t>1</w:t></w:r></w:fldSimple></w:p>';
    const t = await read(wordFile(p('Body'), { settings, header1: header(page) }, sect));
    expect(t.hf.oddEven).toBe(true);
    expect(t.hf.bodies?.evenHeader?.runs.map((r) => r.text).join('')).toBe('');
  });
  it('leaves them blank in an RTF file too', async () => {
    // (RTF 1.9.1, Headers and Footers: \\facingp, \\headerr and \\headerl)
    const t = (await readRtf(u8('{\\rtf1\\ansi\\facingp{\\headerr\\pard Example Lab\\par}\\pard Body\\par}'))).doc;
    expect(t.hf.oddEven).toBe(true);
    expect(t.hf.header.join('')).toBe('Example Lab');
    expect(t.hf.even?.header.join('')).toBe('');
    const back = (await readRtf(await writeRtf(t))).doc;
    expect(back.hf.oddEven).toBe(true);
    expect(back.hf.even?.header.join('')).toBe('');
  });
  it('is left as it was with the setting off', async () => {
    const t = await read(wordFile(p('Body'), { header1: header(p('Example Lab')) }, sect));
    expect(t.hf.oddEven).toBeFalsy();
  });
});

// 17.7.2 (style hierarchy): the numbering a style sets lies under that style's own settings
describe('a numbered heading style with an indent of its own', () => {
  const numbering = `<w:numbering ${W}><w:abstractNum w:abstractNumId="7"><w:nsid w:val="1A2B3C4D"/><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1."/><w:pPr><w:ind w:left="1440" w:hanging="720"/></w:pPr></w:lvl></w:abstractNum><w:num w:numId="5"><w:abstractNumId w:val="7"/></w:num></w:numbering>`;
  const style = (id: string, ind: string) => `<w:style w:type="paragraph" w:customStyle="1" w:styleId="${id}"><w:name w:val="${id}"/><w:pPr><w:numPr><w:numId w:val="5"/></w:numPr>${ind}</w:pPr></w:style>`;
  const parts = { ...styles(style('AtMargin', '<w:ind w:left="720" w:hanging="720"/>') + style('AtLevel', '')), numbering };
  const body = p('one', '<w:pStyle w:val="AtMargin"/>') + p('two', '<w:pStyle w:val="AtLevel"/>') + p('three', '<w:pStyle w:val="AtMargin"/><w:numPr><w:ilvl w:val="0"/><w:numId w:val="5"/></w:numPr>');

  it('is at that indent, and one with none at its list level\'s', async () => {
    const t = await read(wordFile(body, parts));
    // (36 pt less: the style's 720 twips against the level's 1440)
    expect((t.paras[1].indent ?? 0) - (t.paras[0].indent ?? 0)).toBe(36);
    // (the list set on the paragraph itself: its level's indents, as in Word)
    expect(t.paras[2].indent).toBe(t.paras[1].indent);
    const back = await again(t);
    expect(back.paras.slice(0, 3).map((x) => x.indent)).toEqual(t.paras.slice(0, 3).map((x) => x.indent));
    const xml = await part(t, 'word/styles.xml');
    expect(xml).toMatch(/w:styleId="AtMargin"(?:(?!<\/w:style>).)*<w:ind w:left="720"/);
    expect(xml).not.toMatch(/w:styleId="AtLevel"(?:(?!<\/w:style>).)*<w:ind /);
  });
});

const WHO = 'w:author="Researcher" w:date="2026-01-02T03:04:05Z"';
// 17.13.5.21 and 17.13.5.26 (moveFrom and moveTo as a paragraph mark's change)
describe('a paragraph moved whole in Word', () => {
  const body = `<w:p><w:pPr><w:rPr><w:moveFrom w:id="1" ${WHO}/></w:rPr></w:pPr><w:moveFromRangeStart w:id="2" w:name="move1" ${WHO}/><w:moveFrom w:id="3" ${WHO}><w:r><w:t>Moved text.</w:t></w:r></w:moveFrom></w:p>`
    + `<w:moveFromRangeEnd w:id="2"/>${p('Stays.')}<w:p><w:pPr><w:rPr><w:moveTo w:id="4" ${WHO}/></w:rPr></w:pPr><w:moveToRangeStart w:id="5" w:name="move1" ${WHO}/><w:moveTo w:id="6" ${WHO}><w:r><w:t>Moved text.</w:t></w:r></w:moveTo></w:p><w:moveToRangeEnd w:id="5"/>${p('End.')}`;
  it('leaves no empty paragraph when the move is accepted or rejected', async () => {
    const t = await read(wordFile(body));
    expect(textOf(decideEverywhere(t, true))).toBe('Stays.\nMoved text.\nEnd.');
    expect(textOf(decideEverywhere(t, false))).toBe('Moved text.\nStays.\nEnd.');
    const back = await again(t);
    expect(textOf(decideEverywhere(back, true))).toBe('Stays.\nMoved text.\nEnd.');
    // (its paragraph marks are written as moved too: 17.13.5.21, 17.13.5.26)
    const xml = await part(t, 'word/document.xml');
    expect(xml).toMatch(/<w:rPr><w:moveFrom /);
    expect(xml).toMatch(/<w:rPr><w:moveTo /);
  });
});

// 17.3.3.1 (br): each page break starts a page
describe('two page breaks at the start of a paragraph', () => {
  it('keep the empty page between them', async () => {
    const br = '<w:r><w:br w:type="page"/></w:r>';
    const t = await read(wordFile(p('First') + `<w:p>${br}${br}<w:r><w:t>Third page</w:t></w:r></w:p>`));
    expect(t.paras.filter((x) => x.pageBreak)).toHaveLength(2);
    expect(textOf(t)).toBe('First\n\nThird page');
    const back = await again(t);
    expect(back.paras.filter((x) => x.pageBreak)).toHaveLength(2);
    const one = await read(wordFile(p('First') + `<w:p>${br}<w:r><w:t>Second page</w:t></w:r></w:p>`));
    expect(one.paras.filter((x) => x.pageBreak)).toHaveLength(1);
    // (nor is it lost where the paragraph starts a page itself, or the one before it ended with a break)
    const own = await read(wordFile(p('First') + `<w:p><w:pPr><w:pageBreakBefore/></w:pPr>${br}<w:r><w:t>Third page</w:t></w:r></w:p>`));
    expect(textOf(own)).toBe('First\n\nThird page');
    expect(own.paras.map((x) => !!x.pageBreak)).toEqual([false, true, true]);
    const after = await read(wordFile(`<w:p><w:r><w:t>First</w:t></w:r>${br}</w:p><w:p>${br}<w:r><w:t>Third page</w:t></w:r></w:p>`));
    expect(after.paras.map((x) => !!x.pageBreak)).toEqual([false, true, true]);
  });
});

// 17.4.38 (tblBorders): the table's own lines are over its style's
describe('lines set on a table whose style shades its heading row', () => {
  const st = styles('<w:style w:type="table" w:customStyle="1" w:styleId="Shaded"><w:name w:val="Shaded"/><w:tblPr><w:tblBorders><w:top w:val="single" w:sz="4" w:color="000000"/></w:tblBorders></w:tblPr>'
    + '<w:tblStylePr w:type="firstRow"><w:tcPr><w:tcBorders><w:bottom w:val="single" w:sz="12" w:color="0000FF"/></w:tcBorders><w:shd w:val="clear" w:color="auto" w:fill="DDDDDD"/></w:tcPr></w:tblStylePr></w:style>');
  const edge = (n: string) => `<w:${n} w:val="single" w:sz="8" w:space="0" w:color="FF0000"/>`;
  const cell = (s: string) => `<w:tc><w:tcPr><w:tcW w:w="2000" w:type="dxa"/></w:tcPr>${p(s)}</w:tc>`;
  const tbl = `<w:tbl><w:tblPr><w:tblStyle w:val="Shaded"/><w:tblBorders>${['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map(edge).join('')}</w:tblBorders><w:tblLook w:val="0020" w:firstRow="1"/></w:tblPr>`
    + `<w:tblGrid><w:gridCol w:w="2000"/><w:gridCol w:w="2000"/></w:tblGrid>${[['a', 'b'], ['c', 'd'], ['e', 'f']].map((r) => `<w:tr>${r.map(cell).join('')}</w:tr>`).join('')}</w:tbl>`;
  const lines = (t: DocText) => {
    const o = Object.values(t.objects).find((x) => x.kind === 'table') as { table: TableData };
    return resolveTable(o.table, t.tableStyles);
  };
  it('are drawn in their color and width, and the heading row keeps its own line', async () => {
    const t = await read(wordFile(tbl + p('')));
    for (const [at, file] of [['read', t], ['saved', await again(await read(wordFile(tbl + p(''), st)))]] as const) {
      const l = lines(at === 'read' ? await read(wordFile(tbl + p(''), st)) : file);
      expect(l.h[2][0], at).toMatchObject({ color: '#ff0000', w: 1 });
      expect(l.v[1][1], at).toMatchObject({ color: '#ff0000', w: 1 });
      expect(l.h[0][0], at).toMatchObject({ color: '#ff0000', w: 1 });
      expect(l.h[1][0], at).toMatchObject({ color: '#0000ff', w: 1.5 });
    }
  });
});

// 17.3.3.30 (sym), 17.13.4.2 (comment)
describe('a symbol put in a Word comment', () => {
  const comments = `<w:comments ${W}><w:comment w:id="0" ${WHO}><w:p><w:pPr><w:tabs><w:tab w:val="left" w:pos="720"/></w:tabs></w:pPr><w:r><w:t xml:space="preserve">Check the </w:t></w:r><w:r><w:sym w:font="Symbol" w:char="F061"/></w:r><w:r><w:t xml:space="preserve"> anomer</w:t></w:r></w:p></w:comment></w:comments>`;
  const body = '<w:p><w:commentRangeStart w:id="0"/><w:r><w:t>glucose</w:t></w:r><w:commentRangeEnd w:id="0"/><w:r><w:commentReference w:id="0"/></w:r></w:p>';
  it('is in its text, and its tab stops are not', async () => {
    const t = await read(wordFile(body, { comments }));
    expect(Object.values(t.comments ?? {}).map((c) => c.text)).toEqual(['Check the α anomer']);
    expect(Object.values((await again(t)).comments ?? {}).map((c) => c.text)).toEqual(['Check the α anomer']);
  });
});

describe('an emoji in a Word comment', () => {
  // (Word writes one as w16se:symEx, with the character in the mc:Fallback; ECMA-376 Part 3, 7.5)
  it('is in its text', async () => {
    const mc = 'xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" xmlns:w16se="http://schemas.microsoft.com/office/word/2015/wordml/symex"';
    const comments = `<w:comments ${W} ${mc}><w:comment w:id="0" ${WHO}><w:p><w:r><w:t xml:space="preserve">Good </w:t></w:r><w:r><mc:AlternateContent><mc:Choice Requires="w16se"><w16se:symEx w16se:font="Segoe UI Emoji" w16se:char="1F60A"/></mc:Choice><mc:Fallback><w:t>\u{1F60A}</w:t></mc:Fallback></mc:AlternateContent></w:r></w:p></w:comment></w:comments>`;
    const t = await read(wordFile('<w:p><w:commentRangeStart w:id="0"/><w:r><w:t>x</w:t></w:r><w:commentRangeEnd w:id="0"/><w:r><w:commentReference w:id="0"/></w:r></w:p>', { comments }));
    expect(Object.values(t.comments ?? {}).map((c) => c.text)).toEqual(['Good \u{1F60A}']);
  });
});

describe('two section breaks after a table', () => {
  // (no source needed: the sections counted are the ones in the file)
  it('keep the section between them, with its paper', async () => {
    const tbl = `<w:tbl><w:tblPr/><w:tblGrid><w:gridCol w:w="2000"/></w:tblGrid><w:tr><w:tc>${p('a')}</w:tc></w:tr></w:tbl>`;
    const end = (size: string) => `<w:p><w:pPr><w:sectPr>${size}</w:sectPr></w:pPr></w:p>`;
    const t = await read(wordFile(`${tbl}${end('<w:pgSz w:w="12240" w:h="15840"/>')}${end('<w:pgSz w:w="15840" w:h="12240" w:orient="landscape"/>')}${p('Last')}`));
    const sections = t.paras.filter((x) => x.section);
    expect(sections).toHaveLength(2);
    expect(sections[0].section!.page).toMatchObject({ w: 792, h: 612 });
  });
});

// 17.13.5.14 (del) inside 17.13.5.18 (ins)
describe('text one person inserted and another deleted', () => {
  const body = `<w:p><w:pPr><w:rPr><w:ins w:id="1" ${WHO}/><w:del w:id="2" w:author="Reviewer" w:date="2026-01-03T00:00:00Z"/></w:rPr></w:pPr><w:ins w:id="3" ${WHO}><w:del w:id="4" w:author="Reviewer" w:date="2026-01-03T00:00:00Z"><w:r><w:delText>Extra line.</w:delText></w:r></w:del></w:ins></w:p>${p('Kept.')}`;
  const check = (t: DocText) => {
    expect(parseRev(runWith(t, 'Extra').rev)).toEqual({ kind: 'del', author: 'Reviewer', date: '2026-01-03T00:00:00Z', over: { author: 'Researcher', date: '2026-01-02T03:04:05Z' } });
    expect(textOf(decideEverywhere(t, true))).toBe('Kept.');
    expect(textOf(decideEverywhere(t, false))).toBe('Kept.');
    // (only this deletion rejected: the text is an insertion again, still to be decided)
    const one = decide(t, false, 0, 11);
    expect(parseRev(runWith(one, 'Extra').rev)).toEqual({ kind: 'ins', author: 'Researcher', date: '2026-01-02T03:04:05Z' });
  };
  it('stays away when every change is rejected, also from the file saved', async () => {
    const t = await read(wordFile(body));
    check(t);
    check(await again(t));
  });
  it('stays away as moved text, as an equation and as a table row', async () => {
    const DEL = 'w:author="Reviewer" w:date="2026-01-03T00:00:00Z"', M = 'xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math"';
    const over = { author: 'Researcher', date: '2026-01-02T03:04:05Z' };
    const moved = `<w:p><w:moveFromRangeStart w:id="2" w:name="move1" ${DEL}/><w:ins w:id="3" ${WHO}><w:moveFrom w:id="4" ${DEL}><w:r><w:t>Extra</w:t></w:r></w:moveFrom></w:ins><w:moveFromRangeEnd w:id="2"/></w:p><w:p><w:moveToRangeStart w:id="5" w:name="move1" ${DEL}/><w:moveTo w:id="6" ${DEL}><w:r><w:t>Extra</w:t></w:r></w:moveTo><w:moveToRangeEnd w:id="5"/></w:p>`;
    const math = `<w:p ${M}><w:r><w:t xml:space="preserve">y </w:t></w:r><m:oMath><m:r><w:rPr><w:ins w:id="3" ${WHO}/><w:del w:id="4" ${DEL}/></w:rPr><m:t>x</m:t></m:r></m:oMath></w:p>`;
    const row = `<w:tbl><w:tblPr/><w:tblGrid><w:gridCol w:w="2000"/></w:tblGrid><w:tr><w:trPr><w:ins w:id="3" ${WHO}/><w:del w:id="4" ${DEL}/></w:trPr><w:tc><w:p><w:ins w:id="5" ${WHO}><w:del w:id="6" ${DEL}><w:r><w:delText>cell</w:delText></w:r></w:del></w:ins></w:p></w:tc></w:tr></w:tbl>`;
    for (const [name, x] of [['moved', moved], ['math', math], ['row', row]]) {
      let t = await read(wordFile(x + p('Kept.')));
      for (const turn of ['read', 'saved']) {
        const gone = t.runs.map((r) => parseRev(r.rev)).filter((v) => v?.kind === 'del');
        expect(gone.length, `${name} ${turn}`).toBeGreaterThan(0);
        expect(gone.every((v) => v!.over?.author === over.author && v!.over.date === over.date), `${name} ${turn}`).toBe(true);
        expect(textOf(decideEverywhere(t, false)), `${name} ${turn}`).not.toContain(name === 'moved' ? 'Extra' : OBJECT_CHAR);
        t = await again(t);
      }
    }
  });
  it('stays away in a deleted table with rows that were there, which come back', async () => {
    const DEL = 'w:author="Reviewer" w:date="2026-01-03T00:00:00Z"';
    const put = (x: string) => `<w:tr><w:trPr><w:ins w:id="3" ${WHO}/><w:del w:id="4" ${DEL}/></w:trPr><w:tc><w:p><w:ins w:id="5" ${WHO}><w:del w:id="6" ${DEL}><w:r><w:delText>${x}</w:delText></w:r></w:del></w:ins></w:p></w:tc></w:tr>`;
    const was = (x: string) => `<w:tr><w:trPr><w:del w:id="7" ${DEL}/></w:trPr><w:tc><w:p><w:del w:id="8" ${DEL}><w:r><w:delText>${x}</w:delText></w:r></w:del></w:p></w:tc></w:tr>`;
    for (const rows of [put('Added') + was('Original'), was('Original') + put('Added')]) {
      let t = await read(wordFile(`<w:tbl><w:tblPr/><w:tblGrid><w:gridCol w:w="2000"/></w:tblGrid>${rows}</w:tbl>${p('Kept.')}`));
      const words = (d: DocText) => Object.values(d.objects).flatMap((o) => (o?.kind === 'table' ? o.table.rows.flat().map(textOf) : [])).join('|');
      for (const turn of ['read', 'saved', '.rtf']) {
        const back = decideEverywhere(t, false);
        expect(textOf(back), turn).toContain(OBJECT_CHAR);
        expect(words(back), turn).toContain('Original');
        expect(words(back), turn).not.toContain('Added');
        expect(textOf(decideEverywhere(t, true)), turn).not.toContain(OBJECT_CHAR);
        t = turn === 'read' ? await again(t) : (await readRtf(await writeRtf(t))).doc;
      }
    }
  });
  it('is not in the Original view', () => {
    const rev = 'del|Reviewer|2026-01-03T00:00:00Z||Researcher|2026-01-02T03:04:05Z';
    expect(goneInView({ text: 'x', rev }, { mode: 'original' })).toBe(true);
    expect(showChanges([{ text: 'x', rev }], { mode: 'original' })[0].hide).toBe(true);
    expect(goneInView({ text: 'x', rev: 'del|Reviewer|2026-01-03T00:00:00Z' }, { mode: 'original' })).toBe(false);
  });
  it('does from an RTF file too', async () => {
    const t = await read(wordFile(body));
    const rtf = await writeRtf(t);
    const back = (await readRtf(rtf)).doc;
    expect(textOf(decideEverywhere(back, false))).toBe('Kept.');
    expect(textOf(decideEverywhere(back, true))).toBe('Kept.');
  });
});

describe('a column of a table drawing made wider in Word', () => {
  // (no source needed: the width typed in this test)
  it('is as wide when the file is opened here', async () => {
    const seen: TableData[] = [];
    const t = newDocument();
    const table: TableData = { cols: [60, 80], rows: [[{ runs: [{ text: 'Entry' }] }, { runs: [{ text: 'Yield' }] }], [{ runs: [{ text: '1' }] }, { runs: [{ text: '90' }] }]], head: 1, lines: 'acs' } as TableData;
    const contents = { ...new Doc().contents(), shapes: [{ id: 1, kind: 'table', x1: 0, y1: 0, x2: 140, y2: 40, table }] } as never;
    t.objects = { 1: { kind: 'drawing', contents } };
    t.runs = [{ text: OBJECT_CHAR, obj: 1 }];
    t.paras = [{}];
    const files = unzipSync(await writeDocx(t, deps));
    const xml = strFromU8(files['word/document.xml']);
    expect(xml).toContain('<w:gridCol w:w="1200"/><w:gridCol w:w="1600"/>');
    const reader = { tableDrawing: (d: TableData) => { seen.push(structuredClone(d)); return new Doc().contents(); } } as never;
    await readDocx(zipSync(files), reader);
    expect(seen.pop()!.cols).toEqual([60, 80]);
    files['word/document.xml'] = u8(xml.replace('<w:gridCol w:w="1600"/>', '<w:gridCol w:w="2400"/>'));
    await readDocx(zipSync(files), reader);
    expect(seen.pop()!.cols).toEqual([60, 120]);
  });
});

/** A heading with a table in its line, with a bookmark on it, and a Reference to the bookmark after it. */
function tableInHeading(): DocText {
  const t = newDocument();
  const table = { cols: [60], rows: [[{ runs: [{ text: 'cell' }] }]], head: 0, lines: 'grid' } as unknown as TableData;
  t.objects = { 1: { kind: 'table', table }, 2: { kind: 'field', code: 'ref', target: 'Mark1' } as never };
  // (a run has its style's bold itself: without it, it is not bold)
  t.runs = [{ text: 'Results ', bold: true }, { text: OBJECT_CHAR, obj: 1 }, { text: 'and more', bold: true }, { text: '\n' }, { text: 'See ' }, { text: OBJECT_CHAR, obj: 2 }];
  t.paras = [{ style: 'Heading1', marks: ['Mark1'] }, {}];
  return t;
}
describe('a heading with a table in its line', () => {
  // (no source needed: the entries counted are the headings of the text)
  it('is one entry of the contents in a saved file', () => {
    const t = tableInHeading();
    expect(tocEntries(t)).toHaveLength(1);
    const { t: apart } = tablesApart(t, true);
    expect(tocEntries(apart).map((e) => e.text.trim())).toEqual(['Results']);
    // (the text after the table looks as it did)
    const more = apart.runs.find((r) => r.text === 'and more')!, h = t.styles.Heading1;
    expect(more).toMatchObject({ font: h.font, size: h.size, bold: h.bold });
    expect(h.bold).toBe(true);
    // (a field there too)
    const f = tableInHeading();
    f.objects = { ...f.objects, 98: { kind: 'field', code: 'date' } as never };
    f.runs = [...f.runs, { text: OBJECT_CHAR, obj: 98, bold: true }];
    f.runs = f.runs.map((r) => ({ ...r, text: r.text.replace('\n', ' ') }));
    expect(tablesApart(f, true).t.runs.find((r) => r.obj === 98)).toMatchObject({ font: h.font, size: h.size, bold: h.bold });
  });
});
describe('a Reference to a bookmark on text with a table in its line', () => {
  // (no source needed: the words are the test's own)
  it('says all of the text in saved Word, RTF and OpenDocument files', async () => {
    const t = tableInHeading();
    expect(await part(t, 'word/document.xml')).toMatch(/REF Mark1(?:(?!<w:t[ >]).)*<w:t[^>]*>Results and more</);
    expect(new TextDecoder('latin1').decode(await writeRtf(t))).toContain('Results and more');
    expect(strFromU8(unzipSync(await writeOdt(t))['content.xml'])).toContain('Results and more');
    // (and none of the text hidden in the view it is saved from)
    const rev = 'del|Reviewer|2026-01-03T00:00:00Z', d = { ...t, runs: t.runs.flatMap((r) => (r.text.includes('and more') ? [{ ...r, text: 'and ' }, { ...r, text: 'much ', rev }, { ...r, text: 'more' }] : [r])) };
    const gone = (r: TextRun) => goneInView(r, { mode: 'simple' });
    const xml = strFromU8(unzipSync(await writeDocx(d, { ...deps, gone: () => gone }))['word/document.xml']);
    expect(xml).toMatch(/REF Mark1(?:(?!<w:t[ >]).)*<w:t[^>]*>Results and more</);
  });
});

// 17.3.3.30 (sym) and 17.8.3.2 (charset: 02 is a symbol font's)
describe('a symbol from an ordinary font', () => {
  const sym = (font: string, code: string) => `<w:p><w:r><w:sym w:font="${font}" w:char="${code}"/></w:r></w:p>`;
  it('is that font\'s letter or sign', async () => {
    const fontTable = `<w:fonts ${W}><w:font w:name="Lab Text"><w:charset w:val="00"/></w:font><w:font w:name="Lab Cyr"><w:charset w:val="CC"/></w:font><w:font w:name="Lab Signs"><w:charset w:val="02"/></w:font></w:fonts>`;
    const t = await read(wordFile(sym('Arial', 'F0B0') + sym('Arial', '0041') + sym('Lab Text', 'F096') + sym('Lab Signs', 'F041') + sym('Wingdings', 'F0FC'), { fontTable }));
    expect(textOf(t)).toBe('°\nA\n–\n\uf041\n\uf0fc');
    expect(runWith(t, '°').font).toBe('Arial');
    // (E4 in Windows-1251, a Cyrillic font's code page, is д: Unicode, CP1251.TXT)
    expect(textOf(await read(wordFile(sym('Lab Cyr', 'F0E4'), { fontTable })))).toBe('д');
    // (E0 is alef in Windows-1255 and A1 is ko kai in Windows-874: Unicode, CP1255.TXT and CP874.TXT)
    const more = `<w:fonts ${W}><w:font w:name="Lab He"><w:charset w:val="B1"/></w:font><w:font w:name="Lab Th"><w:charset w:val="DE"/></w:font><w:font w:name="Lab Odd"><w:charset w:val="zz"/></w:font></w:fonts>`;
    expect(textOf(await read(wordFile(sym('Lab He', 'F0E0') + sym('Lab Th', 'F0A1') + sym('Lab Odd', 'F041'), { fontTable: more })))).toBe('\u05d0\n\u0e01\n\uf041');
  });
});

// (no source needed: Word's own limit for a table's width, 22 inches)
describe('a damaged column width in a Word table', () => {
  it('is held to 22 inches', async () => {
    const t = await read(wordFile(`<w:tbl><w:tblPr/><w:tblGrid><w:gridCol w:w="20000000"/></w:tblGrid><w:tr><w:tc>${p('a')}</w:tc></w:tr></w:tbl>`));
    const o = Object.values(t.objects).find((x) => x?.kind === 'table');
    expect(o?.kind === 'table' && o.table.cols[0]).toBeLessThanOrEqual(1584);
  });
});

describe('a citation in moved text of a footnote', () => {
  // (no source needed: Word reads moved text only inside its range)
  it('has a range round its move', async () => {
    const t = newDocument();
    const rev = 'del|Researcher|2026-01-02T03:04:05Z|move1';
    t.references = [{ id: 'r1', type: 'article-journal', title: 'Example' }] as never;
    t.objects = { 1: { kind: 'note', runs: [{ text: 'see ', rev }, { text: OBJECT_CHAR, obj: 2, rev }] } as never, 2: { kind: 'cite', refs: ['r1'] } as never };
    t.runs = [{ text: 'Text' }, { text: OBJECT_CHAR, obj: 1, sup: true }];
    const xml = await part(t, 'word/footnotes.xml');
    expect(xml).toContain('<w:moveFrom ');
    expect(xml).toContain('<w:moveFromRangeStart ');
  });
});
