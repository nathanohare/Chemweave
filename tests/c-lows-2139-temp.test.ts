// A temperature at which water is lost or a glass softens is no melting point (coordinators issue 2139). The texts are made here, in
// the ways sources write them; the temperatures expected are the ones written in them. Outside fact used:
// - A glass transition is not a melting: IUPAC Compendium of Chemical Terminology, "glass-transition temperature".
import { describe, expect, it } from 'vitest';
import { readMeltingPoint } from '../src/chem/bench';
import { tempCell } from '../src/kb/compounds';

/** The melting point the Analysis panel and the Physical Constants table read. */
const both = (t: string): (number | null)[] => {
  const v = tempCell(t)?.value;
  return [readMeltingPoint([t])?.c ?? null, v === null || v === undefined ? null : Number(v)];
};

describe('the loss of water or a glass transition', () => {
  it('is no melting point', () => {
    for (const t of ['Loses 2H2O at 120 °C', 'Dehydrates at 120 °C', 'Glass transition temperature: 105 °C', '105 °C (Tg)', '120 °C (−2H2O)', 'Becomes anhydrous at 200 °C', '120 °C (248 °F) (loses water)', 'Loses two molecules of water at 120 °C', '262-325 °F (Loses H2O)', 'Tg: -125 °C; flash point: 315 °C', '120 °C (loses 2H2O); 1.9 g/cm3 (20 °C)']) expect(both(t), t).toEqual([null, null]);
  });
  it('gives way to the melting point after it', () => {
    for (const t of ['Loses 2H2O at 120 °C; mp 962 °C', '120 °C (loses H2O); 962 °C', 'Loses water of crystallization at 120 °C; melts at 962 °C', 'Tg 105 °C; mp 962 °C']) expect(both(t), t).toEqual([962, 962]);
  });
  it('leaves a melting point beside it alone', () => {
    // (a form's name and thermogravimetry, TG, are no such change)
    for (const t of ['34 °C (anhydrous)', '34 °C /ANHYDROUS/', '34 °C (anhydrous); 20 °C (dihydrate)', '34 °C (dehydrated salt)', '34 °C (Tg 15)', 'TG: 34 °C', '34 °C, with loss of water of crystallization', '34 °C (loses 10H2O at 100 °C)', 'Melting point: 34 °C (dehydrates)', 'Melts at 34 °C; loses 5H2O at 100 °C', 'MP: 34 °C, loses water at 100 °C']) expect(both(t), t).toEqual([34, 34]);
  });
  it('leaves a temperature it decomposes at alone', () => {
    expect(readMeltingPoint(['Decomposes at 200 °C with loss of water'])).toEqual({ c: 200, how: 'decomposes' });
    for (const t of ['Loses 5H2O at 150 °C, decomposes at 650 °C', 'Glass transition 105 °C. Decomposes at 650 °C']) expect(tempCell(t)?.value, t).toBe(650);
  });
});
