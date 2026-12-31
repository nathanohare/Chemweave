import { createRequire } from 'node:module';
import { beforeAll, describe, expect, it } from 'vitest';
import { panelProps } from '../src/chem/props';
import { pkaDrawingAtoms, pkaMarks, analysisHtml } from '../src/ui/analysis-panel';
import type { ExplainedSite } from '../src/chem/pka-sites';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); });
const propsOf = (smiles: string) => { const m = RDKit.get_mol(smiles); try { return panelProps(RDKit, m); } finally { m.delete(); } };
const sitesOf = (smiles: string): ExplainedSite[] => propsOf(smiles).pka;
const known = (smiles: string, group: string) => sitesOf(smiles).find((s) => s.group === group)?.known;

describe('the measured compound each site is compared with', () => {
  // The values: Brown, McDaniel and Häfliger 1955 (benzoic acid 4.21, phenol 9.94, pyridine 5.14);
  // Dippy, Hughes and Rozanski, J. Chem. Soc. 1959, 2492 (acetic acid 4.76); Ballinger and Long,
  // J. Am. Chem. Soc. 1960, 82, 795 (ethanol 15.9); Hall, J. Am. Chem. Soc. 1957, 79, 5441 (amines)
  it.each([
    ['O=[N+]([O-])c1ccc(O)cc1', 'phenol OH', 'phenol', 9.94],
    ['O=C(O)c1ccc([N+](=O)[O-])cc1', 'carboxylic acid', 'benzoic acid', 4.21],
    ['O=C(O)CCl', 'carboxylic acid', 'acetic acid', 4.76],
    ['OCC(F)(F)F', 'alcohol OH', 'ethanol', 15.9],
    ['C1CNCCO1', 'secondary amine', 'piperidine', 11.22],
    ['CCNCC', 'secondary amine', 'dimethylamine', 10.64],
    ['Cc1ccncc1', 'pyridine N', 'pyridine', 5.14],
  ])('%s: the %s with %s', (smiles, group, name, pka) => {
    expect(known(smiles, group)).toMatchObject({ name, pka });
  });

  it('compares a reference compound with the one before it, never with itself', () => {
    // the same sources as above; cyclohexylamine 10.64: Hall 1957
    expect(known('Oc1ccccc1', 'phenol OH')?.name).toBe('ethanol');
    expect(known('OC(=O)c1ccccc1', 'carboxylic acid')?.name).toBe('acetic acid');
    expect(known('CC(=O)O', 'carboxylic acid')?.name).toBe('ethanol');
    expect(known('Nc1ccccc1', 'aniline N')?.name).toBe('cyclohexylamine');
    expect(known('CCO', 'alcohol OH')).toBeUndefined();
  });

  it('gives resonance for phenol against ethanol, and for the nitro group of 4-nitrophenol', () => {
    expect(known('Oc1ccccc1', 'phenol OH')?.reasons.map((f) => f.cls)).toContain('resonance');
    expect(known('O=[N+]([O-])c1ccc(O)cc1', 'phenol OH')?.reasons.find((f) => f.cls === 'resonance')?.text).toMatch(/lone pair/);
  });
});

describe('sites of one molecule in order', () => {
  // Ref: a carboxylic acid (benzoic acid 4.21) is a stronger acid than a phenol (9.94), Brown et al. 1955, as above
  it('says why the first is more acidic than the second, and nothing for the last', () => {
    const acids = sitesOf('O=C(O)c1ccc(O)cc1').filter((s) => s.kind === 'acid');
    expect(acids.map((s) => s.group)).toEqual(['carboxylic acid', 'phenol OH']);
    expect(acids[0].next?.summary).toContain('phenol OH');
    expect(acids[0].next?.reasons.length).toBeGreaterThan(0);
    expect(acids[1].next).toBeUndefined();
  });

  // no source needed: these check which effects are told and how, not a value
  it('tells groups along a chain together, near and far', () => {
    const e = sitesOf('OCC(O)CO').find((x) => x.known)!.known!;
    expect(e.reasons.filter((f) => f.cls === 'induction').map((f) => f.text)).toEqual([expect.stringMatching(/^The two OH groups pull/)]);
  });
  it('does not call one charge near both sites a gain and a loss', () => {
    // no source needed: the wording only (cysteine's COOH against its SH)
    const e = sitesOf('SCC(N)C(=O)O')[0].next!;
    expect(e.against.map((f) => f.cls)).not.toContain('charge');
  });
  it('gives an alkyl group in another position as a push, not as resonance', () => {
    // no source needed: the wording only (4-methylcatechol's two OH groups)
    const e = sitesOf('Cc1ccc(O)c(O)c1')[0].next!;
    expect([...e.reasons, ...e.against].some((f) => f.cls === 'resonance' && /methyl/.test(f.text))).toBe(false);
    expect(e.reasons[0].text).toMatch(/methyl group is (meta|para) instead of (meta|para), and pushes less/);
  });
  it('calls the acid beside an amine a carboxylate, since it has lost its hydrogen by then', () => {
    // no source needed: the wording only (alanine)
    expect(sitesOf('CC(N)C(=O)O').find((x) => x.kind === 'base')!.known!.reasons[0].text).toMatch(/CO₂⁻ group \(the acid has lost its H⁺ at this pH\)/);
  });
  it('does not say the ring nitrogen both takes and gives back the lone pair of 4-(dimethylamino)pyridine', () => {
    // no source needed: the wording only
    const e = sitesOf('CN(C)c1ccncc1').find((x) => x.group === 'aniline N')!.known!;
    expect(e.against.map((f) => f.cls)).not.toContain('resonance');
  });

  it('numbers the sites on the drawing and marks one reason at a time', () => {
    const s = sitesOf('O=C(O)c1ccc(O)cc1'), at = s.findIndex((x) => x.group === 'phenol OH');
    const marks = pkaMarks(s, at);
    expect(marks.numbers.map((n) => n.text)).toEqual(['1', '2']);
    expect(marks.numbers[1].atom).toBe(s[at].atom);
    expect(pkaMarks(s, at, 'known:reasons:0').atoms).toEqual(s[at].known!.reasons[0].atoms);
    expect(pkaMarks(s, 99)).toEqual({ atoms: [], numbers: [] });
  });

  it('lists a long peptide without reasons past the twelfth site, and a very large molecule without any', () => {
    const many = sitesOf('OC(=O)' + 'CC(C(=O)O)'.repeat(15) + 'C').filter((s) => s.kind === 'acid');
    expect(many.length).toBeGreaterThan(12);
    expect(many[0].known).toBeDefined();
    expect(many[12].known).toBeUndefined();
    expect(sitesOf('C'.repeat(130) + 'C(=O)O')[0].known).toBeUndefined();
  });

  it('reads a salt and a structure with no site', () => {
    expect(() => sitesOf('[Na+].[O-]C(=O)c1ccccc1')).not.toThrow();
    expect(sitesOf('CCCC')).toEqual([]);
  });
});

describe('the panel', () => {
  it('writes the sites with their reasons, and a site without any as a plain line', () => {
    const props = propsOf('O=C(O)c1ccc(O)cc1');
    const r = { formula: 'C7H6O3', exact: 138.03, mw: 138.12, charge: 0, smiles: 'x', props };
    const html = analysisHtml(r, 0, '[M+H]+', {});
    expect(html).toContain('Compared with site 2');
    expect(html).toContain('Compared with phenol');
    expect(html).toContain('data-pka-reason="known:reasons:0"');
    const plain = analysisHtml({ ...r, props: { ...props, pka: props.pka.map(({ next: _n, known: _k, ...s }) => s) } }, 0, '[M+H]+', {});
    expect(plain).toContain('<div class="pka-site">');
  });

  it('finds the drawing atoms when hydrogens are drawn, and gives none when the counts differ', () => {
    const atoms = [{ sym: 'O', iso: 0 }, { sym: 'H', iso: 0 }, { sym: 'C', iso: 0 }, { sym: 'H', iso: 2 }];
    expect(pkaDrawingAtoms(atoms, [10, 11, 12, 13], 4)).toEqual([10, 11, 12, 13]);
    expect(pkaDrawingAtoms(atoms, [10, 11, 12, 13], 3)).toEqual([10, 12, 13]);
    expect(pkaDrawingAtoms(atoms, [10, 11, 12, 13], 2)).toEqual([]);
  });
});
