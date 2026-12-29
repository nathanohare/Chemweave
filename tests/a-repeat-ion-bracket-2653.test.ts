// @vitest-environment jsdom
//
// An ion typed inside a numbered repeat, with a charge's or ‡ brackets lying partly over it: the ion is there once for each unit, for every
// reader. no source needed: three units have three chlorides

import { expect, it } from 'vitest';
import { expandNumbered, repeatGroups, speciesDrawnOut } from '../src/chem/polymer';
import { Doc } from '../src/model';

it.each(['+', '2+', '‡', '•'])('a chloride in a repeat of three is three of them, with %s brackets partly over it', (mark) => {
  const doc = new Doc(), at = { x: 128, y: 102, graph: { atoms: [{}] } };
  doc.edit('Draw', () => {
    const a = [0, 1, 2, 3].map((i) => doc.addAtom(100 + i * 12.47, i % 2 ? 92.8 : 100));
    for (let i = 0; i < 3; i++) doc.addBond(a[i].id, a[i + 1].id, 1);
    // (each pair one shape, its other half 0.6 of its height to the left: x 106 to 131 and 119 to 144)
    for (const [x, repeat] of [[131, '3'], [144, mark]] as const) doc.addShape({ kind: 'bracket', bracket: 'square', pair: true, x1: x, y1: 75, x2: x, y2: 117, repeat } as never);
  });
  const groups = repeatGroups(doc);
  expect(groups.map((g) => g.text).sort()).toEqual(['3', mark].sort());
  const x = expandNumbered(doc, doc.atoms.keys(), groups, undefined, [at]);
  expect([x?.ids.length, speciesDrawnOut([at], x).length, x?.left.length]).toEqual([8, 3, 0]);
});
