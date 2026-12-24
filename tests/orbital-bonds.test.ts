// @vitest-environment jsdom
//
// The π bonds under an orbital drawn as single bonds, and lobes in perspective.

import { describe, expect, it } from 'vitest';
import { asDrawn } from '../src/chem/hybrid';
import { NEAR_SCALE, readPi, redrawPi, shows, type PiLook } from '../src/chem/pi-orbitals';
import { lobeLength } from '../src/chem/lobe-3d';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { writeMolFile } from '../src/io/chem-formats';
import { soundPiTag } from '../src/io/orbital-tag';
import { pictureSvg, recordPicture } from '../src/render/picture';
import type { Doc } from '../src/model';
import { addPi, build, piParts, polyene, sixRing, snapshot, turn } from './orbital-kit';

const redraw = (doc: Doc, look: Partial<PiLook> & { blended?: boolean }) => doc.edit('Style', () => redrawPi(doc, piParts(doc), look));
const lines = (doc: Doc) => [...doc.bonds.values()].map((b) => asDrawn(b).order);
const orders = (doc: Doc) => [...doc.bonds.values()].map((b) => b.order);

describe('Single Bonds under a π orbital', () => {
  it('draws the double bonds as single bonds and leaves the molecule as it is', () => {
    const { doc, atoms } = polyene(4), mol = writeMolFile(doc).text.split('\n').slice(3), plain = pictureSvg(recordPicture(doc, 2)!);
    addPi(doc, atoms, { side: true });
    const with2 = pictureSvg(recordPicture(doc, 2)!);
    redraw(doc, { sigma: true });
    expect(lines(doc)).toEqual([1, 1, 1]);
    expect(orders(doc)).toEqual([2, 1, 2]);
    expect(writeMolFile(doc).text.split('\n').slice(3)).toEqual(mol);
    expect(pictureSvg(recordPicture(doc, 2)!)).not.toBe(with2);
    const after = snapshot(doc);
    doc.undo();
    expect(lines(doc)).toEqual([2, 1, 2]);
    expect(pictureSvg(recordPicture(doc, 2)!)).toBe(with2);
    doc.redo();
    expect(snapshot(doc)).toBe(after);
    // (with the orbital gone the double bonds are there to see again)
    doc.edit('Delete', () => { for (const s of piParts(doc)) doc.removeShape(s.id); });
    expect(lines(doc)).toEqual([2, 1, 2]);
    expect(pictureSvg(recordPicture(doc, 2)!)).toBe(plain);
  });

  it('is only for the bonds of its own system, and takes one line off a triple bond', () => {
    // vinylacetylene beside a double bond of its own, two atoms away
    const { doc, atoms } = build([{}, {}, {}, {}, {}, {}, {}], [[0, 1, 2], [1, 2, 1], [2, 3, 3], [3, 4, 1], [4, 5, 1], [5, 6, 2]]);
    addPi(doc, atoms.slice(0, 1), { sigma: true });
    expect(lines(doc)).toEqual([1, 1, 2, 1, 1, 2]);
    expect(orders(doc)).toEqual([2, 1, 3, 1, 1, 2]);
  });

  it('holds for benzene drawn with a circle, whose circle goes', () => {
    const { doc, atoms } = sixRing();
    doc.edit('Circle', () => { for (const b of [...doc.bonds.values()]) doc.updateBond(b.id, { order: 1.5, circle: true }); });
    const id = addPi(doc, atoms, { sigma: true });
    expect(id.length).toBeGreaterThan(0);
    expect(lines(doc)).toEqual([1, 1, 1, 1, 1, 1]);
    expect(orders(doc)).toEqual([1.5, 1.5, 1.5, 1.5, 1.5, 1.5]);
  });

  it('is kept as lobes or a surface, through a turn, and when the bonds change', () => {
    const { doc, atoms } = polyene(4);
    addPi(doc, atoms, { sigma: true });
    redraw(doc, { blended: true });
    turn(doc, [1, 0, 0], 60);
    expect(lines(doc)).toEqual([1, 1, 1]);
    redraw(doc, { blended: false });
    expect(lines(doc)).toEqual([1, 1, 1]);
    const [b0, b1, b2] = [...doc.bonds.keys()];
    doc.edit('Bonds', () => { doc.updateBond(b0, { order: 1 }); doc.updateBond(b1, { order: 2 }); doc.updateBond(b2, { order: 1 }); });
    // (its one double bond is now in the middle: the orbital is on its two atoms)
    expect([readPi(piParts(doc))?.atoms.length, lines(doc)]).toEqual([2, [1, 1, 1]]);
  });

  it('is saved in a .cdxml file with the double bonds, which show where the orbitals are missing', () => {
    const { doc, atoms } = polyene(4);
    addPi(doc, atoms, { sigma: true, side: true });
    const xml = writeCdxml(doc), back = readCdxml(xml).doc;
    expect((xml.match(/Order="2"/g) ?? []).length).toBe(2);
    expect(readPi(piParts(back))!.look.sigma).toBe(true);
    expect(orders(back)).toEqual([2, 1, 2]);
    expect(lines(back)).toEqual([1, 1, 1]);
    back.edit('Delete', () => { for (const s of piParts(back)) back.removeShape(s.id); });
    expect(lines(readCdxml(writeCdxml(back)).doc)).toEqual([2, 1, 2]);
  });
});

describe('lobes in perspective', () => {
  const sizes = (doc: Doc) => piParts(doc).filter((s) => shows(s) && s.orb!.part % 2 === 0).map((s) => ({ d: doc.atoms.get(s.pin!.ref[0])!.depth ?? 0, l: lobeLength(s) })).sort((a, b) => a.d - b.d).map((x) => x.l);

  it.each([undefined, 'matte', '3d'] as const)('are drawn within 80% and 110% of their length by how near they are (%s)', (style) => {
    const { doc, atoms } = sixRing();
    addPi(doc, atoms, { style, equal: true, near: true, side: true, size: 12 });
    turn(doc, [1, 0, 0], 65);
    // (a ring one bond length in radius, leaned back by 65°: its ends are sin 65° of a bond length nearer and farther than its middle)
    const l = sizes(doc), far = Math.sin((65 * Math.PI) / 180);
    expect(NEAR_SCALE).toEqual([0.8, 1.1]);
    expect(l[0] / 12).toBeCloseTo(1 - 0.2 * far, 2);
    expect(l[l.length - 1] / 12).toBeCloseTo(1 + 0.1 * far, 2);
    expect(l).toEqual([...l].sort((a, b) => a - b));
    expect(readPi(piParts(doc))!.look.size).toBeCloseTo(12, 1);
  });

  it('take other limits, which are saved, and are all one length without it', () => {
    const { doc, atoms } = sixRing();
    addPi(doc, atoms, { style: 'matte', equal: true, near: true, side: true, size: 12 });
    turn(doc, [1, 0, 0], 65);
    redraw(doc, { scale: [0.6, 1.3] });
    const back = readCdxml(writeCdxml(doc)).doc, l = sizes(back);
    expect(l[0] / l[l.length - 1]).toBeCloseTo((1 - 0.4 * 0.906) / (1 + 0.3 * 0.906), 2);
    expect(readPi(piParts(back))!.look).toMatchObject({ near: true, scale: [0.6, 1.3] });
    redraw(doc, { near: undefined });
    for (const v of sizes(doc)) expect(v).toBeCloseTo(12, 2);
  });

  it('go no further than a sound file’s limits', () => {
    const tag = (scale: unknown) => soundPiTag({ level: 0, c: 0.5, near: true, scale })!.scale;
    expect(tag([0.7, 1.2])).toEqual([0.7, 1.2]);
    for (const bad of [[0, 1], [0.5, 1e9], [NaN, 1], ['0.5', 1], [0.5], 'x', null, [1.1, 1.2]]) expect(tag(bad)).toBeUndefined();
  });
});
