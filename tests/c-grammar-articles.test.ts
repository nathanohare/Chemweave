// The grammar check on sentences of chemistry papers. (no source needed: no chemistry values)
import { describe, expect, it } from 'vitest';
import { grammarIssues } from '../src/text/grammar';

const found = (text: string) => grammarIssues(text).map((i) => `${i.kind}: ${text.slice(i.start, i.end)} → ${i.fix}`);

describe('"a" and "an" in chemistry', () => {
  it('asks for "a" before urea, usable and ubiquitous', () => {
    expect(found('It gave a urea, a urethane, a ureide, a uracil, a uridine, a usable yield and a ubiquitous motif, in a OneDrive folder.')).toEqual([]);
    expect(found('It gave an urea in an usable yield.')).toEqual(['article: an → a', 'article: an → a']);
    expect(found('There was a urgent need and a ulcer.')).toEqual(['article: a → an', 'article: a → an']);
  });
  it('leaves either article before a formula or a symbol, which is read in two ways', () => {
    for (const w of ['N2 atmosphere', 'H2 balloon', 'F2 stream', 'L2 ligand', 'H2SO4 solution', 'Fe(III) salt', 'Ni(0) complex', 'Si–O bond', 'Mo catalyst', 'Au catalyst', 'Ag salt',
      'Fmoc group', 'Ms group', 'Rf value', 'ylide', 'ynone', 'ynamide', 'herb', 'hν source', 'Ugi reaction']) {
      expect(found(`It used a ${w}.`), `a ${w}`).toEqual([]);
      expect(found(`It used an ${w}.`), `an ${w}`).toEqual([]);
    }
  });
  it('still finds the wrong article before ordinary words and abbreviations', () => {
    for (const w of ['alkene', 'NMR spectrum', 'IR spectrum', 'orange oil', 'N–H bond', 'hour', 'Al salt']) expect(found(`It used a ${w}.`), w).toEqual(['article: a → an']);
    for (const w of ['flask', 'DFT study', 'Heck reaction', 'Negishi coupling', 'Silica plug', 'Reagent', 'Hexane layer', 'yellow oil', 'yield']) expect(found(`It used an ${w}.`), w).toEqual(['article: an → a']);
  });
});

describe('a sentence that starts with a small letter in chemistry', () => {
  it('is left after dr, ee, aq., ortho- and the like', () => {
    expect(found('The yield was 95%. dr was 5:1, by NMR. ee was 97%, by HPLC. er was high. aq. NaOH was added. sat. NaHCO3 was added. conc. HCl was added. satd. aq. NaCl followed. ortho-Lithiation followed. kcat was high.')).toEqual([]);
    expect(found('Wait ... then add it.')).toEqual([]);
  });
  it('is still found for other words', () => {
    expect(found('It was pure. the yield was high. drying took long. erosion is slow. data fit.')).toEqual(['small-letter: t → T', 'small-letter: d → D', 'small-letter: e → E', 'small-letter: d → D']);
  });
});
