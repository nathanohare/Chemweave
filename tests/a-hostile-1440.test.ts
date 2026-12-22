// @vitest-environment jsdom
//
// Damaged or hostile files and pasted text that took minutes or overflowed the stack: styles based
// one on another tens of thousands deep, runs of tens of thousands of digits, commas or trailing
// characters, numbers no drawing has, and lists too long to pass as arguments. Everything here is
// built in the test.

import { describe, expect, it } from 'vitest';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { newDocument } from '../src/document/document';
import { wordOf } from './hostile-office-files';
import { readDocx } from '../src/io/docx-read';
import { writeDocx } from '../src/io/docx-write';
import { readOds } from '../src/io/ods';
import { unwrapAlt } from '../src/io/pptx-read';
import { queryNotes, readScene } from '../src/io/chem-formats';
import { dataStart, eeDiffer, parseDr, parseEe, parseHrms, parseYield, isData, itemSpans, sentences } from '../src/si/si-import';
import { reagentPieces } from '../src/chem/stoichiometry';
import { roman } from '../src/chem/electrons';
import { splitCharge } from '../src/chem/species';
import { safeFilename } from '../src/si/ids';
import { RichField } from '../src/ui/rich-field';
import { zipFiles } from '../src/io/odt';

const u8 = (s: string) => new Uint8Array(strToU8(s));
/** Milliseconds `f` takes. */
const timed = (f: () => unknown): number => { const t = performance.now(); f(); return performance.now() - t; };
/** The most a call may take: the old code took 5 s to minutes on these, the new takes milliseconds. */
const BUDGET = 2500;

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
/** A Word file of this body with these styles. */
function styled(styles: string, body: string): Uint8Array {
  const f = unzipSync(wordOf(body));
  f['word/styles.xml'] = u8(`<?xml version="1.0"?><w:styles xmlns:w="${W}">${styles}</w:styles>`);
  f['word/_rels/document.xml.rels'] = u8(`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${R}/styles" Target="styles.xml"/></Relationships>`);
  return zipSync(f);
}
/** `n` styles, S0 on, each based on the one before (or on none), with `own` settings for each. */
const styles = (n: number, own: (i: number) => string = () => '', based = true, type = 'paragraph') => Array.from({ length: n }, (_, i) =>
  `<w:style w:type="${type}" w:styleId="S${i}"><w:name w:val="S${i}"/>${based && i ? `<w:basedOn w:val="S${i - 1}"/>` : ''}${own(i)}</w:style>`).join('');
const para = (style: string) => `<w:p><w:pPr><w:pStyle w:val="${style}"/></w:pPr><w:r><w:t>Benzene</w:t></w:r></w:p>`;

describe('Word styles based one on another', () => {
  it('130,000 deep open, with the nearest styles\' settings and a note', async () => {
    const n = 130_000;
    const got = await readDocx(styled(styles(n, (i) => (i === n - 1 ? '<w:rPr><w:b/></w:rPr>' : i === n - 5 ? '<w:rPr><w:i/></w:rPr>' : '')), para(`S${n - 1}`)));
    expect(got.doc.runs.map((r) => r.text).join('')).toContain('Benzene');
    const look = Object.values(got.doc.styles).find((s) => s.name === `S${n - 1}`);
    expect(look).toMatchObject({ bold: true, italic: true });
    expect(got.warnings.join(' ')).toContain('more than 100 levels deep');
  }, 300_000);

  it('6,000 deep open in seconds, and are written back', async () => {
    const n = 6000;
    const t = performance.now();
    const got = await readDocx(styled(styles(n), para(`S${n - 1}`)));
    expect(performance.now() - t).toBeLessThan(5000);
    expect(Object.keys(got.doc.styles).length).toBeGreaterThan(n);
    const w = performance.now();
    await writeDocx(got.doc, { async picture() { return null; }, async svgToPng() { return new Uint8Array(); } });
    expect(performance.now() - w).toBeLessThan(5000);
  }, 300_000);

  it('20,000 character styles deep are written back in seconds, with what a style turns off', async () => {
    const n = 20_000, deps = { async picture() { return null; }, async svgToPng() { return new Uint8Array(); } };
    const charStyles = Object.fromEntries(Array.from({ length: n }, (_, i) => [`C${i}`, { id: `C${i}`, name: `C${i}`, ...(i ? { basedOn: `C${i - 1}` } : { allCaps: true, bold: true }), ...(i === 1 ? { bold: false } : {}), ...(i > 1 ? { bold: true } : {}) }]));
    // (two based on each other, and one on them, are based on neither)
    Object.assign(charStyles, { L1: { id: 'L1', name: 'L1', basedOn: 'L2' }, L2: { id: 'L2', name: 'L2', basedOn: 'L1' }, L3: { id: 'L3', name: 'L3', basedOn: 'L1' } });
    const w = performance.now();
    const out = await writeDocx({ ...newDocument(), runs: [{ text: 'Benzene' }], charStyles } as never, deps);
    expect(performance.now() - w).toBeLessThan(5000);
    const xml = strFromU8(unzipSync(out)['word/styles.xml']);
    const style = (id: string) => xml.split('<w:style ').find((s) => s.includes(`w:styleId="${id}"`))!;
    expect(style(`C${n - 1}`)).toContain(`<w:basedOn w:val="C${n - 2}"/>`);
    expect(style(`C${n - 1}`)).toContain('<w:caps w:val="0"/>');
    for (const id of ['C0', 'L1', 'L2', 'L3']) expect(style(id)).toContain('<w:basedOn w:val="DefaultParagraphFont"/>');
  }, 60_000);

  it('table styles 130,000 deep open', async () => {
    const n = 130_000;
    const table = `<w:tbl><w:tblPr><w:tblStyle w:val="S${n - 1}"/></w:tblPr><w:tblGrid><w:gridCol w:w="2000"/></w:tblGrid><w:tr><w:tc><w:p><w:r><w:t>Benzene</w:t></w:r></w:p></w:tc></w:tr></w:tbl><w:p/>`;
    const got = await readDocx(styled(styles(n, undefined, true, 'table'), table));
    expect(JSON.stringify(got.doc.objects)).toContain('Benzene');
  }, 300_000);

  it('a few deep, and in a loop, read as before with no note', async () => {
    const three = await readDocx(styled(styles(3, (i) => (i === 0 ? '<w:rPr><w:b/></w:rPr>' : i === 1 ? '<w:rPr><w:i/></w:rPr>' : '<w:rPr><w:b w:val="0"/></w:rPr>')), para('S2')));
    expect(Object.values(three.doc.styles).find((s) => s.name === 'S2')).toMatchObject({ bold: false, italic: true });
    expect(three.warnings.join(' ')).not.toContain('levels deep');
    const loop = await readDocx(styled(`<w:style w:type="paragraph" w:styleId="A"><w:name w:val="A"/><w:basedOn w:val="B"/><w:rPr><w:b/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="B"><w:name w:val="B"/><w:basedOn w:val="A"/><w:rPr><w:i/></w:rPr></w:style>`, para('A')));
    expect(Object.values(loop.doc.styles).find((s) => s.name === 'A')).toMatchObject({ bold: true, italic: true });
  });
});

describe('OpenDocument cell styles', () => {
  const NS = 'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0"';
  const sheet = (n: number) => zipFiles([['mimetype', strToU8('application/vnd.oasis.opendocument.spreadsheet'), false], ['content.xml', strToU8(`<?xml version="1.0" encoding="UTF-8"?><office:document-content ${NS}><office:automatic-styles>${Array.from({ length: n }, (_, i) =>
    `<style:style style:name="c${i}" style:family="table-cell"${i ? ` style:parent-style-name="c${i - 1}"` : ''}>${i === n - 1 ? '<style:text-properties fo:font-style="italic"/>' : i === n - 2 ? '<style:text-properties fo:font-weight="bold"/>' : ''}</style:style>`).join('')
  }</office:automatic-styles><office:body><office:spreadsheet><table:table table:name="Sheet1"><table:table-row><table:table-cell table:style-name="c${n - 1}" office:value-type="string"><text:p>Benzene</text:p></table:table-cell></table:table-row></table:table></office:spreadsheet></office:body></office:document-content>`), true]]);
  it('with 12,000 parents one above another open, with the nearest ones\' settings', () => {
    for (const n of [3, 12_000]) {
      const cell = readOds(sheet(n)).book.sheets[0].cell(0, 0);
      expect(cell?.input).toBe('Benzene');
      expect(cell?.style).toMatchObject({ bold: true, italic: true });
    }
  }, 300_000);
});

describe('long runs of one character', () => {
  it('digits in Supporting Information text', () => {
    const s = 'x ' + '1'.repeat(100_000);
    expect(timed(() => itemSpans(s))).toBeLessThan(BUDGET);
    expect(timed(() => isData(s))).toBeLessThan(BUDGET);
    expect(itemSpans('94.7368421052632% ee').map((x) => x[0])).toEqual(['ee']);
    // (each value in the text is read on its own too)
    for (const t of ['ee = ' + '1'.repeat(100_000) + ' x', 'HPLC: tR = ' + '1'.repeat(100_000), 'HRMS (ESI) calcd for C9H8O4 [M+H]+ ' + '1'.repeat(100_000) + ', found ' + '2'.repeat(100_000)]) {
      expect(timed(() => { parseEe(t); eeDiffer(t); parseHrms(t); parseYield(t); parseDr(t); })).toBeLessThan(BUDGET);
    }
    // (a long number is read as written, not from its last digits; no source needed: a yield as typed, not a mass)
    expect(parseYield('1234567890123 mg')[0]).toMatchObject({ mass: '1234567890123' });
    expect(JSON.stringify(parseYield('12.5 mg, 94.7368421052632%')[0])).toContain('94.7368421052632');
  }, 120_000);

  it('thousands of names or abbreviations, one after another, in Supporting Information text', () => {
    // (each "J. S" looks like a sentence's end; "Fig. " is an abbreviation, never one)
    expect(timed(() => dataStart('Smith, J. '.repeat(4000)))).toBeLessThan(2 * BUDGET);
    expect(timed(() => dataStart('White solid. '.repeat(3000)))).toBeLessThan(2 * BUDGET);
    expect(timed(() => sentences('Fig. '.repeat(8000)))).toBeLessThan(BUDGET);
    expect(timed(() => sentences('δ'.repeat(100_000) + '. A'))).toBeLessThan(BUDGET);
    const text = 'Benzoic acid was stirred in ca. 5 mL of water (Fig. 2). It was filtered. White solid. mp 121 °C.';
    expect(text.slice(dataStart(text))).toBe('White solid. mp 121 °C.');
    expect(sentences(text)).toEqual(['Benzoic acid was stirred in ca. 5 mL of water (Fig. 2). ', 'It was filtered. ', 'White solid. mp 121 °C.']);
  }, 120_000);

  it('commas in a reagent box', () => {
    expect(timed(() => reagentPieces('a,'.repeat(50_000)))).toBeLessThan(BUDGET);
    expect(timed(() => reagentPieces('NaH' + ','.repeat(50_000) + 'MeI'))).toBeLessThan(BUDGET);
    expect(reagentPieces("N,N'-dimethylurea, 2,6-lutidine, N′,N′-x, Tf2O,MeOH").map((p) => p.name)).toEqual(["N,N'-dimethylurea", '2,6-lutidine', 'N′,N′-x', 'Tf2O', 'MeOH']);
  }, 120_000);

  it('dots, spaces and raised digits not at the end of a name, charge or adduct', () => {
    const n = 80_000;
    expect(timed(() => safeFilename('a' + ' '.repeat(n) + 'b'))).toBeLessThan(BUDGET);
    expect(timed(() => splitCharge('Na' + '²'.repeat(n) + 'x'))).toBeLessThan(BUDGET);
    expect(safeFilename(' .report. .')).toBe('report');
    expect(safeFilename(' . ')).toBe('file');
    expect(splitCharge('SO₄²⁻')).toEqual({ body: 'SO4', charge: -2 });
    expect(parseHrms('HRMS (ESI) calcd for C7H7O2 [M+H]+ 123.0441, found 123.0440')[0]).toBeTruthy();
  }, 120_000);
});

describe('numbers and lists of any size', () => {
  it('an oxidation state past what Roman numerals reach is written in digits', () => {
    expect(roman(-10_000_000)).toBe('−10000000');
    expect(roman(10_000_000)).toBe('+10000000');
    expect(roman(NaN)).toBe('');
    expect(roman(Infinity)).toBe('');
    expect([0, 2, 4, 8, -1].map(roman)).toEqual(['0', 'II', 'IV', 'VIII', '−I']);
  });

  it('200,000 elements in one choice of contents (mc:AlternateContent) are read', () => {
    const doc = new DOMParser().parseFromString(`<r xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"><mc:AlternateContent><mc:Choice Requires="x">${'<e/>'.repeat(200_000)}</mc:Choice></mc:AlternateContent></r>`, 'application/xml');
    expect(unwrapAlt([doc.documentElement.firstElementChild!])).toHaveLength(200_000);
  }, 120_000);

  it('150,000 characters put into a one-line rich text field', () => {
    const f = new RichField([{ text: 'ab' }], { placeholder: 'Species', label: 'Species 1', chem: () => false, done: () => {} });
    document.body.append(f.el);
    f.select(1);
    f.insert('x'.repeat(150_000));
    expect(f.text()).toBe('a' + 'x'.repeat(150_000) + 'b');
  }, 120_000);
});

describe('labels cut when a chemistry file is opened', () => {
  const cml = (label: string) => `<cml xmlns="http://www.xml-cml.org/schema"><molecule id="m1"><atomArray><atom id="a1" elementType="R" x2="0" y2="0"><label value="${label}"/></atom><atom id="a2" elementType="C" x2="1" y2="0"/></atomArray></molecule></cml>`;
  const marvin = (atom: string) => `<cml><MDocument><MChemicalStruct><molecule molID="m1"><atomArray><atom id="a1" x2="0" y2="0" ${atom}/><atom id="a2" elementType="C" x2="1" y2="0"/></atomArray></molecule></MChemicalStruct></MDocument></cml>`;
  const notes = (format: 'cml' | 'mrv', text: string) => queryNotes(readScene(format, text)!);
  it('are said', () => {
    const long = 'x'.repeat(201);
    const one = ['1 atom label was longer than 200 characters and was cut'];
    expect(notes('cml', cml(long))).toEqual(one);
    expect(notes('mrv', marvin(`elementType="R" mrvAlias="${long}"`))).toEqual(one);
    expect(notes('mrv', marvin(`elementType="${long}"`))).toEqual(one);
    expect(notes('cml', cml('x'.repeat(200)))).toEqual([]);
    // (an alias on an atom that is an element is shown in its place)
    expect(notes('mrv', marvin(`elementType="C" mrvAlias="${long}"`))).toContain(one[0]);
  });
});
