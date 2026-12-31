// @vitest-environment jsdom
//
// A structure is tilted for its orbitals only where it still shows each stereocenter and double bond as drawn.
// (Which way things are drawn, compared with the same drawing before the turn: no chemistry value calculated.)

import { expect, it } from 'vitest';
import { times, turnX, turnZ } from '../src/chem/perspective';
import { freePlacement, placeTemplate, templateById } from '../src/chem/templates';
import { turnKeepsStereo } from '../src/editor/pi-tilt';
import { Doc } from '../src/model';
import { ACS_1996 } from '../src/style';
import { build, snapshot } from './orbital-kit';

const by = (x: number, z = 0) => times(turnX((-x * Math.PI) / 180), turnZ((z * Math.PI) / 180));
/** An engine that reads every drawing the same: what the drawings themselves show decides. */
const alike = async () => 'C';

it('says whether a turn keeps what the drawing shows, and leaves the drawing alone', async () => {
  // (E)-2-butene with a wedged stereocenter beside it: 4-fluoropent-2-ene
  const { doc, atoms, bonds } = build([{}, {}, {}, {}, {}, { z: 9 }], [[0, 1, 1], [1, 2, 2], [2, 3, 1], [3, 4, 1], [3, 5, 1]]);
  doc.edit('Wedge', () => { const a = doc.atoms.get(atoms[3])!; doc.updateAtom(atoms[5], { x: a.x, y: a.y + (a.y > doc.atoms.get(atoms[4])!.y ? 1 : -1) * doc.style.bondLength }); doc.updateBond(bonds[4], { display: 'wedge' }); });
  const was = snapshot(doc);
  expect(await turnKeepsStereo(doc, atoms, by(30), alike)).toBe('same');
  expect(snapshot(doc)).toBe(was);
});

it('turns a Haworth sugar only as far as its groups stay clear of each other', async () => {
  const doc = new Doc();
  doc.style = { ...ACS_1996 };
  doc.edit('Draw', () => placeTemplate(doc, templateById('b-fru')!, freePlacement({ x: 200, y: 200 }, doc.style.bondLength)));
  const ids = [...doc.atoms.keys()], kept = await Promise.all([0, 30, 60, 90].map((x) => turnKeepsStereo(doc, ids, by(x), alike)));
  expect(kept[0]).toBe('same');
  expect(kept).toContain('changed');
});
