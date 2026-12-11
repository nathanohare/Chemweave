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
    // methanol, CH4O, as a solvent at half occupancy
    const meoh = ['C', 'O', 'H', 'H', 'H', 'H'].map((el) => ({ el, occ: 0.5 }));
    expect(formulaOf(meoh)).toBe('CH4O');
    // water, H2O, at 0.4 occupancy
    expect(formulaOf(['O', 'H', 'H'].map((el) => ({ el, occ: 0.4 })))).toBe('H2O');
    // (a molecule with one site shared between two atoms keeps counting that site once)
    expect(formulaOf([{ el: 'C' }, { el: 'Cl', occ: 0.6 }, { el: 'Cl', occ: 0.4 }])).toBe('CCl');
  });
});

describe('Energy diagram ▸ absolute energies past a million', () => {
  it('is kept on reading it back', () => {
    // (absolute energies in kJ/mol: a molecule of some size is millions of kJ/mol below its separated nuclei and electrons)
    const data = { ...ENERGY_DEFAULTS, ...ENERGY_PRESETS[0].data, paths: [{ name: '', color: '#000000', points: [{ label: 'SM', g: -2_500_000 }, { label: 'TS‡', g: -2_499_900 }] }] };
    expect(soundShapeField('energy', data)).toBe(true);
    // (a value that isn't a number still isn't)
    expect(soundShapeField('energy', { ...data, paths: [{ name: '', color: '#000000', points: [{ label: 'SM', g: Infinity }] }] })).toBe(false);
  });
});
