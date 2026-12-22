// Make Editable: a semicolon after a formula in a scheme's conditions is punctuation, not a subscript.
import { describe, expect, it } from 'vitest';
import { chemWord } from '../src/recognise/scheme-extras';

describe('a semicolon in the conditions read from a picture', () => {
  it('stays after a formula that is whole, so water and DMSO stay water and DMSO', () => {
    for (const w of ['H2O;', 'THF/H2O;', 'DMSO;', 'Et2O;', 'Ac2O;', 'MeO;', 'SPh;', 'H2O;;', 'H2O;MeOH', 'DMSO;H2O', 'Me2CO;', 'Boc2O;']) expect(chemWord(w)).toBe(w);
    // (the subscript of water read as a comma is still put right)
    expect(chemWord('THF/H,O;')).toBe('THF/H2O;');
    expect(chemWord('H,0;')).toBe('H2O;');
  });

  it('stays between two solvents or reagents with no space after it', () => {
    // (a cyanoborohydride has three H and a CN)
    for (const w of ['NaBH;CN', 'NaBH,CN']) expect(chemWord(w)).toBe('NaBH3CN');
    for (const w of ['THF;H2O', 'MeOH;H2O', 'DMF;K2CO3', 'EtOH;(Boc)2O']) expect(chemWord(w)).toBe(w);
    // (the carbonate's 3, not a 2: PubChem CID 11430, potassium carbonate, CK2O3)
    expect(chemWord('K2CO;H2O')).toBe('K2CO3H2O');
  });

  it('is the 3 of a formula that is nothing without it', () => {
    // PubChem CID 14915, chromium trioxide, CrO3; CID 11430, potassium carbonate, CK2O3; CID 10796, caesium
    // carbonate, CCs2O3; CID 516892, sodium bicarbonate, CHNaO3; CID 11776, triphenylphosphine, C18H15P;
    // CID 11979704, tetrakis(triphenylphosphine)palladium(0), C72H60P4Pd
    const cases: [string, string][] = [
      ['CrO;', 'CrO3'], ['K2CO;', 'K2CO3'], ['K,CO;', 'K2CO3'], ['Cs,CO;', 'Cs2CO3'], ['K,CO;;', 'K2CO3;'], ['K,CO;,', 'K2CO3,'],
      ['NaHCO;', 'NaHCO3'], ['PPh;', 'PPh3'], ['Pd(PPh;)4', 'Pd(PPh3)4'], ['DMF/K,CO;', 'DMF/K2CO3'], ['Ph;P', 'Ph3P'], ['Et;N', 'Et3N'],
    ];
    for (const [read, meant] of cases) expect(chemWord(read), read).toBe(meant);
  });
});
