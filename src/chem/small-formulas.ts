/**
 * Small molecules and ions whose formulas are written as an ID can be (S4, TS2), so text that is one is no compound number.
 * Those that are as often an ID (S8, I2, P4, D2) are left out.
 */
export const SMALL_FORMULAS: ReadonlySet<string> = new Set(['H2', 'N2', 'O2', 'O3', 'CO2', 'CS2', 'CH4', 'NH3', 'ND3', 'PH3', 'NO2', 'SO2', 'SO3', 'SF4', 'SF6', 'BH3', 'BF3', 'PF3', 'PF5', 'NF3', 'CF4', 'CD4', 'CI4', 'UF6',
  'OF2', 'IF5', 'IF7', 'WF6', 'BF4', 'PF6', 'NH4', 'SO4', 'NO3', 'CO3', 'PO4']);
