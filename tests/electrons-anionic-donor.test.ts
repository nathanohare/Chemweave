// Electron counting: an anionic ligand drawn with its charge on the donor atom (cyanide as
// [C-]≡N) is an X ligand, whether it is bonded to the metal by a dative arrow, a plain bond or as a
// label. Counted as L, its charge left the metal four oxidation states too low in [Fe(CN)₆]⁴⁻.

import { describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { countElectrons, typeKey } from '../src/chem/electrons';

type Mode = 'dative' | 'plain' | 'label' | 'label on a plain bond';

/** Fe²⁺ with six cyanides, each drawn [C-]≡N (or as a CN label with charge −1). */
function ferrocyanide(mode: Mode) {
  const doc = new Doc();
  const fe = doc.edit('fe', () => {
    const fe = doc.addAtom(0, 0, 26, { charge: 2 });
    for (let i = 0; i < 6; i++) {
      const ang = (i / 6) * 2 * Math.PI;
      if (mode === 'label' || mode === 'label on a plain bond') {
        const c = doc.addAtom(20 * Math.cos(ang), 20 * Math.sin(ang), 6, { label: 'CN', charge: -1 });
        if (mode === 'label') doc.addBond(c.id, fe.id, 1, 'dative');
        else doc.addBond(fe.id, c.id, 1);
        continue;
      }
      const c = doc.addAtom(20 * Math.cos(ang), 20 * Math.sin(ang), 6, { charge: -1 });
      const n = doc.addAtom(40 * Math.cos(ang), 40 * Math.sin(ang), 7);
      doc.addBond(c.id, n.id, 3);
      if (mode === 'dative') doc.addBond(c.id, fe.id, 1, 'dative');
      else doc.addBond(fe.id, c.id, 1);
    }
    return fe.id;
  });
  return countElectrons(doc, fe)[0];
}

describe('anionic donors', () => {
  // [Fe(CN)₆]⁴⁻ (hexacyanoferrate(II)) is Fe(II), d⁶, an 18-electron complex: Miessler, Fischer and
  // Tarr, Inorganic Chemistry, 5th ed. (Pearson, 2014), section 13.3.1 (CN⁻ counted as a two-electron
  // anionic donor, X in Green's classification: Green, J. Organomet. Chem. 1995, 500, 127).
  for (const mode of ['dative', 'plain', 'label', 'label on a plain bond'] as Mode[]) {
    const how = { dative: 'dative bonds', plain: 'plain bonds', label: 'CN labels on dative bonds', 'label on a plain bond': 'CN labels on plain bonds' }[mode];
    it(`[Fe(CN)6]4- drawn with ${how} is Fe(II), d6, 18 electrons, [MX6]4-`, () => {
      const c = ferrocyanide(mode);
      expect([c.l, c.x, c.charge, c.oxidation, c.dn, c.electrons, c.ionicTotal]).toEqual([0, 6, -4, 2, 6, 18, 18]);
      expect(c.classification).toBe('[MX₆]⁴⁻');
      expect(c.ligands[0].auto).toBe('X');
    });
  }

  it('CO drawn with formal charges, [C-]≡[O+], stays an L ligand: Cr(CO)6 is Cr(0), 18 electrons', () => {
    // Cr(CO)₆: Cr(0), d⁶, 18 electrons (Miessler, Fischer and Tarr, 5th ed., section 13.3.1).
    const doc = new Doc();
    const cr = doc.edit('cr', () => {
      const cr = doc.addAtom(0, 0, 24);
      for (let i = 0; i < 6; i++) {
        const ang = (i / 6) * 2 * Math.PI;
        const c = doc.addAtom(20 * Math.cos(ang), 20 * Math.sin(ang), 6, { charge: -1 });
        const o = doc.addAtom(40 * Math.cos(ang), 40 * Math.sin(ang), 8, { charge: 1 });
        doc.addBond(c.id, o.id, 3);
        doc.addBond(c.id, cr.id, 1, 'dative');
      }
      return cr.id;
    });
    const c = countElectrons(doc, cr)[0];
    expect([c.l, c.x, c.oxidation, c.electrons]).toEqual([6, 0, 0, 18]);
  });

  it('the X worked out for an anionic donor can still be set by hand', () => {
    const doc = new Doc();
    const fe = doc.edit('fe', () => {
      const fe = doc.addAtom(0, 0, 26, { charge: 2 });
      const c = doc.addAtom(20, 0, 6, { charge: -1 });
      const n = doc.addAtom(40, 0, 7);
      doc.addBond(c.id, n.id, 3);
      doc.addBond(c.id, fe.id, 1, 'dative');
      return fe.id;
    });
    expect(countElectrons(doc, fe)[0].ligands[0].type).toBe('X');
    doc.edit('set', () => { doc.atoms.get(fe)!.ecount = { types: { [typeKey('C', 'X')]: 'L' } }; });
    const c = countElectrons(doc, fe)[0];
    expect([c.ligands[0].type, c.ligands[0].auto, c.l, c.x]).toEqual(['L', 'X', 1, 0]);
  });

  it('a Cl label with charge -1 on plain bonds is X: [FeCl4]2- is Fe(II), d6, 14 electrons', () => {
    // [FeCl₄]²⁻, tetrachloroferrate(II): Fe(II), d⁶ (Miessler, Fischer and Tarr, 5th ed.; Cl⁻ is X in
    // Green's classification), so 6 + 4 × 2 = 14 electrons counted ionic.
    const doc = new Doc();
    const fe = doc.edit('fe', () => {
      const fe = doc.addAtom(0, 0, 26, { charge: 2 });
      for (let i = 0; i < 4; i++) {
        const ang = (i / 4) * 2 * Math.PI;
        const cl = doc.addAtom(20 * Math.cos(ang), 20 * Math.sin(ang), 17, { label: 'Cl', charge: -1 });
        doc.addBond(fe.id, cl.id, 1);
      }
      return fe.id;
    });
    const c = countElectrons(doc, fe)[0];
    expect([c.l, c.x, c.charge, c.oxidation, c.dn, c.electrons]).toEqual([0, 4, -2, 2, 6, 14]);
  });

  it('a neutral ammonia label on an arrow stays L: [Pt(NH3)4]2+ is Pt(II), d8, 16 electrons', () => {
    // [Pt(NH₃)₄]²⁺: Pt(II), d⁸, square planar, 16 electrons (Miessler, Fischer and Tarr, 5th ed.,
    // sections 10.6 and 13.3).
    const doc = new Doc();
    const pt = doc.edit('pt', () => {
      const pt = doc.addAtom(0, 0, 78, { charge: 2 });
      for (let i = 0; i < 4; i++) {
        const ang = (i / 4) * 2 * Math.PI;
        const n = doc.addAtom(20 * Math.cos(ang), 20 * Math.sin(ang), 7, { label: 'NH3' });
        doc.addBond(n.id, pt.id, 1, 'dative');
      }
      return pt.id;
    });
    const c = countElectrons(doc, pt)[0];
    expect([c.l, c.x, c.oxidation, c.dn, c.electrons]).toEqual([4, 0, 2, 8, 16]);
  });
});

// The counting rule used below: an X ligand adds one to the oxidation state and an L ligand none,
// and the oxidation state is the number of X plus the charge (Green, J. Organomet. Chem. 1995, 500,
// 127; Miessler, Fischer and Tarr, Inorganic Chemistry, 5th ed., section 13.3.1). A ligand's
// charge balances one X once only, however many donors it has.
describe('anionic donors: a charge is counted once', () => {
  it('an N- whose own plain bond is X, tethered to a neutral amine arrow, leaves the amine L: MLX, Fe(I)', () => {
    // Fe⁺ with ⁻N–CH₂–CH₂–NH₂: the N⁻ gives X (its charge balanced by it), the NH₂ an L.
    // Fe(I) is d⁷: 8 + 1 + 2 = 11 electrons counted neutral.
    const doc = new Doc();
    const fe = doc.edit('fe', () => {
      const fe = doc.addAtom(0, 0, 26, { charge: 1 });
      const n1 = doc.addAtom(20, 0, 7, { charge: -1 });
      const c1 = doc.addAtom(40, 0, 6);
      const c2 = doc.addAtom(40, 20, 6);
      const n2 = doc.addAtom(20, 20, 7);
      doc.addBond(fe.id, n1.id, 1);
      doc.addBond(n1.id, c1.id, 1);
      doc.addBond(c1.id, c2.id, 1);
      doc.addBond(c2.id, n2.id, 1);
      doc.addBond(n2.id, fe.id, 1, 'dative');
      return fe.id;
    });
    const c = countElectrons(doc, fe)[0];
    expect([c.l, c.x, c.oxidation, c.electrons]).toEqual([1, 1, 1, 11]);
  });

  it('a charged eta5 ring tethered to a phosphine arrow keeps the phosphine L: ML3X, Fe(I), 15 electrons', () => {
    // Fe⁺ with an η⁵-C₅H₄⁻ ring (L₂X, its X balancing the ring's charge) whose CH₂PH₂ arm gives an
    // L: ML₃X, net charge 0, Fe(I), 8 + 5 + 2 = 15 electrons counted neutral.
    const doc = new Doc();
    const fe = doc.edit('fe', () => {
      const fe = doc.addAtom(0, 0, 26, { charge: 1 });
      const ring: number[] = [];
      for (let i = 0; i < 5; i++) {
        const ang = (i / 5) * 2 * Math.PI;
        ring.push(doc.addAtom(20 * Math.cos(ang), -30 + 20 * Math.sin(ang), 6, i === 0 ? { charge: -1 } : {}).id);
      }
      for (let i = 0; i < 5; i++) doc.addBond(ring[i], ring[(i + 1) % 5], i === 1 || i === 3 ? 2 : 1);
      const mid = doc.addAtom(0, -30, 0, { multi: ring.slice() });
      doc.addBond(fe.id, mid.id, 1);
      const ch2 = doc.addAtom(40, -30, 6);
      const p = doc.addAtom(30, 0, 15);
      doc.addBond(ring[2], ch2.id, 1);
      doc.addBond(ch2.id, p.id, 1);
      doc.addBond(p.id, fe.id, 1, 'dative');
      return fe.id;
    });
    const c = countElectrons(doc, fe)[0];
    expect([c.l, c.x, c.oxidation, c.electrons]).toEqual([3, 1, 1, 15]);
    expect(c.ligands.find((r) => r.name === 'P')?.type).toBe('L');
  });

  it('a mu-O2- on plain bonds between two Fe3+ is an oxide, X to each: Fe(III) and Fe(III)', () => {
    // [Fe³⁺–O²⁻–Fe³⁺], the μ-oxo diiron(III) core: the bridging oxide counts −2 (IUPAC 2016 definition
    // of the oxidation state: Karen et al., Pure Appl. Chem. 2016, 88, 831), so each Fe stays Fe(III)
    // and the oxide is one X to each (Green, J. Organomet. Chem. 1995, 500, 127).
    const doc = new Doc();
    const fe1 = doc.edit('fe', () => {
      const a = doc.addAtom(0, 0, 26, { charge: 3 });
      const b = doc.addAtom(40, 0, 26, { charge: 3 });
      const o = doc.addAtom(20, 10, 8, { charge: -2 });
      doc.addBond(a.id, o.id, 1);
      doc.addBond(b.id, o.id, 1);
      return a.id;
    });
    const [m1, m2] = countElectrons(doc, fe1);
    expect([m1.oxidation, m2.oxidation]).toEqual([3, 3]);
    expect([m1.x, m2.x, m1.l + m2.l]).toEqual([1, 1, 0]);
  });
});

describe('charge near and far from a donor', () => {
  it('keeps the phosphine donor of drawn TPPTS as L', () => {
    // Connectivity: PubChem, 3,3′,3″-phosphanetriyltribenzenesulfonic acid (parent of TPPTS).
    // Miessler, Fischer and Tarr, Inorganic Chemistry, 5th ed., §13.3.1, Table 13.1 (p. 482): PR₃ is
    // a 2-electron donor by both methods (an L ligand). The drawing has Pd(0), a group 10 metal
    // (10 electrons beyond its noble-gas core), plus one phosphine: 10 + 2 = 12 electrons. The
    // sulfonates' charge is on the arms, away from the P, so it changes neither.
    const doc = new Doc();
    const pd = doc.edit('Draw', () => {
      const metal = doc.addAtom(0, 0, 46);
      const p = doc.addAtom(20, 0, 15);
      doc.addBond(p.id, metal.id, 1, 'dative');
      for (let arm = 0; arm < 3; arm++) {
        const y = 80 * (arm - 1);
        const ring = Array.from({ length: 6 }, (_, i) => {
          const angle = i * Math.PI / 3;
          return doc.addAtom(60 - 16 * Math.cos(angle), y + 16 * Math.sin(angle)).id;
        });
        doc.addBond(p.id, ring[0]);
        for (let i = 0; i < ring.length; i++) doc.addBond(ring[i], ring[(i + 1) % ring.length], i % 2 ? 1 : 2);
        const s = doc.addAtom(90, y, 16);
        doc.addBond(ring[2], s.id);
        doc.addBond(s.id, doc.addAtom(104, y - 12, 8).id, 2);
        doc.addBond(s.id, doc.addAtom(104, y + 12, 8).id, 2);
        doc.addBond(s.id, doc.addAtom(110, y, 8, { charge: -1 }).id);
      }
      return metal.id;
    });
    expect(countElectrons(doc, pd)[0]).toMatchObject({
      l: 1, x: 0, charge: -3, metalCharge: 0, oxidation: 0, electrons: 12, ionicTotal: 12,
    });
  });

  it('counts an anionic carboxylate when the other oxygen carries the drawn charge', () => {
    // OpenStax, Organic Chemistry (McMurry), §20.2: in a carboxylate "the negative charge is
    // delocalized over two equivalent oxygen atoms", so it is an anion whichever O is drawn with it.
    // Miessler, Fischer and Tarr, Inorganic Chemistry, 5th ed., §13.3.1, Table 13.1 (p. 482): an
    // OR ligand counts as OR⁻ by the donor pair method (2 electrons) and 1 by the neutral-ligand
    // method (an X ligand); the carboxylate O is such a ligand. With the complex neutral overall,
    // Pd⁺ and the anion give Pd(I) by the donor pair method.
    const doc = new Doc();
    const pd = doc.edit('Draw', () => {
      const metal = doc.addAtom(0, 0, 46, { charge: 1 });
      const donor = doc.addAtom(20, 0, 8);
      const c = doc.addAtom(35, 0);
      doc.addBond(donor.id, metal.id, 1, 'dative');
      doc.addBond(donor.id, c.id, 2);
      doc.addBond(c.id, doc.addAtom(46, -10, 8, { charge: -1 }).id);
      doc.addBond(c.id, doc.addAtom(46, 10).id);
      return metal.id;
    });
    expect(countElectrons(doc, pd)[0]).toMatchObject({ l: 0, x: 1, charge: 0, oxidation: 1 });
  });
});

describe('anionic donors bridging two metals', () => {
  /** Two Pd (charges q1, q2) bridged by `n` Cl⁻ by arrows, those to the second metal drawn first when `second`. */
  function bridged(q1: number, q2: number, n: number, second: boolean) {
    const doc = new Doc();
    const m1 = doc.edit('pd', () => {
      const m1 = doc.addAtom(0, 0, 46, q1 ? { charge: q1 } : {});
      const m2 = doc.addAtom(40, 0, 46, q2 ? { charge: q2 } : {});
      const cls = Array.from({ length: n }, (_, i) => doc.addAtom(20, i ? -15 : 15, 17, { charge: -1 }));
      for (const m of second ? [m2, m1] : [m1, m2]) for (const cl of cls) doc.addBond(cl.id, m.id, 1, 'dative');
      return m1.id;
    });
    return countElectrons(doc, m1);
  }

  it('one Cl- bridging Pd+ and Pd(0) gives Pd(I) and Pd(0) whichever arrow is drawn first', () => {
    // The Cl⁻ is X to the Pd⁺ (Pd(I)–Cl) and gives a lone pair, L, to the Pd(0).
    for (const second of [false, true]) {
      const [a, b] = bridged(1, 0, 1, second);
      expect([a.oxidation, b.oxidation, a.x, a.l, b.x, b.l]).toEqual([1, 0, 1, 0, 0, 1]);
    }
  });

  it('two Cl- bridging two Pd+ give Pd(I) and Pd(I), 13 electrons each, whichever arrows are drawn first', () => {
    // [Pd(μ-Cl)₂Pd]: two X and two L shared between the metals, net charge 0, so Pd(I) each, d⁹:
    // 10 + 1 + 2 = 13 electrons counted neutral.
    for (const second of [false, true]) {
      const [a, b] = bridged(1, 1, 2, second);
      expect([a.oxidation, b.oxidation, a.electrons, b.electrons]).toEqual([1, 1, 13, 13]);
    }
  });
});

// Oxides, and charges away from the metal. The rule used: the oxidation state is the charge left
// on the metal when every ligand takes its bonding pairs as a closed-shell ion, so a bonded O with
// nothing else on it is O²⁻ and a charge out on a ligand's arm stays with that ligand (IUPAC 2016
// definition of the oxidation state: Karen et al., Pure Appl. Chem. 2016, 88, 831).
describe('oxo anions, and charges away from the metal', () => {
  /** A metal z of `charge` with `oxo` M=O and `minus` [O-]–M (or O²⁻ with `o2`) on plain bonds. */
  function oxoAnion(z: number, oxo: number, minus: number, charge = 0, o2 = false) {
    const doc = new Doc();
    const m = doc.edit('m', () => {
      const m = doc.addAtom(0, 0, z, charge ? { charge } : {});
      for (let i = 0; i < oxo + minus; i++) {
        const ang = (i / (oxo + minus)) * 2 * Math.PI;
        const o = doc.addAtom(20 * Math.cos(ang), 20 * Math.sin(ang), 8, i < minus ? { charge: o2 ? -2 : -1 } : {});
        doc.addBond(m.id, o.id, i < minus ? 1 : 2);
      }
      return m.id;
    });
    return countElectrons(doc, m)[0];
  }

  // MnO₄⁻ is manganese(VII), d⁰, and CrO₄²⁻ chromium(VI), d⁰ (Greenwood and Earnshaw, Chemistry of
  // the Elements, 2nd ed., Butterworth-Heinemann, 1997, sections 24.3.3 and 23.3.3), however the
  // charges are drawn; each oxide is X₂ (Green's classification).
  it('permanganate drawn [O-][Mn](=O)(=O)=O is Mn(VII), d0', () => {
    const c = oxoAnion(25, 3, 1);
    expect([c.x, c.charge, c.metalCharge, c.oxidation, c.dn]).toEqual([8, -1, -1, 7, 0]);
    expect(c.ligands.find((r) => r.name === 'O')?.auto).toBe('X2');
  });
  it('permanganate drawn [Mn+3] with four [O-] (net -1) is Mn(VII), d0', () => {
    const c = oxoAnion(25, 0, 4, 3);
    expect([c.x, c.charge, c.oxidation, c.dn]).toEqual([8, -1, 7, 0]);
  });
  it('chromate drawn [O-][Cr](=O)(=O)[O-], or [Cr+6] with four O2-, is Cr(VI), d0', () => {
    for (const c of [oxoAnion(24, 2, 2), oxoAnion(24, 0, 4, 6, true)]) expect([c.x, c.charge, c.oxidation, c.dn]).toEqual([8, -2, 6, 0]);
  });
  it('[Fe+]-[O-], net 0, is an Fe=O oxo: Fe(II)', () => {
    // the O bonded to nothing else is O²⁻, so FeO drawn with charges is Fe(II), as FeO itself is
    const c = oxoAnion(26, 0, 1, 1);
    expect([c.x, c.charge, c.oxidation]).toEqual([2, 0, 2]);
  });

  it('the X2 worked out for an oxide can still be set by hand', () => {
    const doc = new Doc();
    const mn = doc.edit('m', () => {
      const m = doc.addAtom(0, 0, 25);
      const o = doc.addAtom(20, 0, 8, { charge: -1 });
      doc.addBond(m.id, o.id, 1);
      return m.id;
    });
    doc.edit('set', () => { doc.atoms.get(mn)!.ecount = { types: { [typeKey('O', 'X2')]: 'X' } }; });
    const c = countElectrons(doc, mn)[0];
    expect([c.ligands[0].type, c.ligands[0].auto, c.x]).toEqual(['X', 'X2', 1]);
  });

  it('a bridging O- between two neutral Fe gives each the same X', () => {
    const doc = new Doc();
    const fe1 = doc.edit('fe', () => {
      const a = doc.addAtom(0, 0, 26), b = doc.addAtom(40, 0, 26), o = doc.addAtom(20, 10, 8, { charge: -1 });
      doc.addBond(a.id, o.id, 1);
      doc.addBond(b.id, o.id, 1);
      return a.id;
    });
    const [m1, m2] = countElectrons(doc, fe1);
    expect([m1.x, m2.x, m1.l, m2.l]).toEqual([1, 1, 0, 0]);
  });

  it('[Zn(OMe)4]2- drawn ionically, Zn2+ with four CH3-O-, stays Zn(II), d10', () => {
    // tetramethoxozincate(II): the methoxides are CH₃O⁻ ions, so Zn is Zn(II)
    const doc = new Doc();
    const zn = doc.edit('zn', () => {
      const zn = doc.addAtom(0, 0, 30, { charge: 2 });
      for (let i = 0; i < 4; i++) {
        const ang = (i / 4) * 2 * Math.PI;
        const o = doc.addAtom(20 * Math.cos(ang), 20 * Math.sin(ang), 8, { charge: -1 });
        doc.addBond(o.id, doc.addAtom(40 * Math.cos(ang), 40 * Math.sin(ang), 6).id, 1);
        doc.addBond(zn.id, o.id, 1);
      }
      return zn.id;
    });
    const c = countElectrons(doc, zn)[0];
    expect([c.x, c.charge, c.oxidation, c.dn]).toEqual([4, -2, 2, 10]);
  });

  /** Neutral Fe with one ligand O–G on a plain bond, G drawn charge-separated. */
  function onO(build: (doc: Doc, o: number) => void) {
    const doc = new Doc();
    const fe = doc.edit('fe', () => {
      const fe = doc.addAtom(0, 0, 26);
      const o = doc.addAtom(20, 0, 8);
      doc.addBond(fe.id, o.id, 1);
      build(doc, o.id);
      return fe.id;
    });
    return countElectrons(doc, fe)[0];
  }
  it('perchlorate and mesylate drawn charge-separated on a neutral Fe give Fe(I)', () => {
    // Fe–OClO₃ and Fe–OSO₂CH₃, neutral as drawn: each ligand is one X (the ClO₄⁻ or CH₃SO₃⁻ ion
    // in the ionic count), so Fe(I)
    const perchlorate = onO((doc, o) => {
      const cl = doc.addAtom(40, 0, 17, { charge: 3 });
      doc.addBond(o, cl.id, 1);
      for (let k = 0; k < 3; k++) doc.addBond(cl.id, doc.addAtom(60, 10 * k, 8, { charge: -1 }).id, 1);
    });
    const mesylate = onO((doc, o) => {
      const s = doc.addAtom(40, 0, 16, { charge: 2 });
      doc.addBond(o, s.id, 1);
      for (let k = 0; k < 2; k++) doc.addBond(s.id, doc.addAtom(60, 10 * k, 8, { charge: -1 }).id, 1);
      doc.addBond(s.id, doc.addAtom(40, 20, 6).id, 1);
    });
    for (const c of [perchlorate, mesylate]) expect([c.x, c.charge, c.oxidation]).toEqual([1, 0, 1]);
  });
  it('a perchlorate given by an arrow from its O- to Fe+ is X, Fe(I)', () => {
    // [Fe(OClO₃)]: Fe⁺ and ClO₄⁻, net 0, Fe(I)
    const doc = new Doc();
    const fe = doc.edit('fe', () => {
      const fe = doc.addAtom(0, 0, 26, { charge: 1 });
      const o = doc.addAtom(20, 0, 8, { charge: -1 });
      const cl = doc.addAtom(40, 0, 17, { charge: 3 });
      doc.addBond(o.id, cl.id, 1);
      for (let k = 0; k < 3; k++) doc.addBond(cl.id, doc.addAtom(60, 10 * k, 8, { charge: -1 }).id, 1);
      doc.addBond(o.id, fe.id, 1, 'dative');
      return fe.id;
    });
    const c = countElectrons(doc, fe)[0];
    expect([c.x, c.l, c.charge, c.oxidation]).toEqual([1, 0, 0, 1]);
  });
  it('Fe-CH2-COO- on a neutral Fe is Fe(I): the carboxylate is out on the arm', () => {
    // the alkyl is one X; the carboxylate's charge stays with the ligand (⁻CH₂COO⁻ as a whole)
    const doc = new Doc();
    const fe = doc.edit('fe', () => {
      const fe = doc.addAtom(0, 0, 26);
      const c1 = doc.addAtom(20, 0, 6), c2 = doc.addAtom(40, 0, 6);
      doc.addBond(fe.id, c1.id, 1);
      doc.addBond(c1.id, c2.id, 1);
      doc.addBond(c2.id, doc.addAtom(50, 10, 8).id, 2);
      doc.addBond(c2.id, doc.addAtom(50, -10, 8, { charge: -1 }).id, 1);
      return fe.id;
    });
    const c = countElectrons(doc, fe)[0];
    expect([c.x, c.charge, c.metalCharge, c.oxidation]).toEqual([1, -1, 0, 1]);
  });

  /** [Fe²⁺] with two η⁵ C₅H₄⁻ rings by their middles, the first carrying `sub` on one carbon. */
  function ferrocene(sub: 'carboxylate' | 'sulfonate' | 'ammonium') {
    const doc = new Doc();
    const fe = doc.edit('fe', () => {
      const fe = doc.addAtom(0, 0, 26, { charge: 2 });
      for (const [side, withSub] of [[-1, true], [1, false]] as const) {
        const ring: number[] = [];
        for (let i = 0; i < 5; i++) {
          const ang = (i / 5) * 2 * Math.PI;
          ring.push(doc.addAtom(20 * Math.cos(ang), side * 30 + 20 * Math.sin(ang), 6, i === 0 ? { charge: -1 } : {}).id);
        }
        for (let i = 0; i < 5; i++) doc.addBond(ring[i], ring[(i + 1) % 5], i === 1 || i === 3 ? 2 : 1);
        const mid = doc.addAtom(0, side * 30, 0, { multi: ring.slice() });
        doc.addBond(fe.id, mid.id, 1);
        if (!withSub) continue;
        if (sub === 'ammonium') { doc.addBond(ring[2], doc.addAtom(40, -40, 7, { charge: 1 }).id, 1); continue; }
        const x = doc.addAtom(40, -40, sub === 'carboxylate' ? 6 : 16);
        doc.addBond(ring[2], x.id, 1);
        doc.addBond(x.id, doc.addAtom(50, -50, 8).id, 2);
        if (sub === 'sulfonate') doc.addBond(x.id, doc.addAtom(50, -30, 8).id, 2);
        doc.addBond(x.id, doc.addAtom(60, -40, 8, { charge: -1 }).id, 1);
      }
      return fe.id;
    });
    return countElectrons(doc, fe)[0];
  }
  for (const sub of ['carboxylate', 'sulfonate', 'ammonium'] as const) {
    it(`${sub === 'ammonium' ? 'an' : 'a'} ${sub} group on a ferrocene ring leaves Fe(II), d6, 18 electrons`, () => {
      // ferrocene is Fe(II), d⁶, 18 electrons (Miessler, Fischer and Tarr, Inorganic Chemistry, 5th
      // ed., section 13.3.1); a charged group on a ring carbon takes none of the metal's electrons
      const c = ferrocene(sub);
      expect([c.oxidation, c.dn, c.electrons]).toEqual([2, 6, 18]);
    });
  }

  /** Pd with four phosphines PMe₂–CH₂CH₂–G by arrows, G a sulfonate (–SO₃⁻) or an ammonium (–NH₃⁺) group. */
  function chargedArms(arm: 'sulfonate' | 'ammonium') {
    const doc = new Doc();
    const pd = doc.edit('pd', () => {
      const pd = doc.addAtom(0, 0, 46);
      for (let i = 0; i < 4; i++) {
        const ang = (i / 4) * 2 * Math.PI, at = (r: number) => [r * Math.cos(ang), r * Math.sin(ang)] as const;
        const p = doc.addAtom(...at(20), 15);
        for (const k of [0, 1]) doc.addBond(p.id, doc.addAtom(at(20)[0] + 10 * k, at(20)[1] + 10, 6).id, 1);
        const c1 = doc.addAtom(...at(35), 6), c2 = doc.addAtom(...at(50), 6);
        doc.addBond(p.id, c1.id, 1);
        doc.addBond(c1.id, c2.id, 1);
        if (arm === 'sulfonate') {
          const s = doc.addAtom(...at(65), 16);
          doc.addBond(c2.id, s.id, 1);
          doc.addBond(s.id, doc.addAtom(at(65)[0] + 10, at(65)[1], 8).id, 2);
          doc.addBond(s.id, doc.addAtom(at(65)[0] - 10, at(65)[1], 8).id, 2);
          doc.addBond(s.id, doc.addAtom(...at(80), 8, { charge: -1 }).id, 1);
        } else doc.addBond(c2.id, doc.addAtom(...at(65), 7, { charge: 1 }).id, 1);
        doc.addBond(p.id, pd.id, 1, 'dative');
      }
      return pd.id;
    });
    return countElectrons(doc, pd)[0];
  }

  for (const arm of ['sulfonate', 'ammonium'] as const) {
    it(`four phosphines with a charged ${arm} arm leave Pd(0), d10, 18 electrons, the complex's charge shown in full`, () => {
      // Pd(PR₃)₄ is Pd(0), d¹⁰, 18 electrons (Miessler, Fischer and Tarr, Inorganic Chemistry, 5th
      // ed., section 13.3.1). A charge out on a ligand's arm takes none of the metal's electrons, as
      // for the sulfonated phosphine TPPTS; the complex's charge is still ∓4.
      const c = chargedArms(arm);
      expect([c.l, c.x, c.charge, c.metalCharge, c.oxidation, c.dn, c.electrons]).toEqual([4, 0, arm === 'sulfonate' ? -4 : 4, 0, 0, 10, 18]);
      expect(c.notes.some((n) => n.includes('away from the metal'))).toBe(true);
    });
  }
});

describe('positive donors on plain bonds, radicals, and the oxidation state cap', () => {
  it('[Co(NH3)5(NO2)]2+ with the nitro N+ on a plain bond is Co(III), d6, 18 electrons', () => {
    // pentaamminenitrocobalt(III): Co(III), d⁶, 18 electrons (Miessler, Fischer and Tarr, Inorganic
    // Chemistry, 5th ed., sections 9.1 and 13.3: NH₃ an L ligand, nitrite an X ligand)
    const doc = new Doc();
    const co = doc.edit('co', () => {
      const co = doc.addAtom(0, 0, 27, { charge: 2 });
      for (let i = 0; i < 5; i++) {
        const ang = (i / 6) * 2 * Math.PI;
        doc.addBond(doc.addAtom(20 * Math.cos(ang), 20 * Math.sin(ang), 7, { label: 'NH3' }).id, co.id, 1, 'dative');
      }
      const n = doc.addAtom(0, -20, 7, { charge: 1 });
      doc.addBond(co.id, n.id, 1);
      doc.addBond(n.id, doc.addAtom(-10, -35, 8).id, 2);
      doc.addBond(n.id, doc.addAtom(10, -35, 8, { charge: -1 }).id, 1);
      return co.id;
    });
    const c = countElectrons(doc, co)[0];
    expect([c.l, c.x, c.charge, c.oxidation, c.dn, c.electrons]).toEqual([5, 1, 2, 3, 6, 18]);
  });

  it('[Pt(NH3)4]2+ drawn with formal charges, Pt2- with four H3N+ on plain bonds, is Pt(II), d8, 16 electrons', () => {
    // [Pt(NH₃)₄]²⁺: Pt(II), d⁸, 16 electrons (Miessler, Fischer and Tarr, 5th ed., sections 10.6 and 13.3)
    const doc = new Doc();
    const pt = doc.edit('pt', () => {
      const pt = doc.addAtom(0, 0, 78, { charge: -2 });
      for (let i = 0; i < 4; i++) {
        const ang = (i / 4) * 2 * Math.PI;
        doc.addBond(pt.id, doc.addAtom(20 * Math.cos(ang), 20 * Math.sin(ang), 7, { charge: 1 }).id, 1);
      }
      return pt.id;
    });
    const c = countElectrons(doc, pt)[0];
    expect([c.charge, c.oxidation, c.dn, c.electrons]).toEqual([2, 2, 8, 16]);
  });

  it('a radical O on a metal (Cl3Ti-O•) is not read as an oxide', () => {
    // TiCl₃(O•): the O keeps its odd electron, one X like the Cl, so Ti(IV), d⁰, not Ti(V), d⁻¹
    // (titanium has four valence electrons, group 4: Ti(IV) is its highest state, Greenwood and
    // Earnshaw, Chemistry of the Elements, 2nd ed., section 21.3)
    const doc = new Doc();
    const ti = doc.edit('ti', () => {
      const ti = doc.addAtom(0, 0, 22);
      for (let i = 0; i < 3; i++) doc.addBond(ti.id, doc.addAtom(20 * Math.cos(i * 2), 20 * Math.sin(i * 2), 17).id, 1);
      doc.addBond(ti.id, doc.addAtom(0, -20, 8, { radical: 'doublet' }).id, 1);
      return ti.id;
    });
    const c = countElectrons(doc, ti)[0];
    expect([c.x, c.oxidation, c.dn]).toEqual([4, 4, 0]);
  });

  it('never gives an oxidation state above the group number, and says why', () => {
    // a drawing that reads as more X than the metal has electrons (Sc, group 3, with four bare O-
    // and a 3+ charge) is shown at the group number, +3 (no fewer than no d electrons)
    const doc = new Doc();
    const sc = doc.edit('sc', () => {
      const sc = doc.addAtom(0, 0, 21, { charge: 3 });
      for (let i = 0; i < 4; i++) doc.addBond(sc.id, doc.addAtom(20 * Math.cos(i * 1.5), 20 * Math.sin(i * 1.5), 8, { charge: -1 }).id, 1);
      return sc.id;
    });
    const c = countElectrons(doc, sc)[0];
    expect([c.oxidation, c.autoOxidation, c.dn]).toEqual([3, 3, 0]);
    expect(c.notes.join(' ')).toMatch(/more than the metal's 3 electrons/);
  });

  it('says how a bare O- on a metal drawn with a + charge was read', () => {
    // A bare O bonded only to metals is an oxide (O2-) by the IUPAC ionic approximation (Karen et
    // al., Pure Appl. Chem. 2016, 88, 831). Zn2+ with four bare O- then reads past zinc's usual +2
    // (Greenwood & Earnshaw, Chemistry of the Elements, 2nd ed., ch. 29: Zn is essentially always
    // +2), so a note says how the drawing was read; four methoxides (O bearing a C) give no such note.
    const zn = (methyl: boolean) => {
      const doc = new Doc();
      const id = doc.edit('zn', () => {
        const m = doc.addAtom(0, 0, 30, { charge: 2 });
        for (let i = 0; i < 4; i++) {
          const o = doc.addAtom(20 * Math.cos(i * 1.5), 20 * Math.sin(i * 1.5), 8, { charge: -1 });
          doc.addBond(m.id, o.id, 1);
          if (methyl) doc.addBond(o.id, doc.addAtom(40 * Math.cos(i * 1.5), 40 * Math.sin(i * 1.5), 6).id, 1);
        }
        return m.id;
      });
      return countElectrons(doc, id)[0].notes.join(' ');
    };
    expect(zn(false)).toMatch(/An O bonded only to metals is read as an oxide/);
    expect(zn(true)).not.toMatch(/read as an oxide/);
    // an O⁻ and an S⁻ on one metal each get their own note (sulfide S²⁻, the same approximation)
    const both = new Doc();
    const fe = both.edit('fe', () => {
      const m = both.addAtom(0, 0, 26, { charge: 1 });
      both.addBond(m.id, both.addAtom(20, 0, 8, { charge: -1 }).id, 1);
      both.addBond(m.id, both.addAtom(-20, 0, 16, { charge: -1 }).id, 1);
      return m.id;
    });
    const fc = countElectrons(both, fe)[0];
    expect(fc.notes.join(' ')).toMatch(/An O .*an oxide/);
    expect(fc.notes.join(' ')).toMatch(/An S .*a sulfide/);
    // once the ligand's type or the oxidation state is set by hand, the note has done its job
    const row = fc.ligands.find((r) => r.name === 'O')!;
    both.edit('t', () => { both.atoms.get(fe)!.ecount = { types: { [typeKey(row.name, row.auto)]: 'X' } }; });
    expect(countElectrons(both, fe)[0].notes.join(' ')).not.toMatch(/An O /);
    both.edit('o', () => { both.atoms.get(fe)!.ecount = { ox: 2 }; });
    expect(countElectrons(both, fe)[0].notes.join(' ')).not.toMatch(/read as/);
    // a bridging Cl⁻ already carries its full charge as chloride (Cl⁻), so it gets no note
    const doc = new Doc();
    const ids = doc.edit('cu', () => {
      const a = doc.addAtom(0, 0, 29, { charge: 1 }), b = doc.addAtom(40, 0, 29, { charge: 1 });
      const cl = doc.addAtom(20, 15, 17, { charge: -1 });
      doc.addBond(a.id, cl.id, 1); doc.addBond(b.id, cl.id, 1);
      return a.id;
    });
    expect(countElectrons(doc, ids).flatMap((c) => c.notes).join(' ')).not.toMatch(/read as/);
  });
});
