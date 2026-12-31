// @vitest-environment jsdom
//
// Faults a sweep of the readers found (coordinators #2568): solvents of Gaussian and ORCA jobs, DEPT lists, IDs and
// types in a spectrum's title, an ee beside a dr, yields in a sentence, pictures of a Word file, a zip's own folder and references with no DOI.
import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { strToU8, zipSync } from 'fflate';
import { gaussianTheory, orcaTheory } from '../src/chem/qm-output';
import { estimatePka } from '../src/chem/pka';
import { parsePeakLists } from '../src/chem/nmr/check';
import { readPeaks } from '../src/si/nmr';
import { eeValue } from '../src/si/ms-check';
import { findId, pdfSpectra, typeFromText } from '../src/si/si-import-spectra';
import { newCompound, newPlan } from '../src/si/si-import';
import type { PdfPages } from '../src/si/si-import-pdf';
import { readSiDocx } from '../src/si/si-import-read';
import { twoD } from '../src/si/spectrum-2d';
import { nucleusLabel } from '../src/si/fields';
import { fillSentence } from '../src/si/procedures';
import { checkAgainstSi, type SiView } from '../src/si/manuscript';
import { DocBuilder } from '../src/io/doc-build';
import { unpackToMemory } from '../src/si/unpack-memory';
import { fixture } from './si-merge-fixture';
import { Person } from './si-merge-helpers';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);

describe('The level of theory of a Gaussian or ORCA job', () => {
  it('has the whole name of a Gaussian solvent with a comma', () => {
    // (Source: Gaussian's own names, https://gaussian.com/scrf/, Solvents)
    for (const [name, shown] of [['n,n-DiMethylFormamide', 'DMF'], ['1,4-Dioxane', 'dioxane'], ['n,n-DiMethylAcetamide', 'n,n-dimethylacetamide'], ['1,1,1-TriChloroEthane', '1,1,1-trichloroethane'], ['TetraHydroFuran', 'THF']])
      for (const scrf of [`scrf=(smd,solvent=${name})`, `scrf=(solvent=${name},smd)`]) expect(gaussianTheory(`#p opt b3lyp/6-31g(d) ${scrf}`), scrf).toBe(`B3LYP/6-31G(d), SMD(${shown})`);
  });
  it('leaves out a solvent that ORCA was told in a comment only', () => {
    // (Source: ORCA 6.1 manual, input structure: # starts a comment)
    expect(orcaTheory(['! B3LYP def2-SVP', '%cpcm', '# smd true', '# SMDsolvent "water"', 'end'])).not.toContain('SMD');
    expect(orcaTheory(['! B3LYP def2-SVP', '%cpcm', 'smd true', 'SMDsolvent "water"', 'end'])).toContain('SMD(water)');
  });
});

describe('The pKa estimate of a hydrazide', () => {
  const groups = (smiles: string): string[] => { const m = RDKit.get_mol(smiles); try { return estimatePka(m.get_json()).map((s) => s.group); } finally { m.delete(); } };
  it('gives a sulfonyl hydrazide no hydrazine N, as an acyl one', () => {
    // (no source needed: the N beside the S=O has none of hydrazine's basicity, as beside a C=O; methylhydrazine has it)
    expect(groups('Cc1ccc(cc1)S(=O)(=O)NN')).not.toContain('hydrazine N');
    expect(groups('CNN')).toContain('hydrazine N');
  });
  it('names a phosphinic acid', () => {
    expect(groups('CP(=O)(O)C')).toContain('phosphinic acid');
    expect(groups('CP(=O)(O)O')).toContain('phosphonic acid');
  });
});

describe('A DEPT list', () => {
  const lists = (t: string) => parsePeakLists(t).map((l) => [l.nuc, l.peaks.length]);
  it('is not read as a 13C list, nor added to the one before it', () => {
    for (const d of ['13C DEPT-135 NMR', '13C{1H} DEPT-135 NMR', 'DEPT-90 NMR', 'DEPT-135', 'DEPT-135 13C NMR', '13C NMR DEPT-135']) {
      expect(lists(`${d} (101 MHz, CDCl3) δ 128.4, 126.1, 21.0`), d).toEqual([]);
      expect(lists(`13C NMR (101 MHz, CDCl3) δ 170.5, 128.4, 21.0. ${d} (101 MHz, CDCl3) δC 128.4, 21.0`), d).toEqual([['13C', 3]]);
    }
    // (a DEPT that a heading or a sentence only names ends no list, and starts none)
    for (const t of ['13C NMR (101 MHz, CDCl3, DEPT) δ 170.5, 21.0', '13C NMR and DEPT NMR (101 MHz, CDCl3) δ 170.5, 21.0', '13C NMR (101 MHz, CDCl3), multiplicities from DEPT NMR, δ 170.5, 21.0'])
      expect(lists(t), t).toEqual([['13C', 2]]);
    for (const t of ['δC 170.5, 21.0 (assigned by DEPT-135 NMR); δH 7.26 (s, 1H), 2.10 (s, 3H)', 'Assignments by COSY and DEPT-135 NMR. δC 170.5, 21.0; δH 7.26 (s, 1H), 2.10 (s, 3H)'])
      expect(lists(t), t).toEqual([['13C', 2], ['1H', 2]]);
    // (a DEPTQ shows every carbon, and a heading can go on over a line's end)
    for (const t of ['13C DEPTQ NMR (101 MHz, CDCl3) δ 170.5, 21.0', '13C NMR and\nDEPT NMR (101 MHz, CDCl3) δ 170.5, 21.0']) expect(lists(t), t).toEqual([['13C', 2]]);
    for (const d of ['DEPTQ', 'DEPTQ NMR', '13C DEPTQ NMR', '13C{1H} DEPTQ-NMR', 'DEPTQ-135 13C NMR'])
      expect(lists(`1H NMR (400 MHz, CDCl3) δ 7.26 (s, 1H), 2.10 (s, 3H). ${d} (101 MHz, CDCl3) δ 170.5, 128.4, 21.0`), d).toEqual([['1H', 2], ['13C', 3]]);
    expect(lists('DEPT-135 NMR (101 MHz, CDCl3) δ 21.0. δH (400 MHz, CDCl3) 7.26 (s, 1H), 2.10 (s, 3H)')).toEqual([['1H', 2]]);
  });
});

describe('A 13C list typed with no heading', () => {
  it('has no shift that a carbon can’t have', () => {
    const shifts = (t: string, nucleus: string) => readPeaks(t, nucleus).peaks.map((p) => p.shift);
    expect(shifts('170.5, 128.4, 1234, 21.0', '13C')).toEqual(shifts('13C NMR (101 MHz, CDCl3) δ 170.5, 128.4, 1234, 21.0', '13C'));
  });
});

describe('The title of a spectrum', () => {
  it('names the compound, not the digits of a nucleus or a frequency', () => {
    const ids = ['1', '2', '5', '2a', '9a', '11'];
    for (const [title, id] of [['13C NMR of 2a', '2a'], ['(500MHz) 1H NMR of 2a', '2a'], ['119Sn NMR of 2a', '2a'], ['9a13C NMR', '9a'], ['2a35Cl NMR', '2a'], ['2a400MHz', '2a'], ['213C NMR', '2'], ['1 — 13C NMR', '1']]) expect(findId(title, ids), title).toBe(id);
  });
  it('says its type in small letters too', () => {
    expect(['cosy of 2a', 'ir spectrum of 2a', '2d COSY', '2d NMR'].map(typeFromText)).toEqual(['2D NMR', 'IR', '2D NMR', '']);
  });
  it('is a 1-D experiment of any nucleus where it says 1D', () => {
    expect(['1D 19F NOESY', '1D 1H NOESY', '19F NOESY', '11d_NOESY'].map(twoD)).toEqual([false, false, true, true]);
    expect(['2D-NOESY', '2D', '2H', '13C'].map(nucleusLabel)).toEqual(['2D-NOESY', '2D', '²H', '¹³C']);
  });
});

describe('A page of a PDF that does not start at 0', () => {
  it('has its spectrum cut out to its own right edge', async () => {
    const span = (text: string, x0: number, x1: number, y: number) => ({ text, x0, x1, y0: y - 10, y1: y + 2, base: y, size: 10, bold: false, italic: false, font: '' });
    const cuts: number[][] = [];
    const pdf = { spans: async () => [span('2a 1H NMR (500 MHz, CDCl3)', 700, 900, 40), span('8 7 6 5 4 3 2 1 0', 650, 1150, 770)], size: async () => [600, 800, 612], cut: async (_n: number, box: number[]) => { cuts.push(box); return { data: new Uint8Array([1]), ext: '.png' }; } } as unknown as PdfPages;
    await pdfSpectra(pdf, { ...newPlan(), compounds: [newCompound('2a', '')] }, [1]);
    // (its whole width, from its left edge: trimmed to the ink when it is cut)
    expect(cuts.map((b) => [b[0], b[2]])).toEqual([[612, 1212]]);
  });
});

describe('An ee beside a dr', () => {
  it('is not worked out from the dr', () => {
    expect(['94 (dr 10:1)', '94, 10:1 dr', '95 (d.r. = 10:1)', '97:3 (dr 10:1)', '10:1 dr'].map(eeValue)).toEqual([['', 94, false], ['', 94, false], ['', 95, false], ['', 94, true], null]);
    for (const t of ['94 (dr ca. 10:1)', '94 (dr of 10:1)', '94 (dr (anti/syn) 10:1)', '10:1:1 dr, 94', '94 (dr = 10:1, crude 8:1)']) expect(eeValue(t), t).toEqual(['', 94, false]);
    for (const t of ['97:3 dr = 10:1', '97:3 dr >20:1', '97:3 dr = >20:1', '97:3 dr ≥ 20:1', '97:3 (dr = 10:1)', '97/3 (dr 10:1)']) expect(eeValue(t), t).toEqual(['', 94, true]);
    expect(eeValue('rac (dr 1:1)')).toEqual(['', 0, false]);
  });
});

describe('The yields of a sentence', () => {
  const noted = (said: string, si: string): string[] => {
    const b = new DocBuilder(); b.text('The reaction gave ', {}); b.text('2a', { bold: true }); b.text(said, {}); b.endPara({});
    const view = { title: 'T', targets: [{ key: 'k2a', kind: 'compound', label: '2a', caption: '' }], pages: new Map(), data: new Map([['k2a', { yield: si }]]) } as unknown as SiView;
    return checkAgainstSi(b.finish({}), view).filter((f) => f.what === 'yield').map((f) => f.manuscript);
  };
  it('are the isolated one where an NMR yield is given first', () => {
    for (const t of [' in 95% NMR yield, 85% isolated yield.', ' in 95% NMR yield and, after a column on silica gel, in 85% isolated yield.', ' in 95% ¹H NMR yield and was isolated in 85% yield.', ' in 95% 1H NMR yield; isolated yield 85%.', ' in 85% yield after HPLC, with 10% isolated starting material.', ' in 85% yield and HPLC showed 99% purity; the 70% isolated figure is for the gram scale.']) expect([noted(t, '85'), noted(t, '80')], t).toEqual([[], ['85%']]);
    // (an isolated yield with HPLC beside it, and a byproduct's yield)
    for (const t of [' in 85% yield (HPLC purity 99%).', ' and it was isolated in 85% yield by HPLC.']) expect(noted(t, '85'), t).toEqual([]);
    expect(noted(' in 85% yield (HPLC purity 99%).', '80')).toEqual(['85%']);
    expect(noted(' in 95% NMR yield with 10% isolated 3a.', '85')).toEqual([]);
    expect([noted(' in 95% NMR yield.', '85'), noted(' in 95% yield.', '85')]).toEqual([[], ['95%']]);
  });
});

describe('A picture of a Word file', () => {
  const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main', R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const word = (body: string, target: string) => zipSync({
    '[Content_Types].xml': strToU8('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'),
    '_rels/.rels': strToU8(`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${R}/officeDocument" Target="word/document.xml"/></Relationships>`),
    'word/_rels/document.xml.rels': strToU8(`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId5" Type="${R}/image" Target="${target}"/></Relationships>`),
    'word/document.xml': strToU8(`<?xml version="1.0"?><w:document xmlns:w="${W}" xmlns:r="${R}" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"><w:body><w:p>${body}</w:p><w:sectPr/></w:body></w:document>`),
    'word/media/image1.png': new Uint8Array([1, 2, 3]),
  });
  const pictures = (body: string, target = 'media/image1.png') => readSiDocx('a.docx', word(body, target)).paras.flatMap((p) => p.objects).length;
  const vml = '<w:pict><v:shape style="width:72pt"><v:imagedata r:id="rId5"/></v:shape></w:pict>', drawing = '<w:drawing><a:blip r:embed="rId5"/></w:drawing>';
  it('is found however its place in the file is written', () => {
    for (const target of ['media/image1.png', './media/image1.png', '../word/media/image1.png', 'media\\image1.png', '/word/media/image1.png', 'word/media/image1.png', 'word\\media\\image1.png', './word/media/image1.png']) expect(pictures(`<w:r>${drawing}</w:r>`, target), target).toBe(1);
    expect(pictures(`<w:r>${drawing}</w:r>`, '../constructor')).toBe(0);
  });
  it('is found where only the copy for older programs has one, and once where both have it', () => {
    const both = (choice: string) => `<w:r><mc:AlternateContent><mc:Choice Requires="wps">${choice}</mc:Choice><mc:Fallback>${vml}</mc:Fallback></mc:AlternateContent></w:r>`;
    expect([pictures(both('<w:drawing/>')), pictures(both(drawing))]).toEqual([1, 1]);
  });
});

describe('Small faults of an SI project', () => {
  it('a zip whose folder is written with capitals for some files keeps them all', () => {
    const zip = zipSync({ 'Example/project.json': strToU8('{}'), 'example/notes.txt': strToU8('a') });
    expect([...unpackToMemory(zip, 'p.chemsi').files.keys()].sort()).toEqual(['notes.txt', 'project.json']);
  });
  it('a file named __proto__ in the project folder is refused, as at the top of the zip', () => {
    const zip = zipSync({ 'Example/project.json': strToU8('{}'), ['Example/__proto__']: strToU8('a') });
    expect(() => unpackToMemory(zip, 'p.chemsi')).toThrow('__proto__');
  });
  it('references with only "doi:" typed are not taken for one', () => {
    const add = (id: string, title: string) => (p: Person) => p.json('references.json', (o) => { o.push({ id, type: 'article', title, doi: 'doi:' }); }).save();
    const s = new Person('s', fixture()); s.save();
    const a = new Person('a', s.files).get(s), b = new Person('b', s.files).get(s);
    add('r-aaaaaaaa', 'One')(a); add('r-bbbbbbbb', 'Two')(b);
    expect([...s.get(a, b).h.state.aliases]).toEqual([]);
  });
  it('a procedure with {constructor} in it says that it has no value', () => {
    const problems: string[] = [];
    expect(fillSentence('Used {constructor}.', {}, {}, problems).map((r) => r.text).join('')).toBe('Used [constructor].');
    expect(problems).toEqual(['no value for {constructor}']);
  });
});
