// The Stoichiometry Table made from a drawn step never weighs a reagent of a written strength as the pure compound
// (coordinators #3059). The weights are made up, 100 g/mol, and the masses worked out from them by hand.
import { describe, expect, it } from 'vitest';
import { Doc, type Caption } from '../src/model';
import { stoichRows } from '../src/chem/stoich-rows';
import { hasOddNumber, stoichiometryBook, type StoichRow } from '../src/chem/stoichiometry';
import { plainMeasure, rolesOf, schemeItems } from '../src/chem/reaction';
import { stepMembers, type StepMember } from '../src/chem/species';

const rows = async (text: string, role = 'Conditions'): Promise<StoichRow[]> => stoichRows(new Doc(), [{ role, cap: { runs: [{ text }], chem: true } as unknown as Caption, atoms: [], species: [] } as unknown as StepMember], async (m) => ({ results: m.map(() => ({ formula: 'X', mw: 100 })) }));
/** The table of 1 mmol of a starting material and the text's reagents. */
const table = (r: StoichRow[]) => stoichiometryBook([{ role: 'Starting material', name: 'A', mw: 100 }, ...r], 1).sheets[0];

describe('a reagent’s strength', () => {
  it('goes to the Purity column in its plain forms', async () => {
    // 2 equiv of 100 g/mol to 1 mmol is 200 mg of the pure compound: at 60% 333.3 mg, at 30% 666.7 mg
    for (const [t, purity, mass] of [['NaH (60% in mineral oil, 2 equiv)', 60, 200 / 0.6], ['NaH (2 equiv, 60% dispersion in mineral oil)', 60, 200 / 0.6], ['H2O2 (30% aq., 2 equiv)', 30, 200 / 0.3], ['H₂O₂ (30 wt% aq., 2 equiv)', 30, 200 / 0.3]] as const) {
      const sh = table(await rows(t));
      expect(sh.value(2, 7), t).toBe(purity);
      expect(Number(sh.value(2, 6)), t).toBeCloseTo(mass, 6);
      expect(sh.noteAt(2, 7), t).toBeFalsy();
    }
  });
  it('leaves the mass empty, with a note, in any other form until a number is typed', async () => {
    for (const [t, said] of [['NaOH (50 wt%, 2 equiv)', '50 wt%'], ['NaH (60%, 2 equiv)', '60%'], ['HCl (37%, 2 equiv)', '37%'], ['NaOH (50% w/w, 2 equiv)', '50% w/w'], ['m-CPBA (≤77%, 2 equiv)', '≤77%'], ['m-CPBA (25% water, 2 equiv)', '25% water'],
      ['NaH (40 wt% mineral oil, 2 equiv)', '40 wt% mineral oil'], ['H2O2 (30%, w/v, 2 equiv)', '30%, w/v'], ['H2O2 (30% aq., w/v, 2 equiv)', '30% aq., w/v'], ['HCl (12 M / 37% aq., 2 equiv)', '12 M / 37% aq.'], ['NaOH (.5 wt%, 2 equiv)', '.5 wt%'], ['NaOH (50 wt\u2011%, 2 equiv)', '50 wt\u2011%'],
      ['EtOH (95% aq., 2 equiv)', '95% aq.'], ['HCl (35–37%, 2 equiv)', '35–37%'], ['H2O2 (2 equiv), 30% (aq.)', '30% (aq.)'], ['MeI (85%, 2 equiv)', '85%'], ['NaOH (50 weight percent, 2 equiv)', '50 weight percent'],
      ['NaH (2 equiv), 60% (in mineral oil)', '60% (in mineral oil)'], ['NaH (2 equiv), 60% (mineral oil)', '60% (mineral oil)'], ['NH4OH (28% aq., 2 equiv)', '28% aq.'],
      ...['ca. 60% in mineral oil', '≈60% in mineral oil', 'as a 60% dispersion in mineral oil', '60% oil dispersion', '60% by weight in mineral oil', '60 mass% in oil', '60% NaH in mineral oil', 'purity 60%'].map((x) => [`NaH (2 equiv), ${x}`, x] as const), ['H2O2 (2 equiv), as a 30% aq. solution', 'as a 30% aq. solution'],
      ['NH3 (7 N in MeOH, 2 equiv)', '7 N in MeOH'], ['H2O2 (100 vol, 2 equiv)', '100 vol'],
      ['HCl (2 equiv), conc.', 'conc.'], ['HCl (2 equiv), conc. at 0 °C', 'conc. at 0 °C'], ['HCl (2 equiv), conc. dropwise at 0 °C', 'conc. dropwise at 0 °C'], ['HCl (2 equiv), conc. (ice bath)', 'conc. (ice bath)'], ['HCl (2 equiv), conc. (0 °C)', 'conc. (0 °C)'], ['NaCl (2 equiv), sat. aq. added at 0 °C', 'sat. aq. added at 0 °C'], ['HCl (2 equiv), sat. aq. solution, rt', 'sat. aq. solution'], ['H2SO4 (2 equiv), conc. 0 °C', 'conc. 0 °C'], ['HCl (aq) (2 equiv)', 'HCl (aq)'], ['NaH (dispersion, 2 equiv)', 'dispersion'], ['NaH (dispersion in mineral oil, 2 equiv)', 'dispersion in mineral oil'], ['NaOMe (2 equiv), 25 wt% in MeOH', '25 wt% in MeOH'], ['NaOH (10% aq., 2 equiv)', '10% aq.'],
      ['HCl (conc., 2 equiv)', 'conc.'], ['HCl (aq., 2 equiv)', 'aq.'], ['NaOH (50 g/100 mL, 2 equiv)', '50 g/100 mL'], ['NaH (2 equiv), 60% in mineral oil', '60% in mineral oil'], ['NaH (2 equiv)\n(60% in mineral oil)', '(60% in mineral oil)'],
      ['H₂O₂ (2 equiv), 30% aq.', '30% aq.'], ['NaOH (2 equiv), 50 wt%', '50 wt%']] as const) {
      const r = await rows(t), sh = table(r);
      expect(r.filter((x) => x.role === 'Reagent').length, t).toBe(1);
      expect([r[0].mw, r[0].equiv, r[0].purity], t).toEqual([100, 2, undefined]);
      expect(sh.noteAt(2, 7)?.text, t).toContain(`“${said}”`);
      expect(sh.value(2, 6), t).toBe('');
      for (const typed of ['50 wt%', '0', '-5', 'neat']) { sh.setInput(2, 7, typed); expect(sh.value(2, 6), `${t}: ${typed}`).toBe(''); }
      // 200 mg at 50%
      for (const typed of ['50', '50%', '0.5']) { sh.setInput(2, 7, typed); expect(Number(sh.value(2, 6)), `${t}: ${typed}`).toBeCloseTo(400, 6); }
      sh.setInput(2, 7, '');
      expect(sh.value(2, 6), t).toBe('');
    }
  });
  it('is asked for wherever in the text it stands: on the next line, in words that aren’t known, as a concentration', async () => {
    for (const t of ['H2O2\n(30% aq., 2 equiv)', 'H2O2, (30% aq., 2 equiv)', 'NaH (2 equiv), 60% (disp. in mineral oil)', 'NaOMe (2 equiv), 25% (w/w, MeOH)', 'HCl (500 mM, 2 equiv)', 'HCl (1.6 mol L⁻¹, 2 equiv)', 'HCl (37% d=1.19, 2 equiv)', 'HCl (2 equiv), 37% (aq., 12 M)', 'TBHP (70% t-BuOOH, 2 equiv)', 'NaH (2 equiv), THF (0.1 M), 60% (disp. in mineral oil)', 'HCl (2 molar, 2 equiv)', 'H2O2 (100 vols, 2 equiv)']) {
      const sh = table(await rows(t));
      expect(sh.value(2, 6), t).toBe('');
      expect(sh.noteAt(2, 7)?.text, t).toMatch(/\d/);
    }
  });
  it('is not asked for where a yield stands with a temperature, a time, an amount or a ratio', async () => {
    for (const t of ['0 °C (92%)', '10–15 min', '110 to 120 °C, 12–16 h (85%)', '−78 °C to 0 °C', '0 °C → 25 °C, 2 h', 'rt, 12 h (85%)', '85% (1.2 g)', '80 °C, 12 h (78%)', '85% (d.r. 10:1)', '92% (d.r. > 20:1, 99% ee)', '85% (α:β = 3:1)', '85% (endo/exo 9:1)', '85% (10 mmol scale)', '95% conv. (1H NMR)', '92% (¹H NMR)', '85% (isolated)', '85% (by ¹H NMR)', '87% (after recrystallization)', '82% (after column chromatography)', '71% (combined)', '93% (brsm)', 'ca. 80%', '71% combined yield', '87% after recrystallization', '75% (3a)']) {
      expect((await rows(`NaH (2 equiv), MeI (3 equiv), ${t}`)).map((x) => x.percent), t).toEqual([undefined, undefined, undefined]);
    }
    expect((await rows('NaH (2 equiv), MeI (3 equiv), THF, 0.1 M')).map((x) => x.percent)).toEqual([undefined, undefined, undefined, undefined]);
  });
  it('is not asked for of common reagents written without one', async () => {
    for (const t of ['Et3N', 'Me3N', 'Bu4N+', 'n-Bu4NF', 'Et3N·HCl', 'iPr2NEt', 'DIPEA', 'K2CO3', 'Cs2CO3', 'NaH', 'NaBH4', 'LiAlH4', 'PhB(OH)2', 'Pd(PPh3)4', 'CuI', 'NaN3', 'N2H4', 'Me2NH', 'BF3·OEt2', 'mCPBA', 'TBAF', 'HATU', 'DMAP', 'NBS', 'H2', 'MeMgBr', 'TFA', 'SOCl2', 'PCl5', 'CO2', 'CDCl3', 'D2O', 'Mn', 'NaOMe', 'H2SO4', 'AcOH']) {
      const r = await rows(`${t} (2 equiv), THF, 0 °C, 2 h, 85% yield`);
      expect(r.map((x) => x.percent), t).toEqual([undefined, undefined, undefined]);
    }
  });
  it('weighs nothing as the pure compound where words are typed over a strength that was read', async () => {
    const sh = table(await rows('NaH (60% in mineral oil, 2 equiv)'));
    sh.setInput(2, 7, '55 wt%');
    expect(sh.value(2, 6)).toBe('');
    sh.setInput(2, 7, '50');
    expect(Number(sh.value(2, 6))).toBeCloseTo(400, 6);
  });
  it('is asked for of each reagent it may be of', async () => {
    const r = await rows('NaH (2 equiv), MeI (2 equiv), 60% in mineral oil');
    expect(r.map((x) => x.percent)).toEqual(['60% in mineral oil', '60% in mineral oil', undefined]);
  });
  it('is found at the start of the next text box, and a concentration in mol/L is read', async () => {
    const at = (text: string) => ({ role: 'Conditions', cap: { runs: [{ text }], chem: true } as unknown as Caption, atoms: [], species: [] } as unknown as StepMember);
    const r = await stoichRows(new Doc(), [at('NaH (2 equiv)'), at('60% in mineral oil, THF')], async (m) => ({ results: m.map(() => ({ formula: 'X', mw: 100 })) }));
    expect(r.map((x) => [x.name, x.percent])).toEqual([['NaH', '60% in mineral oil'], ['THF', '60% in mineral oil'], ['60% in mineral oil', undefined]]);
    expect((await rows('HCl (2 mol/L, 2 equiv)'))[0]).toMatchObject({ conc: 2, equiv: 2 });
    expect((await rows('HCl (aq)', 'Starting material'))[0].percent).toBe('HCl (aq)');
  });
  it('is never dropped: a concentration, a box of its own, and brackets that no one reads are asked about too', async () => {
    const at = (text: string) => ({ role: 'Conditions', cap: { runs: [{ text }], chem: true } as unknown as Caption, atoms: [], species: [] } as unknown as StepMember);
    const boxes = (...t: string[]) => stoichRows(new Doc(), t.map(at), async (m) => ({ results: m.map(() => ({ formula: 'X', mw: 100 })) }));
    for (const t of ['NaOH (2 equiv, 500 mg mL⁻¹)', 'NaOH (500 mg/mL, 2 equiv)', 'HCl (2 equiv), 500 mM', 'NaH (2 equiv), 60% disp. in mineral oil', 'NaOH (2 equiv), 1 N']) {
      const r = await rows(t), sh = table(r);
      expect([r.filter((x) => x.role === 'Reagent').length, r[0].equiv, sh.value(2, 6)], t).toEqual([1, 2, '']);
      expect(sh.noteAt(2, 7)?.text, t).toMatch(/\d/);
    }
    // (with its concentration read, the table gives the volume: 2 mmol ÷ 1 M = 2000 µL)
    for (const t of ['HCl (2 equiv, 1 M)', 'HCl (1 M, 2 equiv)', 'HCl (2 equiv, 1 mol/l)']) expect(Number(table(await rows(t)).value(2, 10)), t).toBeCloseTo(2000, 6);
    for (const t of ['(4 M in dioxane)', '(2 M)']) { const r = await boxes('HCl (2 equiv)', t); expect([r.length, r[0].percent, table(r).value(2, 6)], t).toEqual([2, t, '']); }
    // (after a solvent it is the mixture's: the reagent keeps its mass)
    expect((await rows('NaH (2 equiv), THF, 0.1 M, 12 h')).map((x) => [x.name, x.percent])).toEqual([['NaH', undefined], ['THF', undefined], ['0.1 M, 12 h', undefined]]);
    for (const t of ['reflux (85%)', 'rt (85%)', 'overnight (85 %)', 'reflux (85% yield)', 'microwave (80% isolated)', 'sealed tube (85%)', '0 °C to rt (82% yield)', 'reflux (85%, 92% ee)', '85% (white solid)', '85% (colorless oil)', '85% (single diastereomer)', '82% yield (white powder)', '85% yield, 98% purity', '85%, 97% pure']) expect((await rows(`NaH (2 equiv), ${t}`))[0].percent, t).toBeUndefined();
  });
  it('is asked for once the weight of a row that couldn’t be read is typed', async () => {
    const sh = table([{ role: 'Reagent', name: 'H2O2 (30%)', equiv: 2, percent: '30%' }]);
    sh.setInput(2, 3, '100');
    expect(sh.value(2, 6)).toBe('');
    sh.setInput(2, 7, '50');
    expect(Number(sh.value(2, 6))).toBeCloseTo(400, 6);
  });
  it('is asked for where the name keeps it', async () => {
    expect((await rows('conc. HCl (2 equiv)'))[0].percent).toBe('conc. HCl');
    for (const t of ['H2O2 (30%) (2 equiv)', '30% H2O2 (2 equiv)', 'H2O2 (30%)']) expect((await rows(t))[0].percent, t).toContain('30%');
  });
  it('is no loading, ee or plain amount', async () => {
    for (const t of ['MeI (2 equiv)', 'MeI (200 mol%)', 'MeI (200 mol %)', 'MeI (2 equiv, 98% ee)', 'MeI (2 equiv, 98% de)', 'MeI (2 equiv, 98% e.e.)', 'MeI (2 equiv, ee 98%)', 'MeI (2 equiv), 85%', 'MeI (2 equiv), 85% (2 steps)', 'MeI (2 equiv), 85% (isolated)', 'MeI (2 equiv), 85% over 2 steps', 'MeI (2 equiv), 85% in 2 steps', 'MeI (2 equiv), (85%)', 'MeI (2 equiv), 85% in one pot', 'MeI (2 equiv), 72% in a single step', 'D2O (2 equiv, 99.9% D)', 'D2O (2 equiv, 99 atom % D)', 'MeI (2 equiv), 50% aq. EtOH', 'MeI (2 equiv), 10% Pd/C']) {
      const sh = table(await rows(t));
      expect(Number(sh.value(2, 6)), t).toBeCloseTo(200, 6);
      expect(sh.noteAt(2, 7), t).toBeFalsy();
    }
    // (a solution's volume needs no purity: 2 mmol ÷ 2.5 M = 800 µL)
    expect(Number(table(await rows('n-BuLi (2.5 M in hexanes, 2 equiv)')).value(2, 10))).toBeCloseTo(800, 6);
  });
  it('is any number beside a reagent that is no ordinary one of a step, in whatever words, and makes no row', async () => {
    for (const t of ['NaOH (2 equiv), 1 N at 0 °C', 'HCl (2 equiv), 4 M at 0 °C', 'NaOMe (2 equiv), 25% solution in MeOH', 'HCl (2 equiv), 4 M in 1,4-dioxane', 'NaOMe (2 equiv), 25% (by weight in MeOH)', 'HCl (2 equiv), 77% (assay by titration)', 'HCl (2 equiv), 37% (12 N)', 'NaOH (2 equiv, 50 g/100 g)', 'NaOH (2 equiv), 500 g/kg', 'NaOH (2 equiv, 1 mol/kg)', 'NaOH (2 equiv), .5 N', 'MeI (2 equiv), 85% in EtOH', 'MeI (2 equiv), 85% (average of two runs)']) expect((await rows(t)).map((r) => [r.role, !!r.percent]), t).toEqual(/[()].*equiv, /.test(t) ? [['Reagent', true]] : [['Reagent', true], ['Conditions', false]]);
    for (const t of ['Pd(PPh3)4 (5 mol%), K2CO3 (2 equiv), dioxane/H2O (4:1), 80 °C, 12 h', 'NaOH (2 equiv), THF, 0 °C, 2 h, 85%', 'Pd2(dba)3 (2 mol%), Cs2CO3, toluene, 110 °C, 24 h, 92% yield, 96% ee', 'K2CO3 (2 equiv), 18-crown-6 (10 mol%), 2-MeTHF, 60 °C', '4 Å MS, CH2Cl2 (10 mL), −20 °C, dr > 20:1', '1. LiAlH4 (3 equiv), THF, 0 °C, 2 h; 2. MsCl, Et3N, 78% (2 steps)', 'CuI (10 mol%), 1,10-phenanthroline (20 mol%), 0→25 °C, 2–4 h', 'PhSH (2 equiv), hν (365 nm), 150 W, 50 psi, 3 × 2 h', 'NaOAc, pH 7.4, 37 °C', 'Fe (10 mA/cm2), 3 F/mol, CCl4/MeCN/H2O 2:2:3']) expect((await rows(t)).filter((r) => r.percent).map((r) => r.name), t).toEqual([]);
    expect((await rows('1. NaBH4 (2 equiv), 90% yield; 2. mCPBA (2 equiv), 77% assay')).filter((r) => r.role === 'Reagent').pop()!.percent).toBe('77% assay');
  });
  it('apart from its reagent is given to none: each one at the arrow is asked about, with the text as typed, and keeps its equivalents', async () => {
    for (const [t, said] of [['H2O2, 30% (aq., 2 equiv)', '30% (aq., 2 equiv)'], ['HCl, 37% (d=1.19) (2 equiv)', '37% (d=1.19) (2 equiv)'], ['H2O2\n(30% aq., 2 equiv)', '(30% aq., 2 equiv)'], ['NaH, 60% in mineral oil (2 equiv)', '60% in mineral oil (2 equiv)']]) {
      const r = await rows(`K2CO3 (3 equiv), ${t}`);
      expect(r.map((x) => [x.role, x.equiv, x.percent]), t).toEqual([['Reagent', 3, said], ['Reagent', undefined, said], ['Conditions', undefined, undefined]]);
      expect([table(r).value(2, 6), table(r).value(3, 6), r[2].name], t).toEqual(['', '', said]);
    }
    // (one whose own strength is written keeps it)
    expect((await rows('n-BuLi (2.5 M in hexanes, 2 equiv), NaH (60% in mineral oil, 2 equiv), MeI, conc.')).map((x) => [x.conc, x.purity, x.percent])).toEqual([[2.5, undefined, undefined], [undefined, 60, undefined], [undefined, undefined, 'conc.'], [undefined, undefined, undefined]]);
  });
  it('written with a compound’s name empties no other mass, and a word that may be a name keeps its row', async () => {
    for (const t of ['1 M HCl', 'sat. NaHCO3', 'sat. aq. NH4Cl', '10% Pd/C (5 mol%)', '1 M TBAF', '1 M L-Selectride', 'AcOH (aq.)', 'n-BuLi 2.5 M', 'Novozym 435', 'HF·pyridine (70% HF)', '1.2 equiv NaH (60%)', 'Amberlyst 15 (50 wt%)', '10 mM Tris buffer', 'brine', 'aq. workup']) expect((await rows(`MeI (2 equiv), ${t}`))[0].percent, t).toBeUndefined();
    for (const t of ['80 oC', '−78 oC', 'DMF, 100 oC, 12 h', '0 C, 2 h', '85%, 20:1 dr', '95:5 er', '10:1 E/Z', 'Yield: 85%', 'Conv. 95%', 'THF, 0 °C, 0.1 M', 'DCE, 0.1 M', '1,4-dioxane, 0.2 M', 'dioxane/water, 0.1 M']) expect((await rows(`MeI (2 equiv), ${t}`)).filter((x) => x.percent), t).toEqual([]);
    // (a compound's number, and a count before a formula)
    for (const t of ['5 (1.2 equiv)', '2 LiCl', '3 DBU']) expect((await rows(`MeI (2 equiv), ${t}`)).map((x) => [x.role, x.percent]), t).toEqual([['Reagent', undefined], ['Reagent', undefined]]);
    expect((await rows('NaH, 1.2 equiv (60%)'))[0].percent).toBe('1.2 equiv (60%)');
    for (const t of ['37% formaldehyde', 'sat. rochelle salt']) expect((await rows(`MeI (2 equiv), ${t}`)).map((x) => [x.name, x.percent]), t).toEqual([['MeI', t], [t, t]]);
  });
  it('is read over the boxes of a real drawing, as the app finds them', async () => {
    const step = async (texts: string[], drawn?: string): Promise<StoichRow[]> => {
      const doc = new Doc();
      let id = 0;
      doc.edit('Draw', () => {
        const [a, b, c, d] = [[0, 0], [14, 0], [200, 0], [214, 0]].map(([x, y]) => doc.addAtom(x, y).id);
        doc.addBond(a, b, 1);
        doc.addBond(c, d, 1);
        id = doc.addArrow({ tail: { x: 40, y: 0 }, head: { x: 170, y: 0 }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5 }).id;
        if (drawn === '') { const [o, p] = [98, 112].map((x) => doc.addAtom(x, -30).id); doc.addBond(o, p, 1); } else if (drawn) doc.addAtom(105, -30).label = drawn;
        texts.forEach((text, i) => doc.addCaption({ x: 105, y: -8 - 14 * (texts.length - 1 - i), runs: [{ text }], justify: 'center' }));
      });
      const m = plainMeasure(doc), items = schemeItems(doc, m);
      const all = await stoichRows(doc, stepMembers(doc, rolesOf(doc.arrows.get(id)!, items, doc.style.bondLength, doc), items, m), async (x) => ({ results: x.map(() => ({ formula: 'X', mw: 100 })) }));
      return all.filter((x) => x.role === 'Reagent');
    };
    for (const texts of [['H2O2', '(30% aq., 5 equiv)'], ['(30% aq., 5 equiv)', 'H2O2'], ['1) H2O2', '(30% aq., 5 equiv)'], ['1. H2O2', '(30% aq., 5 equiv)'], ['(i) H2O2', '(30% aq., 5 equiv)']]) expect((await step(texts)).map((x) => [x.name.slice(-4), x.equiv, x.purity, x.percent]), texts.join()).toEqual([['H2O2', undefined, undefined, '(30% aq., 5 equiv)']]);
    expect((await step(['NaOH', 'H2O2 (5 equiv)', '(50% aq., 2 equiv)'])).map((x) => [x.name, x.equiv, x.percent]).sort()).toEqual([['H2O2', 5, '(50% aq., 2 equiv)'], ['NaOH', undefined, '(50% aq., 2 equiv)']]);
    for (const [texts, said] of [[['NaOH (2 equiv)', '25% solution in MeOH'], '25% solution in MeOH'], [['HCl', '(37%, 2 equiv)'], '(37%, 2 equiv)'], [['HCl (2 equiv)', '(500 mM)'], '(500 mM)']] as [string[], string][]) expect((await step(texts))[0].percent, texts.join()).toBe(said);
    // (on a second line, or in a box of its own, in brackets with the equivalents or after them: never the pure compound's mass, and no row called "1 equiv")
    for (const said of ['(50 wt%, 1 equiv)', '1 equiv (1 M)', '1 equivalent (60%)', '(50 wt%, 2 mmol)', '50 wt%, 2 equiv', '2 equiv, 30% aq.', '37%, 1 equiv']) for (const texts of [[`NaOH\n${said}`], ['NaOH', said], [`${said}\nNaOH`]]) {
      const r = await step(texts);
      expect(r.map((x) => x.name.includes('NaOH')), texts.join()).toEqual([true]);
      expect(r[0].percent, texts.join()).toBeTruthy();
      expect(table(r).value(2, 6), texts.join()).toBe('');
    }
    for (const texts of [['NaOH\n(2 equiv)'], ['NaOH\n2 equiv'], ['NaOH', '85% (1.2 g)']]) expect((await step(texts)).map((x) => [x.name.slice(0, 4), x.percent]), texts.join()).toEqual([['NaOH', undefined]]);
    // (a reagent drawn over the arrow, as a structure or a label; its own box's equivalents aren't its)
    for (const label of ['', 'H2O2']) {
      expect((await step(['(30% aq., 5 equiv)'], label)).map((x) => [x.equiv, x.percent]), label).toEqual([[undefined, '(30% aq., 5 equiv)']]);
      expect((await step(['THF, 0 °C, 2 h, 85%'], label)).map((x) => x.percent), label).toEqual([undefined, undefined]);
    }
    expect((await step(['K2CO3 (2 equiv)', 'NaH (60% in mineral oil, 1.2 equiv)', 'THF, 0 °C, 12 h, 85%'])).map((x) => [x.name, x.percent]).sort()).toEqual([['K2CO3', undefined], ['NaH', undefined], ['THF', undefined]]);
  });
  it('is asked for beside a starting material written as text too', async () => {
    // (not beside a product, whose percentage is its yield)
    for (const [t, role] of [['3a (85%)', 'Product'], ['3a (50 mg, 1 equiv, 85%)', 'Product'], ['1 (92%)', 'Starting material']]) expect((await rows(t, role))[0].percent, t).toBeUndefined();
    const r = await rows('NaOH (50 wt%, 1 equiv)', 'Starting material');
    expect(r[0].percent).toBe('50 wt%');
    expect((await rows('NaOH (1 equiv), 50 wt%', 'Starting material'))[0].percent).toBe('50 wt%');
    expect(stoichiometryBook(r, 1).sheets[0].value(1, 6)).toBe('');
    expect((await rows('NaH (1 equiv), 60% (disp. in mineral oil)', 'Starting material'))[0].percent).toBe('60% (disp. in mineral oil)');
  });
});

describe('a long text in brackets after a yield', () => {
  it('is read at once, whatever it repeats', () => {
    // (each of these words could be split into the yield's own words in two ways, so a text of them took twice as long with each one more)
    for (const word of ['enmeren', 'dr.', ' NMR', 'after a.', 'enantiomer']) {
      const start = performance.now();
      expect(hasOddNumber(`85% (en${word.repeat(Math.floor(270 / word.length))} 7)`)).toBe(true);
      expect(performance.now() - start, word).toBeLessThan(1000);
    }
    expect(hasOddNumber('85% (single enantiomer, white solid)')).toBe(false);
    expect(hasOddNumber('85% (crude, by ¹H NMR, d.r. = 3:1)')).toBe(false);
    expect(hasOddNumber('85% (after col. chromatography)')).toBe(false);
  });
});
