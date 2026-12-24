// @vitest-environment jsdom
//
// A label between two bonds that writes out a group with a free valence at each end, (CH2)2, CH2CH2, CONH or
// OCH2, has a bond at each end, not both on its first atom (coordinators #1974). Structures expected: what each
// label's own text says, its atoms with the hydrogens written on them, every one at its normal valence (IUPAC Blue
// Book 2013, P-14.1, standard bonding numbers, and P-29.3.2.2, ethane-1,2-diyl, propane-1,3-diyl).

import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { Doc, type Atom } from '../src/model';
import { toMolfile } from '../src/chem/molfile';
import { countElectrons } from '../src/chem/electrons';
import { linkRead, tokenize } from '../src/chem/labels';
import { atomWarnings } from '../src/chem/warnings';
import { labelTip, labelTipBonds, labelTipJoins } from '../src/chem/label-tip';
import { inPlaceSmiles } from '../src/chem/expand';
import { selectedGroup } from '../src/chem/group-smiles';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { addMolfile, molfileToSave } from '../src/io/chem-formats';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 60000);
const canon = (s: string): string => { const m = RDKit.get_mol(s); if (!m) throw new Error(`not read: ${s}`); try { return m.get_smiles(); } finally { m.delete(); } };
const read = (doc: Doc): string => canon(toMolfile(doc, doc.atoms.keys()).molblock);

/** An ethyl's carbon and a fluorine with a label between them, the carbon on the left. */
function between(label: string, more: { orders?: [number, number]; at?: [number, number][]; marks?: Partial<Atom>; ends?: [number, number] } = {}): { doc: Doc; id: number; bonds: number[] } {
  const doc = new Doc(), [p, q] = more.at ?? [[0, 0], [40, 0]], [o1, o2] = more.orders ?? [1, 1];
  let id = 0, bonds: number[] = [];
  doc.bulk(() => {
    const c = doc.addAtom(p[0], p[1], 6).id;
    id = doc.addAtom(20, 0, 6, { label, ...more.marks }).id;
    const f = doc.addAtom(q[0], q[1], o2 === 1 ? 9 : 6).id;
    bonds = [doc.addBond(c, id, o1 as 1).id, doc.addBond(id, f, o2 as 1).id];
    if (more.ends) bonds.forEach((b, i) => doc.updateBond(b, i ? { beginAttach: more.ends![1] } : { endAttach: more.ends![0] }));
  });
  return { doc, id, bonds };
}

const LABELS: Record<string, string> = {
  CH2CH2: 'CCCF', '(CH2)2': 'CCCF', C2H4: 'CCCF', CH2CH2CH2: 'CCCCF', '(CH2)3': 'CCCCF', C3H6: 'CCCCF', '(CH2)6': 'CCCCCCCF',
  'CH2(CH2)4CH2': 'CCCCCCCF', CH2O: 'CCOF', OCH2: 'COCF', OCH2CH2: 'COCCF', CH2CH2O: 'CCCOF', '(CH2CH2O)3': 'CCCOCCOCCOF', '(OCH2CH2)3': 'COCCOCCOCCF',
  CH2OCH2: 'CCOCF', CH2NHCH2: 'CCNCF', NHCH2: 'CNCF', SCH2: 'CSCF', CONH: 'CC(=O)NF', NHCO: 'CNC(=O)F', CO2: 'CC(=O)OF', O2C: 'COC(=O)F',
  CO2CH2: 'CC(=O)OCF', NHCONH: 'CNC(=O)NF', OCONH: 'COC(=O)NF', SO2NH: 'CS(=O)(=O)NF', NHSO2: 'CNS(=O)(=O)F', CH2CO: 'CCC(=O)F', COCH2: 'CC(=O)CF',
  CMe2CH2: 'CC(C)(C)CF', 'CH2C(CH3)2': 'CCC(C)(C)F', CF2CF2: 'CC(F)(F)C(F)(F)F', 'CH(OH)CH2': 'CC(O)CF', CHOHCH2: 'CC(O)CF', OSiMe2: 'CO[Si](C)(C)F',
  'CH=CH': 'CC=CF', CHCH: 'CC=CF', CHN: 'CC=NF', 'C≡C': 'CC#CF', CH2C6H4CH2: 'CCc1ccc(CF)cc1',
};
// (both free valences on one atom, or a group with one: both bonds on its first atom, as before)
const ONE: Record<string, string> = { CH2: 'CCF', CO: 'CC(=O)F', NH: 'CNF', CHMe: 'CC(C)F', CMe2: 'CC(C)(C)F', CF2: 'CC(F)(F)F', SO2: 'CS(=O)(=O)F', SiMe2: 'C[Si](C)(C)F', CHOH: 'CC(O)F', PPh: 'CP(F)c1ccccc1' };

describe('a label with a bond at each end', () => {
  it('is the group its text writes out', () => {
    for (const [label, smi] of [...Object.entries(LABELS), ...Object.entries(ONE)]) expect([label, read(between(label).doc)]).toEqual([label, canon(smi)]);
  });
  it('is the same group in a saved CDXML, MOL and V3000 file, opened again', () => {
    for (const [label, smi] of Object.entries(LABELS)) {
      const { doc } = between(label);
      const back = readCdxml(writeCdxml(doc)).doc;
      expect([label, 'cdxml', read(back), [...back.atoms.values()].find((a) => a.label)?.label]).toEqual([label, 'cdxml', canon(smi), label]);
      for (const v3000 of [false, true]) {
        const text = molfileToSave(doc, [...doc.atoms.keys()], '', { v3000 }).molblock;
        expect([label, 'file', canon(text)]).toEqual([label, 'file', canon(smi)]);
        const again = new Doc();
        again.bulk(() => addMolfile(again, text, 0, 0));
        expect([label, 'mol', read(again), again.atoms.size]).toEqual([label, 'mol', canon(smi), 3]);
      }
    }
  });
  it('has no warning, a tooltip with a bond at each end, and is not drawn out round one atom', () => {
    for (const [label, smi] of Object.entries(LABELS)) {
      const { doc, id } = between(label), a = doc.atoms.get(id)!;
      expect([label, atomWarnings(doc, a)]).toEqual([label, []]);
      const tip = labelTip(label, labelTipBonds(doc, a), undefined, labelTipJoins(doc, a))!;
      // (the neighbors as * atoms)
      expect([label, canon(tip.smiles)]).toEqual([label, canon(smi.replace(/^C/, '*').replace(/F(?=$|\)cc1$)/, '*'))]);
      expect(inPlaceSmiles(doc, a)).toBeNull();
    }
  });
});

describe('a label with one or both ends on a metal', () => {
  // an alkyl or acyl carbon shares one electron with its metal, X (Crabtree, The Organometallic Chemistry of the Transition Metals, 6th ed., ch. 2 and 3)
  it('counts as one X on each metal, from either side', () => {
    const count = (label: string, x: number, y: number) => {
      const doc = new Doc();
      doc.edit('d', () => { const a = doc.addAtom(0, 0, x), l = doc.addAtom(20, 0, 6, { label }), b = doc.addAtom(40, 0, y); doc.addBond(a.id, l.id); doc.addBond(l.id, b.id); });
      return [label, ...countElectrons(doc, [...doc.atoms.values()].find((a) => a.z > 40)!.id).map((c) => [doc.atoms.get(c.metal)!.z, c.l, c.x])];
    };
    expect(count('CH2CH2', 6, 78)).toEqual(['CH2CH2', [78, 0, 1]]);
    expect(count('CH2CH2', 78, 6)).toEqual(['CH2CH2', [78, 0, 1]]);
    expect(count('CONH', 78, 6)).toEqual(['CONH', [78, 0, 1]]);
    expect(count('CH2CH2', 78, 46)).toEqual(['CH2CH2', [78, 0, 1], [46, 0, 1]]);
    expect(count('C2H4', 78, 6)).toEqual(['C2H4', [78, 0, 1]]);
  });
  it('is bonded to each of two metals by its own end, with no hydrogen added', () => {
    // (ethane-1,2-dithiolate and the like bridging by both S: Crabtree, 6th ed., section 2.1, thiolate an X ligand)
    for (const [label, smi] of [['SCH2CH2S', '[Pt]SCCS[Pd]'], ['NHCH2', '[Pt]NC[Pd]'], ['NHCO', '[Pt]NC(=O)[Pd]'], ['OCH2CH2O', '[Pt]OCCO[Pd]'], ['C2H4', '[Pt]CC[Pd]'], ['C3H6', '[Pt]CCC[Pd]']]) {
      const doc = new Doc();
      doc.edit('d', () => { const a = doc.addAtom(0, 0, 78), l = doc.addAtom(20, 0, 6, { label }), b = doc.addAtom(40, 0, 46); doc.addBond(a.id, l.id); doc.addBond(l.id, b.id); });
      expect([label, read(doc)]).toEqual([label, canon(canon(smi))]);
      const again = new Doc(), text = molfileToSave(doc, [...doc.atoms.keys()], '', {}).molblock;
      again.bulk(() => addMolfile(again, text, 0, 0));
      expect([label, 'mol', read(again)]).toEqual([label, 'mol', canon(canon(smi))]);
      // (its bonds now meet characters of the label)
      expect([label, 'cdxml', read(readCdxml(writeCdxml(again)).doc)]).toEqual([label, 'cdxml', canon(canon(smi))]);
      expect([label, [...again.atoms.values()].flatMap((a) => atomWarnings(again, a))]).toEqual([label, []]);
      expect([label, [...again.atoms.values()].filter((a) => a.z > 40).map((a) => countElectrons(again, a.id).filter((c) => c.metal === a.id).map((c) => [c.l, c.x]))]).toEqual([label, [[[0, 1]], [[0, 1]]]]);
    }
  });
});

describe('which end is which', () => {
  // CONH is -C(=O)-NH-, the amide group (IUPAC Blue Book 2013, P-66.1): the first neighbor on the C or on the N
  const onC = 'CC(=O)NF', onN = 'CNC(=O)F';
  const conh = (more: Parameters<typeof between>[1]) => read(between('CONH', more).doc);
  it('goes by the page: mirrored, the text reads from the other side', () => {
    expect(conh({ at: [[40, 0], [0, 0]] })).toBe(canon(onN));
    expect(conh({ at: [[20, -20], [20, 20]] })).toBe(canon(onC));
  });
  it('goes by the label as it is shown: turned round (HNOC) when its bonds lean right', () => {
    // C (the carbonyl's) is at the right-hand end now
    expect(conh({ at: [[10, 17], [40, 0]] })).toBe(canon(onN));
    expect(conh({ at: [[0, 0], [30, 17]] })).toBe(canon(onC));
  });
  it('goes by the characters the bonds meet, where a file says', () => {
    // (the first neighbor on the end the file names, the repeat unit -CH2-CH2-O- of poly(oxyethylene) written from its C or its O: IUPAC Purple Book 2008, ch. 15)
    const fromC = 'CCCOCCOF', fromO = 'COCCOCCF';
    expect(conh({ ends: [2, 0] })).toBe(canon(onN));
    expect(read(between('(CH2CH2O)2', { ends: [6, 0] }).doc)).toBe(canon(fromO));
    expect(read(between('(CH2CH2O)2', { ends: [1, 0] }).doc)).toBe(canon(fromC));
    // (HNCO: the N is its first atom, though its second character)
    expect(read(between('HNCO', { ends: [1, 0] }).doc)).toBe(canon(onN));
    expect(read(between('HNCO', { ends: [0, 1] }).doc)).toBe(canon(onC));
  });
  it('goes by the bonds: a double bond on the end that has room for it', () => {
    // (no source needed: carbon has four bonds and nitrogen three, so the double bond is on the end with fewer hydrogens)
    const ends: [string, [number, number], string][] = [['CHCH2', [2, 1], 'C=CCF'], ['CH2CH', [1, 2], 'CCC=C'], ['NNH', [2, 1], 'C=NNF']];
    for (const [label, orders, smi] of ends) expect(read(between(label, { orders }).doc)).toBe(canon(smi));
  });
});

describe('what a label between two bonds is not read as', () => {
  it('has no bond on a phenyl ring, and no atom past its valence', () => {
    for (const label of ['Ph2PCH2PPh2', 'Ph2PCH2CH2PPh2', 'PhCH2PPh2', 'MeOCH2CH2PPh2', 'PO3', 'O2SCH2', '(O)2S', '(O)CCH2']) expect([label, linkRead(label)]).toEqual([label, null]);
    const { doc, id } = between('PO3');
    expect(atomWarnings(doc, doc.atoms.get(id)!).length).toBeGreaterThan(0);
  });
  it('keeps a double bond of no said geometry through a MOL file, at a corner of a chain', () => {
    // (no source needed: CHCH between two bonds is ethene-1,2-diyl, neither cis nor trans as drawn)
    for (const label of ['CH=CH', 'CHCH', 'CHN', 'P=P', 'P=N', 'P2']) for (const v3000 of [false, true]) {
      const { doc } = between(label, { at: [[0, 11.5], [40, 11.5]] }), again = new Doc();
      expect([label, read(doc)]).toEqual([label, expect.not.stringMatching(/[\\/]/)]);
      const text = molfileToSave(doc, [...doc.atoms.keys()], '', { v3000 }).molblock;
      again.bulk(() => addMolfile(again, text, 0, 0));
      expect([label, [...again.atoms.values()].find((a) => a.label)?.label, again.atoms.size]).toEqual([label, label, 3]);
      expect(read(again)).not.toMatch(/[\\/]/);
    }
  });
  it('takes the longest name that fits at each place', () => {
    const names = (l: string) => tokenize(l).map((t) => t.text);
    expect(names('OEWG')).toEqual(['O', 'EWG']);
    expect(names('CH2LG')).toEqual(['C', 'H', 'LG']);
    expect(names('CH2Boc')).toEqual(['C', 'H', 'Boc']);
  });
  it('reads a label of a hundred thousand characters without failing', () => {
    const { doc, id } = between('CO'.repeat(70000));
    expect(() => { toMolfile(doc, doc.atoms.keys()); atomWarnings(doc, doc.atoms.get(id)!); }).not.toThrow();
  }, 30000); // (2 s alone, and past the usual 5 s on a busy machine: what is checked is that it doesn't throw)
});

describe('a group contracted or copied with such a label in it', () => {
  it('keeps the chain, from either end', () => {
    for (const [label, smi] of [['CH2CH2', '*CCF'], ['CONH', '*C(=O)NF'], ['OCH2CH2', '*OCCF']]) {
      const { doc, id } = between(label), f = [...doc.atoms.values()].find((a) => a.z === 9)!.id;
      const g = selectedGroup(doc, [id, f]);
      expect([label, 'smiles' in g ? canon('*' + g.smiles) : g.error]).toEqual([label, canon(smi)]);
    }
  });
});
