// The chemistry sweep's resonance, lone pairs and Electron Count findings (coordinators #2975):
// what a ligand's name stands for, what a label that writes a whole salt counts, a nitrosyl drawn
// N≡O, ligand types set by hand that outlived the name they were set under, and what Practice
// Resonance Structures takes and says. Each test failed before its fix, but for the two marked as
// guards, which hold a reading the fixes must leave alone.

import { describe, expect, it } from 'vitest';
import { countElectrons, ligandKey } from '../src/chem/electrons';
import { resonanceOf, type Resonance } from '../src/chem/resonance';
import { checkAttempt } from '../src/chem/resonance-check';
import { Doc, PARTIAL, type Bond } from '../src/model';

const L = new Doc().style.bondLength, minus = { charge: -1 };
type At = [x: number, y: number, z?: number, more?: object];
/** Atoms in bond lengths; bonds by the atoms' places in the list. */
function build(atoms: At[], bonds: [number, number, number?, Bond['display']?][], doc = new Doc()): Doc {
  doc.edit('Draw', () => {
    const ids = atoms.map(([x, y, z = 6, more = {}]) => doc.addAtom(200 + x * L, 200 + y * L, z, more).id);
    for (const [a, b, order = 1, display = 'solid'] of bonds) doc.addBond(ids[a], ids[b], order, display);
  });
  return doc;
}
const res = (doc: Doc): Resonance => { const r = resonanceOf(doc, doc.atoms.keys()); if (typeof r === 'string') throw new Error(r); return r; };
const check = (from: Doc, to: Doc) => checkAttempt(res(from), to, new Map([...from.atoms.keys()].map((id, k) => [id, [...to.atoms.keys()][k]])));
/** One metal drawn with what `draw` puts round it, and its count. */
const counted = (draw: (doc: Doc) => number) => {
  const doc = new Doc();
  let metal = 0;
  doc.bulk(() => { metal = draw(doc); });
  return countElectrons(doc, metal);
};
const shown = (c: ReturnType<typeof countElectrons>[number]) => `${c.symbol}(${c.oxidation})/${c.electrons}`;

describe('a ring ligand\u2019s name over a group that hangs its ring off another atom', () => {
  it('is no \u03b75 ring: the ring has to hold the atom the bond is on', () => {
    // (ferrocene's rings are η⁵-C5H5, each an L₂X ligand of five electrons; a phosphine is one L
    // whatever hangs off it. Crabtree, The Organometallic Chemistry of the Transition Metals, 6th
    // ed., ch. 2 and 5)
    const on = (group: string) => counted((doc) => {
      const m = doc.addAtom(0, 0, 46);
      doc.addBond(m.id, doc.addAtom(20, 0, 15, { label: 'Cp', group }).id);
      return m.id;
    })[0];
    // (a cyclopentadienide on a phosphine, bonded through the phosphorus: a phosphine is a two-
    // electron donor whatever it carries. Crabtree, ibid., ch. 4; the group is written from the
    // atom the bond is on)
    const pendant = on('P(C)(C)C[C-]1C=CC=C1');
    expect(pendant.ligands.map((r) => `${r.name}:${r.type}`)).toEqual(['Cp:L']);
    // (the ring itself, joined by a ring carbon, is the η⁵ ligand it is named as, L₂X: Crabtree,
    // ibid., ch. 5)
    const ring = on('[CH-]1C=CC=C1');
    expect(ring.ligands.map((r) => `${r.name}:${r.type}:${r.hapto ?? 0}`)).toEqual(['Cp:L2X:5']);
  });
});

describe('a label that writes a whole salt', () => {
  it('counts its complex as written, and says that what is drawn on it is left out', () => {
    // (hexachloroplatinic acid, H₂[PtCl₆]: the platinum(IV) of [PtCl₆]²⁻ has six chlorides and 18
    // electrons, and the salt's complex is complete as the label writes it. Greenwood and Earnshaw,
    // Chemistry of the Elements, 2nd ed., ch. 27)
    const c = counted((doc) => {
      const salt = doc.addAtom(0, 0, 78, { label: 'H2[PtCl6]' });
      doc.addBond(doc.addAtom(30, 0, 7, { label: 'NH3' }).id, salt.id, 1, 'dative');
      return salt.id;
    })[0];
    expect([shown(c), c.ligands.length]).toEqual(['Pt(4)/18', 1]);
    expect(c.notes.join(' ')).toContain('is full already, so what is drawn on it is not counted');
  });
  it('still counts what is drawn on a salt whose complex is not full (a guard)', () => {
    // ([Rh(cod)]BF4 is a precursor: its rhodium(I) has 12 electrons with the diene alone, and a
    // phosphine drawn on it is a ligand of its own, as in [Rh(cod)(PPh3)]BF4. Crabtree, The
    // Organometallic Chemistry of the Transition Metals, 6th ed., ch. 2)
    const c = counted((doc) => {
      const salt = doc.addAtom(0, 0, 45, { label: '[Rh(cod)]BF4' });
      doc.addBond(doc.addAtom(30, 0, 15, { label: 'PPh3' }).id, salt.id);
      return salt.id;
    })[0];
    expect([shown(c), c.ligands.map((r) => r.name).join()]).toEqual(['Rh(1)/14', 'cod,PPh3']);
    expect(c.notes.join(' ')).not.toContain('not counted');
  });
});

describe('a nitrosyl drawn with a triple bond to its oxygen', () => {
  it('is the linear one, LX, on its own and over three metals alike', () => {
    // (a linear nitrosyl gives three electrons, LX, and a bent one gives one, X. Crabtree, The
    // Organometallic Chemistry of the Transition Metals, 6th ed., ch. 4)
    const one = (order: number) => counted((doc) => {
      const m = doc.addAtom(0, 0, 27);
      const n = doc.addAtom(0, 30, 7), o = doc.addAtom(0, 50, 8);
      doc.addBond(n.id, o.id, order);
      doc.addBond(m.id, n.id);
      for (let i = 0; i < 3; i++) doc.addBond(m.id, doc.addAtom(20 * i, -30, 6, { label: 'CO' }).id);
      return m.id;
    })[0];
    // (Co(CO)3(NO), 18 electrons: cobalt's 9, two from each of three carbonyls and three from the
    // linear nitrosyl. Crabtree, ibid., ch. 2 and 4; a bent one gives one electron, so 16)
    expect([shown(one(3)), shown(one(2))]).toEqual(['Co(1)/18', 'Co(1)/16']);
    expect(one(3).ligands.map((r) => r.type)).toContain('LX');
    // (a capping nitrosyl over three metals gives its three electrons, one to each: ibid., ch. 4)
    const caps = (order: number) => counted((doc) => {
      const n = doc.addAtom(0, 30, 7), o = doc.addAtom(0, 50, 8);
      doc.addBond(n.id, o.id, order);
      let first = 0;
      for (let i = 0; i < 3; i++) {
        const m = doc.addAtom(30 * i, 0, 27);
        if (!i) first = m.id;
        doc.addBond(m.id, n.id);
        for (const y of [-30, -50]) doc.addBond(m.id, doc.addAtom(30 * i, y, 6, { label: 'CO' }).id);
      }
      return first;
    })[0];
    // (each of the three cobalts has two carbonyls and a third of the nitrosyl: 9 + 4 + 1)
    expect([shown(caps(3)), shown(caps(2))]).toEqual(['Co(1)/14', 'Co(1)/14']);
    // (and one typed N≡O is read as the same ligand as a typed NO)
    const typed = (label: string) => counted((doc) => {
      const m = doc.addAtom(0, 0, 27);
      doc.addBond(m.id, doc.addAtom(0, 30, 7, { label }).id);
      for (let i = 0; i < 3; i++) doc.addBond(m.id, doc.addAtom(20 * i, -30, 6, { label: 'CO' }).id);
      return m.id;
    })[0];
    expect(shown(typed('N≡O'))).toBe(shown(typed('NO')));
  });
});

describe('a ligand type set by hand before the ligand\u2019s name changed', () => {
  it('is found again by the name it was set under', () => {
    // (a type set by hand is kept by the ligand's name and the type worked out for it, so a ligand
    // read under another name since loses it. Green's classes: Green, J. Organomet. Chem. 1995,
    // 500, 127)
    const withTypes = (label: string, types: Record<string, string>) => counted((doc) => doc.addAtom(0, 0, label.startsWith('Ru') ? 44 : 42, { label, ecount: { types } }).id)[0];
    // (a disulfide ligand, S₂²⁻, which binds a metal side-on as one ligand of two X: Greenwood and
    // Earnshaw, Chemistry of the Elements, 2nd ed., ch. 15, on the polysulfides. Its two sulfurs
    // were an S each here before they were read as one S₂)
    for (const key of ['S|X', 'S|X2', 'S2|X2']) {
      const set = withTypes('[MoO(S2)2]2-', { [key]: 'L' });
      expect(set.ligands.map((r) => `${r.name}:${r.type}`), key).toContain('S2:L');
    }
    // (Grubbs' first-generation catalyst, RuCl₂(=CHPh)(PCy₃)₂, a 16-electron ruthenium(II)
    // alkylidene: Grubbs, Handbook of Metathesis, Wiley 2003, vol. 1; its alkylidene was named with
    // the = it is written with before)
    const grubbs = withTypes('Ru(=CHPh)Cl2(PCy3)2', { '=CHPh|X2': 'L' });
    expect(grubbs.ligands.map((r) => `${r.name}:${r.type}`)).toContain('CHPh:L');
    // (and an open chain kept under the name Cp, which counted as a Cp, L₂X, until it was read by
    // the group it keeps. The group below is a penta-1,3-dien-1-yl anion, joined to the metal by
    // its carbanion, one X: Crabtree, The Organometallic Chemistry of the Transition Metals, 6th
    // ed., ch. 5)
    const cp = counted((doc) => {
      const m = doc.addAtom(0, 0, 26, { ecount: { types: { 'Cp|L2X': 'L2X' } } });
      doc.addBond(m.id, doc.addAtom(0, 20, 6, { label: 'Cp', group: '[CH-]=CC=CC' }).id);
      return m.id;
    })[0];
    expect(cp.ligands.map((r) => `${ligandKey(r)}:${r.type}`)).toEqual(['Cp|L2X:L2X']);
  });
  it('is still kept apart from another ligand of the same name (a guard, right before too)', () => {
    // (palladium(II) acetate as a dimer: each metal has two bridging acetates and a terminal one.
    // A bridging acetate gives one metal its X and the other its lone pair, so its L row is not the
    // terminal ligand's X row, and a type set for the terminal one is not the bridge's. Crabtree,
    // The Organometallic Chemistry of the Transition Metals, 6th ed., ch. 4)
    const dimer = (types?: Record<string, string>) => {
      const doc = new Doc();
      let first = 0;
      doc.bulk(() => {
        const p1 = doc.addAtom(0, 0, 46, types ? { ecount: { types } } : {}), p2 = doc.addAtom(40, 0, 46);
        first = p1.id;
        for (const y of [20, -20]) { const br = doc.addAtom(20, y, 8, { label: 'OAc' }); doc.addBond(p1.id, br.id); doc.addBond(p2.id, br.id); }
        for (const p of [p1, p2]) doc.addBond(p.id, doc.addAtom(p.x, 40, 8, { label: 'OAc' }).id);
      });
      const c = countElectrons(doc, first)[0];
      return `${shown(c)} ${c.ligands.map((r) => `${r.name}:${r.type}`).join()}`;
    };
    expect(dimer()).toBe('Pd(2)/14 OAc:L,OAc:X');
    // (the type set for the terminal acetate reaches that one only)
    expect(dimer({ 'OAc|X': 'L2X' })).toBe('Pd(2)/22 OAc:L,OAc:L2X');
  });
});

describe('a resonance answer that leaves the sides of a double bond unsaid', () => {
  it('is refused, whether the wavy bond is on that bond or beside it', () => {
    // ((E)-but-2-enoate: resonance moves electrons only, so E stays E. IUPAC Gold Book,
    // "resonance"; IUPAC, Nomenclature of Organic Chemistry (2013), P-93.4 for E and Z)
    const made = (moved: boolean, on: Bond['display'] = 'solid', beside: Bond['display'] = 'solid'): Doc => build(
      [[0, 0], [1, 0.5], [2, 0], [3, 0.5], [3.5, 1.37, 8, moved ? minus : {}], [3.5, -0.37, 8, moved ? {} : minus]],
      [[0, 1, 1, beside], [1, 2, 2, on], [2, 3], [3, 4, moved ? 1 : 2], [3, 5, moved ? 2 : 1]]);
    // (the other carboxylate, drawn as it was, is one of the two equivalent structures)
    expect(check(made(false), made(true))).toMatchObject({ ok: true });
    for (const where of ['on', 'beside'] as const) {
      const said = check(made(false), made(true, where === 'on' ? 'wavy' : 'solid', where === 'beside' ? 'wavy' : 'solid'));
      expect(said.ok, where).toBe(false);
      expect(said.text, where).toContain('which side the groups');
    }
  });
});

describe('an answer Practice can\u2019t read', () => {
  it('is told what stands in the way, a label there or not', () => {
    // (acetate: its two oxygens are alike, and its two structures equivalent. Clayden, Greeves and
    // Warren, Organic Chemistry, 2nd ed., ch. 7)
    const acetate = (moved: boolean, first: object = {}, order = 1): Doc => build(
      [[0, 0, 6, first], [1, 0], [1.5, 0.87, 8, moved ? minus : {}], [1.5, -0.87, 8, moved ? {} : minus]],
      [[0, 1, order], [1, 2, moved ? 1 : 2], [1, 3, moved ? 2 : 1]]);
    expect(check(acetate(false), acetate(true))).toMatchObject({ ok: true });
    // (a bond drawn as a partial one says no number of electrons, as a dative or ionic bond doesn't)
    expect(check(acetate(false), acetate(true, {}, PARTIAL)).text).toContain('partial bond');
    // (a carbon with two unpaired electrons is named whether it carries a label or not)
    expect(check(acetate(false), acetate(true, { radical: 'triplet' })).text).toContain('two unpaired electrons');
    const labelled = check(acetate(false, { label: 'CH2' }), acetate(true, { label: 'CH2', radical: 'triplet' }));
    expect(labelled.text).toContain('two unpaired electrons');
  });
  it('is not told to leave a dative or ionic bond out, which would break a single bond', () => {
    // (an amine–borane adduct, such as H₃N–BF₃, drawn with its charges; a drawing with the arrow
    // instead says nothing of its electrons. Contributing structures differ in where the electrons
    // are, not in which atoms are bonded: Clayden, Greeves and Warren, Organic Chemistry, 2nd ed.,
    // ch. 7)
    const adduct = (moved: boolean, display: Bond['display']): Doc => build(
      [[0, 0, 7, display === 'solid' ? { charge: 1 } : {}], [1, 0], [1.5, 0.87, 8, moved ? minus : {}], [1.5, -0.87, 8, moved ? {} : minus],
        [-1, 0, 5, display === 'solid' ? minus : {}], [-1.5, 0.87, 9], [-1.5, -0.87, 9], [-2, 0, 9]],
      [[0, 1], [1, 2, moved ? 1 : 2], [1, 3, moved ? 2 : 1], [0, 4, 1, display], [4, 5], [4, 6], [4, 7]]);
    for (const display of ['dative', 'ionic'] as const) {
      const said = check(adduct(false, 'solid'), adduct(true, display));
      expect(said.ok, display).toBe(false);
      expect(said.text, display).toContain('Draw it as a single bond with its charges.');
      expect(said.text, display).not.toContain('leave it out');
    }
  });
});
