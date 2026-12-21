// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { atomLabelGraph } from '../src/chem/labels';
import { chargedGroupSmiles, groupLabel, type NewmanMol } from '../src/chem/newman';
import { groupedIons, readSpecies } from '../src/chem/species';
import { textRuns } from '../src/chem/arrow-text';
import { withSalts } from '../src/library/structures';
import { buildVariant, genericSites } from '../src/chem/markush';
import { drawingMolfileToKeep, readMolfile } from '../src/io/chem-formats';

describe('isotopes on projection groups', () => {
  it('keeps deuterium as explicit hydrogen atoms', () => {
    // IUPAC Red Book 2005, IR-3.3, isotope notation. OpenSMILES 3.1.1, bracket atoms.
    const m: NewmanMol = {
      atoms: [{ z: 6, charge: 0 }, { z: 7, charge: 1 }, ...Array.from({ length: 3 }, () => ({ z: 1, charge: 0, mass: 2 }))],
      bonds: [{ a: 0, b: 1, order: 1 }, ...[2, 3, 4].map((b) => ({ a: 1, b, order: 1 }))],
    };
    expect(groupLabel(m, 1, 0)).toBe('ND3+');
    const group = chargedGroupSmiles(m, 1, 0);
    expect(group).toBe('[N+]([2H])([2H])[2H]');
    const g = atomLabelGraph({ group })!;
    expect(g.atoms.filter((a) => a.z === 1 && a.iso === 2)).toHaveLength(3);
  });

  it('shows and retains an isotope on a neutral group', () => {
    // IUPAC Red Book 2005, IR-3.3, isotope notation. OpenSMILES 3.1.1.
    for (const [z, mass, n, label, smiles] of [[6, 13, 3, '¹³CH3', '[13CH3]'], [7, 15, 2, '¹⁵NH2', '[15NH2]']] as const) {
      const m: NewmanMol = {
        atoms: [{ z: 6, charge: 0 }, { z, mass, charge: 0 }, ...Array.from({ length: n }, () => ({ z: 1, charge: 0 }))],
        bonds: [{ a: 0, b: 1, order: 1 }, ...Array.from({ length: n }, (_, i) => ({ a: 1, b: i + 2, order: 1 }))],
      };
      expect(groupLabel(m, 1, 0)).toBe(label);
      expect(chargedGroupSmiles(m, 1, 0)).toBe(smiles);
    }
  });
});

describe('text and grouped ions', () => {
  it('pairs free bonds on atoms with written hydrogens', () => {
    // Greenwood & Earnshaw, Chemistry of the Elements, 2nd ed., chs. 7 and 10,
    // aluminum(III) and lead(IV). The input exercises the condensed-formula reader.
    for (const formula of ['CH2PbH2', 'CH2AlH']) {
      expect(readSpecies(formula)?.graph.bonds.map((b) => b.order), formula).toEqual([2]);
    }
  });

  it('uses charged components, excluding a neutral structure in the same group', () => {
    // CRC Handbook of Chemistry and Physics, 97th ed., sodium and potassium chlorides.
    const d = new Doc();
    const [carbon, na, cl] = d.edit('Draw', () => {
      const carbon = d.addAtom(0, 0, 6, { grp: 1 });
      const na = d.addAtom(40, 0, 11, { charge: 1, grp: 1 });
      const cl = d.addAtom(60, 0, 17, { charge: -1, grp: 1 });
      d.addCaption({ x: 80, y: 0, runs: textRuns('K+'), justify: 'left', grp: 1 });
      d.addCaption({ x: 100, y: 0, runs: textRuns('Cl−'), justify: 'left', grp: 1 });
      return [carbon.id, na.id, cl.id];
    });
    expect(groupedIons(d, [carbon])).toEqual([]);
    expect(groupedIons(d, [na, cl])).toHaveLength(2);
    expect(withSalts(d, [{ atoms: [na, cl] }])[0].ions).toHaveLength(2);
  });

  it('keeps enough copies of a counterion to balance the exported charge', () => {
    // CRC Handbook of Chemistry and Physics, 97th ed., aluminum chloride, AlCl₃.
    const d = new Doc();
    d.edit('Draw', () => {
      d.addAtom(0, 0, 13, { charge: 3 });
      for (const x of [20, 40]) d.addCaption({ x, y: 0, runs: textRuns('Cl−'), justify: 'left' });
    });
    const atoms = readMolfile(drawingMolfileToKeep(d))!.atoms;
    expect(atoms).toHaveLength(4);
    expect(atoms.reduce((q, a) => q + (a.charge ?? 0), 0)).toBe(0);
    expect(d.captions.size).toBe(2);
  });
});

it('substitutes R groups inside labels together, including hydrogen', () => {
  // IUPAC Blue Book 2013, P-62, substituted amines.
  const d = new Doc();
  const a = d.edit('Draw', () => d.addAtom(0, 0, 7, { label: 'NR1R2' }));
  const sites = genericSites(d, [a.id]);
  expect(sites.map((s) => s.kind === 'rgroup' && s.label)).toEqual(['R1', 'R2']);
  const variant = buildVariant(d, [a.id], sites, ['H', 'Me']);
  expect(variant.atoms.get(a.id)?.label).toBe('NHMe');
  expect(d.atoms.get(a.id)?.label).toBe('NR1R2');
});
