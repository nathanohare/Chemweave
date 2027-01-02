import { createRequire } from 'node:module';
import { beforeAll, describe, expect, it } from 'vitest';
import { panelProps } from '../src/chem/props';
import { ribbonRow, pkaDrawingAtoms, pkaListed, pkaMarks, pkaNumbers, pkaPreview, pkaPreviewLabel, analysisHtml } from '../src/ui/analysis-panel';
import { WHY_HBOND, WHY_WEAK } from '../src/chem/pka/pka-model';
import type { ExplainedSite } from '../src/chem/pka-sites';
import type { PkaAnswer, PkaFrom, PkaLeftOut, PkaSiteValue } from '../src/chem/pka-answer';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); });
const propsOf = (smiles: string) => { const m = RDKit.get_mol(smiles); try { return panelProps(RDKit, m); } finally { m.delete(); } };
const sitesOf = (smiles: string): ExplainedSite[] => propsOf(smiles).pka;
const known = (smiles: string, group: string) => sitesOf(smiles).find((s) => s.group === group)?.known;

describe('the measured compound each site is compared with', () => {
  // Ref: Brown, McDaniel and Häfliger 1955 (benzoic acid 4.21, phenol 9.94, pyridine 5.14);
  // Dippy, Hughes and Rozanski, J. Chem. Soc. 1959, 2492 (acetic acid 4.76);
  // Ref: Ballinger and Long, J. Am. Chem. Soc. 1960, 82, 795 (ethanol 15.9); Hall, J. Am. Chem. Soc. 1957, 79, 5441 (amines)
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
    expect(known('O=[N+]([O-])c1ccc(O)cc1', 'phenol OH')?.reasons.find((f) => f.cls === 'resonance')?.text).toMatch(/oxygens of the para nitro group/);
  });
});

// What a source gives for one molecule, written by hand: [kind, atoms by their place in the SMILES, group, value] and what else is known.
type Row = [kind: 'acid' | 'base', atoms: number[], group: string, value: number, more?: Partial<PkaSiteValue>];
const answer = (rows: Row[], leftOut: PkaLeftOut[] = []): PkaAnswer => ({
  sites: rows.map(([kind, alike, group, value, more]) => ({ kind, atom: alike[0], alike, group, value, solvent: 'water', range: [value - 1, value + 1], from: { how: 'predicted' }, ...more })), leftOut,
});
const given = (smiles: string, a: PkaAnswer) => { const m = RDKit.get_mol(smiles); try { return panelProps(RDKit, m, () => a); } finally { m.delete(); } };
const htmlFor = (smiles: string, a: PkaAnswer) => analysisHtml({ formula: 'C', exact: 1, mw: 1, charge: 0, smiles, props: given(smiles, a) }, 0, '[M+H]+', {});
const measured = (name: string, paper: string, approx = false): { from: PkaFrom } => ({ from: { how: 'measured', name, paper, approx } });
const shownIn = (html: string) => [...html.matchAll(/class="pka-v">(.*?)<\/span>/g)].map((m) => m[1].replace(/<[^>]*>/g, ''));
const tipsIn = (html: string) => [...html.matchAll(/class="info-icon info-lines" title="([^"]*)"/g)].map((m) => m[1]);

describe('values from a source of their own', () => {
  // no source needed for the values here, unless one is cited: they are made up, to see how they are listed and told
  it('orders acids in water, then in DMSO, then bases, and never compares the solvents', () => {
    const a = answer([['base', [2], 'amide N', -1], ['acid', [2], 'amide N–H', 25.5, { solvent: 'DMSO' }], ['acid', [0], 'amide α C–H', 25]]);
    const [ch, nh, n] = given('CC(N)=O', a).pka;
    expect([ch, nh, n].map((s) => [s.group, s.solvent])).toEqual([['amide α C–H', 'water'], ['amide N–H', 'DMSO'], ['amide N', 'water']]);
    expect(ch.next).toBeUndefined();
    expect(ch.known).toMatchObject({ name: 'methane', pka: null });
    expect(nh.known).toMatchObject({ name: 'ammonia', pka: 41 });
    expect(nh.caveat).toBeUndefined();
    const html = htmlFor('CC(N)=O', a);
    expect(html).toContain('too weak an acid to measure in water');
    expect(shownIn(html)).toEqual(['25.0', '26 in DMSO', '−1.0']);
    expect(tipsIn(html)[1]).toContain('Don’t rank it against values in water');
  });
  it('compares no site in DMSO with a compound measured in water', () => {
    expect(given('Oc1ccccc1', answer([['acid', [0], 'phenol OH', 18, { solvent: 'DMSO' }]])).pka[0].known).toBeUndefined();
  });
  it('gives the textbook reason for each kind of carbon acid', () => {
    const cls = (smiles: string, atom: number, value: number) => given(smiles, answer([['acid', [atom], 'C–H', value]])).pka[0].known!.classes;
    expect(cls('CC(C)=O', 0, 19)).toEqual(['resonance']);
    expect(cls('C#Cc1ccccc1', 0, 23)).toEqual(['orbital']);
    expect(cls('C1=CCC=C1', 2, 15)).toEqual(['aromaticity']);
    expect(cls('Cn1cc[n+](C)c1', 6, 23)).toEqual(['charge', 'orbital']);
    expect(cls('CS(C)(=O)=O', 0, 28)).toEqual(['induction']);
  });
  it('shows one number: whole above 25, and a measured one as measured, with its paper behind the "i"', () => {
    // Ref: acetone 19.16, Chiang, Kresge, Tang and Wirz, J. Am. Chem. Soc. 1984, 106, 460; propene about 44 in DMSO, Bordwell, Acc. Chem. Res. 1988, 21, 456
    const acetone = htmlFor('CC(C)=O', answer([['acid', [0, 2], 'ketone α C–H', 19.16, { range: undefined, ...measured('acetone', 'Chiang et al., J. Am. Chem. Soc. 1984, 106, 460') }]]));
    expect(shownIn(acetone)).toEqual(['19.16 measured']);
    expect(acetone).toContain('(2 positions)');
    expect(acetone).not.toMatch(/Acidic Sites[^<]*<i>K<\/i><sub>a<\/sub> \(est\.\)/);
    expect(tipsIn(acetone)).toEqual(['Measured in water: 19.16 (acetone).\nChiang et al., J. Am. Chem. Soc. 1984, 106, 460']);
    expect(shownIn(htmlFor('C=CC', answer([['acid', [2], 'allylic C–H', 44, { solvent: 'DMSO', ...measured('propene', 'Bordwell', true) }]])))).toEqual(['~44 in DMSO, measured']);
    const far = htmlFor('CCOC(=O)CC', answer([['acid', [5], 'ester α C–H', 25.62, { range: [23.4, 27.8] }]]));
    expect(shownIn(far)).toEqual(['26']);
    expect(tipsIn(far)[0]).toContain('Likely range: 23 to 28 (about 4 in 5 values fall inside).');
  });
  it('names the measured compound a predicted value can be compared with', () => {
    // Ref: phenol 9.94, Brown, McDaniel and Häfliger 1955, as above
    expect(tipsIn(htmlFor('Oc1ccc(C)cc1', answer([['acid', [0], 'phenol OH', 10.2]])))[0]).toMatch(/For comparison, phenol is 9\.94, measured in water\.\nBrown, McDaniel/);
  });
  it('says nothing where the reasons do not bear the value out', () => {
    // no source needed: a nitrophenol given a value above phenol's, and then one below it
    expect(given('O=[N+]([O-])c1ccc(O)cc1', answer([['acid', [7], 'phenol OH', 12]])).pka[0].known).toBeUndefined();
    expect(given('O=[N+]([O-])c1ccc(O)cc1', answer([['acid', [7], 'phenol OH', 7]])).pka[0].known?.verdict).toBe('explained');
    // (a real effect that way, outweighed by a larger one against it: 4-methoxyphenol far below phenol)
    expect(given('COc1ccc(O)cc1', answer([['acid', [6], 'phenol OH', 7]])).pka[0].known).toBeUndefined();
    // (and between two sites: a carboxylic acid given a higher value than the phenol beside it)
    expect(given('O=C(O)c1ccc(O)cc1', answer([['acid', [2], 'carboxylic acid', 12], ['acid', [7], 'phenol OH', 9]])).pka[0]).toMatchObject({ group: 'phenol OH', next: undefined });
  });
  it('numbers equivalent atoms alike, and a site without a value with a "?", with its reasons all the same', () => {
    const out: PkaLeftOut[] = [{ kind: 'acid', atom: 3, alike: [3], group: 'ketone α C–H', why: 'Too weak.' }];
    const a = answer([['acid', [5], 'alcohol OH', 15], ['acid', [0], 'ketone α C–H', 19]], out), p = given('CC(=O)CCO', a), all = pkaListed(p.pka, p.pkaLeftOut);
    expect(pkaMarks(all, 0)).toEqual({ atoms: [5], numbers: [{ atom: 5, text: '1' }, { atom: 0, text: '2' }, { atom: 3, text: '?' }] });
    expect(all[2].known).toMatchObject({ name: 'methane', pka: null, verdict: 'explained' });
    expect(all[2].known!.reasons[0].cls).toBe('resonance');
    expect(pkaPreview(all[2]).form).toBe('base');
    const html = htmlFor('CC(=O)CCO', a);
    expect(html).toMatch(/data-pka-site="0:2"[^>]*>.*not estimated/);
    expect(tipsIn(html).at(-1)).toMatch(/^Too weak\.\nThe simplest compound of this kind, acetone/);
    // (one line for those of one group left out for one reason)
    expect(given('CC(=O)CCO', answer([], [out[0], { ...out[0], atom: 0, alike: [0] }])).pkaLeftOut).toMatchObject([{ alike: [3, 0] }]);
    // (and a lone one is listed and marked too)
    expect(htmlFor('CC(=O)CCO', answer([], out))).toContain('Acidic Sites');
    expect(pkaNumbers(given('CC(=O)CCO', answer([], out)).pkaLeftOut!, 'acid')).toEqual([{ atom: 3, text: '?' }]);
  });
  // Ref: src/kb/pka-key.json, each value with its paper there (tests/kb*.test.ts check it)
  it.each([
    ['CCC(=O)Cc1ccccc1', 4, /acetone, is 19\.16 in water\.\nChiang/], ['CCCC=O', 2, /acetaldehyde, is 16\.7 in water/], ['CCC(=O)OCC', 1, /ethyl acetate, is 25\.6 in water/],
    ['CCC#N', 1, /acetonitrile, is 28\.9 in water/], ['CCS(C)=O', 1, /dimethyl sulfoxide, is 35\.1 in DMSO/], ['CCS(C)(=O)=O', 1, /dimethyl sulfone, is 31\.1 in DMSO/],
    ['CCC#C', 3, /phenylacetylene, is 28\.8 in DMSO/], ['CCc1ccccc1', 1, /toluene, is about 43 in DMSO/], ['CCC(N)=O', 3, /acetamide, is 25\.5 in DMSO/],
    ['CCC(=O)Nc1ccccc1', 4, /acetanilide, is 21\.5 in DMSO/], ['CNc1ccccc1', 1, /aniline, is 30\.6 in DMSO/],
    // (two such groups, an acid's own C–H, or a nitro group: nothing simple stands for it)
    ['CC(=O)CC(C)=O', 3, null], ['CCC(=O)O', 1, null], ['CC[N+](=O)[O-]', 1, null], ['CCC(=O)[O-]', 1, null],
    // (a thioamide or an amidine is no aniline; no source needed: nothing is named)
    ['CC(=S)Nc1ccccc1', 3, null], ['CC(=N)Nc1ccccc1', 3, null],
  ])('%s, atom %i: names the simplest compound of a weak acid\'s kind', (smiles, atom, says) => {
    const why = given(smiles, answer([], [{ kind: 'acid', atom, alike: [atom], group: 'x', why: 'Too weak.' }])).pkaLeftOut![0].why;
    if (says) expect(why).toMatch(says); else expect(why).toBe('Too weak.');
  });
  it('compares no compound with itself beside its counterion, and no group with one it has too', () => {
    // no source needed: what is compared only
    expect(sitesOf('CC(=O)O.[Na+]').find((s) => s.kind === 'acid')!.known?.name).toBe('ethanol');
    // (citric acid's end COOH, with two more in the molecule)
    expect(JSON.stringify(sitesOf('OC(=O)CC(O)(CC(=O)O)C(=O)O'))).not.toMatch(/COOH group[^"]*This carboxylic acid doesn't/);
  });
  it.each([
    // no source needed: names of groups only
    ['O[N+](=O)[O-]', 0, 'acid', 'nitric acid'], ['ON=O', 0, 'acid', 'nitrous acid'], ['OCl', 0, 'acid', 'halogen oxyacid'], ['N=[N+]=[N-]', 0, 'acid', 'hydrazoic acid'], ['CC(N)=N', 2, 'acid', 'amidine N–H'],
    ['N', 0, 'acid', 'ammonia N–H'], ['Cl', 0, 'acid', 'hydrogen halide'], ['O', 0, 'acid', 'water'], ['OO', 0, 'acid', 'peroxide OH'], ['CC(=O)OO', 4, 'acid', 'peroxy acid'],
    ['N#CCC#N', 2, 'acid', 'activated C–H'], ['CC(=O)CC(C)=O', 3, 'acid', '1,3-dicarbonyl C–H'], ['CS(=O)O', 3, 'acid', 'sulfinic acid'], ['OS(=O)(=O)O', 0, 'acid', 'sulfuric acid'],
    ['C#N', 0, 'acid', 'hydrogen cyanide'], ['CC#C', 2, 'acid', 'alkyne C–H'], ['C1=CCC=C1', 2, 'acid', 'C–H'], ['CCO', 2, 'acid', 'alcohol OH'], ['CCS', 2, 'acid', 'thiol SH'],
    ['NC(N)=S', 0, 'acid', 'thioamide N–H'], ['NC(=N)c1ccccc1', 0, 'acid', 'amidine N–H'], ['CC(=O)NC(C)=O', 3, 'acid', 'imide N–H'], ['CC(O)=CC(C)=O', 2, 'acid', 'enol OH'],
    ['CC1=CCC=CN1', 6, 'base', 'enamine N'], ['Nc1ncccn1', 0, 'base', 'amino N'], ['Nc1ccccc1', 0, 'base', 'aniline N'], ['CC=NN', 3, 'base', 'hydrazine N'], ['OS(=O)O', 0, 'acid', 'sulfurous acid'], ['CSO', 2, 'acid', 'sulfenic acid'],
    ['Nc1nccs1', 0, 'acid', 'amino N–H'], ['Nc1nc(C)cs1', 0, 'acid', 'amino N–H'], ['OP(=O)(O)O', 3, 'acid', 'phosphoric acid'], ['CCCC(=O)CC', 2, 'acid', 'ketone α C–H'],
  ] as const)('%s, atom %i: calls the %s %s', (smiles, atom, kind, name) => {
    expect(given(smiles, answer([[kind, [atom], 'activated C-H', 9]])).pka[0].group).toBe(name);
  });
  it('names a measured compound beside a site without a value only when it is the site’s parent', () => {
    // no source needed: made-up values
    const out = (smiles: string, atom: number, kind: 'acid' | 'base', near: [string, string, number], why = 'None.') =>
      given(smiles, answer([], [{ kind, atom, alike: [atom], group: 'x', why, nearest: { name: near[0], smiles: near[1], atom: near[2], value: 9, paper: 'A paper', similarity: 0.5 } }])).pkaLeftOut![0].why;
    expect(out('CN=C(N)N', 1, 'base', ['Guanidinium', 'N=C(N)N', 0])).toBe('None.\nThe closest compound measured, guanidinium, is 9 in water.\nA paper');
    expect(out('CC(=O)NC(=N)N', 5, 'base', ['Guanidinium', 'N=C(N)N', 0])).toBe('None.');
    // (a different group, or only a similar compound)
    expect(out('CC(C)=NO', 3, 'base', ['Acetone semicarbazone', 'CC(C)=NNC(N)=O', 3])).toBe('None.');
    expect(out('O=c1cccc[nH]1', 6, 'acid', ['Uracil', 'O=c1cc[nH]c(=O)[nH]1', 4])).toBe('None.');
    expect(out('Oc1ccccc1C(=O)O', 0, 'acid', ['Phenol', 'Oc1ccccc1', 0], WHY_HBOND)).toBe(WHY_HBOND);
  });
  it.each([
    // no source needed: which molecules get the note only
    ['OC(=O)C=CC(=O)O', 0, true], ['OC(=O)/C=C\\C(=O)O', 0, true], ['OC(=O)C=CCO', 0, true], ['OC(=O)C=C', 0, false], ['OC(=O)C=CC', 0, false], ['OC(=O)CCC(=O)O', 0, false],
    ['OC(=O)c1ccccc1C(=O)O', 0, false], ['OC(=O)C1=C(C(=O)O)CCC1', 0, false], ['CC(=C(C(=O)O)C(=O)O)CO', 4, false],
  ] as const)('%s: says that a prediction leaves cis and trans out: %s, %s', (smiles, atom, says) => {
    const note = (more?: Partial<PkaSiteValue>) => /cis and the trans/.test(given(smiles, answer([['acid', [atom], 'x', 4, more]])).pka[0].caveat ?? '');
    expect(note({ from: { how: 'predicted' } })).toBe(says);
    expect(note({ from: { how: 'measured', paper: 'A paper', approx: false } as PkaSiteValue['from'] })).toBe(false);
  });
  it('lists the H⁺ of a drawn cation as the base’s, and takes an acid salt’s from the oxygen that has it', () => {
    // no source needed: made-up values; which atom and which kind only
    const anilinium = given('[NH3+]c1ccccc1', answer([['acid', [0], 'x', 3.8, { solvent: 'DMSO', ...measured('Anilinium', 'A paper') }], ['base', [0], 'x', 4.6]]));
    expect(anilinium.pka).toMatchObject([{ kind: 'base', value: 4.6, dmso: { value: 3.8 } }]);
    expect(given('[NH4+]', answer([['acid', [0], 'x', 10.5, { solvent: 'DMSO' }]])).pka.map((s) => s.kind)).toEqual(['base']);
    for (const [smiles, atom] of [['[O-]S(=O)(=O)O', 4], ['OS(=O)(=O)[O-]', 0]] as const) {
      const [site] = given(smiles, answer([['acid', [0, 4], 'x', 2]])).pka;
      expect(site).toMatchObject({ atom, ionized: [4 - atom] });
      expect(site.known).toBeUndefined();
    }
    // (an amidinium loses the H⁺ on its cation long before the neutral amidine's N–H)
    expect(given('[NH2+]=C(N)C', answer([['acid', [2], 'x', 27, { solvent: 'DMSO' }]])).pka[0].noPreview).toBe(true);
    expect(given('[NH3+]CC(=O)O', answer([['acid', [4], 'x', 2.3]])).pka[0].noPreview).toBeUndefined();
  });
  it.each([
    // no source needed: names and which oxygens have lost their H⁺ only. (The source may count the charged oxygen as alike, or not.)
    ['[O-]S(=O)(=O)O', 4, [4], [0], 'hydrogen sulfate ion'], ['[O-]P(=O)(O)O', 3, [3, 4], [0], 'dihydrogen phosphate ion'],
    ['[O-]P(=O)([O-])O', 4, [0, 3, 4], [0, 3], 'hydrogen phosphate ion'], ['[O-]C(=O)O', 3, [3], [0], 'hydrogen carbonate ion'],
    ['CP(=O)([O-])O', 4, [4], [3], 'phosphonic acid (anion)'], ['COP(=O)([O-])O', 5, [5], [4], 'phosphoric acid (anion)'],
    ['OS(=O)(=O)O', 4, [0, 4], undefined, 'sulfuric acid'], ['OC(=O)CC(=O)[O-]', 0, [0], undefined, 'carboxylic acid'],
  ] as const)('names %s’s site as the ion’s where it has lost an H⁺', (smiles, atom, alike, ionized, group) => {
    const [site] = given(smiles, answer([['acid', [...alike], 'x', 2]])).pka;
    expect([alike.includes(site.atom as never), site.ionized, site.group]).toEqual([true, ionized, group]);
    expect(atom).toBeGreaterThanOrEqual(0);
  });
  it('shows what was measured for the whole compound on its own line, and no site as measured', () => {
    // no source needed: made-up values
    const html = htmlFor('NCC(=O)O', { ...answer([['acid', [4], 'x', 2.1], ['base', [0], 'x', 9.5]]), compound: [{ name: 'Glycine', solvent: 'water', values: [2.25, 9.75], paper: 'A paper', approx: false }] });
    expect(html).toContain('Measured p<i>K</i><sub>a</sub> of the compound</span><span class="pka-v">2.25, 9.75</span>');
    expect(tipsIn(html).find((t) => t.startsWith('Glycine'))).toMatch(/^Glycine, in water: 2\.25, 9\.75\.\nA paper\n.*does not say which site/);
    expect(shownIn(html).slice(0, 3)).toEqual(['2.25, 9.75', '2.1', '9.5']);
    expect(htmlFor('NCC(=O)O', answer([['acid', [4], 'x', 2.1]]))).not.toContain('pka-whole');
  });
  it('shows the later steps of equivalent sites, how a site was settled, and what overlapping values are', () => {
    // no source needed: made-up values
    const from = (more: object) => ({ how: 'measured' as const, name: 'X', paper: 'A paper', approx: false, ...more });
    const two = answer([['acid', [0, 5], 'x', 1.5]]);
    two.sites[0].from = from({ basis: 'symmetry', later: [4.5] });
    const html = htmlFor('OC(=O)C(=O)O', two);
    expect(html).toContain('<span class="pka-v">1.5, then 4.5 <small>measured</small></span>');
    expect(tipsIn(html).join('\n')).toMatch(/A paper\nThe compound’s sites are equivalent\.\nThis is for losing the first H⁺\. Once it is gone, the next has 4\.5\./);
    // (a diamine takes its first H⁺ at the higher pKa)
    const di = answer([['base', [0, 3], 'x', 10]]);
    di.sites[0].from = from({ basis: 'symmetry', later: [7.5] });
    expect(tipsIn(htmlFor('NCCN', di)).join('\n')).toMatch(/This is for the first H⁺ it takes\. Once it has that one, the next has 7\.5\./);
    // (the note of an overlap is read on both of its sites, and only there)
    const cys = answer([['acid', [6], 'x', 1.7], ['acid', [3], 'x', 8.3], ['base', [0], 'x', 10.8]]), note = 'These lose their protons together';
    cys.sites[0].from = from({ basis: 'paper' });
    cys.sites[1].from = from({ basis: 'paper', coupled: [0], note });
    cys.sites[2].from = from({ basis: 'paper', coupled: [3], note });
    expect(tipsIn(htmlFor('NC(CS)C(=O)O', cys)).filter((t) => /A source assigns it/.test(t) && t.includes(note))).toEqual([]);
    expect(htmlFor('NC(CS)C(=O)O', cys).split(`<p class="muted">${note}</p>`).length - 1).toBe(2);
  });
  it('gives a measured value’s own note behind the i', () => {
    // no source needed: made-up values
    const a = answer([['acid', [0], 'x', 6.35]]);
    a.sites[0].from = { how: 'measured', name: 'Carbonic acid', paper: 'A paper', approx: false, note: 'Printed as H2CO3; Counts dissolved CO2' };
    expect(tipsIn(htmlFor('OC(=O)O', a)).some((t) => /A paper\nCounts dissolved CO2/.test(t) && !/Printed/.test(t))).toBe(true);
  });
  it('says what is the neutral parent’s, and lists one source for it with the others behind the i', () => {
    // no source needed: made-up values
    const row = (values: number[], paper: string, parent = true) => ({ name: 'Carbonic acid', solvent: 'water' as const, values, paper, approx: false, note: 'Printed as X; a note', parent });
    const html = htmlFor('OC(=O)[O-]', { ...answer([]), compound: [row([6.4, 6.3, 3.6], 'One'), row([6.3, 10.3], 'Two')] });
    expect(html).toContain('Measured p<i>K</i><sub>a</sub> of neutral carbonic acid</span><span class="pka-v">6.3, 10.3</span>');
    expect(tipsIn(html).at(-1)).toMatch(/6\.3, 10\.3\.\nTwo\na note\nAnother source: 6\.4, 6\.3, 3\.6\.\nOne\na note\nThis is the neutral compound/);
  });
  it('names a drawn anion’s own atom as the anion, and explains nothing by it', () => {
    // no source needed: made-up values, names only
    for (const [smiles, atom, group, acid] of [['CC(=O)[O-]', 3, 'carboxylate', 'the carboxylic acid'], ['[O-]c1ccccc1', 0, 'phenoxide', 'phenol OH'], ['CC[S-]', 2, 'thiolate', 'thiol SH'], ['O=S(=O)([O-])[O-]', 3, 'sulfate ion', 'the sulfuric acid']] as const) {
      const [s] = given(smiles, answer([['base', [atom], 'x', 5]])).pka;
      expect([s.group, s.known, s.next]).toEqual([group, undefined, undefined]);
      expect(s.caveat).toContain(`conjugate acid (${acid})`);
    }
    expect(given('[NH3+]CC(=O)[O-]', answer([['acid', [0], 'x', 9.6], ['base', [4], 'x', 2.4]])).pka.map((s) => [s.kind, s.group, s.next])).toEqual([['base', 'primary amine', undefined], ['base', 'carboxylate', undefined]]);
    // (a C–H beside a carboxylate has lost no H⁺ of its own)
    expect(given('CC(=O)[O-]', answer([['acid', [0], 'x', 25]])).pka[0].group).not.toContain('anion');
  });
  it('gives no reasons for a value that one measured for the compound disproves', () => {
    // no source needed: made-up values
    const at = (v: number) => given('OC(=O)CCl', { ...answer([['acid', [0], 'x', 4.5]]), compound: [{ name: 'X', solvent: 'water', values: [v], paper: 'A paper' }] }).pka[0];
    expect(at(4.2).known).toBeDefined();
    expect(at(2.8).known).toBeUndefined();
  });
  it('numbers the site compared with by its place in the list, across a salt’s two ions', () => {
    // no source needed: made-up values
    const html = htmlFor('NCCC(=O)O.OC(=O)c1ccc(O)cc1', answer([['acid', [5], 'x', 4.1], ['acid', [6], 'x', 4.5], ['acid', [13], 'x', 9]]));
    expect(html).toContain('Compared with site 3');
    expect(html).not.toContain('Compared with site 2');
  });
  it('shows an amino acid’s carboxylate as such where the reason counts it so', () => {
    // no source needed: what is shown only (glycine)
    const gly = given('NCC(=O)O', answer([['base', [0], 'x', 9.7]])).pka[0], i = gly.known!.reasons.findIndex((f) => /CO₂⁻/.test(f.text));
    expect(pkaPreview(gly, `known:${i < 0 ? 'against' : 'reasons'}:${i < 0 ? gly.known!.against.findIndex((f) => /CO₂⁻/.test(f.text)) : i}`).ions).toContain(4);
  });
  it('sets a hydrochloride’s HCl aside, and compares nothing across separate molecules', () => {
    // no source needed: made-up values
    const salt = given('Cl.Oc1ccc(CCN)cc1', answer([['acid', [0], 'x', -7], ['acid', [1], 'x', 10]]));
    expect(salt.pka.map((s) => [s.group, s.caveat])).toEqual([['phenol OH', undefined]]);
    expect(given('Cl', answer([['acid', [0], 'x', -7]])).pka).toHaveLength(1);
    const two = given('CC(=O)O.Oc1ccccc1', answer([['acid', [3], 'x', 4.8], ['acid', [4], 'x', 10]]));
    expect(two.pka.map((s) => [!!s.next, s.caveat])).toEqual([[false, undefined], [false, undefined]]);
  });
  it('puts the value in DMSO of a site that has one in water behind its "i", and leaves out C–H sites nobody asks for', () => {
    // Ref: ethyl acetoacetate 10.68 in water (Bell 1959) and 14.2 in DMSO (Bordwell 1988), both in src/kb/pka-key.json
    const a = answer([['acid', [5], 'x', 10.68, measured('Ethyl acetoacetate', 'Bell')], ['acid', [5], 'x', 14.2, { solvent: 'DMSO', ...measured('Ethyl acetoacetate', 'Bordwell') }]]);
    expect(shownIn(htmlFor('CCOC(=O)CC(C)=O', a))).toEqual(['10.68 measured']);
    expect(tipsIn(htmlFor('CCOC(=O)CC(C)=O', a))[0]).toContain('Measured in DMSO, not comparable with water: 14.2.\nBordwell');
    const weak = (atom: number): PkaLeftOut => ({ kind: 'acid', atom, alike: [atom], group: 'x', why: WHY_WEAK });
    expect(given('CCCC(=O)O', answer([], [weak(2)])).pkaLeftOut ?? []).toEqual([]);
    expect(given('CCCC(=O)CC', answer([], [weak(2)])).pkaLeftOut).toHaveLength(1);
  });
  it('calls a thiol no sulfide, and compares no sulfonium with its neutral relative', () => {
    // no source needed: the wording only
    expect(JSON.stringify(given('SCC(=O)O', answer([['acid', [4], 'x', 3.6]])).pka)).not.toContain('sulfide');
    expect(given('C[S+](C)(C)=O', answer([], [{ kind: 'acid', atom: 0, alike: [0], group: 'x', why: 'y' }])).pkaLeftOut![0].why).toBe('y');
  });
  it('keeps the other values when one is not a number or a left-out site is not in the molecule', () => {
    const p = given('Oc1ccccc1', answer([['acid', [0], 'phenol OH', 10], ['acid', [1], 'x', NaN]], [{ kind: 'acid', atom: 99, alike: [99], group: 'x', why: 'y' }]));
    expect(p.pka.map((s) => s.group)).toEqual(['phenol OH']);
  });
  it('says the solvent of a DMSO value in the ribbon too', () => {
    const r = { formula: 'C', exact: 1, mw: 1, charge: 0, smiles: 'x', props: given('CC(N)=O', answer([['acid', [2], 'amide N–H', 25.5, { solvent: 'DMSO' }]])) };
    expect(JSON.stringify(ribbonRow('pka', r, '[M+H]+', {}))).toContain('26 (DMSO)');
  });
  it('shows what the source says of the whole molecule', () => {
    expect(htmlFor('CCO', { ...answer([]), note: 'The model does not know boron.' })).toContain('The model does not know boron.');
  });
  it('falls back on the rules, and says so, where the source has no answer or fails', () => {
    const m = RDKit.get_mol('Oc1ccccc1');
    try {
      for (const source of [() => null, () => { throw new Error('x'); }]) expect(panelProps(RDKit, m, source).pka[0]).toMatchObject({ group: 'phenol OH', from: { how: 'estimated' } });
      // (an answer with no sites is an answer)
      expect(panelProps(RDKit, m, () => answer([])).pka).toEqual([]);
    } finally { m.delete(); }
  });
  it("does not tell one site's own group as a substituent on the other", () => {
    const first = given('C#CCN', answer([['acid', [0], 'alkyne C–H', 23], ['acid', [3], 'amine N–H', 35]])).pka[0];
    // an alkyne against an amine: the orbital outweighs the atom (the usual exception to the ARIO order)
    expect(first.next).toMatchObject({ verdict: 'explained', classes: ['orbital'], against: [{ cls: 'atom' }] });
    expect([...first.next!.reasons, ...first.next!.against].map((f) => f.text).join(' ')).not.toMatch(/has an? .*doesn't/);
  });
  it('says site 1 has lost its H⁺ only where water would take it, and not of a measured value', () => {
    const two = (first: number, more?: Partial<PkaSiteValue>) => given('CC(=O)c1ccc(O)cc1', answer([['acid', [7], 'phenol OH', first], ['acid', [0], 'ketone α C–H', 18, more]])).pka[1].caveat;
    expect(two(8)).toMatch(/Assumes site 1/);
    expect(two(15)).toBeUndefined();
    expect(two(8, measured('x', 'y'))).toBeUndefined();
  });
  it("keeps a ketone on a phenol's ring among what spreads its charge, against the ketone's own C–H", () => {
    for (const [smiles, group, value] of [['CC(=O)c1ccc(O)cc1', 'phenol OH', 8], ['CC(=O)c1ccc(S)cc1', 'thiophenol SH', 5]] as const) {
      const e = given(smiles, answer([['acid', [7], group, value], ['acid', [0], 'ketone α C–H', 18]])).pka[0].next!;
      expect(e.reasons.some((f) => f.cls === 'resonance' && /para to the/.test(f.text)), smiles).toBe(true);
      expect(e.against.filter((f) => f.cls === 'resonance'), smiles).toEqual([]);
      expect(e.verdict, smiles).toBe('explained');
    }
  });
  it('tells a benzylic ketone C–H by the ring its charge reaches', () => {
    const l = given('CC(=O)Cc1ccccc1', answer([['acid', [0], 'ketone α C–H', 19], ['acid', [3], 'benzylic ketone α C–H', 16]])).pka;
    expect(l.map((s) => s.atom)).toEqual([3, 0]);
    expect(l[0].next!.reasons[0].text).toContain('ring carbons');
    expect(l[1].known!.reasons[0].text).not.toContain('ring carbons');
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
    expect(e.reasons.filter((f) => f.cls === 'induction').map((f) => f.text)).toEqual([expect.stringMatching(/the two OH groups withdraw/)]);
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
    expect(e.reasons[0].text).toMatch(/methyl group is (meta|para) instead of (meta|para), where it donates less/);
  });
  it('calls the acid beside an amine a carboxylate, since it has lost its hydrogen by then', () => {
    // no source needed: the wording only (alanine)
    expect(sitesOf('CC(N)C(=O)O').find((x) => x.kind === 'base')!.known!.reasons[0].text).toMatch(/CO₂⁻ group \(the acid has lost its H⁺ at this pH\)/);
  });
  it('does not say the ring nitrogen both takes and gives back the lone pair of 4-(dimethylamino)pyridine', () => {
    // no source needed: the wording only
    const e = sitesOf('CN(C)c1ccncc1').find((x) => x.group === 'amino N')!.known!;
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

  it('shows the conjugate base for a site, its structures for resonance, and dipoles from δ+ to δ− for induction', () => {
    // Ref: Clayden, Greeves and Warren, Organic Chemistry, 2nd ed., Oxford 2012, ch. 8 (4-nitrophenol, fluoroacetic acids)
    const nitro = sitesOf('Oc1ccc([N+](=O)[O-])cc1')[0], of = (s: ExplainedSite, cls: string) => `known:reasons:${s.known!.reasons.findIndex((f) => f.cls === cls)}`;
    expect(pkaPreview(nitro)).toEqual({ form: 'base', spread: false, dipoles: [], ions: [], ring: [] });
    expect(pkaPreview(nitro, of(nitro, 'resonance'))).toMatchObject({ spread: true, dipoles: [], ring: [] });
    // (atoms by their place in the SMILES: 4 is the ring carbon, 5 the nitro nitrogen)
    expect(pkaPreview(nitro, of(nitro, 'induction'))).toMatchObject({ spread: false, dipoles: [[4, 5]], ring: [] });
    // Ref: the same: each C–F bond points at its fluorine
    const f3 = sitesOf('OC(=O)C(F)(F)F')[0];
    expect(pkaPreview(f3, of(f3, 'induction')).dipoles).toEqual([[3, 4], [3, 5], [3, 6]]);
    // Ref: the same: an alkyl group pushes, so its arrow points at the ring
    const cresol = sitesOf('Oc1ccc(C)cc1')[0], push = pkaPreview(cresol, of(cresol, 'induction'));
    expect(push.dipoles).toEqual([[5, 4]]);
  });
  it('shows a base as its free base, and an amine near an acid as its ammonium ion', () => {
    // no source needed: what is shown only (aniline, alanine)
    expect(pkaPreview(sitesOf('Nc1ccccc1').find((x) => x.kind === 'base')!).form).toBe('free');
    const ala = sitesOf('CC(N)C(=O)O').find((x) => x.kind === 'acid')!, n = ala.known!.reasons.findIndex((f) => f.cls === 'charge');
    expect(pkaPreview(ala, `known:reasons:${n}`)).toMatchObject({ form: 'base', ions: [2] });
    expect([pkaPreviewLabel('free', 0, 1), pkaPreviewLabel('free', 0, 1, true)]).toEqual(['Free Base', 'Base']);
    expect([pkaPreviewLabel('base', 0, 1), pkaPreviewLabel('base', 1, 4)]).toEqual(['Conjugate Base', 'Conjugate Base, Structure 2 of 4']);
  });

  it('lists a long peptide without reasons past the twelfth site, and a very large molecule without any', () => {
    const many = sitesOf('OC(=O)' + 'CC(C(=O)O)'.repeat(15) + 'C').filter((s) => s.kind === 'acid');
    expect(many.length).toBeGreaterThan(12);
    expect(many[0].known).toBeDefined();
    expect(many[12].known).toBeUndefined();
    expect(sitesOf('C'.repeat(130) + 'C(=O)O')[0].known).toBeUndefined();
  });

  // no source needed: these check what is told of a site, not a value
  it('tells the same story however an amino acid is drawn', () => {
    const told = (s: string) => sitesOf(s).filter((x) => x.group.endsWith('amine')).map((x) => [x.group, x.known?.reasons.map((f) => f.text)]);
    expect(told('[NH3+]C(C)C(=O)[O-]')).toEqual(told('NC(C)C(=O)O'));
    expect(told('NC(C)C(=O)O')[0][1]).toHaveLength(1);
    // (an anion is a base, and the number is its conjugate acid's)
    expect(sitesOf('[O-]c1ccccc1').map((x) => [x.kind, x.group, x.known])).toEqual([['base', 'phenoxide', undefined]]);
  });
  it('takes an acid salt’s site from the oxygen with the H⁺ whatever the source names, and leaves the charged one out of the count', () => {
    // no source needed: which atoms only
    for (const named of [[0], [3], [0, 3, 4]]) expect(given('[O-]P(=O)(O)O', answer([['acid', named, 'x', 7]])).pka[0]).toMatchObject({ kind: 'acid', atom: 3, ionized: [0] });
    expect(given('[O-]P(=O)(O)O', answer([['acid', [0, 3, 4], 'x', 7]])).pka[0].alike).toEqual([3, 4]);
  });
  it('gives no reasons for an acid beside a carboxylate drawn as one, and names an N-oxide’s O⁻', () => {
    // no source needed: whether there are reasons, and names
    expect(given('[O-]C(=O)c1ccc(O)cc1', answer([['acid', [7], 'x', 9.3]])).pka[0]).toMatchObject({ group: 'phenol OH' });
    expect(given('[O-]C(=O)c1ccc(O)cc1', answer([['acid', [7], 'x', 9.3]])).pka[0].known).toBeUndefined();
    expect(given('[O-][N+](=O)c1ccc(O)cc1', answer([['acid', [7], 'x', 7.1]])).pka[0].known?.name).toBe('phenol');
    expect(given('[O-][n+]1ccccc1', answer([['base', [0], 'x', 0.8]])).pka[0].group).toBe('N-oxide O');
    expect(given('COS(=O)(=O)[O-]', answer([['base', [5], 'x', -3]])).pka[0].group).toBe('sulfate ester O–H (anion)');
  });
  it('says of a second acid that the first still has its H⁺ in the estimate', () => {
    const acids = sitesOf('O=C(O)c1ccccc1O').filter((x) => x.kind === 'acid');
    expect(acids.map((x) => /^Assumes site 1 still has its H⁺/.test(x.caveat ?? ''))).toEqual([false, true]);
    expect(sitesOf('OCC(O)CO').some((x) => x.caveat)).toBe(false);
  });
  it('says how a boronic acid works instead of explaining an O–H', () => {
    const b = sitesOf('OB(O)c1ccccc1')[0];
    expect(b.note).toMatch(/takes OH⁻ from water at its boron/);
    expect([b.known, b.next]).toEqual([undefined, undefined]);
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
    expect(html).toContain('Lower p<i>K</i><sub>a</sub> (more acidic) than the phenol OH.');
    expect(html).toContain('data-pka-reason="known:reasons:0"');
    const plain = analysisHtml({ ...r, props: { ...props, pka: props.pka.map(({ next: _n, known: _k, ...s }) => s) } }, 0, '[M+H]+', {});
    // (still something to point at, to see its conjugate base)
    expect(plain).toMatch(/<div class="pka-site" tabindex="0" data-pka-site="0:0">/);
    // no source needed: phthalimide's one site has nothing to compare it with, and is listed all the same
    const lone = propsOf('O=C1NC(=O)c2ccccc12');
    expect(analysisHtml({ ...r, props: lone }, 0, '[M+H]+', {})).toContain('data-pka-site="0:0"');
  });

  it('finds the drawing atoms when hydrogens are drawn, and gives none when the counts differ', () => {
    const atoms = [{ sym: 'O', iso: 0 }, { sym: 'H', iso: 0 }, { sym: 'C', iso: 0 }, { sym: 'H', iso: 2 }];
    expect(pkaDrawingAtoms(atoms, [10, 11, 12, 13], 4)).toEqual([10, 11, 12, 13]);
    expect(pkaDrawingAtoms(atoms, [10, 11, 12, 13], 3)).toEqual([10, 12, 13]);
    expect(pkaDrawingAtoms(atoms, [10, 11, 12, 13], 2)).toEqual([]);
  });
});
