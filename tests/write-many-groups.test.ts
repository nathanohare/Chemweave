// @vitest-environment jsdom
//
// Saving a large drawing with many abbreviations (chemweavecoordinators #666): the molfile, Marvin,
// CML and Ketcher writers take time that grows with the drawing, not with its square.

import { beforeAll, describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { writeCmlFile, writeKetFile, writeMolFile, writeMrvFile } from '../src/io/chem-formats';

/** A chain of `n` carbons, each with an OMe label and an NH label on it (3n atoms, n·2 of them labels). */
function chain(n: number): Doc {
  const doc = new Doc();
  doc.edit('build', () => {
    let prev = -1;
    for (let i = 0; i < n; i++) {
      const c = doc.addAtom(i * 20, 0, 6).id;
      if (prev >= 0) doc.addBond(prev, c, 1);
      doc.addBond(c, doc.addAtom(i * 20, 20, 8, { label: 'OMe' }).id, 1);
      doc.addBond(c, doc.addAtom(i * 20, -20, 7, { label: 'NH' }).id, 1);
      prev = c;
    }
  });
  return doc;
}

describe('saving a drawing with thousands of abbreviations (chemweavecoordinators #666)', () => {
  // (built before the tests, not while the file is collected, and outside the timed part)
  let doc: Doc;
  beforeAll(() => { doc = chain(8000); }, 120000);
  // (before: each atom's and each abbreviation's bonds were found by going through every bond, 15
  // to 45 s for each of these; now about 1 s)
  for (const [name, write] of [['molfile', writeMolFile], ['Marvin', writeMrvFile], ['CML', writeCmlFile], ['Ketcher', writeKetFile]] as const) {
    it(`writes it as a ${name} file in linear time`, () => {
      const t = performance.now();
      const { text } = write(doc);
      const took = performance.now() - t;
      expect(text.length).toBeGreaterThan(8000 * 50);
      expect(took).toBeLessThan(6000);
    }, 120000);
  }
});
