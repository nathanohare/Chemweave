// @vitest-environment jsdom
// Structure chemistry mediums (labels, stereo, valence). Drawings are made up here in code.
// Chemistry: HCo(CO)₄ (cobalt tetracarbonyl hydride), FeH₂(CO)₄, RuH₂(PPh₃)₄ and NiH(PPh₃)₃ are
// metal hydrides whose hydrides are part of the formula (Greenwood & Earnshaw, Chemistry of the
// Elements, 2nd ed., ch. 25-27; Crabtree, The Organometallic Chemistry of the Transition Metals,
// 6th ed., ch. 3); trans-PtHCl(PPh₃)₂ a platinum(II) hydride (Chatt & Shaw, J. Chem. Soc. 1962,
// 5075). Tin(IV) and lead(IV) take four bonds at most, aluminum(III) three (Greenwood & Earnshaw,
// ch. 7 and 10); the trimethylplumbyl radical (CH₃)₃Pb• and dimethylaluminum (CH₃)₂Al• have no
// hydrogen on the metal.
import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { Doc } from '../src/model';
import { toMolfile } from '../src/chem/molfile';
import { formulaFromJson } from '../src/chem/formula';
import * as warnings from '../src/chem/warnings';
import { stereoTags } from '../src/chem/stereo';
import { LiveStereo, type StereoJob } from '../src/chem/live-stereo';
import { readScene, sceneToDoc } from '../src/io/chem-formats';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);
const formulaOf = (doc: Doc, files = false): string => {
  const m = RDKit.get_mol(toMolfile(doc, [...doc.atoms.keys()], '', { files }).molblock);
  expect(m).toBeTruthy();
  try { return formulaFromJson(m.get_json()).formula; } finally { m.delete(); }
};

describe('a saved file keeps the hydrides of a metal label with neutral ligands', () => {
  // HCo(CO)4: C4HCoO4; FeH2(CO)4: C4H2FeO4; RuH2(PPh3)4: C72H62P4Ru; NiH(PPh3)3: C54H46NiP3
  it.each([
    [27, 'HCo(CO)4', 'C4HCoO4'],
    [26, 'FeH2(CO)4', 'C4H2FeO4'],
    [44, 'RuH2(PPh3)4', 'C72H62P4Ru'],
    [28, 'NiH(PPh3)3', 'C54H46NiP3'],
  ] as const)('writes %s label %s with its hydrides in a file', (z, label, formula) => {
    const doc = new Doc();
    doc.edit('d', () => { doc.addAtom(0, 0, z, { label }); });
    expect(formulaOf(doc, true)).toBe(formula);
  });

  // methyl on PtHCl(PPh3)2: CH3 + Pt, H, Cl and two P(C6H5)3, C37H34ClP2Pt (Chatt & Shaw 1962)
  it('writes a bonded PtHCl(PPh3)2 label with its hydride in a file, and reads it back as the label', () => {
    const doc = new Doc();
    doc.edit('d', () => {
      const c = doc.addAtom(0, 0, 6), pt = doc.addAtom(20, 0, 78, { label: 'PtHCl(PPh3)2' });
      doc.addBond(c.id, pt.id);
    });
    expect(formulaOf(doc, true)).toBe('C37H34ClP2Pt');
    const back = sceneToDoc(readScene('mol', toMolfile(doc, [...doc.atoms.keys()], '', { files: true }).molblock)!, doc.style).doc;
    expect([...back.atoms.values()].map((a) => a.label ?? '').sort()).toEqual(['', 'PtHCl(PPh3)2']);
    expect(formulaOf(back)).toBe('C37H34ClP2Pt');
  });
});

describe('Check Structure says when a tin, lead or aluminum label states more hydrogens than it has room for', () => {
  const lab = (z: number, label: string, n: number): string[] => {
    const doc = new Doc();
    let id = 0;
    doc.edit('d', () => {
      const s = doc.addAtom(0, 0, z, { label });
      id = s.id;
      for (let k = 0; k < n; k++) doc.addBond(doc.addAtom(20 * Math.cos(k * 2), 20 * Math.sin(k * 2), 6).id, s.id);
    });
    return warnings.atomWarnings(doc, doc.atoms.get(id)!).filter(warnings.isTooMany);
  };

  // tin(IV) has four bonds at most: SnH3 on two carbons has five, SnH5 five; lead(IV) four, aluminum(III) three
  it.each([[50, 'SnH3', 2], [50, 'SnH5', 0], [82, 'PbH4', 1], [13, 'AlH2', 2]] as const)('warns on %s label %s with %i bonds', (z, label, n) => {
    expect(lab(z, label, n).length).toBe(1);
  });

  // methylstannane CH3SnH3, alane AlH3, tributyltin hydride: within the valence
  it.each([[50, 'SnH3', 1], [13, 'AlH3', 0], [50, 'Bu3SnH', 0], [3, 'LiAlH4', 0]] as const)('says nothing for %s label %s with %i bonds', (z, label, n) => {
    expect(lab(z, label, n)).toEqual([]);
  });
});

describe('a tin label with its hydrogens between two 1½ bonds keeps them', () => {
  // 2,5-dihydro-1H-stannole-like ring drawn with its Sn bonds 1½: the SnH2 keeps its two H, C4H8Sn
  // (tin(IV): two ring bonds and two hydrogens, Greenwood & Earnshaw ch. 10)
  it('writes the SnH2 with two hydrogens', () => {
    const doc = new Doc();
    doc.edit('d', () => {
      const pts = [0, 1, 2, 3, 4].map((k) => doc.addAtom(20 * Math.cos(k * 1.2566), 20 * Math.sin(k * 1.2566), k === 0 ? 50 : 6, k === 0 ? { label: 'SnH2' } : {}));
      for (let k = 0; k < 5; k++) doc.addBond(pts[k].id, pts[(k + 1) % 5].id, k === 0 || k === 4 ? 1.5 : k === 2 ? 2 : 1);
    });
    expect(formulaOf(doc)).toBe('C4H8Sn');
  });
});

describe('a bare lead or aluminum label adds no hydrogen, as a bare tin label', () => {
  // (CH3)3Pb•, C3H9Pb; (CH3)2Al•, C2H6Al
  it.each([[82, 'Pb', 3, 'C3H9Pb'], [13, 'Al', 2, 'C2H6Al']] as const)('writes %s label %s on %i methyls without a hydrogen', (z, label, n, formula) => {
    const doc = new Doc();
    doc.edit('d', () => {
      const m = doc.addAtom(0, 0, z, { label });
      for (let k = 0; k < n; k++) doc.addBond(doc.addAtom(20 * Math.cos(k * 2), 20 * Math.sin(k * 2), 6).id, m.id);
    });
    expect(formulaOf(doc)).toBe(formula);
    expect(formulaOf(doc, true)).toBe(formula);
  });
});

describe('an H-Dot or H-Dash gives a live stereo label', () => {
  const L = 14.4;
  // CHFClBr drawn with F up, Cl lower left and Br lower right, no wedge: Br → Cl → F runs clockwise
  // on the page (CIP priorities Br > Cl > F > H, IUPAC 2013 Recommendations P-92.1). With the H
  // toward the reader (H-Dot) that is (S); with it away (H-Dash), (R) (IUPAC 2006, Graphical
  // representation of stereochemical configuration, Pure Appl. Chem. 78, 1897).
  it.each([['dot', 'S'], ['dash', 'R']] as const)('labels the carbon with an H-%s %s', async (h, label) => {
    const doc = new Doc();
    let c = 0;
    doc.bulk(() => {
      const ca = doc.addAtom(0, 0, 6);
      const f = doc.addAtom(0, -L, 9), cl = doc.addAtom(-L * 0.866, L / 2, 17), br = doc.addAtom(L * 0.866, L / 2, 35);
      doc.addBond(ca.id, f.id); doc.addBond(ca.id, cl.id); doc.addBond(ca.id, br.id);
      doc.updateAtom(ca.id, { hDot: h });
      c = ca.id;
    });
    const live = new LiveStereo(doc, async (jobs: StereoJob[]) => jobs.map((j) => stereoTags(RDKit, j.molblock, j.skip)));
    await live.update();
    expect(live.atom(c)).toBe(label);
  });
});
