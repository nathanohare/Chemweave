// @vitest-environment jsdom
//
// Isotope labels written as superscript mass numbers by the SI Word writer (C¹³CH4O2) come back
// as the bracketed form ([13C]) when that Word file is imported again (coordinators #456). Built
// here: the SI is compiled and written with Chemweave's own writer, then read back; other cases
// are minimal hand-made Word runs. Formulas are textbook ones (acetic acid, methanol-d4).
import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { zipSync, strToU8 } from 'fflate';
import { MemoryFolder } from '../src/si/folder';
import { SiProject } from '../src/si/project';
import { molFacts } from '../src/si/chem';
import { compileSi, type CompileHost } from '../src/si/compile-doc';
import { readScene, sceneToDoc } from '../src/io/chem-formats';
import { ACS_1996 } from '../src/style';
import { writeDocx, type DocxDeps } from '../src/io/docx-write';
import { readSiDocx, paraText, paraMarkup, newPara, R } from '../src/si/si-import-read';
import { parseMarkup } from '../src/si/markup';
import { formulaRuns } from '../src/si/format';
import { analyse, parseHrms, parseEa } from '../src/si/si-import';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); });

const ROOT = join(__dirname, 'fixtures', 'si-example');
function folder(): MemoryFolder {
  const f = new MemoryFolder('si-example');
  const walk = (d: string): void => {
    for (const name of readdirSync(d)) {
      const p = join(d, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (name !== 'README.md') f.files.set(relative(ROOT, p).split('\\').join('/'), new Uint8Array(readFileSync(p)));
    }
  };
  walk(ROOT);
  return f;
}
const host: CompileHost = {
  contentsOf: (mol) => { const s = readScene('mol', mol); return s ? sceneToDoc(s, ACS_1996).doc.contents() : null; },
  sizeOf: () => null,
  facts: async (ms) => ms.map((m) => (m ? molFacts(RDKit, m) : null)),
};
const deps: DocxDeps = { picture: async () => ({ png: new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), w: 72, h: 36 }) };

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/';
const u8 = (s: string): Uint8Array => new Uint8Array(strToU8(s));
type Piece = string | ['sup' | 'sub', string];
/** One Word paragraph from plain, superscript and subscript pieces. */
function wordOf(...paras: Piece[][]): Uint8Array {
  const run = (x: Piece): string => {
    const [kind, text] = typeof x === 'string' ? ['', x] : x;
    const rpr = kind ? `<w:rPr><w:vertAlign w:val="${kind === 'sup' ? 'superscript' : 'subscript'}"/></w:rPr>` : '';
    return `<w:r>${rpr}<w:t xml:space="preserve">${text}</w:t></w:r>`;
  };
  const body = paras.map((p) => `<w:p>${p.map(run).join('')}</w:p>`).join('');
  return zipSync({
    '[Content_Types].xml': u8('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/></Types>'),
    '_rels/.rels': u8(`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}officeDocument" Target="word/document.xml"/></Relationships>`),
    'word/document.xml': u8(`<?xml version="1.0"?><w:document ${W}><w:body>${body}<w:sectPr/></w:body></w:document>`),
  });
}
const read = (...paras: Piece[][]) => readSiDocx('t.docx', wordOf(...paras)).paras;
const shown = (...paras: Piece[][]): string[] => read(...paras).map(paraMarkup);
const pieceOf = (r: { text: string; valign?: string }): Piece => (r.valign === 'super' ? ['sup', r.text] : r.valign === 'sub' ? ['sub', r.text] : r.text);
/** The ion formula an HRMS line gives, the line being written as the SI writer writes a formula (formulaRuns). */
const ionFormula = (formula: string, after: string): string => {
  const [, , f] = parseHrms(paraText(read(['HRMS (ESI) m/z: [M+H]+ calcd for ', ...formulaRuns(formula).map(pieceOf), after])[0]));
  return f;
};

describe('An SI Word document keeps isotope labels when imported again (coordinators #456)', () => {
  it('reads a 13C-labelled formula written by the SI writer back with its label', async () => {
    const p = await SiProject.open(folder());
    const c = p.compounds.find((x) => x.id === 'c-26c39a99')!;
    // 1-13C acetic acid, CH3-13COOH, as its M formula (the writer prints the ion's formula)
    (c.data.values as Record<string, unknown>).hrms = { ionization: 'ESI', adduct: '[M+Na]+', found: '84.0140', species: '', formula: 'C[13C]H4O2' };
    const got = await compileSi(p, host);
    const bytes = await writeDocx({ ...got.doc, drawingStyle: { ...ACS_1996 } }, deps, 'SI');
    const doc = readSiDocx('SI.docx', bytes);
    const line = doc.paras.map(paraMarkup).find((t) => t.includes('calcd for C')) ?? '';
    // what people see keeps its superscript
    expect(line).toContain('calcd for C^{13}CH_{4}NaO_{2}');
    // and the import takes the formula, label included
    const hrms = analyse(doc.paras).compounds.map((x) => x.values.hrms as Record<string, string> | undefined).find((h) => h?.formula);
    expect(hrms?.formula).toBe('C[13C]H4O2');
  });

  // 1-13C acetic acid. The masses printed below are only text to be read, not chemistry the code is asked for;
  // for the record, [C5H5(15N)+H]+ = 5(12.000000) + 6(1.00782503) + 15.0001089 - 0.00054858 = 81.0465
  // (NIST atomic masses of H and 15N; the electron mass from CODATA).
  it('reads a label at the end of a formula, followed by a space, a colon, a comma or the end', () => {
    expect(ionFormula('C5H6[15N]', ' 81.0465; found 81.0466.')).toBe('C5H6[15N]');
    expect(ionFormula('C2H5[18O]', ' 47.0.')).toBe('C2H5[18O]');
    for (const after of [' 80.1', ': 80.1', ', 80.1', '']) {
      expect(ionFormula('C6H5[2H]', after)).toBe('C6H5[2H]');
      expect(ionFormula('C6H5[79Br]', after)).toBe('C6H5[79Br]');
    }
  });

  it('reads a label in the middle of a formula', () => {
    expect(ionFormula('C[13C]H4O2', ' 61.0')).toBe('C[13C]H4O2');
  });

  it('reads the formula of an elemental analysis the same way', () => {
    const p = read(['Anal. calcd for C', ['sub', '2'], ['sup', '13'], 'CH', ['sub', '4'], ': C 40.00; found C 39.9'])[0];
    expect(parseEa(paraText(p)).formula).toBe('C2[13C]H4');
  });

  it('keeps a charge superscript after a formula as a charge', () => {
    const p = read(['calcd for C', ['sub', '2'], 'H', ['sub', '3'], 'O', ['sub', '2'], ['sup', '−'], ' 59.0'])[0];
    expect(paraMarkup(p)).toBe('calcd for C_{2}H_{3}O_{2}^{−} 59.0');
    expect(parseHrms(paraText(p))[2]).toBe('C2H3O2−');
    expect(shown(['Fe', ['sup', '2+'], ' and Ca', ['sup', '2+']])).toEqual(['Fe^{2+} and Ca^{2+}']);
  });

  it('shows prose and names exactly as before, labels or not', () => {
    const cases: [Piece[], string][] = [
      [[['sup', '3'], 'HPLC yield'], '^{3}HPLC yield'],
      [[['sup', '1'], 'HRMS (ESI)'], '^{1}HRMS (ESI)'],
      [[['sup', '2'], 'H', ['sub', '2'], 'O was used'], '^{2}H_{2}O was used'],
      [[['sup', '1'], 'H-', ['sup', '1'], 'H COSY'], '^{1}H-^{1}H COSY'],
      [[['sup', '1'], 'H-', ['sup', '13'], 'C HSQC'], '^{1}H-^{13}C HSQC'],
      [['NMR (', ['sup', '1'], 'H, ', ['sup', '13'], 'C)'], 'NMR (^{1}H, ^{13}C)'],
      [['δ(', ['sup', '1'], 'H)'], 'δ(^{1}H)'],
      [[['sup', '13'], 'C-labeled'], '^{13}C-labeled'],
      [[['sup', '15'], 'N-enriched'], '^{15}N-enriched'],
      [[['sup', '13'], 'C-DEPT'], '^{13}C-DEPT'],
      [[['sup', '1'], 'H-decoupled'], '^{1}H-decoupled'],
      [['R', ['sup', '1'], 'HC=CH', ['sub', '2']], 'R^{1}HC=CH_{2}'],
      [['Researcher', ['sup', '15'], 'NYU'], 'Researcher^{15}NYU'],
      [['Ratio', ['sup', '1'], 'HOMO'], 'Ratio^{1}HOMO'],
      [['[', ['sup', '13'], 'C]glucose'], '[^{13}C]glucose'],
      [['[1-', ['sup', '13'], 'C]glucose'], '[1-^{13}C]glucose'],
      [['[', ['sup', '2'], 'H', ['sub', '6'], ']DMSO'], '[^{2}H_{6}]DMSO'],
      [['Spectra of ', ['sup', '13'], 'C at 126 MHz'], 'Spectra of ^{13}C at 126 MHz'],
      [['IR 1710 cm', ['sup', '−1']], 'IR 1710 cm^{−1}'],
    ];
    for (const [pieces, markup] of cases) expect(shown(pieces)).toEqual([markup]);
  });

  it('does not make labels of names and prose in a formula line', () => {
    for (const name of ['[¹³C]glucose', '[1-¹³C]glucose', '³HPLC', 'Researcher¹⁵NYU'])
      expect(parseHrms(`HRMS (ESI) m/z: [M+H]+ calcd for ${name} 181.07`)[2]).toBe('');
    // a mass number that is no isotope of the element is not a label (no carbon-5 in the isotope table); 12C is one
    expect(parseHrms('HRMS m/z: [M+H]+ calcd for C5H5⁵C 81.0')[2]).toBe('');
    expect(parseHrms('HRMS m/z: [M+H]+ calcd for C5H5¹²C 81.0')[2]).toBe('C5H5[12C]');
  });

  it('still reads NMR headings written with no space after the nucleus', () => {
    const para = newPara(parseMarkup('**Example Compound (2a).** Oil (5 mg, 50%). ^{1}HNMR (400 MHz, CDCl_{3}) δ 7.10 (s, 1H). ^{13}CNMR (101 MHz, CDCl_{3}) δ 128.5.')[0].runs);
    const c = analyse([para]).compounds[0];
    expect((c.values.nmr as { nucleus: string }[]).map((x) => x.nucleus)).toEqual(['1H', '13C']);
  });

  it('still sees a footnote that starts with a superscript', () => {
    // (the footnote and affiliation checks look at the first run's look and at the text's length: neither changes)
    const p = read([['sup', '1'], 'Reaction run at 25 °C'])[0];
    expect(p.runs[0]).toMatchObject({ text: '1', valign: 'super' });
    expect(paraText(p)).toBe('1Reaction run at 25 °C');
    expect(paraText(p).length).toBe('1Reaction run at 25 °C'.length);
  });

  it('reads a label in a table cell as a mass number kept for matching', () => {
    const xml = '<w:tbl><w:tr><w:tc><w:p><w:r><w:t>C</w:t></w:r><w:r><w:rPr><w:vertAlign w:val="superscript"/></w:rPr><w:t>13</w:t></w:r><w:r><w:t>CH4O2</w:t></w:r></w:p></w:tc></w:tr></w:tbl>';
    const bytes = zipSync({
      '[Content_Types].xml': u8('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/></Types>'),
      '_rels/.rels': u8(`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}officeDocument" Target="word/document.xml"/></Relationships>`),
      'word/document.xml': u8(`<?xml version="1.0"?><w:document ${W}><w:body>${xml}<w:sectPr/></w:body></w:document>`),
    });
    const p = readSiDocx('t.docx', bytes).paras[0];
    expect(p.table).toBe(true);
    expect(paraMarkup(p)).toBe('C^{13}CH4O2');
  });

  it('reads deuterium the way it is written', () => {
    // the writer prints deuterated solvents as CD3OD with a subscript 3, and the label [2H] with a superscript 2
    expect(shown(['CD', ['sub', '3'], 'OD'])).toEqual(['CD_{3}OD']);
    expect(ionFormula('C6H5[2H]', ' 80.1')).toBe('C6H5[2H]');
  });

  it('matches twenty thousand superscript runs in linear time', () => {
    // (built as runs: reading that many runs out of a Word file is slow in itself, whatever is done with them)
    const runs = [];
    for (let i = 0; i < 20000; i++) runs.push(R('13', false, false, 'super'), R(i % 2 ? 'C ' : 'x'));
    const t0 = Date.now();
    const text = paraText(newPara(runs));
    parseHrms(text);
    expect(text.length).toBeGreaterThan(40000);
    expect(text.slice(0, 7)).toBe('13x¹³C ');
    expect(Date.now() - t0).toBeLessThan(2000);
  });
});
