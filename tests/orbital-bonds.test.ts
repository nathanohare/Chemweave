// @vitest-environment jsdom
//
// The π bonds under an orbital drawn as single bonds, and lobes in perspective.

import { describe, expect, it } from 'vitest';
import { asDrawn } from '../src/chem/hybrid';
import { pageAngle, NEAR_SCALE, readPi, redrawPi, shows, type PiPatch } from '../src/chem/pi-orbitals';
import { lobeLength } from '../src/chem/lobe-3d';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { writeMolFile } from '../src/io/chem-formats';
import { soundPiTag } from '../src/io/orbital-tag';
import { pictureSvg, recordPicture } from '../src/render/picture';
import { Doc } from '../src/model';
import { shapeAxis } from '../src/chem/pins';
import { bondMiddle } from '../src/chem/mechanism';
import { extractDrawing } from '../src/io/extract-drawing';
import { sceneOf } from '../src/morph/scene';
import { Renderer } from '../src/render/renderer';
import { addPi, build, editorOn, piParts, polyene, sixRing, snapshot, turn } from './orbital-kit';

const redraw = (doc: Doc, look: PiPatch) => doc.edit('Style', () => redrawPi(doc, piParts(doc), look));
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

describe('Single Bonds elsewhere', () => {
  const made = () => { const m = polyene(4); addPi(m.doc, m.atoms, { sigma: true, side: true }); return m; };

  it('are left behind with the orbitals when the molecule is copied without them', () => {
    const { doc } = made(), only = { atoms: new Set(doc.atoms.keys()), bonds: new Set(doc.bonds.keys()), captions: new Set<number>(), arrows: new Set<number>(), shapes: new Set<number>() };
    expect(lines(extractDrawing(doc, only))).toEqual([2, 1, 2]);
    expect(lines(extractDrawing(doc, null))).toEqual([1, 1, 1]);
    // (and where a drawing is kept as its contents)
    const kept = doc.contents(), back = new Doc();
    back.restoreContents(kept);
    expect(lines(back)).toEqual([1, 1, 1]);
    back.restoreContents({ ...kept, shapes: [] });
    expect(lines(back)).toEqual([2, 1, 2]);
  });

  it('need an orbital that can be seen, with lobes on the bond’s atoms', () => {
    const { doc, atoms } = made();
    doc.edit('Hide', () => { for (const s of piParts(doc)) doc.updateShape(s.id, { hidden: true }); });
    expect(lines(doc)).toEqual([2, 1, 2]);
    expect([...doc.bonds.values()].some((b) => 'sigma' in b)).toBe(false);
    doc.undo();
    doc.edit('Delete', () => { for (const s of piParts(doc)) if (s.pin!.ref[0] === atoms[0]) doc.removeShape(s.id); });
    expect(lines(doc)).toEqual([2, 1, 1]);
  });

  it('are drawn with all their lines in an animation, which has no lobes', () => {
    const { doc, atoms } = made(), ring = sixRing(), canvas = document.createElement('canvas'), r = new Renderer(canvas, canvas);
    expect([...sceneOf(doc, atoms, r).bonds.values()].map((b) => b.order)).toEqual([2, 1, 2]);
    addPi(ring.doc, ring.atoms, { side: true });
    const side = () => [...sceneOf(ring.doc, ring.atoms, new Renderer(canvas, canvas)).bonds.values()].map((b) => b.side), was = side();
    expect(was.some((s) => s !== 0)).toBe(true);
    redraw(ring.doc, { sigma: true });
    expect(side()).toEqual(was);
  });

  it('have a curved arrow start at the line that is drawn', () => {
    const { doc, atoms } = sixRing(), id = [...doc.bonds.values()].find((b) => b.order === 2)!.id, m = { atomBoxes: () => [] };
    const mid = () => { const b = doc.bonds.get(id)!, p = doc.atoms.get(b.a1)!, q = doc.atoms.get(b.a2)!, at = bondMiddle(doc, m as never, id); return Math.hypot(at.x - (p.x + q.x) / 2, at.y - (p.y + q.y) / 2); };
    expect(mid()).toBeGreaterThan(0.5);
    addPi(doc, atoms, { sigma: true });
    expect(mid()).toBe(0);
  });

  it('are not changed by a click with a bond tool, which says why', () => {
    const { doc } = made(), ed = editorOn(doc), id = [...doc.bonds.keys()][0], said: string[] = [];
    (ed as unknown as { say(t: string): void }).say = (t) => { said.push(t); };
    const click = (order: number) => doc.edit('Bond', () => (ed as unknown as { clickBond(id: number, t: object, p: object): void }).clickBond(id, { kind: 'bond', order, display: 'solid' }, { x: 0, y: 0 }));
    click(1); click(2);
    expect(orders(doc)).toEqual([2, 1, 2]);
    expect(said.length).toBe(2);
    expect(said[0]).toContain('double bond');
    redraw(doc, { sigma: undefined });
    click(1);
    expect(orders(doc)).toEqual([3, 1, 2]);
  });
});

describe('lobes in perspective', () => {
  const sizes = (doc: Doc) => piParts(doc).filter((s) => shows(s) && s.orb!.part % 2 === 0).map((s) => ({ d: doc.atoms.get(s.pin!.ref[0])!.depth ?? 0, l: lobeLength(s) })).sort((a, b) => a.d - b.d).map((x) => x.l);

  it.each([undefined, 'matte', '3d'] as const)('are drawn within 80% and 110% of their length by how near they are (%s)', (style) => {
    const { doc, atoms } = sixRing();
    addPi(doc, atoms, { style, equal: true, near: true, side: true, size: 12 });
    turn(doc, [1, 0, 0], 65);
    // (a ring one bond length in radius, leaned back by 65°: its ends are sin 65° of a bond length nearer and farther
    // than its middle, and the middle of a lobe is half its length times cos 65° nearer or farther than its atom)
    const L = doc.style.bondLength, at = Math.sin((65 * Math.PI) / 180), lobe = (6 * Math.cos((65 * Math.PI) / 180)) / L;
    expect(NEAR_SCALE).toEqual([0.8, 1.1]);
    for (const s of piParts(doc).filter(shows)) {
      const d = Math.max(-1, Math.min(1, doc.atoms.get(s.pin!.ref[0])!.depth! / L + (s.orb!.up![2] * (s.orb!.part % 2 ? -1 : 1) > 0 ? lobe : -lobe)));
      expect(lobeLength(s) / 12).toBeCloseTo(1 + (d < 0 ? 0.2 : 0.1) * d, 2);
    }
    const l = piParts(doc).filter(shows).map((s) => lobeLength(s) / 12);
    expect(Math.min(...l)).toBeCloseTo(Math.max(0.8, 1 - 0.2 * (at + lobe)), 2);
    expect(Math.max(...l)).toBeLessThanOrEqual(1.1 + 1e-6);
    expect(readPi(piParts(doc))!.look.size).toBeCloseTo(12, 1);
  });

  it('take other limits, which are saved, and are all one length without it', () => {
    const { doc, atoms } = sixRing();
    addPi(doc, atoms, { style: 'matte', equal: true, near: true, side: true, size: 12 });
    turn(doc, [1, 0, 0], 65);
    redraw(doc, { scale: [0.6, 1.3] });
    const back = readCdxml(writeCdxml(doc)).doc, l = sizes(back);
    expect(l[0]).toBeLessThan(0.75 * 12);
    expect(l[l.length - 1]).toBeGreaterThan(1.2 * 12);
    expect(readPi(piParts(back))!.look).toMatchObject({ near: true, scale: [0.6, 1.3] });
    redraw(doc, { near: undefined });
    for (const v of sizes(doc)) expect(v).toBeCloseTo(12, 2);
  });

  it.each([undefined, 'matte', '3d'] as const)('are right again after the ring is rotated about its own axis (%s)', (style) => {
    const { doc, atoms } = sixRing();
    addPi(doc, atoms, { style, look: 'colour', equal: true, near: true, size: 12 });
    turn(doc, [1, 0, 0], 60);
    turn(doc, [0, -Math.sin(Math.PI / 3), Math.cos(Math.PI / 3)], 90);
    turn(doc, [0, Math.sin(Math.PI / 3), Math.cos(Math.PI / 3)], 90);
    const l = sizes(doc);
    redraw(doc, { flip: true });
    sizes(doc).forEach((v, i) => expect(v).toBeCloseTo(l[i], 2));
  });

  it('follow an atom moved on a flat drawing', () => {
    const { doc, atoms } = polyene(6);
    addPi(doc, atoms, { equal: true, near: true, side: true, size: 12 });
    const end = () => lobeLength(piParts(doc).find((s) => s.pin!.ref[0] === atoms[5])!);
    doc.edit('Move', () => { const a = doc.atoms.get(atoms[5])!; doc.updateAtom(a.id, { y: a.y + 3 * doc.style.bondLength }); });
    expect(end() / 12).toBeCloseTo(1.1, 2);
  });

  it('are all scaled by one value without it, which stays apart from the lobe length and the perspective’s own limits', () => {
    const { doc, atoms } = sixRing();
    addPi(doc, atoms, { style: 'matte', equal: true, side: true, size: 12 });
    turn(doc, [1, 0, 0], 65);
    for (const all of [0.5, 1.5]) {
      redraw(doc, { all });
      for (const v of sizes(doc)) expect(v).toBeCloseTo(12 * all, 2);
      expect(readPi(piParts(doc))!.look).toMatchObject({ all });
      expect(readPi(piParts(doc))!.look.size).toBeCloseTo(12, 1);
    }
    const back = readCdxml(writeCdxml(doc)).doc;
    expect(readPi(piParts(back))!.look.all).toBe(1.5);
    redraw(doc, { near: true });
    expect(Math.max(...sizes(doc))).toBeLessThan(1.11 * 12);
    redraw(doc, { near: undefined });
    for (const v of sizes(doc)) expect(v).toBeCloseTo(18, 2);
  });

  it('can have both limits on one side of the usual size', () => {
    const { doc, atoms } = sixRing();
    addPi(doc, atoms, { equal: true, near: true, scale: [1.2, 1.5], side: true, size: 12 });
    turn(doc, [1, 0, 0], 65);
    const l = sizes(doc);
    // (one atom farthest, two pairs between, one nearest: each depth a size of its own)
    for (const i of [1, 3, 5]) expect(l[i] - l[i - 1]).toBeGreaterThan(0.2);
    expect(Math.min(...l) / 12).toBeGreaterThanOrEqual(1.199);
    expect(Math.max(...l) / 12).toBeGreaterThan(1.45);
    expect(readPi(piParts(doc))!.look.size).toBeCloseTo(12, 1);
  });

  it('keep each object’s own other limit when one is changed, unless that would be past it', () => {
    const { doc, atoms } = sixRing();
    addPi(doc, atoms, { near: true, scale: [0.6, 1.3] });
    redraw(doc, { far: 0.9 });
    expect(readPi(piParts(doc))!.look.scale).toEqual([0.9, 1.3]);
    redraw(doc, { nearest: 1.2 });
    expect(readPi(piParts(doc))!.look.scale).toEqual([0.9, 1.2]);
    // (no more than a file is read with)
    redraw(doc, { near: undefined, all: 9 });
    expect(readPi(piParts(doc))!.look.all).toBe(1.5);
    // (one past the other takes it along)
    redraw(doc, { far: 1.4 });
    expect(readPi(piParts(doc))!.look.scale).toEqual([1.4, 1.4]);
    redraw(doc, { nearest: 0.6 });
    expect(readPi(piParts(doc))!.look.scale).toEqual([0.6, 0.6]);
  });

  it('go no further than a sound file’s limits', () => {
    const tag = (scale: unknown) => soundPiTag({ level: 0, c: 0.5, near: true, scale })!.scale;
    for (const good of [[0.7, 1.2], [0.5, 1.5], [1.1, 1.4], [0.5, 0.5]]) expect(tag(good)).toEqual(good);
    const all = (v: unknown) => soundPiTag({ level: 0, c: 0.5, all: v })!.all;
    expect([0.5, 1.5, 0.49, 1.51, NaN, '1'].map(all)).toEqual([0.5, 1.5, undefined, undefined, undefined, undefined]);
    for (const bad of [[0.4, 1], [0.5, 1e9], [NaN, 1], ['0.5', 1], [0.5], 'x', null, [1.2, 1.1]]) expect(tag(bad)).toBeUndefined();
  });
});

describe('a blended surface on a flat drawing', () => {
  it.each(['h', 'v'] as const)('goes to the mirrored place when its rotated molecule is flipped (%s)', (way) => {
    const { doc, atoms } = polyene(4), ed = editorOn(doc);
    addPi(doc, atoms, { style: 'mo', look: 'colour', side: true, size: 16 });
    const all = () => { ed.sel = { atoms: new Set(atoms), bonds: new Set(doc.bonds.keys()), captions: new Set(), arrows: new Set(), shapes: new Set(piParts(doc).map((s) => s.id)) }; };
    all();
    ed.rotateBy(90);
    /** The middle of each phase's two pieces about the middle of the molecule. */
    const places = () => {
      const at = [...doc.atoms.values()], c = { x: at.reduce((t, a) => t + a.x, 0) / 4, y: at.reduce((t, a) => t + a.y, 0) / 4 };
      return piParts(doc).filter((s) => shows(s) && s.orb!.pi!.sheet! % 10 === 0).map((s) => ({ color: s.fillColor, x: (s.x1 + s.x2) / 2 - c.x, y: (s.y1 + s.y2) / 2 - c.y })).sort((a, b) => a.color!.localeCompare(b.color!) || a.x - b.x);
    };
    const mirrored = places().map((p) => ({ ...p, ...(way === 'h' ? { x: -p.x } : { y: -p.y }) })).sort((a, b) => a.color!.localeCompare(b.color!) || a.x - b.x);
    all();
    ed.flip(way);
    const now = places();
    expect(now.length).toBe(mirrored.length);
    now.forEach((p, i) => { expect(p.color).toBe(mirrored[i].color); expect(p.x).toBeCloseTo(mirrored[i].x, 0); expect(p.y).toBeCloseTo(mirrored[i].y, 0); });
  });
});

describe('lobes that face the viewer on a flat drawing', () => {
  /** The angles (degrees, 0 to 90) between the bond or chain and the lobes, and between the page's upright and the lobes. */
  const angles = (doc: Doc, atoms: number[]) => {
    const a = doc.atoms.get(atoms[0])!, b = doc.atoms.get(atoms[atoms.length - 1])!, l = Math.hypot(b.x - a.x, b.y - a.y);
    const deg = (v: number) => (Math.acos(Math.min(1, Math.abs(v))) * 180) / Math.PI;
    return piParts(doc).filter(shows).map((s) => { const w = shapeAxis(s)!; return { bond: deg((w.x * (b.x - a.x) + w.y * (b.y - a.y)) / l), page: deg(w.y) }; });
  };

  /** Rotate a drawing on the page with no depth given to its atoms, or as the 3D tools leave one. */
  const rotate = (doc: Doc, by: number, flat: boolean) => {
    turn(doc, [0, 0, 1], by);
    if (flat) doc.edit('Flatten', () => { for (const id of doc.atoms.keys()) doc.updateAtom(id, { depth: undefined }); });
  };
  const made = (n: number, by: number, flat: boolean) => { const m = polyene(n); rotate(m.doc, by, flat); addPi(m.doc, m.atoms, { side: true }); return m; };

  it.each([0, 30, 60, 90, 120, 150].flatMap((by) => [[by, true], [by, false]] as const))('are at right angles to a lone double bond, not along it (rotated by %s°, flat: %s)', (by, flat) => {
    const { doc, atoms } = made(2, by, flat);
    const right = () => { for (const v of angles(doc, atoms)) expect(v.bond).toBeCloseTo(90, 0); };
    right();
    redraw(doc, { side: undefined });
    redraw(doc, { side: true });
    right();
    redraw(doc, { near: true });
    right();
    rotate(doc, 20, flat);
    right();
  });

  /** Acetone with its C=O at this angle on the page (degrees up from the right): C, O, then the two CH₃. */
  const acetone = (by: number, methyls = true) => {
    const m = build(methyls ? [{}, { z: 8 }, {}, {}] : [{}, { z: 8 }], methyls ? [[0, 1, 2], [0, 2, 1], [0, 3, 1]] : [[0, 1, 2]]), L = m.doc.style.bondLength;
    m.doc.edit('Place', () => m.atoms.forEach((id, i) => { const t = ((by + (i === 2 ? 120 : i === 3 ? -120 : 0)) * Math.PI) / 180; m.doc.updateAtom(id, i ? { x: 200 + L * Math.cos(t), y: 200 - L * Math.sin(t) } : { x: 200, y: 200 }); }));
    return m;
  };

  /** How far each lobe is from its own system's bonds and from up the page, checked: never sideways, never along a bond. */
  const slanted = (doc: Doc, atoms: number[], by: number, least = 29.9) => { for (const v of angles(doc, atoms)) { expect(v.page).toBeCloseTo(by, 1); expect(v.bond).toBeGreaterThan(least); } };

  it('stand up the page on a ketone, as they do once it is tilted, and slanted off its C=O where that runs up the page, never sideways', () => {
    for (const by of [0, 30, 60, -60, 120, 180]) {
      const { doc, atoms } = acetone(by), two = atoms.slice(0, 2);
      addPi(doc, two, { side: true });
      const up = () => { for (const v of angles(doc, two)) expect(v.page, `${by}°`).toBeCloseTo(0, 1); };
      up();
      expect(pageAngle(doc, atoms[0])).toBe(0);
      turn(doc, [1, 0, 0], 2);
      up();
    }
    // (by the smallest step of 15° that is 30° from the bond)
    for (const [by, slant] of [[90, 30], [-90, 30], [80, 30], [75, 15], [65, 15]]) {
      const { doc, atoms } = acetone(by), two = atoms.slice(0, 2);
      addPi(doc, two, { side: true });
      slanted(doc, two, slant);
      const p = pageAngle(doc, atoms[0]);
      expect(Math.min(Math.abs(p), 360 - Math.abs(p))).toBeCloseTo(slant, 1);
    }
  });

  it('are slanted off an upright C=O in a wider conjugated system too, and stand up the page on a ring', () => {
    /** The angle from up the page of every lobe, once these orbitals are added, and of the p orbitals of two atoms. */
    const page = (m: { doc: Doc; atoms: number[] }, i: number, j: number) => {
      const p = [i, j].map((k) => Math.abs(pageAngle(m.doc, m.atoms[k])));
      addPi(m.doc, m.atoms.slice(0, 2), { side: true });
      return [...new Set([...angles(m.doc, m.atoms).map((v) => Math.round(v.page)), ...p.map((v) => Math.round(Math.min(v, 360 - v)))])];
    };
    /** These atoms at places given in bond lengths, up the page. */
    const at = (m: ReturnType<typeof build>, places: [number, number][]) => { const L = m.doc.style.bondLength; m.doc.edit('Place', () => places.forEach(([x, y], i) => m.doc.updateAtom(m.atoms[i], { x: 200 + x * L, y: 200 - y * L }))); return m; };
    // 3-buten-2-one, then divinyl ketone, with the C=O straight up
    expect(page(at(build([{}, { z: 8 }, {}, {}, {}], [[0, 1, 2], [0, 2, 1], [0, 3, 1], [3, 4, 2]]), [[0, 0], [0, 1], [-0.87, -0.5], [0.87, -0.5], [1.73, 0]]), 0, 4)).toEqual([30]);
    expect(page(at(build([{}, { z: 8 }, {}, {}, {}, {}], [[0, 1, 2], [0, 2, 1], [2, 5, 2], [0, 3, 1], [3, 4, 2]]), [[0, 0], [0, 1], [-0.87, -0.5], [0.87, -0.5], [1.73, 0], [-1.73, 0]]), 1, 5)).toEqual([30]);
    // 3-methoxy-1,3,5-hexatriene's level chain with its O straight up: a single bond, up the page as without it
    const ome = polyene(6), top = ome.doc.atoms.get(ome.atoms[3])!, L6 = ome.doc.style.bondLength, high = top.y < ome.doc.atoms.get(ome.atoms[2])!.y ? -1 : 1;
    ome.doc.edit('Draw', () => { const o = ome.doc.addAtom(top.x, top.y + high * L6, 8); ome.doc.addBond(top.id, o.id, 1); ome.doc.addBond(o.id, ome.doc.addAtom(o.x + 0.87 * L6, o.y + high * 0.5 * L6, 6).id, 1); });
    expect(page(ome, 0, 5)).toEqual([0]);
    // benzene and phenol up the page; benzaldehyde with its C=O straight up off it
    const ring: [number, number, 1 | 2][] = [[0, 1, 2], [1, 2, 1], [2, 3, 2], [3, 4, 1], [4, 5, 2], [5, 0, 1]], six = Array.from({ length: 6 }, () => ({}));
    expect(page(sixRing(), 0, 1)).toEqual([0]);
    expect(page(build([...six, { z: 8 }], [...ring, [0, 6, 1]], 6), 0, 6)).toEqual([0]);
    const cho = build([...six, {}, { z: 8 }], [...ring, [1, 6, 1], [6, 7, 2]], 6), c = cho.doc.atoms.get(cho.atoms[1])!, L = cho.doc.style.bondLength;
    cho.doc.edit('Place', () => { cho.doc.updateAtom(cho.atoms[6], { x: c.x + 0.87 * L, y: c.y - 0.5 * L }); cho.doc.updateAtom(cho.atoms[7], { x: c.x + 0.87 * L, y: c.y - 1.5 * L }); });
    expect(page(cho, 0, 7)).toEqual([30]);
  });

  it('that are sideways on a C=O drawn before its other bonds are slanted once the orbitals are changed; ones turned with the molecule stay', () => {
    const { doc, atoms } = acetone(90, false), L = doc.style.bondLength;
    addPi(doc, atoms, { side: true });
    for (const v of angles(doc, atoms)) expect(v.page).toBeCloseTo(90, 1);
    redraw(doc, { near: true });
    for (const v of angles(doc, atoms)) expect(v.page).toBeCloseTo(90, 1);
    doc.edit('Draw', () => { for (const dx of [-0.87, 0.87]) doc.addBond(atoms[0], doc.addAtom(200 + dx * L, 200 + L / 2, 6).id, 1); });
    redraw(doc, { near: undefined });
    slanted(doc, atoms, 30);

    // a level ketone turned by 40° and grown into an enone
    const k = acetone(0), two = k.atoms.slice(0, 2);
    addPi(k.doc, two, { side: true });
    const c = Math.cos((40 * Math.PI) / 180), n = Math.sin((40 * Math.PI) / 180);
    k.doc.edit('Rotate', () => k.atoms.map((id) => k.doc.atoms.get(id)!).forEach((a) => k.doc.updateAtom(a.id, { x: 200 + (a.x - 200) * c - (a.y - 200) * n, y: 200 + (a.x - 200) * n + (a.y - 200) * c })));
    k.doc.edit('Draw', () => { const m = k.doc.atoms.get(k.atoms[2])!; k.doc.addBond(m.id, k.doc.addAtom(m.x, m.y - L, 6).id, 2); });
    expect(readPi(piParts(k.doc))!.atoms.length).toBe(4);
    for (const v of angles(k.doc, two)) expect(v.page).toBeCloseTo(40, 0);
  });

  it('of a ketone stay turned with it through an edit beside it, and stand up again once View is changed and back', () => {
    const { doc, atoms } = acetone(0), two = atoms.slice(0, 2);
    addPi(doc, two, { side: true });
    const c = Math.cos((40 * Math.PI) / 180), n = Math.sin((40 * Math.PI) / 180);
    doc.edit('Rotate', () => atoms.map((id) => doc.atoms.get(id)!).forEach((a) => doc.updateAtom(a.id, { x: 200 + (a.x - 200) * c - (a.y - 200) * n, y: 200 + (a.x - 200) * n + (a.y - 200) * c })));
    for (const v of angles(doc, two)) expect(v.page).toBeCloseTo(40, 0);
    doc.edit('Draw', () => { const m = doc.atoms.get(atoms[2])!, c = doc.addAtom(m.x, m.y - doc.style.bondLength, 6); doc.addBond(m.id, c.id, 1); });
    for (const v of angles(doc, two)) expect(v.page).toBeCloseTo(40, 0);
    redraw(doc, { side: undefined });
    redraw(doc, { side: true });
    for (const v of angles(doc, two)) expect(v.page).toBeCloseTo(0, 1);
  });

  it('stay at right angles to a double or triple bond whose other bonds show no plane, or two', () => {
    // propyne, then methylketene, each at an angle on the page
    const yne = build([{}, {}, {}], [[0, 1, 3], [1, 2, 1]]);
    yne.doc.edit('Move', () => yne.atoms.forEach((id, i) => yne.doc.updateAtom(id, { x: 200 + i * 7, y: 200 - i * 12 })));
    addPi(yne.doc, yne.atoms.slice(0, 2), { side: true });
    for (const v of angles(yne.doc, yne.atoms.slice(0, 2))) expect(v.bond).toBeCloseTo(90, 0);
    const { doc, atoms } = build([{}, {}, { z: 8 }, {}], [[0, 1, 2], [1, 2, 2], [0, 3, 1]]);
    doc.edit('Move', () => [[200, 200], [208, 188], [216, 176], [186, 200]].forEach(([x, y], i) => doc.updateAtom(atoms[i], { x, y })));
    for (const id of atoms.slice(0, 3)) { const t = (pageAngle(doc, id) * Math.PI) / 180; expect(8 * Math.sin(t) + 12 * Math.cos(t)).toBeCloseTo(0, 2); }
  });

  it.each([true, false])('stand up the page on a level chain and a ring, and slanted off a chain that runs up it, never sideways (flat: %s)', (flat) => {
    const long = build(Array.from({ length: 6 }, () => ({})), [[0, 1, 2], [1, 2, 1], [2, 3, 2], [3, 4, 1], [4, 5, 2], [5, 0, 1]], 6);
    // (a ring much longer than it is wide is no chain)
    long.doc.edit('Move', () => { for (const id of long.atoms) { const a = long.doc.atoms.get(id)!; long.doc.updateAtom(id, { x: 200 + (a.x - 200) * 0.3 }); } });
    for (const m of [polyene(4), polyene(6), sixRing(), long, build([{}, {}, { radical: 'doublet' }], [[0, 1, 2], [1, 2, 1]])]) {
      rotate(m.doc, 0, flat);
      addPi(m.doc, m.atoms, { side: true });
      for (const v of angles(m.doc, m.atoms)) expect(v.page).toBeCloseTo(0, 1);
    }
    for (const n of [4, 6]) for (const by of [85, 90, 95, -90]) {
      const { doc, atoms } = made(n, by, flat);
      // (a zigzag up the page: 30° off the bonds nearest to level; the angle from its two ends, checked here, is less exact)
      slanted(doc, atoms, 60, 24.9);
      redraw(doc, { near: true });
      slanted(doc, atoms, 60, 24.9);
    }
  });

  it('go with a double bond moved to the next bond, and stand slanted off an upright s-cis diene, never sideways', () => {
    const { doc, atoms, bonds } = build([{}, {}, {}], [[0, 1, 2], [1, 2, 1]]);
    // (level, then straight up)
    doc.edit('Move', () => { [[200, 200], [214, 200], [214, 186]].forEach(([x, y], i) => doc.updateAtom(atoms[i], { x, y })); });
    addPi(doc, atoms.slice(0, 2), { side: true });
    for (const v of angles(doc, atoms)) expect(v.page).toBeCloseTo(0, 1);
    doc.edit('Bonds', () => { doc.updateBond(bonds[0], { order: 1 }); doc.updateBond(bonds[1], { order: 2 }); });
    expect(readPi(piParts(doc))!.atoms).toEqual(atoms.slice(1));
    for (const v of angles(doc, atoms.slice(1))) expect(v.page).toBeCloseTo(30, 1);

    const cis = polyene(4), L = cis.doc.style.bondLength, w = L * Math.cos(Math.PI / 6);
    cis.doc.edit('Move', () => { [[w, 0], [0, L / 2], [0, 1.5 * L], [w, 2 * L]].forEach(([x, y], i) => cis.doc.updateAtom(cis.atoms[i], { x: 200 + x, y: 200 + y })); });
    addPi(cis.doc, cis.atoms, { side: true });
    const page = angles(cis.doc, cis.atoms)[0].page;
    expect(page).toBeLessThan(60.1);
    slanted(cis.doc, cis.atoms, page);
  });

  it('start again on the atoms a molecule has grown to, unless they were rotated', () => {
    const grow = (doc: Doc, from: number) => doc.edit('Draw', () => {
      const L = doc.style.bondLength, a = doc.atoms.get(from)!, ids = [from];
      for (let i = 1; i < 6; i++) { ids.push(doc.addAtom(a.x + i * L * Math.cos(Math.PI / 6), a.y + (i % 2 ? L / 2 : 0), 6).id); doc.addBond(ids[i - 1], ids[i], i % 2 ? 1 : 2); }
    });
    const upright = made(2, -60, true);
    expect(angles(upright.doc, upright.atoms)[0].page).toBeCloseTo(90, 0);
    grow(upright.doc, upright.atoms[1]);
    expect(piParts(upright.doc).filter(shows).length).toBeGreaterThan(8);
    // (off its first double bond, which runs straight up the page)
    for (const v of angles(upright.doc, upright.atoms)) expect(v.page).toBeCloseTo(30, 1);
    const turned = made(6, 0, true);
    const ed = editorOn(turned.doc);
    ed.sel = { atoms: new Set(turned.atoms), bonds: new Set(turned.doc.bonds.keys()), captions: new Set(), arrows: new Set(), shapes: new Set(piParts(turned.doc).map((x) => x.id)) };
    ed.rotateBy(20);
    turned.doc.edit('Bond', () => { const l = turned.doc.atoms.get(turned.atoms[5])!, b = turned.doc.addAtom(l.x + 12, l.y + 8, 6).id, c = turned.doc.addAtom(l.x + 24, l.y, 6).id; turned.doc.addBond(l.id, b, 1); turned.doc.addBond(b, c, 2); });
    for (const v of angles(turned.doc, turned.atoms)) expect(v.page).toBeCloseTo(20, 0);
  });
});
