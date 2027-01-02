// @vitest-environment jsdom
//
// Map Atoms and Clear Atom Map with atoms that have a number of their own: hidden ones, which files often carry on every atom,
// and shown ones that happen to equal the map number.

import { describe, expect, it } from 'vitest';
import { Doc, type Atom } from '../src/model';
import { applyAtomMap, clearAtomMap, type AtomMap } from '../src/morph/atom-map';
import { expandBetween } from '../src/chem/expand-bridge';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';

const LOOK = { numbers: true, colours: false, bonds: false };
/** Ethanol's three heavy atoms, each with what is given for it, and a map that numbers them 1, 2 and 3. */
function ethanol(own: Partial<Atom>[]): { doc: Doc; ids: number[]; map: AtomMap } {
  const doc = new Doc();
  const ids = doc.edit('Draw', () => {
    const made = [6, 6, 8].map((z, i) => doc.addAtom(20 + 12 * i, 20 + 7 * (i % 2), z, own[i] ?? {}).id);
    doc.addBond(made[0], made[1]); doc.addBond(made[1], made[2]);
    return made;
  });
  return { doc, ids, map: { numbers: new Map(ids.map((id, i) => [id, i + 1])), made: [], broken: [], steps: 1, unmatched: 0, errors: [] } as unknown as AtomMap };
}
const numbers = (doc: Doc) => [...doc.atoms.values()].map((a) => [a.atomNumber ?? null, !!a.showNumber]);
const reopened = (doc: Doc) => { doc.source = null; return readCdxml(writeCdxml(doc)).doc; };
const mapped = (own: Partial<Atom>[], look = LOOK) => { const e = ethanol(own); e.doc.edit('Map Atoms', () => { applyAtomMap(e.doc, e.map, look); }); return e; };

describe('an atom\'s own number and the atom map', () => {
  const HIDDEN = [{ atomNumber: '7' }, { atomNumber: '2' }, {}], WERE = [['7', false], ['2', false], [null, false]];
  it('Map Atoms shows its numbers over hidden ones, and Clear Atom Map gives those back', () => {
    const { doc } = mapped(HIDDEN);
    expect(numbers(doc)).toEqual([['1', true], ['2', true], ['3', true]]);
    // mapped again, saved and opened in between: still the first ones
    const back = reopened(doc);
    back.edit('Map Atoms', () => { applyAtomMap(back, { ...ethanol([]).map, numbers: new Map([...back.atoms.keys()].map((id, i) => [id, 3 - i])) }, LOOK); });
    expect(numbers(back)).toEqual([['3', true], ['2', true], ['1', true]]);
    for (const d of [doc, back, reopened(back)]) {
      d.edit('Clear Atom Map', () => { clearAtomMap(d); });
      expect(numbers(d)).toEqual(WERE);
      expect([...d.atoms.values()].some((a) => a.mapNo || a.ownNumber)).toBe(false);
    }
  });
  it('Clear Atom Map keeps a shown number that equals the map number', () => {
    const { doc } = mapped([{ atomNumber: '1', showNumber: true }, { atomNumber: '5', showNumber: true }]);
    expect(numbers(doc)).toEqual([['1', true], ['5', true], ['3', true]]);
    for (const d of [reopened(doc), doc]) {
      d.edit('Clear Atom Map', () => { clearAtomMap(d); });
      expect(numbers(d)).toEqual([['1', true], ['5', true], [null, false]]);
    }
  });
  it('a map put on without its numbers leaves the atoms\' own as they are', () => {
    const own = [{ atomNumber: '1' }, { atomNumber: '2', showNumber: true }, {}];
    const { doc } = mapped(own, { ...LOOK, numbers: false });
    const were = [['1', false], ['2', true], [null, false]];
    expect(numbers(doc)).toEqual(were);
    doc.edit('Clear Atom Map', () => { clearAtomMap(doc); });
    expect(numbers(doc)).toEqual(were);
  });
  it('Expand Label takes the map number, the number that shows it and the hidden one to the same atom', () => {
    // CONH between a carbon and a longer chain, whichever side the chain is on: all of them belong to the C, the label's first atom
    for (const [left, right] of [[1, 3], [3, 1]]) {
      const doc = new Doc();
      const id = doc.edit('Draw', () => {
        const row = Array.from({ length: left + 1 + right }, (_, i) => doc.addAtom(20 + 12 * i, 20 + 7 * (i % 2), 6, i === left ? { label: 'CONH', atomNumber: '7' } : {}).id);
        row.slice(1).forEach((x, i) => doc.addBond(row[i], x));
        return row[left];
      });
      doc.edit('Map Atoms', () => { applyAtomMap(doc, { numbers: new Map([...doc.atoms.keys()].map((x, i) => [x, i + 1])), made: [], broken: [], steps: 1, unmatched: 0, errors: [] } as unknown as AtomMap, LOOK); });
      const no = doc.atoms.get(id)!.mapNo;
      doc.edit('Expand Label', () => { expect(expandBetween(doc, id).length).toBeGreaterThan(2); });
      const has = (d: Doc) => [...d.atoms.values()].filter((a) => a.atomNumber === String(no) || a.mapNo === no).map((a) => [a.z, a.atomNumber, a.mapNo]);
      expect(has(doc), `${left} ${right}`).toEqual([[6, String(no), no]]);
      doc.edit('Clear Atom Map', () => { clearAtomMap(doc); });
      expect([...doc.atoms.values()].filter((a) => a.atomNumber !== undefined).map((a) => [a.z, a.atomNumber, !!a.showNumber]), `${left} ${right}`).toEqual([[6, '7', false]]);
    }
  });
  it('Expand Label takes a number of a label that is not mapped to its first atom too', () => {
    for (const [left, right] of [[1, 3], [3, 1]]) {
      const doc = new Doc();
      const id = doc.edit('Draw', () => {
        const row = Array.from({ length: left + 1 + right }, (_, i) => doc.addAtom(20 + 12 * i, 20 + 7 * (i % 2), 6, i === left ? { label: 'CONH', atomNumber: '7', showNumber: true } : {}).id);
        row.slice(1).forEach((x, i) => doc.addBond(row[i], x));
        return row[left];
      });
      doc.edit('Expand Label', () => { expandBetween(doc, id); });
      expect([...doc.atoms.values()].filter((a) => a.atomNumber !== undefined || a.showNumber).map((a) => [a.z, a.atomNumber, a.showNumber]), `${left} ${right}`).toEqual([[6, '7', true]]);
    }
  });
});
