// Import SI: a compound that cites a general procedure after other sentences keeps its text in the order it was printed.
// The texts are made up, of textbook compounds, and only read back (no source needed: read as printed).
import { describe, expect, it } from 'vitest';
import { parseMarkup } from '../src/si/markup';
import * as I from '../src/si/si-import';
import { applyPlan } from '../src/si/si-import-apply';
import { MemoryFolder } from '../src/si/folder';
import { JournalFolder } from '../src/si/journal';
import { SiProject } from '../src/si/project';
import { fillSentence } from '../src/si/procedures';
import * as Rd from '../src/si/si-import-read';

const para = (markup: string): Rd.Para => ({ ...Rd.newPara(Rd.mergeRuns(parseMarkup(markup)[0]?.runs ?? [])) });
const BODY = 'To a vial was added the aryl bromide (0.20 mmol) and toluene (1 mL). The mixture was stirred at 100 °C for 16 h.';
const DATA = 'White solid (20 mg, 50%). 1H NMR (400 MHz, CDCl3) δ 7.40 (m, 5H), 2.10 (s, 3H).';
const linked = (...lines: string[]): I.ImportPlan => I.analyse(lines.map(para));
const LATER = / after other sentences: /;

describe('a general procedure cited by a compound', () => {
  it('after other sentences leaves the text as it is, and says so', () => {
    for (const steps of ['Benzaldehyde (1.0 mmol) was stirred with hydroxylamine for 2 h. The crude oxime was then reduced according to General Procedure A.', 'We reduced nitrobenzene with iron. The resulting aniline was acetylated according to General Procedure A.', 'Reduce nitrobenzene with iron. Acetylate the aniline according to General Procedure A.']) {
      const plan = linked('**General Procedure A**', BODY, '**Toluene (1)**', steps, DATA);
      expect([plan.compounds[0].gp_key, plan.compounds[0].procedure], steps).toEqual(['', steps]);
      expect(plan.warnings.filter((w) => LATER.test(w)), steps).toEqual([expect.stringMatching(/^1 cites General Procedure A after other sentences/)]);
    }
  });
  it('names all such compounds in one warning', () => {
    const t = 'The ester was hydrolyzed with LiOH. The acid was coupled according to General Procedure A.';
    expect(linked('**General Procedure A**', BODY, '**Toluene (1)**', t, DATA, '**Ethylbenzene (2)**', t, DATA).warnings.filter((w) => LATER.test(w))).toEqual([expect.stringMatching(/^1, 2 cite General Procedure A/)]);
  });
  it('in its first sentence is linked as before, also where it cites another one later', () => {
    const one = linked('**General Procedure A**', BODY, '**Toluene (1)**', 'Prepared according to General Procedure A from benzaldehyde. The product was dried.', DATA);
    expect([one.compounds[0].gp_key, one.warnings.filter((w) => LATER.test(w))]).toEqual([one.gps[0].key, []]);
  });
  it('after another one, or after a reference’s number, is not linked to either', () => {
    for (const steps of ['Prepared according to General Procedure B from benzaldehyde. The product was deprotected according to General Procedure A.', 'Made from benzaldehyde instead of following General Procedure B. The product was deprotected according to General Procedure A.', 'Benzaldehyde was stirred with hydroxylamine.^{3} The crude oxime was reduced according to General Procedure A.']) {
      const plan = linked('**General Procedure A**', BODY, '**General Procedure B**', BODY, '**Toluene (1)**', steps, DATA);
      expect([plan.compounds[0].gp_key, plan.compounds[0].procedure, plan.gps[0].named_by], steps).toEqual(['', steps, ['1']]);
    }
  });
  it('leaves the other compounds’ sentences as they were with it', () => {
    const first = (amount: string) => `General Procedure A was followed with the bromide (${amount} mmol) and K2CO3 (2.0 equiv).`;
    const late = 'The bromide was dried. General Procedure A was followed with the bromide (1.5 mmol) and K2CO3 (2.0 equiv).';
    const plan = linked('**General Procedure A**', BODY, '**Toluene (1)**', first('1.0'), DATA, '**Ethylbenzene (2)**', first('1.0'), DATA, '**Cumene (3)**', late, DATA);
    const [one, two, three] = plan.compounds;
    expect([one.gp_key, two.gp_key, three.gp_key, three.procedure]).toEqual([plan.gps[0].key, plan.gps[0].key, '', late]);
    // (the amount differs in the three sentences, so it is a blank of the shared one, filled for each)
    expect(plan.gps[0].sentence).toMatch(/the bromide \(\{value\} mmol\) and K2CO3 \(2\.0 equiv\)/);
    expect([one, two, three].map((c) => c.gp_values)).toEqual([{ value: '1.0' }, { value: '1.0' }, {}]);
  });
  it('is told where its name in the text is no longer the procedure’s', async () => {
    const p = await SiProject.create(new JournalFolder(new MemoryFolder('P')), 'P');
    const plan = (id: string) => linked('**General Procedure A**', BODY, `**Toluene (${id})**`, 'Nitrobenzene was reduced with iron. The aniline was acetylated according to General Procedure A.', DATA);
    expect((await applyPlan(p, plan('1'), 'a.docx', { sectionName: 'One' })).notes.join()).not.toContain('still says');
    const { notes } = await applyPlan(p, plan('2'), 'b.docx', { sectionName: 'Two' });
    expect(notes).toContainEqual(expect.stringMatching(/^The text of 2 still says General Procedure A, which is now General Procedure B: change it there\.$/));
  });
});

describe('a general procedure’s label and the numbers in its sentence', () => {
  const plain = (c: I.ImportedCompound, plan: I.ImportPlan, number: string): string => {
    const gp = plan.gps.find((g) => g.key === c.gp_key)!, y = c.values.yield?.percent, s = c.values.scale;
    const auto = { gp: [{ text: gp.name }], product: [{ text: number }], ...(y ? { yield: [{ text: `${y}%` }] } : {}), ...(s ? { scale: [{ text: `${s.value} ${s.unit}` }] } : {}) };
    return fillSentence(gp.sentence, c.gp_values, auto as never).map((r) => r.text).join('');
  };
  it('renumbering a compound changes its number and no amount, time or name', () => {
    const cases: [string, (n: string) => string][] = [
      ['1', (n) => `General Procedure A was followed with the bromide (1.0 mmol) at 25 °C for 1 h to give **${n}**.`],
      ['1', (n) => `Following General Procedure A with 1 mmol bromide to give ${n} as a white solid.`],
      ['2', (n) => `General Procedure A with 2-bromotoluene (2 equiv) and water (2 × 5 mL) to give 2-methylbiphenyl (${n}).`],
      ['2', () => 'General Procedure A was followed to give 2-methylbiphenyl as an oil.'],
      ['4', (n) => `Following General Procedure A, ${n} (52 mg, 65%) was isolated.`],
      ['1', (n) => `General Procedure A was followed with hexanes/EtOAc 1 : 1 to give *syn*-**${n}**.`],
      ['1', () => 'General Procedure A was followed on a 1 mmol scale.^{1}'],
    ];
    for (const [id, text] of cases) {
      const plan = linked('**General Procedure A**', BODY, `**Toluene (${id})**`, text(id), DATA), [c] = plan.compounds;
      expect([plain(c, plan, id), plain(c, plan, '97')], text(id)).toEqual([id, '97'].map((n) => text(n).replace(/\*+|\^\{|\}/g, '')));
    }
  });
  it('also right after a procedure’s number', () => {
    const text = (n: string) => `According to General Procedure 1, ${n} was obtained.`;
    const plan = linked('**General Procedure 1**', BODY, '**Toluene (2)**', text('2'), DATA);
    expect(plain(plan.compounds[0], plan, '97')).toBe(text('97'));
  });
  it('the same for a sentence that several compounds share', () => {
    const text = (n: string, k: string) => `General Procedure A was followed on a ${k} mmol scale to give **${n}**.`;
    const plan = linked('**General Procedure A**', BODY, '**Toluene (1)**', text('1', '1'), DATA, '**Ethylbenzene (2)**', text('2', '2'), DATA);
    expect(plan.compounds.map((c) => plain(c, plan, '97'))).toEqual([text('97', '1'), text('97', '2')].map((t) => t.replace(/\*\*/g, '')));
  });
  it('a label is read whole, and a compound is linked to that procedure only', () => {
    const labels = ['A', 'A1', 'A-1', 'A1.1', '2', '2b', '2.1', 'II', 'IIa'];
    for (const cited of labels) {
      const plan = linked(...labels.flatMap((l) => [`**General Procedure ${l}**`, BODY]), '**Toluene (7)**', `General Procedure ${cited} was followed.`, DATA);
      expect([plan.gps.map((g) => g.label), plan.gps.find((g) => g.key === plan.compounds[0].gp_key)?.label], cited).toEqual([labels, cited]);
    }
    const plan = linked('**General Procedure A**', BODY, '**Toluene (7)**', 'General Procedure A-1 was followed.', DATA);
    expect([plan.compounds[0].gp_key, plan.compounds[0].procedure]).toEqual(['', 'General Procedure A-1 was followed.']);
    expect(plan.warnings).toContainEqual(expect.stringMatching(/^7 cites General Procedure A-1, but no procedure with that label was found/));
  });
  it('a procedure with no label gets none that a compound cites', () => {
    const plan = linked('**General Procedure for Amides**', BODY, '**General Procedure for Esters**', BODY, '**Toluene (7)**', 'General Procedure A was followed.', DATA);
    expect([plan.gps.map((g) => g.label), plan.compounds[0].gp_key]).toEqual([['B', 'C'], '']);
  });
  it('a reference’s number after “procedure” is no label', () => {
    for (const text of ['Prepared by the general procedure^{2} from aniline.', 'Prepared by the general procedure (2) from aniline.']) {
      expect(linked('**General Procedure 1**', BODY, '**General Procedure 2**', BODY, '**Toluene (7)**', text, DATA).compounds[0].gp_key, text).toBe('');
    }
  });
  it('a compound’s first sentence about a procedure is no new procedure', () => {
    for (const text of ['General Procedure A (0.5 mmol scale) gave it.', 'General Procedure A gave 2-methylbiphenyl.', 'General Procedure A, 24 h.', 'General Procedure A.', 'General Procedure A from aniline (93 mg, 1.0 mmol).', '**General Procedure A** was followed with aniline.', '**General Procedure A**: aniline (93 mg) was used.', 'General Procedure A: Aniline (93 mg, 1.0 mmol).']) {
      const plan = linked('**General Procedure A**', BODY, '**Toluene (7)**', text, DATA);
      expect([plan.gps.length, plan.compounds[0].gp_key, plan.compounds[0].values.yield?.percent], text).toEqual([1, plan.gps[0].key, '50']);
    }
  });
  it('a second part’s procedures of the same names are still procedures, formatted or not', () => {
    const part = (n: string, heading: string) => [heading, BODY, `**Toluene (${n})**`, 'General Procedure A was followed.', DATA];
    for (const heading of ['**General Procedure A: Oxidation**', 'General Procedure A: Oxidation', `**General Procedure A.** ${BODY}`]) expect(linked(...part('1', '**General Procedure A: Reduction**'), ...part('2', heading)).gps.length, heading).toBe(2);
  });
  it('a heading in any form starts a procedure, also after a compound without data', () => {
    for (const data of [DATA, 'The spectra matched those of a commercial sample.']) for (const heading of ['**General Procedure B** is a modification of a known method: the nitroarene is added.', '*General Procedure B, reduction of nitroarenes*', 'General procedure B, Suzuki coupling.', 'General Procedure B) reduction of nitroarenes', 'General Procedure B using Pd/C', 'General procedure B with Pd/C: To a flask was added it.', '**General Procedure B** nitroarene (1.0 equiv) and Pd/C were stirred in MeOH.', '**General Procedure B**, reduction', 'General Procedure B – Yields of amides', '**General Procedure B: Reaction of in situ produced acid chlorides**', '**General Procedure (GP-B) for amides**']) {
      const plan = linked('**General Procedure A**', BODY, '**Toluene (1)**', 'GP A was followed.', data, heading, BODY, '**Ethylbenzene (2)**', 'Prepared by GP-B from aniline.', DATA);
      expect([plan.gps.map((g) => g.label), plan.compounds[1].gp_key], heading).toEqual([['A', 'B'], plan.gps[1]?.key]);
      expect(plan.warnings.filter((w) => /no procedure with that label/.test(w)), heading).toEqual([]);
    }
  });
});
