// The closed list behind the pKa reasons (src/chem/pka-known.ts): what is said agrees with published substituent constants, or nothing is said.
// The constants are Table I of Hansch, Leo and Taft, Chem. Rev. 1991, 91, 165 (src/kb/hammett-data.ts), every group of it with a SMILES.
import { createRequire } from 'node:module';
import { beforeAll, describe, expect, it } from 'vitest';
import { HAMMETT } from '../src/kb/hammett';
import { explainPka, type Explanation, type Factor, type PkaSubject } from '../src/chem/pka-why';

let R: { get_mol(s: string): { get_json(): string; delete(): void } | null };
beforeAll(async () => { R = await createRequire(import.meta.url)('@rdkit/rdkit')(); });

const json = (smiles: string) => { const m = R.get_mol(smiles); if (!m) return null; const j = m.get_json(); m.delete(); return j; };
const subject = (smiles: string, pka: number, atom = 0): PkaSubject => ({ name: smiles, json: json(smiles)!, atom, pka });
const all = (e: Explanation) => [...e.reasons, ...e.against];
const net = (l: Factor[]) => l.reduce((s, f) => s + (f.effect === 'lowers' ? -f.size : f.size), 0);

/** A group's SMILES with its [*] first, as a branch. */
const branch = (smiles: string) => (/^\[\*\](?![=#])/.test(smiles) && !/\[\*\]/.test(smiles.slice(3)) ? smiles.slice(3) : null);
const SITES = [
  // the reaction's constant ρ and the unsubstituted value only set which way and how far: what is checked is the sign of the published σ
  { name: 'benzoic acid', plain: 'OC(=O)c1ccccc1', of: (x: string, p: boolean) => (p ? `OC(=O)c1ccc(${x})cc1` : `OC(=O)c1cccc(${x})c1`), kind: 'acid', pka: 4.2, rho: 1, minus: false },
  { name: 'phenol', plain: 'Oc1ccccc1', of: (x: string, p: boolean) => (p ? `Oc1ccc(${x})cc1` : `Oc1cccc(${x})c1`), kind: 'acid', pka: 9.94, rho: 2.2, minus: true },
  { name: 'aniline', plain: 'Nc1ccccc1', of: (x: string, p: boolean) => (p ? `Nc1ccc(${x})cc1` : `Nc1cccc(${x})c1`), kind: 'base', pka: 4.58, rho: 2.9, minus: true },
  { name: 'pyridine', plain: 'n1ccccc1', of: (x: string, p: boolean) => (p ? `n1ccc(${x})cc1` : `n1cccc(${x})c1`), kind: 'base', pka: 5.14, rho: 5.9, minus: false },
] as const;

describe('every group of the Hammett table on a ring', () => {
  for (const site of SITES) it(`${site.name}: the reasons add up to the published direction, or there are none`, () => {
    const wrong: string[] = [], told = new Set<string>();
    for (const h of HAMMETT) {
      const x = h.smiles && branch(h.smiles);
      if (!x || h.sm === null || h.sp === null) continue;
      for (const para of [false, true]) {
        const s = site.of(x, para);
        if (!json(s)) continue;
        const sigma = para ? (site.minus ? h.spMinus ?? h.sp : h.sp) : h.sm;
        // (whichever way the value went, every effect is listed, for or against)
        for (const d of [-1, 1]) {
          const e = explainPka(subject(site.plain, site.pka), subject(s, site.pka + d), site.kind), l = all(e);
          if (!l.length) continue;
          told.add(h.group);
          // (an arrow is drawn along a real bond)
          const bonds = new Set((JSON.parse(json(s)!).molecules[0].bonds as { atoms: number[] }[]).map((b) => [...b.atoms].sort().join()));
          for (const b of l.flatMap((f) => f.dipoles ?? [])) expect(bonds).toContain([...b].sort().join());
          // (effects that cancel claim no direction: a para acetamido group)
          if (Math.abs(sigma) > 0.1 && Math.abs(net(l)) > 0.05 && Math.sign(net(l)) !== -Math.sign(sigma)) wrong.push(`${h.group} ${para ? 'para' : 'meta'} σ ${sigma} net ${net(l).toFixed(2)}`);
        }
      }
    }
    expect([...new Set(wrong)]).toEqual([]);
    // (not by saying nothing)
    for (const x of ['CH3', 'CF3', 'NO2', 'CN', 'COCH3', 'COOCH3', 'F', 'Cl', 'Br', 'I', 'OCH3', 'NHCOCH3', 'SCH3', 'SO2CH3', 'N(CH3)2']) expect(told).toContain(x);
  }, 20000);
});

// no source needed below: whether anything is said at all. The values are made up, on both sides of the parent's
describe('a group that is not on the list', () => {
  const silent = (plain: string, pka: number, kind: 'acid' | 'base', s: string, atom = 0) => { for (const d of [-2, 2]) expect([s, all(explainPka(subject(plain, pka), subject(s, pka + d, atom), kind)).map((f) => f.text)]).toEqual([s, []]); };
  // one or two atoms away from a group that is
  const NEAR = ['OC(F)(F)F', 'OC(F)F', 'OCC(F)(F)F', 'SC(F)(F)F', 'C(=O)Cl', 'C(=O)C(F)(F)F', 'C(=O)SC', 'C(=O)C(=O)C', 'C(=S)C', 'C(C)=NO', 'CC(F)(F)F', 'C[N+](=O)[O-]', 'COC', 'C[N+](C)(C)C', 'C(F)(F)C(F)(F)F',
    'NC(=O)C(F)(F)F', 'NC(=O)OC', 'NC(=O)N', 'N(C(C)=O)C(C)=O', 'N(C)C(F)(F)F', 'NN', 'NO', 'N=NC', 'N=C=O', 'N=[N+]=[N-]', 'OC(=O)OC', 'OC(=O)N(C)C', 'OP(=O)(OC)OC', 'OS(=O)(=O)OC', 'O[Si](C)(C)C', 'S(=O)(=O)Cl', 'S(=O)(=O)OC', 'S(=O)(=O)C(F)(F)F',
    'C(=O)OC(C)=O', 'C=C[N+](=O)[O-]', 'C#CC(F)(F)F', 'c2ccc([N+](=O)[O-])cc2', 'c2ccccn2', 'C2CO2', 'N2CCOCC2', '[Si](C)(C)C', 'B(O)O', 'P(C)C', '[N+]#N', '[O-]', 'S(=O)(=O)[O-]'];
  it('has no reason given, on any ring', () => {
    for (const x of NEAR) for (const site of SITES) for (const para of [false, true]) silent(site.plain, site.pka, site.kind, site.of(x, para));
  });
  it('nor on a carbonyl group, a chain or a nitrogen', () => {
    for (const s of ['CC(=O)Cl', 'CC(=O)SC', 'CC(=O)C(F)(F)F', 'CC(=O)OC(C)=O', 'CC(=O)OC=C', 'CC(=S)C']) silent('CC(C)=O', 19, 'acid', s);
    for (const s of ['OC(=O)CC(=O)Cl', 'OC(=O)CP(=O)(O)O', 'OC(=O)CON', 'OC(=O)CS(=O)(=O)O', 'OC(=O)OC', 'OC(=O)N', 'OC(=O)Cl']) silent('OC(=O)C', 4.76, 'acid', s);
    for (const s of ['NCCOC(F)(F)F', 'NCC(=N)N', 'NN', 'NO', 'NCCCC[N+](=O)[O-]'].slice(0, 4)) silent('NCC', 10.6, 'base', s);
  });
  it('nor on a second ring, where no position is counted', () => {
    silent('Oc1ccccc1', 9.94, 'acid', 'Oc1ccc(-c2ccc([N+](=O)[O-])cc2)cc1');
    silent('Oc1ccccc1', 9.94, 'acid', 'Oc1ccc2cc([N+](=O)[O-])ccc2c1');
    silent('n1ccccc1', 5.14, 'base', 'n1cccc2cc([N+](=O)[O-])ccc12');
    silent('[nH]1cccc1', 17, 'acid', '[nH]1ccc2cc([N+](=O)[O-])ccc12');
    silent('n1c[nH]cc1', 6.95, 'base', 'n1c[nH]c([N+](=O)[O-])c1');
  });
  it('nor for hydroxypyridines, which are mostly the N–H form', () => {
    for (const s of ['n1ccc(O)cc1', 'n1c(O)cccc1']) silent('n1ccccc1', 5.14, 'base', s);
    for (const s of ['Oc1ccncc1', 'Oc1ccccn1']) silent('Oc1ccccc1', 9.94, 'acid', s);
  });
});

it('the same molecule gives the same reasons however its atoms are numbered, and none against itself', () => {
  // one molecule a line: the site's atom is found as the atom given in each SMILES
  const same: ['acid' | 'base', [string, number], [string, number][]][] = [
    ['acid', ['Oc1ccccc1', 0], [['Oc1ccc([N+](=O)[O-])cc1', 0], ['[O-][N+](=O)c1ccc(O)cc1', 7], ['c1cc(O)ccc1N(=O)=O', 3]]],
    ['acid', ['OC(=O)C', 0], [['OC(=O)C(Cl)Cl', 0], ['ClC(Cl)C(=O)O', 5], ['C(C(O)=O)(Cl)Cl', 2]]],
    ['base', ['n1ccccc1', 0], [['n1ccc(N(C)C)cc1', 0], ['CN(C)c1ccncc1', 6], ['C1=CN=CC=C1N(C)C', 2]]],
    ['base', ['Nc1ccccc1', 0], [['Nc1ccc(OC)cc1', 0], ['COc1ccc(N)cc1', 6]]],
  ];
  const words = (e: Explanation) => [e.verdict, e.classes, e.reasons.map((f) => f.text), e.against.map((f) => f.text)];
  for (const [kind, [p, a], forms] of same) {
    const from = (s: string, at: number, v: number) => ({ ...subject(s, v, at), name: 'it' }), got = forms.map(([s, at]) => words(explainPka(subject(p, 7, a), from(s, at, 5), kind)));
    for (const w of got) expect(w).toEqual(got[0]);
    expect(got[0][2].length + got[0][3].length).toBeGreaterThan(0);
    for (const [s, at] of forms) expect(words(explainPka(from(s, at, 5), from(s, at, 5), kind))).toEqual(['same', [], [], []]);
  }
});

// no source needed: what is said, not a value. The values are made up, on both sides of the parent's
describe('words that must fit the group', () => {
  const words = (plain: string, pka: number, kind: 'acid' | 'base', s: string, atom = 0) => [-2, 2].map((d) => all(explainPka(subject(plain, pka), subject(s, pka + d, atom), kind)).map((f) => f.text).join(' ')).join(' ');
  it('calls only carbon and hydrogen an alkyl group, on nitrogen, a carbinol and a carboxylate', () => {
    for (const x of ['C(F)(F)F', 'C(F)F', 'CF', 'CC#N', 'CC(F)(F)F', 'CO', 'CC(=O)O']) {
      for (const [p, v, s] of [['Nc1ccccc1', 4.6, `N(${x})c1ccccc1`], ['NCC', 10.6, `N(${x})CC`], ['NCC', 10.6, `N(${x})(${x})CC`], ['N', 9.2, `N${x}`]] as const) expect([s, words(p, v, 'base', s)]).toEqual([s, expect.not.stringMatching(/alkyl|donates? electron density/)]);
      expect([x, words('OC=O', 3.75, 'acid', `OC(=O)${x}`)]).toEqual([x, expect.not.stringMatching(/alkyl|donates/)]);
      expect([x, words('OCC', 15.9, 'acid', `OC(${x})${x}`)]).toEqual([x, expect.not.stringMatching(/hindered/)]);
    }
    // (and still does for a real one)
    expect(words('NCC', 10.6, 'base', 'N(C)CC')).toMatch(/has more alkyl groups on nitrogen/);
    expect(words('Nc1ccccc1', 4.6, 'base', 'N(C)c1ccccc1')).toMatch(/has more alkyl groups on nitrogen/);
    expect(words('OC=O', 3.75, 'acid', 'OC(=O)C')).toMatch(/alkyl group on the carboxylate/);
    expect(words('OCC', 15.9, 'acid', 'OC(C)(C)C')).toMatch(/sterically hindered/);
  });
  it('calls a COOH on a chain CO₂⁻ beside a site that loses its H⁺ long after it', () => {
    // no source needed: cysteine's and mercaptopropanoic acid's S–H, far above any carboxylic acid's pKa
    for (const s of ['SCC(N)C(=O)O', 'SCCC(=O)O']) expect([s, all(explainPka(subject('SCC', 10.5), subject(s, 8.3), 'acid')).map((f) => f.text).join(' ')]).toEqual([s, expect.stringMatching(/^(?!.*COOH).*CO₂⁻ group \(the acid has lost its H⁺ at this pH\) already carries a negative charge/)]);
    expect(words('OC(=O)C', 4.76, 'acid', 'OC(=O)CC(=O)O')).toMatch(/COOH group/);
  });
  it('calls an ammonium NH₃⁺ only when it has three hydrogens', () => {
    // aspartic acid's two acids: the amine is nearer to one than to the other
    const near = (n: string) => [1, -1].map((d) => all(explainPka(subject(`OC(=O)CC(${n})C(=O)O`, 3), subject(`OC(=O)C(${n})CC(=O)O`, 3 - d), 'acid')).map((f) => f.text).join(' ')).join(' ');
    expect(near('N')).toMatch(/The NH₃⁺ group is closer/);
    for (const n of ['NC', 'N(C)C', '[NH2+]C', '[NH+](C)C']) expect([n, near(n)]).toEqual([n, expect.stringMatching(/^(?!.*NH₃⁺).*protonated amine is closer/)]);
  });
});
