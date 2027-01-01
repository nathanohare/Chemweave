// Import SI: the eluent of an HPLC or SFC line is saved whole or not at all. The lines are made up and only read back (no source needed: read as printed).
import { describe, expect, it } from 'vitest';
import { newCompound, parseData, parseEe } from '../src/si/si-import';

const line = (eluent: string): string => `95:5 er (HPLC, Chiralpak AD-H, ${eluent}, 1.0 mL/min, 254 nm), tR (major) = 9.1 min, tR (minor) = 12.0 min`;

describe('the eluent of an HPLC line in Import SI', () => {
  it('stays empty where only a part of it is read, and the line is shown as not recognized', () => {
    for (const e of ['5% MeCN in water to 80%', '5% to 80% MeCN in water', '5–80% MeCN in water', 'gradient 5% MeCN in water', '5% MeCN in water for 5 min, then 80% MeCN', '1% iPrOH in hexanes over 30 min', '10% MeOH/CO2 → 40% MeOH/CO2', 'MeCN/H2O 60:40 + 0.1% formic acid', 'MeCN/H2O 60:40, 0.1% formic acid', '30% MeCN/H2O (0.1% TFA)', '10% iPrOH in hexanes with 0.1% TFA', '20% MeCN in 10 mM phosphate buffer', '0.1% DEA in hexanes/EtOH 80:20', '40% MeCN in 0.1% aq. TFA', '60% MeCN in aq. NH4OAc (10 mM)', '5% MeOH, then 40%', '5% MeCN in H2O, 2 min hold, ramp to 95%', '10% iPrOH in hexanes, then 60:40', '5% MeCN in water, linear', '10% ethyl acetate/hexanes', 'CO2 with 20% MeOH', '10% iPrOH:hexanes']) {
      const c = newCompound('1', 'x');
      parseData(`White solid. ${line(e)}.`, c);
      expect(c.values.ee, e).toMatchObject({ value: '95:5 er', flow: '1.0', t_major: '9.1', t_minor: '12.0' });
      expect(c.values.ee.eluent, e).toBeUndefined();
      expect(c.unrecognised.join(' '), e).toContain(e);
    }
  });
  it('is saved where all of it is read', () => {
    for (const e of ['10% iPrOH in hexanes', '10% i-PrOH in n-hexane', '10% iPrOH/hexanes', '10% iPrOH/90% hexanes', '90% hexanes, 10% iPrOH', '10% iPrOH in hexanes, 0.1% DEA', '10% MeOH in CO2', '10% MeOH']) expect(parseEe(line(e)).eluent, e).toBe(e);
    for (const e of ['10% iPrOH in hexanes (v/v)', '10% iPrOH in hexanes, isocratic', '10% iPrOH in hexanes at 25 °C', '10% iPrOH in hexanes with a flow rate of 1.0 mL/min', '10% iPrOH in hexanes (0.8 mL/min, 230 nm)', '10% iPrOH in hexanes with UV detection at 254 nm', '10% iPrOH in hexanes, 25 °C', 'mobile phase of 10% iPrOH in hexanes', 'isocratic 10% iPrOH in hexanes', '10% iPrOH in hexanes was used as eluent']) expect(parseEe(line(e)).eluent, e).toBe('10% iPrOH in hexanes');
    for (const s of ['94% ee (HPLC, Chiralpak AD-H, 10% iPrOH in hexanes). White needles from hexanes.', '94% ee (HPLC, Chiralpak AD-H, 10% iPrOH in hexanes), >99% ee after recrystallization from hexanes.', '94% ee (after reduction in MeOH; HPLC, 10% iPrOH in hexanes)']) expect(parseEe(s).eluent, s).toBe('10% iPrOH in hexanes');
    expect(parseEe('94% ee, 98% by GC.').eluent).toBeUndefined();
  });
});
