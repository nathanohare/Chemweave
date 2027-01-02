// Import SI: the eluent of an HPLC or SFC line is saved whole or not at all. The lines are made up and only read back (no source needed: read as printed).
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
    for (const s of ['IR (neat) 1715 cm−1. Purity (HPLC) 99.2%.', 'Spectral data match the literature.', 'mp 101–103 °C. Rf = 0.35 (hexanes/EtOAc 4:1).']) expect(parseCompound('1', 'x', [para(`White solid. ${at} ${s}`)] as never).values.ee?.eluent, s).toBe('10% iPrOH in hexanes');
    const c = parseCompound('1', 'x', [para('White solid. Purified by flash chromatography (gradient of 10 to 50% EtOAc in hexanes). IR (neat) 1715 cm−1. ' + at)] as never);
    expect(c.values.ee?.eluent).toBe('10% iPrOH in hexanes');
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
    expect(parseEe(line('10% dichloromethane')).eluent).toBe('10% dichloromethane');
    for (const t of ['97:3 er (SFC, AD-H, CO2/MeOH 85:15)', '97:3 er (HPLC, OD-H, heptane/EtOH 95:5)', '97:3 er (chiral SFC, IG, isocratic MeOH/CO2)']) {
      const c = parseCompound('1', 'x', [para(`White solid. ${t}.`)] as never);
      expect([c.values.ee.eluent, c.unrecognised.join(' ')], t).toEqual([undefined, expect.stringContaining(t)]);
    }
  });
  it('is saved beside a column with a number or its size, and a purity of its own', () => {
    for (const col of ['Chiralpak IA-3', 'Chiralcel OD-3', 'Lux Cellulose-1', 'Lux 5u Amylose-2', '(S,S)-Whelk-O1', 'Chiralpak AD-H (4.6 × 250 mm)', 'Chiralpak AD-H 4.6 × 250 mm', 'Chiralpak AD-H 250 mm column']) expect(parseEe(`95% ee (HPLC, ${col}, 10% iPrOH in hexanes, 1.0 mL/min, 254 nm, rt)`).eluent, col).toBe('10% iPrOH in hexanes');
    for (const t of ['Purity 99% (HPLC, C18, MeCN/H2O).', 'Rf = 0.35 (hexanes/EtOAc 4:1).']) expect(parseCompound('1', 'x', [{ runs: [{ text: `White solid. 95% ee (HPLC, Chiralpak IA, 10% iPrOH in hexanes, 1.0 mL/min). ${t}` }], page: 1 }] as never).values.ee?.eluent, t).toBe('10% iPrOH in hexanes');
  });
  it('is listed where it is written another way', () => {
    expect(parseEe('95% ee (HPLC, Chiralpak IA 20 mM NH4OAc, 10% iPrOH in hexanes, 1.0 mL/min)').eluent).toBeUndefined();
    for (const e of ['.5% MeCN', '10% aq. MeCN', '10% Et2O in hexanes', 'hexanes/iPrOH 90:10', '5% MeCN, 95% MeCN', '10% iPrOH-hexanes', '10% i‑PrOH in hexanes', '10% isopropyl alcohol in hexanes', '10% (v/v) iPrOH in hexanes', '10 vol% iPrOH in hexanes', '10% co-solvent MeOH', '90/10 hexanes/iPrOH', '10 v/v% iPrOH in hexanes']) {
      const c = newCompound('1', 'x');
      parseData(`White solid. ${line(e)}.`, c);
      expect([c.values.ee.eluent, c.unrecognised.length > 0], e).toEqual([undefined, true]);
    }
  });
  it('is saved beside the yield, a purity and the retention times', () => {
    const at = '95% ee (HPLC, Chiralpak IA, 10% iPrOH in hexanes, 1.0 mL/min, 254 nm';
    for (const s of ['). The ee was unchanged by storage.', '); purity 99% by GC.', ', tR = 9.1 and 12.0 min for the major and minor enantiomers, respectively)', '), t1 = 9.1 min, t2 = 12.0 min', '); 85% yield']) expect(parseEe(at + s).eluent, s).toBe('10% iPrOH in hexanes');
    for (const s of ['Chiral HPLC analysis (Chiralpak IA, 10% iPrOH in hexanes, 1.0 mL/min) showed 95% ee.', 'Enantiomeric excess: 95%, determined by HPLC (Chiralpak IA, 10% iPrOH in hexanes, 1.0 mL/min).']) expect(parseEe(s).eluent, s).toBe('10% iPrOH in hexanes');
  });
  it('is saved after the bracket, with a small 2 in CO₂, and beside a sentence about something else', () => {
    for (const [s, e] of [['(HPLC, Chiralpak IA), 10% iPrOH in hexanes, 95% ee', '10% iPrOH in hexanes'], ['95% ee (SFC, Chiralpak IA, 10% MeOH in CO₂, 2.5 mL/min)', '10% MeOH in CO₂'], ['The enantiomeric excess was 95% as measured by HPLC on Chiralpak AD-H (10% iPrOH in hexanes, 1.0 mL/min), t(major) = 9.1 min, t(minor) = 12.0 min. The absolute configuration was assigned by analogy.', '10% iPrOH in hexanes']]) expect(parseEe(s).eluent, s).toBe(e);
  });
  it('is saved where all of it is read', () => {
    for (const e of ['10% iPrOH in hexanes', '10% i-PrOH in n-hexane', '10% iPrOH/hexanes', '10% iPrOH/90% hexanes', '90% hexanes, 10% iPrOH', '10% iPrOH in hexanes, 0.1% DEA', '10% MeOH in CO2', '10% MeOH']) expect(parseEe(line(e)).eluent, e).toBe(e);
    for (const e of ['10% iPrOH in hexanes (v/v)', '10% iPrOH in hexanes, isocratic', '10% iPrOH in hexanes at 25 °C', '10% iPrOH in hexanes with a flow rate of 1.0 mL/min', '10% iPrOH in hexanes (0.8 mL/min, 230 nm)', '10% iPrOH in hexanes with UV detection at 254 nm', '10% iPrOH in hexanes, 25 °C', 'mobile phase of 10% iPrOH in hexanes', 'isocratic 10% iPrOH in hexanes', '10% iPrOH in hexanes was used as eluent']) expect(parseEe(line(e)).eluent, e).toBe('10% iPrOH in hexanes');
    for (const s of ['HPLC (Chiralpak IA, 4.6 mm × 250 mm, 10% iPrOH in hexanes), 94% ee', '94% ee (SFC, Chiralpak IB, 10% iPrOH in hexanes, 3.0 mL/min, 40 °C, 150 bar, tmajor = 2.1 min, tminor = 3.2 min)', '94% ee, HPLC (10% iPrOH in hexanes, AD-H, 1.0 mL/min, 254 nm): tR = 9.1 min (major), 12.0 min (minor)']) expect(parseEe(s).eluent, s).toBe('10% iPrOH in hexanes');
    for (const size of ['4.6×250 mm', '250x4.6 mm', '4.6 mm ID x 250 mm']) expect(parseEe(`94% ee (HPLC, Chiralpak IA, ${size}, 10% iPrOH in hexanes, 1.0 ml/min, 210, 254 nm, er = 97:3, dr >20:1). Retention times: 9.1 min, 12.0 min`).eluent, size).toBe('10% iPrOH in hexanes');
    for (const s of ['94% ee (HPLC, linear gradient, Chiralpak IA, 10% iPrOH in hexanes)', '94% ee (HPLC analysis of the major diastereomer (Chiralpak IA, 5−80% MeCN in water, 1.0 mL/min))', '94% ee (HPLC: tR = 12.3 min; Chiralpak IA, 5–95% MeCN in water)', '94% ee (HPLC, Chiralpak IA, 10% iPrOH in hexanes) with 0.1% TFA.', '94% ee (HPLC, Chiralpak IA, 10% iPrOH in hexanes), 0.1% TFA as modifier.']) expect(parseEe(s).eluent, s).toBeUndefined();
    expect(parseEe('94% ee, 98% by GC.').eluent).toBeUndefined();
  });
});
