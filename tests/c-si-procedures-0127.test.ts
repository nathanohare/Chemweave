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
  it('is found after a number with a point', () => {
    for (const [t, want] of [['2.1. General Procedure A', ['A', '']], ['3. General procedure for the synthesis of amides', ['', 'Synthesis of amides']], ['General procedure for LED-mediated decarboxylation', ['', 'LED-mediated decarboxylation']], ['General Procedure A: Blue LED irradiation', ['A', 'Blue LED irradiation']], ['General procedure for the synthesis of ureas from isocyanates produced in situ', ['', 'Synthesis of ureas from isocyanates produced in situ']], ['General procedure C3–H borylation', ['', 'C3–H borylation']]] as [string, string[]][]) expect(heads(t), t).toEqual([want]);
  });
  it('may say synthetic, and is no other heading', () => {
    expect(heads('General Synthetic Procedure A')).toEqual([['A', '']]);
    for (const t of ['General Methods', 'General Method A', 'Standard Procedure A', 'Standard procedure B', '1. General Methods', 'General Information and Procedures', 'A. General Information', 'B. General Procedures', '3. General Procedures', 'General procedure A afforded the title compound', 'General Method', 'General Method and Materials', 'General method for NMR spectroscopy', 'Standard procedures for handling air-sensitive compounds']) expect(heads(t), t).toEqual([]);
    for (const t of ['Standard procedure A afforded the title compound.', 'A standard procedure with TFA gave the amine 1.', 'A general procedure for amides.', 'Standard procedure B (0.50 mmol scale) afforded the title compound.', 'Standard procedure B (0.50 mmol scale) resulted in a white solid.', 'General method B (0.5 mmol scale).', 'General Method B (from benzaldehyde, 53 mg).']) expect(read('**Toluene (1)**', t, DATA).gps, t).toEqual([]);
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
    const sentence = (gp: string, t: string): string => linked(`**${gp}**`, BODY, '**Toluene (1)**', t, DATA).gps[0].sentence;
    for (const [t, want] of [['Prepared according to General Procedure 1.', 'Prepared according to {GP}.'], ['Prepared by GP 1 in toluene to give 1 as a solid.', 'Prepared by {GP} in toluene to give {product} as a solid.'], ['Prepared according to General Procedure 1 (0.5 mmol scale) from benzaldehyde.', 'Prepared according to {GP} (0.5 mmol scale) from benzaldehyde.'],
      ['Prepared according to the general procedure (1.0 mmol scale) from benzaldehyde.', 'Prepared according to the general procedure (1.0 mmol scale) from benzaldehyde.']]) expect(sentence('General Procedure 1', t), t).toBe(want);
    for (const [t, want] of [['Prepared by GP A (Table 1, entry 3), eluting with hexanes/EtOAc 10:1, to give 1.', 'Prepared by {GP} (Table 1, entry 3), eluting with hexanes/EtOAc 10:1, to give {product}.'], ['Obtained from benzaldehyde (GP A) as a solid.', 'Obtained from benzaldehyde ({GP}) as a solid.'], ['Obtained by the general procedure (A, 0.5 mmol scale) from benzaldehyde.', 'Obtained by the {GP} (0.5 mmol scale) from benzaldehyde.']]) expect(sentence('General Procedure A', t), t).toBe(want);
  });
  it('keeps a number in a name, an amount or a reference apart from the compounds’ numbers', () => {
    const two = (a: string, b: string): string => linked('**General Procedure A**', BODY, '**2-Methylbiphenyl (2)**', `${a}`, DATA, '**3-Methylbiphenyl (3)**', `${b}`, DATA).gps[0].sentence;
    for (const t of ['2-Methylbiphenyl was prepared according to General Procedure A.', 'Prepared according to General Procedure A with 2 equiv of base.', 'Prepared according to General Procedure A to give 2-methylbiphenyl.', 'Prepared according to General Procedure A, see Table 2.']) expect(two(t, t.replace(/2/g, '3')), t).not.toContain('{product}');
    expect(two('Compound 2 was prepared according to General Procedure A.', 'Compound 3 was prepared according to General Procedure A.')).toBe('Compound {product} was prepared according to {GP}.');
    for (const t of ['2 was prepared according to General Procedure A.', 'Biaryl 2 was prepared according to General Procedure A.', 'Prepared according to General Procedure A to give the desired biaryl 2 (45 mg, 50%).', 'Following General Procedure A, 2 was obtained as a solid.', 'The title compound, 2, was prepared according to General Procedure A.', 'According to General Procedure A, 2 (45 mg, 50%) was isolated.', 'Following General Procedure A, biaryl 2 (45 mg) was obtained.', 'Biaryl 2 has been prepared according to General Procedure A.', 'General Procedure A afforded the desired product, 2, as an oil.', 'General Procedure A provided biphenyl 2 after chromatography.']) expect(two(t, t.replace(/\b2\b/g, '3')), t).toContain('{product}');
    const one = (t: string, gp = 'General Procedure A'): string => linked(`**${gp}**`, BODY, '**2-Methylbiphenyl (2)**', t, DATA).gps[0].sentence;
    expect(one('Prepared according to General Procedure A to afford 2-methylbiphenyl.')).toBe('Prepared according to {GP} to afford 2-methylbiphenyl.');
    expect(one('Compound 2 was prepared according to General Procedure A.')).toBe('Compound {product} was prepared according to {GP}.');
    expect(one('Prepared by the general procedure (1,25 mmol scale).', 'General Procedure 1')).toBe('Prepared by the general procedure (1,25 mmol scale).');
  });
  it('takes only what is called the scale, or the starting material’s amount, for it', () => {
    const two = (a: string, b: string): unknown[] => linked('**General Procedure A**', BODY, '**Toluene (1)**', `Prepared according to General Procedure A ${a}.`, DATA, '**Ethylbenzene (2)**', `Prepared according to General Procedure A ${b}.`, DATA).compounds.map((c) => c.values.scale?.value);
    expect(two('with Pd(PPh3)4 (0.01 mmol)', 'with Pd(PPh3)4 (0.01 mmol)')).toEqual([undefined, undefined]);
    expect(two('with Pd(PPh3)4 (0.01 mmol)', 'with Pd(PPh3)4 (0.02 mmol)')).toEqual([undefined, undefined]);
    for (const t of ['from benzaldehyde, Pd(PPh3)4 (0.01 mmol) and base', 'from benzaldehyde (50 mg) plus B2pin2 (0.75 mmol)', 'from benzaldehyde, then NaBH4 (0.75 mmol)']) expect(two(t, t), t).toEqual([undefined, undefined]);
    for (const t of ['from bromobenzene (0.50 mmol)', 'from *p*-cresol (54 mg, 0.50 mmol)']) expect(two(t, t), t).toEqual(['0.50', '0.50']);
    expect(two('from bromobenzene over Pd/C (0.05 mmol)', 'from bromobenzene over Pd/C (0.05 mmol)')).toEqual([undefined, undefined]);
    // (two amounts stay two)
    expect(linked('**General Procedure A**', BODY, '**Toluene (1)**', 'Prepared according to General Procedure A on a 0.50 mmol scale with NaH (0.50 mmol).', DATA, '**Ethylbenzene (2)**', 'Prepared according to General Procedure A on a 1.0 mmol scale with NaH (1.0 mmol).', DATA).gps[0].sentence).not.toMatch(/\{scale\}.*\{scale\}/);
    expect(two('on a 0.50 mmol scale', 'on a 0.50 mmol scale')).toEqual(['0.50', '0.50']);
  });
  it('is not the number of a reference or an amount', () => {
    const two = ['General Procedure 1', 'General Procedure 2'];
    for (const t of ['Prepared according to the general procedure [1,2] from benzaldehyde.', 'Prepared according to the general procedure [1] from benzaldehyde.', 'Prepared according to the general procedure [2b] from benzaldehyde.', 'Prepared by the general procedure (1.0 mmol scale).', 'Prepared by the general procedure (1 mmol scale).']) expect(cited(two, t), t).toBe('');
    expect(cited(['General Procedure A'], 'Prepared according to the general procedure [1,2] from benzaldehyde.')).toBe('');
    expect(cited(two, 'Prepared by general procedure (2).')).toBe('2');
    expect(cited(two, 'Prepared according to a reported general procedure^{2} from benzaldehyde.')).toBe('');
  });
  it('that names another procedure, or two, goes to none', () => {
    for (const t of ['(B, 0.5 mmol scale)', '(B; 80 °C)', '(GP B)', '(B.1)']) expect(cited(['General Procedure A'], `Prepared according to the general procedure ${t} from benzaldehyde.`), t).toBe('');
    const ab = ['General Procedure A', 'General Procedure B'];
    expect(cited(ab, 'Prepared according to the general procedure (B, 0.5 mmol scale).')).toBe('B');
    for (const t of ['GP A/B', 'General Procedure A or B']) expect(cited(ab, `Prepared according to ${t}.`), t).toBe('');
    expect(cited(ab, 'Prepared according to General Procedure A or B (1.0 mmol scale).')).toBe('');
    expect(cited(ab, 'Prepared according to Procedure B (0.5 mmol scale).')).toBe('B');
    for (const t of ['General Procedure A and 4-methoxybenzaldehyde (136 mg, 1.00 mmol)', 'General Procedure A and 4 Å molecular sieves']) expect(cited(ab, `Prepared using ${t}.`), t).toBe('A');
    for (const t of ['Prepared according to Procedure A reported in the literature.', 'Purified according to Purification Procedure A.', 'Prepared by Method B, Procedure A of ref 3.', 'Prepared according to Procedure A and B.', 'Prepared according to Procedure A/B.', 'Prepared according to Procedure A in ref. 4.']) expect(cited(ab, t), t).toBe('');
    const plan = linked(...ab.flatMap((l) => [`**${l}**`, BODY]), '**Toluene (1)**', 'Prepared according to GP B from benzaldehyde. The product was deprotected according to GP A.', DATA);
    expect([plan.gps.find((g) => g.key === plan.compounds[0].gp_key)?.label, plan.warnings.filter((w) => /after other steps/.test(w))]).toEqual(['B', []]);
  });
  it('goes to none where two procedures have its label', () => {
    expect(linked('**General Procedure A**', BODY, '**General Procedure A**', BODY, '**Toluene (1)**', 'Prepared according to General Procedure A.', DATA).compounds[0].gp_key).toBe('');
  });
});

describe('a compound’s sentence', () => {
  it('goes to the procedure with the label it cites', () => {
    const two = ['General Procedure 2a', 'General Procedure 2b'];
    for (const t of ['Prepared according to General Procedure 2b from benzaldehyde.', 'Prepared following GP2b.']) expect(cited(two, t), t).toBe('2b');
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
