// @vitest-environment jsdom
// Batch #1425, outside review round: findings of the outside reviewers and of the second rule-6
// review round, each shown failing on the PR's code before its fix.
import { describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { labelAtomAt, labelGraph } from '../src/chem/labels';
import { labelTip } from '../src/chem/label-tip';
import { selectedGroup } from '../src/chem/group-smiles';
import { toMolfile } from '../src/chem/molfile';
import { writeCdxml } from '../src/io/cdxml-write';
import { checkRead } from '../src/recognise/check';
import { addReadAt } from '../src/recognise/to-drawing';
import type { ReadGraph } from '../src/recognise/molscribe';


/** A label on an atom bonded to a metal (or any element) `z`; `charges` for the metal and the label. */
function onMetal(z: number, label: string, o: { metalCharge?: number; labelCharge?: number; display?: 'wedge' } = {}) {
  const d = new Doc();
  let m = 0, l = 0;
  d.edit('Draw', () => {
    m = d.addAtom(0, 0, z, o.metalCharge ? { charge: o.metalCharge } : {}).id;
    l = d.addAtom(20, 0, 6, { label, ...(o.labelCharge ? { charge: o.labelCharge } : {}) }).id;
    d.addBond(l, m, 1, o.display ?? 'solid');
  });
  return { d, m, l };
}

describe('de49b1-1425 outside: Contract on a label with dba', () => {
  it('keeps both dba ligands in the group', () => {
    // dibenzylideneacetone, dba, C17H14O (PubChem CID 640180): Pd(dba)2 is C34H28O2Pd, one O in each.
    const d = new Doc();
    let c = 0, l = 0;
    d.edit('Draw', () => { const c0 = d.addAtom(-20, 0, 6).id; c = d.addAtom(0, 0, 6).id; l = d.addAtom(20, 0, 6, { label: 'Pd(dba)2' }).id; d.addBond(c0, c); d.addBond(c, l); });
    const got = selectedGroup(d, [c, l]);
    if ('error' in got) return; // (refused is safe too: nothing is lost)
    expect(got.smiles.match(/O/g)).toHaveLength(2);
    expect(got.smiles.match(/c|C/g)!.length).toBe(1 + 34);
  });
});

describe('de49b1-1425 outside: a bond meeting a character of a metal label written another way', () => {
  it('names no atom from a character of the rewritten text', () => {
    // Pd[P(Ph)3]2CH2CH2 is read as Pd(PPh3)2CH2CH2, two characters shorter: the H of its first CH2
    // (character 12) is no character of the second CH2, which the shorter text has there.
    const label = 'Pd[P(Ph)3]2CH2CH2';
    const g = labelGraph(label, 1)!;
    expect(g).toBeTruthy();
    const k = labelAtomAt(label, 1, 12);
    const first = labelAtomAt('Pd(PPh3)2CH2CH2', 1, 10);
    expect(k === null || k === first).toBe(true);
  });
});

describe('de49b1-1425 outside: one rule for a label giving its lone pair, molfile and CDXML', () => {
  it('writes a charge-separated adduct, NMe3 with a + on Al with a −, with an ordinary bond in both', () => {
    // Me3N+–AlH3−, trimethylamine alane in its charge-separated form (Greenwood and Earnshaw,
    // Chemistry of the Elements, 2nd ed., section 7.3.4): the N's pair already makes the bond.
    const { d } = onMetal(13, 'NMe3', { metalCharge: -1, labelCharge: 1 });
    expect(toMolfile(d, d.atoms.keys(), '', { files: true }).molblock).not.toMatch(/^\s+\d+\s+\d+\s+9\s/m);
    expect(writeCdxml(d)).not.toContain('Order="dative"');
  });

  it('writes a wedged line from PPh3 to Pt as drawn in both', () => {
    const { d } = onMetal(78, 'PPh3', { display: 'wedge' });
    const mol = toMolfile(d, d.atoms.keys(), '', { files: true }).molblock;
    expect(mol).not.toMatch(/^\s+\d+\s+\d+\s+9\s/m);
    expect(writeCdxml(d)).not.toContain('Order="dative"');
    // (the tooltip reads it the same way as an ordinary line: PPh3 gives its pair, triphenylphosphine C18H15P, PubChem CID 11776)
    expect(labelTip('PPh3', [0])?.formula).toBe('C18H15P');
  });
});

describe('de49b1-1425 outside: NH3, OH2 and PH3 labels on a metal in CDXML', () => {
  it('writes the line to the metal as the lone pair given, keeping the hydrogens', () => {
    // Ammine, aqua and phosphine ligands are neutral L ligands giving a lone pair (Miessler,
    // Inorganic Chemistry, 5th ed., ch. 9): NH3, H2O and PH3 keep 3, 2 and 3 hydrogens.
    for (const [label, h] of [['NH3', 3], ['OH2', 2], ['PH3', 3]] as const) {
      const xml = writeCdxml(onMetal(78, label).d);
      expect(xml, label).toContain('Order="dative"');
      expect(xml, label).toContain(`NumHydrogens="${h}"`);
    }
    // (on a carbon, NH3 is no ligand: written as one atom, as before)
    expect(writeCdxml(onMetal(6, 'NH3').d)).not.toContain('Order="dative"');
  });
});

describe('de49b1-1425 outside: the lost-stereocenter line beside a center read without a wedge', () => {
  it('still reports a second center lost by the drawing', async () => {
    // 1,2-dichloro-1,2-difluoroethane has two stereocenters (Clayden, Organic Chemistry, 2nd ed.,
    // ch. 14). The first is read with no wedge (reported), the second with one, but the engine's
    // answer for the drawing has neither.
    const n = 6;
    const edges = Array.from({ length: n }, () => new Array<number>(n).fill(0));
    const link = (a: number, b: number, t = 1) => { edges[a][b] = t; edges[b][a] = t === 5 ? 6 : t; };
    link(0, 1); link(1, 2); link(1, 3); link(3, 4, 5); link(3, 5);
    const g: ReadGraph = {
      smiles: 'F[C@H](Cl)[C@H](F)Cl', symbols: ['F', '[C@H]', 'Cl', '[C@H]', 'F', 'Cl'],
      coords: [[-1, -1], [0, 0], [-1, 1], [1, 0], [2, -1], [2, 1]], edges, atomScores: new Array(n).fill(1), confidence: 1,
    };
    const got = await checkRead({ kind: 'graph', graph: g, w: 100, h: 100, ms: 0 } as never, new Doc().style, { smilesToMol: async () => null, molToSmiles: async () => 'FC(Cl)C(F)Cl' });
    expect(got.problems.join(' ')).toMatch(/without a wedge/);
    expect(got.problems.join(' ')).toMatch(/could not be confirmed/);
  });
});

describe('de49b1-1425 outside: possible stereocenter with an Et label and a drawn ethyl', () => {
  const place = (other: string) => {
    // the carbon of pentan-3-ol, Et and a drawn CH2CH3 on it, is no stereocenter (two ethyls; IUPAC
    // 2013 P-93.5.1.1.1); with a methyl instead, butan-2-ol's carbon is one
    const n = 5;
    const edges = Array.from({ length: n }, () => new Array<number>(n).fill(0));
    const link = (a: number, b: number) => { edges[a][b] = 1; edges[b][a] = 1; };
    link(0, 1); link(0, 2); link(0, 3); link(3, 4);
    const g: ReadGraph = { smiles: '', symbols: ['C', other, 'O', 'C', 'C'], coords: [[0, 0], [-1, 0], [0, -1], [1, 0], [2, 0]], edges, atomScores: new Array(n).fill(1), confidence: 1 };
    const d = new Doc();
    let problems: string[] = [];
    d.edit('Read', () => { problems = addReadAt(d, g, g.coords).problems; });
    return problems.join(' ');
  };
  it('gives no warning for two alike groups, one of them an abbreviation', () => {
    expect(place('[Et]')).not.toMatch(/possible stereocenter/);
    expect(place('C')).toMatch(/possible stereocenter/);
  });
});
