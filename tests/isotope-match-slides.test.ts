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
