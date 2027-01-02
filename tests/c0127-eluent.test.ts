// Import SI: the eluent of an HPLC or SFC line is never saved, and its line is listed. The lines are made up and only read back (no source needed: read as printed).
import { describe, expect, it } from 'vitest';
import { newCompound, parseCompound, parseData, parseEe } from '../src/si/si-import';

const line = (eluent: string): string => `95:5 er (HPLC, Chiralpak AD-H, ${eluent}, 1.0 mL/min, 254 nm), tR (major) = 9.1 min, tR (minor) = 12.0 min`;

describe('the eluent of an HPLC line in Import SI', () => {
  it('stays empty where only a part of it is read, and the line is shown as not recognized', () => {
    for (const e of ['5% MeCN in water to 80%', '5% to 80% MeCN in water', '5–80% MeCN in water', 'gradient 5% MeCN in water', '5% MeCN in water for 5 min, then 80% MeCN', '1% iPrOH in hexanes over 30 min', '10% MeOH/CO2 → 40% MeOH/CO2', 'MeCN/H2O 60:40 + 0.1% formic acid', 'MeCN/H2O 60:40, 0.1% formic acid', '30% MeCN/H2O (0.1% TFA)', '10% iPrOH in hexanes with 0.1% TFA', '20% MeCN in 10 mM phosphate buffer', '0.1% DEA in hexanes/EtOH 80:20', '40% MeCN in 0.1% aq. TFA', '60% MeCN in aq. NH4OAc (10 mM)', '5% MeOH, then 40%', '5% MeCN in H2O, 2 min hold, ramp to 95%', '10% iPrOH in hexanes, then 60:40', '5% MeCN in water, linear', 'CO2 with 20% MeOH', '10% iPrOH:hexanes',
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
    for (const s of [`${hplc}, 5% MeCN in water (t = 0 min) to 95% (t = 20 min), 1.0 mL/min)`, `${hplc}, 5% MeCN in water, t = 25 °C, to 95%)`, `${hplc}, 40% MeCN in water, 1.0 mL/min) with 10 mM NH4OAc`, `${hplc}, 40% MeCN in water, 1.0 mL/min) with 0.1% (v/v) formic acid`, `${hplc}). Eluent: 5% MeCN in water to 80%.`, 
      `${hplc}, 40% MeCN in water, 10/20/50 mM NH4OAc)`, `${hplc}, 5% MeCN in water, 0 min (10%), 20 min (90%))`, `${hplc}, 40% MeCN in water). The mobile phase had 0.1% of formic acid.`, `${hplc}, 40% MeCN in water, 0.1% of formic acid)`, `${hplc}, 10% iPrOH in hexanes (w/w))`, `${hplc}, ≤10% iPrOH in hexanes)`, `${hplc}, 5% MeCN in water, tR = 9.1 min, 80% MeCN after 20 min)`]) {
      const c = newCompound('1', 'x');
      parseData(`White solid. ${s}`, c);
      expect(c.values.ee?.eluent, s).toBeUndefined();
      expect(c.unrecognised.length, s).toBeGreaterThan(0);
    }
  });
  it('stays empty beside a sentence or a time that could be of the elution, and the line is shown', () => {
    const at = '95% ee (HPLC, Chiralpak IA, 10% iPrOH in hexanes, 1.0 mL/min, 254 nm';
    for (const s of ['), tR = 9.1 min, then 80% MeCN', '). HPLC of the purified product had 0.1% TFA.', '), t = 0 min (10%), 20 min (90%)', '), 95% by the end of the run', '), 95% after a further 20 min', '). The iPrOH was ramped to 80% over 20 min', '). iPrOH/hexanes was ramped to 80:20 over 20 min.', ', t = 0 min, 60:40)', ', 1 mg/mL)', ') and then iPrOH', ', 0.05 M NaCl)', '; 0–5 min, 10%; 5–20 min, 90%)', ', +5% per min)', ', B 10–90%)',
      // (ordinary lines too, for they can't be told apart for certain: peak areas look like a gradient's steps)
      '). The product was purified by column chromatography (10% EtOAc in hexanes).', '). White needles from hexanes.', ', tR = 9.1 min (97.5%), 12.0 min (2.5%))']) {
      const c = newCompound('1', 'x');
      parseData(`White solid. ${at}${s}`, c);
      expect(c.values.ee?.value, s).toBe('95% ee');
      expect(c.values.ee?.eluent, s).toBeUndefined();
      expect(c.unrecognised.join(' '), s).toContain('10% iPrOH in hexanes');
    }
    for (const s of ['95% ee (5–80% MeCN in water, 1.0 mL/min, 254 nm)', '95% ee (CO2 with 20% MeOH) by SFC', '95% ee (HPLC, Chiralpak IA 5% to 80% MeCN in water)']) expect(parseEe(s).eluent, s).toBeUndefined();
    const c = newCompound('1', 'x');
    parseData(`White solid. ${at}). IR 1715 cm−1. The mobile phase was ramped to 80% iPrOH over 20 min.`, c);
    expect([c.values.ee?.eluent, c.unrecognised.join(' ')]).toEqual([undefined, expect.stringContaining('10% iPrOH in hexanes')]);
  });
  it('stays empty where another sentence of the compound tells of the elution, in any paragraph', () => {
    const at = '95% ee (HPLC, Chiralpak IA, 10% iPrOH in hexanes, 1.0 mL/min, 254 nm).', para = (text: string) => ({ runs: [{ text }], page: 1 });
    for (const s of ['Buffer: 20 mM NH4OAc.', 'Solvent B contained 0.1% TFA.', 'HPLC timetable: 0 min 10%, 20 min 60%.', 'After 15 min the iPrOH was raised to 30%.', 'HPLC gradient: 10% iPrOH in hexanes for 5 min, then to 50%.', 'The mobile phase was ramped to 80% iPrOH to elute the purified compound.', 'HPLC: 10% iPrOH in hexanes for 5 min, then 50%.', 'The iPrOH content was increased linearly to 50%.']) {
      for (const paras of [[`White solid. ${at} mp 101–103 °C. ${s}`], [`White solid. ${at}`, s], [`White solid. ${at} 13C NMR (101 MHz, CDCl3) δ 199.1, 137.0. ${s}`]]) {
        const c = parseCompound('1', 'x', paras.map(para) as never);
        expect(c.values.ee?.eluent, paras.join(' | ')).toBeUndefined();
        expect(c.unrecognised.join(' '), paras.join(' | ')).toContain('10% iPrOH in hexanes');
      }
    }
    for (const s of ['After 12 min the composition was switched to 50% iPrOH.', 'The ratio was changed to 1:1 after 15 min.', 'The hexanes contained 0.1% diethylamine.', 'Pump A: water; pump B: MeCN.', 'Initially, 10% iPrOH in hexanes; finally 50% iPrOH.']) {
      expect(parseCompound('1', 'x', [para(`White solid. ${at}`), para(s)] as never).values.ee?.eluent, s).toBeUndefined();
      expect(parseCompound('1', 'x', [para(`White solid. ${at} IR (neat) 1715 cm−1. ${s}`)] as never).values.ee?.eluent, s).toBeUndefined();
    }
  });
  it('stays empty where another line, a starting material’s bracket or the paragraph before tells more of the elution', () => {
    const at = '95% ee (HPLC, Chiralpak IA, 10% iPrOH in hexanes, 1.0 mL/min, 254 nm)', para = (text: string) => ({ runs: [{ text }], page: 1 });
    for (const paras of [[`${at}. Water had 10 mmol/L ammonium formate.`], [`${at}. HPLC with formic acid.`], [`${at}. HPLC (Chiralpak IB, 20% EtOH in hexanes).`], [`${at}. Formic acid was added.`], [`${at}. 99% ee (HPLC, Chiralpak IA, 10% iPrOH in hexanes, 0.1% TFA, 1.0 mL/min).`], [`${at} (from starting material of 90% ee) (using 20 mM NH4OAc)`],
      ['HPLC gradient: 10% to 50% iPrOH over 20 min. IR (neat) 1715 cm−1.', `${at}.`], ['IR (neat) 1715 cm−1. The mobile phase was ramped.', `${at}.`]]) {
      const c = parseCompound('1', 'x', paras.map((t, i) => para((i ? '' : 'White solid. ') + t)) as never);
      expect(c.values.ee, paras.join(' | ')).toMatchObject({ value: '95% ee' });
      expect(c.values.ee?.eluent, paras.join(' | ')).toBeUndefined();
      expect(c.unrecognised.join(' '), paras.join(' | ')).toContain('10% iPrOH in hexanes');
    }
    for (const t of ['97:3 er (SFC, AD-H, CO2/MeOH 85:15)', '97:3 er (HPLC, OD-H, heptane/EtOH 95:5)', '97:3 er (chiral SFC, IG, isocratic MeOH/CO2)']) {
      const c = parseCompound('1', 'x', [para(`White solid. ${t}.`)] as never);
      expect([c.values.ee.eluent, c.unrecognised.join(' ')], t).toEqual([undefined, expect.stringContaining(t)]);
    }
  });
  it('is listed, not saved, where it is plain too, and no other value is lost', () => {
    for (const e of ['10% iPrOH in hexanes', '10% i-PrOH/hexane', 'hexanes/EtOH 95:5', 'CH₃CN/H₂O 40:60', 'CO2 with 10% MeOH', '1,25% iPrOH in hexanes', '40% B', '10% iPA', '20% EA in PE', 'PE/iPA 90:10', '2 mM CuSO4', 'HClO4 aq. pH 1.5']) {
      const c = newCompound('1', 'x');
      parseData(`White solid. ${line(e)}.`, c);
      expect(c.values.ee, e).toEqual({ value: '95:5 er', method: 'HPLC', column: 'Chiralpak AD-H', flow: '1.0', wavelength: '254', t_major: '9.1', t_minor: '12.0' });
      expect(c.unrecognised.join(' '), e).toContain(e);
    }
    const c = newCompound('1', 'x');
    parseData('White solid. HPLC (50% MeCN in water): purity >99%. Chiral HPLC (Chiralpak IA): 95% ee. Diethylamine was added to improve the separation of the enantiomers.', c);
    expect([c.values.ee.value, c.values.ee.eluent]).toEqual(['95% ee', undefined]);
    for (const t of ['50% MeCN in water', 'Diethylamine was added']) expect(c.unrecognised.join(' ')).toContain(t);
    // (a line with nothing of an eluent is not listed)
    const d = newCompound('1', 'x');
    parseData('White solid. 95% ee (HPLC, Chiralpak AD-H, 1.0 mL/min, 254 nm).', d);
    expect(d.unrecognised).toEqual([]);
    for (const t of ['97:3 er (HPLC, Chiralpak AD-H).', 'er = 97:3 (SFC).', '95% ee (HPLC); whether the minor isomer is the enantiomer is not known.']) {
      const n = newCompound('1', 'x');
      parseData(`White solid. ${t}`, n);
      expect(n.unrecognised, t).toEqual([]);
    }
  });
  it('is listed where it is written another way', () => {
    expect(parseEe('95% ee (HPLC, Chiralpak IA 20 mM NH4OAc, 10% iPrOH in hexanes, 1.0 mL/min)').eluent).toBeUndefined();
    for (const e of ['.5% MeCN', '10% aq. MeCN', '10% Et2O in hexanes', 'hexanes/iPrOH 90:10', '5% MeCN, 95% MeCN', '10% iPrOH-hexanes', '10% i‑PrOH in hexanes', '10% isopropyl alcohol in hexanes', '10% (v/v) iPrOH in hexanes', '10 vol% iPrOH in hexanes', '10% co-solvent MeOH', '90/10 hexanes/iPrOH', '10 v/v% iPrOH in hexanes']) {
      const c = newCompound('1', 'x');
      parseData(`White solid. ${line(e)}.`, c);
      expect([c.values.ee.eluent, c.unrecognised.length > 0], e).toEqual([undefined, true]);
    }
  });
});
