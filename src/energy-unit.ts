// The unit molar energies are shown in, as Settings ▸ Analysis ▸ Energy unit says: Arrhenius and
// Eyring fits on charts (each chart can have its own) and the tables of conformers.

export type EnergyUnit = 'kJ/mol' | 'kcal/mol';
/** 'auto': each place in its own usual unit, fits in kJ/mol and conformers in kcal/mol. */
export type EnergyUnitPref = 'auto' | EnergyUnit;

export const energyUnitPrefs: { unit: EnergyUnitPref } = { unit: 'auto' };

export const isEnergyUnit = (v: unknown): v is EnergyUnit => v === 'kJ/mol' || v === 'kcal/mol';

/** The thermochemical calorie in joules, exact (ISO 80000-5:2007, annex C). */
export const J_PER_CAL = 4.184;

/** The unit of a chart's fit: its own when it has one, else the setting's. */
export const fitEnergyUnit = (own?: unknown): EnergyUnit =>
  (isEnergyUnit(own) ? own : energyUnitPrefs.unit === 'auto' ? 'kJ/mol' : energyUnitPrefs.unit);

/** The unit conformers' energies are shown in. */
export const conformerEnergyUnit = (): EnergyUnit => (energyUnitPrefs.unit === 'auto' ? 'kcal/mol' : energyUnitPrefs.unit);

/** An energy in kcal/mol (as the force field and the 3-D engine give it) as a number in `unit`. */
export const fromKcal = (kcal: number, unit: EnergyUnit): number => (unit === 'kJ/mol' ? kcal * J_PER_CAL : kcal);
