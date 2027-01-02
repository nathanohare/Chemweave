// Import SI: a reagent's amount is not the reaction scale.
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
const UNCLEAR = /none is called the scale/;

describe('the reaction scale of compounds made by one general procedure', () => {
  it('is not that of a yield in brackets, and has a blank of its own beside another amount', () => {
    const p = plan('General Procedure A was followed on a 0.20 mmol scale (yield on a 5 mmol scale: 78%).', 'General Procedure A was followed on a 0.20 mmol scale (yield on a 4 mmol scale: 70%).');
    expect(p.compounds.map((c) => c.values.scale)).toEqual([{ value: '0.20', unit: 'mmol' }, { value: '0.20', unit: 'mmol' }]);
    const gave = plan('General Procedure A was followed from toluene (78% on a 5.0 mmol scale).', 'General Procedure A was followed from benzene (70% on a 5.0 mmol scale).');
    expect(gave.compounds.map((c) => c.values.scale)).toEqual([undefined, undefined]);
    const obtained = plan('The title compound was obtained according to General Procedure A on a 0.20 mmol scale.', 'The title compound was obtained according to General Procedure A on a 0.20 mmol scale.');
    expect(obtained.compounds.map((c) => c.values.scale?.value)).toEqual(['0.20', '0.20']);
    const after = plan('General Procedure A was followed on a 0.20 mmol scale; yield 78% on a 5 mmol scale.', 'General Procedure A was followed on a 0.20 mmol scale; yield 70% on a 4 mmol scale.');
    expect(after.compounds.map((c) => c.values.scale?.value)).toEqual(['0.20', '0.20']);
    const h = plan('General Procedure A was followed on a 0.20-mmol scale.', 'General Procedure A was followed on a 0.30-mmol scale.');
    expect(h.compounds.map((c) => c.values.scale)).toEqual([{ value: '0.20', unit: 'mmol' }, { value: '0.30', unit: 'mmol' }]);
    expect(h.gps[0].sentence).toContain('on a {amount} scale');
    const q = plan('General Procedure A was followed with K2CO3 (2mmol) on a 1-mmol scale.', 'General Procedure A was followed with K2CO3 (4mmol) on a 2-mmol scale.');
    expect(q.gps[0].sentence).toContain('K2CO3 ({amount}) on a {amount 2} scale');
    expect(q.compounds.map((c) => c.values.scale)).toEqual([{ value: '1', unit: 'mmol' }, { value: '2', unit: 'mmol' }]);
  });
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
      ['from 4-bromotoluene (34.2 mg, 0.20 mmol).', 'from 4-bromoanisole (37.4 mg, 0.20 mmol).', '0.20']]) {
      const p = plan(...[a, b].map((x) => `General Procedure A was followed ${x}`));
      expect([p.compounds.map((c) => c.values.scale?.value), p.warnings.filter((w) => UNCLEAR.test(w))], a).toEqual([[scale, scale], []]);
    }
  });
  it('is empty, and said so, where no amount is called the scale', () => {
    for (const [a, b] of [['using 4-bromotoluene (34.2 mg, 0.20 mmol) and Pd(PPh3)4 (2 mol%).', 'using 4-bromoanisole (37.4 mg, 0.20 mmol) and Pd(PPh3)4 (5 mol%).'], ['with the bromide (1.0 mmol) to afford the product (0.83 mmol, 83%).', 'with the bromide (1.0 mmol) to afford the product (0.75 mmol, 75%).'],
      ['from 4-bromotoluene (171 mg) and phenylboronic acid (1.5 mmol).', 'from 4-bromoanisole (187 mg) and phenylboronic acid (1.5 mmol).'], ['from 4-bromotoluene with Pd(OAc)2 (0.010 mmol).', 'from 4-bromoanisole with Pd(OAc)2 (0.010 mmol).'], ['from 4-bromotoluene (2.0 equiv, 1.0 mmol).', 'from 4-bromoanisole (2.0 equiv, 1.0 mmol).']]) {
      const p = plan(...[a, b].map((x) => `General Procedure A was followed ${x}`));
      expect([p.compounds.map((c) => c.values.scale), p.warnings.filter((w) => UNCLEAR.test(w)).length, p.gps[0].sentence.includes('{scale}')], a).toEqual([[undefined, undefined], 1, false]);
    }
  });
  it('is not an amount of the next sentence, after a reference’s raised number and a bold compound number', () => {
    const p = plan('General Procedure A was followed with the bromide (5.0 mmol).^{3} **1** was then dried over 500 µmol of a drying agent.', 'General Procedure A was followed with the bromide (5.0 mmol).');
    expect([p.compounds.map((c) => c.values.scale), p.warnings.filter((w) => UNCLEAR.test(w)).length]).toEqual([[undefined, undefined], 1]);
    const steps = 'Benzaldehyde (5.0 mmol) was stirred with hydroxylamine.^{3} **1** was then reduced according to General Procedure A.', later = plan(steps);
    expect([later.compounds[0].gp_key, later.compounds[0].procedure]).toEqual(['', steps]);
  });
});

describe('the reaction scale', () => {
  const scales = (a: string, b: string) => plan(...[a, b].map((x) => `General Procedure A was followed ${x}`));
  it('is the one before “scale”, with a hyphen too', () => {
    const p = scales('on a 0.2-mmol scale from 4-bromotoluene and K2CO3 (0.40 mmol).', 'on a 0.2-mmol scale from 4-bromoanisole and K2CO3 (0.40 mmol).');
    for (const c of p.compounds) expect([undefined, '0.2']).toContain(c.values.scale?.value);
  });
  it('is not the product’s amount, a concentration, a resin’s loading or the catalyst’s amount', () => {
    for (const [a, b] of [['the title compound was obtained (101.4 mg, 0.83 mmol, 83%).', 'the title compound was obtained (102.1 mg, 0.75 mmol, 75%).'], ['with the bromide (0.5 mmol) in THF (0.1 mmol mL^{−1}).', 'with the bromide (0.5 mmol) in THF (0.2 mmol mL^{−1}).'],
      ['with the bromide (0.5 mmol) in THF (0.1 mmol mL⁻¹).', 'with the bromide (0.5 mmol) in THF (0.2 mmol mL⁻¹).'], ['with Wang resin (1.1 mmol g^{−1}).', 'with Wang resin (0.8 mmol g^{−1}).'], ['with the catalyst (0.1 mmol, 10 mol%).', 'with the catalyst (0.2 mmol, 10 mol%).'],
      ['the title compound was prepared as a colorless oil (31 mg, 0.15 mmol, 75% yield).', 'the title compound was prepared as a colorless oil (33 mg, 0.17 mmol, 85% yield).'], ['the title compound was prepared in 75% yield (31 mg, 0.15 mmol).', 'the title compound was prepared in 85% yield (33 mg, 0.17 mmol).'],
      ['with 4-bromotoluene (34 mg) and phenylboronic acid (0.40 mmol, 2.0 equiv).', 'with 4-bromoanisole (37 mg) and phenylboronic acid (0.40 mmol, 2.0 equiv).'], ['with 4-bromotoluene (171 mg) and Pd(OAc)2 (2.2 mg, 0.010 mmol, 0.05 equiv).', 'with 4-bromoanisole (187 mg) and Pd(OAc)2 (2.2 mg, 0.010 mmol, 0.05 equiv).'],
      ['on a 1.0 g scale with 4-bromotoluene and K2CO3 (12 mmol).', 'on a 1.0 g scale with 4-bromoanisole and K2CO3 (12 mmol).']]) {
      const p = I.analyse(['**General Procedure A**', BODY, ...[a, b].flatMap((x, i) => [`**${NAMES[i]} (${i + 1})**`, a.startsWith('the title') ? `Following General Procedure A, ${x}` : `General Procedure A was followed ${x}`, DATA])].map(para));
      expect(p.compounds.map((c) => c.values.scale), a).toEqual([undefined, undefined]);
    }
  });
  it('is never the amount of two reagents, one of an amino acid or a concentration', () => {
    for (const [a, b] of [['with the bromide (1mmol) and K2CO3 (2mmol).', 'with the bromide (2mmol) and K2CO3 (4mmol).'], ['with 1.0 mmol L-alanine and K2CO3 (2.0 mmol).', 'with 1.5 mmol L-alanine and K2CO3 (2.0 mmol).'], ['with a solution of the bromide (0.20 mmol/mL).', 'with a solution of the bromide (0.20 mmol/mL).'], ['with the bromide in THF (0.1 mmol mL^{−1}).', 'with the bromide in THF (0.1 mmol mL^{−1}).'], ['with the bromide and gave the product (0.83 mmol).', 'with the bromide and gave the product (0.83 mmol).']]) {
      const p = scales(a!, b!);
      expect(p.compounds.map((c) => c.values.scale), a).toEqual([undefined, undefined]);
      expect(p.gps[0]?.sentence ?? '', a).not.toContain('{scale}');
    }
    for (const [a, b] of [['on a 1 mmol scale with K2CO3 (3.0 mmol).', 'on a 2 mmol scale with K2CO3 (3.0 mmol).'], ['on a 1 mmol reaction scale.', 'on a 2 mmol reaction scale.'], ['on a scale of 1 mmol.', 'on a scale of 2 mmol.']]) {
      const p = scales(a!, b!);
      expect([p.gps[0].sentence.includes('{scale}'), ...p.compounds.map((c) => c.values.scale)], a).toEqual([true, { value: '1', unit: 'mmol' }, { value: '2', unit: 'mmol' }]);
    }
    // (a hyphen is printed as it is written)
    const hyphen = scales('on a 1-mmol scale.', 'on a 2-mmol scale.');
    expect([hyphen.gps[0].sentence.includes('{scale}'), hyphen.compounds.map((c) => [c.values.scale?.value, Object.values(c.gp_values)])]).toEqual([false, [['1', ['1-mmol']], ['2', ['2-mmol']]]]);
    for (const x of ['from 4-bromotoluene (34 mg, 0.2 mmol) (78% on a 5.0 mmol scale).', 'with the bromide (0.2 mmol); a 5.0 mmol scale run gave a lower yield.', 'with the bromide (1.0 mmol) instead of the 5 mmol scale.', 'with the ylide prepared from methyltriphenylphosphonium bromide (429 mg, 1.2 mmol).']) expect(scales(x, x).compounds.map((c) => c.values.scale), x).toEqual([undefined, undefined]);
  });
});
