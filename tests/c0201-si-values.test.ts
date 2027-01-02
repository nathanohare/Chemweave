// Import SI: values taken from the wrong place, a reagent's amount for the reaction scale and the eluent's ratio for the er.
// The texts are made up, of textbook compounds, and only read back (no source needed: read as printed).
import { describe, expect, it } from 'vitest';
import { parseMarkup } from '../src/si/markup';
import * as I from '../src/si/si-import';
import * as Rd from '../src/si/si-import-read';

const para = (markup: string): Rd.Para => ({ ...Rd.newPara(Rd.mergeRuns(parseMarkup(markup)[0]?.runs ?? [])) });
const BODY = 'To a vial was added the aryl bromide and toluene (1 mL). The mixture was stirred at 100 °C for 16 h.';
const DATA = 'White solid (20 mg, 50%). 1H NMR (400 MHz, CDCl3) δ 7.40 (m, 5H), 2.10 (s, 3H).';
const NAMES = ['Toluene', 'Ethylbenzene', 'Cumene'];
const plan = (...first: string[]): I.ImportPlan => I.analyse(['**General Procedure A**', BODY, ...first.flatMap((t, i) => [`**${NAMES[i]} (${i + 1})**`, t, DATA])].map(para));
const UNCLEAR = /which one is the reaction scale is not clear/;

describe('the reaction scale of compounds made by one general procedure', () => {
  it('is not another reagent’s amount where an amount differs between them, and that is said', () => {
    const base = (n: string) => `General Procedure A was followed with the bromide (${n} mmol) and K2CO3 (2.0 mmol).`, mass = (mg: string, n: string) => `General Procedure A was followed from 4-bromotoluene (${mg} mg, ${n} mmol) and phenylboronic acid (1.5 mmol).`;
    for (const texts of [['1.0', '1.0', '1.5'].map(base), ['1.0', '1.5'].map(base), [mass('171', '1'), mass('342', '2'), mass('85.5', '0.5')]]) {
      const p = plan(...texts);
      expect(p.compounds.map((c) => c.values.scale), texts.join()).toEqual(texts.map(() => undefined));
      expect(p.warnings.filter((w) => UNCLEAR.test(w)), texts.join()).toHaveLength(1);
      // (the reagent's own amount stays in the shared sentence)
      expect(p.gps[0].sentence, texts.join()).toMatch(/(?:K2CO3|phenylboronic acid) \((?:2\.0|1\.5) mmol\)/);
    }
  });
  it('is still the one amount they share, or each one’s own', () => {
    const one = plan(...['toluene', 'benzene'].map((x) => `General Procedure A was followed on a 0.20 mmol scale from ${x}.`));
    expect(one.compounds.map((c) => c.values.scale)).toEqual([{ value: '0.20', unit: 'mmol' }, { value: '0.20', unit: 'mmol' }]);
    expect(one.warnings.filter((w) => UNCLEAR.test(w))).toEqual([]);
    for (const [a, b, scale] of [['on a 0.20 mmol scale with Pd(OAc)2 (5 mol%).', 'on a 0.20 mmol scale with Pd(OAc)2 (10 mol%).', '0.20'], ['on a 0.20 mmol scale with phenylboronic acid (1.5 mmol).', 'on a 0.20 mmol scale with phenylboronic acid (2.0 mmol).', '0.20'],
      ['using 4-bromotoluene (34.2 mg, 0.20 mmol) and Pd(PPh3)4 (2 mol%).', 'using 4-bromoanisole (37.4 mg, 0.20 mmol) and Pd(PPh3)4 (5 mol%).', '0.20'], ['with the bromide (1.0 mmol) to afford the product (0.83 mmol, 83%).', 'with the bromide (1.0 mmol) to afford the product (0.75 mmol, 75%).', '1.0']]) {
      const p = plan(...[a, b].map((x) => `General Procedure A was followed ${x}`));
      expect([p.compounds.map((c) => c.values.scale?.value), p.warnings.filter((w) => UNCLEAR.test(w))], a).toEqual([[scale, scale], []]);
    }
  });
  it('is not an amount of the next sentence, after a reference’s raised number and a bold compound number', () => {
    const p = plan('General Procedure A was followed with the bromide (5.0 mmol).^{3} **1** was then dried over 500 µmol of a drying agent.', 'General Procedure A was followed with the bromide (5.0 mmol).');
    expect([p.compounds.map((c) => c.values.scale), p.warnings.filter((w) => UNCLEAR.test(w)).length]).toEqual([[undefined, undefined], 1]);
    const steps = 'Benzaldehyde (5.0 mmol) was stirred with hydroxylamine.^{3} **1** was then reduced according to General Procedure A.', later = plan(steps);
    expect([later.compounds[0].gp_key, later.compounds[0].procedure]).toEqual(['', steps]);
  });
});

describe('an ee or er', () => {
  it('is never the ratio of the eluent in the same sentence', () => {
    const how = 'Chiralpak AD-H, n-hexane/i-PrOH = 90:10, 1.0 mL/min, 254 nm';
    for (const s of [`The enantiomeric excess was determined by HPLC analysis (${how}): tR = 9.1 min (major), 12.0 min (minor).`, `The enantiomeric ratio was determined by HPLC (${how}).`, 'The enantiomeric ratio was determined by HPLC on Chiralpak AD-H, hexane/i-PrOH = 90:10.', 'The enantiomeric excess was determined by HPLC, n-hexane/i-PrOH (v/v) = 90:10.', 'The enantiomeric excess was determined by HPLC with a mobile phase of 90:10 hexane/i-PrOH.']) expect(I.parseEe(s).value, s).toBeUndefined();
    for (const [s, v] of [[`The enantiomeric excess was determined by HPLC (${how}) to be 95%.`, '95% ee'], [`The enantiomeric ratio was determined to be 97:3 by HPLC (${how}).`, '97:3 er'], ['Enantiomeric excess: 95%.', '95% ee'], ['The enantiomeric ratio R:S was 97:3.', '97:3 er'], ['The enantiomeric ratio of 3a/ent-3a was 97:3.', '97:3 er'], ['The enantiomeric excess was determined by HPLC using n-hexane/i-PrOH = 90:10 to be 95%.', '95% ee'], ['The enantiomeric excess was determined by HPLC at 1 mL/min to be 95%.', '95% ee'], ['The enantiomeric excess determined by HPLC using hexane/EtOH was 95%.', '95% ee']]) expect(I.parseEe(s).value, s).toBe(v);
  });
});
