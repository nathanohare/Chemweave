// @vitest-environment jsdom
//
// Word lows (#1558): links to other programs, the switches of Word's fields, and Word's equations.
// Every file here is built in the test itself (simulated, not made by Word or any other program).
// Word's XML is ECMA-376 Part 1: fields 17.16, equations 22.1 (m:eqArr, m:bar, m:sty).

import { describe, it, expect } from 'vitest';
import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate';
import { linkFromTarget, officeTarget } from '../src/links';
import { fieldInstr, fieldText, parseFieldInstr, type FieldDoc, type FieldObj } from '../src/document/fields';
import { hfFieldText } from '../src/document/hf-bodies';
import { layoutMath, mathProblems, mathText, ommlToTex, parseMath, toOmml } from '../src/document/math';
import { readDocx, writeDocx, type DocxDeps } from '../src/io/docx';
import { writeRtf } from '../src/io/rtf';
import { writeOdt } from '../src/io/odt';
import { fieldTexts, type DocText } from '../src/document/document';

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
