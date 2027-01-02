// Import SI: a compound that cites a general procedure after other sentences keeps its text in the order it was printed.
// The texts are made up, of textbook compounds, and only read back (no source needed: read as printed).
import { describe, expect, it } from 'vitest';
import { parseMarkup } from '../src/si/markup';
import * as I from '../src/si/si-import';
import { applyPlan } from '../src/si/si-import-apply';
import { MemoryFolder } from '../src/si/folder';
import { JournalFolder } from '../src/si/journal';
import { SiProject } from '../src/si/project';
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
    // (the amount differs in the three sentences, so it is a blank of the shared one, filled for each: the reaction scale)
    expect(plan.gps[0].sentence).toMatch(/the bromide \(\{scale\}\) and K2CO3 \(2\.0 equiv\)/);
    expect([one, two, three].map((c) => c.values.scale)).toEqual([{ value: '1.0', unit: 'mmol' }, { value: '1.0', unit: 'mmol' }, undefined]);
  });
  it('is told where its name in the text is no longer the procedure’s', async () => {
    const p = await SiProject.create(new JournalFolder(new MemoryFolder('P')), 'P');
    const plan = (id: string) => linked('**General Procedure A**', BODY, `**Toluene (${id})**`, 'Nitrobenzene was reduced with iron. The aniline was acetylated according to General Procedure A.', DATA);
    expect((await applyPlan(p, plan('1'), 'a.docx', { sectionName: 'One' })).notes.join()).not.toContain('still says');
    const { notes } = await applyPlan(p, plan('2'), 'b.docx', { sectionName: 'Two' });
    expect(notes).toContainEqual(expect.stringMatching(/^The text of 2 still says General Procedure A, which is now General Procedure B: change it there\.$/));
  });
});
