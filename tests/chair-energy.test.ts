// @vitest-environment jsdom
//
// Chair Conformations: which groups are axial in each chair, what each chair costs, and how far that is
// trusted. Expected numbers are published ones, not the code's:
// - which of cis and trans put both groups equatorial: IUPAC Gold Book, "axial, equatorial" (10.1351/goldbook.A00546)
//   and any textbook's table (cis-1,3 and trans-1,2 and -1,4 are diequatorial).
// - methyl 1.74 kcal/mol: Booth and Everett, J. Chem. Soc., Chem. Commun. 1976, 278 (10.1039/c39760000278).
// - trans-1,2-dimethyl ee more stable by 2.58 ± 0.05: Booth and Grindley, ibid. 1983, 1013 (10.1039/c39830001013).
// - 1-methyl-1-phenyl: axial phenyl by 0.32 ± 0.04: Eliel and Manoharan, J. Org. Chem. 1981, 46, 1959 (10.1021/jo00322a056).
// - ethyl 1.79 and isopropyl 2.21 = −ΔH° + TΔS° at 298 K from −ΔH° 1.60 and 1.52 kcal/mol and ΔS° 0.64 and
//   2.31 cal/(mol K): Booth and Everett, J. Chem. Soc., Perkin Trans. 2 1980, 255 (10.1039/p29800000255).
// - 95% equatorial methylcyclohexane at 25 °C: exp(1.74/0.5925) = 18.9 to 1, by hand.

import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { Doc } from '../src/model';
import { addMolfile } from '../src/io/chem-formats';
import { A_VALUES, SOURCES, chairRings, chairWork, isAxial, percent, readChair, shareOf, type ChairRing } from '../src/chem/chair-energy';
import { stepRing, viewRingOf } from '../src/chem/ring-views';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);

function drawn(smi: string): Doc {
  const m = RDKit.get_mol(smi);
  m.set_new_coords(true);
  const doc = new Doc();
  doc.bulk(() => addMolfile(doc, m.get_molblock(), 200, 200));
  m.delete();
  return doc;
}
function chair(doc: Doc, relation?: 'cis' | 'trans'): ChairRing {
  const [ring] = chairRings(doc, new Set(doc.atoms.keys()));
  const got = readChair(doc, ring, relation);
  if ('why' in got) throw new Error(got.why);
  return got.chair;
}
const of = (smi: string) => chair(drawn(smi));
/** The groups axial in each chair, sorted: ["CH3 CH3", ""]. */
const axial = (r: ChairRing) => [0, 1].map((c) => r.groups.filter((g) => isAxial(c, g.pos, g.up)).map((g) => g.label).sort().join(' ')).sort();

const DIME = {
  t12: 'C[C@@H]1CCCC[C@H]1C', c12: 'C[C@H]1CCCC[C@H]1C', c13: 'C[C@H]1CCC[C@@H](C)C1', t13: 'C[C@H]1CCC[C@H](C)C1',
  t14: 'C[C@H]1CC[C@H](C)CC1', c14: 'C[C@H]1CC[C@@H](C)CC1',
};

describe('which groups are axial', () => {
  it('trans-1,2, cis-1,3 and trans-1,4 are diequatorial or diaxial, the others one of each', () => {
    for (const k of ['t12', 'c13', 't14'] as const) expect(axial(of(DIME[k])), k).toEqual(['', 'CH3 CH3']);
    for (const k of ['c12', 't13', 'c14'] as const) expect(axial(of(DIME[k])), k).toEqual(['CH3', 'CH3']);
  });

  it('is the same read from the flat ring, either chair, and the drawing turned over', () => {
    for (const [k, smi] of Object.entries(DIME)) for (const s of ['chair', 'chair-flip'] as const) {
      const doc = drawn(smi), flat = axial(chair(doc));
      const got = viewRingOf(doc, doc.atoms.keys());
      if (!('ring' in got)) throw new Error(got.why);
      doc.edit('x', () => stepRing(doc, got.ring, s));
      expect(axial(chair(doc)), `${k} ${s}`).toEqual(flat);
    }
  });

  it('a ring drawn as a chair is read as that chair: its axial bonds are the upright ones', () => {
    for (const smi of [...Object.values(DIME), 'CC1CCCCC1', 'C[C@H]1CC[C@@H](O)CC1']) for (const s of ['chair', 'chair-flip'] as const) {
      const doc = drawn(smi), got = viewRingOf(doc, doc.atoms.keys());
      if (!('ring' in got)) throw new Error(got.why);
      doc.edit('x', () => stepRing(doc, got.ring, s));
      const r = chair(doc);
      expect(r.drawn).not.toBeNull();
      for (const g of r.groups) {
        const a = doc.atoms.get(g.at)!, b = doc.atoms.get(g.id)!;
        const upright = Math.abs(b.x - a.x) < 0.2 * Math.abs(b.y - a.y);
        expect(isAxial(r.drawn!, g.pos, g.up), `${smi} ${s}`).toBe(upright);
        if (upright) expect(g.up, `${smi} ${s} up`).toBe(b.y < a.y);
      }
    }
  });

  it('says so when the drawing doesn’t show cis or trans, and takes the answer', () => {
    const doc = drawn('CC1CCC(C)CC1');
    expect(chair(doc).unknown).toEqual({ pair: true });
    expect(axial(chair(doc, 'trans'))).toEqual(['', 'CH3 CH3']);
    expect(axial(chair(doc, 'cis'))).toEqual(['CH3', 'CH3']);
    expect(of('CC1CC(C)CC(C)C1').unknown).toEqual({ pair: false });
    // (one group, or two alike on one carbon, need no wedge)
    expect(of('CC1CCCCC1').unknown).toBeUndefined();
    expect(of('CC1(C)CCCC(C)C1').unknown).toBeUndefined();
  });

  it('numbers the ring as its name does', () => {
    expect(of('O[C@H]1CC[C@@H](C(C)(C)C)CC1').groups.map((g) => [g.loc, g.label])).toEqual([[1, 'OH'], [4, 'tBu']]);
    expect(of('CC1CC(C)CC(O)C1').groups.map((g) => g.loc)).toEqual([1, 3, 5]);
  });
});

describe('what each chair costs', () => {
  it('one group costs its A-value, with high confidence', () => {
    const w = chairWork(of('CC1CCCCC1'));
    expect(Math.abs(w.diff!)).toBeCloseTo(1.74, 6);
    expect(w.confidence).toBe('high');
    expect(percent(shareOf(1.74))).toBe('95%');
    expect(A_VALUES['CH2(CH3)'].a).toBeCloseTo(1.60 + 0.29815 * 0.64, 1);
    expect(A_VALUES['CH(CH3,CH3)'].a).toBeCloseTo(1.52 + 0.29815 * 2.31, 1);
  });

  it('the sum comes within its confidence of the measured trans-1,2-dimethylcyclohexane, and the measurement is used', () => {
    const w = chairWork(of(DIME.t12));
    expect(w.confidence).toBe('medium');
    expect(Math.abs(Math.abs(w.sum!) - 2.58)).toBeLessThan(0.5);
    expect(w.disagrees).toBe(false);
    expect(Math.abs(w.diff!)).toBe(2.58);
  });

  it('1-methyl-1-phenylcyclohexane: the sum is wrong, says low confidence, and the measurement decides', () => {
    const r = of('CC1(c2ccccc2)CCCCC1'), w = chairWork(r);
    expect([w.confidence, w.disagrees]).toEqual(['low', true]);
    const better = w.diff! > 0 ? 1 : 0;
    expect(r.groups.filter((g) => isAxial(better, g.pos, g.up)).map((g) => g.label)).toEqual(['Ph']);
  });

  it('trans-1,2-dibromocyclohexane goes over from diaxial in CCl₄ to diequatorial in DMSO', () => {
    const r = of('Br[C@@H]1CCCC[C@H]1Br');
    const better = (solvent: string) => { const w = chairWork(r, { solvent }); return r.groups.filter((g) => isAxial(w.diff! > 0 ? 1 : 0, g.pos, g.up)).length; };
    expect([better('CCl₄'), better('DMSO')]).toEqual([2, 0]);
  });

  it('two chairs that are the same or mirror images have equal energy, whatever the groups', () => {
    for (const smi of ['C1CCCCC1', 'CC1(C)CCCCC1', DIME.c12, DIME.t13, DIME.c14, '[SiH3][C@H]1CC[C@@H]([SiH3])CC1']) {
      const w = chairWork(of(smi));
      expect([w.equal, w.diff], smi).toEqual([true, 0]);
    }
    for (const smi of ['CC1CCCCC1', DIME.t12, DIME.c13, DIME.t14, 'C[C@H]1CC[C@@H](O)CC1']) expect(chairWork(of(smi)).equal, smi).toBe(false);
  });

  it('cis-1,4-di-tert-butylcyclohexane may not be a chair', () => {
    const w = chairWork(of('CC(C)(C)[C@H]1CC[C@@H](C(C)(C)C)CC1'));
    expect([w.twist, w.twistSeen, w.confidence]).toEqual([true, true, 'low']);
  });

  it('values typed over the published ones win over them and over the measurement', () => {
    const w = chairWork(of(DIME.t12), { own: { 'a:CH3': 1 } });
    expect(w.measured).toBeUndefined();
    expect(Math.abs(w.sum!)).toBeCloseTo(2 - 0.74, 6);
  });

  it('a group with no A-value gives no answer until one is typed', () => {
    const r = of('CNC1CCCCC1');
    expect(chairWork(r).diff).toBeNull();
    expect(chairWork(r).missing).toHaveLength(1);
    expect(Math.abs(chairWork(r, { own: { [`a:${r.groups[0].key}`]: 1.3 } }).diff!)).toBeCloseTo(1.3, 6);
  });

  it('two polar groups are low confidence wherever they are', () => {
    expect(chairWork(of('O[C@H]1CC[C@H](O)CC1')).confidence).toBe('low');
    expect(chairWork(of('F[C@H]1CCC[C@@H](F)C1')).confidence).toBe('low');
  });

  it('knows each group it has a value for, drawn out or as a label', () => {
    const smiles: Record<string, string> = {
      CH3: 'C', 'CH2(CH3)': 'CC', 'CH(CH3,CH3)': 'C(C)C', 'C(CH3,CH3,CH3)': 'C(C)(C)C', c: 'c1ccccc1', 'CH(=CH2)': 'C=C', 'C(#CH)': 'C#C', 'C(#N)': 'C#N',
      'C(F,F,F)': 'C(F)(F)F', 'Si(CH3,CH3,CH3)': '[Si](C)(C)C', F: 'F', Cl: 'Cl', Br: 'Br', I: 'I', OH: 'O', 'O(CH3)': 'OC', 'O(C(=O,CH3))': 'OC(C)=O',
      'N+(=O,O-)': '[N+](=O)[O-]', 'C(=O,OH)': 'C(=O)O', 'C(=O,O(CH3))': 'C(=O)OC', 'CH(=O)': 'C=O', NH2: 'N',
    };
    for (const [key, smi] of Object.entries(smiles)) {
      const doc = drawn('C1CCCCC1' + smi), r = chair(doc);
      expect(r.groups.map((g) => g.key), smi).toEqual([key]);
      expect(chairWork(r).missing, smi).toEqual([]);
      const me = drawn('CC1CCCCC1'), g = chair(me).groups[0];
      me.edit('x', () => me.updateAtom(g.id, { label: r.groups[0].label }));
      expect(chair(me).groups.map((x) => x.key), r.groups[0].label).toEqual([key]);
    }
    for (const a of Object.values(A_VALUES)) expect(SOURCES[a.src].ref).toBeTruthy();
  });
});

describe('rings it can’t do say why', () => {
  const why = (smi: string) => { const doc = drawn(smi), [r] = chairRings(doc, new Set(doc.atoms.keys())); const got = r && readChair(doc, r); return got && 'why' in got ? got.why : got ? 'fine' : 'none'; };
  it('heterocycles, decalins, bridged rings, a C=O on the ring, benzene', () => {
    expect(why('CC1CCCCO1')).toMatch(/another atom/);
    expect(why('C1CCC2CCCCC2C1')).toMatch(/fused/);
    expect(why('O=C1CCCCC1')).toMatch(/double bond/);
    expect(why('c1ccccc1')).toBe('none');
    expect(why('C1CCC=CC1')).toBe('none');
    expect(why('OC1CCCCC1')).toBe('fine');
  });
});
