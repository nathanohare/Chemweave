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
import { readScene, sceneToDoc, writeCmlFile, writeKetFile, writeMolFile, writeMrvFile, writeSdfFile, type ChemFormat } from '../src/io/chem-formats';
import { readCml, writeCml } from '../src/io/cml';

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

  // the same where a bond goes to a metal (the writer counts it, as a metal's label gives no lone
  // pair) or the label is an anion: a stannyl anion R3Sn− has three bonds (Greenwood & Earnshaw
  // ch. 10), so SnH4− and SnH3− on two carbons are past it; review of this fix
  const on = (z: number, label: string, charge: number, nbs: number[]): string[] => {
    const doc = new Doc();
    let id = 0;
    doc.edit('d', () => {
      const s = doc.addAtom(0, 0, z, { label, charge });
      id = s.id;
      nbs.forEach((nz, k) => doc.addBond(doc.addAtom(20 * Math.cos(k * 2), 20 * Math.sin(k * 2), nz).id, s.id));
    });
    return warnings.atomWarnings(doc, doc.atoms.get(id)!).filter(warnings.isTooMany);
  };
  it.each([[50, 'SnH3', 0, [6, 78]], [50, 'SnH3', 0, [78, 78]], [50, 'SnH4', -1, []], [50, 'SnH4-', 0, []], [50, 'SnH3', -1, [6, 6]], [13, 'AlH3', 0, [78]]] as const)('warns on %s label %s (charge %i) bonded to %j', (z, label, charge, nbs) => {
    expect(on(z, label, charge, [...nbs]).length).toBe(1);
  });
  // CH3SnH3 and H3Sn–Pt, within four
  it.each([[50, 'SnH3', 0, [6]], [50, 'SnH3', 0, [78]]] as const)('says nothing for %s label %s (charge %i) bonded to %j', (z, label, charge, nbs) => {
    expect(on(z, label, charge, [...nbs])).toEqual([]);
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

/** A metal label `label` (element z) on n methyl carbons. */
const onMethyls = (z: number, label: string, n: number, charge = 0): Doc => {
  const doc = new Doc();
  doc.edit('d', () => {
    const m = doc.addAtom(0, 0, z, { label, charge });
    for (let k = 0; k < n; k++) doc.addBond(doc.addAtom(20 * Math.cos(k * 2), 20 * Math.sin(k * 2), 6).id, m.id);
  });
  return doc;
};
const WRITERS: [ChemFormat, (d: Doc) => { text: string }][] = [['mol', writeMolFile], ['sdf', writeSdfFile], ['cml', writeCmlFile], ['mrv', writeMrvFile], ['ket', writeKetFile]];
/** The drawing saved as each format and opened again here: each one's formula and its labels. */
const readBack = (doc: Doc): string[] => WRITERS.map(([fmt, write]) => {
  const back = sceneToDoc(readScene(fmt, write(doc).text)!, doc.style).doc;
  return `${fmt} ${formulaOf(back)} ${[...back.atoms.values()].map((a) => a.label ?? '').filter(Boolean).join(',')}`;
});

describe('a bare lead or aluminum label adds no hydrogen, as a bare tin label', () => {
  // (CH3)3Pb•, C3H9Pb; (CH3)2Al•, C2H6Al; and the same for magnesium, gallium and indium, which
  // the change covers too: CH3Mg•, CH3Mg; (CH3)2Ga•, C2H6Ga; (CH3)2In•, C2H6In (Mg two bonds at
  // most, Ga and In three: Greenwood & Earnshaw ch. 5 and 7); and the tetramethylaluminate ion
  // (CH3)4Al−, C4H12Al− (Greenwood & Earnshaw ch. 7)
  it.each([[82, 'Pb', 3, 0, 'C3H9Pb'], [13, 'Al', 2, 0, 'C2H6Al'], [12, 'Mg', 1, 0, 'CH3Mg'], [31, 'Ga', 2, 0, 'C2H6Ga'], [49, 'In', 2, 0, 'C2H6In'], [13, 'Al', 4, -1, 'C4H12Al−']] as const)('writes %s label %s on %i methyls (charge %i) without a hydrogen', (z, label, n, charge, formula) => {
    const doc = onMethyls(z, label, n, charge);
    expect(formulaOf(doc)).toBe(formula);
    expect(formulaOf(doc, true)).toBe(formula);
  });

  // saved and opened again here, the label comes back and adds no hydrogen (it was read unlabelled,
  // and the engine gave it one: C3H10Pb, C2H7Al, CH4Mg; review of this fix)
  it.each([[82, 'Pb', 3, 'C3H9Pb'], [13, 'Al', 2, 'C2H6Al'], [12, 'Mg', 1, 'CH3Mg'], [31, 'Ga', 2, 'C2H6Ga']] as const)('reads %s label %s on %i methyls back from MOL, SDF, CML, MRV and KET', (z, label, n, formula) => {
    expect(readBack(onMethyls(z, label, n))).toEqual(WRITERS.map(([fmt]) => `${fmt} ${formula} ${label}`));
  });
});

describe('a lead or aluminum label with its hydrogens keeps them in a saved CML file', () => {
  // methylplumbane CH3PbH3, CH6Pb; methylalane CH3AlH2, CH5Al (Greenwood & Earnshaw ch. 7 and 10).
  // CML said no hydrogenCount for these elements, so the label was lost and the engine's count
  // taken (CH4Pb)
  it.each([[82, 'PbH3', 'CH6Pb'], [13, 'AlH2', 'CH5Al']] as const)('reads %s label %s on a methyl back from every format', (z, label, formula) => {
    expect(readBack(onMethyls(z, label, 1))).toEqual(WRITERS.map(([fmt]) => `${fmt} ${formula} ${label}`));
  });

  // Word's Chem4Word CML, the same labels and a bare bonded Pb
  it.each([[82, 'PbH3', 1], [82, 'Pb', 3], [13, 'Al', 2]] as const)('keeps %s label %s on %i methyls in Chem4Word CML', (z, label, n) => {
    const doc = onMethyls(z, label, n);
    const back = readCml(writeCml(doc.contents(), 'g'))!;
    expect(back.atoms.filter((a) => a.z === z).map((a) => a.label)).toEqual([label]);
  });
});

describe('a neutral ligand label on a metal keeps its hydrogens in a saved file', () => {
  // A neutral ligand gives the metal a lone pair and keeps its own hydrogens: triphenylphosphine
  // C18H15P (PubChem CID 11776), ammonia H3N, trimethylphosphine C3H9P (CID 14113), carbon
  // monoxide CO, ethylamine C2H7N (CID 6341), each with Pt; 2-aminoethyl bonded at C and by its
  // N's lone pair (an N,C chelate) H2NCH2CH2–Pt, C2H6NPt (Greenwood & Earnshaw ch. 27; Crabtree,
  // ch. 2-4). The file had an ordinary bond, so a reader gave the P or N one hydrogen more or less
  // (C18H16PPt, H2NPt), and CO's file couldn't be read.
  it.each([
    ['PPh3', 15, [0], 'C18H15PPt'],
    ['NH3', 7, [0], 'H3NPt'],
    ['PMe3', 15, [0], 'C3H9PPt'],
    ['CO', 6, [0], 'COPt'],
    ['NH2CH2CH3', 7, [0], 'C2H7NPt'],
    ['NH2CH2CH2', 7, [0, 6], 'C2H6NPt'],
  ] as const)('writes %s on Pt with the formula of the drawing', (label, z, at, formula) => {
    const doc = new Doc();
    doc.edit('d', () => {
      const pt = doc.addAtom(0, 0, 78), l = doc.addAtom(20, 0, z, { label });
      for (const k of at) doc.addBond(pt.id, l.id, 1, 'solid', { endAttach: k });
    });
    expect(formulaOf(doc)).toBe(formula);
    expect(formulaOf(doc, true)).toBe(formula);
    const back = sceneToDoc(readScene('mol', toMolfile(doc, [...doc.atoms.keys()], '', { files: true }).molblock)!, doc.style).doc;
    // (opened again here: the same formula, as the label or as its atoms)
    expect(formulaOf(back)).toBe(formula);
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

  // Two flat fused hexagons, the shared bond upright: C8a at the top, C4a below it, the left ring
  // C8a–O1–C2–C3–C4–C4a, the right one C8a–C8–C7–C6–C5–C4a (screen y down).
  const P: Record<string, [number, number]> = { c8a: [0, -0.5], o1: [-0.866, -1], c2: [-1.732, -0.5], c3: [-1.732, 0.5], c4: [-0.866, 1], c4a: [0, 0.5], c8: [0.866, -1], c7: [1.732, -0.5], c6: [1.732, 0.5], c5: [0.866, 1] };
  const fused = async (o1z: number, dots: Record<string, 'dot' | 'dash'>): Promise<string> => {
    const doc = new Doc();
    const id: Record<string, number> = {};
    doc.bulk(() => {
      for (const [k, [x, y]] of Object.entries(P)) id[k] = doc.addAtom(x * L, y * L, k === 'o1' ? o1z : 6).id;
      for (const [a, b] of [['c8a', 'o1'], ['o1', 'c2'], ['c2', 'c3'], ['c3', 'c4'], ['c4', 'c4a'], ['c4a', 'c8a'], ['c8a', 'c8'], ['c8', 'c7'], ['c7', 'c6'], ['c6', 'c5'], ['c5', 'c4a']]) doc.addBond(id[a], id[b]);
      for (const [k, h] of Object.entries(dots)) doc.updateAtom(id[k], { hDot: h });
    });
    const live = new LiveStereo(doc, async (jobs: StereoJob[]) => jobs.map((j) => stereoTags(RDKit, j.molblock, j.skip)));
    await live.update();
    return `${live.atom(id.c4a)} ${live.atom(id.c8a)}`;
  };

  // Octahydro-2H-chromene (O at 1) with an H-Dot or H-Dash on the ring-fusion C4a only. By the CIP
  // rules (IUPAC 2013 P-92.1.4, exploring outward): C8a (O, C, H) first; C4 and C5 both (C, H, H),
  // then C3 and C6 both (C, H, H), then C2 (O, H, H) before C7 (C, H, H), so C4 > C5; H last. C8a
  // up, C4 lower left, C5 lower right runs anticlockwise on the page; with the H toward the reader
  // (H-Dot) that is (R), away (H-Dash) (S) (IUPAC 2006, Pure Appl. Chem. 78, 1897). C8a has no mark.
  it.each([['dot', 'R'], ['dash', 'S']] as const)('labels the ring-fusion carbon of octahydrochromene with an H-%s %s', async (h, label) => {
    expect(await fused(8, { c4a: h })).toBe(`${label} null`);
  });

  // cis- and trans-decalin: both fusion carbons are pseudoasymmetric, (4as,8as)-decahydronaphthalene
  // (cis) and (4ar,8ar) (trans), ChEBI CHEBI:38860 and CHEBI:38863
  it.each([['cis', 'dot', 's s'], ['trans', 'dash', 'r r']] as const)('labels %s-decalin drawn with an H-Dot and an H-%s as %s', async (_name, other, labels) => {
    expect(await fused(6, { c4a: 'dot', c8a: other })).toBe(labels);
  });
});
