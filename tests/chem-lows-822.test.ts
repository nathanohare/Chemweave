// @vitest-environment jsdom
//
// Structure chemistry fixes, low-severity batch: electron counting of metal labels, variable
// attachments and bare O labels; stereo with labels; isotopes in labels, the elemental analysis and
// HRMS; Circle Aromatic Rings; axial CIP Rule 2.

import { beforeAll, describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { countElectrons } from '../src/chem/electrons';
import { mayHaveStereo, mirrorRule, possibleStereocentres } from '../src/chem/stereo';
import { toMolfile } from '../src/chem/molfile';
import { GROUP_TAG, readCdxml } from '../src/io/cdxml';
import { circleRings } from '../src/chem/aromatic';
import { analysisPercents, analysisRuns } from '../src/ui/analysis-panel';
import type { FragmentResult } from '../src/worker/chem-worker';
import { infoFromCounts, ionMz, labeledFormula, molFacts, parseFormula } from '../src/si/chem';
import { createRequire } from 'node:module';
import { addNicknames, labelSpec, layoutLabel, removeNickname, styleLabel } from '../src/chem/labels';

describe('electron counting', () => {
  // The counts follow Green's covalent bond classification (J. Organomet. Chem. 1995, 500, 127):
  // electrons = m + 2L + X − q and oxidation state = X + q, with m the metal's group number. A methyl,
  // an acetate (κ¹), an ethyl and a hydroxide are each one X ligand, NH₃ one L (Crabtree, The
  // Organometallic Chemistry of the Transition Metals, 6th ed., 2014, Table 2.4 and section 3.1).
  const lone = (label: string, z = 46) => {
    const doc = new Doc();
    const id = doc.edit('p', () => doc.addAtom(0, 0, z, { label }).id);
    return countElectrons(doc, id)[0];
  };

  it('a metal label with an unbracketed group (PdCH3, PdOAc, PdC2H5) counts the group as one ligand', () => {
    // Pd is group 10: one X gives Pd(I) and 10 + 1 = 11 electrons
    for (const label of ['PdCH3', 'PdOAc', 'PdC2H5']) {
      const c = lone(label);
      expect([label, c.x, c.l, c.oxidation, c.electrons]).toEqual([label, 1, 0, 1, 11]);
    }
    // PdCH3Cl: two X, Pd(II), 12 electrons; NH3 in PtCl2NH3 is not split into N and three H (L, not 4X)
    expect([lone('PdCH3Cl').oxidation, lone('PdCH3Cl').electrons]).toEqual([2, 12]);
    // Pt (group 10) with 2 Cl (X) and one NH3 (L): Pt(II), 10 + 2 + 2 = 14
    const pt = lone('PtCl2NH3', 78);
    expect([pt.x, pt.l, pt.oxidation, pt.electrons]).toEqual([2, 1, 2, 14]);
  });

  it('a variable attachment to a metal is a σ-aryl, X, not an η⁶-arene', () => {
    // PhPdCl drawn with the phenyl on a variable attachment: aryl X + Cl X, Pd(II), 10 + 2 = 12
    const doc = new Doc();
    const pd = doc.edit('m', () => {
      const ids = Array.from({ length: 6 }, (_, k) => doc.addAtom(40 + 14 * Math.cos((k * Math.PI) / 3), 14 * Math.sin((k * Math.PI) / 3)).id);
      ids.forEach((id, k) => doc.addBond(id, ids[(k + 1) % 6], k % 2 ? 1 : 2));
      const p = doc.addAtom(40, 0, 0, { multi: ids.slice(), variable: true, ringOf: ids.slice() });
      const m = doc.addAtom(0, 0, 46);
      doc.addBond(m.id, p.id, 1);
      const cl = doc.addAtom(-20, 0, 17);
      doc.addBond(m.id, cl.id, 1);
      return m.id;
    });
    const c = countElectrons(doc, pd)[0];
    expect([c.l, c.x, c.oxidation, c.electrons]).toEqual([0, 2, 2, 12]);
    expect(c.ligands.some((r) => r.hapto)).toBe(false);
  });

  it('a bare O typed as a text label on a single bond is an oxide, X2', () => {
    // TiOCl2 with the oxo drawn Ti–O and labelled O: oxo X2 (Green 1995) + 2 Cl X: Ti(IV), 4 + 4 = 8
    for (const z of [8, 6]) {
      const doc = new Doc();
      const ti = doc.edit('m', () => {
        const m = doc.addAtom(0, 0, 22);
        const o = doc.addAtom(20, 0, z, { label: 'O' });
        doc.addBond(m.id, o.id, 1);
        for (let k = 0; k < 2; k++) { const cl = doc.addAtom(-20, k * 20, 17); doc.addBond(m.id, cl.id, 1); }
        return m.id;
      });
      const c = countElectrons(doc, ti)[0];
      expect([c.x, c.oxidation, c.electrons]).toEqual([4, 4, 8]);
    }
    // an OH label stays a hydroxide, X: Ti(III), 7
    const doc = new Doc();
    const ti = doc.edit('m', () => {
      const m = doc.addAtom(0, 0, 22);
      const o = doc.addAtom(20, 0, 8, { label: 'OH' });
      doc.addBond(m.id, o.id, 1);
      for (let k = 0; k < 2; k++) { const cl = doc.addAtom(-20, k * 20, 17); doc.addBond(m.id, cl.id, 1); }
      return m.id;
    });
    expect(countElectrons(doc, ti)[0].oxidation).toBe(3);
    // a one-atom abbreviation is not a bare atom: Me (methyl) and Ac (acetyl) stay one X each, Ti(IV)
    const doc2 = new Doc();
    const ti2 = doc2.edit('m', () => {
      const m = doc2.addAtom(0, 0, 22);
      for (const [k, label] of ['Me', 'Ac', 'Cl', 'Cl'].entries()) doc2.addBond(m.id, doc2.addAtom(20 * Math.cos(k * 1.5), 20 * Math.sin(k * 1.5), 6, { label }).id, 1);
      return m.id;
    });
    expect([countElectrons(doc2, ti2)[0].x, countElectrons(doc2, ti2)[0].oxidation]).toEqual([4, 4]);
  });
});

describe('stereo with labels', () => {
  it('a wedge on a 1½ bond in no ring gets a live R/S label, as the molfile writer reads it', () => {
    // butan-2-ol (PubChem CID 6568) with the C2–O bond a wedge but kept as a 1½ bond from an old file
    const doc = new Doc();
    const wedge = doc.edit('m', () => {
      const c1 = doc.addAtom(0, 0), c2 = doc.addAtom(14, 8), c3 = doc.addAtom(28, 0), c4 = doc.addAtom(42, 8), o = doc.addAtom(14, 24, 8);
      doc.addBond(c1.id, c2.id, 1); doc.addBond(c2.id, c3.id, 1); doc.addBond(c3.id, c4.id, 1);
      return doc.addBond(c2.id, o.id, 1.5, 'wedge').id;
    });
    // the writer reads it as a single wedge bond (V2000 stereo 1)
    const line = toMolfile(doc, doc.atoms.keys(), '', { stereo: true }).molblock.split('\n').find((l) => /^\s*\d+\s+\d+\s+1\s+1\b/.test(l));
    expect(line).toBeTruthy();
    expect(doc.bonds.get(wedge)!.order).toBe(1.5);
    expect(mayHaveStereo(doc, doc.atoms.keys())).toBe(true);
  });

  it('a file\'s abbreviation whose group has stereo marks gets a note that they are not kept', () => {
    // (R)- and (S)-1-hydroxyethyl groups, *[C@H](C)O and *[C@@H](C)O: textbook enantiomers
    const open = (smiles: string) => {
      const tag = JSON.stringify({ label: 'ExampleGroup', smiles }).replace(/"/g, '&quot;');
      return readCdxml(`<CDXML><page id="1"><fragment id="10"><n id="12" p="24 10" NodeType="Fragment"><objecttag TagType="String" Name="${GROUP_TAG}" Value="${tag}"/><t><s font="3" size="10" face="96">ExampleGroup</s></t></n></fragment></page></CDXML>`).stats.notes ?? [];
    };
    try {
      expect(open('*[C@H](C)O').some((n) => n.includes('ExampleGroup') && n.includes('stereochemistry'))).toBe(true);
      removeNickname('ExampleGroup');
      expect(open('*C(C)O').some((n) => n.includes('stereochemistry'))).toBe(false);
    } finally { removeNickname('ExampleGroup'); }
  });

  it('Flip keeping configuration turns over a bold ring bond at a stereocentre labelled CH', () => {
    // 2-methylcyclohexanol with C2 typed as "CH": C2 holds H, CH3, C1(OH) and C3, four different
    // groups, so it is a stereocentre (IUPAC Gold Book, "chirality centre") whether labelled or not
    const doc = new Doc();
    const { r, bs } = doc.edit('m', () => {
      const r = Array.from({ length: 6 }, (_, k) => doc.addAtom(14 * Math.cos((k * Math.PI) / 3), 14 * Math.sin((k * Math.PI) / 3), 6, k === 0 ? { label: 'CH' } : {}).id);
      const bs = r.map((id, k) => doc.addBond(id, r[(k + 1) % 6], 1).id);
      doc.bonds.get(bs[5])!.display = 'bold';
      doc.addBond(r[0], doc.addAtom(30, 0).id, 1);
      doc.addBond(r[1], doc.addAtom(20, 20, 8).id, 1);
      return { r, bs };
    });
    expect(possibleStereocentres(doc, doc.atoms.keys()).has(r[0])).toBe(true);
    // kept bold, the mirror image would invert C2: it must be turned over
    expect(mirrorRule(doc)(doc.bonds.get(bs[5])!)).toBe('hash');
  });
});

describe('labels', () => {
  it('a mass number on an atom with a typed label (13C as CH2) is drawn before its symbol', () => {
    // ¹³CH₂ (IUPAC Red Book, 2005, IR-3.3.1: the mass number as a left superscript)
    const lay = (z: number, label: string) => layoutLabel(labelSpec(z, label, 0, 13, 2, 2)!, [{ x: 1, y: 0 }, { x: -1, y: 0 }], 10, (t, s) => t.length * s * 0.6).runs.map((r) => r.text);
    expect(lay(6, 'CH2')).toContain('13');
    // not before another element's label (OMe on a carbon), as the molfile writer doesn't put it there
    expect(lay(6, 'OMe')).not.toContain('13');
  });

  it('a custom abbreviation keeps its spelling when the restyled one joins by another atom', () => {
    // "iPrO" defined as 2-hydroxypropan-2-yl, joined by its carbon (C(C)(C)O); "i-PrO" reads as
    // isopropoxy, joined by its O: the same atoms, another group
    addNicknames({ iPrO: 'C(C)(C)O' });
    try { expect(styleLabel('iPrO', undefined, 'dash').label).toBe('iPrO'); } finally { removeNickname('iPrO'); }
    // defined as isopropoxy itself (OC(C)C), the dash may be added
    addNicknames({ iPrO: 'OC(C)C' });
    try { expect(styleLabel('iPrO', undefined, 'dash').label).toBe('i-PrO'); } finally { removeNickname('iPrO'); }
  });
});

describe('Circle Aromatic Rings', () => {
  // Hückel's rule (IUPAC Gold Book, "Hückel (4n + 2) rule"): a planar ring of p orbitals with 4n + 2
  // π electrons is aromatic. Tropylium (C₇H₇⁺) has six over seven p orbitals; in a 1,1-dimethyl-
  // azepinium the N⁺ has four σ bonds and no p orbital, so the ring has no closed π system.
  const sevenRing = (z: number, extra: number) => {
    const doc = new Doc();
    doc.edit('r', () => {
      const r = Array.from({ length: 7 }, (_, k) => doc.addAtom(20 * Math.cos((2 * Math.PI * k) / 7), 20 * Math.sin((2 * Math.PI * k) / 7), k === 0 ? z : 6, k === 0 ? { charge: 1 } : {}).id);
      r.forEach((id, k) => doc.addBond(id, r[(k + 1) % 7], k >= 1 && k <= 6 && k % 2 === 1 ? 2 : 1));
      for (let e = 0; e < extra; e++) doc.addBond(r[0], doc.addAtom(40, e * 15 - 7).id, 1);
    });
    return doc;
  };
  it('circles tropylium but not a ring held by a quaternary N+', () => {
    const tropylium = sevenRing(6, 0);
    expect(tropylium.edit('c', () => circleRings(tropylium, []))).toBe(1);
    const azepinium = sevenRing(7, 2);
    expect(azepinium.edit('c', () => circleRings(azepinium, []))).toBe(0);
  });
});

describe('isotope labels in the Analysis panel', () => {
  // acetic acid-1-¹³C, C[13C](=O)O: C2H4O2 with one carbon ¹³C. Standard atomic weights (IUPAC CIAAW
  // conventional values, Pure Appl. Chem. 2022, 94, 573): C 12.011, H 1.008, O 15.999; the ¹³C atomic
  // mass 13.00335483507 u (AME2020, Chinese Physics C 2021, 45, 030003, as NIST lists it).
  const r = {
    smiles: 'C[13C](=O)O', formula: 'C2H4O2', charge: 0, exact: 61.0245, mw: 61.04, labeled: true,
    props: { counts: { C: 2, H: 4, O: 2 }, weights: { C: 12.011, H: 1.008, O: 15.999 } },
  } as unknown as FragmentResult;
  it('elemental analysis weighs a 13C label at its own mass', () => {
    const c = 12.011 + 13.00335483507, h = 4 * 1.008, o = 2 * 15.999, total = c + h + o;
    const ea = analysisPercents(r)!;
    expect(ea.find((x) => x.el === 'C')!.pct).toBeCloseTo((100 * c) / total, 6);
    expect(ea.find((x) => x.el === 'H')!.pct).toBeCloseTo((100 * h) / total, 6);
  });
  it('the Calcd-for formulas of the elemental analysis and HRMS show the label', () => {
    // nuclide symbols with the mass number raised before the symbol (IUPAC Red Book, 2005, IR-3.3.1)
    const text = (runs: { text: string }[] | null) => runs!.map((x) => x.text).join('');
    expect(text(analysisRuns('ea', r, ''))).toContain('Anal. Calcd for C¹³CH4O2:');
    // [M+H]⁺ adds one H: C¹³CH5O2
    expect(text(analysisRuns('hrms', r, '[M+H]+'))).toContain('Calcd for C¹³CH5O2 ');
  });
});

describe('SI HRMS ions', () => {
  // OD⁻ from heavy water: m(²H) 2.01410177812 u and m(¹⁶O) 15.99491461957 u (AME2020, Chinese Physics C
  // 2021, 45, 030003, as NIST lists them) and one electron, 0.000548579909 u (CODATA 2018)
  const od = 2.01410177812 + 15.99491461957 + 0.000548579909;
  it('D and [2H] are the same atom in the structure and the adduct', () => {
    expect(ionMz(infoFromCounts(labeledFormula('[2H]2O')), '[M-D]-').mz).toBeCloseTo(od, 6);
    expect(ionMz(infoFromCounts(parseFormula('D2O')), '[M-²H]-').mz).toBeCloseTo(od, 6);
  });
  it('the ion does not depend on the order the adduct is written in', () => {
    // methane, CH4, can't lose two carbons whichever order the parts are written in
    const methane = infoFromCounts(parseFormula('CH4'));
    expect(() => ionMz(methane, '[M+¹³C-C2+H]+')).toThrow(/removes atoms/);
    expect(() => ionMz(methane, '[M-C2+¹³C+H]+')).toThrow(/removes atoms/);
  });
});

describe('SI 13C signal count', () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let RDKit: any;
  beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); });
  it('leaves out a carbon labeled 12C, which has no 13C to give a signal', () => {
    // ethanol has two carbon signals; ¹²C has nuclear spin 0 and no NMR signal, ¹³C spin 1/2
    // (Harris et al., NMR nomenclature, Pure Appl. Chem. 2001, 73, 1795, Table 1 lists ¹³C, not ¹²C)
    expect(molFacts(RDKit, RDKit.get_mol('CCO').get_molblock())!.uniqueCarbons).toBe(2);
    expect(molFacts(RDKit, RDKit.get_mol('[12CH3]CO').get_molblock())!.uniqueCarbons).toBe(1);
    expect(molFacts(RDKit, RDKit.get_mol('[13CH3]CO').get_molblock())!.uniqueCarbons).toBe(2);
  });
});
