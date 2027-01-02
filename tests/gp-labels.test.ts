// The label of a general procedure, read whole in a heading and in a sentence; and where a compound's number stands for it.
import { describe, expect, it } from 'vitest';
import { findLabel, gpCitations, labelAtStart } from '../src/si/gp-labels';
import { isOwnNumber, isOwnYield } from '../src/si/own-number';

const LABELS = ['A', 'AB', 'A1', 'A12', 'A1.1', 'A-1', 'S1', 'S2a', '1', '12', '2b', '2.1', '2-1', '2.1a', 'I', 'IV', 'VIII', 'IIa', 'III-1', 'b', 'A′'];

describe('the label of a general procedure', () => {
  it('is read whole from a heading', () => {
    for (const l of LABELS) for (const [before, after] of [[' ', ''], [' ', ': Amide coupling'], [' ', '. Amide coupling'], [' ', ' for amides'], [' ', ' – Amides'], ['-', ':']]) expect(labelAtStart(before + l + after)?.label, before + l + after).toBe(l);
    for (const l of LABELS.filter((x) => !/^\d+[a-z]$/.test(x))) expect(labelAtStart(` (${l}): Amides`)?.label, l).toBe(l);
    for (const t of [' (2a)', ' Amide coupling', ' (0.5 mmol scale)', ' 2 mmol scale', ' In a vial', ' N-Alkylation', ' C–H activation', ' – Pd-catalyzed hydrogenation', ' a solution', ' A12345', ' (A']) expect(labelAtStart(t)?.label ?? '', t).toBe('');
    expect([' A-Suzuki coupling', ' C–Reduction', ' a using EDC'].map((t) => labelAtStart(t)?.label)).toEqual(['A', 'C', 'a']);
    expect([' (GP1) for amides', ' GP1: Amides', ' (GP-B)'].map((t) => labelAtStart(t)?.label)).toEqual(['1', '1', 'B']);
  });
  it('is the same one in every way a sentence writes it, and never another', () => {
    for (const a of LABELS) for (const text of [`General Procedure ${a} was followed.`, `Following general procedure ${a}, it was made.`, `Made by General Procedure **${a}**.`, `Made by **General Procedure ${a}** from it.`, `Made (GP ${a}).`, `GP-${a}: it`]) {
      const [cited, ...more] = gpCitations(text);
      expect([cited?.label, more], text).toEqual([a, []]);
      expect(LABELS[findLabel(cited.label, LABELS)], text).toBe(a);
    }
  });
  it('differs in capitals alone only where one procedure can be meant', () => {
    expect([findLabel('2B', ['2', '2b']), findLabel('IIA', ['II', 'IIa']), findLabel('A–1', ['A', 'A-1']), findLabel("A'", ['A', 'A′'])]).toEqual([1, 1, 1, 1]);
    expect([findLabel('2B', ['2']), findLabel('A1', ['A-1']), findLabel('A-C', ['A', 'B', 'C']), findLabel('iia', ['IIa', 'IIA'])]).toEqual([-1, -1, -1, -1]);
  });
  it('is no reference’s number and no word', () => {
    for (const t of ['the general procedure^{2}', 'the general procedure^{2} was used', 'the general procedure (2)', 'the general procedure [2]', 'general procedure as described', 'general procedure in THF', 'general procedure to give it', 'general procedure a solution', 'general procedures', 'General Procedures A and B', 'the general procedure, 2 mmol scale', 'the general procedure 2 mmol', 'the general procedure 2 hr later']) expect(gpCitations(t).map((c) => c.label), t).toEqual(['']);
    for (const t of ['by GPC.', 'by GPS', 'the PGP A', 'the procedure A']) expect(gpCitations(t).filter((c) => c.label && !c.glued), t).toEqual([]);
  });
  it('leaves the formatting marks around it in pairs', () => {
    for (const [t, want] of [['General Procedure **A** from', '{GP} from'], ['**General Procedure A** from', '**{GP}** from'], ['*General Procedure* **A** from', '*{GP}* from'], ['**General Procedure** A from', '**{GP}** from'], ['General Procedure (**A**) from', '{GP} from'], ['the general procedure (GP-A) from', 'the {GP} from'], ['‘General Procedure A’ from', '‘{GP}’ from']]) {
      const [c, ...more] = gpCitations(t);
      expect([c.label, more, `${t.slice(0, c.index)}{GP}${c.marks}${t.slice(c.end)}`], t).toEqual(['A', [], want]);
    }
  });
  it('is a paper’s procedure where the text says so', () => {
    for (const t of ['a reported general procedure', 'the literature general procedure', 'the general procedure^{2}', 'the general procedure of Smith', 'the general procedure reported by Smith', 'General Procedure A of Smith', 'General Procedure A reported by Smith']) expect(gpCitations(t)[0].literature, t).toBe(true);
    for (const t of ['the general procedure.^{2}', 'the general procedure', 'the general procedure described above', 'the general procedure from aniline', 'the general procedure from Aniline', 'the general procedure reported above', 'the general procedure described previously', 'General Procedure A of Section 2', 'General Procedure A described by Scheme 3', 'General Procedure A^{2}']) expect(gpCitations(t)[0].literature, t).toBe(false);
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
    for (const t of ['to give **«1»** (20 mg)', 'gave «1» as a white solid', 'to afford the title compound «1».', 'yielding amide «1» in 50% yield', 'to give 4-methylbiphenyl («1») as a solid', '4-Methylbiphenyl («1») was prepared by it', 'Compound «1» was prepared', '«1» was prepared', 'for the synthesis of «1» from it', 'to give *rac*-**«1»**', 'gave **(«1»)**', 'Following it, «1» was obtained as a solid', 'and «1» was isolated', 'with aniline, amide «1» was obtained', 'to give 45 mg of «1».', 'to give «1» after chromatography', 'to give, after chromatography, «1» as an oil', 'gave «1» quantitatively', 'to give (*S*)-«1» as', 'gave acid chloride «1».', 'Synthesis of «1»: it', 'from it, «1» (52 mg, 65%) was isolated', 'to give *syn*-**«1»** as', 'to give anti-«1» as']) expect(own(t.replace(/[«»]/g, ''), '1'), t).toBe(t);
    for (const t of ['from it, «2a» was made', 'amide «2a» (20 mg)', 'to give («2a»)']) expect(own(t.replace(/[«»]/g, ''), '2a'), t).toBe(t);
    for (const t of ['According to General Procedure 1, «2» was obtained.', 'Following GP1, «2» (20 mg, 50%) was isolated.']) expect(own(t.replace(/[«»]/g, ''), '2'), t).toBe(t);
  });
  it('is nothing but a number elsewhere', () => {
    for (const t of ['(1.0 mmol)', '1 mmol scale', 'with 1 mmol bromide', '1 equiv', 'for 1 h', 'at 1 atm', '1-bromobutane', '1,2-dichloroethane', '1:1 hexanes', '1/1', 'THF (1 mL)', '^{1}H NMR', 'as reported.^{1}', 'CH_{1}', 'General Procedure 1 gave it', 'General Procedure **1** gave it', 'Step 1', 'Scheme 1', '(1)', 'aniline (1) in THF', 'to give 1 g of it', 'gave 1.5 g', 'gave 1 mmol', '10% and 11', 'stirred 1 day', 'from 1', 'Fraction 1 was isolated', 'to give pH 1 and', 'obtained after 1 (one) run', 'gave 1 fraction', 'gave 1 : 1 as the ratio', 'to give a mixture (1 : 1)', 'Fraction 1 (20 mg) was isolated']) expect(own(t, '1'), t).toBe(t);
    for (const t of ['2-methylbiphenyl', 'to give 2-methylbiphenyl', 'gave 2,4-dinitrophenol', '(2 × 10 mL)', 'the 2 layers', 'Steps 1 and 2 were performed', 'fractions 1, 2 were combined', 'General Procedures 1 and 2 were followed']) expect(own(t, '2'), t).toBe(t);
    for (const [t, cid] of [['was obtained after 3h.', '3h'], ['stirred for 2h', '2h'], ['5g of silica', '5g'], ['Scheme 2a', '2a'], ['2a-c', '2a'], ['12a', '2a'], ['1H NMR', '1H']]) expect(own(t, cid), t).toBe(t);
  });
  it('that looks like a time or a mass follows where its role is clear', () => {
    for (const [t, cid] of [['from it, «2h» was obtained', '2h'], ['to give amide «3g» (20 mg)', '3g'], ['«S7» was obtained', 'S7']]) expect(own(t.replace(/[«»]/g, ''), cid), t).toBe(t);
  });
  it('and its yield are told from other percentages', () => {
    for (const [a, b] of [['to give **2a** (20 mg, 88%', ')'], ['gave it in 88%', ' yield'], ['it, 88%', ' isolated yield'], ['Yield: 88%', '.'], ['gave it in 88%', ' as a solid'], ['to give it in 88%', ' (123 mg)'], ['gave it in 88%', ' after chromatography'], ['was isolated as a solid (45 mg, 88%', ')']]) expect(isOwnYield(a, b), a + b).toBe(true);
    for (const [a, b] of [['gave it (88%', ' ee)'], ['gave it with 88%', ' conv.'], ['H_{2}O_{2} (30%', ')'], ['chromatography to give it (10%', ' EtOAc/hexanes)'], ['Pd/C (10%', ', 5 mg)']]) expect(isOwnYield(a, b), a + b).toBe(false);
  });
});
