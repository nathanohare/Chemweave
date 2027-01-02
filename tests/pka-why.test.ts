// The reasons given for a pKa difference (src/chem/pka-why.ts), on pairs a first organic course uses.
// The values are measured ones, in water unless a line says DMSO:
//   BMH  Brown, McDaniel and Häfliger, in Braude and Nachod, Determination of Organic Structures by
//        Physical Methods, Academic Press, 1955, ch. 14
//   DHR  Dippy, Hughes and Rozanski, J. Chem. Soc. 1959, 2492
//   H    Hall, J. Am. Chem. Soc. 1957, 79, 5441
//   BL   Ballinger and Long, J. Am. Chem. Soc. 1960, 82, 795
//   and the papers named beside single values; those marked KEY are cited in src/kb/pka-key.json.
import { createRequire } from 'node:module';
import { beforeAll, describe, expect, it } from 'vitest';
import { explainPka, explainSites, type Explanation, type FactorClass, type PkaSubject } from '../src/chem/pka-why';

let R: { get_mol(s: string): { get_json(): string; delete(): void } };
beforeAll(async () => { R = await createRequire(import.meta.url)('@rdkit/rdkit')(); });

/** The site is the SMILES's first atom unless given. */
function subject([name, smiles, pka, atom = 0]: C): PkaSubject {
  const m = R.get_mol(smiles), json = m.get_json();
  m.delete();
  return { name, json, atom, pka };
}
type C = [name: string, smiles: string, pka: number, atom?: number];
const acid = (r: C, t: C) => explainPka(subject(r), subject(t), 'acid');
const base = (r: C, t: C) => explainPka(subject(r), subject(t), 'base');
const says = (e: Explanation) => e.reasons.map((f) => f.text).join(' ');

const phenol: C = ['phenol', 'Oc1ccccc1', 9.94]; // Ref: BMH
const pNO2: C = ['4-nitrophenol', 'Oc1ccc([N+](=O)[O-])cc1', 7.14]; // Ref: BMH
const mNO2: C = ['3-nitrophenol', 'Oc1cccc([N+](=O)[O-])c1', 8.35]; // Ref: BMH
const benzoic: C = ['benzoic acid', 'OC(=O)c1ccccc1', 4.21]; // Ref: BMH
const acetic: C = ['acetic acid', 'OC(=O)C', 4.76]; // Ref: DHR
const ethanol: C = ['ethanol', 'OCC', 15.9]; // Ref: BL
const aniline: C = ['aniline', 'Nc1ccccc1', 4.58]; // Ref: BMH
const pyridine: C = ['pyridine', 'n1ccccc1', 5.14]; // Ref: BMH
const cyclohexylamine: C = ['cyclohexylamine', 'NC1CCCCC1', 10.64]; // Ref: H
const ethylamine: C = ['ethylamine', 'NCC', 10.63]; // Ref: H
const acetone: C = ['acetone', 'CC(C)=O', 19.16]; // Ref: Chiang, Kresge, Tang and Wirz, J. Am. Chem. Soc. 1984, 106, 460

describe('the main reason, acids', () => {
  const cases: [C, C, FactorClass][] = [
    [phenol, pNO2, 'resonance'],
    [phenol, mNO2, 'induction'],
    [mNO2, pNO2, 'resonance'],
    [phenol, ['4-methylphenol', 'Oc1ccc(C)cc1', 10.19], 'induction'], // Ref: BMH
    [phenol, ['4-methoxyphenol', 'Oc1ccc(OC)cc1', 10.16], 'resonance'], // Ref: Gawron, Duggan and Grelecki, Anal. Chem. 1952, 24, 969
    [phenol, ['3-methoxyphenol', 'Oc1cccc(OC)c1', 9.65], 'induction'], // Ref: BMH
    [phenol, ['4-chlorophenol', 'Oc1ccc(Cl)cc1', 9.38], 'induction'], // Ref: BMH
    [ethanol, phenol, 'resonance'],
    [ethanol, acetic, 'resonance'],
    [phenol, acetic, 'resonance'],
    [ethanol, ['ethanethiol', 'SCC', 10.5], 'atom'], // Ref: Danehy and Noel, J. Am. Chem. Soc. 1960, 82, 2511
    [ethanol, ['2,2,2-trifluoroethanol', 'OCC(F)(F)F', 12.37], 'induction'], // Ref: BL
    [ethanol, ['propargyl alcohol', 'OCC#C', 13.55], 'induction'], // Ref: BL
    [acetic, ['chloroacetic acid', 'OC(=O)CCl', 2.86], 'induction'], // Ref: DHR
    [acetic, ['glycine', 'OC(=O)CN', 2.31], 'charge'], // Ref: DHR
    [benzoic, ['4-nitrobenzoic acid', 'OC(=O)c1ccc([N+](=O)[O-])cc1', 3.44], 'induction'], // Ref: BMH
    [benzoic, ['4-methoxybenzoic acid', 'OC(=O)c1ccc(OC)cc1', 4.47], 'resonance'], // Ref: BMH
    [benzoic, ['3-methoxybenzoic acid', 'OC(=O)c1cccc(OC)c1', 4.09], 'induction'], // Ref: BMH
    [benzoic, ['salicylic acid', 'OC(=O)c1ccccc1O', 2.98], 'hydrogen bond'], // Ref: BMH
    [acetone, ['acetylacetone', 'C(C(C)=O)C(C)=O', 8.95], 'resonance'], // Ref: Pearson and Dillon, J. Am. Chem. Soc. 1953, 75, 2439
    [acetone, ['ethyl acetate', 'CC(=O)OCC', 25.6], 'resonance'], // Ref: KEY
    // Ref: DMSO (Olmstead, Margolin and Bordwell, J. Org. Chem. 1980, 45, 3295)
    [['ethanol', 'OCC', 29.8], ['tert-butanol', 'OC(C)(C)C', 32.2], 'solvation'],
    // Ref: DMSO, KEY
    [['toluene', 'Cc1ccccc1', 43], ['diphenylmethane', 'C(c1ccccc1)c1ccccc1', 32.3], 'resonance'],
    [['toluene', 'Cc1ccccc1', 43], ['cyclopentadiene', 'C1C=CC=C1', 18], 'aromaticity'],
    [['acetamide', 'NC(C)=O', 25.5], ['methanesulfonamide', 'NS(C)(=O)=O', 17.5], 'resonance'],
  ];
  it('names it, and gives none for the other direction', () => {
    for (const [r, t, cls] of cases) {
      const e = acid(r, t), label = `${t[0]} from ${r[0]}: ${e.summary}`;
      expect(e.reasons[0]?.cls, label).toBe(cls);
      expect(e.verdict, label).toMatch(/explained|partly|close/);
      expect(e.verdict, label).not.toBe('unexplained');
      expect(e.reasons.every((f) => f.effect === (t[2] < r[2] ? 'lowers' : 'raises')), label).toBe(true);
      // the pair the other way round has the same main reason
      expect(acid(t, r).reasons[0]?.cls, `${r[0]} from ${t[0]}`).toBe(cls);
    }
  });
});

describe('the main reason, bases (pKa of the conjugate acid)', () => {
  const cases: [C, C, FactorClass][] = [
    [cyclohexylamine, aniline, 'resonance'],
    [aniline, ['4-nitroaniline', 'Nc1ccc([N+](=O)[O-])cc1', 0.98], 'resonance'], // Ref: BMH
    [aniline, ['3-nitroaniline', 'Nc1cccc([N+](=O)[O-])c1', 2.45], 'induction'], // Ref: BMH
    [['piperidine', 'N1CCCCC1', 11.22], pyridine, 'orbital'], // Ref: H
    [['piperidine', 'N1CCCCC1', 11.22], ['morpholine', 'N1CCOCC1', 8.36], 'induction'], // Ref: H
    [pyridine, ['DMAP', 'n1ccc(N(C)C)cc1', 9.6], 'resonance'], // Ref: KEY
    [pyridine, ['4-methylpyridine', 'n1ccc(C)cc1', 6.02], 'induction'], // Ref: BMH
    [pyridine, ['imidazole', 'n1c[nH]cc1', 6.95], 'resonance'], // Ref: Bruice and Schmir, J. Am. Chem. Soc. 1958, 80, 148
    [cyclohexylamine, ['guanidine', 'N=C(N)N', 13.71], 'resonance'], // Ref: Albert, Goldacre and Phillips, J. Chem. Soc. 1948, 2240
    [ethylamine, ['2,2,2-trifluoroethylamine', 'NCC(F)(F)F', 5.7], 'induction'], // Ref: Bissell and Finger, J. Org. Chem. 1959, 24, 1256
    [['dimethylamine', 'N(C)C', 10.64], ['trimethylamine', 'N(C)(C)C', 9.76], 'solvation'], // Ref: H
    [['ammonia', 'N', 9.21], ['methylamine', 'NC', 10.62], 'induction'], // Ref: H
  ];
  it('names it', () => {
    for (const [r, t, cls] of cases) {
      expect(base(r, t).reasons[0]?.cls, `${t[0]} from ${r[0]}`).toBe(cls);
      expect(base(t, r).reasons[0]?.cls, `${r[0]} from ${t[0]}`).toBe(cls);
    }
  });
});

describe('what the words say', () => {
  it('para nitro shares the phenolate charge, meta nitro only pulls', () => {
    const p = acid(phenol, pNO2), m = acid(phenol, mNO2);
    expect(p.classes).toEqual(['resonance', 'induction']);
    expect(says(p)).toMatch(/The negative charge of the conjugate base is also delocalized onto the oxygens of the para nitro group, which stabilizes/);
    expect(m.classes).toEqual(['induction']);
    expect(says(m)).toMatch(/From the meta position, no resonance structure delocalizes the negative charge onto it/);
  });
  it('marks the nitro oxygens as sharing the charge only from para', () => {
    // atoms of the SMILES: the nitro oxygens are 6 and 7 in the para compound, 6 and 7 in the meta one
    expect(acid(phenol, pNO2).shared).toEqual(expect.arrayContaining([0, 6, 7]));
    const m = acid(phenol, mNO2).shared;
    expect(m).toContain(0);
    expect(m).not.toContain(6);
    expect(m).not.toContain(7);
  });
  it('keeps the charge of 4-nitrobenzoate on the carboxylate', () => {
    const e = acid(benzoic, ['4-nitrobenzoic acid', 'OC(=O)c1ccc([N+](=O)[O-])cc1', 3.44]); // Ref: BMH
    expect([...e.shared].sort((a, b) => a - b)).toEqual([0, 2]);
    expect(says(e)).toMatch(/is delocalized only over the two carboxylate oxygens/);
  });
  it('puts the aniline lone pair, not a charge, at the center of the reason', () => {
    expect(says(base(cyclohexylamine, aniline))).toMatch(/The nitrogen lone pair is delocalized into the aromatic ring, which stabilizes the free base/);
  });
  it('counts identical groups once', () => {
    const e = acid(['chloroacetic acid', 'OC(=O)CCl', 2.86], ['trichloroacetic acid', 'OC(=O)C(Cl)(Cl)Cl', 0.65]); // Ref: DHR, KEY
    expect(says(e)).toMatch(/the two chlorine atoms on the α-carbon withdraw /);
  });
});

describe('when the rules do not settle it', () => {
  it('shows the effect that works the other way', () => {
    const e = acid(phenol, ['4-methoxyphenol', 'Oc1ccc(OC)cc1', 10.16]); // Ref: Gawron 1952
    expect(e.against.map((f) => f.cls)).toEqual(['induction']);
  });
  it('never explains a value the rules contradict', () => {
    // no source needed: a made-up wrong value, to see it questioned
    const e = acid(phenol, ['4-nitrophenol', pNO2[1], 11.2]);
    expect(e.verdict).toBe('unexplained');
    expect(e.reasons).toEqual([]);
    expect(e.summary).toMatch(/^Higher pKa \(less acidic\) than phenol\. .*point the other way/);
  });
  it('gives no one-sided reasons for two values that are about the same', () => {
    // no source needed: a made-up value close to phenol's (4-hydroxy-4′-nitrobiphenyl), to see what is told
    const e = acid(phenol, ['', 'Oc1ccc(-c2ccc([N+](=O)[O-])cc2)cc1', 9.9]);
    expect(e).toMatchObject({ verdict: 'same', reasons: [], against: [], classes: [] });
  });
  it('gives no reason when it has none', () => {
    const e = base(pyridine, ['quinoline', 'n1cccc2ccccc12', 4.69]); // Ref: BMH
    expect(e).toMatchObject({ verdict: 'close', reasons: [], against: [] });
    // no source needed: the wording only, at a made-up value further off
    expect(base(pyridine, ['', 'n1cccc2ccccc12', 3]).summary).toBe("Lower pKaH (less basic) than pyridine. The common effects don't account for the difference.");
  });
});

describe('a ring or C=C of carbons beside the site', () => {
  it('names no cause for the small difference between benzoic and acetic acid', () => {
    for (const e of [acid(acetic, benzoic), acid(benzoic, acetic)]) expect(e).toMatchObject({ verdict: 'close', classes: [], reasons: [], against: [] });
    expect(acid(acetic, benzoic).summary).toBe('Slightly lower pKa (slightly more acidic) than acetic acid.');
  });
  it('lists the effects at play below 1 unit without saying which one wins', () => {
    const e = acid(phenol, ['4-methoxyphenol', 'Oc1ccc(OC)cc1', 10.16]); // Ref: Gawron 1952
    expect(e.verdict).toBe('close');
    expect(e.summary).toMatch(/^Slightly higher pKa \(slightly less acidic\) than phenol\. Effects at play:$/);
    expect([...e.reasons, ...e.against].map((f) => f.cls).sort()).toEqual(['induction', 'resonance']);
  });
  it('gives benzylamine none either, and a ring nitrogen one', () => {
    expect(base(ethylamine, ['benzylamine', 'NCc1ccccc1', 9.34]).reasons).toEqual([]); // Ref: H
    // no source needed: the wording only
    expect(says(base(ethylamine, ['', 'NCc1cccnc1', 8.7]))).toMatch(/its nitrogen is electronegative/);
  });
});

describe('groups that are easy to mistake', () => {
  it('does not credit a benzyl alcohol with a pull from its ring', () => {
    // Ref: BL gives ethanol 15.9; the made-up value only sets the direction
    const e = acid(ethanol, ['', 'OCc1ccccc1', 15.4]);
    expect([...e.reasons, ...e.against].filter((f) => f.cls === 'induction')).toEqual([]);
  });
  // no source needed: these check which effect is named and what is marked; the values only set the direction
  it('an amino group gives its lone pair even from the meta position; it never pushes through the σ bonds', () => {
    // Ref: Hansch, Leo and Taft, Chem. Rev. 1991, 91, 165 (NH2: field +0.08, resonance −0.74, so its negative σm is resonance)
    for (const s of ['Oc1cccc(N)c1', 'Oc1cccc(N(C)C)c1']) {
      const e = acid(phenol, ['', s, 10.3]);
      expect(e.reasons.map((f) => f.cls)).toEqual(['resonance']);
      expect(e.reasons.flatMap((f) => f.dipoles ?? [])).toEqual([]);
    }
  });
  it('a C=N or C=S is not called a C=C', () => {
    expect(says(acid(ethanol, ['', 'OCC(C)=N', 15]))).not.toMatch(/C=C/);
    expect(says(acid(acetic, ['', 'OC(=O)CC(C)=S', 4]))).not.toMatch(/C=C/);
  });
  it('weighs what holds the charge before counting atoms', () => {
    // a carboxylate against an imidazolide and a tetrazolide: fewer atoms, but oxygen instead of nitrogen
    const e = acid(['imidazole', '[nH]1cncc1', 14.4], acetic);
    const spread = e.reasons.find((f) => f.cls === 'resonance')!.text;
    expect(spread).toMatch(/Oxygen is more electronegative than nitrogen and carbon, so this conjugate base is more stable/);
    expect(spread).not.toMatch(/fewer atoms/);
  });
  it('a ring nitrogen is not where a benzoate-type charge goes', () => {
    expect(says(acid(benzoic, ['', 'OC(=O)c1ccncc1', 3.3]))).toMatch(/The negative charge itself is delocalized only over the two carboxylate oxygens/);
  });
  it('counts only alkyl carbons as pushing on nitrogen', () => {
    const e = base(aniline, ['', 'CN(C)c1ccccc1', 5.1, 1]);
    expect(e.reasons[0]).toMatchObject({ cls: 'induction', atoms: [0, 2], dipoles: [[0, 1], [2, 1]] });
  });
  it('reads the amino group of 4-aminopyrimidine through the ring, past the other ring nitrogen', () => {
    const e = base(pyridine, ['', 'n1cnccc1N', 5.7]);
    expect([...e.reasons, ...e.against].find((f) => f.cls === 'resonance')?.text).toMatch(/positive charge is delocalized onto the other nitrogen/);
  });
  it('gives phthalic acid its internal hydrogen bond, from the O–H of the other COOH', () => {
    const e = acid(benzoic, ['', 'OC(=O)c1ccccc1C(=O)O', 3]);
    expect(e.reasons.find((f) => f.cls === 'hydrogen bond')?.atoms).toEqual([11]);
  });
  it('an amine is not protonated any more where the alcohol beside it loses its H⁺', () => {
    const e = acid(ethanol, ['', 'OCCN', 13.7]);
    expect(e.reasons.map((f) => f.cls)).toEqual(['induction']);
    expect(says(e)).not.toMatch(/NH₃⁺/);
    // N,N-dimethylglycine: a protonated amine, but no NH₃⁺
    expect(says(acid(acetic, ['', 'OC(=O)CN(C)C', 2]))).toMatch(/^The protonated amine /);
  });
});

describe('two sites of one molecule', () => {
  it('says what sets the sites apart, not every substituent', () => {
    // no source needed: 4-hydroxymandelic acid with made-up values that only set the order: acid, phenol, alcohol
    const json = subject(['', 'OC(=O)C(O)c1ccc(O)cc1', 0]).json;
    const acidSite = { atom: 0, pka: 3, group: 'carboxylic acid' }, phenolSite = { atom: 9, pka: 10, group: 'phenol OH' }, alcoholSite = { atom: 4, pka: 13, group: 'alcohol OH' };
    const a = explainSites(json, phenolSite, acidSite, 'acid'), b = explainSites(json, alcoholSite, phenolSite, 'acid');
    expect(a.reasons.map((f) => f.cls)).toEqual(['resonance']);
    expect(a.summary).toBe('Lower pKa (more acidic) than the phenol OH. Main factor: resonance.');
    expect(a.against).toEqual([]);
    expect(b.reasons[0].cls).toBe('resonance');
  });
  it('tells two sites of the same kind apart by what is near them', () => {
    // Ref: aspartic acid (Dawson et al., Data for Biochemical Research, Clarendon Press, 1959)
    const json = subject(['', 'OC(=O)CC(N)C(=O)O', 0]).json;
    const e = explainSites(json, { atom: 0, pka: 3.86, group: 'carboxylic acid' }, { atom: 8, pka: 2.09, group: 'carboxylic acid' }, 'acid');
    expect(e.reasons[0].cls).toBe('charge');
    expect(says(e)).toMatch(/closer to the acidic hydrogen than in the other carboxylic acid/);
  });
});

describe('groups read for what they are', () => {
  it('a para donor adds electron density where the oxygen is, not where its charge goes', () => {
    // Ref: Gawron 1952, as above
    const e = acid(phenol, ['', 'Oc1ccc(OC)cc1', 10.16]);
    expect([...e.reasons, ...e.against].find((f) => f.cls === 'resonance')!.text).toBe('The para methoxy group donates a lone pair into the ring by resonance, which increases the electron density at the ring carbon bonded to the O⁻ and destabilizes the conjugate base.');
  });
  it('a ring carbon is not called an inductive effect', () => {
    expect(acid(ethanol, phenol).reasons.map((f) => f.cls)).toEqual(['resonance']);
  });
  const all = (e: Explanation) => [...e.reasons, ...e.against];
  it('a sulfoxide pulls, and gives no lone pair to the ring', () => {
    // Ref: methylsulfinyl, σm 0.52 and σp 0.49 (Hansch, Leo and Taft, Chem. Rev. 1991, 91, 165, Table I no. 144); the pKa only sets the order
    const e = acid(phenol, ['', 'Oc1ccc(S(C)=O)cc1', 8.3]);
    expect(e.reasons.map((f) => f.cls)).toEqual(['induction']);
    expect(says(e)).toMatch(/sulfinyl group/);
    expect(e.against).toEqual([]);
    // no source needed: a sulfonate has lost its own H⁺, and nothing is said of it
    expect(all(acid(phenol, ['', 'Oc1ccc(S(=O)(=O)O)cc1', 9]))).toEqual([]);
  });
  it('a ring carbon with halogens on it is no alkyl group', () => {
    // Ref: the same table, nos. 66 (CCl3), 103 (CHF2) and 120 (CH2Cl): all with positive σ; the pKa only sets the order
    for (const g of ['C(Cl)(Cl)Cl', 'C(F)F', 'CCl']) {
      const e = acid(benzoic, ['', `OC(=O)c1cccc(${g})c1`, 3.9]);
      expect(e.reasons.map((f) => f.cls)).toEqual(['induction']);
      expect(says(e)).toMatch(/withdraws electron density inductively/);
    }
    // no source needed: an ether carbon has no constant here, so nothing is claimed
    expect(all(acid(benzoic, ['', 'OC(=O)c1cccc(COC)c1', 4.1]))).toEqual([]);
  });
  it('2-methoxypyridine: the oxygen pulls more than its lone pair gives', () => {
    // Ref: 4-ethoxypyridine 6.67 (Clarke and Rothwell, J. Chem. Soc. 1960, 1885); 2-chloropyridine 0.49 (Linnell, J. Org. Chem. 1960, 25, 290), as src/kb/pka-water.json cites them;
    // no source needed for 2-methoxypyridine: its pKa here only says it is the weaker base
    const two = base(pyridine, ['', 'n1ccccc1OC', 3.3]), four = base(pyridine, ['', 'n1ccc(OCC)cc1', 6.67]);
    expect(base(pyridine, ['', 'n1ccccc1Cl', 0.49]).reasons.map((f) => f.cls)).toEqual(['induction']);
    expect(two.reasons.map((f) => f.cls)).toEqual(['induction']);
    expect(two.against.map((f) => f.cls)).toEqual(['resonance']);
    expect(four.reasons.map((f) => f.cls)).toEqual(['resonance']);
  });
  it('a dipole to a ring runs along the bond that joins it', () => {
    // no source needed: a 2-pyridyl group on benzoic acid, the pKa only sets the order
    const e = acid(benzoic, ['', 'OC(=O)c1cccc(c2ccccn2)c1', 4]);
    const m = JSON.parse(subject(['', 'OC(=O)c1cccc(c2ccccn2)c1', 4]).json).molecules[0].bonds.map((b: { atoms: number[] }) => b.atoms.slice().sort().join());
    for (const d of all(e).flatMap((f) => f.dipoles ?? [])) expect(m).toContain([...d].sort().join());
    expect(all(e).flatMap((f) => f.dipoles ?? []).length).toBeGreaterThan(0);
  });
  it('two groups that the other compound has take a plural verb, and one ring nitrogen is "another"', () => {
    // no source needed: the wording, not a value
    const e = acid(['', 'OC(=O)c1cc(Cl)cc(Cl)c1', 3.5], benzoic);
    expect(says(e)).toMatch(/two meta chlorine atoms that withdraw electron density/);
    expect(says(base(['pyrimidine', 'n1cnccc1', 1.3], pyridine))).toMatch(/has another ring nitrogen/);
  });
});

describe('two kinds of site in one molecule', () => {
  // no source needed: made-up values that only set the order
  const between = (s: string, r: [number, number, string], t: [number, number, string], kind: 'acid' | 'base' = 'acid') =>
    explainSites(subject(['', s, 0]).json, { atom: r[0], pka: r[1], group: r[2] }, { atom: t[0], pka: t[1], group: t[2] }, kind);
  it('tells the nitro groups that make a phenol the stronger acid', () => {
    const e = between('OC(=O)CCc1cc([N+](=O)[O-])c(O)c([N+](=O)[O-])c1', [0, 4.5, 'carboxylic acid'], [12, 4, 'phenol OH']);
    expect(e.verdict).not.toBe('unexplained');
    expect(says(e)).toMatch(/two nitro groups/);
  });
  it('an oxime across the ring does not spread its charge onto the acid', () => {
    const e = between('ON=Cc1ccc(C(=O)O)cc1', [0, 10.5, 'oxime OH'], [9, 4, 'carboxylic acid']);
    expect(e.verdict).not.toBe('unexplained');
    expect(e.reasons[0].cls).toBe('resonance');
  });
  it('the two nitrogens of a diamine are not each other’s substituent', () => {
    const e = between('CN(C)CCN', [1, 9, 'tertiary amine'], [5, 10, 'primary amine'], 'base');
    expect([...e.reasons, ...e.against].map((f) => f.text).join(' ')).not.toMatch(/group that withdraws|(amino|NH₂) group withdraws/);
  });
  it('two chlorines nearer one acid than the other are told once', () => {
    const e = between('OC(=O)CCC(Cl)(Cl)C(=O)O', [0, 4, 'carboxylic acid'], [10, 1.5, 'carboxylic acid']);
    expect(says(e)).toMatch(/The two chlorine atoms are closer to the acidic hydrogen/);
    expect(e.against).toEqual([]);
  });
  it('a place on a ring is not compared with a distance along a chain', () => {
    const e = between('OC(=O)c1ccccc1OCCC(=O)O', [14, 4.4, 'carboxylic acid'], [0, 3.5, 'carboxylic acid']);
    expect([...e.reasons, ...e.against].map((f) => f.text).join(' ')).not.toMatch(/instead of \d|position instead/);
  });
});

it('a meta amino group does not share the charge of a pyridinium', () => {
  // no source needed: resonance from C3 never puts the charge on the ring nitrogen's side; the pKa only sets the order
  const e = base(pyridine, ['', 'n1cccc(N)c1', 6]);
  expect(says(e)).toMatch(/increases the electron density in the ring/);
});
it('a second ring on nitrogen is not called an alkyl group', () => {
  // no source needed: diphenylamine is a weaker base than aniline by resonance; the pKa only sets the order
  const e = base(aniline, ['', 'N(c1ccccc1)c1ccccc1', 1]);
  expect([...e.reasons, ...e.against].map((f) => f.text).join(' ')).not.toMatch(/alkyl/);
});

describe('what the outside review found', () => {
  // no source needed beyond the two values used: which reasons are given. Made-up values are marked
  const HANSCH = 'Hansch, Leo and Taft, Chem. Rev. 1991, 91, 165, Table I: OSO2CF3 σp 0.53, OSO2CH3 σp 0.36';
  it(`a sulfonate ester on the ring withdraws (${HANSCH})`, () => {
    for (const s of ['OC(=O)c1ccc(OS(=O)(=O)C(F)(F)F)cc1', 'OC(=O)c1ccc(OS(C)(=O)=O)cc1', 'OC(=O)c1ccc(OS(=O)(=O)c2ccc(C)cc2)cc1']) {
      const e = acid(benzoic, ['x', s, 3.1]); // made-up value
      expect(e.reasons.map((f) => f.cls)).toEqual(['induction']);
      expect(says(e)).toMatch(/para (triflate|sulfonate ester) group withdraws/);
      expect(JSON.stringify(e)).not.toMatch(/donates|alkoxy/);
    }
  });
  it('gives no reasons beside a group it knows nothing of', () => {
    for (const s of ['OC(=O)c1ccc(OP(=O)(OC)OC)cc1', 'OC(=O)c1ccc(N=Nc2ccccc2)cc1', 'OC(=O)c1ccc(S(=O)(=O)O)cc1', 'OC(=O)c1ccc([Si](C)(C)C)cc1']) expect(acid(benzoic, ['x', s, 3])).toMatchObject({ verdict: 'unexplained', reasons: [], against: [] });
  });
  const acac: C = ['acetylacetone', 'C(C(C)=O)C(C)=O', 8.95]; // Ref: KEY
  it('counts a bromine on the acidic carbon, and leaves a fluorine there unexplained', () => {
    expect(says(acid(acac, ['x', 'C(Br)(C(C)=O)C(C)=O', 7]))).toMatch(/bromine atom withdraws/); // Ref: KEY (Bell)
    expect(acid(acac, ['x', 'C(F)(C(C)=O)C(C)=O', 7]).verdict).toBe('unexplained');
  });
  it('names the nitrogen of HCN beside the orbital', () => {
    const e = acid(['methane', 'C', 56], ['HCN', 'C#N', 9.3]); // Ref: KEY
    expect(e.reasons.map((f) => f.cls)).toEqual(['orbital', 'induction']);
  });
  it('gives the ring sulfur or oxygen of a thiazole or an oxazole no share of the charge', () => {
    for (const s of ['n1cscc1', 'n1cocc1']) expect(JSON.stringify(base(['pyridine', 'n1ccccc1', 5.14], ['x', s, 2.5]))).not.toMatch(/delocalized onto the (sulfur|oxygen)/); // made-up value
  });
  it('uses no ortho, meta or para for the N–H of an indole or a benzimidazole', () => {
    expect(JSON.stringify(acid(['ammonia', 'N', 41], ['x', '[nH]1ccc2cc([N+](=O)[O-])ccc12', 15]))).not.toMatch(/ortho|meta|para/); // made-up value
  });
  it('counts N–H bonds only where carbon is all the nitrogen has', () => {
    expect(JSON.stringify(base(['ethylamine', 'NCC', 10.63], ['x', 'NO', 5.97]))).not.toMatch(/fewer N–H bonds|more alkyl groups/); // Ref: KEY
  });
  it('does not say that carbonic acid has a hydrogen on its carboxyl group', () => {
    expect(JSON.stringify(acid(['acetic acid', 'OC(C)=O', 4.76], ['x', 'OC(=O)O', 6.35]))).not.toMatch(/only a hydrogen/); // Ref: KEY
  });
  it('calls no oxygen, nitrogen or sulfur a donor unless all that is on it is hydrogen or plain carbon', () => {
    // no source needed: whether a donor is named. Made-up values
    const DONORS = /donates? a lone pair|delocalized onto the (oxygen|sulfur|other nitrogen)|donates? electron density/;
    const odd = ['OS(C)(=O)=O', 'OC(F)(F)F', 'OC(F)F', 'SC(F)(F)F', 'OP(=O)(OC)OC', 'OC(=O)OC', 'OC(=O)C(F)(F)F', 'OS(=O)(=O)OC', 'N(OC)C', 'N(C)N(C)C', 'N(C(C)=O)C(C)=O', 'N(C)C(F)(F)F', 'ON(C)C', 'OCC(F)(F)F', 'S(=O)(=O)OC', 'N(C)S(C)(=O)=O', 'O[Si](C)(C)C', 'N(C)C#N'];
    for (const x of odd) for (const v of [3, 4.1, 5, 7]) {
      for (const s of [`n1ccc(${x})cc1`, `n1ccccc1${x}`, `n1cccc(${x})c1`]) expect([s, v, DONORS.exec(JSON.stringify(base(['pyridine', 'n1ccccc1', 5.14], ['x', s, v])))?.[0]]).toEqual([s, v, undefined]);
      expect([x, v, DONORS.exec(JSON.stringify(acid(benzoic, ['x', `OC(=O)c1ccc(${x})cc1`, v])))?.[0]]).toEqual([x, v, undefined]);
      expect([x, v, DONORS.exec(JSON.stringify(acid(['acetone', 'CC(C)=O', 19.16], ['x', `CC(=O)${x}`, 10 + v * 3])))?.[0]]).toEqual([x, v, undefined]);
      expect([x, v, DONORS.exec(JSON.stringify(base(['x', `N=C(C)${x}`, v], ['y', 'N=C(C)C', 8])))?.[0]]).toEqual([x, v, undefined]);
    }
    for (const x of ['OC', 'O', 'N', 'N(C)C', 'OCC', 'Oc2ccccc2']) expect([x, DONORS.test(says(base(['pyridine', 'n1ccccc1', 5.14], ['x', `n1ccc(${x})cc1`, 8])))]).toEqual([x, true]);
  });
});
