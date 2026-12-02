// @vitest-environment jsdom
// SI builder fixes: HRMS tables with intensities before the m/z columns, a damaged front.json,
// MGF fragment peaks, mixtures that are no salts, enantiomers next to a spectrum, every drawing of
// a compound in the Manuscript Check, and citations in a compound's own texts.

import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { parseReportText, readMgf } from '../src/si/ms-reports';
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
// electron mass). The measured value and the intensity are made up.
describe('HRMS tables', () => {
  it('reads the m/z columns of a table that has an intensity column before them', () => {
    const d = parseReportText('Rel. Intensity   Calc. m/z   Meas. m/z   Error (ppm)\n1234.567   222.1125   222.1129   1.8');
    expect(d.calculated).toEqual([222.1125]);
    expect([...d.measured]).toEqual([222.1129]);
    expect(d.mz).not.toContain(1234.567);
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
});

// A salt is "a chemical compound consisting of an assembly of cations and anions" (IUPAC
// Compendium of Chemical Terminology, the Gold Book, "salt"); aniline hydrochloride drawn with HCl
// as a separate piece is an acid addition salt, while aniline with ethanol or with water beside it
// is a mixture or solvate of neutral molecules, not a salt of aniline.
describe('Manuscript Check: salts', () => {
  const status = async (ms: string, si: string) => (await compareStructures(facts, ms, molOf(si)))[0];
  it('calls a mixture with a neutral second compound different, not an agreeing salt', async () => {
    expect(await status('Nc1ccccc1', 'Nc1ccccc1.CCO')).toBe('different');
    expect(await status('Nc1ccccc1', 'Nc1ccccc1.O')).toBe('different');
    expect(await status('Nc1ccccc1.CCO', 'Nc1ccccc1')).toBe('different');
    // real salts still agree once the counter-ion is left out
    expect(await status('Nc1ccccc1', 'Nc1ccccc1.Cl')).toBe('salt');
    expect(await status('C[N+](C)(C)Cc1ccccc1', 'C[N+](C)(C)Cc1ccccc1.[Br-]')).toBe('salt');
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
  const cidNextTo = async (drawn: string, compound: string): Promise<string> => {
    const c = I.newCompound('7', '7');
    c.structure = molOf(compound);
    const obj = (o: Partial<DocObject>): DocObject => ({ kind: 'other', prog: '', name: '', picture: null, picture_name: '', group: 1, width_in: null, ...o });
    const plan = { objects: [obj({ kind: 'chemdraw', cdx: cdxmlToCdx(DRAWING) }), obj({ kind: 'mnova', picture: spectrumEmf() })], compounds: [c], own_objects: [[]] } as unknown as I.ImportPlan;
    const spectra = await S.wordSpectra(plan, { facts, molfileOf: () => molOf(drawn) });
    expect(spectra.length).toBe(1);
    return spectra[0].cid;
  };
  it('does not give a spectrum to the other enantiomer of the drawing next to it', async () => {
    expect(await cidNextTo(R, R)).toBe('7');
    expect(await cidNextTo(SS, R)).toBe('');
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
});
