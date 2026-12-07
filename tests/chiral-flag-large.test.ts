// A chiral flag on a very large structure: the flag's owner, each atom's flag and the flag's place
// are worked out without spreading the structure's atoms into Math.min or Math.max, which
// overflows the stack past about 125,000 values (src/io/min-max.ts).

import { beforeAll, describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { addChiralFlag, flagOwners, flagPin, flagsByAtom, structureFlag } from '../src/chem/chiral-flag';

describe('a chiral flag on a structure of 300,000 atoms', () => {
  const n = 300_000;
  const ids: number[] = [];
  let doc: Doc;
  let flag: number;
  let first: number;
  beforeAll(() => {
    doc = new Doc();
    doc.edit('build', () => {
      for (let i = 0; i < n; i++) {
        ids.push(doc.addAtom(i * 20, (i % 2) * 10, 6).id);
        if (i) doc.addBond(ids[i - 1], ids[i], 1);
      }
      // (a flag stuck to the last atom, made directly, so each check below stands on its own)
      const box = { x1: n * 20, y1: 30, x2: n * 20 + 20, y2: 44 };
      flag = doc.addShape({ kind: 'symbol', symbol: 'Absolute', ...box, pin: flagPin(doc, box, ids[n - 1]) }).id;
    });
    first = Math.min(ids[0], ids[n - 1]);
  }, 60000);

  it('finds the structure that owns the flag', () => {
    expect(flagOwners(doc).get(first)?.id).toBe(flag);
    expect(structureFlag(doc, [ids[n - 1]])?.id).toBe(flag);
  }, 60000);

  it('gives every atom its structure\'s flag', () => {
    const byAtom = flagsByAtom(doc, [ids[n - 1]], new Map([[first, doc.shapes.get(flag)!]]));
    expect(byAtom.size).toBe(n);
    expect(byAtom.get(ids[0])).toEqual({ flag: 'Absolute', frag: first });
  }, 60000);

  it('places a new flag below and to the right of the structure', () => {
    let made: number | null = null;
    doc.edit('flag', () => { made = addChiralFlag(doc, ids, 'Relative', () => 20); });
    expect(made).not.toBeNull();
    const s = doc.shapes.get(made!)!;
    // (the right edge sits 0.3 bond lengths past the rightmost atom, at x = (n - 1) * 20)
    expect(s.x2).toBeCloseTo((n - 1) * 20 + doc.style.bondLength * 0.3, 6);
  }, 60000);
});
