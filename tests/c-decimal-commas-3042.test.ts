// Import SI: numbers written with a decimal comma, as in many European Supporting Informations (ISO 80000-1:2009, 7.3.2: the
// decimal sign is a comma or a point on the line). 4-Methylanisole, C8H10O: [M+H]+ 123.0804 and [M+Na]+ 145.0624, C 78.65 and H 8.25%,
// from the IUPAC 2021 atomic weights and AME2020 masses.
import { describe, expect, it } from 'vitest';
import { parseMarkup } from '../src/si/markup';
import { analyse, linkGeneralProcedures, newCompound, parseData } from '../src/si/si-import';
import { mergeRuns, newPara } from '../src/si/si-import-read';

function read(text: string): { values: Record<string, any>; left: string[]; calcd: string } {
  const c = newCompound('1', 'x');
  parseData(text, c);
  return { values: c.values, left: c.unrecognised, calcd: c.hrms_calcd };
}
const plan = (...lines: string[]): ReturnType<typeof analyse> => {
  const p = analyse(lines.map((t) => newPara(mergeRuns(parseMarkup(t)[0].runs))));
  linkGeneralProcedures(p);
  return p;
};

describe('Import SI reads decimal commas', () => {
  it('in a compound’s data', () => {
    expect(read('Colorless oil (49,5 mg, 81,5%).').values.yield).toMatchObject({ mass: '49.5', mass_unit: 'mg', percent: '81.5' });
    expect(read('White solid (49,52 mg, 81,55% yield).').values.yield).toMatchObject({ mass: '49.52', percent: '81.55' });
    expect(read('Yield: 1,25 g (64%) as a pale-yellow solid.').values.yield).toMatchObject({ mass: '1.25', mass_unit: 'g', percent: '64' });
    for (const [text, mp] of [['Mp: 120,5–121,5 °C.', '120.5–121.5'], ['mp 120,5-121 °C', '120.5–121'], ['mp 120–121,5 °C', '120–121.5'], ['mp 120,5–121,5 ºC.', '120.5–121.5'], ['mp 120,5 to 121,5 °C', '120.5–121.5'], ['mp 120,5–121,5.', '120.5–121.5']]) expect(read(text).values.mp.value, text).toBe(mp);
    expect(read('HPLC: 92,5:7,5 er, 85,5% ee.').values.ee.value).toBe('85.5% ee');
    expect(read('94,5% ee (Chiralpak AD-H, hexanes/iPrOH 90:10, 1,0 mL/min, 254 nm): tR = 7,5 min (major), 9,1 min (minor).').values.ee)
      .toMatchObject({ value: '94.5% ee', flow: '1.0', t_major: '7.5', t_minor: '9.1' });
    expect(read('Rf = 0,35 (hexanes/EtOAc 4:1).').values.rf).toMatchObject({ value: '0.35', eluent: 'hexanes/EtOAc 4:1' });
    // (123.0801 and 145.0621: no source needed: made-up found masses, read as printed)
    const hrms = read('HRMS (ESI) m/z calcd for C8H11O [M+H]+ 123,0804, found 123,0801.');
    expect([hrms.values.hrms.found, hrms.calcd]).toEqual(['123.0801', '123.0804']);
    expect(read('Anal. Calcd for C8H10O: C, 78,65; H, 8,25. Found: C, 78,50; H, 8,30.').values.ea).toMatchObject({ calcd: 'C, 78.65; H, 8.25', found: 'C, 78.50; H, 8.30' });
  });
  it('in the amounts of a general procedure', () => {
    const read2 = (a: string, b: string): unknown => plan('**General Procedure A**', 'The phenol and the base were stirred.',
      `**4-Methylanisole (1a).** Prepared according to General Procedure A from *p*-cresol (${a} mmol).`, 'Colorless oil (49,5 mg, 81,5%).',
      `**4-Ethylanisole (1b).** Prepared according to General Procedure A from *p*-cresol (${b} mmol).`, 'Colorless oil (52,5 mg, 83,5%).')
      .compounds.map((c) => c.values.scale?.value ?? Object.values(c.gp_values).find((v) => /^\d/.test(v)));
    // (each compound's own amount is its reaction scale, with a point; "1,000" can be a thousand and stays as printed)
    for (const [a, b] of [['0,500', '0,250'], ['1,000', '2,000'], ['1,5', '2,5'], ['1,5', '1,6'], ['0,5', '0,25'], ['1.5', '2.5'], ['1.5', '1.6']]) expect(read2(a, b), a + b).toEqual(a === '1,000' ? [a, b] : [a!.replace(',', '.'), b!.replace(',', '.')]);
    expect(read2('0,5', '0,5')).toEqual(['0.5', '0.5']);
  });
  it('but not a number that may be read two ways, which stays as text', () => {
    const { values, left } = read('White solid (1,250 mg, 81%).');
    expect(values.yield).toEqual({ percent: '81' });
    expect(left).toEqual(['1,250 mg']);
    const two = read('White solid (45 mg, 81,55%).');
    expect([two.values.yield, two.left]).toEqual([{ mass: '45', mass_unit: 'mg' }, ['81,55%']]);
    // (also after "Yield:", and with a thousands comma and a point)
    const a = read('Yield: 1,250 mg (81%).'), b = read('Yield: 45 mg (81,55%).'), d = read('White solid (1,234.5 mg, 81%).');
    expect([a.values.yield, a.left.join()]).toEqual([{ percent: '81' }, expect.stringContaining('1,250 mg')]);
    expect([b.values.yield, b.left.join()]).toEqual([{ mass: '45', mass_unit: 'mg' }, expect.stringContaining('81,55%')]);
    expect([d.values.yield, d.left]).toEqual([{ percent: '81' }, ['1,234.5 mg']]);
  });
  it('and leaves names, lists and NMR reports as they are printed', () => {
    const nmr = '1H NMR (400 MHz, CDCl3) δ 7,26 (d, J = 8,0 Hz, 2H), 2,10 (s, 3H).';
    expect(read(nmr).values.nmr[0].text).toBe(nmr);
    const warm = '1H NMR (500 MHz, DMSO-d6, 80,5 °C) δ 7,26 (d, J = 8,0 Hz, 2H).';
    expect(read(warm).values.nmr[0].text).toBe(warm);
    expect(read('[α]D20 = +12,5 (c 1,95% EtOH), mp 20,5 °C.').values.rotation).toMatchObject({ c: '1', solvent: '95% EtOH' });
    expect(read('Colorless oil (45 mg, 94%). Made from 1,2-dichlorobenzene at 20,5 °C.').left.join(' ')).toContain('1,2-dichlorobenzene at 20,5 °C');
    for (const t of ['IR (ATR): νmax 1735,1602 cm−1.', 'HRMS (ESI) m/z calcd for C8H11O [M+H]+ 123,0804, found 123,0801. IR (film): 1735,1602.']) expect(read(t).values.ir.bands, t).toBe('1735,1602');
    // (123.0801: no source needed: a made-up found mass, read as printed)
    expect(read('IR (film): 1735,1602. HRMS (ESI) m/z calcd for C8H11O [M+H]+ 123,0804, found 123,0801.').values.hrms.found).toBe('123.0801');
    expect(read('Colorless oil (45 mg,94%).').values.yield).toMatchObject({ mass: '45', percent: '94' });
  });
});
