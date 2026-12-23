// @vitest-environment jsdom
//
// Small leftovers: axial labels in ChemDraw files, the word at the caret (coordinators #1981, #2010).

import { expect, it } from 'vitest';
import { Doc } from '../src/model';
import { writeCdxml } from '../src/io/cdxml-write';
import { readCdxml } from '../src/io/cdxml';
import { letterRunAt } from '../src/document/document';

it('a chiral axis is written to a ChemDraw file as its label, not as a descriptor the format does not have', () => {
  // (BS is U, N, E or Z and AS is U, N, R, S, r, s or u: CDX SDK, Bond_CIPStereochemistry and Atom_CIPStereochemistry)
  const written = (descriptor: string) => {
    const doc = new Doc();
    const bond = doc.edit('Draw', () => { const p = doc.addAtom(0, 0).id, q = doc.addAtom(14, 0).id; return doc.addBond(p, q, 1).id; });
    doc.edit('Show', () => doc.updateBond(bond, { showStereo: true }));
    doc.stereo = { atom: () => null, bond: () => descriptor };
    const text = writeCdxml(doc), b = new DOMParser().parseFromString(text, 'application/xml').querySelector('b')!;
    return { bs: b.getAttribute('BS'), label: b.querySelector('s')?.textContent, again: [...readCdxml(text).doc.bonds.values()][0].stereoLabel?.text };
  };
  for (const d of ['Ra', 'Sa', 'M', 'P']) expect(written(d)).toEqual({ bs: null, label: `(${d})`, again: `(${d})` });
  expect(written('E')).toEqual({ bs: 'E', label: '(E)', again: '(E)' });
});

it('the word at the cursor takes in accents typed as characters of their own', () => {
  // (e and U+0301, COMBINING ACUTE ACCENT: The Unicode Standard, Combining Diacritical Marks)
  const text = 'the re\u0301sume\u0301 now';
  for (const at of [4, 6, 7, 12]) expect(letterRunAt(text, at)).toEqual([4, 12]);
  expect(letterRunAt('a  b', 2)).toEqual([2, 2]);
});
