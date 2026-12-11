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
