// @vitest-environment jsdom
//
// Places that match atoms between two drawings tell isotopes apart (coordinators #390): Lock
// Layout Items takes off only exact copies of the layout's atoms, and Morph pairs structures by
// element, label and isotope. Values are the test's own drawings (no chemistry values).

import { describe, it, expect } from 'vitest';
import { Doc } from '../src/model';
import { Deck } from '../src/deck/deck';
import { morphKey } from '../src/deck/playback';

describe('isotopes in slide matching (coordinators #390)', () => {
  it('Lock Layout Items keeps an atom the slide turned into another isotope', () => {
    const d = Deck.blank(new Doc());
    d.attach();
    d.addSlide('title-content');
    d.openMasterView();
    d.go(0);
    d.host.edit('Atom', () => { d.host.addAtom(100, 100, 8); });
    d.closeMasterView();
    d.setOwnItems([1], true);
    const slide = d.docOf(1);
    const copy = [...slide.atoms.values()].find((a) => a.z === 8)!;
    expect(copy).toBeTruthy();
    d.go(1);
    d.host.edit('Isotope', () => { d.host.updateAtom([...d.host.atoms.values()].find((a) => a.z === 8)!.id, { isotope: 18 }); });
    d.setOwnItems([1], false);
    expect([...d.docOf(1).atoms.values()].filter((a) => a.z === 8 && a.isotope === 18)).toHaveLength(1);
  });
  it('Lock Layout Items keeps an atom the slide gave a charge or radical', () => {
    for (const change of [{ charge: -1 }, { radical: 'doublet' as const }]) {
      const d = Deck.blank(new Doc());
      d.attach();
      d.addSlide('title-content');
      d.openMasterView();
      d.go(0);
      d.host.edit('Atom', () => { d.host.addAtom(100, 100, 8); });
      d.closeMasterView();
      d.setOwnItems([1], true);
      d.go(1);
      d.host.edit('Change', () => { d.host.updateAtom([...d.host.atoms.values()].find((a) => a.z === 8)!.id, change); });
      d.setOwnItems([1], false);
      expect([...d.docOf(1).atoms.values()].filter((a) => a.z === 8)).toHaveLength(1);
    }
  });
  it.each([
    { field: 'isotope', patch: { isotope: 18 } },
    { field: 'charge', patch: { charge: 1 } },
    { field: 'radical', patch: { radical: 'doublet' as const } },
    { field: 'element', patch: { z: 7 } },
    { field: 'label', patch: { label: 'OH' } },
  ])('Lock Layout Items keeps the whole structure after an edit to its $field', ({ patch }) => {
    // Ethanol and ethane: PubChem CIDs 702 and 6324. Oxygen-18: NIST,
    // Atomic Weights and Isotopic Compositions for Oxygen. Element numbers: IUPAC Periodic Table.
    const d = Deck.blank(new Doc());
    d.attach();
    d.addSlide('title-content');
    d.openMasterView();
    d.go(0);
    d.host.edit('Draw', () => {
      const c1 = d.host.addAtom(100, 100);
      const c2 = d.host.addAtom(114, 100);
      const o = d.host.addAtom(128, 100, 8);
      d.host.addBond(c1.id, c2.id);
      d.host.addBond(c2.id, o.id);
      const a = d.host.addAtom(100, 200);
      const b = d.host.addAtom(114, 200);
      d.host.addBond(a.id, b.id);
    });
    d.closeMasterView();
    expect(d.setOwnItems([1], true)).toBe(1);
    d.go(1);
    const oxygen = [...d.host.atoms.values()].find((a) => a.z === 8)!;
    const edited = d.host.fragmentOf(oxygen.id);
    d.host.edit('Change Atom', () => d.host.updateAtom(oxygen.id, patch));
    const before = d.host.contents();
    expect(d.setOwnItems([1], false)).toBe(1);
    const after = d.host.contents();
    expect(after.atoms).toEqual(before.atoms.filter((a) => edited.has(a.id)));
    expect(after.bonds).toEqual(before.bonds.filter((b) => edited.has(b.a1) && edited.has(b.a2)));
    expect(d.undo()).toBe(true);
    expect(d.slides[1].ownItems).toBe(true);
    expect(d.host.contents()).toEqual(before);
    expect(d.redo()).toBe(true);
    expect(d.slides[1].ownItems).toBeUndefined();
    expect(d.host.contents()).toEqual(after);
  });
  it.each(['change its attachment point', 'change its stereo group', 'give it a map number'])('Lock Layout Items keeps a structure after you %s (cross-check of the outside-review fixes)', (how) => {
    // Bromoethane, CH3CH2Br (PubChem CID 6332), with a wavy attachment point on the CH3 end
    const d = Deck.blank(new Doc());
    d.attach();
    d.addSlide('title-content');
    d.openMasterView();
    d.go(0);
    d.host.edit('Draw', () => {
      const c1 = d.host.addAtom(100, 100);
      const c2 = d.host.addAtom(114, 100);
      const br = d.host.addAtom(128, 100, 35);
      const star = d.host.addAtom(86, 100, 0, { attach: 'Wavy' });
      d.host.addBond(star.id, c1.id);
      d.host.addBond(c1.id, c2.id);
      d.host.addBond(c2.id, br.id);
    });
    d.closeMasterView();
    expect(d.setOwnItems([1], true)).toBe(1);
    d.go(1);
    const atoms = [...d.host.atoms.values()];
    const star = atoms.find((a) => a.attach)!, c2 = atoms.find((a) => a.z === 6 && a.x > 110)!;
    d.host.edit('Edit', () => {
      if (how === 'change its attachment point') d.host.updateAtom(star.id, { attach: 'Unspecified', attachNum: 1 });
      else if (how === 'change its stereo group') d.host.updateAtom(c2.id, { enhStereo: { type: 'or', group: 1 } });
      else d.host.updateAtom(c2.id, { mapNo: 3 });
    });
    const before = d.host.contents();
    expect(d.setOwnItems([1], false)).toBe(1);
    expect(d.host.contents().atoms).toEqual(before.atoms);
    expect(d.host.contents().bonds).toEqual(before.bonds);
  });
  it('Lock Layout Items keeps a ring whose variable attachment point went with its substituent (cross-check of the outside-review fixes)', () => {
    // Bromobenzene (PubChem CID 7961) drawn with the Br on a variable attachment point round the ring
    const d = Deck.blank(new Doc());
    d.attach();
    d.addSlide('title-content');
    d.openMasterView();
    d.go(0);
    d.host.edit('Draw', () => {
      const r = Array.from({ length: 6 }, (_, i) => d.host.addAtom(100 + 14 * Math.cos((i * Math.PI) / 3), 100 + 14 * Math.sin((i * Math.PI) / 3)).id);
      r.forEach((a, i) => d.host.addBond(a, r[(i + 1) % 6], i % 2 ? 1 : 2));
      const p = d.host.addAtom(100, 100, 0, { multi: [r[1], r[2]], variable: true, ringOf: r }).id;
      d.host.addBond(p, d.host.addAtom(107, 130, 35).id);
    });
    d.closeMasterView();
    expect(d.setOwnItems([1], true)).toBe(1);
    d.go(1);
    const br = [...d.host.atoms.values()].find((a) => a.z === 35)!;
    d.host.edit('Delete', () => d.host.removeAtom(br.id));
    expect([...d.host.atoms.values()].some((a) => a.multi)).toBe(false);
    const before = d.host.contents();
    expect(before.atoms).toHaveLength(6);
    expect(d.setOwnItems([1], false)).toBe(1);
    expect(d.host.contents().atoms).toEqual(before.atoms);
  });
  it('Morph keys of two structures that differ only in an isotope differ', () => {
    const key = (iso: number, more: Record<string, unknown> = {}) => {
      const doc = new Doc();
      let ids: number[] = [];
      doc.edit('Draw', () => {
        const c = doc.addAtom(0, 0, 6);
        const o = doc.addAtom(14.4, 0, 8, { ...(iso ? { isotope: iso } : {}), ...more });
        doc.addBond(c.id, o.id, 1);
        ids = [c.id, o.id];
      });
      return morphKey(doc, { kind: 'drawing', sel: { atoms: new Set(ids), bonds: new Set(doc.bonds.keys()), arrows: new Set(), captions: new Set(), shapes: new Set() } }).key;
    };
    expect(key(18)).not.toBe(key(0));
    expect(key(0, { charge: -1 })).not.toBe(key(0));
    expect(key(0, { radical: 'doublet' })).not.toBe(key(0));
  });
});
