// Import SI: the eluent of an HPLC or SFC line is saved whole or not at all. The lines are made up and only read back (no source needed: read as printed).
import { describe, expect, it } from 'vitest';
import { newCompound, parseData, parseEe } from '../src/si/si-import';

const line = (eluent: string): string => `95:5 er (HPLC, Chiralpak AD-H, ${eluent}, 1.0 mL/min, 254 nm), tR (major) = 9.1 min, tR (minor) = 12.0 min`;

describe('the eluent of an HPLC line in Import SI', () => {
  it('stays empty where only a part of it is read, and the line is shown as not recognized', () => {
    for (const e of ['5% MeCN in water to 80%', '5% to 80% MeCN in water', '5–80% MeCN in water', 'gradient 5% MeCN in water', '5% MeCN in water for 5 min, then 80% MeCN', '1% iPrOH in hexanes over 30 min', '10% MeOH/CO2 → 40% MeOH/CO2', 'MeCN/H2O 60:40 + 0.1% formic acid', 'MeCN/H2O 60:40, 0.1% formic acid', '30% MeCN/H2O (0.1% TFA)', '10% iPrOH in hexanes with 0.1% TFA', '20% MeCN in 10 mM phosphate buffer', '0.1% DEA in hexanes/EtOH 80:20', '40% MeCN in 0.1% aq. TFA', '60% MeCN in aq. NH4OAc (10 mM)', '5% MeOH, then 40%', '5% MeCN in H2O, 2 min hold, ramp to 95%', '10% iPrOH in hexanes, then 60:40', '5% MeCN in water, linear', '10% ethyl acetate/hexanes', 'CO2 with 20% MeOH', '10% iPrOH:hexanes',
      '40% MeCN in water with 0.1% FA', '20% MeCN in 10 mM KH2PO4', '10% iPrOH in hexanes (80/20)', '10% iPrOH in hexanes, 60:40', '10% iPrOH in hexanes = 60:40', 'A (0.1% TFA in water), B (MeCN), A/B 60:40', '5−80% MeCN in water', '5% B to 95%B', '.1% TFA in MeCN', '10% iPrOH in hexanes with 0.2% isopropylamine', '90% CO2, CH3OH', '5% MeCN in water, 95% by 20 min', '5% MeCN in water, 95% at 20 min', '10% iPrOH in hexanes. Additive: 0.1% DEA', '10% iPrOH in hexanes, DEA (0.1%)', '10% iPrOH in mobile phase']) {
      const c = newCompound('1', 'x');
      parseData(`White solid. ${line(e)}.`, c);
      expect(c.values.ee, e).toMatchObject({ value: '95:5 er', flow: '1.0', t_major: '9.1', t_minor: '12.0' });
      expect(c.values.ee.eluent, e).toBeUndefined();
      expect(c.unrecognised.join(' '), e).toContain(e);
    }
  });
  it('stays empty where the rest of it stands after the bracket, in a sentence of its own or as a timetable', () => {
    const hplc = '95% ee (HPLC, Chiralpak IA';
    for (const s of [`${hplc}, 5% MeCN in water (t = 0 min) to 95% (t = 20 min), 1.0 mL/min)`, `${hplc}, 5% MeCN in water, t = 25 °C, to 95%)`, `${hplc}, 40% MeCN in water, 1.0 mL/min) with 10 mM NH4OAc`, `${hplc}, 40% MeCN in water, 1.0 mL/min) with 0.1% (v/v) formic acid`, `${hplc}). Eluent: 5% MeCN in water to 80%.`, `${hplc}). Eluent: 10% ethyl acetate in hexane`,
      `${hplc}, 40% MeCN in water, 10/20/50 mM NH4OAc)`, `${hplc}, 5% MeCN in water, 0 min (10%), 20 min (90%))`, `${hplc}, 40% MeCN in water). The mobile phase had 0.1% of formic acid.`, `${hplc}, 40% MeCN in water, 0.1% of formic acid)`, `${hplc}, 10% iPrOH in hexanes (w/w))`, `${hplc}, ≤10% iPrOH in hexanes)`, `${hplc}, 5% MeCN in water, tR = 9.1 min, 80% MeCN after 20 min)`]) {
      const c = newCompound('1', 'x');
      parseData(`White solid. ${s}`, c);
      expect(c.values.ee?.eluent, s).toBeUndefined();
      expect(c.unrecognised.length, s).toBeGreaterThan(0);
    }
  });
  it('is saved beside the yield, the purification and the peaks\u2019 areas', () => {
    const at = '95% ee (HPLC, Chiralpak IA, 10% iPrOH in hexanes, 1.0 mL/min, 254 nm';
    for (const s of ['). The product was purified by column chromatography (10% EtOAc in hexanes).', '). The yield was 85% on a 1 mmol scale.', '). The reaction was run with 10 mol% catalyst.', '). Purified by flash chromatography eluting with hexanes/EtOAc.', '). The ee was unchanged after acid workup.', ', tR = 9.1 and 12.0 min for the major and minor enantiomers, respectively)', '), tR = 9.1 min (area 97.5%), 12.0 min (area 2.5%)', ', t1 = 9.1 min (97.5%), t2 = 12.0 min (2.5%))', '), τmajor = 9.1 min, τminor = 12.0 min', ', peaks at 9.1 min (major) and 12.0 min (minor))']) expect(parseEe(at + s).eluent, s).toBe('10% iPrOH in hexanes');
    for (const s of ['Chiral HPLC analysis (Chiralpak IA, 10% iPrOH in hexanes, 1.0 mL/min) showed 95% ee.', 'Enantiomeric excess: 95%, determined by HPLC (Chiralpak IA, 10% iPrOH in hexanes, 1.0 mL/min).']) expect(parseEe(s).eluent, s).toBe('10% iPrOH in hexanes');
    for (const s of ['), tR = 9.1 min, then 80% MeCN', '). HPLC of the purified product had 0.1% TFA.', '), t = 0 min (10%), 20 min (90%)']) expect(parseEe(at + s).eluent, s).toBeUndefined();
  });
  it('is saved after the bracket, with a small 2 in CO₂, and beside a sentence about something else', () => {
    for (const [s, e] of [['(HPLC, Chiralpak IA), 10% iPrOH in hexanes, 95% ee', '10% iPrOH in hexanes'], ['95% ee (SFC, Chiralpak IA, 10% MeOH in CO₂, 2.5 mL/min)', '10% MeOH in CO₂'], ['The enantiomeric excess was 95% as measured by HPLC on Chiralpak AD-H (10% iPrOH in hexanes, 1.0 mL/min), t(major) = 9.1 min, t(minor) = 12.0 min. The absolute configuration was assigned by analogy.', '10% iPrOH in hexanes']]) expect(parseEe(s).eluent, s).toBe(e);
  });
  it('is saved where all of it is read', () => {
    for (const e of ['10% iPrOH in hexanes', '10% i-PrOH in n-hexane', '10% iPrOH/hexanes', '10% iPrOH/90% hexanes', '90% hexanes, 10% iPrOH', '10% iPrOH in hexanes, 0.1% DEA', '10% MeOH in CO2', '10% MeOH']) expect(parseEe(line(e)).eluent, e).toBe(e);
    for (const e of ['10% iPrOH in hexanes (v/v)', '10% iPrOH in hexanes, isocratic', '10% iPrOH in hexanes at 25 °C', '10% iPrOH in hexanes with a flow rate of 1.0 mL/min', '10% iPrOH in hexanes (0.8 mL/min, 230 nm)', '10% iPrOH in hexanes with UV detection at 254 nm', '10% iPrOH in hexanes, 25 °C', 'mobile phase of 10% iPrOH in hexanes', 'isocratic 10% iPrOH in hexanes', '10% iPrOH in hexanes was used as eluent']) expect(parseEe(line(e)).eluent, e).toBe('10% iPrOH in hexanes');
    for (const s of ['94% ee (HPLC, Chiralpak AD-H, 10% iPrOH in hexanes). White needles from hexanes.', '94% ee (HPLC, Chiralpak AD-H, 10% iPrOH in hexanes), >99% ee after recrystallization from hexanes.', '94% ee (after reduction in MeOH; HPLC, 10% iPrOH in hexanes)']) expect(parseEe(s).eluent, s).toBe('10% iPrOH in hexanes');
    for (const s of ['HPLC (Chiralpak IA 4.6 mm, 10% iPrOH in hexanes), 94% ee', '94% ee (SFC, Chiralpak IB, 10% iPrOH in hexanes, 3.0 mL/min, 40 °C, 150 bar ABPR, tmajor = 2.1 min, tminor = 3.2 min)', 'HPLC: Chiralpak AD-H column (4.6 mm × 250 mm), 10% iPrOH in hexanes as eluent, flow rate 1 mL/min, injection volume 10 µL, 94% ee, 9.1 min (3.0%, minor), 12.0 min (97.0%, major)', '94% ee, HPLC (10% iPrOH in hexanes, AD-H, 1.0 mL/min, 254 nm): 9.1 min (major), 12.0 min (minor)']) expect(parseEe(s).eluent, s).toBe('10% iPrOH in hexanes');
    for (const size of ['4.6×250 mm', '250x4.6 mm', '4.6 mm ID x 250 mm']) expect(parseEe(`94% ee (HPLC, Chiralpak IA, ${size}, 10% iPrOH in hexanes, 1.0 ml/min, 210, 254 nm, er = 97:3, dr > 20:1). Retention times: 9.1 min, 12.0 min`).eluent, size).toBe('10% iPrOH in hexanes');
    for (const s of ['94% ee (HPLC, linear gradient, Chiralpak IA, 10% iPrOH in hexanes)', '94% ee (HPLC analysis of the major diastereomer (Chiralpak IA, 5−80% MeCN in water, 1.0 mL/min))', '94% ee (HPLC: tR = 12.3 min; Chiralpak IA, 5–95% MeCN in water)', '94% ee (HPLC, Chiralpak IA, 10% iPrOH in hexanes) with 0.1% TFA.', '94% ee (HPLC, Chiralpak IA, 10% iPrOH in hexanes), 0.1% TFA as modifier.']) expect(parseEe(s).eluent, s).toBeUndefined();
    expect(parseEe('94% ee, 98% by GC.').eluent).toBeUndefined();
  });
});
