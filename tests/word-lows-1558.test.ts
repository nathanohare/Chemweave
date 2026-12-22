// @vitest-environment jsdom
//
// Word lows (#1558): links to other programs, the switches of Word's fields, Word's equations, and
// what a Word file's headers, tables, shapes and older pictures keep.
// Every file here is built in the test itself (simulated, not made by Word or any other program).
// Word's XML is ECMA-376 Part 1: fields 17.16, equations 22.1 (m:eqArr, m:bar, m:sty).

import { describe, it, expect, vi } from 'vitest';
import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate';
import { linkFromTarget, officeTarget } from '../src/links';
import { fieldInstr, fieldText, parseFieldInstr, type FieldDoc, type FieldObj } from '../src/document/fields';
import { hfFieldText } from '../src/document/hf-bodies';
import { layoutMath, mathProblems, mathText, ommlToTex, parseMath, toOmml } from '../src/document/math';
import { readDocx, writeDocx, type DocxDeps } from '../src/io/docx';
import { writeRtf } from '../src/io/rtf';
import { readOdt, writeOdt } from '../src/io/odt';
import { fieldTexts, type DocObject, type DocText } from '../src/document/document';
import { sectionsOf } from '../src/document/sections';
import { resolveTable, type TableStyleDef } from '../src/document/table-styles';
import type { TableData } from '../src/model';
import { readTableStyle, tableStyleXml } from '../src/io/docx-table-styles';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 2, 0, 0, 0, 1]);
const deps: DocxDeps = { async picture() { return { png: PNG, w: 10, h: 10 }; }, async svgToPng() { return PNG; } };
const M = 'http://schemas.openxmlformats.org/officeDocument/2006/math';
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const NS = `xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="${R}" xmlns:m="${M}"`;

/** A Word file: its body, and the header of its pages and a hyperlink's target (rId9) when given. */
function wordFile(body: string, header?: string, target?: string): Uint8Array {
  const x = (s: string) => new Uint8Array(strToU8(`<?xml version="1.0"?>${s}`));
  const over = header ? '<Override PartName="/word/header1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/>' : '';
  return zipSync({
    '[Content_Types].xml': x(`<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>${over}</Types>`),
    '_rels/.rels': x(`<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${R}/officeDocument" Target="word/document.xml"/></Relationships>`),
    'word/_rels/document.xml.rels': x(`<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${header ? `<Relationship Id="rId8" Type="${R}/header" Target="header1.xml"/>` : ''}${target ? `<Relationship Id="rId9" Type="${R}/hyperlink" Target="${target}" TargetMode="External"/>` : ''}</Relationships>`),
    'word/document.xml': x(`<w:document ${NS}><w:body>${body}<w:sectPr>${header ? '<w:headerReference w:type="default" r:id="rId8"/>' : ''}</w:sectPr></w:body></w:document>`),
    ...(header ? { 'word/header1.xml': x(`<w:hdr ${NS}>${header}</w:hdr>`) } : {}),
  });
}
const partOf = (bytes: Uint8Array, name: string) => strFromU8(unzipSync(bytes)[name]);
const fld = (instr: string, result: string) => `<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve">${instr}</w:instrText></w:r>`
  + `<w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>${result}</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r>`;
const shownText = (doc: DocText) => { const shown = fieldTexts(doc); return doc.runs.map((r) => (r.obj !== undefined ? shown.get(r.obj) ?? '' : r.text)).join(''); };
const fields = (doc: DocText) => Object.values(doc.objects).filter((o): o is FieldObj => o.kind === 'field');

const run = (t: string, sty = '') => `<m:r>${sty ? `<m:rPr>${sty}</m:rPr>` : ''}<m:t xml:space="preserve">${t}</m:t></m:r>`;
const UP = '<m:sty m:val="p"/>';
const omml = (inner: string) => new DOMParser().parseFromString(`<m:oMath xmlns:m="${M}">${inner}</m:oMath>`, 'application/xml').documentElement;
const read = (inner: string) => ommlToTex(omml(inner));
const again = (tex: string) => read(toOmml(tex));

describe('links to other programs', () => {
  const zotero = 'zotero://select/items/A%20B?x=%23#page=2';
  it('are written to an Office file as they are, not encoded again', () => {
    for (const link of [zotero, 'onenote:///C:/Notes/Lab%20book.one#Week%201&section-id={12AB}', 'ms-word:ofe|u|https://example.org/a%20b.docx']) {
      expect(officeTarget(link)).toBe(link);
      expect(linkFromTarget(officeTarget(linkFromTarget(officeTarget(link))))).toBe(link);
    }
  });
  it('stay the same through opening and saving a Word file', async () => {
    let bytes = wordFile('<w:p><w:hyperlink r:id="rId9"><w:r><w:t>Item</w:t></w:r></w:hyperlink></w:p>', undefined, zotero);
    for (let i = 0; i < 2; i++) {
      const { doc } = await readDocx(bytes);
      expect(doc.runs.find((r) => r.text.includes('Item'))?.link).toBe(zotero);
      bytes = await writeDocx(doc, deps);
      expect(partOf(bytes, 'word/_rels/document.xml.rels')).toContain(`Target="${zotero}"`);
    }
  });
});

describe('fields with switches', () => {
  const t: FieldDoc = { runs: [{ text: 'a' }], paras: [{}] };
  it('keeps a FILENAME \\p field as Word had it, showing the path', async () => {
    const { doc } = await readDocx(wordFile(`<w:p>${fld(' FILENAME \\p \\* MERGEFORMAT ', 'C:\\Data\\Report.docx')}</w:p>`));
    expect(shownText(doc)).toContain('C:\\Data\\Report.docx');
    expect(partOf(await writeDocx(doc, deps), 'word/document.xml')).toContain('> FILENAME \\p \\* MERGEFORMAT </w:instrText>');
  });
  it('keeps properties and dates with a switch or a new value of their own as Word had them', () => {
    for (const f of ['AUTHOR \\* Upper', 'TITLE \\* FirstCap', 'TITLE "New title"', 'SUBJECT \\* Lower', 'KEYWORDS \\* Caps', 'DOCPROPERTY Company \\* Upper', 'DATE \\@ "MMMM d" \\* Upper', 'SAVEDATE \\h']) expect(parseFieldInstr(` ${f} `), f).toBeNull();
    // (not the ones that only keep the look, or say what ours show)
    expect(parseFieldInstr(' FILENAME \\* MERGEFORMAT ')).toEqual({ kind: 'field', code: 'filename' });
    expect(parseFieldInstr(' AUTHOR  \\* CHARFORMAT')).toEqual({ kind: 'field', code: 'author' });
    expect(parseFieldInstr('PAGE  \\* Arabic  \\* MERGEFORMAT')).toEqual({ kind: 'field', code: 'page' });
    expect(parseFieldInstr(' DATE \\@ "MMMM d, yyyy" \\l \\* MERGEFORMAT ')).toEqual({ kind: 'field', code: 'date', format: 'MMMM d, yyyy' });
    expect(parseFieldInstr(' DOCPROPERTY "Company" \\* MERGEFORMAT ')).toEqual({ kind: 'field', code: 'company' });
  });
  it('shows a page number and a number of pages in their own format, on each page', () => {
    const page = parseFieldInstr(' PAGE \\* roman ')!, total = parseFieldInstr(' NUMPAGES \\* ALPHABETIC ')!;
    expect(fieldText(page, t, 0, () => '4')).toBe('iv');
    expect(fieldText(total, t, 0, undefined, 3)).toBe('C');
    expect(hfFieldText(page, { runs: t.runs, paras: t.paras }, '9', 12)).toBe('ix');
    expect(hfFieldText(total, { runs: t.runs, paras: t.paras }, '9', 12)).toBe('L');
    // (a label that is no plain number stays, and a format not known here shows the plain number)
    expect(fieldText(page, t, 0, () => 'S-3')).toBe('S-3');
    expect(fieldText(parseFieldInstr(' PAGE \\* Ordinal ')!, t, 0, () => '4')).toBe('4');
    expect(fieldInstr(page)).toBe(' PAGE \\* roman ');
    expect(fieldInstr(parseFieldInstr(' PAGE \\* Ordinal ')!)).toBe(' PAGE \\* Ordinal ');
  });
  it('keeps a header\'s roman page number a live field through a save', async () => {
    const first = await readDocx(wordFile('<w:p><w:r><w:t>Text</w:t></w:r></w:p>', `<w:p>${fld(' PAGE \\* roman ', 'i')}</w:p>`));
    const out = await writeDocx(first.doc, deps);
    const header = Object.keys(unzipSync(out)).filter((n) => /header\d*\.xml$/.test(n)).map((n) => partOf(out, n)).join('');
    expect(header).toContain('> PAGE \\* roman </w:instrText>');
    const { doc } = await readDocx(out);
    expect(fields(doc)).toEqual([{ kind: 'field', code: 'page', instr: ' PAGE \\* roman ' }]);
  });
  it('writes a roman page number to RTF and ODT in its format', async () => {
    const { doc } = await readDocx(wordFile(`<w:p>${fld(' PAGE \\* roman ', 'i')}</w:p>`));
    const rtf = await writeRtf(doc, deps as never) as unknown;
    const text = typeof rtf === 'string' ? rtf : Array.from(rtf as Uint8Array, (c) => String.fromCharCode(c)).join('');
    expect(text).toContain('PAGE \\\\* roman');
    expect(partOf(await writeOdt(doc, deps as never) as Uint8Array, 'content.xml')).toMatch(/<text:page-number[^>]*style:num-format="i"[^>]*>i</);
  });
});

describe('spaces in a Word equation', () => {
  it('are kept in upright text and in other runs, through a save', () => {
    for (const x of [run('kJ mol', UP), run('kJ\u00a0mol', UP)]) {
      const tex = read(x);
      expect(mathText(tex)).toBe('kJ mol');
      expect(mathText(again(tex))).toBe('kJ mol');
    }
    expect(mathText(read(run('a b')))).toBe('a b');
    expect(omml(toOmml(read(run('kJ mol', UP)))).textContent).toMatch(/^kJ\smol$/);
  });
  it('at the end of a script, a base or the equation leave its braces whole', () => {
    for (const x of [`<m:sSup><m:e>${run('x ')}</m:e><m:sup>${run('2 ')}</m:sup></m:sSup>`, run('x '), `<m:sSub><m:e>${run(' ')}</m:e><m:sub>${run('ab ', UP)}</m:sub></m:sSub>`]) {
      const tex = read(x);
      expect(mathProblems(tex)).toMatchObject({ braces: false, unknown: [] });
      // (an upright word and its space are two runs once written: the same from then on)
      expect(mathText(again(tex))).toBe(mathText(tex));
      expect(again(again(tex))).toBe(again(tex));
    }
    const scr = read(`<m:sSup><m:e>${run('x ')}</m:e><m:sup>${run('2 ')}</m:sup></m:sSup>`);
    expect(parseMath(scr)).toMatchObject({ t: 'scr', base: { kids: [{ s: 'x' }, { t: 'space' }] }, sup: { kids: [{ s: '2' }, { t: 'space' }] } });
  });
  it('after a sum or a function are not what it acts on', () => {
    for (const x of [`<m:nary><m:naryPr><m:chr m:val="∑"/></m:naryPr><m:sub/><m:sup/><m:e>${run(' x')}</m:e></m:nary>`, `<m:func><m:fName>${run('ln', UP)}</m:fName><m:e>${run(' x')}</m:e></m:func>`]) {
      const last = Array.from(omml(toOmml(read(x))).getElementsByTagNameNS(M, 'e')).pop()!;
      expect(last.textContent).toMatch(/^\sx$/);
    }
    // (and one alone over an arrow is nothing over it)
    expect(read(`<m:groupChr><m:groupChrPr><m:chr m:val="→"/></m:groupChrPr><m:e>${run(' ')}</m:e></m:groupChr>`)).toBe('\\xrightarrow{}');
  });
  it('are read in time that grows with the length', () => {
    const tex = read(run('a '.repeat(50_000)));
    expect(tex.length).toBeGreaterThan(100_000);
  });
});

describe('an equation array\'s marks', () => {
  const arr = (...rows: string[]) => `<m:eqArr>${rows.map((r) => `<m:e>${r}</m:e>`).join('')}</m:eqArr>`;
  it('are not shown: & goes, and # sets the number off', () => {
    const tex = read(arr(`${run('E&amp;=m#')}<m:d><m:e>${run('1')}</m:e></m:d>`));
    expect(mathText(tex)).toBe('E = m (1)');
    expect(toOmml(tex)).not.toMatch(/&amp;|#/);
    expect(mathText(read(arr(run('x&amp;', UP), run('y'))))).toBe('x y');
    // (outside an array, and in a structure inside one, they are text)
    expect(mathText(read(run('a&amp;b#')))).toBe('a&b#');
    expect(mathText(read(arr(`<m:rad><m:deg/><m:e>${run('#')}</m:e></m:rad>`)))).toBe('√(#)');
  });
});

describe('upright Greek letters in a Word equation', () => {
  it('stay upright through opening and saving', () => {
    for (const x of ['μ', 'μM', 'α', 'πr', 'ϵ', 'ℓ']) {
      const tex = read(run(x, UP));
      for (const s of [tex, again(tex)]) {
        expect(JSON.stringify(parseMath(s)), x).not.toContain('"it"');
        expect(mathText(s)).toBe(x);
      }
      expect(toOmml(tex)).toContain('<m:sty m:val="p"/>');
    }
    // (an italic one is still a variable, and a capital is upright by itself)
    expect(read(run('μ'))).toBe('\\mu');
    expect(read(run('Δ', UP))).toBe('\\Delta');
  });
  it('are written upright from \\mathrm{\\mu M} and come back so', () => {
    expect(JSON.stringify(parseMath(again('\\mathrm{\\mu M}')))).not.toContain('"it"');
  });
});

describe('a bar under a letter in a Word equation', () => {
  const bar = (pr: string) => `<m:bar>${pr}<m:e>${run('x')}</m:e></m:bar>`;
  it('stays under it, and one over it stays over it', () => {
    for (const pr of ['', '<m:barPr/>', '<m:barPr><m:pos m:val="bot"/></m:barPr>']) {
      const tex = read(bar(pr));
      expect(tex).toBe('\\underline{x}');
      expect(toOmml(tex)).toContain('<m:pos m:val="bot"/>');
      expect(again(tex)).toBe(tex);
    }
    const top = read(bar('<m:barPr><m:pos m:val="top"/></m:barPr>'));
    expect(top).toBe('\\overline{x}');
    expect(toOmml(top)).toContain('<m:pos m:val="top"/>');
  });
  it('is drawn below the letter, inside the equation\'s height', () => {
    const b = layoutMath('\\underline{x}', 12, 'serif', (s, size) => s.length * size * 0.5);
    const line = b.items.find((i) => i.k === 'path');
    const y = line?.k === 'path' ? line.d[0][2] as number : NaN;
    expect(y).toBeGreaterThan(0);
    expect(y).toBeLessThanOrEqual(b.descent);
    expect(mathProblems('\\underline{x}').unknown).toEqual([]);
  });
});

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const ALL_NS = `${NS} xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" `
  + 'xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office"';
/** A Word file of a body and more parts of word/ (each with the kind of its relationship; its id is its name without the ending). */
function partsFile(body: string, parts: Record<string, { rel: string; data: string | Uint8Array }>): Uint8Array {
  const u = (s: string) => new Uint8Array(strToU8(`<?xml version="1.0"?>${s}`));
  const own = new Set(['header', 'footer', 'settings', 'styles']);
  const all = Object.entries(parts);
  const main = 'application/vnd.openxmlformats-officedocument.wordprocessingml.';
  return zipSync({
    '[Content_Types].xml': u(`<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Default Extension="bin" ContentType="application/vnd.openxmlformats-officedocument.oleObject"/><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/word/document.xml" ContentType="${main}document.main+xml"/>${all.filter(([, p]) => own.has(p.rel)).map(([n, p]) => `<Override PartName="/word/${n}" ContentType="${main}${p.rel}+xml"/>`).join('')}</Types>`),
    '_rels/.rels': u(`<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${R}/officeDocument" Target="word/document.xml"/></Relationships>`),
    'word/_rels/document.xml.rels': u(`<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${all.map(([n, p]) => `<Relationship Id="${n.replace(/\..*$/, '')}" Type="${R}/${p.rel}" Target="${n}"/>`).join('')}</Relationships>`),
    'word/document.xml': u(`<w:document ${ALL_NS}><w:body>${body}</w:body></w:document>`),
    ...Object.fromEntries(all.map(([n, p]) => [`word/${n}`, typeof p.data === 'string' ? u(p.data) : p.data])),
  });
}
const para = (t: string, pPr = '') => `<w:p>${pPr ? `<w:pPr>${pPr}</w:pPr>` : ''}<w:r><w:t xml:space="preserve">${t}</w:t></w:r></w:p>`;
const hdr = (inner: string) => ({ rel: 'header', data: `<w:hdr ${NS}>${inner}</w:hdr>` });
const ftr = (inner: string) => ({ rel: 'footer', data: `<w:ftr ${NS}>${inner}</w:ftr>` });
const settings = (inner: string) => ({ rel: 'settings', data: `<w:settings ${NS}>${inner}</w:settings>` });
const ref = (kind: 'header' | 'footer', type: string, id: string) => `<w:${kind}Reference w:type="${type}" r:id="${id}"/>`;
const sect = (inner: string) => `<w:sectPr>${inner}</w:sectPr>`;
const objectsOf = <K extends DocObject['kind']>(doc: DocText, kind: K) => Object.values(doc.objects).filter((o): o is Extract<DocObject, { kind: K }> => o.kind === kind);
const saved = async (doc: DocText) => writeDocx(doc, deps);

describe('a section with only some header types of its own (ECMA-376 Part 1, 17.10.5)', () => {
  const zones = (doc: DocText, i: number) => sectionsOf(doc)[i].hf;
  const first = `${ref('header', 'default', 'h1')}${ref('header', 'first', 'hf')}`;
  it('takes the first page header it has none of from the section before', async () => {
    let bytes = partsFile(`${para('One', sect(`${first}<w:titlePg/>`))}${para('Two')}${sect(`${ref('header', 'default', 'h2')}<w:titlePg/>`)}`,
      { 'h1.xml': hdr(para('Main one')), 'hf.xml': hdr(para('First')), 'h2.xml': hdr(para('Main two')) });
    for (let i = 0; i < 2; i++) {
      const { doc } = await readDocx(bytes);
      expect(zones(doc, 1).header[0]).toBe('Main two');
      expect(zones(doc, 1).firstPage).toBe(true);
      expect(zones(doc, 1).first?.header[0]).toBe('First');
      bytes = await saved(doc);
    }
  });
  it('takes a formatted first page header, and one two sections before', async () => {
    const { doc } = await readDocx(partsFile(`${para('One', sect(first))}${para('Two', sect(ref('header', 'default', 'h2')))}${para('Three')}${sect(`${ref('header', 'default', 'h1')}<w:titlePg/>`)}`,
      { 'h1.xml': hdr(para('Main one')), 'hf.xml': hdr('<w:p><w:r><w:rPr><w:b/></w:rPr><w:t>First bold</w:t></w:r></w:p>'), 'h2.xml': hdr(para('Main two')) }));
    expect(zones(doc, 2).firstPage).toBe(true);
    expect(zones(doc, 2).bodies?.firstHeader?.runs.map((r) => r.text).join('')).toBe('First bold');
  });
  it('takes the even page header it has none of, also one that was the same as the odd pages\' there', async () => {
    const parts = { 'settings.xml': settings('<w:evenAndOddHeaders/>'), 'h1.xml': hdr(para('Main one')), 'he.xml': hdr(para('Even')), 'h2.xml': hdr(para('Main two')), 'f1.xml': ftr(para('Foot')) };
    for (const [even, text] of [['he', 'Even'], ['h1', 'Main one']]) {
      const { doc } = await readDocx(partsFile(`${para('One', sect(ref('header', 'default', 'h1') + ref('header', 'even', even) + ref('footer', 'default', 'f1') + ref('footer', 'even', 'f1')))}${para('Two')}${sect(ref('header', 'default', 'h2'))}`, parts));
      expect(zones(doc, 1).oddEven, even).toBe(true);
      expect(zones(doc, 1).even?.header[0]).toBe(text);
      // (the footer, all of it the section before's, is not left blank on even pages)
      expect(zones(doc, 1).even?.footer[0]).toBe('Foot');
    }
  });
  it('keeps the page number of the section before on its first page', async () => {
    const num = `<w:p><w:pPr><w:jc w:val="center"/></w:pPr>${fld(' PAGE ', '1')}</w:p>`;
    const { doc } = await readDocx(partsFile(`${para('One', sect(`${ref('header', 'default', 'h1')}${ref('footer', 'default', 'f1')}${ref('footer', 'first', 'f1')}<w:titlePg/>`))}${para('Two')}${sect(`${ref('header', 'default', 'h2')}<w:titlePg/>`)}`,
      { 'h1.xml': hdr(para('Main one')), 'h2.xml': hdr(para('Main two')), 'f1.xml': ftr(num) }));
    expect(zones(doc, 1)).toMatchObject({ numbers: 'footer-center', firstPage: true, onFirst: true });
  });
});

describe('the settings of a Word file with many sections', () => {
  it('are not read again for each section with a header of its own', async () => {
    const parses = async (n: number) => {
      const own = sect(ref('header', 'default', 'h1'));
      const file = partsFile(Array.from({ length: n }, (_, i) => para(`S${i}`, own)).join('') + para('End') + own, { 'h1.xml': hdr(para('Main')), 'settings.xml': settings('<w:evenAndOddHeaders/>') });
      const spy = vi.spyOn(DOMParser.prototype, 'parseFromString');
      try { await readDocx(file); return spy.mock.calls.filter(([s]) => String(s).includes('<w:evenAndOddHeaders')).length; } finally { spy.mockRestore(); }
    };
    const two = await parses(2);
    expect(two).toBeGreaterThan(0);
    expect(await parses(40)).toBe(two);
  });
});

describe('a Word header\'s tab stops', () => {
  const RIGHT = '<w:tab w:val="right" w:pos="9360"/>';
  it('put the text after one right stop at the right, and stay when saved', async () => {
    const h = hdr(`<w:p><w:pPr><w:tabs>${RIGHT}</w:tabs></w:pPr><w:r><w:t>Example Lab</w:t><w:tab/><w:t>Supporting Information</w:t></w:r></w:p>`);
    const { doc } = await readDocx(partsFile(para('Text') + sect(ref('header', 'default', 'h1')), { 'h1.xml': h }));
    expect(doc.hf.header).toEqual(['Example Lab', '', 'Supporting Information']);
    expect(doc.hf.bodies?.header?.paras?.[0].tabs).toMatchObject([{ pos: 468, kind: 'right' }]);
    const out = await saved(doc);
    const xml = Object.keys(unzipSync(out)).filter((n) => /header\d+\.xml$/.test(n)).map((n) => partOf(out, n)).join('');
    expect(xml).toContain(RIGHT);
    expect(xml).not.toContain('w:val="center"');
  });
  it('count those of its style, and a center and a right one stay the three places', async () => {
    const h = hdr('<w:p><w:pPr><w:pStyle w:val="Header"/></w:pPr><w:r><w:t>A</w:t><w:tab/><w:t>B</w:t></w:r></w:p>');
    const hfOf = async (tabs: string) => (await readDocx(partsFile(para('Text') + sect(ref('header', 'default', 'h1')), {
      'h1.xml': h,
      'styles.xml': { rel: 'styles', data: `<w:styles ${NS}><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style><w:style w:type="paragraph" w:styleId="Header"><w:name w:val="header"/><w:pPr><w:tabs>${tabs}</w:tabs></w:pPr></w:style></w:styles>` },
    }))).doc.hf;
    const three = await hfOf(`<w:tab w:val="center" w:pos="4680"/>${RIGHT}`);
    expect(three.header).toEqual(['A', 'B', '']);
    expect(three.bodies).toBeUndefined();
    const right = await hfOf(RIGHT);
    expect(right.header).toEqual(['A', '', 'B']);
    expect(right.bodies?.header).toBeTruthy();
  });
});

describe('a Word cross-reference to a heading\'s number', () => {
  const file = (instr: string, shown: string) => wordFile(`<w:p><w:bookmarkStart w:id="1" w:name="_Ref1"/><w:r><w:t>Synthesis of aspirin</w:t></w:r><w:bookmarkEnd w:id="1"/></w:p><w:p><w:r><w:t xml:space="preserve">see Section </w:t></w:r>${fld(instr, shown)}</w:p>`);
  it('stays a field with its number, and keeps the heading\'s bookmark, when saved', async () => {
    let bytes = file(' REF _Ref1 \\r \\h ', '2.1');
    for (let i = 0; i < 2; i++) {
      const { doc, warnings } = await readDocx(bytes);
      expect(shownText(doc)).toContain('see Section 2.1');
      expect(fields(doc)).toEqual([{ kind: 'field', code: 'word', instr: ' REF _Ref1 \\r \\h ', text: '2.1', target: '_Ref1' }]);
      expect(warnings).toEqual([]);
      bytes = await saved(doc);
      expect(partOf(bytes, 'word/document.xml')).toMatch(/w:name="_Ref1"[\s\S]*> REF _Ref1 \\r \\h <\/w:instrText>/);
    }
  });
  it('is said to be text when it can only be kept as that', async () => {
    const { doc, warnings } = await readDocx(file(' REF _Ref1 \\h ', 'aspirin'));
    expect(shownText(doc)).toContain('see Section aspirin');
    expect(warnings).toContain('Some fields were kept as the text they showed.');
  });
});

describe('a shape\'s RGB color with changes', () => {
  // ECMA-376 Part 1, 20.1.2.3.20 (lumMod): 50% halves the HSL luminance, which for #0070C0 (saturation 1, luminance under 0.5) halves each channel
  const shape = (spPr: string) => `<w:p><w:r><w:drawing><wp:inline><wp:extent cx="914400" cy="914400"/><wp:docPr id="1" name="Box"/><a:graphic><a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"><wps:wsp><wps:cNvSpPr/><wps:spPr><a:prstGeom prst="ellipse"/>${spPr}</wps:spPr><wps:bodyPr/></wps:wsp></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`;
  const clr = (mods: string) => `<a:srgbClr val="0070C0">${mods}</a:srgbClr>`, HALF = '<a:lumMod val="50000"/>';
  const fillOf = async (spPr: string) => objectsOf((await readDocx(partsFile(shape(spPr), {}))).doc, 'textbox')[0].fill;
  it('is drawn lighter or darker, alone and first in a gradient', async () => {
    expect(await fillOf(`<a:solidFill>${clr('')}</a:solidFill>`)).toBe('#0070c0');
    expect(await fillOf(`<a:solidFill>${clr(HALF)}</a:solidFill>`)).toBe('#003860');
    expect(await fillOf(`<a:gradFill><a:gsLst><a:gs pos="0">${clr(HALF)}</a:gs><a:gs pos="100000"><a:srgbClr val="FFFFFF"/></a:gs></a:gsLst><a:lin ang="0"/></a:gradFill>`)).toBe('#003860');
  });
});

describe('alt text on an older (VML) picture or embedded object', () => {
  const vml = (alt: string, ole = '') => { const tag = ole ? 'object' : 'pict'; return `<w:p><w:r><w:${tag}><v:shape style="width:40pt;height:20pt"${alt}><v:imagedata r:id="pic"/></v:shape>${ole}</w:${tag}></w:r></w:p>`; };
  const pic = { rel: 'image', data: PNG };
  it('is read, and still there after a save', async () => {
    const ole = '<o:OLEObject Type="Embed" ProgID="Excel.Sheet.12" DrawAspect="Content" r:id="obj"/>';
    for (const file of [partsFile(vml(' alt="A &amp; B"'), { 'pic.png': pic }), partsFile(vml(' alt="A &amp; B"', ole), { 'pic.png': pic, 'obj.bin': { rel: 'package', data: new Uint8Array([0x50, 0x4b, 3, 4, 5]) } })]) {
      const { doc } = await readDocx(file);
      expect(objectsOf(doc, 'picture').map((o) => o.alt)).toEqual(['A & B']);
      expect(objectsOf((await readDocx(await saved(doc))).doc, 'picture').map((o) => o.alt)).toEqual(['A & B']);
    }
  });
  it('is none when blank, or only the one written for a structure without its own', async () => {
    const altOf = async (alt: string) => objectsOf((await readDocx(partsFile(vml(alt), { 'pic.png': pic }))).doc, 'picture')[0].alt;
    expect(await altOf(' alt="Flask"')).toBe('Flask');
    for (const alt of ['', ' alt=" "', ' alt="Chemical structure (SMILES): CCO"']) expect(await altOf(alt), alt).toBeUndefined();
  });
});

describe('vertical text in a Word table\'s cell', () => {
  const tbl = (dir: string) => wordFile(`<w:tbl><w:tblPr/><w:tblGrid><w:gridCol w:w="2000"/><w:gridCol w:w="2000"/></w:tblGrid><w:tr><w:tc><w:tcPr><w:tcMar><w:left w:w="40" w:type="dxa"/></w:tcMar><w:textDirection w:val="${dir}"/><w:vAlign w:val="center"/></w:tcPr>${para('Yield')}</w:tc><w:tc><w:tcPr/>${para('90%')}</w:tc></w:tr></w:tbl>${para('')}`);
  const NOTE = 'Vertical text in table cells is shown across the cell here. It stays vertical in the Word file when saved.';
  it('is said so and written back, in its place among the cell\'s settings', async () => {
    let bytes = tbl('btLr');
    for (let i = 0; i < 2; i++) {
      const { doc, warnings } = await readDocx(bytes);
      expect(warnings).toContain(NOTE);
      bytes = await saved(doc);
      expect(partOf(bytes, 'word/document.xml')).toMatch(/<\/w:tcMar><w:textDirection w:val="btLr"\/><w:vAlign w:val="center"\/>/);
    }
  });
  it('takes the names of Strict files, and leaves ordinary and damaged ones out', async () => {
    expect(partOf(await saved((await readDocx(tbl('rl'))).doc), 'word/document.xml')).toContain('<w:textDirection w:val="tbRl"/>');
    for (const dir of ['lrTb', 'tb', 'constructor', '']) {
      const { doc, warnings } = await readDocx(tbl(dir));
      expect(warnings, dir).not.toContain(NOTE);
      expect(partOf(await saved(doc), 'word/document.xml')).not.toContain('textDirection');
    }
  });
});

describe('a Word table style with bands of more than one row or column (ECMA-376 Part 1, 17.7.6.5 and 17.7.6.7)', () => {
  const S = '#ddeeff', TWO = '<w:tblStyleRowBandSize w:val="2"/>';
  const band = (type: string) => `<w:tblStylePr w:type="${type}"><w:tcPr><w:tcBorders><w:top w:val="single" w:sz="8" w:color="112233"/></w:tcBorders><w:shd w:val="clear" w:fill="DDEEFF"/></w:tcPr></w:tblStylePr>`;
  const file = (sizes: string, bands: string, look: string, rows: number, cols: number) => partsFile(
    `<w:tbl><w:tblPr><w:tblStyle w:val="Bands"/><w:tblLook ${look}/></w:tblPr><w:tblGrid>${'<w:gridCol w:w="2000"/>'.repeat(cols)}</w:tblGrid>${`<w:tr>${`<w:tc><w:tcPr/>${para('x')}</w:tc>`.repeat(cols)}</w:tr>`.repeat(rows)}</w:tbl>${para('')}`,
    { 'styles.xml': { rel: 'styles', data: `<w:styles ${NS}><w:style w:type="table" w:styleId="Bands"><w:name w:val="Bands"/><w:tblPr>${sizes}</w:tblPr>${bands}</w:style></w:styles>` } });
  const look = (doc: DocText) => resolveTable(objectsOf(doc, 'table')[0].table, doc.tableStyles);
  it('is shaded in bands that size, and saved so', async () => {
    let bytes = file(TWO, band('band1Horz'), 'w:firstRow="1" w:noVBand="1"', 7, 1);
    for (let i = 0; i < 2; i++) {
      const { doc } = await readDocx(bytes);
      const got = look(doc);
      expect(got.fill.map((r) => r[0])).toEqual([undefined, S, S, undefined, undefined, S, S]);
      // (its top line along the band's top, not between its rows)
      expect(got.h.map((r) => !!r[0])).toEqual([false, true, false, false, false, true, false, false]);
      bytes = await saved(doc);
      expect(partOf(bytes, 'word/styles.xml')).toContain(`${TWO}<w:tblStyleColBandSize w:val="1"/>`);
    }
  });
  it('takes banded columns the same way', async () => {
    const { doc } = await readDocx(file('<w:tblStyleColBandSize w:val="2"/>', band('band1Vert'), 'w:firstRow="0" w:firstColumn="1" w:noHBand="1" w:noVBand="0"', 1, 6));
    expect(look(doc).fill[0]).toEqual([undefined, S, S, undefined, undefined, S]);
  });
  it('takes the size of the style it is based on, and one row for a size that is none', () => {
    const el = (inner: string) => new DOMParser().parseFromString(`<w:style xmlns:w="${W}"><w:tblPr>${inner}</w:tblPr></w:style>`, 'application/xml').documentElement;
    const read1 = (...els: Element[]) => readTableStyle('X', 'X', els, (e, n = 'val') => e?.getAttribute(`w:${n}`) ?? null, () => true);
    expect(read1(el(TWO), el('')).rowBand).toBe(2);
    for (const bad of ['0', '-3', 'x', '', '9999999999']) expect(read1(el(`<w:tblStyleRowBandSize w:val="${bad}"/>`)), bad).not.toHaveProperty('rowBand');
    expect(tableStyleXml({ id: 'X', name: 'X', group: 'Custom', parts: {}, colBand: 3 } as TableStyleDef)).toContain('<w:tblStyleColBandSize w:val="3"/>');
  });
  it('stops a band above the total row', () => {
    const t: TableData = { cols: [50], rows: Array.from({ length: 4 }, () => [{ runs: [{ text: 'a' }] }]), head: 0, lines: 'none', style: 'X', look: { header: false, total: true, firstCol: false } };
    const got = resolveTable(t, { X: { id: 'X', name: 'X', group: 'Custom', parts: { band1H: { fill: S, borders: { bottom: { style: 'single', w: 1, color: '#000000' } } } }, rowBand: 5 } as TableStyleDef });
    expect(got.fill.map((r) => r[0])).toEqual([S, S, S, undefined]);
    expect(got.h.map((r) => !!r[0])).toEqual([false, false, false, true, false]);
  });
});

describe('a text box\'s shadow in an .odt file', () => {
  const odtOf = async (look: object) => {
    const { doc } = await readDocx(wordFile(para('Text')));
    const box = { kind: 'textbox', runs: [{ text: 'Box' }], w: 100, h: 40, float: { wrap: 'square', x: 0, y: 0 }, look } as DocObject;
    return await writeOdt({ ...doc, runs: [{ text: '\ufffc', obj: 1 }], paras: [{}], objects: { 1: box } }, deps as never) as Uint8Array;
  };
  const lookIn = async (bytes: Uint8Array) => objectsOf((await readOdt(bytes)).doc, 'textbox')[0].look;
  it('comes back soft or hard, with a border or none', async () => {
    for (const look of [{ shadow: 'soft' }, { shadow: 'hard' }, { shadow: 'soft', frame: 1 }]) expect(await lookIn(await odtOf(look))).toEqual(look);
  });
  it('is read from other programs\' files, and none is none', async () => {
    const files = unzipSync(await odtOf({ shadow: 'hard' }));
    const at = async (v: string) => (await lookIn(zipSync({ ...files, 'content.xml': new Uint8Array(strToU8(strFromU8(files['content.xml']).replace(/style:shadow="[^"]*"/, `style:shadow="${v}"`))) })))?.shadow;
    expect(await at('#808080 0.071in 0.071in')).toBe('hard');
    expect(await at('#000000 3pt 3pt 4pt')).toBe('soft');
    for (const none of ['none', '', '#808080', '#808080 0cm 0cm']) expect(await at(none), none).toBeUndefined();
  });
});
