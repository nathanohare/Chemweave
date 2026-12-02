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
import { readSiDocx, paraText, paraMarkup } from '../src/si/si-import-read';
import { formulaRuns } from '../src/si/format';
import { analyse } from '../src/si/si-import';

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
const readText = (...paras: Piece[][]): string[] => readSiDocx('t.docx', wordOf(...paras)).paras.map(paraText);

describe('An SI Word document keeps isotope labels when imported again (coordinators #456)', () => {
  it('reads a 13C-labelled formula written by the SI writer back with its label', async () => {
    const p = await SiProject.open(folder());
    const c = p.compounds.find((x) => x.id === 'c-26c39a99')!;
    // 1-13C acetic acid, CH3-13COOH, as its M formula (the writer prints the ion's formula)
    (c.data.values as Record<string, unknown>).hrms = { ionization: 'ESI', adduct: '[M+Na]+', found: '84.0140', species: '', formula: 'C[13C]H4O2' };
    const got = await compileSi(p, host);
    const bytes = await writeDocx({ ...got.doc, drawingStyle: { ...ACS_1996 } }, deps, 'SI');
    const read = readSiDocx('SI.docx', bytes);
    const line = read.paras.map(paraText).find((t) => t.includes('calcd for C')) ?? '';
    expect(line).toContain('calcd for C[13C]H4NaO2');
    expect(line).not.toContain('C13CH4NaO2');
    // and the import takes the formula, label included
    const hrms = analyse(read.paras).compounds.map((x) => x.values.hrms as Record<string, string> | undefined).find((h) => h?.formula);
    expect(hrms?.formula).toBe('C[13C]H4O2');
  });

  it('reads the writer’s own runs for a labeled formula as [13C]', () => {
    const runs = formulaRuns('C[13C]H4O2');
    const piece = (r: (typeof runs)[number]): Piece => (r.valign === 'super' ? ['sup', r.text] : r.valign === 'sub' ? ['sub', r.text] : r.text);
    expect(readText(['calcd for ', ...runs.map(piece)])).toEqual(['calcd for C[13C]H4O2']);
    expect(paraMarkup(readSiDocx('t.docx', wordOf(['C', ['sup', '13'], 'CH', ['sub', '4'], 'O', ['sub', '2']])).paras[0])).toBe('C[13C]H_{4}O_{2}');
  });

  it('keeps a charge superscript after a formula as a charge', () => {
    expect(readText(['C', ['sub', '2'], 'H', ['sub', '3'], 'O', ['sub', '2'], ['sup', '−']])).toEqual(['C2H3O2−']);
    expect(readText(['Fe', ['sup', '2+'], ' and Ca', ['sup', '2+']])).toEqual(['Fe2+ and Ca2+']);
    expect(readText(['[M]', ['sup', '2'], ['sup', '+']])).toEqual(['[M]2+']);
  });

  it('keeps a footnote marker before a word as a marker', () => {
    expect(readText([['sup', '1'], 'Reaction run at 25 °C'])).toEqual(['1Reaction run at 25 °C']);
    expect(readText([['sup', '2'], 'Cats and ', ['sup', '3'], 'Cobalt'])).toEqual(['2Cats and 3Cobalt']);
    expect(readText(['yield', ['sup', '1'], ' B'])).toEqual(['yield1 B']);
  });

  it('keeps units, exponents and NMR nuclei as they are', () => {
    expect(readText(['IR 1710 cm', ['sup', '−1']])).toEqual(['IR 1710 cm−1']);
    expect(readText(['2.5 × 10', ['sup', '3'], 'C'])).toEqual(['2.5 × 103C']);
    expect(readText([['sup', '1'], 'H NMR (400 MHz, CDCl3)'])).toEqual(['1H NMR (400 MHz, CDCl3)']);
    expect(readText(['Spectra of ', ['sup', '13'], 'C at 126 MHz and ', ['sup', '1'], 'H at 500 MHz'])).toEqual(['Spectra of 13C at 126 MHz and 1H at 500 MHz']);
    expect(readText([['sup', '13'], 'C{', ['sup', '1'], 'H} NMR'])).toEqual(['13C{1H} NMR']);
  });

  it('reads deuterium the way it is written', () => {
    // the writer prints deuterated solvents as CD3OD with a subscript 3, and a label [2H] with a superscript 2
    expect(readText(['CD', ['sub', '3'], 'OD'])).toEqual(['CD3OD']);
    expect(readText(['C', ['sup', '2'], 'HH', ['sub', '3'], 'OH'])).toEqual(['C[2H]H3OH']);
  });

  it('reads a label in a table cell the same way', () => {
    const xml = '<w:tbl><w:tr><w:tc><w:p><w:r><w:t>C</w:t></w:r><w:r><w:rPr><w:vertAlign w:val="superscript"/></w:rPr><w:t>13</w:t></w:r><w:r><w:t>CH4O2</w:t></w:r></w:p></w:tc></w:tr></w:tbl>';
    const bytes = zipSync({
      '[Content_Types].xml': u8('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/></Types>'),
      '_rels/.rels': u8(`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}officeDocument" Target="word/document.xml"/></Relationships>`),
      'word/document.xml': u8(`<?xml version="1.0"?><w:document ${W}><w:body>${xml}<w:sectPr/></w:body></w:document>`),
    });
    const p = readSiDocx('t.docx', bytes).paras;
    expect(p.map(paraText)).toEqual(['C[13C]H4O2']);
    expect(p[0].table).toBe(true);
  });
});
