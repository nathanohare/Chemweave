// @vitest-environment jsdom
//
// V02-39 and V02-40: a site shared by two elements is one atom (CIF core dictionary, _atom_site_occupancy: the fraction of the
// atom type at the site; the fractions at one site add up to at most 1). A lone site shared 50:50 was listed as BrCl, and so was
// one whose occupancies are missing or add up to more than one atom.
import { describe, expect, it, vi } from 'vitest';

vi.mock('../src/fonts', () => ({ FONT_GROUPS: [] }));
import { readCif } from '../src/chem/cif';
import { crystalFromBlock, formulaOf, moleculeFormula } from '../src/ui/crystal-dialog';

const CELL = 20;
const at = (label: string, el: string, xyz: number[], occ?: number) => `${label} ${el} ${xyz.map((v) => (0.5 + v / CELL).toFixed(5)).join(' ')}${occ === undefined ? '' : ` ${occ}`}`;
function formula(rows: string[], occupancy = true): { formula: string; notes: string } {
  const [block] = readCif(`data_x\n_cell_length_a ${CELL}\n_cell_length_b ${CELL}\n_cell_length_c ${CELL}\n_cell_angle_alpha 90\n_cell_angle_beta 90\n_cell_angle_gamma 90\nloop_\n_atom_site_label\n_atom_site_type_symbol\n_atom_site_fract_x\n_atom_site_fract_y\n_atom_site_fract_z\n${occupancy ? '_atom_site_occupancy\n' : ''}${rows.join('\n')}\n`);
  const c = crystalFromBlock(block);
  const notes: string[] = [];
  return { formula: moleculeFormula(c.atoms, c.sharedSites, notes), notes: notes.join(' ') };
}
// a phenyl ring in the xy plane with a halogen site on C1: chlorobenzene C6H5Cl (PubChem CID 7964), bromobenzene C6H5Br (CID 7961)
const ring = Array.from({ length: 6 }, (_, k) => [1.39 * Math.cos(k * Math.PI / 3), 1.39 * Math.sin(k * Math.PI / 3), 0]);
const phenyl = (occ?: number) => [...ring.map((p, k) => at(`C${k + 1}`, 'C', p, occ)), ...ring.slice(1).map((p, k) => at(`H${k + 2}`, 'H', p.map((v) => v * 1.78), occ))];
const X = [3.2, 0, 0];

describe('a molecule that is only a shared site', () => {
  it('is one atom at 50:50, or shared three ways', () => {
    for (const [a, b] of [['Cl', 'Br'], ['Br', 'Cl']]) expect(formula([at('X1', a, X, 0.5), at('X2', b, X, 0.5)]).formula).toMatch(/^(?:Cl|Br)$/);
    expect(formulaOf([{ el: 'Cl', occ: 0.5, xyz: X }, { el: 'Br', occ: 0.5, xyz: X }])).toMatch(/^(?:Cl|Br)$/);
    expect(formulaOf([{ el: 'Fe', occ: 1 / 3, xyz: X }, { el: 'Co', occ: 1 / 3, xyz: X }, { el: 'Ni', occ: 1 / 3, xyz: X }])).toMatch(/^(?:Fe|Co|Ni)$/);
  });
});

describe('a shared site whose occupancies do not come to one atom', () => {
  it('counts as the atom drawn there when the file gives none', () => {
    expect(formula([...phenyl(), at('Cl1', 'Cl', X), at('Br1', 'Br', X)], false).formula).toMatch(/^C6H5(?:Cl|Br)$/);
    expect(formula([at('Cl1', 'Cl', X), at('Br1', 'Br', X)], false).formula).toMatch(/^(?:Cl|Br)$/);
  });
  it('and when they add up to more than one, or one is whole', () => {
    expect(formula([...phenyl(1), at('Cl1', 'Cl', X, 0.55), at('Br1', 'Br', X, 0.6)]).formula).toBe('C6H5Br');
    expect(formula([...phenyl(1), at('Cl1', 'Cl', X, 1), at('Br1', 'Br', X, 0.1)]).formula).toBe('C6H5Cl');
  });
  it('is one atom beside a molecule only half there, its two elements a little apart', () => {
    for (const occ of [0.5, 0.6]) {
      const near = [3.32, 0, 0];
      expect(formula([...phenyl(occ), at('Cl1', 'Cl', X, occ / 2), at('Br1', 'Br', near, occ / 2)]).formula).toBe('C6H5Cl');
      const atoms = [...ring.map((xyz) => ({ el: 'C', occ, xyz })), ...ring.slice(1).map((p) => ({ el: 'H', occ, xyz: p.map((v) => v * 1.78) }))];
      expect(formulaOf([...atoms, { el: 'Cl', occ: occ / 2, xyz: X }, { el: 'Br', occ: occ / 2, xyz: near }])).toBe('C6H5Cl');
      expect(formula([...phenyl(occ), at('Cl1', 'Cl', X, occ / 2), at('Br1', 'Br', X, occ / 2)]).formula).toBe('C6H5Cl');
    }
    // (two orientations with one place each for the C atoms are still told apart: each C with more bonds than it makes)
    const turned = ring.map((p) => [p[0], p[1], p[2] + 1.1]);
    expect(formulaOf([...ring, ...turned].map((xyz) => ({ el: 'C', occ: 0.5, xyz })))).toBe('C6');
  });
  it('while shares that do are given to their elements as before', () => {
    expect(formula([...phenyl(1), at('Cl1', 'Cl', X, 0.7), at('Br1', 'Br', X, 0.3)]).formula).toBe('C6H5Cl');
  });
});
