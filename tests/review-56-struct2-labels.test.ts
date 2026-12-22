// @vitest-environment jsdom
// An N2 or O2 label between a metal and another group (review finding): joined to both by plain
// bonds it is that group's N–N or O–O, not dinitrogen or dioxygen giving the metal a pair.
//
// Sources: dinitrogen, N≡N, is a two-electron L ligand and a diazenido, M–N=N–R, an X ligand or
// LX ligand, never a neutral donor only (Crabtree, The Organometallic Chemistry of the Transition
// Metals, 6th ed., sections 2.1 and 16.3); nitrogen's lowest valence is 3 and oxygen's 2.
// Each atom of the pair has one bond: azo compounds R–N=N–R′, azines R2C=N–N=CR2 and peroxides
// R–O–O–R′ (IUPAC Blue Book 2013, P-68.3.1.3.2, P-68.3.1.2.3 and P-63.3.1). Formulas, by the
// atoms of those structures: dimethyldiazene CH3–N=N–CH3, C2H6N2; dimethyl peroxide CH3–O–O–CH3, C2H6O2;
// formaldazine CH2=N–N=CH2, C2H4N2; and with the metal, Ni–N=N–CH3 and Ni–O–O–CH3.

import { describe, it, expect } from 'vitest';
import { structures } from '../src/cli/ops';
import { atomWarnings } from '../src/chem/warnings';
import { labelTip, labelTipBonds, labelTipJoins } from '../src/chem/label-tip';
import { selectedGroup } from '../src/chem/group-smiles';
import { inPlaceSmiles } from '../src/chem/expand';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { readScene, sceneToDoc, writeChemDoodleJson, writeCmlFile, writeKetFile, writeMrvFile, writeSdfFile } from '../src/io/chem-formats';
import { ACS_1996 } from '../src/style';
import { Doc } from '../src/model';
import { labelDonates } from '../src/chem/labels';
import { labelGivesPair } from '../src/chem/given-pairs';
import { toMolfile } from '../src/chem/molfile';

/** M–label–CH3 (or, with no `r`, M–label), every bond plain. */
function on(z: number, label: string, r = true): { d: Doc; a: number; b: number } {
  const d = new Doc();
  let a = 0, b = 0;
  d.edit('d', () => {
    const m = d.addAtom(100, 100, z), n = d.addAtom(114.4, 100, 7, { label });
    b = d.addBond(m.id, n.id, 1)!.id;
    a = n.id;
    if (r) d.addBond(n.id, d.addAtom(128.8, 100).id, 1);
  });
  return { d, a, b };
}

describe('an N2 or O2 label with a bond to another atom', () => {
  it('N2 between a metal and a methyl gives no pair: its bond to the metal is saved as an ordinary bond', () => {
    for (const z of [28, 44, 42]) {
      const { d, a, b } = on(z, 'N2');
      expect(labelGivesPair(d, d.atoms.get(a)!, d.bonds.get(b)!)).toBe(false);
      const { molblock } = toMolfile(d, [...d.atoms.keys()], '', { files: true, v3000: true });
      // (V3000 bond type 9 is a coordination bond: BIOVIA CTfile Formats)
      expect(molblock).not.toMatch(/^M {2}V30 \d+ 9 /m);
      // (nor is its N–N the N≡N of dinitrogen)
      expect(molblock).not.toMatch(/^M {2}V30 \d+ 3 /m);
    }
  });
  it('N2 and O2 on the metal alone still give it a pair', () => {
    for (const l of ['N2', 'O2']) {
      const { d, a, b } = on(28, l, false);
      expect(labelGivesPair(d, d.atoms.get(a)!, d.bonds.get(b)!), l).toBe(true);
    }
    // (an N with a double bond to the other atom and one to its N has its three bonds: a hydrazone's N gives a pair)
    expect([labelDonates('N2', 0), labelDonates('N2', 1), labelDonates('N2', 2)]).toEqual([true, false, true]);
    expect(labelDonates('NH3', 0)).toBe(true);
  });
});

describe('an N2 or O2 label between two atoms has a bond on each of its atoms', () => {
  /** x–label–y with these bond orders, the label's atom made first when `first`. */
  const between = (x: number, label: string, y: number, order = 1, first = false) => {
    const d = new Doc();
    d.style = { ...ACS_1996 };
    d.edit('d', () => {
      const l = () => d.addAtom(114.4, 100, 7, { label });
      const n0 = first ? l() : null, p = d.addAtom(100, 100, x), n = n0 ?? l(), q = d.addAtom(128.8, 100, y);
      d.addBond(p.id, n.id, order); d.addBond(q.id, n.id, order);
    });
    return d;
  };
  const labelOf = (d: Doc) => [...d.atoms.values()].find((a) => a.label)!;
  const formulas = async (d: Doc) => (await structures(d)).map((s) => s.formula).join(' ');
  const CASES: [string, number, string, number, number, string][] = [
    ['a diazenido, Ni–N=N–CH3', 28, 'N2', 6, 1, 'CH3N2Ni'],
    ['the same drawn from the carbon', 6, 'N2', 28, 1, 'CH3N2Ni'],
    ['an alkylperoxo, Ni–O–O–CH3', 28, 'O2', 6, 1, 'CH3NiO2'],
    ['azomethane', 6, 'N2', 6, 1, 'C2H6N2'],
    ['dimethyl peroxide', 6, 'O2', 6, 1, 'C2H6O2'],
    ['formaldazine', 6, 'N2', 6, 2, 'C2H4N2'],
    // (the bridging, end-on dinitrogen, M←N≡N→M, and dioxygen between two metals: neutral, no hydrogens)
    ['N2 between two metals', 28, 'N2', 28, 1, 'N2Ni2'],
    ['O2 between two metals', 28, 'O2', 28, 1, 'Ni2O2'],
  ];
  for (const [what, x, label, y, order, want] of CASES) {
    it(`${what} is ${want}, in the drawing and in every file`, async () => {
      for (const first of [false, true]) {
        const d = between(x, label, y, order, first);
        expect(await formulas(d)).toBe(want);
        expect(atomWarnings(d, labelOf(d))).toEqual([]);
        const back = { ket: writeKetFile(d).text, mrv: writeMrvFile(d).text, cml: writeCmlFile(d).text, cdjson: writeChemDoodleJson(d).text, sdf: writeSdfFile(d).text };
        for (const [f, text] of Object.entries(back)) {
          const again = sceneToDoc(readScene(f as 'ket', text)!, ACS_1996, null, { fromFile: true }).doc;
          expect(await formulas(again), f).toBe(want);
          // (the formats with abbreviations keep the label, with both its bonds)
          if (f === 'ket' || f === 'sdf') expect([labelOf(again)?.label, again.degree(labelOf(again).id), again.atoms.size], f).toEqual([label, 2, 3]);
        }
        const cdxml = readCdxml(writeCdxml(d)).doc;
        expect([await formulas(cdxml), labelOf(cdxml).label]).toEqual([want, label]);
      }
    }, 60000);
  }
  it('a CDXML file gives each of the two atoms its own connection point', () => {
    const x = new DOMParser().parseFromString(writeCdxml(between(28, 'N2', 6)), 'application/xml');
    const inner = x.querySelector('n > fragment')!;
    const ends = [...inner.querySelectorAll('b')].map((b) => [b.getAttribute('B'), b.getAttribute('E'), b.getAttribute('Order') ?? '1']);
    const outside = [...inner.querySelectorAll('n[NodeType="ExternalConnectionPoint"]')].map((n) => n.getAttribute('id'));
    const at = ends.filter(([b]) => outside.includes(b)).map(([, e]) => e);
    expect(new Set(at).size).toBe(2);
    expect(ends.filter(([b]) => !outside.includes(b)).map((e) => e[2])).toEqual(['2']);
  });
  it('its tooltip and a group contracted round it read it so too', () => {
    const d = between(6, 'N2', 6), l = labelOf(d);
    expect(labelTip('N2', labelTipBonds(d, l), undefined, labelTipJoins(d, l))!.formula).toBe('N2');
    const [p, q] = [...d.atoms.values()].filter((a) => !a.label);
    // CH3–N=N– from its N, and round it from the other CH3: no hydrogen on nitrogen
    // (diazene is HN=NH and its substituted forms R–N=N–R′: IUPAC Blue Book 2013, P-68.3.1.3.2,
    // DOI 10.1039/9781849733069).
    expect(selectedGroup(d, [l.id, q.id])).toMatchObject({ smiles: 'N=NC' });
    expect(selectedGroup(d, [p.id, l.id, q.id])).toMatchObject({ smiles: 'CN=NC' });
  });
  it('Expand Label does not put both its bonds on one atom', () => {
    for (const [x, y] of [[28, 6], [6, 6], [28, 28]]) { const d = between(x, 'N2', y); expect(inPlaceSmiles(d, labelOf(d))).toBeNull(); }
  });
});
