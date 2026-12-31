import { createRequire } from 'node:module';
import { beforeAll, describe, expect, it } from 'vitest';
import { panelProps } from '../src/chem/props';
import { pkaDrawingAtoms, pkaMarks, pkaPreview, pkaPreviewLabel, analysisHtml } from '../src/ui/analysis-panel';
import type { ExplainedSite } from '../src/chem/pka-sites';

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

describe('weak acids in the same list', () => {
  const htmlOf = (smiles: string) => { const m = RDKit.get_mol(smiles); try { const d = JSON.parse(m.get_descriptors()); return analysisHtml({ formula: 'C', exact: d.exactmw, mw: d.amw, charge: 0, smiles, props: panelProps(RDKit, m) }, 0, '[M+H]+', {}); } finally { m.delete(); } };
  const acids = (smiles: string) => sitesOf(smiles).filter((s) => s.kind === 'acid');
  // Ref: acetone 19.16, Chiang, Kresge, Tang and Wirz, J. Am. Chem. Soc. 1984, 106, 460; ethyl acetate 25.6,
  // Amyes and Richard, J. Am. Chem. Soc. 1996, 118, 3129; acetamide's N–H 25.5 in DMSO, Bordwell et al.,
  // J. Org. Chem. 1978, 43, 3095; methane about 56, propene about 44, Bordwell, Acc. Chem. Res. 1988, 21, 456
  it('puts them after the stronger acids in water, and those in DMSO last', () => {
    expect(acids('CC(=O)c1ccc(O)cc1').map((s) => s.group)).toEqual(['phenol OH', 'ketone α C–H']);
    expect(acids('CC(=O)CCC(=O)OCC').map((s) => s.group)).toEqual(['ketone α C–H', 'ester α C–H']);
    expect(acids('CC(N)=O').map((s) => [s.group, s.weak?.solvent])).toEqual([['amide α C–H', 'water'], ['amide N–H', 'DMSO']]);
  });
  it('never compares a site in water with one in DMSO', () => {
    const [ch, nh] = acids('CC(N)=O');
    expect(ch.next).toBeUndefined();
    expect(ch.known).toMatchObject({ name: 'methane', pka: null, solvent: 'water' });
    expect(nh.known).toMatchObject({ name: 'ammonia', solvent: 'DMSO' });
    expect(nh.note).not.toMatch(/site 1/);
    const html = htmlOf('CC(N)=O');
    expect(html).toContain('too weak an acid to measure in water');
    expect(html.indexOf('In DMSO')).toBeGreaterThan(html.indexOf('amide α C–H'));
    expect(html.indexOf('In DMSO')).toBeLessThan(html.indexOf('amide N–H'));
  });
  it('gives the textbook reason for each kind', () => {
    const cls = (smiles: string) => acids(smiles)[0].known!.classes;
    expect(cls('CC(C)=O')).toEqual(['resonance']);
    expect(cls('C#Cc1ccccc1')).toEqual(['orbital']);
    expect(cls('C1=CCC=C1')).toEqual(['aromaticity']);
    expect(cls('Cn1cc[n+](C)c1')).toEqual(['charge', 'orbital']);
  });
  it('shows a range, a rough value, or the measured value of the parent itself', () => {
    const shown = (smiles: string) => [...htmlOf(smiles).matchAll(/class="pka-v"[^>]*>([^<]*)</g)].map((m) => m[1]);
    expect(shown('CCC(C)=O')).toEqual([expect.stringMatching(/^\d+\.\d–\d+\.\d$/)]);
    expect(shown('CC(C)=O')).toEqual(['19.2']);
    expect(shown('CCOC(C)=O')).toEqual(['25.6']);
    expect(shown('CCOC(=O)CC')).toEqual(['~26']);
    expect(shown('C=CC')).toEqual(['~44']);
    expect(acids('CCC(C)=O')[0].note).toContain('Estimated from acetone (measured: 19.16 in water)');
    expect(acids('CC(C)=O')[0].note).toBe('Measured: 19.16 in water.');
  });
  it('gives atoms of one class one line, and numbers all of them on the drawing', () => {
    const s = sitesOf('CC(=O)CCO'), at = s.findIndex((x) => x.weak);
    expect(s[at].weak!.alike).toEqual([0, 3]);
    expect(pkaMarks(s, at)).toEqual({ atoms: [0, 3], numbers: [{ atom: 5, text: '1' }, { atom: 0, text: '2' }, { atom: 3, text: '2' }] });
    expect(htmlOf('CC(=O)CCO')).toContain('(2 positions)');
  });
  // no source needed from here on: which reasons are told and how, not a value
  it("does not tell one site's own group as a substituent on the other", () => {
    const all = (smiles: string) => acids(smiles).flatMap((s) => [...(s.next?.reasons ?? []), ...(s.next?.against ?? [])].map((f) => f.text)).join(' ');
    for (const smiles of ['C#CCN', 'NCCS(C)(=O)=O', 'NC(Cc1ccccc1)C(=O)O']) expect(all(smiles), smiles).not.toMatch(/has an? .*doesn't/);
    // an alkyne against an amine: the orbital outweighs the atom (the usual exception to the ARIO order)
    expect(acids('C#CCN')[0].next).toMatchObject({ verdict: 'explained', classes: ['orbital'], against: [{ cls: 'atom' }] });
  });
  it('says site 1 has lost its H⁺ only where water would take it', () => {
    // no source needed: these are structures given to it, and only the wording is checked
    expect(acids('CC(=O)c1ccc(O)cc1')[1].note).toMatch(/Assumes site 1/);
    for (const smiles of ['NCCS(C)(=O)=O', 'CC(=O)Nc1ccc(C)cc1', 'COC(=O)CCC(C)=O']) for (const s of acids(smiles)) expect(s.note ?? '', smiles).not.toMatch(/Assumes/);
  });
  it('knows a parent compound beside its counterion, but not mixed with another of its class', () => {
    expect(acids('Cn1cc[n+](C)c1.[I-]')[0].weak?.measured).toBe(true);
    expect(acids('CC(C)=O.CCC(C)=O')[0].weak?.measured).toBeUndefined();
  });
  it('names the parent of a weak site in a molecule too large to explain', () => {
    expect(acids(`${'C'.repeat(125)}C(C)=O`)[0].note).toContain('Estimated from acetone');
  });
  it('tells the pull of a sulfonyl group and the polarizability of sulfur, not a C=S bond', () => {
    expect(acids('CS(C)(=O)=O')[0].known!.classes).toEqual(['induction']);
    expect(acids('CS(C)=O')[0].known!.classes).toEqual(['induction']);
    expect(acids('C1CSCSC1')[0].known!.reasons[0].text).toMatch(/large and polarizable/);
  });
  it('names a parent as it is written inside a sentence', () => {
    expect(acids('CCn1cc[n+](C)c1')[0].note).toContain('from 1,3-dimethylimidazolium');
    expect(acids('CCNC(C)=O').find((s) => s.weak?.solvent === 'DMSO')!.note).toContain('from N-methylacetamide');
  });
  it("keeps a ketone on a phenol's ring among what spreads its charge, against the ketone's own C–H", () => {
    for (const smiles of ['CC(=O)c1ccc(O)cc1', 'CC(=O)c1ccc(S)cc1']) {
      const e = acids(smiles)[0].next!;
      expect(e.reasons.some((f) => f.cls === 'resonance' && /para to the/.test(f.text)), smiles).toBe(true);
      expect(e.against.filter((f) => f.cls === 'resonance'), smiles).toEqual([]);
      expect(e.verdict, smiles).toBe('explained');
    }
  });
  it('lists two sites of one class apart where their charge spreads differently, however drawn', () => {
    for (const smiles of ['CC(=O)Cc1ccccc1', 'c1ccc(CC(C)=O)cc1']) {
      const l = acids(smiles);
      expect(l.map((s) => s.weak!.alike.length), smiles).toEqual([1, 1]);
      expect(l[0].known!.reasons[0].text, smiles).toContain('three ring carbons');
      expect(l[1].known!.reasons[0].text, smiles).not.toContain('ring carbons');
      // (its CH₂ is the more acidic, which the class value can't tell: not "about the same")
      expect(l[0].next!.summary, smiles).toMatch(/too rough to tell which is more acidic/);
    }
  });
  it('gives no order to two sites whose estimates overlap', () => {
    // 5-hydroxy-2-pentanone: no source needed, the wording for overlapping ranges only
    const first = acids('CC(=O)CCCCCO')[0];
    expect(first.group).toBe('alcohol OH');
    expect(first.next).toMatchObject({ verdict: 'same', summary: expect.stringContaining('too rough to tell') });
  });
  it('keeps the most acidic proton row to values of their own', () => {
    expect(htmlOf('CC(C)=O')).toMatch(/p<i>K<\/i><sub>a<\/sub> \(est\.\)<\/th><td><span class="muted">—/);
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
    const told = (s: string) => sitesOf(s).map((x) => [x.group, x.known?.reasons.map((f) => f.text)]);
    expect(told('[NH3+]C(C)C(=O)[O-]')).toEqual(told('NC(C)C(=O)O'));
    expect(sitesOf('[O-]c1ccccc1')[0].known?.name).toBe('ethanol');
  });
  it('says of a second acid that the first still has its H⁺ in the estimate', () => {
    const acids = sitesOf('O=C(O)c1ccccc1O').filter((x) => x.kind === 'acid');
    expect(acids.map((x) => /^Assumes site 1 still has its H⁺/.test(x.note ?? ''))).toEqual([false, true]);
    expect(sitesOf('OCC(O)CO').some((x) => x.note)).toBe(false);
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
