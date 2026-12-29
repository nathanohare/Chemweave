// Labels far longer than any real one, of each abbreviation over and over, open quickly (tests/growth.ts).
import { NICKNAMES } from '../src/chem/labels';
import { checkGrowth } from './growth-suite';

checkGrowth(['label'], [...new Set([...Object.keys(NICKNAMES), 'C', 'CH2', 'C6H4', 'CO', 'H', 'H2O', 'Cl', 'NH4', 'O', 'O2S2', 'SO4', '+'])].filter((u) => !/[<&]/.test(u)));
