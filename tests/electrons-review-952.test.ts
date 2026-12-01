// Electron counting: follow-ups from the outside review of the second high-bug batch. A
// charge-separated ligand giving X by its own bond, huge imported charges, a type set by hand on a
// positive donor, an ionic contact on an oxide, and a bridging oxide between unlike metals.

import { describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { countElectrons, typeKey } from '../src/chem/electrons';

/** [Co(NH₃)₅(N₃)]²⁺ with the azide drawn in one of its two resonance forms. */
function cobaltAzide(form: 'N⁻–N⁺≡N' | 'N=N⁺=N⁻') {
  const doc = new Doc();
  const co = doc.edit('co', () => {
    const co = doc.addAtom(0, 0, 27, { charge: 2 });
    for (let i = 0; i < 5; i++) doc.addBond(doc.addAtom(20 * Math.cos(i * 1.2), 20 * Math.sin(i * 1.2), 7).id, co.id, 1, 'dative');
    const n1 = doc.addAtom(-20, 0, 7, { charge: form === 'N⁻–N⁺≡N' ? -1 : 0 });
    const n2 = doc.addAtom(-40, 0, 7, { charge: 1 });
    const n3 = doc.addAtom(-60, 0, 7, { charge: form === 'N⁻–N⁺≡N' ? 0 : -1 });
    doc.addBond(co.id, n1.id, 1);
    doc.addBond(n1.id, n2.id, form === 'N⁻–N⁺≡N' ? 1 : 2);
    doc.addBond(n2.id, n3.id, form === 'N⁻–N⁺≡N' ? 3 : 2);
    return co.id;
  });
  return countElectrons(doc, co)[0];
}

describe('electron counting after the outside review', () => {
  it('counts a charge-separated azide the same in both resonance forms', () => {
    // [Co(NH₃)₅(N₃)]²⁺, pentaammineazidocobalt(III): Co(III), d⁶, five L and one X, 18 electrons
    // (Miessler, Fischer and Tarr, Inorganic Chemistry, 5th ed., section 13.3: 6 + 2×5 + 2 = 18
    // ionic). The N⁻ bonded to Co carries its N⁺ neighbour's opposite charge with it.
    for (const form of ['N⁻–N⁺≡N', 'N=N⁺=N⁻'] as const) {
      const c = cobaltAzide(form);
      expect([form, c.oxidation, c.dn, c.electrons]).toEqual([form, 3, 6, 18]);
    }
    // (a counter-ion on the N⁺ by an ionic bond is no part of the azide: still Co(III), 18 electrons)
    const doc = new Doc();
    const co = doc.edit('co', () => {
      const co = doc.addAtom(0, 0, 27, { charge: 2 });
      for (let i = 0; i < 5; i++) doc.addBond(doc.addAtom(20 * Math.cos(i * 1.2), 20 * Math.sin(i * 1.2), 7).id, co.id, 1, 'dative');
      const n1 = doc.addAtom(-20, 0, 7, { charge: -1 }), n2 = doc.addAtom(-40, 0, 7, { charge: 1 }), n3 = doc.addAtom(-60, 0, 7);
      doc.addBond(co.id, n1.id, 1); doc.addBond(n1.id, n2.id, 1); doc.addBond(n2.id, n3.id, 3);
      doc.addBond(n2.id, doc.addAtom(-40, 20, 17, { charge: -1 }).id, 1, 'ionic');
      return co.id;
    });
    const c = countElectrons(doc, co)[0];
    expect([c.oxidation, c.electrons]).toEqual([3, 18]);
    // (a 1,3-bridging azide drawn either way round gives the same result, with no charge read as away)
    const bridged = (mirror: boolean) => {
      const d = new Doc();
      const a = d.edit('cu', () => {
        const a = d.addAtom(0, 0, 29), b = d.addAtom(100, 0, 29);
        const n1 = d.addAtom(mirror ? 75 : 25, 0, 7, { charge: -1 }), n2 = d.addAtom(50, 0, 7, { charge: 1 }), n3 = d.addAtom(mirror ? 25 : 75, 0, 7, { charge: -1 });
        d.addBond(mirror ? b.id : a.id, n1.id, 1); d.addBond(n1.id, n2.id, 1); d.addBond(n2.id, n3.id, 1); d.addBond(n3.id, mirror ? a.id : b.id, 1);
        return a.id;
      });
      const cs = countElectrons(d, a);
      return [cs.map((x) => x.oxidation), cs.flatMap((x) => x.notes).filter((n) => /away/.test(n))];
    };
    expect(bridged(true)).toEqual(bridged(false));
    expect(bridged(false)[1]).toEqual([]);
  });

  it('shares a huge imported charge on a bare atom out at once', () => {
    // (a damaged or crafted file can give an atom any charge; counting it one unit at a time took
    // seconds, or never ended above 2^53)
    const doc = new Doc();
    const fe = doc.edit('fe', () => {
      const fe = doc.addAtom(0, 0, 26);
      doc.addBond(fe.id, doc.addAtom(20, 0, 8, { charge: -3e8 }).id, 1);
      return fe.id;
    });
    const t = performance.now();
    countElectrons(doc, fe);
    expect(performance.now() - t).toBeLessThan(500);
  });

  it('counts the + of a positive donor once its type is set by hand to L', () => {
    // cisplatin drawn with H₃N⁺–Pt plain bonds and Pt²⁻: Pt(II), d⁸, 16 electrons (Miessler,
    // Fischer and Tarr, 5th ed., sections 13.3 and 10.6: square planar d⁸). Setting the ammines to L
    // (their usual type) keeps Pt(II).
    const doc = new Doc();
    const pt = doc.edit('pt', () => {
      const pt = doc.addAtom(0, 0, 78, { charge: -2 });
      doc.addBond(pt.id, doc.addAtom(20, 0, 7, { charge: 1 }).id, 1);
      doc.addBond(pt.id, doc.addAtom(0, 20, 7, { charge: 1 }).id, 1);
      doc.addBond(pt.id, doc.addAtom(-20, 0, 17).id, 1);
      doc.addBond(pt.id, doc.addAtom(0, -20, 17).id, 1);
      return pt.id;
    });
    const auto = countElectrons(doc, pt)[0];
    expect([auto.oxidation, auto.dn]).toEqual([2, 8]);
    const n = auto.ligands.find((r) => r.name === 'N')!;
    doc.edit('t', () => { doc.atoms.get(pt)!.ecount = { types: { [typeKey(n.name, n.auto)]: 'L' } }; });
    const set = countElectrons(doc, pt)[0];
    expect([set.oxidation, set.dn, set.electrons]).toEqual([2, 8, 16]);
  });

  it('gives an ionic contact on an oxide none of its charge', () => {
    // Na₂FeO₄, sodium ferrate: Fe(VI) (Greenwood and Earnshaw, Chemistry of the Elements, 2nd ed.,
    // section 25.3), drawn with two Fe=O, two Fe–O⁻ and a Na⁺ by an ionic bond on each O⁻
    const doc = new Doc();
    const fe = doc.edit('fe', () => {
      // (the sodiums drawn first, so they come before the iron in the drawing's order)
      const na = [doc.addAtom(0, 40, 11, { charge: 1 }), doc.addAtom(0, -40, 11, { charge: 1 })];
      const fe = doc.addAtom(0, 0, 26);
      doc.addBond(fe.id, doc.addAtom(20, 0, 8).id, 2);
      doc.addBond(fe.id, doc.addAtom(-20, 0, 8).id, 2);
      for (const [k, y] of [20, -20].entries()) {
        const o = doc.addAtom(0, y, 8, { charge: -1 });
        doc.addBond(fe.id, o.id, 1);
        doc.addBond(na[k].id, o.id, 1, 'ionic');
      }
      return fe.id;
    });
    const c = countElectrons(doc, fe).find((x) => x.metal === fe)!;
    expect([c.oxidation, c.dn]).toEqual([6, 2]);
  });

  it('reads a bridging oxide between unlike metals the same whatever order they were drawn in', () => {
    // Fe²⁺–O⁻–Fe³⁺ (net +4 over two irons and an oxide, O²⁻ by the IUPAC ionic approximation, Karen
    // et al., Pure Appl. Chem. 2016, 88, 831): Fe(III) and Fe(III) either way
    for (const first of [2, 3]) {
      const doc = new Doc();
      const ids = doc.edit('fe', () => {
        const a = doc.addAtom(0, 0, 26, { charge: first }), b = doc.addAtom(40, 0, 26, { charge: 5 - first });
        const o = doc.addAtom(20, 10, 8, { charge: -1 });
        doc.addBond(a.id, o.id, 1); doc.addBond(b.id, o.id, 1);
        return a.id;
      });
      const cs = countElectrons(doc, ids);
      expect(cs.map((c) => c.oxidation)).toEqual([3, 3]);
    }
    // a μ₃-oxide on Mn²⁺ and two Fe²⁺ (X, X and L): all three stay M(II) in either order
    for (const order of [[25, 26, 26], [26, 26, 25]]) {
      const doc = new Doc();
      const first = doc.edit('m3', () => {
        const o = doc.addAtom(0, 0, 8, { charge: -2 });
        const ms = order.map((z, k) => doc.addAtom(30 * Math.cos(k * 2), 30 * Math.sin(k * 2), z, { charge: 2 }));
        for (const m of ms) doc.addBond(m.id, o.id, 1);
        return ms[0].id;
      });
      expect(countElectrons(doc, first).map((c) => c.oxidation), order.join()).toEqual([2, 2, 2]);
    }
    // two neutral Fe on an O⁻, one of them with a Cl: Fe(I) and Fe(I) in either order
    for (const clFirst of [false, true]) {
      const doc = new Doc();
      const first = doc.edit('fe', () => {
        const mk = (cl: boolean) => { const m = doc.addAtom(cl ? 0 : 40, 0, 26); if (cl) doc.addBond(m.id, doc.addAtom(-20, 0, 17).id, 1); return m; };
        const a = mk(clFirst), b = mk(!clFirst);
        const o = doc.addAtom(20, 10, 8, { charge: -1 });
        doc.addBond(a.id, o.id, 1); doc.addBond(b.id, o.id, 1);
        return a.id;
      });
      expect(countElectrons(doc, first).map((c) => c.oxidation)).toEqual([1, 1]);
    }
  });

  it('reads no part of a bridging oxide\'s charge as away from the metals', () => {
    // Fe³⁺–O²⁻–Fe³⁺: the oxide's charge is shared, one to each iron, Fe(III) and Fe(III) (Karen et
    // al., 2016, as above); none of it is out on a ligand's arm
    const doc = new Doc();
    const fe = doc.edit('fe', () => {
      const a = doc.addAtom(0, 0, 26, { charge: 3 }), b = doc.addAtom(40, 0, 26, { charge: 3 });
      const o = doc.addAtom(20, 10, 8, { charge: -2 });
      doc.addBond(a.id, o.id, 1); doc.addBond(b.id, o.id, 1);
      return a.id;
    });
    const cs = countElectrons(doc, fe);
    expect(cs.map((c) => c.oxidation)).toEqual([3, 3]);
    expect(cs.flatMap((c) => c.notes).join(' ')).not.toMatch(/away from the metal/);
  });
});
