// @vitest-environment jsdom
//
// Chemistry file mediums from the outside review of [B]'s staging PR #1109 (coordinators #1148):
// the crystal molecule list's formula for a molecule only partly there, and an energy diagram with
// absolute energies kept on reopening a CDXML file.
import { describe, expect, it } from 'vitest';
import { formulaOf } from '../src/ui/crystal-dialog';
import { soundShapeField } from '../src/io/clip-check';
import { ENERGY_DEFAULTS, ENERGY_PRESETS } from '../src/design/energy';

describe('Crystal Structure ▸ a molecule only partly there', () => {
  it('is listed with its whole formula', () => {
    // methanol, CH4O, and water, H2O (textbook formulas), as solvents only partly there
    const meoh = ['C', 'O', 'H', 'H', 'H', 'H'].map((el) => ({ el, occ: 0.5 }));
    expect(formulaOf(meoh)).toBe('CH4O');
    // water, H2O, at 0.4 occupancy
    expect(formulaOf(['O', 'H', 'H'].map((el) => ({ el, occ: 0.4 })))).toBe('H2O');
    // (a molecule with one site shared between two atoms keeps counting that site once)
    expect(formulaOf([{ el: 'C' }, { el: 'Cl', occ: 0.6 }, { el: 'Cl', occ: 0.4 }])).toBe('CCl');
    // (one orientation of a disordered water, part 1 at 0.6, is still H2O; both orientations in one molecule count once)
    expect(formulaOf(['O', 'H', 'H'].map((el) => ({ el, part: '1', occ: 0.6 })))).toBe('H2O');
    expect(formulaOf([...['O', 'H', 'H'].map((el) => ({ el, part: '1', occ: 0.5 })), ...['O', 'H', 'H'].map((el) => ({ el, part: '2', occ: 0.5 }))])).toBe('H2O');
    // (a site shared by two elements stays the larger share's)
    expect(formulaOf([{ el: 'Cl', occ: 0.6 }, { el: 'Br', occ: 0.4 }])).toBe('Cl');
  });
});

describe('Crystal Structure ▸ a disordered molecule partly there', () => {
  // water, H2O (textbook formula)
  it('counts a water disordered over two orientations with no disorder-group column once', () => {
    // (each orientation half there, the two O sites 0.6 Å apart, closer than any bond between two O atoms;
    // O–H 0.96 Å, H–O–H 104.5°, the textbook water geometry)
    const one = (dx: number, flip: number) => [
      { el: 'O', occ: 0.5, xyz: [dx, 0, 0] },
      { el: 'H', occ: 0.5, xyz: [dx + 0.76, 0.59 * flip, 0] },
      { el: 'H', occ: 0.5, xyz: [dx - 0.76, 0.59 * flip, 0] },
    ];
    expect(formulaOf([...one(0, 1), ...one(0.6, -1)])).toBe('H2O');
    // (and with no positions kept: six atoms all half there, two of each, read as two orientations)
    expect(formulaOf(['O', 'H', 'H', 'O', 'H', 'H'].map((el) => ({ el, occ: 0.5 })))).toBe('H2O');
    // (one water half there, with positions, is still H2O)
    expect(formulaOf(one(0, 1))).toBe('H2O');
  });

  it('counts a water disordered over two orientations whose O sites sit 1.0 to 1.7 Å apart once', () => {
    // (each orientation half there; O–H 0.96 Å, H–O–H 104.5°, the textbook water geometry; the second turned over)
    const one = (dx: number, flip: number) => [
      { el: 'O', occ: 0.5, xyz: [dx, 0, 0] },
      { el: 'H', occ: 0.5, xyz: [dx + 0.76, 0.59 * flip, 0] },
      { el: 'H', occ: 0.5, xyz: [dx - 0.76, 0.59 * flip, 0] },
    ];
    for (const dx of [1.05, 1.2, 1.5, 1.7]) expect(formulaOf([...one(0, 1), ...one(dx, -1)]), `O sites ${dx} Å apart`).toBe('H2O');
    // (ethanol, C2H6O, half there, with its own geometry: C–C 1.52, C–O 1.43 Å, is still scaled up whole)
    const ethanol = [
      { el: 'C', xyz: [0, 0, 0] }, { el: 'C', xyz: [1.52, 0, 0] }, { el: 'O', xyz: [2.0, 1.35, 0] },
      { el: 'H', xyz: [-0.36, -1.03, 0] }, { el: 'H', xyz: [-0.36, 0.51, 0.89] }, { el: 'H', xyz: [-0.36, 0.51, -0.89] },
      { el: 'H', xyz: [1.88, -0.51, 0.89] }, { el: 'H', xyz: [1.88, -0.51, -0.89] }, { el: 'H', xyz: [2.96, 1.35, 0] },
    ].map((a) => ({ ...a, occ: 0.5 }));
    expect(formulaOf(ethanol)).toBe('C2H6O');
  });

  it('counts a half-there molecule with two disorder regions whole', () => {
    // chloromethanol, ClCH2OH, CH3ClO (PubChem, chloromethanol), half there: its O (with its H) over parts 1 and 2,
    // its Cl over parts 3 and 4, each region adding up to the molecule's half
    const atoms = [
      { el: 'C', occ: 0.5 }, { el: 'H', occ: 0.5 }, { el: 'H', occ: 0.5 },
      { el: 'O', part: '1', occ: 0.3 }, { el: 'H', part: '1', occ: 0.3 }, { el: 'O', part: '2', occ: 0.2 }, { el: 'H', part: '2', occ: 0.2 },
      { el: 'Cl', part: '3', occ: 0.25 }, { el: 'Cl', part: '4', occ: 0.25 },
    ];
    expect(formulaOf(atoms)).toBe('CH3ClO');
  });

  it('still counts a half-there halogen molecule whole, and reads two half-there O sites with no H as one O', () => {
    // iodine, I2, I–I 2.666 Å (CRC Handbook, bond lengths): a half-there I2 is still I2
    expect(formulaOf([{ el: 'I', occ: 0.5, xyz: [0, 0, 0] }, { el: 'I', occ: 0.5, xyz: [2.666, 0, 0] }])).toBe('I2');
    // (a water's O over two places 1.3 Å apart, its H not found: one O, not O2)
    const notes: string[] = [];
    expect(formulaOf([{ el: 'O', occ: 0.5, xyz: [0, 0, 0] }, { el: 'O', occ: 0.5, xyz: [1.3, 0, 0] }], notes)).toBe('O');
    // (with a note saying so, as a half-there O2 would look the same)
    expect(notes.join(' ')).toMatch(/one O atom over 2 places/);
    // fluorine, F2, F–F 1.412 Å (CRC Handbook, bond lengths): a half-there F2 is still F2
    expect(formulaOf([{ el: 'F', occ: 0.5, xyz: [0, 0, 0] }, { el: 'F', occ: 0.5, xyz: [1.412, 0, 0] }])).toBe('F2');
    // (an O with a C, half there, methanol's heavy atoms with no H found: still scaled whole)
    expect(formulaOf([{ el: 'C', occ: 0.5, xyz: [0, 0, 0] }, { el: 'O', occ: 0.5, xyz: [1.43, 0, 0] }])).toBe('CO');
  });

  it('counts a half-there water whose H atoms are split over two disorder parts whole', () => {
    // (O at 0.5 outside a part; each H split over parts 1 and 2, a quarter each)
    const atoms = [
      { el: 'O', occ: 0.5 },
      ...['1', '1', '2', '2'].map((part) => ({ el: 'H', part, occ: 0.25 })),
    ];
    expect(formulaOf(atoms)).toBe('H2O');
  });
});

describe('Energy diagram ▸ absolute energies past a million', () => {
  it('is kept on reading it back', () => {
    // (an illustrative absolute energy in kJ/mol, of the size a molecule of a few dozen atoms has)
    const data = { ...ENERGY_DEFAULTS, ...ENERGY_PRESETS[0].data, paths: [{ name: '', color: '#000000', points: [{ label: 'SM', g: -2_500_000 }, { label: 'TS‡', g: -2_499_900 }] }] };
    expect(soundShapeField('energy', data)).toBe(true);
    // (a value that isn't a number still isn't)
    expect(soundShapeField('energy', { ...data, paths: [{ name: '', color: '#000000', points: [{ label: 'SM', g: Infinity }] }] })).toBe(false);
    // (nor one so large two of them can't be told apart by their difference)
    expect(soundShapeField('energy', { ...data, paths: [{ name: '', color: '#000000', points: [{ label: 'SM', g: 1e308 }, { label: 'P', g: -1e308 }] }] })).toBe(false);
  });
});
