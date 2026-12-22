// @vitest-environment jsdom

// Chemistry leftovers of the outside patches (coordinators #1622): bridging ligands typed as labels, tin(II),
// spiro centers, isocyanides, ring charges, molfile bond fields and labels placed by hand.

import { describe, it, expect, beforeAll } from 'vitest';
import { createRequire } from 'node:module';
import { Doc } from '../src/model';
import { applyStyle } from '../src/drawing-styles';
import { ACS_1996 } from '../src/style';
import { formulaFromJson } from '../src/chem/formula';
import { headDonations } from '../src/chem/given-pairs';
import { isocyanideLabel, labelGraph } from '../src/chem/labels';
import { toMolfile } from '../src/chem/molfile';
import { readSpecies } from '../src/chem/species';
import { possibleStereocentres } from '../src/chem/stereo';
import { molfileQueryNotes, readMolfile } from '../src/io/chem-formats';
import { readCml } from '../src/io/cml';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);

function formula(molblock: string): string {
  const m = RDKit.get_mol(molblock);
  try { return m?.is_valid() ? formulaFromJson(m.get_json()).formula : 'INVALID'; } finally { m?.delete(); }
}

describe('a ligand typed as a label that bridges two metals', () => {
  const bridged = (label: string, metals = ['Pd', 'Pd']) => {
    const doc = new Doc();
    let id = 0;
    doc.edit('p', () => {
      id = doc.addAtom(14, 10, 6, { label }).id;
      metals.forEach((m, k) => doc.addBond(id, doc.addAtom(28 * k, 0, ({ Al: 13, Mg: 12 } as Record<string, number>)[m] ?? 46).id));
    });
    return { doc, id };
  };
  // (the ligand's own formula with the two metals: an X ligand to one and an L ligand to the other, Crabtree,
  // The Organometallic Chemistry of the Transition Metals, 6th ed., section 2.1)
  it.each([['SPh', 'C6H5Pd2S'], ['SMe', 'CH3Pd2S'], ['PPh2', 'C12H10PPd2'], ['SH', 'HPd2S'], ['OH', 'HOPd2'], ['OMe', 'CH3OPd2'], ['NMe2', 'C2H6NPd2']])('%s keeps its own hydrogens and gains none', (label, want) => {
    const { doc } = bridged(label);
    expect(formula(toMolfile(doc, doc.atoms.keys()).molblock)).toBe(want);
    expect(formula(toMolfile(doc, doc.atoms.keys(), '', { files: true }).molblock)).toBe(want);
  });
  // (the same with main-group metals, as in trimeric dimethylaluminum methoxide: the bridge has only its own hydrogens)
  it.each([['OMe', ['Al', 'Al'], 'CH3Al2O'], ['NMe2', ['Al', 'Al'], 'C2H6Al2N'], ['OMe', ['Mg', 'Mg'], 'CH3Mg2O'], ['SPh', ['Al', 'Al'], 'C6H5Al2S']] as const)('%s between %j gains no hydrogen', (label, metals, want) => {
    const { doc } = bridged(label, [...metals]);
    for (const files of [false, true]) expect(formula(toMolfile(doc, doc.atoms.keys(), '', { files }).molblock), String(files)).toBe(want);
  });
  it('SPh between Pd and AlMe2, and OMe between two AlMe2, have the drawn hydrogens only', () => {
    const between = (label: string, ends: string[]) => {
      const doc = new Doc();
      doc.edit('p', () => {
        const id = doc.addAtom(14, 10, 6, { label }).id;
        ends.forEach((m, k) => doc.addBond(id, m === 'Pd' ? doc.addAtom(28 * k, 0, 46).id : doc.addAtom(28 * k, 0, 6, { label: m }).id));
      });
      return [false, true].map((files) => formula(toMolfile(doc, doc.atoms.keys(), '', { files }).molblock));
    };
    expect(between('SPh', ['Pd', 'AlMe2'])).toEqual(['C8H11AlPdS', 'C8H11AlPdS']);
    expect(between('OMe', ['AlMe2', 'AlMe2'])).toEqual(['C5H15Al2O', 'C5H15Al2O']);
  });
  it('gives its pair to the transition metal beside an aluminum, and never along a wedged line', () => {
    const { doc, id } = bridged('SMe', ['Al', 'Pd']);
    const to = () => [...headDonations(doc, doc.atoms.get(id)!)].map((b) => { const x = doc.bonds.get(b)!; return doc.atoms.get(x.a1 === id ? x.a2 : x.a1)!.z; });
    expect(to()).toEqual([46]);
    const pd = [...doc.bonds.values()].find((b) => [b.a1, b.a2].some((x) => doc.atoms.get(x)!.z === 46))!;
    doc.edit('w', () => { doc.updateBond(pd.id, { display: 'wedge' }); });
    expect(to()).toEqual([13]);
  });
  it('on one metal is an ordinary bond', () => {
    const { doc, id } = bridged('SPh', ['Pd']);
    expect(headDonations(doc, doc.atoms.get(id)!).size).toBe(0);
  });
});

describe('tin(II)', () => {
  it('HSnSnH has a single bond, as HPbPbH does', () => {
    // (ArSnSnAr has a long, bent bond and a lone pair on each tin: P. P. Power, Chem. Rev. 1999, 99, 3463)
    const orders = (t: string) => readSpecies(t)?.graph.bonds.map((b) => b.order);
    expect(orders('HSnSnH')).toEqual([1]);
    expect(orders('H2SnSnH2')).toEqual([2]);
    expect(orders('H3SnSnH3')).toEqual([1]);
    expect(orders('HSiSiH')).toEqual([3]);
    expect(orders('HSnSiH')).toEqual([3]);
  });
});

describe('a spiro atom in the ring', () => {
  it('8-methyl-1-oxaspiro[4.5]decane has two centers, its cis and trans', () => {
    const doc = new Doc();
    let c8 = 0, c5 = 0;
    doc.edit('p', () => {
      const at = (x: number, y: number, z = 6) => doc.addAtom(x, y, z).id;
      const six = [0, 1, 2, 3, 4, 5].map((k) => at(14 * Math.cos(Math.PI + k * Math.PI / 3), 14 * Math.sin(Math.PI + k * Math.PI / 3)));
      const five = [six[3], at(24, 10, 8), at(36, 6), at(36, -6), at(24, -10)];
      six.forEach((x, k) => doc.addBond(x, six[(k + 1) % 6]));
      five.forEach((x, k) => doc.addBond(x, five[(k + 1) % 5]));
      doc.addBond(six[0], at(-28, 0));
      [c8, c5] = [six[0], six[3]];
    });
    expect([...possibleStereocentres(doc, doc.atoms.keys())].sort()).toEqual([c8, c5].sort());
  });
  it('2-methyl-1-oxaspiro[4.5]decane has one, the carbon with the methyl', () => {
    // (the cyclohexane's two branches are alike and it has no group of its own, so C5 is no center)
    const doc = new Doc();
    let c2 = 0;
    doc.edit('p', () => {
      const at = (x: number, y: number, z = 6) => doc.addAtom(x, y, z).id;
      const six = [0, 1, 2, 3, 4, 5].map((k) => at(14 * Math.cos(Math.PI + k * Math.PI / 3), 14 * Math.sin(Math.PI + k * Math.PI / 3)));
      const five = [six[3], at(24, 10, 8), at(36, 6), at(36, -6), at(24, -10)];
      six.forEach((x, k) => doc.addBond(x, six[(k + 1) % 6]));
      five.forEach((x, k) => doc.addBond(x, five[(k + 1) % 5]));
      doc.addBond(five[2], at(48, 14));
      c2 = five[2];
    });
    expect([...possibleStereocentres(doc, doc.atoms.keys())]).toEqual([c2]);
  });
});

describe('an amine with a carbon after its N is no isocyanide', () => {
  it('MeHNC, PhHNC and CNHMe have a hydrogen on the N', () => {
    for (const l of ['MeHNC', 'PhHNC', 'CNHMe', '(CH3)HNC']) expect(isocyanideLabel(l), l).toBe(false);
  });
  it('MeNC, C2H5NC, H3CNC and CNPh still are', () => {
    for (const l of ['MeNC', 'C2H5NC', 'H3CNC', 'tBuNC', 'CNMe', 'CNPh']) expect(isocyanideLabel(l), l).toBe(true);
    expect(labelGraph('MeNC', 1)).not.toBeNull();
  });
});

describe('a cyclopentadiene ring with a charged acid on it', () => {
  it('the − of a carboxylate label does not count as the ring\'s', () => {
    // (a cyclopentadienide has one charged ring carbon; the acid's − is on its oxygen, so the ring atom gives nothing)
    const ring = (label: string) => {
      const doc = new Doc();
      let ids: number[] = [];
      doc.edit('p', () => {
        ids = [0, 1, 2, 3, 4].map((k) => doc.addAtom(12 * Math.cos(k * 1.2566), 12 * Math.sin(k * 1.2566), 6, k ? {} : { label, charge: -1 }).id);
        ids.forEach((x, k) => doc.addBond(x, ids[(k + 1) % 5], 1.5));
      });
      return doc.inOddAromaticRing(ids[2]);
    };
    expect(ring('CMe')).toBe(false);
    expect(ring('CCO2')).toBe(true);
  });
});

describe('bond fields of a molfile', () => {
  const atom = (x: number, s: string) => `${x.toFixed(4).padStart(10)}    0.0000    0.0000 ${s.padEnd(3)} 0  0  0  0  0  0  0  0  0  0  0  0`;
  const mol = (bond: string) => ['', '', '', '  2  1  0  0  0  0  0  0  0  0999 V2000', atom(0, 'C'), atom(1.5, 'N'), bond, 'M  END'].join('\n');
  // (BIOVIA CTfile Formats 2020, bond block: 111222tttsssxxxrrrccc, sss 1 up, 6 down; rrr 1 ring, 2 chain)
  it('a ring or chain mark (rrr, TOPO=) is said to be left out', () => {
    expect(molfileQueryNotes([mol('  1  2  1  0  0  1  0')])).toEqual([expect.stringMatching(/^1 bond marked as in a ring or not in a ring was read without the mark/)]);
    expect(molfileQueryNotes([mol('  1  2  1  0  0  0  0')])).toEqual([]);
    const v3 = (topo: string) => ['', '', '', '  0  0  0     0  0            999 V3000', 'M  V30 BEGIN CTAB', 'M  V30 COUNTS 2 1 0 0 0', 'M  V30 BEGIN ATOM', 'M  V30 1 C 0 0 0 0', 'M  V30 2 N 1.5 0 0 0', 'M  V30 END ATOM', 'M  V30 BEGIN BOND', `M  V30 1 1 1 2${topo}`, 'M  V30 END BOND', 'M  V30 END CTAB', 'M  END'].join('\n');
    expect(molfileQueryNotes([v3(' TOPO=2')])).toHaveLength(1);
    expect(molfileQueryNotes([v3('')])).toEqual([]);
  });
  it('a wedge on a 1½ bond is kept', () => {
    expect(readMolfile(mol('  1  2  4  1  0  0  0'))!.bonds[0]).toMatchObject({ order: 1.5, stereo: 'wedge' });
    expect(readMolfile(mol('  1  2  4  6  0  0  0'))!.bonds[0]).toMatchObject({ order: 1.5, stereo: 'hash' });
    expect(readMolfile(mol('  1  2  2  1  0  0  0'))!.bonds[0].stereo).toBeUndefined();
  });
  it('and in CML, as Marvin and Chem4Word write it', () => {
    const cml = (order: string, st: string) => readCml(`<cml xmlns="http://www.xml-cml.org/schema"><molecule id="m1"><atomArray><atom id="a1" elementType="C" x2="0" y2="0"/><atom id="a2" elementType="N" x2="20" y2="0"/></atomArray><bondArray><bond id="b1" atomRefs2="a1 a2" order="${order}">${st}</bond></bondArray></molecule></cml>`)?.bonds[0]?.display;
    expect(cml('A', '<bondStereo convention="MDL" conventionValue="1"/>')).toBe('wedge');
    expect(cml('A', '<bondStereo dictRef="cml:H"/>')).toBe('hashWedge');
    expect(cml('D', '<bondStereo convention="MDL" conventionValue="1"/>')).toBe('solid');
  });
});

describe('applying a drawing style', () => {
  it('scales R/S, E/Z and number labels placed by hand with their structure', () => {
    const doc = new Doc();
    let a = 0, b = 0;
    doc.edit('p', () => {
      a = doc.addAtom(0, 0, 6, { stereoLabel: { dx: 6, dy: -8, size: 7 }, numberLabel: { dx: -4, dy: 4, size: 6 } } as never).id;
      b = doc.addBond(a, doc.addAtom(doc.style.bondLength, 0, 6).id, 2).id;
      doc.updateBond(b, { stereoLabel: { dx: 2, dy: 10, size: 7 } } as never);
    });
    const next = { ...ACS_1996, bondLength: 2 * doc.style.bondLength };
    doc.edit('style', () => applyStyle(doc, next, 'restyle'));
    expect(doc.atoms.get(a)!.stereoLabel).toMatchObject({ dx: 12, dy: -16, size: 14 });
    expect(doc.atoms.get(a)!.numberLabel).toMatchObject({ dx: -8, dy: 8, size: 12 });
    expect(doc.bonds.get(b)!.stereoLabel).toMatchObject({ dx: 4, dy: 20, size: 14 });
    doc.undo();
    expect(doc.atoms.get(a)!.stereoLabel).toMatchObject({ dx: 6, dy: -8, size: 7 });
  });
});
