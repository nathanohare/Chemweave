// Import SI: general procedures' headings and the compounds that cite them, as papers print them. Made-up texts of
// textbook compounds, only read back (no source needed: read as printed).
import { describe, expect, it } from 'vitest';
import { parseMarkup } from '../src/si/markup';
import * as I from '../src/si/si-import';
import * as Rd from '../src/si/si-import-read';

const para = (markup: string): Rd.Para => ({ ...Rd.newPara(Rd.mergeRuns(parseMarkup(markup)[0]?.runs ?? [])) });
const BODY = 'To a vial was added the aryl bromide (0.20 mmol) and toluene (1 mL). The mixture was stirred at 100 °C for 16 h.';
const DATA = 'White solid (20 mg, 50%). 1H NMR (400 MHz, CDCl3) δ 7.40 (m, 5H), 2.10 (s, 3H).';
const read = (...lines: string[]): I.ImportPlan => I.analyse(lines.map(para));
const heads = (t: string): [string, string][] => read(`**${t}**`, BODY, '**Toluene (1)**', DATA).gps.map((g) => [g.label, g.title]);
/** The label of the procedure that a compound made "prepared …" goes to, of these. */
const cited = (labels: string[], sentence: string): string => {
  const plan = read(...labels.flatMap((l) => [`**${l}**`, BODY]), '**Toluene (1)**', sentence, DATA);
  I.linkGeneralProcedures(plan);
  return plan.gps.find((g) => g.key === plan.compounds[0].gp_key)?.label ?? '';
};

describe('a general procedure’s heading', () => {
  it('has a label of two parts, in square brackets or after No.', () => {
    for (const [t, want] of [['General Procedure 2b: Hydrogenation', ['2b', 'Hydrogenation']], ['General Procedure A1', ['A1', '']], ['General Procedure IIa', ['IIa', '']], ['General Procedure [A]', ['A', '']], ['General Procedure No. 1', ['1', '']], ['General Procedure #1', ['1', '']], ['General procedure for the reduction (GP2b)', ['2b', 'Reduction']],
      ['General Procedure B – Reductive amination', ['B', 'Reductive amination']], ['General Procedure V', ['V', '']], ['Representative procedure (1.0 mmol scale)', ['', '(1.0 mmol scale)']], ['Representative procedure (5 mmol scale)', ['', '(5 mmol scale)']], ['Representative procedure (1g scale)', ['', '(1g scale)']],
      ['General Procedure (GP IIa)', ['IIa', '']], ['General procedure - N1-alkylation', ['', 'N1-alkylation']], ['General Procedure – O2-mediated oxidation', ['', 'O2-mediated oxidation']]] as [string, string[]][]) expect(heads(t), t).toEqual([want]);
  });
  it('is found after a number or a letter with a point', () => {
    for (const [t, want] of [['2.1. General Procedure A', ['A', '']], ['3. General procedure for the synthesis of amides', ['', 'Synthesis of amides']], ['A. General procedure for the synthesis of amides', ['A', 'Synthesis of amides']]] as [string, string[]][]) expect(heads(t), t).toEqual([want]);
  });
  it('may say method or protocol, but not General Methods', () => {
    for (const t of ['General Method A', 'General Protocol A', 'General Synthetic Procedure A', 'Standard Procedure A', 'General Method A: Suzuki coupling']) expect(heads(t), t).toEqual([['A', t.endsWith('coupling') ? 'Suzuki coupling' : '']]);
    for (const t of ['General Methods', '1. General Methods', 'General Information and Procedures', 'A. General Information', 'General Method', 'General Method and Materials', 'General method for NMR spectroscopy', 'Standard procedures for handling air-sensitive compounds']) expect(heads(t), t).toEqual([]);
    for (const t of ['Standard procedure A afforded the title compound.', 'A standard procedure with TFA gave the amine 1.', 'A general procedure for amides.', 'Standard procedure B (0.50 mmol scale) afforded the title compound.']) expect(read('**Toluene (1)**', t, DATA).gps, t).toEqual([]);
    expect(read('General procedure A was followed. The mixture was stirred.', BODY).gps).toEqual([]);
  });
});

describe('a citation of a procedure', () => {
  const linked = (...lines: string[]): I.ImportPlan => { const plan = read(...lines); I.linkGeneralProcedures(plan); return plan; };
  it('after other steps leaves the text as it is, and says so', () => {
    const steps = 'Benzaldehyde (1.0 mmol) was stirred with hydroxylamine for 2 h. The crude oxime was then reduced according to General Procedure A.';
    const plan = linked('**General Procedure A**', BODY, '**Toluene (1)**', steps, DATA);
    expect([plan.compounds[0].gp_key, plan.compounds[0].procedure]).toEqual(['', steps]);
    expect(plan.warnings.some((w) => w.startsWith('1 cites General Procedure A after other steps'))).toBe(true);
  });
  it('keeps an amount apart from the compound’s number', () => {
    const plan = linked('**General Procedure A**', BODY, '**Toluene (1)**', 'Prepared according to General Procedure A from benzaldehyde (1.0 mmol) in 1 h to give 1 as a solid.', DATA);
    expect(plan.gps[0].sentence).toBe('Prepared according to {GP} from benzaldehyde (1.0 mmol) in 1 h to give {product} as a solid.');
  });
  it('takes only the starting material’s amount for the scale', () => {
    const two = (a: string, b: string): unknown[] => linked('**General Procedure A**', BODY, '**Toluene (1)**', `Prepared according to General Procedure A ${a}.`, DATA, '**Ethylbenzene (2)**', `Prepared according to General Procedure A ${b}.`, DATA).compounds.map((c) => c.values.scale?.value);
    expect(two('with Pd(PPh3)4 (0.01 mmol)', 'with Pd(PPh3)4 (0.01 mmol)')).toEqual([undefined, undefined]);
    expect(two('with Pd(PPh3)4 (0.01 mmol)', 'with Pd(PPh3)4 (0.02 mmol)')).toEqual([undefined, undefined]);
    expect(two('on a 0.50 mmol scale', 'on a 0.50 mmol scale')).toEqual(['0.50', '0.50']);
    expect(two('from bromobenzene (0.50 mmol)', 'from bromobenzene (0.50 mmol)')).toEqual(['0.50', '0.50']);
  });
  it('is not the number of a reference or an amount', () => {
    const two = ['General Procedure 1', 'General Procedure 2'];
    for (const t of ['Prepared according to the general procedure [1,2] from benzaldehyde.', 'Prepared according to the general procedure [1] from benzaldehyde.', 'Prepared by the general procedure (1.0 mmol scale).', 'Prepared by the general procedure (1 mmol scale).']) expect(cited(two, t), t).toBe('');
    expect(cited(['General Procedure A'], 'Prepared according to the general procedure [1,2] from benzaldehyde.')).toBe('');
    expect(cited(two, 'Prepared by general procedure (2).')).toBe('2');
  });
  it('tells a method from a procedure with the same letter', () => {
    const name = (t: string): string | undefined => { const p = linked('**General Procedure A**', BODY, '**General Method A**', BODY, '**Toluene (1)**', t, DATA); return p.gps.find((g) => g.key === p.compounds[0].gp_key)?.original.split('\n')[0]; };
    expect(name('Prepared according to General Method A.')).toBe('General Method A');
    expect(name('Prepared according to General Procedure A.')).toBe('General Procedure A');
    expect(name('Prepared according to GP A.')).toBeUndefined();
  });
});

describe('a compound’s sentence', () => {
  it('goes to the procedure with the label it cites', () => {
    const two = ['General Procedure 2a', 'General Procedure 2b'];
    for (const t of ['Prepared according to General Procedure 2b from benzaldehyde.', 'Prepared following GP2b.', 'Prepared using general method 2b.']) expect(cited(two, t), t).toBe('2b');
    expect(cited(two, 'Prepared according to General Procedure 2c from benzaldehyde.')).toBe('');
    expect(cited(['General Procedure A', 'General Procedure A1'], 'Prepared according to GP-A1.')).toBe('A1');
    expect(cited(['General Procedure A', 'General Procedure A1'], 'Prepared according to GP-A.')).toBe('A');
  });
  it('may leave out “general” before a label', () => {
    expect(cited(['General Procedure A', 'General Procedure B'], 'Prepared according to Procedure B from benzaldehyde.')).toBe('B');
    // (not another procedure's number or reference, nor beside one cited in full)
    for (const t of ['Prepared according to a literature procedure^{1} from benzaldehyde.', 'The same procedure (1.0 mmol scale) was used.', 'Following the same procedure 2-naphthaldehyde gave the product.']) expect(cited(['General Procedure 1', 'General Procedure 2'], t), t).toBe('');
    expect(cited(['General Procedure A', 'General Procedure B'], 'The aldehyde was made by Procedure A and coupled according to General Procedure B.')).toBe('B');
    expect(cited(['General Procedure B'], 'Prepared according to General Procedure A from benzaldehyde.')).toBe('');
    expect(cited(['General Procedure A'], 'Prepared according to a literature procedure.')).toBe('');
  });
});
