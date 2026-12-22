// @vitest-environment jsdom
// SI builder fixes: HRMS tables with intensities before the m/z columns, a damaged front.json,
// MGF fragment peaks, mixtures that are no salts, enantiomers next to a spectrum, every drawing of
// a compound in the Manuscript Check, and citations in a compound's own texts.

import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { headerColumns, parseReportText, readJcamp, readMgf } from '../src/si/ms-reports';
import { applyPlan } from '../src/si/si-import-apply';
import { MemoryFolder } from '../src/si/folder';
import { SiProject, SiProjectError } from '../src/si/project';
import { molFacts } from '../src/si/chem';
import { checkManuscript, compareStructures, PROBLEM } from '../src/si/ms-check';
import type { Source } from '../src/si/ms-read';
import * as I from '../src/si/si-import';
import * as S from '../src/si/si-import-spectra';
import type { DocObject } from '../src/si/si-import-read';
import { cdxmlToCdx } from '../src/io/cdx';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 60000);
const facts = async (ms: string[]) => ms.map((m) => molFacts(RDKit, m));
const molOf = (smiles: string): string => { const m = RDKit.get_mol(smiles); try { return m.get_molblock(); } finally { m.delete(); } };

/** The SI example project (tests/fixtures/si-example) in memory. */
function example(): MemoryFolder {
  const root = join(__dirname, 'fixtures', 'si-example');
  const f = new MemoryFolder('si-example');
  const walk = (d: string): void => {
    for (const name of readdirSync(d)) {
      const p = join(d, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (name !== 'README.md') f.files.set(relative(root, p).split('\\').join('/'), new Uint8Array(readFileSync(p)));
    }
  };
  walk(root);
  return f;
}

// [M+H]+ of C12H15NO3, C12H16NO3+: 12 × 12.000000 + 16 × 1.00782503 + 14.0030740 + 3 × 15.9949146
// − 0.00054858 (electron) = 222.1125 (NIST, Atomic Weights and Isotopic Compositions; CODATA 2018
// electron mass). The measured values, intensities, areas and scores are made up.
describe('HRMS tables', () => {
  const read = (text: string) => { const d = parseReportText(text); return { calc: d.calculated, meas: [...d.measured], mz: d.mz }; };
  it('reads the m/z columns of a table that has an intensity column before them', () => {
    const d = parseReportText('Rel. Intensity   Calc. m/z   Meas. m/z   Error (ppm)\n1234.567   222.1125   222.1129   1.8');
    expect(d.calculated).toEqual([222.1125]);
    expect([...d.measured]).toEqual([222.1129]);
    expect(d.mz).not.toContain(1234.567);
  });
  it('takes each m/z by its column, whatever other columns are before, between or after them', () => {
    const want = { calc: [222.1125], meas: [222.1129], mz: [222.1129] };
    expect(read('Intensity  Calc. m/z  Meas. m/z  Area\n85.2 222.1125 222.1129 1234.567')).toEqual(want);
    expect(read('Calc. m/z  Meas. m/z  Score  Error (ppm)\n222.1125  222.1129  1234.567  1.8')).toEqual(want);
    expect(read('Intensity (counts)  Calc. m/z  Meas. m/z\n1234.567  222.1125  222.1129')).toEqual(want);
    expect(read('Rel. %  Calc. m/z  Meas. m/z\n1234.567  222.1125  222.1129')).toEqual(want);
    expect(read('Signal\tCalc. m/z\tMeas. m/z\n1234.567\t222.1125\t222.1129')).toEqual(want);
    expect(read('Calc. m/z  Intensity  Meas. m/z\n222.1125  1234.567  222.1129')).toEqual(want);
  });
  it('takes each m/z by its column under a header with single spaces, as pasted from a PDF', () => {
    const want = { calc: [234.1234], meas: [234.123], mz: [234.123] };
    expect(read('Intensity Calcd m/z Found m/z\n1234.567 234.1234 234.1230')).toEqual(want);
    expect(read('Calcd m/z Found m/z Rel. Intensity (%)\n234.1234 234.1230 1234.567')).toEqual(want);
    // (a row that doesn't fit the header is read as before)
    expect(read('Intensity Calcd m/z Found m/z\n234.1234 234.1230').calc).toEqual([234.1234]);
  });
  it('reads "m/z (found)" and "m/z (calc)" as one column each', () => {
    expect(headerColumns('m/z (found)\tm/z (calc)\tIntensity')).toEqual(['meas', 'calc']);
    expect(read('m/z (found)\tm/z (calc)\tIntensity\n234.1230\t234.1234\t1234.567')).toEqual({ calc: [234.1234], meas: [234.123], mz: [234.123] });
  });
  it('takes nothing from a row whose m/z cells are empty', () => {
    expect(read('Intensity  Calc. m/z  Meas. m/z\n1234.567  -  -').mz).toEqual([]);
  });
  it('reads free text after a table as text, not by the table\'s columns', () => {
    const d = read('Intensity  Calc. m/z  Meas. m/z\n1234.567  222.1125  222.1129\nA\nB\nC\nD\nPeak 222.1131 seen');
    expect(d.calc).toEqual([222.1125]);
    expect(d.mz).toContain(222.1131);
  });
  it('reads the rows under an axis title as before', () => {
    expect(read('Counts vs. Mass-to-Charge (m/z)\n222.1129  1000\n244.0948  250').meas).toEqual([222.1129, 244.0948]);
  });
});

describe('General Information figures', () => {
  it('refuses to add a figure over a front.json that could not be read, and leaves it as it was', async () => {
    const f = example();
    const p = await SiProject.open(f);
    const damaged = new TextEncoder().encode('{"figures": {"f-1": {"file": "images/a.png"');
    f.files.set('front/front.json', damaged);
    const before = [...f.files.keys()];
    await expect(p.addTextFigure('general', new Uint8Array([1, 2, 3]), 'png')).rejects.toThrow(SiProjectError);
    await expect(p.setFigureEntry('general', 'f-1', { file: 'images/b.png' })).rejects.toThrow(/front\.json/);
    expect(f.files.get('front/front.json')).toEqual(damaged);
    expect([...f.files.keys()]).toEqual(before);   // (no picture stored either)
    // (with no front.json yet, the figure is added)
    f.files.delete('front/front.json');
    const id = await p.addTextFigure('general', new Uint8Array([1, 2, 3]), 'png');
    expect(Object.keys(await p.ownerFigures('general'))).toEqual([id]);
  });
  it('refuses a front.json whose figures are no list of figures, and Import SI before it writes anything', async () => {
    const f = example();
    const p = await SiProject.open(f);
    const odd = new TextEncoder().encode('{"figures": ["images/a.png"]}');
    f.files.set('front/front.json', odd);
    await expect(p.addTextFigure('general', new Uint8Array([1]), 'png')).rejects.toThrow(/front\.json/);
    expect(f.files.get('front/front.json')).toEqual(odd);
    const before = new Map([...f.files].map(([k, v]) => [k, [...v].join(',')]));
    const figures = new Map([['a', { keep: true, kind: 'picture', data: new Uint8Array([1]), label: 'Figure 1' }]]);
    const plan = { sections: [{ key: 'x1', kind: 'general', name: 'General Information', parent: '', text: '!figure{a} The setup.', figures, keep: true }], gps: [], compounds: [], references: [], spectra: [] } as unknown as I.ImportPlan;
    await expect(applyPlan(p, plan, 'si.docx')).rejects.toThrow(/front\.json/);
    expect(new Map([...f.files].map(([k, v]) => [k, [...v].join(',')]))).toEqual(before);
  });
  it('imports an SI over a damaged front.json when it adds no General Information figure', async () => {
    const f = example();
    const p = await SiProject.open(f);
    f.files.set('front/front.json', new TextEncoder().encode('{"figures": '));
    // (a figure left out of the import, and one with no picture: neither is stored)
    const figures = new Map([['a', { keep: false, kind: 'picture', data: new Uint8Array([1]), label: 'Figure 1' }], ['b', { keep: true, kind: 'picture', data: null, label: 'Figure 2' }]]);
    const plan = { sections: [{ key: 'x1', kind: 'general', name: 'General Information', parent: '', text: '!figure{a} The setup.\n!figure{b} The flask.', figures, compounds: [], gps: [], keep: true }], gps: [], compounds: [], references: [], spectra: [] } as unknown as I.ImportPlan;
    await expect(applyPlan(p, plan, 'si.docx')).resolves.toBeTruthy();
  });
  it('does not send an edited copy to the Trash while front.json can\'t be read', async () => {
    const f = example();
    const p = await SiProject.open(f);
    f.files.set('front/images/photo (edited).png', new Uint8Array([9]));
    f.files.set('front/front.json', new TextEncoder().encode('{"figures": '));
    await p.removeEditedCopy('general', 'f-1', 'images/photo (edited).png', 'images/photo.png');
    expect(f.files.has('front/images/photo (edited).png')).toBe(true);
  });
});

// The peak positions of these blocks are made up: only which of them are read is checked.
describe('MGF files', () => {
  it('reads the precursor of an MS/MS block, not its fragment peaks', () => {
    const d = readMgf('BEGIN IONS\nTITLE=MS2 of 222\nPEPMASS=222.1125 5000\nCHARGE=1+\n177.0546 100\n105.0335 40\nEND IONS\n');
    expect(d.mz).toEqual([222.1125]);
    expect(readMgf('BEGIN IONS\nMSLEVEL=2\nPEPMASS=222.1125\n177.0546 100\n244.0944 40\nEND IONS\n').mz).toEqual([222.1125]);
  });
  it('still reads the peaks of a full scan (MSLEVEL=1, no precursor, or adducts above the precursor)', () => {
    expect(readMgf('BEGIN IONS\nMSLEVEL=1\n222.1129 1000\n223.1160 130\nEND IONS\n').mz).toContain(222.1129);
    expect(readMgf('BEGIN IONS\n222.1129 1000\n223.1160 130\nEND IONS\n').mz).toContain(222.1129);
  });
  it('reads a doubly charged precursor\'s fragments above its m/z as fragments', () => {
    // ([M+2H]2+ at 500.2000 is [M+H]+ at 2 × 500.2000 − 1.007276 = 999.3927: a fragment at 700.3000 lies below it)
    expect(readMgf('BEGIN IONS\nPEPMASS=500.2000\nCHARGE=2+\n700.3000 100\n300.1000 50\nEND IONS\n').mz).toEqual([500.2]);
  });
});

describe('JCAMP-DX MS/MS spectra', () => {
  it('reads the precursor of an MS/MS spectrum, not its fragment peaks', () => {
    const text = '##TITLE=made-up MS/MS\n##JCAMP-DX=5.01\n##DATA TYPE=MASS SPECTRUM\n##.MS LEVEL=2\n##PRECURSOR M/Z=222.1125\n##PEAK TABLE=(XY..XY)\n177.0546,100 105.0335,40\n##END=\n';
    expect(readJcamp(text).mz).toEqual([222.1125]);
  });
  it('reads each block with its own labels', () => {
    const text = '##TITLE=made-up MS/MS\n##JCAMP-DX=5.01\n##.MS LEVEL=2\n##PRECURSOR M/Z=222.1125\n##PEAK TABLE=(XY..XY)\n177.0546,100\n##END=\n' +
      '##JCAMP-DX=5.01\n##PEAK TABLE=(XY..XY)\n222.1129,1000 244.0948,200\n##END=\n';
    expect(readJcamp(text).mz).toEqual(expect.arrayContaining([222.1129, 244.0948, 222.1125]));
  });
});

// A salt is "a chemical compound consisting of an assembly of cations and anions"; an acid
// addition salt is often drawn with the acid as a neutral piece (HCl, acetic, oxalic, citric acid…).
// A solvate holds solvent molecules, and a hydrate water, in its crystal (IUPAC Compendium of
// Chemical Terminology, the Gold Book: "salt", "solvate", "hydrate"). Aniline with cyclohexene
// beside it is neither: a mixture with a second compound.
describe('Manuscript Check: salts', () => {
  const status = async (ms: string, si: string) => (await compareStructures(facts, ms, molOf(si)))[0];
  it('calls a mixture with a neutral second compound different, not an agreeing salt', async () => {
    expect(await status('Nc1ccccc1', 'Nc1ccccc1.C1=CCCCC1')).toBe('different');
    expect(await status('Nc1ccccc1.C1=CCCCC1', 'Nc1ccccc1')).toBe('different');
    // real salts still agree once the counter-ion is left out
    expect(await status('Nc1ccccc1', 'Nc1ccccc1.Cl')).toBe('salt');
    expect(await status('C[N+](C)(C)Cc1ccccc1', 'C[N+](C)(C)Cc1ccccc1.[Br-]')).toBe('salt');
  });
  it('agrees for salts of any Brønsted acid, and for hydrates and solvates, saying when only the solvent differs', async () => {
    const acids = ['CC(=O)O', 'O=C(O)C(=O)O', 'I', 'O=C(O)/C=C/C(=O)O', 'O=C(O)C(O)C(O)C(=O)O', 'O=C(O)CC(O)(CC(=O)O)C(=O)O', 'O=CO', 'O=[N+]([O-])O', 'O=P(O)(O)O'];
    for (const acid of acids) expect([acid, await status('Nc1ccccc1', `Nc1ccccc1.${acid}`)]).toEqual([acid, 'salt']);
    expect(await status('Nc1ccccc1.Cl', 'Nc1ccccc1.Cl.O')).toBe('solvent');
    expect(await status('Nc1ccccc1', 'Nc1ccccc1.CCO')).toBe('solvent');
    expect(await status('Nc1ccccc1', 'Nc1ccccc1.Cl.O')).toBe('salt');
  });
  it('finds the compound of a salt whichever piece is drawn first or is largest', async () => {
    // (an organic cation and an organic anion; an ammonium carboxylate drawn as the neutral amine and acid)
    expect(await status('C[n+]1ccccc1', 'O=C([O-])c1ccccc1.C[n+]1ccccc1')).toBe('salt');
    expect(await status('OC(=O)c1ccccc1', 'CCN(CC)CC.OC(=O)c1ccccc1')).toBe('salt');
  });
  it('keeps the stereo diagnosis when one side is a solvate', async () => {
    expect(await status('C[C@H](N)c1ccccc1', 'C[C@@H](N)c1ccccc1.CCO')).toBe('stereo');
  });
});

// (R)- and (S)-1-phenylethanol: InChIKeys share the first (connectivity) block and differ in the
// second (stereo) block (IUPAC InChI Technical Manual, InChIKey).
describe('Import SI: spectra next to a drawing', () => {
  const R = 'C[C@@H](O)c1ccccc1', SS = 'C[C@H](O)c1ccccc1';
  const DRAWING = '<?xml version="1.0"?><CDXML><page id="1"><fragment id="2" BoundingBox="0 0 30 10"><n id="3" p="0 0"/><n id="4" p="30 0"/><b id="5" B="3" E="4"/></fragment></page></CDXML>';
  // an EMF whose only texts are an axis in ppm (a spectrum with no peak labels), as Mnova writes it
  function spectrumEmf(): Uint8Array {
    const u32 = (...v: number[]): number[] => v.flatMap((x) => [x & 255, (x >>> 8) & 255, (x >>> 16) & 255, (x >>> 24) & 255]);
    const f32 = (x: number): number[] => [...new Uint8Array(new Float32Array([x]).buffer)];
    const zeros = (n: number): number[] => new Array(n).fill(0);
    const recs: number[][] = [[...u32(1, 88), ...zeros(32), 32, 69, 77, 70, ...zeros(44)]];
    const face = [...'Arial'].flatMap((c) => [c.charCodeAt(0), 0]);
    const logfont = [...u32(-12, 0, 0, 0, 400), ...zeros(8), ...face, ...zeros(64 - face.length)];
    recs.push([...u32(82, 12 + logfont.length, 1), ...logfont], u32(37, 12, 1));
    ['0', '50', '100', '150', '200', 'ppm'].forEach((text, k) => {
      let raw = [...text].flatMap((c) => [c.charCodeAt(0), 0]);
      raw = [...raw, ...zeros((4 - (raw.length % 4)) % 4)];
      const body = [...zeros(16), ...u32(1), ...f32(1), ...f32(1), ...u32(100 + 60 * k, 900, text.length, 76, 0), ...zeros(16), ...u32(0)];
      recs.push([...u32(84, 8 + body.length + raw.length), ...body, ...raw]);
    });
    recs.push(u32(14, 20, 0, 0, 20));
    return new Uint8Array(recs.flat());
  }
  // (compounds 7, 8… with these structures)
  const cidNextTo = async (drawn: string, ...structures: string[]): Promise<string> => {
    const cs = structures.map((x, k) => { const c = I.newCompound(String(7 + k), String(7 + k)); c.structure = molOf(x); return c; });
    const obj = (o: Partial<DocObject>): DocObject => ({ kind: 'other', prog: '', name: '', picture: null, picture_name: '', group: 1, width_in: null, ...o });
    const plan = { objects: [obj({ kind: 'chemdraw', cdx: cdxmlToCdx(DRAWING) }), obj({ kind: 'mnova', picture: spectrumEmf() })], compounds: cs, own_objects: cs.map(() => []) } as unknown as I.ImportPlan;
    const spectra = await S.wordSpectra(plan, { facts, molfileOf: () => molOf(drawn) });
    expect(spectra.length).toBe(1);
    return spectra[0].cid;
  };
  it('does not give a spectrum to the other enantiomer of the drawing next to it', async () => {
    expect(await cidNextTo(R, R)).toBe('7');
    expect(await cidNextTo(SS, R)).toBe('');
  });
  it('matches a drawing without stereo to its compound with stereo, and the other way round', async () => {
    const FLAT = 'CC(O)c1ccccc1';
    expect(await cidNextTo(FLAT, R)).toBe('7');
    expect(await cidNextTo(R, FLAT)).toBe('7');
  });
  it('prefers the compound with the same stereo to the racemate drawn without it', async () => {
    const FLAT = 'CC(O)c1ccccc1';
    expect(await cidNextTo(R, R, FLAT)).toBe('7');
    expect(await cidNextTo(R, FLAT, R)).toBe('8');
    expect(await cidNextTo(FLAT, FLAT, R)).toBe('7');
    expect(await cidNextTo(SS, FLAT, R)).toBe('7');   // (no compound has (S): the racemate, by its connectivity)
  });
});

describe('Manuscript Check: structures', () => {
  it('compares every drawing of a compound, not only the first three', async () => {
    const expected = JSON.parse(readFileSync(join(__dirname, 'fixtures', 'manuscript', 'expected.json'), 'utf8'));
    const f = new MemoryFolder('Made-up SI');
    for (const [rel, text] of Object.entries(expected.si as Record<string, string>)) f.files.set(rel, new TextEncoder().encode(text));
    const p = await SiProject.open(f);
    const c = p.compounds.find((x) => /butan-1-ol/.test(x.folder))!;
    const label = p.idReport().ids.get(c.id)!;
    // butan-1-ol in three schemes, and butan-1-amine in a fourth
    const records = ['CCCCO', 'CCCCO', 'CCCCO', 'CCCCN'].map((smiles, k) => ({ id: label, smiles, where: `Scheme ${k + 1}`, source: 'cdxml' }));
    const source = { file: 's.cdxml', kind: 'cdxml', records, names: [], mentioned: [], tokens: [], notes: [], error: '', figure_text: true, pages: 0, transient: false } as unknown as Source;
    const r = await checkManuscript(p, [source], { facts, files: 1 });
    const structural = r.findings.filter((x) => x.kind === 'structure');
    expect(structural.length).toBe(4);
    expect(structural.filter((x) => x.status === PROBLEM).map((x) => x.where)).toEqual(['Scheme 4']);
  });
  it('compares a structure once in each place, however its SMILES is written', async () => {
    const expected = JSON.parse(readFileSync(join(__dirname, 'fixtures', 'manuscript', 'expected.json'), 'utf8'));
    const f = new MemoryFolder('Made-up SI');
    for (const [rel, text] of Object.entries(expected.si as Record<string, string>)) f.files.set(rel, new TextEncoder().encode(text));
    const p = await SiProject.open(f);
    const c = p.compounds.find((x) => /butan-1-ol/.test(x.folder))!;
    const label = p.idReport().ids.get(c.id)!;
    const records = ['CCCCO', 'OCCCC', 'C(O)CCC'].map((smiles) => ({ id: label, smiles, where: 'Scheme 1', source: 'cdxml' }));
    const source = { file: 's.cdxml', kind: 'cdxml', records, names: [], mentioned: [], tokens: [], notes: [], error: '', figure_text: true, pages: 0, transient: false } as unknown as Source;
    const r = await checkManuscript(p, [source], { facts, files: 1 });
    expect(r.findings.filter((x) => x.kind === 'structure').length).toBe(1);
  });
  it('names a V2000 structure\'s R group by its number, read from the file without the engine', async () => {
    const expected = JSON.parse(readFileSync(join(__dirname, 'fixtures', 'manuscript', 'expected.json'), 'utf8'));
    const f = new MemoryFolder('Made-up SI');
    for (const [rel, text] of Object.entries(expected.si as Record<string, string>)) f.files.set(rel, new TextEncoder().encode(text));
    const p = await SiProject.open(f);
    const c = p.compounds.find((x) => /butan-1-ol/.test(x.folder))!;
    const label = p.idReport().ids.get(c.id)!;
    // a butyl group on R1, as Save As MOL writes it: R# with M  RGP (BIOVIA CTfile Formats 2020, V2000 properties block)
    const atom = (x: number, sym: string) => `${x.toFixed(4).padStart(10)}    0.0000    0.0000 ${sym.padEnd(3)} 0  0  0  0  0  0  0  0  0  0  0  0`;
    await p.setStructure(c, ['', '  Chemweav          2D', '', '  5  4  0  0  0  0  0  0  0  0999 V2000', atom(0, 'C'), atom(1, 'C'), atom(2, 'C'), atom(3, 'C'), atom(4, 'R#'),
      '  1  2  1  0', '  2  3  1  0', '  3  4  1  0', '  4  5  1  0', 'M  RGP  1   5   1', 'M  END', ''].join('\n'));
    const asked: string[][] = [];
    const counted = async (ms: string[]) => { asked.push(ms); return facts(ms); };
    const source = { file: 's.cdxml', kind: 'cdxml', records: [{ id: label, smiles: 'CCCCO', where: 'Scheme 1', source: 'cdxml' }], names: [], mentioned: [], tokens: [], notes: [], error: '', figure_text: true, pages: 0, transient: false } as unknown as Source;
    const r = await checkManuscript(p, [source], { facts: counted, files: 1 });
    expect(r.findings.find((x) => x.kind === 'structure')?.message).toMatch(/generic atom \(R1\)/);
    expect(asked.some((ms) => ms.some((m) => m.includes('R#')))).toBe(false);
  });
});

describe('the project’s references', () => {
  it('counts a citation in a compound’s procedure as a use of the reference', async () => {
    const f = example();
    const p = await SiProject.open(f);
    const ref = p.references.find((r) => String(r.title).startsWith('NMR Chemical Shifts'))!;
    const id = String(ref.id);
    expect((await p.referenceUses()).get(id)?.compounds ?? []).toEqual([]);
    const c = p.compounds[0];
    await p.writeCompoundText(c, 'procedure', `Prepared as before.@cite{${id}}`);
    expect((await p.referenceUses()).get(id)?.compounds).toEqual([c.id]);
    // (and once the project is opened again, from the file)
    expect((await (await SiProject.open(f)).referenceUses()).get(id)?.compounds).toEqual([c.id]);
  });
  it('counts citations in the cover page, tables and compound sentences, not in notes or old files', async () => {
    const f = example();
    const p = await SiProject.open(f);
    const id = await p.addReference({ title: 'A made-up reference', typed: 'Researcher, A. Example Journal 2020, 1, 1.' });
    const texts = async () => (await p.referenceUses()).get(id)?.texts ?? [];
    const compounds = async () => (await p.referenceUses()).get(id)?.compounds ?? [];
    const c = p.compounds[0];
    await p.writeCompoundText(c, 'notes', `See @cite{${id}}.`);
    f.files.set(`${c.folder}/old_field.txt`, new TextEncoder().encode(`@cite{${id}}`));
    expect(await compounds()).toEqual([]);
    expect(await (async () => ((await (await SiProject.open(f)).referenceUses()).get(id)?.compounds ?? []))()).toEqual([]);
    await p.writeFrontText('cover', `A cover note @cite{${id}}.`);
    expect(await texts()).toEqual(['the cover page']);
    const table = await p.addTextTable('general', { header_rows: 0, columns: [], rows: [[{ text: `Value @cite{${id}}` }]], footnotes: [] });
    await p.writeFrontText('general', `${await p.readFrontText('general')}\n\n!table{${table}} A table.`);
    expect(await texts()).toContain('General Information');
    const s = p.dataSections.find((x) => p.generalProcedures(x).length)!;
    const gp = p.generalProcedures(s)[0];
    await p.updateGeneralProcedure(String(gp.id), { sentence: `Prepared by {GP} @cite{${id}}.` });
    expect(await texts()).toContain(String(gp.name));
  });
});
