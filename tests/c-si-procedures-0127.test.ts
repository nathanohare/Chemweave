// Import SI: a compound that cites a general procedure after other sentences keeps its text in the order it was printed.
// The texts are made up, of textbook compounds, and only read back (no source needed: read as printed).
import { describe, expect, it } from 'vitest';
import { parseMarkup } from '../src/si/markup';
import * as I from '../src/si/si-import';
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
    const two = linked('**General Procedure A**', BODY, '**General Procedure B**', BODY, '**Toluene (1)**', 'Prepared according to General Procedure B from benzaldehyde. The product was deprotected according to General Procedure A.', DATA);
    expect([two.gps.find((g) => g.key === two.compounds[0].gp_key)?.label, two.warnings.filter((w) => LATER.test(w))]).toEqual(['B', []]);
  });
});
