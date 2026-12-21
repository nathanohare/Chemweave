// @vitest-environment jsdom
//
// Structure and label fixes of issue #1503: what a label stands for in every reader of it, Contract
// Label on a metal, circled rings in saved templates, and templates fused onto a single bond.
// Formulas are hand-counted from the structure each comment names; SMILES are written by hand and
// compared as the chemistry engine writes both.

import { createRequire } from 'node:module';
import { beforeAll, describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { labelGraph } from '../src/chem/labels';
import { labelTip } from '../src/chem/label-tip';
import { toMolfile } from '../src/chem/molfile';
import { selectedGroup } from '../src/chem/group-smiles';
import { labelSmiles, ligandTemplateFor } from '../src/chem/expand';
import { countElectrons } from '../src/chem/electrons';
import { fusePlacements, freePlacement, parseOwnTemplates, placeTemplate, templateById, templateFromAtoms, templatePoints, type Placement, type Template } from '../src/chem/templates';
import { moleculeSignature } from '../src/chem/template-choices';
import { dist } from '../src/geom';
import { isCircleRing } from '../src/chem/aromatic';
import { parseSettings, settingsText, DEFAULT_SETTINGS } from '../src/settings';
import { writeCdxml } from '../src/io/cdxml-write';
import { readCdxml } from '../src/io/cdxml';

/* eslint-disable-next-line @typescript-eslint/no-explicit-any */
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); });

/** A SMILES or molfile as the engine writes it, to compare two; null when it can't be read. */
const canonical = (text: string): string | null => {
  const m = RDKit.get_mol(text);
  try { return m?.is_valid() ? m.get_smiles() : null; } finally { m?.delete(); }
};
/** The whole drawing's structure, by way of its molfile. */
const structure = (doc: Doc) => canonical(toMolfile(doc, doc.atoms.keys()).molblock);

/** A phenyl ring drawn out with a label on it. */
function phenylWith(label: string, order = 1, charge = 0): Doc {
  const doc = new Doc();
  doc.edit('Draw', () => {
    const ring = Array.from({ length: 6 }, (_, i) => doc.addAtom(20 * Math.cos((i * Math.PI) / 3), 20 * Math.sin((i * Math.PI) / 3)).id);
    ring.forEach((a, i) => doc.addBond(a, ring[(i + 1) % 6], order === 1 && i % 2 === 0 ? 2 : 1));
    doc.addBond(ring[0], doc.addAtom(40, 0, 6, { label, charge }).id, order);
  });
  return doc;
}
/** The structure with the label on a phenyl, read from the drawing, from its CDXML, and as Expand Label draws it. */
function readings(label: string): (string | null)[] {
  const doc = phenylWith(label);
  const atom = [...doc.atoms.values()].find((a) => a.label === label)!;
  return [structure(doc), structure(readCdxml(writeCdxml(doc)).doc), canonical('c1ccccc1' + labelSmiles(atom, 1))];
}
/** Every reading of the label on a phenyl is this structure. */
function reads(label: string, smiles: string) {
  const want = canonical(smiles);
  expect(want, smiles).not.toBeNull();
  expect(readings(label), label).toEqual([want, want, want]);
}

describe('issue 1503: labels read as the group they name', () => {
  it('N2+ is the diazonium group, and I3- and the like count their atoms', () => {
    // benzenediazonium: C6H5–N≡N, one + in all
    // (no source needed: the constitution its formula or name writes out, drawn by hand)
    reads('N2+', 'c1ccccc1[N+]#N');
    expect(labelTip('N2+')?.formula).toBe('N2+');
    // (its + given by the charge tool, and the diazo group on a double bond, H2C=N2: no hydrogen either)
    expect(structure(phenylWith('N2', 1, 1))).toBe(canonical('c1ccccc1[N+]#N'));
    expect(labelTip('N2', [2])?.formula).toBe('N2');
    expect(labelGraph('I3-', 0)!.atoms.map((a) => a.z)).toEqual([53, 53, 53]);
    expect(labelGraph('I3-', 0)!.atoms.reduce((q, a) => q + a.charge, 0)).toBe(-1);
    // (the ions of one atom, and a metal's oxidation state, still are)
    for (const [label, z, charge] of [['O2-', 8, -2], ['S2-', 16, -2], ['Fe3+', 26, 3]] as const) {
      expect(labelGraph(label, 0)!.atoms.map((a) => [a.z, a.charge]), label).toEqual([[z, charge]]);
    }
  });

  it('allyl, C3H5, methallyl and 2-Me-allyl join by their CH2', () => {
    for (const label of ['allyl', 'C3H5', 'Allyl']) reads(label, 'c1ccccc1CC=C');
    for (const label of ['methallyl', '2-Me-allyl']) reads(label, 'c1ccccc1CC(C)=C');
    reads('Oallyl', 'c1ccccc1OCC=C');
  });

  it('allyl on a metal still counts as the η3 ligand', () => {
    // η3-allyl: LX, four electrons by the ionic count and three by the neutral one (Miessler, Fischer
    // and Tarr, Inorganic Chemistry, 5th ed., Table 13.1, as electron-count-panel.test.ts cites it)
    const doc = new Doc();
    let m = 0, l = 0;
    doc.edit('Draw', () => { m = doc.addAtom(0, 0, 46).id; l = doc.addAtom(20, 0, 6, { label: 'allyl' }).id; doc.addBond(m, l, 1); });
    expect(countElectrons(doc, m)[0].ligands).toMatchObject([{ hapto: 3, ionic: 4, neutral: 3 }]);
    // Expand Label draws it bonded through all three carbons, not as a propenyl
    const id = ligandTemplateFor(doc, doc.atoms.get(l)!);
    expect(templateById(id!)?.hapto?.[0][1]).toHaveLength(3);
  });

  it('B(pin), Bcat and B(cat) are closed boronates, as Bpin is', () => {
    const pin = 'c1ccccc1B1OC(C)(C)C(C)(C)O1', cat = 'c1ccccc1B1Oc2ccccc2O1';
    reads('Bpin', pin); reads('B(pin)', pin);
    reads('Bcat', cat); reads('B(cat)', cat);
    expect(labelTip('B(pin)')?.formula).toBe('C6H12BO2');
    expect(labelTip('Bcat')?.formula).toBe('C6H4BO2');
    // (a free acid and an open diester stay open)
    reads('B(OH)2', 'c1ccccc1B(O)O');
    reads('B(OMe)2', 'c1ccccc1B(OC)OC');
  });

  it('a phenylene, vinyl or naphthyl written as its formula is that group', () => {
    reads('C6H4Br', 'c1ccccc1c1ccc(Br)cc1');
    reads('C6H4OMe', 'c1ccccc1c1ccc(OC)cc1');
    reads('C2H3', 'c1ccccc1C=C');
    reads('C10H7', 'c1ccccc1c1cccc2ccccc12');
    expect(labelTip('C6H4Br')?.formula).toBe('C6H4Br');
    // (the chains whose written hydrogens fit are as before)
    reads('C4H9', 'c1ccccc1CCCC');
    reads('C6H13', 'c1ccccc1CCCCCC');
  });

  it('a formula whose written hydrogens fit no chain is not read, rather than filled with more', () => {
    expect(labelGraph('C4H5')).toBeNull();
    expect(labelGraph('C8H7')).toBeNull();
    expect(labelTip('C8H7')).toBeNull();
  });

  it('S(O)2Me is the sulfone, S(O)Me the sulfoxide', () => {
    reads('S(O)2Me', 'c1ccccc1S(C)(=O)=O');
    reads('S(O)2NH2', 'c1ccccc1S(N)(=O)=O');
    reads('S(O)Me', 'c1ccccc1S(C)=O');
  });

  it('PhC(O), H2NC(O) and (EtO)2P(O) join by the atom that has the =O', () => {
    reads('PhC(O)', 'c1ccccc1C(=O)c1ccccc1');
    reads('H2NC(O)', 'c1ccccc1C(N)=O');
    reads('(EtO)2P(O)', 'c1ccccc1P(=O)(OCC)OCC');
    // (the same groups written the other way round)
    reads('C(O)Ph', 'c1ccccc1C(=O)c1ccccc1');
    reads('P(O)(OEt)2', 'c1ccccc1P(=O)(OCC)OCC');
  });
});

describe('issue 1503: Contract Label with a drawn-out ligand on a metal', () => {
  /** Ph–Pd(Cl)–L, the ligand's donor drawn with these many methyls, and the ids of all but the Ph. */
  const complex = (z: number, methyls: number) => {
    const doc = new Doc();
    const ids: number[] = [];
    doc.edit('Draw', () => {
      const ph = doc.addAtom(-20, 0, 6, { label: 'Ph' }).id, pd = doc.addAtom(0, 0, 46).id, donor = doc.addAtom(20, 0, z).id;
      const cl = doc.addAtom(0, 20, 17).id;
      doc.addBond(ph, pd); doc.addBond(pd, cl); doc.addBond(pd, donor);
      ids.push(pd, cl, donor);
      for (let i = 0; i < methyls; i++) { const c = doc.addAtom(40, 20 * i - 20).id; doc.addBond(donor, c); ids.push(c); }
    });
    return { doc, ids };
  };
  it('is refused where the ligand gives its lone pair (PMe3, NMe3, SMe2)', () => {
    for (const [z, methyls] of [[15, 3], [7, 3], [16, 2]]) {
      const { doc, ids } = complex(z, methyls);
      expect(selectedGroup(doc, ids), `${z}`).toHaveProperty('error', expect.stringContaining('lone pair'));
    }
  });
  it('still contracts the metal with an amide, a methyl or the phosphine alone', () => {
    // (no source needed: the complex drawn above, written out atom by atom)
    const amide = complex(7, 2);
    expect(selectedGroup(amide.doc, amide.ids)).toMatchObject({ smiles: '[Pd](Cl)N(C)C' });
    const methyl = complex(6, 0);
    expect(selectedGroup(methyl.doc, methyl.ids)).toMatchObject({ smiles: '[Pd](Cl)C' });
    const phosphine = complex(15, 3);
    expect(selectedGroup(phosphine.doc, phosphine.ids.slice(2))).toMatchObject({ smiles: 'P(C)(C)C' });
  });
});

describe('issue 1503: Save as Template keeps how aromatic rings are drawn', () => {
  /** Toluene with its ring circled, or with aromatic bonds drawn as single lines. */
  const toluene = (look: { circle?: boolean; plain?: boolean }) => {
    const doc = new Doc();
    const L = doc.style.bondLength;
    doc.edit('Draw', () => {
      const ring = Array.from({ length: 6 }, (_, i) => doc.addAtom(L * Math.cos((i * Math.PI) / 3), L * Math.sin((i * Math.PI) / 3)).id);
      ring.forEach((a, i) => doc.addBond(a, ring[(i + 1) % 6], 1.5, 'solid', look));
      doc.addBond(ring[0], doc.addAtom(2 * L, 0).id);
    });
    return doc;
  };
  const kept = (t: Template): Template => parseSettings(settingsText({ ...DEFAULT_SETTINGS, templates: [t] })).templates[0];
  const placed = (t: Template) => { const doc = new Doc(); let ids: number[] = []; doc.edit('Place', () => { ids = placeTemplate(doc, t, freePlacement({ x: 0, y: 0 }, doc.style.bondLength)); }); return { doc, ids }; };

  it('the circle, through the settings file and back into a drawing', () => {
    const doc = toluene({ circle: true });
    const t = templateFromAtoms(doc, doc.atoms.keys(), 'Toluene', 'own-1')!;
    expect(t.circle).toHaveLength(1);
    expect(kept(t).circle).toEqual(t.circle);
    const back = placed(kept(t));
    expect(isCircleRing(back.doc, back.ids.slice(0, 6))).toBe(true);
  });
  it('no circle for a ring only partly in the template', () => {
    const doc = toluene({ circle: true });
    expect(templateFromAtoms(doc, [...doc.atoms.keys()].slice(1), 'Part', 'own-2')!.circle).toBeUndefined();
  });
  it('aromatic bonds drawn as one line', () => {
    const doc = toluene({ plain: true });
    const back = placed(kept(templateFromAtoms(doc, doc.atoms.keys(), 'Toluene', 'own-3')!));
    expect([...back.doc.bonds.values()].filter((b) => b.order === 1.5).map((b) => !!b.plain)).toEqual(Array(6).fill(true));
  });
  it('a circle that is no ring of the template is left out of a settings file edited by hand', () => {
    const t = templateFromAtoms(toluene({ circle: true }), [1, 2, 3, 4, 5, 6, 7], 'Toluene', 'own-4')!;
    for (const circle of [[[0, 1]], [[0, 1, 2]], [[0, 1, 2, 3, 4, 9]], [[0, 0, 1, 2, 3, 4]], 'ring', [null]]) {
      expect(parseOwnTemplates([{ ...t, circle }])[0].circle, JSON.stringify(circle)).toBeUndefined();
    }
    expect(parseOwnTemplates([{ ...t, plain: ['x', 99, 6] }])[0].plain).toBeUndefined();
  });
});

describe('issue 1503: a template fused onto a single bond keeps its double bonds', () => {
  /** Cyclohexane (its first bond double when `order` is 2, with a methyl on each of that bond's atoms when `methyls`) and the ways of fusing the template there, the new ring outside. */
  const onRing = (id: string, order = 1, methyls = false, display: 'solid' | 'bold' = 'solid') => {
    const doc = new Doc();
    const L = doc.style.bondLength, t = templateById(id)!;
    let ends: number[] = [];
    doc.edit('Draw', () => {
      const ring = Array.from({ length: 6 }, (_, i) => doc.addAtom(L * Math.cos((i * Math.PI) / 3), L * Math.sin((i * Math.PI) / 3)).id);
      ring.forEach((a, i) => doc.addBond(a, ring[(i + 1) % 6], i ? 1 : order, i ? 'solid' : display));
      ends = [ring[0], ring[1]];
      // (inside the ring, out of the way of the template)
      if (methyls) for (const e of ends) { const a = doc.atoms.get(e)!; doc.addBond(e, doc.addAtom(a.x * 0.3, a.y * 0.3).id); }
    });
    const [p, q] = ends.map((e) => doc.atoms.get(e)!);
    const far = (pl: Placement) => { const m = templatePoints(t, pl).reduce((s, v) => ({ x: s.x + v.x, y: s.y + v.y }), { x: 0, y: 0 }); return Math.hypot(m.x, m.y); };
    const pl = fusePlacements(t, p, q).sort((x, y) => far(y) - far(x))[0];
    const near = (i: number) => (dist(templatePoints(t, pl)[i], p) < dist(templatePoints(t, pl)[i], q) ? p.id : q.id);
    const existing = new Map(t.fuse!.map((i) => [i, near(i)]));
    const signature = moleculeSignature(doc, t, { pl, existing });
    doc.edit('Fuse', () => placeTemplate(doc, t, pl, { existing }));
    return { doc, signature };
  };

  it('pyrrole, furan and thiophene give the tetrahydro bicycle, not a dihydropyrrole', () => {
    // 4,5,6,7-tetrahydro-1H-indole, -1-benzofuran, -1-benzothiophene and -1H-benzimidazole: the
    // template's C2=C3 (imidazole's C4=C5) is the ring fusion
    for (const [id, smiles] of [['pyrrole', 'C1CCc2[nH]ccc2C1'], ['furan', 'C1CCc2occc2C1'], ['thiophene', 'C1CCc2sccc2C1'], ['imidazole', 'C1CCc2[nH]cnc2C1']]) expect(structure(onRing(id).doc), id).toBe(canonical(smiles));
  });
  it('pyrimidine moves its double bonds and leaves the drawn bond as it was', () => {
    // 5,6,7,8-tetrahydroquinazoline (no source needed: the constitution its formula or name writes out, drawn by hand)
    const { doc } = onRing('pyrimidine');
    expect(structure(doc)).toBe(canonical('C1CCc2ncncc2C1'));
    expect([...doc.bonds.values()][0].order).toBe(1);
  });
  it('the drawn bond stays single where its atoms have no room, or it is drawn bold', () => {
    for (const { doc } of [onRing('pyrrole', 1, true), onRing('pyrrole', 1, false, 'bold')]) expect([...doc.bonds.values()][0].order).toBe(1);
    expect(structure(onRing('pyrrole', 1, true).doc)).not.toBeNull();
  });
  it('is undone in one step', () => {
    const { doc } = onRing('pyrrole');
    doc.undo();
    expect(doc.atoms.size).toBe(6);
    expect([...doc.bonds.values()].every((b) => b.order === 1)).toBe(true);
  });
  it('Tab compares the molecule as it is really drawn: onto a single or a double bond, one product', () => {
    expect(onRing('pyrrole').signature).toBe(onRing('pyrrole', 2).signature);
  });
});
