// @vitest-environment jsdom
//
// Structure chemistry fixes, low-severity batch: electron counting of metal labels, variable
// attachments and bare O labels; stereo with labels; isotopes in labels, the elemental analysis and
// HRMS; Circle Aromatic Rings; axial CIP Rule 2.

import { beforeAll, describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { countElectrons } from '../src/chem/electrons';
import { mayHaveStereo, mirrorRule, possibleStereocentres, stereoAnchor } from '../src/chem/stereo';
import { toMolfile } from '../src/chem/molfile';
import { GROUP_TAG, readCdxml } from '../src/io/cdxml';
import { circleRings } from '../src/chem/aromatic';
import { analysisPercents, analysisRuns } from '../src/ui/analysis-panel';
import type { FragmentResult } from '../src/worker/chem-worker';
import { infoFromCounts, ionMz, labeledFormula, molFacts, parseFormula } from '../src/si/chem';
import { createRequire } from 'node:module';
import { formulaCounts, ionCounts } from '../src/chem/analysis';
import { parseAdduct } from '../src/chem/hrms';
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

  it('a group after a metal is read whole: an alkoxide, amide, silyl, alkyl, water, borohydride or nitrate is one ligand', () => {
    // Green 1995 and Crabtree, section 3.1 / Table 2.4: OMe, OPh, SMe, SPh, OtBu (alkoxide, thiolate),
    // NMe2 (amide), SiMe3 (silyl), CH2CH3, CH2Ph, CD3, OD, CHCl2, κ¹-NO3 and κ¹-BH4 are one X each;
    // water is L. Pd (group 10) with one X: Pd(I), 11 electrons; Cu (group 11) with one X: Cu(I), 12.
    for (const label of ['PdOMe', 'PdOCH3', 'PdOPh', 'PdSMe', 'PdSPh', 'PdNMe2', 'PdSiMe3', 'PdCH2CH3', 'PdCH2Ph', 'PdCD3', 'PdOD', 'PdCHCl2', 'PdNO3', 'PdBH4']) {
      const c = lone(label);
      expect([label, c.x, c.l, c.oxidation, c.electrons]).toEqual([label, 1, 0, 1, 11]);
    }
    const cu = lone('CuOtBu', 29);
    expect([cu.x, cu.oxidation, cu.electrons]).toEqual([1, 1, 12]);
    // water, written either way round: L, Pd(0), 10 + 2 = 12
    for (const label of ['PdH2O', 'PdOH2']) {
      const c = lone(label);
      expect([label, c.x, c.l, c.oxidation, c.electrons]).toEqual([label, 0, 1, 0, 12]);
    }
    // a methylidene CH2 is X2, a methylidyne CH X3 (Green 1995): Pd(II) and Pd(III)
    expect(lone('PdCH2').oxidation).toBe(2);
    expect(lone('PdCH').oxidation).toBe(3);
    // methyltrioxorhenium, CH3ReO3, a Re(VII) compound (Herrmann, Fischer and Marz, Angew. Chem. Int.
    // Ed. Engl. 1991, 30, 1638): three oxo X2 and a methyl X, 7 + 7 = 14 electrons
    const mto = lone('ReO3Me', 75);
    expect([mto.x, mto.oxidation, mto.electrons]).toEqual([7, 7, 14]);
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

  // a ring of n atoms on a variable attachment to a metal at the origin, with a Cl on the metal
  const variableRing = (orders: number[], opts: { dative?: boolean; charged?: number } = {}) => {
    const doc = new Doc();
    const m = doc.edit('m', () => {
      const n = orders.length;
      const ids = Array.from({ length: n }, (_, k) => doc.addAtom(40 + 14 * Math.cos((2 * Math.PI * k) / n), 14 * Math.sin((2 * Math.PI * k) / n), 6, k === opts.charged ? { charge: -1 } : {}).id);
      ids.forEach((id, k) => doc.addBond(id, ids[(k + 1) % n], orders[k]));
      const p = doc.addAtom(40, 0, 0, { multi: ids.slice(), variable: true, ringOf: ids.slice() });
      const pd = doc.addAtom(0, 0, 46);
      if (opts.dative) doc.addBond(p.id, pd.id, 1, 'dative'); else doc.addBond(pd.id, p.id, 1);
      doc.addBond(pd.id, doc.addAtom(-20, 0, 17).id, 1);
      return pd.id;
    });
    return countElectrons(doc, m)[0];
  };

  it('a variable attachment by a dative bond gives a lone pair, L', () => {
    // a dative bond is a two-electron donor bond (Green 1995: L): Pd with L and Cl (X), Pd(I), 10 + 2 + 1 = 13
    const c = variableRing([2, 1, 2, 1, 2, 1], { dative: true });
    expect([c.l, c.x, c.oxidation, c.electrons]).toEqual([1, 1, 1, 13]);
  });

  it('a variable attachment to a ring that is not aromatic is named an alkenyl or alkyl, not an aryl', () => {
    // cyclohexenyl (one C=C) and cyclohexyl are not aromatic (Hückel's rule, IUPAC Gold Book)
    expect(variableRing([2, 1, 1, 1, 1, 1]).ligands.map((r) => r.name)).toContain('σ-alkenyl');
    expect(variableRing([1, 1, 1, 1, 1, 1]).ligands.map((r) => r.name)).toContain('σ-alkyl');
    expect(variableRing([2, 1, 2, 1, 2, 1]).ligands.map((r) => r.name)).toContain('σ-aryl');
  });

  it('the charge of a ring on a variable attachment is on the ligand bonded to the metal, not away from it', () => {
    // a cyclopentadienide ring (C5H5⁻) bonded to the metal: its charge is the ligand's own
    const c = variableRing([2, 1, 2, 1, 1], { charged: 4 });
    expect(c.notes.some((n) => n.includes('away from the metal'))).toBe(false);
    expect(c.metalCharge).toBe(-1);
  });

  it('a bare O typed as a text label on a single bond is an oxide, X2', () => {
    // TiOCl2 with the oxo drawn Ti–O and labeled O: oxo X2 (Green 1995) + 2 Cl X: Ti(IV), 4 + 4 = 8
    for (const z of [8]) {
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

describe('bare element labels on a metal, as the molfile writer writes them', () => {
  // A nitride N³⁻ is X3 and an oxide O²⁻ X2 (Green 1995; IUPAC 2016 oxidation state, Karen et al.,
  // Pure Appl. Chem. 2016, 88, 831); an OH is X1. The writer writes a bare label with no hydrogens
  // (a fixed valence) only on an atom of that element; a label O on an atom of another element is
  // written as a group whose hydrogens the valence rule gives, OH.
  const one = (z: number, label: string) => {
    const doc = new Doc();
    const mn = doc.edit('m', () => {
      const m = doc.addAtom(0, 0, 25);
      doc.addBond(m.id, doc.addAtom(20, 0, z, { label }).id, 1);
      return m.id;
    });
    const atomLine = toMolfile(doc, doc.atoms.keys(), '', {}).molblock.split('\n')[5];
    return { c: countElectrons(doc, mn)[0], valence: Number(atomLine.slice(48, 51)) };
  };
  it('an N label on a nitrogen is a nitride, written with no hydrogens', () => {
    // Mn (group 7) with N³⁻: Mn(III)
    const { c, valence } = one(7, 'N');
    expect([c.x, c.oxidation]).toEqual([3, 3]);
    expect(valence).toBe(1);
  });
  it('an O label on an atom of another element is read as the writer writes it, an OH', () => {
    const { c, valence } = one(6, 'O');
    expect(valence).toBe(0);
    expect([c.x, c.oxidation]).toEqual([1, 1]);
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

  it('a ChemDraw abbreviation (a Nickname node) whose inner group has a wedge gets the same note', () => {
    // hand-written CDXML: a methyl bonded to an abbreviation whose inner fragment is a
    // 1-hydroxyethyl with its C–O bond a wedge (CDX SDK, Bond_Display WedgeBegin), or plain
    const open = (display: string) => readCdxml(`<CDXML><page id="1"><fragment id="10"><n id="11" p="10 10"/><n id="12" p="24 10" NodeType="Nickname"><fragment id="20"><n id="21" p="24 10" NodeType="ExternalConnectionPoint"/><n id="22" p="34 10"/><n id="23" p="34 20" Element="8"/><n id="24" p="44 5"/><b id="30" B="21" E="22"/><b id="31" B="22" E="23"${display}/><b id="32" B="22" E="24"/></fragment><t><s font="3" size="10" face="96">ExampleNick</s></t></n><b id="40" B="11" E="12"/></fragment></page></CDXML>`).stats.notes ?? [];
    expect(open(' Display="WedgeBegin"').some((n) => n.includes('ExampleNick') && n.includes('stereochemistry'))).toBe(true);
    expect(open('').some((n) => n.includes('stereochemistry'))).toBe(false);
  });

  it('Flip, Keeping Configuration turns over a bold ring bond at a stereocenter labeled CH', () => {
    // 2-methylcyclohexanol with C2 typed as "CH": C2 holds H, CH3, C1(OH) and C3, four different
    // groups, so it is a stereocenter (IUPAC Gold Book, "chirality centre") whether labeled or not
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

  it('a wedge on a 1½ bond describes its atom, so Flip, Keeping Configuration turns it over', () => {
    // butan-2-ol (PubChem CID 6568) with the C2–O wedge kept as a 1½ bond, as in the test above
    const doc = new Doc();
    const { c2, wedge } = doc.edit('m', () => {
      const c1 = doc.addAtom(0, 0), c2 = doc.addAtom(14, 8), c3 = doc.addAtom(28, 0), c4 = doc.addAtom(42, 8), o = doc.addAtom(14, 24, 8);
      doc.addBond(c1.id, c2.id, 1); doc.addBond(c2.id, c3.id, 1); doc.addBond(c3.id, c4.id, 1);
      return { c2: c2.id, wedge: doc.addBond(c2.id, o.id, 1.5, 'wedge') };
    });
    expect(stereoAnchor(doc, wedge)).toBe(c2);
    expect(mirrorRule(doc)(wedge)).toBe('hashWedge');
  });

  it('a D label is ²H, not H, when the groups of a stereocenter are told apart', () => {
    // ethan-1-ol-1-d, CH3CHDOH: C1 holds H, D, OH and CH3, four different groups, so it is a
    // stereocenter (IUPAC 2013 recommendations, P-93.1.3: isotopes make stereoisomers; Gold Book,
    // "chirality centre")
    const build = (labels: (string | null)[]) => {
      const doc = new Doc();
      const c1 = doc.edit('m', () => {
        const c = doc.addAtom(0, 0, 6, labels[0] ? { label: labels[0] } : {});
        doc.addBond(c.id, doc.addAtom(14, 0).id, 1);
        doc.addBond(c.id, doc.addAtom(-14, 0, 8).id, 1);
        for (const [k, l] of labels.slice(1).entries()) doc.addBond(c.id, doc.addAtom(0, k ? 14 : -14, 1, l ? { label: l } : {}).id, 1);
        return c.id;
      });
      return possibleStereocentres(doc, doc.atoms.keys()).has(c1);
    };
    // H and D drawn as atoms, the D typed as a label
    expect(build([null, null, 'D'])).toBe(true);
    // the C typed CHD, or typed CD with an H drawn
    expect(build(['CHD'])).toBe(true);
    expect(build(['CD', null])).toBe(true);
    // two D (ethan-1-ol-1,1-d2) are alike: no stereocenter
    expect(build(['CD', 'D'])).toBe(false);
  });
});

describe('labels', () => {
  it('a mass number on an atom with a typed label (13C as CH2) is drawn before its symbol', () => {
    // ¹³CH₂ (IUPAC Red Book, 2005, IR-3.2: the mass number as the left upper index)
    const lay = (z: number, label: string) => layoutLabel(labelSpec(z, label, 0, 13, 2, 2)!, [{ x: 1, y: 0 }, { x: -1, y: 0 }], 10, (t, s) => t.length * s * 0.6).runs.map((r) => r.text);
    expect(lay(6, 'CH2')).toContain('13');
    // not before another element's label (OMe on a carbon), as the molfile writer doesn't put it there
    expect(lay(6, 'OMe')).not.toContain('13');
  });

  it('a mass number goes just before the symbol of the atom that joins the label, wherever it is typed', () => {
    // H₂¹³C, Me¹⁸O, N¹³C, BocH¹⁵N, MeO₂¹³C: the mass number as the left upper index of the nuclide's
    // own symbol (IUPAC Red Book, 2005, IR-3.2)
    const order = (z: number, label: string, iso: number) => [...layoutLabel(labelSpec(z, label, 0, iso, 1, 1)!, [{ x: -1, y: 0 }], 10, (t, s) => t.length * s * 0.6).runs]
      .sort((a, b) => a.dx - b.dx).map((r) => r.text);
    const before = (z: number, label: string, iso: number, sym: string) => { const o = order(z, label, iso); return o[o.indexOf(String(iso)) + 1] === sym; };
    expect(before(6, 'H2C', 13, 'C')).toBe(true);
    expect(before(6, 'HC', 13, 'C')).toBe(true);
    expect(before(7, 'HN', 15, 'N')).toBe(true);
    expect(before(8, 'HO', 18, 'O')).toBe(true);
    expect(before(8, 'MeO', 18, 'O')).toBe(true);
    expect(before(7, 'BocHN', 15, 'N')).toBe(true);
    expect(before(6, 'NC', 13, 'C')).toBe(true);
    expect(before(6, 'MeO2C', 13, 'C')).toBe(true);
    // a label with no symbol for the atom's element has it before the whole label: ¹³Me
    expect(order(6, 'Me', 13)).toEqual(['13', 'Me']);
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
    // nuclide symbols with the mass number raised before the symbol (IUPAC Red Book, 2005, IR-3.2, the left upper index)
    const text = (runs: { text: string }[] | null) => runs!.map((x) => x.text).join('');
    expect(text(analysisRuns('ea', r, ''))).toContain('Anal. Calcd for C¹³CH4O2:');
    // [M+H]⁺ adds one H: C¹³CH5O2
    expect(text(analysisRuns('hrms', r, '[M+H]+'))).toContain('Calcd for C¹³CH5O2 ');
  });
});

describe('radionuclide and deuterium labels in the elemental analysis', () => {
  // Masses from AME2020 (Chinese Physics C 2021, 45, 030003, as NIST's "Atomic Weights and Isotopic
  // Compositions" lists them): ¹⁴C 14.0032419884 u, ¹¹C 11.0114336 u, ²H 2.01410177812 u; standard
  // atomic weights (CIAAW conventional values, Pure Appl. Chem. 2022, 94, 573): C 12.011, H 1.008,
  // O 15.999. Acetic acid is C2H4O2 (PubChem CID 176).
  const acetic = (smiles: string) => ({
    smiles, formula: 'C2H4O2', charge: 0, exact: 60, mw: 60, labeled: true,
    props: { counts: { C: 2, H: 4, O: 2 }, weights: { C: 12.011, H: 1.008, O: 15.999 } },
  } as unknown as FragmentResult);
  it('a 14C or 11C label is weighed at its own mass and shown in the Calcd-for formula', () => {
    for (const [smiles, mass, sup] of [['[14CH3]C(=O)O', 14.0032419884, '¹⁴C'], ['[11CH3]C(=O)O', 11.0114336, '¹¹C']] as const) {
      const c = 12.011 + mass, total = c + 4 * 1.008 + 2 * 15.999;
      expect(analysisPercents(acetic(smiles))!.find((x) => x.el === 'C')!.pct).toBeCloseTo((100 * c) / total, 6);
      expect(analysisRuns('ea', acetic(smiles), '')!.map((x) => x.text).join('')).toContain(`Anal. Calcd for C${sup}H4O2:`);
    }
  });
  it('a label with no known nuclide mass still gives the elemental analysis, from the standard weights', () => {
    // [15C]: no mass in the table; C 2 × 12.011 of 60.052, 40.00 %
    const ea = analysisPercents(acetic('[15CH3]C(=O)O'));
    expect(ea!.find((x) => x.el === 'C')!.pct).toBeCloseTo((100 * 2 * 12.011) / (2 * 12.011 + 4 * 1.008 + 2 * 15.999), 6);
  });
  it('D is weighed at 2.014 u and counted as hydrogen, as ³H is', () => {
    // heavy water, D2O (PubChem CID 24602): H(D) 2 × 2.01410177812 of 20.0272, 20.11 %
    const d2o = (counts: Record<string, number>) => ({
      smiles: '[2H]O[2H]', formula: 'D2O', charge: 0, exact: 20, mw: 20, labeled: true,
      props: { counts, weights: { D: 2.01410177812, H: 1.008, O: 15.999 } },
    } as unknown as FragmentResult);
    const pct = (100 * 2 * 2.01410177812) / (2 * 2.01410177812 + 15.999);
    for (const counts of [{ D: 2, O: 1 }, { H: 2, O: 1 }]) {
      const ea = analysisPercents(d2o(counts))!;
      expect(ea.find((x) => x.el === 'H')!.pct).toBeCloseTo(pct, 6);
      expect(ea.some((x) => x.el === 'D')).toBe(false);
      expect(analysisRuns('ea', d2o(counts), '')!.map((x) => x.text).join('')).toContain('Anal. Calcd for D2O:');
    }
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
  it('the Analysis panel and the sheet find the D of a formula typed with [2H] too', () => {
    // [2H]2O losing D⁺ leaves OD⁻: one D and one O
    const ion = ionCounts(formulaCounts('[2H]2O')!, parseAdduct('[M-D]-'));
    expect(ion && Object.fromEntries(ion)).toEqual({ D: 1, O: 1 });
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
    // (IUPAC Recommendations 2001, "NMR nomenclature", Pure Appl. Chem. 2001, 73, 1795, Table 1 lists ¹³C, not ¹²C)
    expect(molFacts(RDKit, RDKit.get_mol('CCO').get_molblock())!.uniqueCarbons).toBe(2);
    expect(molFacts(RDKit, RDKit.get_mol('[12CH3]CO').get_molblock())!.uniqueCarbons).toBe(1);
    expect(molFacts(RDKit, RDKit.get_mol('[13CH3]CO').get_molblock())!.uniqueCarbons).toBe(2);
  });
});
