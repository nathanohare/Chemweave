// @vitest-environment jsdom
//
// Structure chemistry mediums (coordinators batches #975, #1168 and #1181): a racemate stays racemic
// in compound numbers, spreadsheet cells, names and alt text; a spreadsheet cell counts a counterion
// typed as text; a text box naming a metal complex is written to a file as Expand Label draws it.
// Structures are textbook ones: alanine, C3H7NO2 (PubChem CID 5950; CRC Handbook of Chemistry and
// Physics, 97th ed.); tetramethylammonium tetrafluoroborate, C4H12BF4N (CRC Handbook, 97th ed.);
// the carbonyl, nitrile and alkene complexes as classed in Hartwig, Organotransition Metal Chemistry
// (University Science Books, 2010), ch. 2 and 4: nbd and cod bind side-on by their C=C, MeCN by its N.
import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { Doc } from '../src/model';
import { addChiralFlag } from '../src/chem/chiral-flag';
import { textRuns } from '../src/chem/arrow-text';
import { respond } from '../src/worker/chem-respond';
import { structureKeys, type AnalyzeMols } from '../src/chem/compound-numbers';
import { structureMolfile } from '../src/sheet/structure-doc';
import { drawingSmilesWith } from '../src/io/office-options';
import * as namer from '../src/chem/namer';
import { ACS_1996 } from '../src/style';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { plainMeasure } from '../src/chem/reaction';
import { nameSig, weighInputs } from '../src/editor/attached';
import { drawnOutMolfile, toMolfile } from '../src/chem/molfile';
import { POLYMER_NAME, REPEAT_LEFT_NAME, repeatGroups } from '../src/chem/polymer';
import { allSpecies, placeSpecies } from '../src/chem/species';
import { molProps } from '../src/chem/props';
import { Workbook, type ChemHost } from '../src/sheet/workbook';
import { CellError } from '../src/sheet/values';
import { removeDuplicates } from '../src/sheet/data-tools';
import { structureAltText } from '../src/io/ooxml';

const L = 14.4;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 60000);

/** Alanine drawn at (x, y) with a hashed wedge, and a chiral flag when one is given; its atoms. */
function alanine(d: Doc, x: number, y: number, flag?: 'Racemic' | 'Relative'): Set<number> {
  let ids: number[] = [];
  d.edit('Ala', () => {
    const ca = d.addAtom(x, y), me = d.addAtom(x - L * 0.87, y + L / 2), n = d.addAtom(x, y - L, 7), c = d.addAtom(x + L * 0.87, y + L / 2), o1 = d.addAtom(x + L * 1.73, y, 8), o2 = d.addAtom(x + L * 0.87, y + L * 1.5, 8);
    d.addBond(ca.id, me.id, 1, 'hashWedge'); d.addBond(ca.id, n.id); d.addBond(ca.id, c.id); d.addBond(c.id, o1.id, 2); d.addBond(c.id, o2.id);
    ids = [ca.id, me.id, n.id, c.id, o1.id, o2.id];
    if (flag) addChiralFlag(d, ids, flag);
  });
  return new Set(ids);
}

const molToSmiles = async (molblock: string): Promise<string | null> => {
  const r = respond(RDKit, { type: 'molToSmiles', id: 1, molblock });
  return r.type === 'molToSmiles' ? r.smiles : null;
};

describe('a racemate is not its enantiomer to compound numbers', () => {
  const analyze: AnalyzeMols = async (mols) => {
    const r = respond(RDKit, { type: 'analyze', id: 1, mols });
    if (r.type !== 'analyze') throw new Error('no analysis');
    return { results: r.results };
  };
  it('gives a Rac-flagged alanine a key of its own, not the key of the enantiomer drawn the same way', async () => {
    const d = new Doc();
    const rac = alanine(d, 0, 0, 'Racemic');
    const one = alanine(d, 0, 80);
    const keys = await structureKeys(d, [rac, one], analyze);
    const k1 = keys.get([...rac][0]), k2 = keys.get([...one][0]);
    expect(k1).toBeTruthy();
    expect(k2).toBeTruthy();
    expect(k1).not.toBe(k2);
    // (the racemate's key names its and group: Daylight / ChemAxon CXSMILES, enhanced stereo)
    expect(k1).toMatch(/&1:/);
  });
});

describe('a spreadsheet structure cell is weighed as drawn and typed', () => {
  it('keeps a Rac-flagged structure racemic', () => {
    const d = new Doc();
    alanine(d, 0, 0, 'Racemic');
    const m = structureMolfile(d.contents(), ACS_1996);
    expect(m.molblock).toMatch(/STERAC1/);
  });
  it('counts a counterion typed as text beside a charged structure, and not a note beside a neutral one', () => {
    // tetramethylammonium tetrafluoroborate: 10 heavy atoms (C4BF4N)
    const salt = new Doc();
    salt.edit('salt', () => {
      salt.addAtom(0, 0, 7, { charge: 1, label: 'NMe4' });
      salt.addCaption({ x: 40, y: 0, runs: textRuns('BF4−'), justify: 'left' });
    });
    const heavy = (mb: string | null) => { const rd = RDKit.get_mol(mb!); try { return JSON.parse(rd.get_descriptors()).NumHeavyAtoms; } finally { rd.delete(); } };
    expect(heavy(structureMolfile(salt.contents(), ACS_1996).molblock)).toBe(10);
    // alanine, 6 heavy atoms, with "Na+" typed beside it as a note
    const note = new Doc();
    alanine(note, 0, 0);
    note.edit('note', () => { note.addCaption({ x: 60, y: 0, runs: textRuns('Na+'), justify: 'left' }); });
    expect(heavy(structureMolfile(note.contents(), ACS_1996).molblock)).toBe(6);
  });
});

describe('a spreadsheet tells a racemate from its enantiomer', () => {
  // alanine (PubChem: L-alanine CID 5950 is (2S), D-alanine CID 71080 (2R), DL-alanine CID 602):
  // a racemate (&1, Daylight / ChemAxon CXSMILES) is not either enantiomer, however it is drawn
  const chem = (): ChemHost => ({
    smiles: (text) => { const r = molProps(RDKit, text); return 'error' in r ? new CellError('#VALUE!') : r; },
    structure: (st) => { const mb = structureMolfile(st.contents, ACS_1996).molblock; const r = mb ? molProps(RDKit, mb) : { error: '' }; return 'error' in r ? new CellError('#VALUE!') : r; },
  });
  it('DUPLICATE finds the same racemate drawn the other way, not its enantiomer', () => {
    const wb = new Workbook();
    wb.chem = chem();
    const sh = wb.sheet;
    wb.edit('Enter', () => {
      sh.setInput(0, 0, 'C[C@H](N)C(=O)O |&1:1|'); // A1: DL-alanine
      sh.setInput(1, 0, 'C[C@H](N)C(=O)O'); // A2: L-alanine
      sh.setInput(2, 0, 'C[C@@H](N)C(=O)O |&1:1|'); // A3: DL-alanine drawn from the (2R) side
      sh.setInput(0, 1, '=DUPLICATE(A1,A1:A3)');
      sh.setInput(1, 1, '=DUPLICATE(A2,A1:A3)');
    });
    expect(sh.value(0, 1)).toBe('A3');
    expect(sh.value(1, 1)).toBe('');
  });
  it('DUPLICATE finds the same racemate typed with other atom-map numbers', () => {
    const wb = new Workbook();
    wb.chem = chem();
    const sh = wb.sheet;
    wb.edit('Enter', () => {
      sh.setInput(0, 0, 'C[C@H:1](N)C(=O)O |&1:1|'); // A1: DL-alanine, its centre mapped 1
      sh.setInput(1, 0, 'C[C@H:2](N)C(=O)O |&1:1|'); // A2: the same, mapped 2
      sh.setInput(0, 1, '=DUPLICATE(A1,A1:A2)');
    });
    expect(sh.value(0, 1)).toBe('A2');
  });
  it('Remove Duplicates tells apart racemates whose SMILES differ only in capitals', () => {
    // rac-2-phenylpyrrolidine and rac-2-cyclohexylpyrrolidine as CXSMILES (ChemAxon CXSMILES; c is
    // aromatic carbon, C aliphatic: Daylight SMILES theory): different compounds, so both stay
    const wb = new Workbook();
    wb.edit('Type', () => {
      wb.sheet.setInput(0, 0, 'Compound');
      wb.sheet.setInput(1, 0, 'c1ccc([C@H]2CCCN2)cc1 |&1:4|');
      wb.sheet.setInput(2, 0, 'C1CCC([C@H]2CCCN2)CC1 |&1:4|');
      wb.sheet.setInput(3, 0, 'c1ccc([C@H]2CCCN2)cc1 |&1:4|');
    });
    let got = { removed: 0, kept: 0 };
    wb.edit('Remove', () => { got = removeDuplicates(wb.sheet, { r1: 0, c1: 0, r2: 3, c2: 0 }, [0], true); });
    expect(got).toEqual({ removed: 1, kept: 2 });
  });
  it('finds a wavy attachment point for HAMMETT in a cell that also holds a Rac-flagged structure', async () => {
    const { hammettSites } = await import('../src/chem/hammett-match');
    // a 4-methoxyphenyl group with a wavy bond on its ring carbon (OCH3 para: Hansch, Leo and Taft,
    // Chem. Rev. 1991, 91, 165), beside Rac-flagged alanine, which makes the molfile V3000
    const d = new Doc();
    d.edit('Draw', () => {
      const ring = Array.from({ length: 6 }, (_, i) => d.addAtom(Math.cos((i * Math.PI) / 3) * L, Math.sin((i * Math.PI) / 3) * L));
      ring.forEach((a, i) => d.addBond(a.id, ring[(i + 1) % 6].id, i % 2 ? 2 : 1));
      const wavy = d.addAtom(2 * L, 0, 0, { attach: 'Wavy' });
      d.addBond(ring[0].id, wavy.id);
      const o = d.addAtom(-2 * L, 0, 8);
      d.addBond(ring[3].id, o.id);
      d.addBond(o.id, d.addAtom(-3 * L, 0).id);
    });
    alanine(d, 0, 6 * L, 'Racemic');
    const mb = structureMolfile(d.contents(), ACS_1996, { attachKinds: true }).molblock!;
    expect(mb).toMatch(/V3000/);
    const r = hammettSites(RDKit, mb, 'wavy');
    expect('error' in r ? r.error : r.sites.map((x) => x.place)).toEqual(['para']);
  });
  it('gives a Rac-flagged structure cell the SMILES of the racemate', () => {
    const d = new Doc();
    alanine(d, 0, 0, 'Racemic');
    const r = molProps(RDKit, structureMolfile(d.contents(), ACS_1996).molblock!);
    expect('error' in r ? '' : r.smiles).toMatch(/\|&1:\d+\|$/);
  });
});

describe('a racemate\'s name and alt text say it is racemic', () => {
  it('says a racemate is racemic in alt text in words, after the plain SMILES', () => {
    expect(structureAltText('C[C@H](N)C(=O)O |&1:1|')).toBe('Chemical structure (SMILES): C[C@H](N)C(=O)O, racemic');
    expect(structureAltText('C[C@H](N)C(=O)O |o1:1|')).toBe('Chemical structure (SMILES): C[C@H](N)C(=O)O, relative configuration');
    expect(structureAltText('CCO')).toBe('Chemical structure (SMILES): CCO');
    // (two groups, or a centre outside the group, isn't one racemate: butane-2,3-diol, CID 220010)
    expect(structureAltText('C[C@@H](O)[C@H](C)O |&1:1,&2:3|')).toBe('Chemical structure (SMILES): C[C@@H](O)[C@H](C)O, with some stereocenters racemic or relative');
    expect(structureAltText('C[C@@H](O)[C@H](C)O |&1:3|')).toBe('Chemical structure (SMILES): C[C@@H](O)[C@H](C)O, with some stereocenters racemic or relative');
    expect(structureAltText('C[C@@H](O)[C@H](C)O |&1:1,3|')).toBe('Chemical structure (SMILES): C[C@@H](O)[C@H](C)O, racemic');
  });
  it('writes a Rac-flagged structure\'s alt-text SMILES with its and group', async () => {
    const d = new Doc();
    alanine(d, 0, 0, 'Racemic');
    // (Daylight / ChemAxon CXSMILES: &1 is an and group, a racemate)
    expect(await drawingSmilesWith(d, molToSmiles)).toMatch(/&1:/);
  });
  it('names a racemate rac- and a relative configuration rel-, with R cited first (IUPAC 2013, P-93.1.3)', () => {
    const name = (namer as Record<string, unknown>).stereoGroupName as (name: string, smiles: string) => string | null;
    expect(typeof name).toBe('function');
    // alanine's enantiomer drawn, named (2S)-2-aminopropanoic acid (IUPAC 2013, P-93.1.3: rac-(2R)-…)
    expect(name('(2S)-2-aminopropanoic acid', 'C[C@H](N)C(=O)O |&1:1|')).toBe('rac-(2R)-2-aminopropanoic acid');
    expect(name('(2R)-2-aminopropanoic acid', 'C[C@@H](N)C(=O)O |o1:1|')).toBe('rel-(2R)-2-aminopropanoic acid');
    // (no group: the name as it is)
    expect(name('(2S)-2-aminopropanoic acid', 'C[C@H](N)C(=O)O')).toBe('(2S)-2-aminopropanoic acid');
    // (an absolute centre beside a racemic one can't be said with one prefix: no name)
    expect(name('(2S,3R)-2-amino-3-hydroxybutanoic acid', 'C[C@@H](O)[C@H](N)C(=O)O |a:1,&1:3|')).toBeNull();
  });
  it('keeps the name of a structure that is its own mirror image, and of one with no R or S to put rac- on', async () => {
    const canonical = async (smi: string) => { const m = RDKit.get_mol(smi); try { return m?.is_valid() ? m.get_smiles() as string : null; } finally { m?.delete(); } };
    // trans-1,4-dimethylcyclohexane (IUPAC 2013, P-93.5.1.1.1: cis/trans for rings) has no
    // enantiomer: rac- and rel- go with R and S (P-93.1.3), so its name is kept as it is
    expect(namer.stereoGroupName('trans-1,4-dimethylcyclohexane', 'C[C@H]1CC[C@@H](C)CC1 |&1:1,4|')).toBe('trans-1,4-dimethylcyclohexane');
    expect(await namer.namedWithStereoGroups('trans-1,4-dimethylcyclohexane', 'C[C@H]1CC[C@@H](C)CC1 |&1:1,4|', { canonical })).toEqual({ name: 'trans-1,4-dimethylcyclohexane' });
    // meso-butane-2,3-diol, (2R,3S)-butane-2,3-diol (PubChem CID 220010): its own mirror image, so no rac-
    expect(await namer.namedWithStereoGroups('(2R,3S)-butane-2,3-diol', 'C[C@@H](O)[C@H](C)O |&1:1,3|', { canonical })).toEqual({ name: '(2R,3S)-butane-2,3-diol' });
    // (2R,3R)-butane-2,3-diol (PubChem CID 225936) is chiral: its racemate is rac-(2R,3R)
    expect(await namer.namedWithStereoGroups('(2S,3S)-butane-2,3-diol', 'C[C@H](O)[C@H](C)O |&1:1,3|', { canonical })).toEqual({ name: 'rac-(2R,3R)-butane-2,3-diol' });
  });
  it('puts rac- on the part of a salt that has the stereocenters (IUPAC 2013, P-93.1.3)', () => {
    expect(namer.stereoGroupName('sodium (2S)-2-aminopropanoate', '[Na+].C[C@H](N)C(=O)[O-] |&1:2|')).toBe('sodium rac-(2R)-2-aminopropanoate');
  });
  it('gives a structure that is its own mirror image no name when only some of its centres are racemic', async () => {
    const canonical = async (smi: string) => { const m = RDKit.get_mol(smi); try { return m?.is_valid() ? m.get_smiles() as string : null; } finally { m?.delete(); } };
    // meso-butane-2,3-diol (PubChem CID 220010) drawn, only C3 in an and group: C2 stays as drawn, so
    // it is the meso diol and (2R,3R)-butane-2,3-diol (CID 225936) together, which neither name says
    expect(await namer.namedWithStereoGroups('(2R,3S)-butane-2,3-diol', 'C[C@@H](O)[C@H](C)O |&1:3|', { canonical })).toEqual({ problem: 'mixed' });
    // (each centre in a group of its own: all three stereoisomers)
    expect(await namer.namedWithStereoGroups('(2R,3S)-butane-2,3-diol', 'C[C@@H](O)[C@H](C)O |&1:1,&2:3|', { canonical })).toEqual({ problem: 'unmatched' });
    // trans-1,4-dimethylcyclohexane with one centre racemic is cis and trans together
    expect(await namer.namedWithStereoGroups('trans-1,4-dimethylcyclohexane', 'C[C@H]1CC[C@@H](C)CC1 |&1:1|', { canonical })).toEqual({ problem: 'unmatched' });
    expect(namer.stereoAtoms('C[C@@H](O)[C@H](C)Cl.[Na+]')).toEqual([1, 3]);
    // (a square-planar centre, @SP1, isn't mirrored by swapping @ and @@: whether the whole is its own
    // mirror image isn't known, so an engine that calls it so isn't believed and the racemate gets rac-)
    const same = async () => 'X';
    expect(await namer.namedWithStereoGroups('(2S)-2-aminopropanoic acid', 'C[C@H](N)C(=O)O.F[Pt@SP1](F)(F)F |&1:1|', { canonical: same })).toEqual({ name: 'rac-(2R)-2-aminopropanoic acid' });
  });
  it('says why a racemate has no name: absolute centres beside racemic ones, or a group it can\'t match', () => {
    expect(namer.stereoGroupNaming('(2S,3R)-2-amino-3-hydroxybutanoic acid', 'C[C@@H](O)[C@H](N)C(=O)O |a:1,&1:3|')).toEqual({ problem: 'mixed' });
    expect(namer.stereoGroupNaming('(2S,3R)-2-amino-3-hydroxybutanoic acid', 'C[C@@H](O)[C@H](N)C(=O)O |&1:1,&2:3|')).toEqual({ problem: 'unmatched' });
  });
  it('sets rac in italics, as IUPAC writes it (P-93.1.3)', () => {
    expect(namer.nameRuns('rac-(2R)-2-aminopropanoic acid').filter((r) => r.italic).map((r) => r.text)).toEqual(['rac', 'R']);
  });
  it('keeps rac- and rel- lower case and italic when an SI Project capitalizes a name (IUPAC 2013, P-93.1.3)', async () => {
    const { capitalizeName, italicSpans } = await import('../src/si/chem-names');
    expect(capitalizeName('rac-(2R)-2-aminopropanoic acid')).toBe('rac-(2R)-2-Aminopropanoic acid');
    expect(capitalizeName('rel-(1R,2S)-2-methylcyclohexan-1-ol')).toBe('rel-(1R,2S)-2-Methylcyclohexan-1-ol');
    expect(italicSpans('rac-(2R)-2-aminopropanoic acid')).toContainEqual([0, 3]);
  });
});

describe('a text box naming a metal complex is written to a file as Expand Label draws it', () => {
  /** The elements bonded to the metal by coordination bonds (V3000 bond type 9) in a text box's file molfile. */
  const donors = (text: string): string[] => {
    const d = new Doc();
    d.edit('box', () => { d.addCaption({ x: 0, y: 0, runs: textRuns(text), justify: 'left' }); });
    const mb = toMolfile(d, [], '', { files: true, species: allSpecies(d) }).molblock;
    const atomsEnd = mb.indexOf('END ATOM');
    const sym = new Map<string, string>();
    for (const m of mb.slice(mb.indexOf('BEGIN ATOM'), atomsEnd).matchAll(/^M {2}V30 (\d+) (\S+) /gm)) sym.set(m[1], m[2]);
    return [...mb.slice(atomsEnd).matchAll(/^M {2}V30 \d+ 9 (\d+) \d+/gm)].map((m) => sym.get(m[1])!).sort();
  };
  it('leaves norbornadiene and cyclooctadiene free, as Expand Label draws them, and keeps the CO and MeCN bonds', () => {
    // Mo(CO)4(nbd): four carbonyls bonded by C; nbd side-on, drawn free
    expect(donors('Mo(CO)4(nbd)')).toEqual(['C', 'C', 'C', 'C']);
    // Ni(cod)2: both cod side-on, drawn free
    expect(donors('Ni(cod)2')).toEqual([]);
    // PdCl2(MeCN)2: each MeCN by its N
    expect(donors('PdCl2(MeCN)2')).toEqual(['N', 'N']);
  });
});

describe('dppf written in a formula is bonded to its metal by both phosphorus atoms', () => {
  // dppf, 1,1′-bis(diphenylphosphino)ferrocene, chelates Pd by both P (Hartwig, as above, ch. 2;
  // [PdCl2(dppf)]: Hayashi et al., J. Am. Chem. Soc. 1984, 106, 158)
  it('draws the text box PdCl2(dppf) as one chelate complex, not PdCl2 beside two ligand halves', async () => {
    const { readSpecies, speciesSmiles } = await import('../src/chem/species');
    const smi = speciesSmiles(readSpecies('PdCl2(dppf)')!);
    const complex = smi.split('.').find((p) => p.includes('[Pd]')) ?? '';
    // (both P bonded to Pd by a dative bond, in one molecule; ferrocene's Fe²⁺ apart, as the engine writes ferrocene)
    expect((complex.match(/<-/g) ?? []).length).toBe(2);
    expect((complex.match(/P(?!d)/g) ?? []).length).toBe(2);
  });
  it('bonds both dppf of Pd(dppf)2 by their P, the 2 after the parenthesis counting each ligand\'s iron', async () => {
    const { readSpecies, speciesSmiles } = await import('../src/chem/species');
    const smi = speciesSmiles(readSpecies('Pd(dppf)2')!);
    const complex = smi.split('.').find((p) => p.includes('[Pd]')) ?? '';
    // (two chelating dppf: four P, each bonded to Pd by a dative bond)
    expect((complex.match(/<-/g) ?? []).length).toBe(4);
  });
  it('writes the label PdCl2(dppf) to a file with a coordination bond from each P, and reads it back as the label', async () => {
    const { readMolfile } = await import('../src/io/chem-formats');
    const d = new Doc();
    d.bulk(() => { d.addAtom(0, 0, 6, { label: 'PdCl2(dppf)' }); });
    const block = toMolfile(d, new Set(d.atoms.keys()), '', { files: true }).molblock;
    const atomsEnd = block.indexOf('END ATOM');
    const sym = new Map<string, string>();
    for (const m of block.slice(block.indexOf('BEGIN ATOM'), atomsEnd).matchAll(/^M {2}V30 (\d+) (\S+) /gm)) sym.set(m[1], m[2]);
    expect([...block.slice(atomsEnd).matchAll(/^M {2}V30 \d+ 9 (\d+) \d+/gm)].map((m) => sym.get(m[1]))).toEqual(['P', 'P']);
    expect(readMolfile(block)?.atoms.map((a) => a.sym)).toEqual(['PdCl2(dppf)']);
  });
});

// main.ts runs the whole app when imported, so Name Structure is read from its source and run with
// what it uses passed in, as tests/shell-mediums.test.ts does.
describe('Structure to Name names a salt and a racemate as drawn', () => {
  const main = readFileSync(join(__dirname, '..', 'src/main.ts'), 'utf8').replace(/\r\n/g, '\n');
  const body = (start: string) => { const at = main.indexOf(start); return main.slice(at, main.indexOf('\n}\n', at) + 2); };
  const runnable = <T>(src: string, name: string, deps: Record<string, unknown>): T => {
    const js = ts.transpileModule(src, { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;
    return new Function(...Object.keys(deps), `${js}; return ${name};`)(...Object.values(deps)) as T;
  };
  /** The molfile Structure to Name hands the namer for the structure `frag` of `doc`. */
  const namedMolfile = async (doc: Doc, frag: Set<number>): Promise<string> => {
    let got = '';
    const go = runnable<() => Promise<void>>(body('async function structureToName('), 'structureToName', {
      chosenStructures: () => [frag], WHY: { name: '' }, flash: () => {}, chem: { ready: true, molToSmiles: async () => 'C' }, toMolfile,
      sameDrawing: () => ({ left: () => false }), namer: { ready: true }, scheduleAnalysis: () => {}, nameSig, doc,
      nameOf: async (_s: string, mb: string) => { got = mb; return { kind: 'none', message: '' }; },
      editor: { measure: () => plainMeasure(doc), changed: () => {} }, lookCaption: () => ({}), nameRuns: () => [], placeAttached: () => {},
      weighInputs, placeSpecies, drawnOutMolfile, repeatGroups, REPEAT_LEFT_NAME, POLYMER_NAME,
    });
    await go();
    return got;
  };
  it('names a cation and its grouped anion, both chosen, once', async () => {
    // tetramethylammonium chloride, drawn as two ions grouped as one salt (C4H12ClN, CRC Handbook, 97th ed.)
    const d = new Doc();
    let n = 0, cl = 0;
    d.edit('salt', () => {
      n = d.addAtom(0, 0, 7, { charge: 1, label: 'NMe4', grp: 1 }).id;
      cl = d.addAtom(40, 0, 17, { charge: -1, grp: 1 }).id;
    });
    let names = 0;
    const go = runnable<() => Promise<void>>(body('async function structureToName('), 'structureToName', {
      chosenStructures: () => [d.fragmentOf(n), d.fragmentOf(cl)], WHY: { name: '' }, flash: () => {}, chem: { ready: true, molToSmiles: async () => 'C[N+](C)(C)C.[Cl-]' }, toMolfile,
      sameDrawing: () => ({ left: () => false }), namer: { ready: true }, scheduleAnalysis: () => {}, nameSig, doc: d,
      nameOf: async () => ({ kind: 'found', name: 'N,N,N-trimethylmethanaminium chloride' }),
      editor: { measure: () => plainMeasure(d), changed: () => {} }, lookCaption: () => ({ x: 0, y: 0, runs: textRuns('x'), justify: 'left' }), nameRuns: () => [],
      placeAttached: () => { names++; }, weighInputs, placeSpecies, drawnOutMolfile, repeatGroups, REPEAT_LEFT_NAME, POLYMER_NAME,
    });
    await go();
    expect(names).toBe(1);
  });
  /** Structure to Name on `frag`, with `edit` made to the drawing while the namer runs; the captions it added. */
  const nameEdited = async (d: Doc, frag: Set<number>, edit: () => void): Promise<number> => {
    const go = runnable<() => Promise<void>>(body('async function structureToName('), 'structureToName', {
      chosenStructures: () => [frag], WHY: { name: '' }, flash: () => {}, chem: { ready: true, molToSmiles: async () => 'C' }, toMolfile,
      sameDrawing: () => ({ left: () => false }), namer: { ready: true }, scheduleAnalysis: () => {}, nameSig, doc: d,
      nameOf: async () => { edit(); return { kind: 'found', name: 'x' }; },
      editor: { measure: () => plainMeasure(d), changed: () => {} }, lookCaption: () => ({ x: 0, y: 0, runs: textRuns('x'), justify: 'left' }), nameRuns: () => [],
      placeAttached: () => {}, weighInputs, placeSpecies, drawnOutMolfile, repeatGroups, REPEAT_LEFT_NAME, POLYMER_NAME,
    });
    const before = d.captions.size;
    await go();
    return d.captions.size - before;
  };
  it('gives no name when a grouped counterion, a chiral flag or a stereo group is changed while the namer runs', async () => {
    // tetramethylammonium tetrafluoroborate, its anion typed as text and grouped with it; retyped as BF4− → Cl−
    const salt = () => {
      const d = new Doc();
      let n = 0, c = 0;
      d.edit('salt', () => {
        n = d.addAtom(0, 0, 7, { charge: 1, label: 'NMe4', grp: 1 }).id;
        c = d.addCaption({ x: 40, y: 0, runs: textRuns('BF4−'), justify: 'left', grp: 1 }).id;
      });
      return { d, n, c };
    };
    const s1 = salt();
    expect(await nameEdited(s1.d, s1.d.fragmentOf(s1.n), () => {})).toBe(1);
    const s2 = salt();
    expect(await nameEdited(s2.d, s2.d.fragmentOf(s2.n), () => s2.d.edit('Cl', () => s2.d.updateCaption(s2.c, { runs: textRuns('Cl−') })))).toBe(0);
    // a Rac flag made Abs: the name would say rac- of a single enantiomer
    const d3 = new Doc();
    const f3 = alanine(d3, 0, 0, 'Racemic');
    const flag = [...d3.shapes.values()].find((x) => x.kind === 'symbol')!;
    expect(await nameEdited(d3, f3, () => d3.edit('Abs', () => d3.updateShape(flag.id, { symbol: 'Absolute' })))).toBe(0);
    // an atom's and group taken off
    const d4 = new Doc();
    const f4 = alanine(d4, 0, 0);
    const ca = Math.min(...f4);
    d4.edit('and', () => d4.updateAtom(ca, { enhStereo: { type: 'and', group: 1 } }));
    expect(await nameEdited(d4, f4, () => d4.edit('abs', () => d4.updateAtom(ca, { enhStereo: { type: 'abs' } })))).toBe(0);
  });
  it('sends Live Link the selected SMILES of the drawing as shown, without a chiral flag the person hid', async () => {
    const { withoutHidden } = await import('../src/live/visible');
    const d = new Doc();
    const f = alanine(d, 0, 0, 'Racemic');
    const flag = [...d.shapes.values()].find((x) => x.kind === 'symbol')!;
    expect(toMolfile(withoutHidden(d), f, '', { enhanced: true }).molblock).toMatch(/STERAC1/);
    d.edit('Hide', () => d.updateShape(flag.id, { hidden: true }));
    expect(toMolfile(withoutHidden(d), f, '', { enhanced: true }).molblock).not.toMatch(/STERAC/);
    // (Live Link's read writes the selection's molfiles from that drawing)
    expect(main).toMatch(/const from = [^\n]*chemistryFrom\(\) : null, shown = from && withoutHidden\(from\);\n\s*const frags = shown \? chemistryLeft\(from!, chosenStructures\(\)\)[^\n]*\n\s*const got = shown \? await structuresSmiles\(shown, frags,/);
  });
  it('names a Rac-flagged structure from a molfile with its and group', async () => {
    const d = new Doc();
    const f = alanine(d, 0, 0, 'Racemic');
    expect(await namedMolfile(d, f)).toMatch(/STERAC1/);
  });
  it('names a salt with its counterion typed as text and grouped with it, not as its cation', async () => {
    // tetramethylammonium tetrafluoroborate: 10 heavy atoms (C4BF4N)
    const d = new Doc();
    let n = 0;
    d.edit('salt', () => {
      n = d.addAtom(0, 0, 7, { charge: 1, label: 'NMe4', grp: 1 }).id;
      d.addCaption({ x: 40, y: 0, runs: textRuns('BF4−'), justify: 'left', grp: 1 });
    });
    const rd = RDKit.get_mol(await namedMolfile(d, d.fragmentOf(n)));
    try { expect(JSON.parse(rd.get_descriptors()).NumHeavyAtoms).toBe(10); } finally { rd.delete(); }
  });
});

describe('Expand Label leaves a label whose molfile holds what it can\'t draw out', () => {
  it('keeps the label when the engine\'s V3000 molfile has a stereo group or a radical beside its dative bond', async () => {
    const { expandWithMolblock } = await import('../src/chem/expand');
    // (a racemic centre, &1, and a radical CH2: neither would survive being drawn out from the atom lines alone)
    for (const smi of ['*C[C@H](O)CN->[Pt] |&1:2|', '*C([CH2])CN->[Pt]']) {
      const m = RDKit.get_mol(smi);
      const mb = m.get_v3Kmolblock() as string;
      m.delete();
      expect(mb, smi).toMatch(/ 9 \d+ \d+/);
      const d = new Doc();
      let x = 0;
      d.bulk(() => { const me = d.addAtom(0, 0, 6); x = d.addAtom(30, 0, 6, { label: 'Lbl' }).id; d.addBond(me.id, x, 1); });
      let added: number[] = [];
      d.edit('Expand Label', () => { added = expandWithMolblock(d, x, mb); });
      expect(added, smi).toEqual([]);
      expect(d.atoms.get(x)?.label, smi).toBe('Lbl');
    }
  });
});

describe('Expand Label in place leaves a label it would draw as more than one molecule', () => {
  it('keeps a two-bond Sn(PPh3)(cod) label, whose cod is drawn free (Hartwig, ch. 2: cod binds side-on)', async () => {
    const { inPlaceSmiles } = await import('../src/chem/expand');
    const d = new Doc();
    let x = 0;
    d.bulk(() => { const m1 = d.addAtom(0, 0, 6), m2 = d.addAtom(60, 0, 6); x = d.addAtom(30, 0, 6, { label: 'Sn(PPh3)(cod)' }).id; d.addBond(m1.id, x, 1); d.addBond(m2.id, x, 1); });
    expect(inPlaceSmiles(d, d.atoms.get(x)!)).toBeNull();
  });
});

describe('Expand Label on a metal label keeps each neutral ligand\'s hydrogens', () => {
  it('draws PtCl2(en), PdCl2(PPh3)2, Ni(COD)2 and Fe(CO)4 with the hydrogens their formulas have', async () => {
    const { oneBondSmiles, expandSmiles, expandWithMolblock } = await import('../src/chem/expand');
    const { smilesMolblock } = await import('../src/chem/smiles-molfile');
    // (each label bonded to a methyl, whose three H are counted too: ethylenediamine C2H8N2, PubChem
    // CID 3301; triphenylphosphine C18H15P, CID 11776; 1,5-cyclooctadiene C8H12, CID 8135; carbon
    // monoxide CO, CID 281: each keeps every H it has as a free molecule, as a lone pair given takes none)
    // (and each lone pair given drawn as a dative bond: en by both N, two PPh3, four CO; COD side-on, drawn free)
    for (const [label, h, dative] of [['PtCl2(en)', 8, 2], ['PdCl2(PPh3)2', 30, 2], ['Ni(COD)2', 24, 0], ['Fe(CO)4', 0, 4]] as const) {
      const d = new Doc();
      let x = 0;
      d.bulk(() => { const me = d.addAtom(0, 0, 6); x = d.addAtom(30, 0, 6, { label }).id; d.addBond(me.id, x, 1); });
      const smi = oneBondSmiles(d, d.atoms.get(x)!);
      expect(smi, label).toBeTruthy();
      const mb = smilesMolblock(RDKit, expandSmiles(d, x, smi!));
      expect(mb, `${label}: ${smi}`).toBeTruthy();
      d.edit('Expand Label', () => { expandWithMolblock(d, x, mb!); });
      expect([...d.atoms.values()].some((a) => a.label === label), `${label} drawn out`).toBe(false);
      expect([...d.bonds.values()].filter((b) => b.display === 'dative').length, `${label}: ${smi}`).toBe(dative);
      const m = RDKit.get_mol(toMolfile(d, new Set(d.atoms.keys()), '').molblock);
      expect(m, label).toBeTruthy();
      try {
        const all = m.add_hs();
        expect((all.match(/^.{31}H /gm) ?? []).length + (all.match(/^M {2}V30 \d+ H /gm) ?? []).length, `${label}: ${smi}`).toBe(h + 3);
      } finally { m.delete(); }
    }
  }, 30000);
});
