// @vitest-environment jsdom
//
// Found by the outside review of a merged pull request (coordinators #2941): labels taken without their metal, labels of metals with carbenes, alkylidenes and
// amides, atom maps in groups that end at a metal, and a repeat group beside a metal.
// (no source needed for any structure here but where one is given: made-up compounds, each compared with itself drawn or written another way)

import { createRequire } from 'node:module';
import { beforeAll, describe, expect, it } from 'vitest';
import { countElectrons, countSummary } from '../src/chem/electrons';
import { metalFormula } from '../src/chem/elements';
import { smilesMolfile } from '../src/chem/molfile';
import { addMolfile, molfileToSave, readScene, sceneToDoc } from '../src/io/chem-formats';
import { Doc, type BondDisplay } from '../src/model';

type RDKitMol = { get_smiles(): string; delete(): void };
let RDKit: { get_mol(text: string): RDKitMol | null };
beforeAll(async () => { RDKit = await (createRequire(import.meta.url)('@rdkit/rdkit') as () => Promise<typeof RDKit>)(); }, 30000);

const smiles = (doc: Doc, ids: Iterable<number> = doc.atoms.keys()): string => { const m = RDKit.get_mol(smilesMolfile(doc, ids).molblock); if (!m) return 'refused'; try { return m.get_smiles(); } finally { m.delete(); } };
const of = (label: string): { smiles: string; count: string } => {
  const doc = new Doc(); let id = 0;
  doc.edit('Draw', () => { id = doc.addAtom(0, 0, 6, { label }).id; });
  return { smiles: smiles(doc), count: countElectrons(doc, id).map(countSummary).join() };
};
/** A label read as another one of the same compound: its structure and its count. */
const same = (a: string, b: string): void => { const want = of(b); expect(want.smiles, b).not.toMatch(/refused|\*/); expect(of(a), a).toEqual(want); };

describe('a phosphine or sulfoxide written as a label, copied without its metal', () => {
  /** An ethyl, a methyl and a palladium on a P or S, the bond to the metal a wedge or a hash, turned by `t` degrees; `drawn`: its phenyl or oxygen drawn beside the metal (across from it, the drawing would be the other hand). */
  const taken = (label: 'PPh' | 'SO' | 'S(O)', drawn: boolean, angles: readonly number[], display: BondDisplay, mirror: number, t: number): string => {
    const doc = new Doc(), ids: number[] = [];
    doc.edit('Draw', () => {
      const at = (a: number, r = 20) => { const q = ((a * mirror + t) * Math.PI) / 180; return [r * Math.cos(q), -r * Math.sin(q)] as const; };
      const [pd, et, me] = angles, z = label === 'PPh' ? 15 : 16;
      const c = doc.addAtom(0, 0, drawn ? z : 6, drawn ? {} : { label }).id, e = doc.addAtom(...at(et), 6).id, e2 = doc.addAtom(...at(et, 40), 6).id, m = doc.addAtom(...at(me), 6).id;
      ids.push(c, e, e2, m);
      doc.addBond(c, e); doc.addBond(e, e2); doc.addBond(c, m);
      doc.addBond(c, doc.addAtom(...at(pd), 46).id, 1, display);
      if (drawn) { const x = doc.addAtom(...at(pd - 30), z === 15 ? 6 : 8, z === 15 ? { label: 'Ph' } : {}).id; ids.push(x); doc.addBond(c, x, z === 15 ? 1 : 2); }
    });
    return smiles(doc, ids);
  };
  it('has the configuration of the same ligand with its group drawn, whichever way the drawing is turned', () => {
    for (const label of ['PPh', 'SO', 'S(O)'] as const) for (const angles of [[90, 210, 330], [90, 200, 250]]) for (const display of ['wedge', 'hash'] as const) {
      const hands = [1, -1].map((mirror) => {
        const want = taken(label, true, angles, display, mirror, 0), says = `${label} ${angles} ${display} ${mirror}`;
        expect(want, says).toContain('@');
        for (let t = 0; t < 360; t += 30) expect(taken(label, false, angles, display, mirror, t), `${says} ${t}`).toBe(want);
        return want;
      });
      expect(hands[0]).not.toBe(hands[1]);
    }
  });
});

describe('labels of metals', () => {
  it('keep the hydrides beside a carbene when the complex has a charge or acetonitrile', () => {
    same('[RuIPrH2(CO)3]+', '[Ru(IPr)H2(CO)3]+');
    same('[IrIPrH2(CO)3]+', '[Ir(IPr)H2(CO)3]+');
    // (and spelled so for the reader of formulas)
    expect(metalFormula('[RuIPrH2(CO)3]+')).not.toContain('SIPr');
    same('RuIPrH2(PMe3)2(CH3CN)', 'Ru(IPr)H2(PMe3)2(MeCN)');
  });
  it('read deuterated alkylidenes as double-bonded', () => {
    same('Ta(CDCMe3)2Me', 'Ta(CDtBu)2Me');
    same('W(CHC6D5)2Me', 'W(=CHC6D5)2Me');
    same('Ta(CDC(CD3)3)2Me', 'Ta(=CDC(CD3)3)2Me');
    expect(of('Ta(CDCMe3)2Me').smiles).toMatch(/=\[Ta\]/);
  });
  it('read two alkylidenes after an acetate or an isopropyl written before the metal', () => {
    for (const [a, b] of [['(AcO)W(CHtBu)2Ph', 'W(=CHtBu)2(OAc)Ph'], ['(iPr)W(CHtBu)2Ph', 'W(=CHtBu)2(iPr)Ph']]) {
      expect(of(a).smiles, a).toBe(of(b).smiles);
      expect(of(a).smiles).toMatch(/=\[W\]|\[W\]\(=/);
    }
  });
  it('keep an alkoxide after a saturated carbene whole', () => {
    same('AuIPrH2O(tBu)', 'Au(SIPr)(OtBu)');
    same('AuIPrH2O(Ph)', 'Au(SIPr)(OPh)');
    for (const [short, long] of [['O(C6F5)', 'OC6F5'], ['O(SiPh3)', 'OSiPh3'], ['O(TMS)', 'OTMS'], ['O(CMe3)', 'OtBu'], ['O(CH2CF3)', 'OCH2CF3'], ['O(Ac)', 'OAc'], ['OSO2CF3', 'OTf'], ['OClO3', 'OClO3']]) same(`AuIPrH2${short}`, `Au(SIPr)(${long})`);
  });
  it('read water after a carbene as water', () => {
    same('RuCl2IMesH2O', 'RuCl2(IMes)(H2O)');
    same('[AuIPrH2O]+', '[Au(IPr)(H2O)]+');
    same('PdIPrH2OCl2', 'PdCl2(IPr)(H2O)');
    same('RuCl2IPrH2O(PPh3)', 'RuCl2(IPr)(H2O)(PPh3)');
  });
  it('count no hydrides where an amide or a cyanide is on a metal with a saturated carbene', () => {
    for (const [short, long] of [['NHtBu', 'NHtBu'], ['NHiPr', 'NHiPr'], ['NMeEt', 'NMeEt'], ['NMeTs', 'NMeTs'], ['N(Me)(Ph)', 'NMePh'], ['N(SiMe3)Me', 'N(SiMe3)Me']]) same(`AuIPrH2${short}`, `Au(SIPr)(${long})`);
    same('AuCNIPrH2', 'Au(SIPr)(CN)');
  });
});

/** A V3000 file with a ClPd group that a pyridine-like N gives its pair to, an atom map on one of its atoms. */
const mappedGroup = (onCl: number, onPd: number): string => `
  Test

  0  0  0     0  0            999 V3000
M  V30 BEGIN CTAB
M  V30 COUNTS 3 2 1 0 0
M  V30 BEGIN ATOM
M  V30 1 N 0 0 0 0
M  V30 2 Cl 3 0 0 ${onCl}
M  V30 3 Pd 1.5 0 0 ${onPd}
M  V30 END ATOM
M  V30 BEGIN BOND
M  V30 1 9 1 3
M  V30 2 1 3 2
M  V30 END BOND
M  V30 BEGIN SGROUP
M  V30 1 SUP 0 ATOMS=(2 2 3) XBONDS=(1 1) LABEL=ClPd
M  V30 END SGROUP
M  V30 END CTAB
M  END
`;

describe('a group that ends at a metal, opened from a file', () => {
  it('keeps the atom map on each of its atoms', () => {
    const maps = (block: string): string[] => {
      const doc = new Doc();
      doc.bulk(() => addMolfile(doc, block, 200, 200, { fromFile: true }));
      const saved = molfileToSave(doc, [...doc.atoms.keys()]).molblock;
      return [...saved.matchAll(/^M {2}V30 \d+ ([A-Z][a-z]?) \S+ \S+ \S+ (\d+)/gm)].filter((m) => m[2] !== '0').map((m) => m[1] + m[2]);
    };
    expect(maps(mappedGroup(17, 0))).toEqual(['Cl17']);
    expect(maps(mappedGroup(0, 5))).toEqual(['Pd5']);
    expect(maps(mappedGroup(17, 5)).sort()).toEqual(['Cl17', 'Pd5']);
    expect(maps(mappedGroup(0, 0))).toEqual([]);
  });
});

describe('a repeat group between a methyl and a metal', () => {
  it('is kept when the atoms in its brackets are copied alone', () => {
    // CH3–[O–CH2–CH2]3–X
    const copied = (x: number, joined?: BondDisplay): string => {
      const doc = new Doc(); let ids: number[] = [];
      doc.edit('Draw', () => {
        const at = [6, 8, 6, 6, x].map((z, i) => doc.addAtom(i * 20, 0, z).id);
        for (let i = 1; i < 5; i++) doc.addBond(at[i - 1], at[i], 1, i === 4 ? joined : undefined);
        for (const [px, repeat] of [[10], [70, '3']] as [number, string?][]) doc.addShape({ kind: 'bracket', bracket: 'square', x1: px, y1: repeat ? -30 : 30, x2: px, y2: repeat ? 30 : -30, repeat } as never);
        ids = at.slice(1, 4);
      });
      return molfileToSave(doc, ids).molblock;
    };
    const group = (text: string) => text.match(/\b(SRU|MUL)\b/g)?.length ?? 0;
    expect(group(copied(6))).toBeGreaterThan(0);
    for (const joined of [undefined, 'dative'] as const) expect(group(copied(46, joined)), joined ?? 'plain').toBe(group(copied(6)));
  });
});
