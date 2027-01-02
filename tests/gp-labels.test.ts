// The label of a general procedure, read whole in a heading and in a sentence; and where a compound's number stands for it.
import { describe, expect, it } from 'vitest';
import { findLabel, gpCitations, labelAtStart } from '../src/si/gp-labels';
import { isOwnNumber, isOwnYield } from '../src/si/own-number';

const LABELS = ['A', 'AB', 'A1', 'A12', 'A1.1', 'A-1', 'Aa', 'S1', 'S2a', '1', '12', '2b', '2.1', '2-1', '2.1a', 'I', 'IV', 'VIII', 'IIa', 'III-1', 'b'];

describe('the label of a general procedure', () => {
  it('is read whole from a heading', () => {
    for (const l of LABELS) for (const [before, after] of [[' ', ''], [' ', ': Amide coupling'], [' ', '. Amide coupling'], [' ', ' for amides'], [' ', ' – Amides'], ['-', ':']]) expect(labelAtStart(before + l + after)?.label, before + l + after).toBe(l);
    for (const l of LABELS.filter((x) => !/^\d+[a-z]$/.test(x))) expect(labelAtStart(` (${l}): Amides`)?.label, l).toBe(l);
    for (const t of [' (2a)', ' Amide coupling', ' (0.5 mmol scale)', ' 2 mmol scale', ' In a vial', ' a solution', ' A12345', ' (A']) expect(labelAtStart(t)?.label ?? '', t).toBe('');
    expect(labelAtStart(' A-Suzuki coupling')?.label).toBe('A');
  });
  it('is the same one in every way a sentence writes it, and never another', () => {
    for (const a of LABELS) for (const text of [`General Procedure ${a} was followed.`, `Following general procedure ${a}, it was made.`, `Made by General Procedure **${a}**.`, `Made by **General Procedure ${a}** from it.`, `Made (GP ${a}).`, `GP-${a}: it`]) {
      const [cited, ...more] = gpCitations(text);
      expect([cited?.label, more], text).toEqual([a, []]);
      expect(LABELS[findLabel(cited.label, LABELS)], text).toBe(a);
    }
  });
  it('differs in capitals alone only where one procedure can be meant', () => {
    expect([findLabel('2B', ['2', '2b']), findLabel('IIA', ['II', 'IIa']), findLabel('A–1', ['A', 'A-1'])]).toEqual([1, 1, 1]);
    expect([findLabel('2B', ['2']), findLabel('A1', ['A-1']), findLabel('A-C', ['A', 'B', 'C']), findLabel('iia', ['IIa', 'IIA'])]).toEqual([-1, -1, -1, -1]);
  });
  it('is no reference’s number and no word', () => {
    for (const t of ['the general procedure^{2}', 'the general procedure^{2} was used', 'the general procedure (2)', 'the general procedure [2]', 'general procedure as described', 'general procedure in THF', 'general procedure to give it', 'general procedure a solution', 'general procedures', 'General Procedures A and B', 'the general procedure, 2 mmol scale', 'the general procedure 2 mmol']) expect(gpCitations(t).map((c) => c.label), t).toEqual(['']);
    for (const t of ['by GPC.', 'by GPS', 'the PGP A', 'the procedure A']) expect(gpCitations(t).filter((c) => c.label && !c.glued), t).toEqual([]);
  });
  it('is a paper’s procedure where the text says so', () => {
    for (const t of ['a reported general procedure', 'the literature general procedure', 'the general procedure^{2}', 'the general procedure of Smith', 'the general procedure reported by Smith']) expect(gpCitations(t)[0].literature, t).toBe(true);
    for (const t of ['the general procedure.^{2}', 'the general procedure', 'the general procedure described above', 'the general procedure from aniline']) expect(gpCitations(t)[0].literature, t).toBe(false);
  });
});

describe('a compound’s number', () => {
  /** Where the number stands for the compound, marked with «». */
  const own = (text: string, cid: string): string => {
    let out = '', from = 0;
    for (let at = text.indexOf(cid); at >= 0; at = text.indexOf(cid, at + 1)) if (isOwnNumber(text, at, cid)) { out += `${text.slice(from, at)}«${cid}»`; from = at + cid.length; }
    return out + text.slice(from);
  };
  it('stands for it in bold, as the product and as a subject', () => {
    for (const t of ['to give **«1»** (20 mg)', 'gave «1» as a white solid', 'to afford the title compound «1».', 'yielding amide «1» in 50% yield', 'to give 4-methylbiphenyl («1») as a solid', '4-Methylbiphenyl («1») was prepared by it', 'Compound «1» was prepared', '«1» was prepared', 'for the synthesis of «1» from it', 'to give *rac*-**«1»**', 'gave **(«1»)**']) expect(own(t.replace(/[«»]/g, ''), '1'), t).toBe(t);
    for (const t of ['from it, «2a» was made', 'amide «2a» (20 mg)', 'to give («2a»)']) expect(own(t.replace(/[«»]/g, ''), '2a'), t).toBe(t);
  });
  it('is nothing but a number elsewhere', () => {
    for (const t of ['(1.0 mmol)', '1 mmol scale', 'with 1 mmol bromide', '1 equiv', 'for 1 h', 'at 1 atm', '1-bromobutane', '1,2-dichloroethane', '1:1 hexanes', '1/1', 'THF (1 mL)', '^{1}H NMR', 'as reported.^{1}', 'CH_{1}', 'General Procedure 1 gave it', 'General Procedure **1** gave it', 'Step 1', 'Scheme 1', '(1)', 'aniline (1) in THF', 'to give 1 g of it', 'gave 1.5 g', 'gave 1 mmol', '10% and 11', 'stirred 1 day', 'from 1']) expect(own(t, '1'), t).toBe(t);
    for (const t of ['2-methylbiphenyl', 'to give 2-methylbiphenyl', 'gave 2,4-dinitrophenol', '(2 × 10 mL)', 'the 2 layers']) expect(own(t, '2'), t).toBe(t);
    for (const [t, cid] of [['stirred for 2h', '2h'], ['5g of silica', '5g'], ['Scheme 2a', '2a'], ['2a-c', '2a'], ['12a', '2a'], ['1H NMR', '1H']]) expect(own(t, cid), t).toBe(t);
  });
  it('and its yield are told from other percentages', () => {
    for (const [a, b] of [['to give **2a** (20 mg, 88%', ')'], ['gave it in 88%', ' yield'], ['it, 88%', ' isolated yield'], ['Yield: 88%', '.'], ['gave it in 88%', ' as a solid']]) expect(isOwnYield(a, b), a + b).toBe(true);
    for (const [a, b] of [['gave it (88%', ' ee)'], ['gave it with 88%', ' conv.'], ['H_{2}O_{2} (30%', ')'], ['chromatography to give it (10%', ' EtOAc/hexanes)'], ['Pd/C (10%', ', 5 mg)']]) expect(isOwnYield(a, b), a + b).toBe(false);
  });
});
