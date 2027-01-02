// Import SI: the eluent's ratio or another value is not the compound's ee or er.
// The texts are made up, of textbook compounds, and only read back (no source needed: read as printed).
import { describe, expect, it } from 'vitest';
import { parseMarkup } from '../src/si/markup';
import * as I from '../src/si/si-import';
import * as Rd from '../src/si/si-import-read';

const para = (markup: string): Rd.Para => ({ ...Rd.newPara(Rd.mergeRuns(parseMarkup(markup)[0]?.runs ?? [])) });
const DATA = 'White solid (20 mg, 50%). 1H NMR (400 MHz, CDCl3) δ 7.40 (m, 5H), 2.10 (s, 3H).';

describe('an ee or er', () => {
  it('is never the ratio of the eluent in the same sentence', () => {
    const how = 'Chiralpak AD-H, n-hexane/i-PrOH = 90:10, 1.0 mL/min, 254 nm';
    for (const s of [`The enantiomeric excess was determined by HPLC analysis (${how}): tR = 9.1 min (major), 12.0 min (minor).`, `The enantiomeric ratio was determined by HPLC (${how}).`, 'The enantiomeric ratio was determined by HPLC on Chiralpak AD-H, hexane/i-PrOH = 90:10.', 'The enantiomeric excess was determined by HPLC, n-hexane/i-PrOH (v/v) = 90:10.', 'The enantiomeric excess was determined by HPLC with a mobile phase of 90:10 hexane/i-PrOH.']) expect(I.parseEe(s).value, s).toBeUndefined();
    for (const [s, v] of [[`The enantiomeric excess was determined by HPLC (${how}) to be 95%.`, '95% ee'], [`The enantiomeric ratio was determined to be 97:3 by HPLC (${how}).`, '97:3 er'], ['Enantiomeric excess: 95%.', '95% ee'], ['The enantiomeric ratio R:S was 97:3.', '97:3 er (R/S)'], ['The enantiomeric ratio of 3a/ent-3a was 97:3.', undefined], ['The enantiomeric excess was determined by HPLC using n-hexane/i-PrOH = 90:10 to be 95%.', undefined], ['The enantiomeric excess was determined by HPLC at 1 mL/min to be 95%.', undefined], ['The enantiomeric excess determined by HPLC using hexane/EtOH was 95%.', undefined]]) expect(I.parseEe(s).value, s).toBe(v);
  });
  it('is read from the plain forms only: another number, material or time beside it leaves the box empty', () => {
    for (const [s, v] of [['Enantiomeric excess was determined by chiral HPLC using a mobile phase of 10% isopropyl alcohol in n-hexane to be 95%.', undefined], ['The enantiomeric excess was determined by HPLC: 90:10, n-hexane/i-PrOH.', undefined],
      ['The enantiomeric ratio using (R/S)-BINAP was determined by HPLC to be 97:3.', undefined], ['The enantiomeric excess was determined by HPLC to be 95% in favor of the (R)-enantiomer at a conversion of 50%.', undefined],
      ['Enantiomeric excess (ee) of the starting material was 95%.', undefined], ['ee = 90% (99% after recrystallization).', undefined], ['The enantiomeric excess was 90% (99% after recrystallization).', undefined],
      ['The enantiomeric excess (ee) was determined to be 95% by HPLC.', '95% ee'], ['ee = 95% (HPLC).', '95% ee'],
      ['Prepared from (S)-1a of 99% ee. The enantiomeric excess was determined by HPLC to be 95%.', undefined], ['90% ee (99% ee after a single recrystallization).', undefined],
      ['The enantiomeric excess was determined by HPLC on a Chiralpak AD-H column to be 95%.', undefined], ['The enantiomeric excess was determined by chiral stationary phase HPLC to be 95%.', undefined], ['The enantiomeric excess of the purified product was 95%.', undefined],
      ['The enantiomeric excess was 95% and the dr was 5:1.', undefined], ['The enantiomeric excess, determined by chiral HPLC, was found to be 95%.', undefined], ['The enantiomeric excess was determined by HPLC to be 95%, Chiralpak AD-H.', undefined], ['The enantiomeric excess: 95% [Chiralpak AD-H, hexane/i-PrOH = 90:10].', '95% ee'], ['97:3 er (after 24 h).', '97:3 er'], ['The enantiomeric excess of the product was 95%.', '95% ee']] as const) expect(I.parseEe(s).value, s).toBe(v);
  });
  it('is the number after “to be” or right after its label, and never one of the run', () => {
    const H = 'HPLC (Chiralpak AD-H, 1.0 mL/min)';
    for (const [s, v] of [[`Enantiomeric excess was determined by ${H} with a mobile phase of 10% i-PrOH in hexane to be 95%.`, undefined], [`Enantiomeric ratio was determined by ${H}, 90:10 (hexane/iPrOH), to be 97:3.`, undefined], ['The enantiomeric ratio was measured by SFC (Hex/IPA = 80:20) to be 98:2.', '98:2 er'], ['Enantiomeric excess: 95% (HPLC).', '95% ee'],
      ['Enantiomeric excess was determined by chiral HPLC: 95%.', undefined], ['Enantiomeric excess of 95% was determined by HPLC.', undefined], ['The enantiomeric ratio (S/R) was determined by HPLC to be 3:97.', '3:97 er (S/R)'], ['The enantiomeric ratio (R:S) was 97:3.', '97:3 er (R/S)'],
      ['The enantiomeric excess was 95% (Chiralpak AD-H, n-hexane/i-PrOH = 90:10, 1.0 mL/min).', '95% ee'], ['The enantiomeric excess was 95% based on HPLC analysis.', undefined], ['The enantiomeric ratio, determined by HPLC, was 97:3.', undefined], ['The enantiomeric excess of the starting material was 99%.', undefined], ['The enantiomeric excess was 90% and, after recrystallization, 99%.', undefined],
      ['The enantiomeric ratio was 90:10 (hexane/iPrOH).', undefined], ['The enantiomeric ratio was 90:10 (hexane/2-propanol).', undefined], ['The enantiomeric ratio was 80:20 (CO2/MeOH).', undefined], ['Enantiomeric ratio (HPLC conditions): 90:10 hexane/i-PrOH.', undefined], ['er = 97:3 (R/S).', '97:3 er (R/S)'], ['er = 97:3 (HPLC, Chiralpak AD-H, hexane/i-PrOH = 90:10).', '97:3 er'], ['Enantiomeric ratio was measured by SFC, Hex/IPA = 80:20.', undefined], ['Enantiomeric excess was determined by HPLC with a mobile phase of 10% i-PrOH in hexane.', undefined]]) expect(I.parseEe(s!).value, s).toBe(v);
  });
});

describe('an ee or er beside that of another time or material', () => {
  const read = (data: string): I.ImportedCompound => I.analyse(['**Toluene (1)**', data].map(para)).compounds[0];
  it('is left empty and listed, as which is the compound’s isn’t settled', () => {
    for (const e of ['Enantiomeric ratio (starting material): 60:40; product: 97:3 er.', 'Enantiomeric excess: 90% before recrystallization, 99% after.', 'Enantiomeric excess: 90% (crude), 99% (recrystallized).', 'ee = 90% (crude), 99% (recrystallized).', '90% ee (crude), 99% ee (recrystallized).', '95/80% ee.', '95 and 80% ee.', '97% ee; found 95% ee.',
      'Enantiomeric ratio (starting material): 60:40; product: R:S = 97:3 er.', 'Enantiomeric excess: 80%, 99:1 er after recrystallization.', 'ee: 95% (major), 80% (minor).', '95% and 80% ee.',
      '95 / 80% ee (syn/anti).', '95/80% e.e.', '95.5/80.5% ee.', '97:3/90:10 er.', 'ee = 95% / 80%.', 'ee = 80% (increased to 98% upon purification).', 'er = 80:20 (increased to 98:2 upon purification).', '80% ee, upgraded to 98% ee.', 'ee = 90% (HPLC), 95% (GC).', 'Enantiomeric excess: 90% (HPLC); enantiomeric excess: 95% (GC).']) {
      const c = read(`${DATA} ${e}`);
      expect(c.values.ee?.value, e).toBeUndefined();
      expect(c.unrecognised, e).toContain(e);
      expect(c.warnings.join(), e).toMatch(/more than one value|another material’s value/);
    }
    for (const e of ['Enantiomeric excess (recovered starting material): 94%.', 'Enantiomeric ratio (substrate): 95:5.', 'er (substrate): 95:5.', '94% ee (recovered starting material).', 'Starting material: 99% ee.', 'The starting alcohol had 99% ee.', 'Lit.: 99% ee.']) expect([read(`${DATA} ${e}`).values.ee?.value, read(`${DATA} ${e}`).unrecognised.join().includes(e.slice(-6, -1))], e).toEqual([undefined, true]);
    const c = read('White solid (20 mg, 80%, 90% ee (99% after recrystallization)).');
    expect(c.values.ee).toBeUndefined();
    expect(c.unrecognised).toEqual(['90% ee (99% after recrystallization)']);
    expect(read('White solid (20 mg, 80%, 95/80% ee, 3:1 dr).').unrecognised).toEqual(['95/80% ee']);
    for (const [y, v] of [['99% ee after recrystallization', '99% ee'], ['97:3 er after recrystallization', '97:3 er'], ['>99% ee after one recrystallization', '>99% ee']]) expect(read(`White solid (20 mg, 80%, ${y}).`).values.ee?.value, y).toBe(v);
  });
  it('is read where each says which it is, or it is the only one', () => {
    for (const [e, v] of [['Enantiomeric ratio (HPLC): 90:10 [v/v], 1.0 mL/min, 254 nm, 97:3 er.', '97:3 er'], ['Enantiomeric ratio (HPLC): 90:10 (v:v), 1.0 mL/min, 254 nm, 97:3 er.', '97:3 er'], ['Enantiomeric ratio: 90:10 (crude), 99:1 er after recrystallization.', '99:1 er'], ['dr >20:1, er 97:3.', '97:3 er'], ['97:3 er (HPLC, Lux Cellulose-1, 90:10).', '97:3 er'], ['95% ee (SFC, OD-H, 15% B).', '95% ee'], ['95% ee, c = 48%, s = 97.', '95% ee'], ['94% ee before recrystallization, 99% ee after recrystallization.', '99% ee'], ['97:3 er (HPLC, Chiralpak AD-H, hexane/i-PrOH = 90:10) after recrystallization.', '97:3 er'], ['Enantiomeric excess: 95% (HPLC, Chiralpak AD-H, 10% i-PrOH).', '95% ee'],
      ['97:3 er (HPLC, Chiralcel OD-H, 90:10, 1.0 mL/min).', '97:3 er'], ['ee = 95% (HPLC, hexane/i-PrOH 90:10, 1.0 mL/min).', '95% ee'], ['95% ee (97.5:2.5 er).', '95% ee'], ['97:3 er, 20:1 dr, 95% conversion.', '97:3 er'], ['>99% ee (HPLC, 2% EtOH in hexane).', '>99% ee']]) expect(read(`${DATA} ${e}`).values.ee?.value, e).toBe(v);
  });
});
