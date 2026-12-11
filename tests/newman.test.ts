// @vitest-environment jsdom
// Newman and sawhorse projections: the view down a bond keeps the drawn stereocentres the right
// way round, groups are named and ranked by size, conformers that look the same down the bond are
// one picture, and a projection keeps its numbers and its tie to the structure through a CDXML
// file (which Word, PowerPoint and Excel files carry too) and through copy and paste.
import { describe, it, expect, beforeAll } from 'vitest';
import { createRequire } from 'node:module';
import { Resources } from 'openchemlib';
import { Doc } from '../src/model';
import { toMolfile } from '../src/chem/molfile';
import { addMolfile } from '../src/io/chem-formats';
import { searchModel } from '../src/chem/model3d-build';
import { bondRotamers } from '../src/chem/torsion-scan';
import { mergeConformers } from '../src/chem/conformer-rank';
import { newmanConformers, newmanView, sizeRanks, groupLabel, neighbours, type NewmanMol } from '../src/chem/newman';
import { newmanPreset } from '../src/chem/newman-presets';
import { atomStereoText, stereoTags } from '../src/chem/stereo';
import { DEFAULT_NEWMAN_PREFS, NEWMAN_LOOK, OLD_RING_ARC, captionText, drawEyeMark, newmanCentre, newmanCentres, newmanFrameOf, parseNewmanPrefs, putMark, putNewman, refitNewman, reversedLabel, structureKey, type NewmanData } from '../src/design/newman';
import { readMolfile } from '../src/io/chem-formats';
import { askNewman } from '../src/ui/newman-dialog';
import { plainMeasure } from '../src/chem/reaction';
import { writeCdxml } from '../src/io/cdxml-write';
import { readCdxml } from '../src/io/cdxml';
import { remapFrames } from '../src/io/remap-refs';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => {
  RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')();
  Resources.registerFromNodejs();
}, 30000);

/** A structure drawn from SMILES, with its molfile and a conformer search. */
function drawn(smiles: string) {
  const m = RDKit.get_mol(smiles);
  const doc = new Doc();
  doc.bulk(() => addMolfile(doc, m.get_molblock(), 200, 200));
  m.delete();
  const ex = toMolfile(doc, doc.atoms.keys());
  const model = searchModel(ex.molblock, { starts: 60, window: 6, rmsd: 0.3 })!;
  return { doc, ex, model };
}

/** Index of the atom in a model with this element bonded to `to` and not `not`, for picking groups. */
const cw = (from: number, to: number) => ((to - from) % 360 + 360) % 360;

describe('the view down a bond', () => {
  it('puts the groups the right way round (a hand-built geometry)', () => {
    // front atom at the middle, back atom straight away from the viewer (+z), one front group up
    // and one to the viewer's right, which, looking along +z with y up, is −x
    const mol: NewmanMol = { atoms: [{ z: 6, charge: 0 }, { z: 6, charge: 0 }, { z: 9, charge: 0 }, { z: 17, charge: 0 }, { z: 35, charge: 0 }, { z: 1, charge: 0 }], bonds: [{ a: 0, b: 1, order: 1 }, { a: 0, b: 2, order: 1 }, { a: 0, b: 3, order: 1 }, { a: 1, b: 4, order: 1 }, { a: 1, b: 5, order: 1 }] };
    const xyz = [0, 0, 0, 0, 0, 1.5, 0, 1, -0.4, -1, 0, -0.4, 0, -1, 1.9, 0, 1, 1.9];
    const v = newmanView(mol, xyz, 0, 1);
    const angle = (atom: number) => [...v.front, ...v.back].find((g) => g.atom === atom)!.angle;
    // Cl (the largest front group) is up; F is a quarter turn anticlockwise from it
    expect(angle(3)).toBeCloseTo(0, 5);
    expect(angle(2)).toBeCloseTo(270, 5);
    expect(angle(4)).toBeCloseTo(90, 5);
    expect(angle(5)).toBeCloseTo(270, 5);
  });

  it('keeps (R)-butan-2-ol R: looking from C2 to C3, OH → CH3 → H runs clockwise', () => {
    expect(RDKit.get_mol('CC[C@@H](C)O').get_stereo_tags()).toContain('(R)');
    const { model } = drawn('CC[C@@H](C)O');
    // molfile atoms: 0 C, 1 C3, 2 C2, 3 CH3, 4 O
    for (const c of model.conformers) {
      const v = newmanView(model, c.xyz, 2, 1);
      const oh = v.front.find((g) => g.label === 'OH')!, me = v.front.find((g) => g.label === 'CH3')!, h = v.front.find((g) => g.label === 'H')!;
      expect(cw(oh.angle, me.angle)).toBeLessThan(cw(oh.angle, h.angle));
    }
    // and its mirror image the other way
    const s = drawn('CC[C@H](C)O').model;
    const v = newmanView(s, s.conformers[0].xyz, 2, 1);
    const oh = v.front.find((g) => g.label === 'OH')!, me = v.front.find((g) => g.label === 'CH3')!, h = v.front.find((g) => g.label === 'H')!;
    expect(cw(oh.angle, me.angle)).toBeGreaterThan(cw(oh.angle, h.angle));
  }, 60000);

  it('names the groups and ranks them by size', () => {
    const { model } = drawn('C[C@@H](O)[C@H](C)c1ccccc1');
    const nb = neighbours(model);
    expect(groupLabel(model, 0, 1, nb)).toBe('CH3');
    const v = newmanView(model, model.conformers[0].xyz, 1, 3);
    expect(v.front.map((g) => g.label).sort()).toEqual(['CH3', 'H', 'OH']);
    expect(v.back.map((g) => g.label).sort()).toEqual(['CH3', 'H', 'Ph']);
    // Ph > CH3 > H on the back atom; CH3 > OH > H on the front
    const rank = (gs: typeof v.back, label: string) => sizeRanks(gs)[gs.findIndex((g) => g.label === label)];
    expect([rank(v.back, 'Ph'), rank(v.back, 'CH3'), rank(v.back, 'H')]).toEqual([0, 1, 2]);
    expect([rank(v.front, 'CH3'), rank(v.front, 'OH'), rank(v.front, 'H')]).toEqual([0, 1, 2]);
    // the largest front group is straight up
    expect(v.front.find((g) => g.label === 'CH3')!.angle).toBeCloseTo(0, 5);
  }, 60000);

  // Review 2026-11-03 L2: the benzoate key never matched (the ring was keyed atom by atom), so OBz showed as OCR
  it('names a benzoate OBz and a benzyl Bn', () => {
    const bz = drawn('CC(OC(=O)c1ccccc1)C').model;
    expect(groupLabel(bz, 2, 1, neighbours(bz))).toBe('OBz');
    const ac = drawn('CC(OC(C)=O)C').model;
    expect(groupLabel(ac, 2, 1, neighbours(ac))).toBe('OAc');
    const bn = drawn('CC(Cc1ccccc1)C').model;
    expect(groupLabel(bn, 2, 1, neighbours(bn))).toBe('Bn');
  }, 60000);

  it('writes labels the other way round on the left', () => {
    expect(reversedLabel('CH3')).toBe('H3C');
    expect(reversedLabel('CO2Me')).toBe('MeO2C');
    expect(reversedLabel('OH')).toBe('HO');
    expect(reversedLabel('H')).toBe('H');
    // a charge stays at the end of the reversed group (#278): carboxylate CO2− on the left, NMe3+
    expect(reversedLabel('CO2−')).toBe('O2C−');
    expect(reversedLabel('NMe3+')).toBe('Me3N+');
  });

  it('keeps each picture down the bond once: butane has anti and two gauche', () => {
    const { model, ex } = drawn('CCCC');
    // as the window does: the search can miss a rotamer (it is random), so the bond is also turned 120° and 240°
    const extra = bondRotamers(ex.molblock, model.conformers.slice(0, 3).map((c) => c.xyz), [0, 1, 2, 3]);
    const pics = newmanConformers(model, mergeConformers(model.atoms, model.conformers, extra), 1, 2);
    expect(pics.length).toBe(3);
    expect(pics[0].energy).toBe(0);
    expect(Math.abs(Math.abs(pics[0].view.dihedral) - 180)).toBeLessThan(15);
    for (const p of pics.slice(1)) {
      expect(Math.abs(Math.abs(p.view.dihedral) - 60)).toBeLessThan(15);
      expect(p.energy!).toBeGreaterThan(0.3);
      expect(p.energy!).toBeLessThan(1.5);
    }
    const total = pics.reduce((s, p) => s + (p.population ?? 0), 0);
    expect(total).toBeCloseTo(1, 5);
  }, 60000);
});

describe('a projection on the page', () => {
  /** A butane drawn, and its most stable projection put beside it, linked, with its mark. */
  function placed() {
    const { doc, ex, model } = drawn('CCCC');
    const ids = [...doc.atoms.keys()];
    const [front, back] = [ex.map[1], ex.map[2]];
    const pic = newmanConformers(model, model.conformers, 1, 2)[0];
    const d: NewmanData = { kind: 'newman', front: pic.view.front, back: pic.view.back, turn: 0, conformer: 0, source: 'stable', look: structuredClone(NEWMAN_LOOK), link: { atoms: ids, front, back, key: structureKey(doc, ids) } };
    const m = plainMeasure(doc);
    let frame = 0;
    doc.edit('Newman', () => {
      d.mark = putMark(doc, d, '#1a56db');
      frame = putNewman(doc, m, d, { x: 400, y: 200 });
    });
    return { doc, frame, front, back, m };
  }

  it('is a circle, six bonds and two red CH3 labels in a frame that knows its parts', () => {
    const { doc, frame } = placed();
    const f = doc.shapes.get(frame)!.frame!;
    expect(f.shapes.map((id) => doc.shapes.get(id)!.kind).sort()).toEqual(['line', 'line', 'line', 'line', 'line', 'line', 'oval']);
    const caps = f.captions.map((id) => doc.captions.get(id)!);
    expect(caps.map(captionText).filter((t) => /C/.test(t)).length).toBe(2);
    for (const c of caps) if (/C/.test(captionText(c))) expect(c.runs[0].color).toBe('#e00000');
    expect(newmanFrameOf(doc, 'caption', f.captions[0])).toBe(frame);
    const c = newmanCentre(doc, doc.shapes.get(frame)!)!;
    expect(c.x).toBeCloseTo(400, 5);
    expect(c.y).toBeCloseTo(200, 5);
  }, 60000);

  it('moves its viewing mark with the structure, and asks to be worked out again when the structure changes', () => {
    const { doc, frame, front } = placed();
    const markBefore = doc.shapes.get(frame)!.newman!.mark!;
    const arrow0 = doc.arrows.get(markBefore.arrows[0])!;
    // the structure moved: the mark is drawn again at the bond; nothing to work out
    let stale: number[] = [];
    doc.edit('Move', () => {
      for (const a of [...doc.atoms.values()]) doc.updateAtom(a.id, { x: a.x + 30, y: a.y });
    });
    doc.edit('check', () => { stale = refitNewman(doc, new Map([...doc.atoms.keys()].map((id) => ['a' + id, null]))); });
    const mark = doc.shapes.get(frame)!.newman!.mark!;
    const arrow1 = doc.arrows.get(mark.arrows[0])!;
    expect(arrow1.head.x - arrow0.head.x).toBeCloseTo(30, 5);
    expect(stale).toEqual([]);
    // an atom turned into N: it is worked out again
    doc.edit('Make N', () => doc.updateAtom(front, { z: 7 }));
    doc.edit('check', () => { stale = refitNewman(doc, new Map([['a' + front, null]])); });
    expect(stale).toEqual([frame]);
  }, 60000);

  it('is reported stale only by a change to its own structure, not again by an edit elsewhere (coordinators #932)', () => {
    const { doc, frame, front } = placed();
    doc.edit('Make N', () => doc.updateAtom(front, { z: 7 }));
    let stale: number[] = [];
    doc.edit('check', () => { stale = refitNewman(doc, new Map([['a' + front, null]])); });
    expect(stale).toEqual([frame]);
    // a bond drawn in another structure while the recalculation waits: not reported again, so the
    // recalculation isn't folded into that unrelated step
    let other = 0;
    doc.edit('Draw', () => { other = doc.addBond(doc.addAtom(900, 900, 6).id, doc.addAtom(914, 900, 6).id, 1).id; });
    doc.edit('check', () => { stale = refitNewman(doc, new Map([['b' + other, null]])); });
    expect(stale).toEqual([]);
    // a bond of its own structure changed: reported
    const own = [...doc.bonds.values()].find((b) => b.a1 === front || b.a2 === front)!;
    doc.edit('Order', () => doc.updateBond(own.id, { order: own.order }));
    doc.edit('check', () => { stale = refitNewman(doc, new Map([['b' + own.id, { ...own }]])); });
    expect(stale).toEqual([frame]);
  }, 60000);

  it('keeps the recalculation with the edit that made it stale through a move, not with the move (coordinators #932)', async () => {
    const { staleStep } = await import('../src/design/newman');
    const { doc, frame, front } = placed();
    const link = () => doc.shapes.get(frame)!.newman!.link!;
    doc.edit('Make N', () => doc.updateAtom(front, { z: 7 }));
    let had = staleStep(undefined, structureKey(doc, doc.fragmentOf(link().front)), doc.lastStep());
    const madeStale = had.step;
    // a pure move of the structure: reported again, but the same structure
    doc.edit('Move', () => { for (const a of [...doc.fragmentOf(front)]) doc.updateAtom(a, { x: doc.atoms.get(a)!.x + 5 }); });
    had = staleStep(had, structureKey(doc, doc.fragmentOf(link().front)), doc.lastStep());
    expect(had.step).toBe(madeStale);
    // a second change to the structure: the recalculation goes with that one
    doc.edit('Make O', () => doc.updateAtom(front, { z: 8 }));
    had = staleStep(had, structureKey(doc, doc.fragmentOf(link().front)), doc.lastStep());
    expect(had.step).toBe(doc.lastStep());
    expect(had.step).not.toBe(madeStale);
  }, 60000);

  it('lets go of a bond that is gone', () => {
    const { doc, frame, front, back } = placed();
    const bond = [...doc.bonds.values()].find((b) => (b.a1 === front && b.a2 === back) || (b.a1 === back && b.a2 === front))!;
    doc.edit('Delete', () => doc.removeBond(bond.id));
    doc.edit('check', () => refitNewman(doc, new Map([['b' + bond.id, null]])));
    expect(doc.shapes.get(frame)!.newman!.link).toBeUndefined();
  }, 60000);

  it('keeps its numbers, bond and mark through a CDXML file', () => {
    const { doc, frame } = placed();
    const back = readCdxml(writeCdxml(doc)).doc;
    const s = [...back.shapes.values()].find((x) => x.newman)!;
    expect(s).toBeTruthy();
    const d = s.newman!;
    expect(d.front.length).toBe(3);
    expect(d.look.ranks[0].color).toBe('#e00000');
    expect(s.frame!.captions.length).toBe(doc.shapes.get(frame)!.frame!.captions.length);
    // the bond found again where it was drawn, and the mark by its lines
    expect(d.link).toBeTruthy();
    expect(back.atoms.has(d.link!.front) && back.atoms.has(d.link!.back)).toBe(true);
    expect(d.link!.key).toBe(structureKey(back, back.fragmentOf(d.link!.front)));
    expect(d.mark?.arrows.every((x) => back.arrows.has(x))).toBe(true);
    expect(d.mark?.shapes.every((x) => back.shapes.has(x))).toBe(true);
  }, 60000);

  it('follows a copy of its structure, and lets go when copied alone', () => {
    const { doc, frame } = placed();
    const d = doc.shapes.get(frame)!.newman!;
    // copy everything: new ids for every atom, the frame and the mark
    const atoms = new Map<number, number>(), shapes = new Map<number, number>(), arrows = new Map<number, number>(), captions = new Map<number, number>();
    doc.edit('Copy', () => {
      for (const a of [...doc.atoms.values()]) { const { id, ...rest } = a; atoms.set(id, doc.addAtom(rest.x, rest.y + 200).id); }
      for (const b of [...doc.bonds.values()]) doc.addBond(atoms.get(b.a1)!, atoms.get(b.a2)!, b.order);
      for (const r of d.mark!.arrows) { const { id: _i, ...rest } = doc.arrows.get(r)!; arrows.set(r, doc.addArrow(rest).id); }
      for (const x of d.mark!.shapes) { const { id: _i, ...rest } = doc.shapes.get(x)!; shapes.set(x, doc.addShape(rest).id); }
      const { id: _i, ...rest } = doc.shapes.get(frame)!;
      shapes.set(frame, doc.addShape(rest).id);
      remapFrames(doc, { atoms, captions, shapes, arrows });
    });
    const copy = doc.shapes.get(shapes.get(frame)!)!.newman!;
    expect(copy.link!.front).toBe(atoms.get(d.link!.front));
    expect(copy.mark!.arrows[0]).toBe(arrows.get(d.mark!.arrows[0]));
    // alone
    const alone = new Map<number, number>();
    doc.edit('Copy alone', () => {
      const { id: _i, ...rest } = doc.shapes.get(frame)!;
      alone.set(frame, doc.addShape(rest).id);
      remapFrames(doc, { atoms: new Map(), captions: new Map(), shapes: alone, arrows: new Map() });
    });
    expect(doc.shapes.get(alone.get(frame)!)!.newman!.link).toBeUndefined();
  }, 60000);
});

describe('Newman settings', () => {
  it('reads back what was kept and fills in the rest', () => {
    expect(parseNewmanPrefs(null)).toEqual(DEFAULT_NEWMAN_PREFS);
    const p = parseNewmanPrefs({ look: { radius: 9, ranks: [{ color: '#00ff00', bold: true }, 'junk'] }, kind: 'sawhorse', chart: { unit: 'kJ/mol', names: 'nope' } });
    expect(p.look.radius).toBe(2);
    expect(p.look.ranks[0]).toEqual({ color: '#00ff00', bold: true, italic: false, bond: false });
    expect(p.look.ranks[1]).toEqual(NEWMAN_LOOK.ranks[1]);
    expect(p.kind).toBe('sawhorse');
    expect(p.chart.unit).toBe('kJ/mol');
    expect(p.chart.names).toBe('textbook');
    // the ring arc and the eye: kept when right, the defaults when not
    expect(p.look.arc).toEqual({ line: 'dashed', color: '#808080', bonds: false });
    expect(p.look.eye).toBe('pupil');
    const q = parseNewmanPrefs({ look: { arc: { line: 'solid', color: '#123456', bonds: true }, eye: 'almond' } });
    expect(q.look.arc).toEqual({ line: 'solid', color: '#123456', bonds: true });
    expect(q.look.eye).toBe('almond');
    expect(parseNewmanPrefs({ look: { arc: { line: 'wavy', color: 'red' }, eye: 'wink' } }).look).toMatchObject({ arc: DEFAULT_NEWMAN_PREFS.look.arc, eye: 'pupil' });
  });
});

describe('ring arc and eye', () => {
  const g = (atom: number, angle: number, label: string, size: number, ring?: number) => ({ atom, angle, label, size, ...(ring !== undefined ? { ring } : {}) });
  /** Looking down C1–C2 of a cyclohexane ring: a ring bond on each atom, joined by the arc. */
  const ringView = (look: NewmanData['look']): NewmanData => ({
    kind: 'newman', turn: 0, conformer: 0, source: 'stable', look,
    front: [g(1, 300, '', 0, 0), g(2, 60, 'OH', 0.87), g(3, 180, 'H', 0)],
    back: [g(4, 0, '', 0, 0), g(5, 120, 'CH3', 1.74), g(6, 240, 'H', 0)],
  });
  const draw = (look: NewmanData['look']) => {
    const doc = new Doc(), m = plainMeasure(doc);
    let id = 0;
    doc.edit('Newman', () => { id = putNewman(doc, m, ringView(look), { x: 300, y: 300 }); });
    const f = doc.shapes.get(id)!.frame!;
    const arcs = f.arrows.map((x) => doc.arrows.get(x)!).filter((a) => a.sweep !== 0);
    const near = (p: { x: number; y: number }, q: { x: number; y: number }) => Math.hypot(p.x - q.x, p.y - q.y) < 0.5;
    const ringBonds = f.shapes.map((x) => doc.shapes.get(x)!).filter((x) => x.kind === 'line' && arcs.some((a) => near({ x: x.x2, y: x.y2 }, a.tail) || near({ x: x.x2, y: x.y2 }, a.head)));
    return { arcs, ringBonds };
  };

  it('draws the rest of the ring as a grey dashed arc by default, and as the settings say', () => {
    const { arcs, ringBonds } = draw(structuredClone(NEWMAN_LOOK));
    expect(arcs.length).toBe(1);
    expect(arcs[0]).toMatchObject({ line: 'dashed', color: '#808080' });
    expect(ringBonds.length).toBe(2);
    for (const b of ringBonds) expect(b.color).toBe('#000000');
    // ring bonds greyed too
    const grey = draw({ ...structuredClone(NEWMAN_LOOK), arc: { line: 'dashed', color: '#595959', bonds: true } });
    expect(grey.ringBonds.length).toBe(2);
    for (const b of grey.ringBonds) expect(b.color).toBe('#595959');
    // a projection saved before the setting existed keeps its solid black arc
    const { arc: _a, eye: _e, ...old } = structuredClone(NEWMAN_LOOK);
    const before = draw(old);
    expect(before.arcs[0].line).toBe(OLD_RING_ARC.line);
    expect(before.arcs[0].color ?? '#000000').toBe('#000000');
  });

  it('draws the eye with its lids opening toward the bond, in each style', () => {
    const front = { x: 100, y: 100 }, back = { x: 130, y: 100 }; // looking from the left, so the eye sits to the left
    for (const eye of ['plain', 'inner', 'pupil', 'almond', 'lashes'] as const) {
      const doc = new Doc();
      let got = { arrows: [] as number[], shapes: [] as number[] };
      doc.edit('eye', () => { got = drawEyeMark(doc, front, back, '#1a56db', eye); });
      const arrow = doc.arrows.get(got.arrows[0])!;
      expect(arrow.head.x).toBeGreaterThan(arrow.tail.x); // the dotted arrow points at the bond
      // the eyeball: the widest solid arc, its ends nearer the bond than the corner the lids meet at
      const ball = got.arrows.slice(1).map((x) => doc.arrows.get(x)!).sort((p, q) => Math.abs(q.tail.y - q.head.y) - Math.abs(p.tail.y - p.head.y))[0];
      const corner = Math.min(...[...got.shapes.map((x) => doc.shapes.get(x)!).filter((x) => x.kind === 'line').map((x) => Math.min(x.x1, x.x2)), ...got.arrows.slice(1).map((x) => doc.arrows.get(x)!).flatMap((a) => [a.tail.x, a.head.x])]);
      expect(ball.tail.x).toBeCloseTo(ball.head.x, 5);
      expect(ball.tail.x).toBeGreaterThan(corner + 5);
      expect(ball.tail.x).toBeLessThan(arrow.tail.x);
      const dots = got.shapes.map((x) => doc.shapes.get(x)!).filter((x) => x.kind === 'oval');
      expect(dots.length).toBe(eye === 'pupil' || eye === 'almond' ? 1 : 0);
    }
  });
});

describe('labels on their bonds', () => {
  it('puts every group\'s label at the end of its own bond, even round a crowded projection (CO2Me, Br, H in front of C(CH3)3)', () => {
    const doc = new Doc();
    const m = plainMeasure(doc);
    const L = doc.style.bondLength;
    const g = (atom: number, angle: number, label: string, size: number) => ({ atom, angle, label, size });
    const d: NewmanData = {
      kind: 'newman', turn: 0, conformer: 0, source: 'stable', look: structuredClone(NEWMAN_LOOK),
      front: [g(1, 0, 'CO2Me', 1.27), g(2, 120, 'H', 0), g(3, 240, 'Br', 0.48)],
      back: [g(4, 60, 'CH3', 1.74), g(5, 180, 'CH3', 1.74), g(6, 300, 'CH3', 1.74)],
    };
    for (const turn of [0, 60, 15]) {
      let id = 0;
      doc.edit('Newman', () => { id = putNewman(doc, m, { ...d, turn }, { x: 300, y: 300 }); });
      const f = doc.shapes.get(id)!.frame!;
      const circle = f.shapes.map((x) => doc.shapes.get(x)!).find((x) => x.kind === 'oval')!;
      const cx = (circle.x1 + circle.x2) / 2, cy = (circle.y1 + circle.y2) / 2;
      // each bond's outer end
      const ends = f.shapes.map((x) => doc.shapes.get(x)!).filter((x) => x.kind === 'line').map((x) => ({ x: x.x2, y: x.y2 }));
      expect(ends.length).toBe(6);
      const boxes = f.captions.map((c) => m.captionBox(doc.captions.get(c)!));
      expect(boxes.length).toBe(6);
      const gapTo = (b: { x1: number; y1: number; x2: number; y2: number }, p: { x: number; y: number }) => Math.hypot(Math.max(b.x1 - p.x, 0, p.x - b.x2), Math.max(b.y1 - p.y, 0, p.y - b.y2));
      // each label is next to a bond end, a different one for each (some one-to-one pairing works),
      // and never further from the middle than its bond reaches plus a label
      const near = boxes.map((b) => ends.map((e) => gapTo(b, e) < 0.3 * L));
      const match = (i: number, used: Set<number>): boolean => i === boxes.length || ends.some((_, j) => near[i][j] && !used.has(j) && match(i + 1, new Set([...used, j])));
      expect(match(0, new Set())).toBe(true);
      for (const b of boxes) expect(Math.hypot((b.x1 + b.x2) / 2 - cx, (b.y1 + b.y2) / 2 - cy)).toBeLessThan(3 * L);
      // and no two labels overlap
      for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i], b = boxes[j];
        const overlap = Math.max(0, Math.min(a.x2, b.x2) - Math.max(a.x1, b.x1)) * Math.max(0, Math.min(a.y2, b.y2) - Math.max(a.y1, b.y1));
        expect(overlap / ((a.x2 - a.x1) * (a.y2 - a.y1))).toBeLessThan(0.35);
      }
    }
  });
});

describe('carbonyl double bond (=O) and R/S stereocenter labels', () => {
  it('draws propanal carbonyl =O as a double bond in both Newman and sawhorse projections', () => {
    // Propanal (CH3CH2CH=O): trigonal planar C1 carries a C=O double bond (bond order 2) and one C–H
    // single bond; C2 carries –CH3 and two –H single bonds (Clayden, Greeves and Warren, Organic
    // Chemistry, 2nd ed., Oxford University Press, 2012, Ch. 16 & Ch. 18).
    const built = newmanPreset('propanal')!.build();
    const ex = toMolfile(built.doc, built.doc.atoms.keys());
    const fi = ex.map.indexOf(built.frontId), bi = ex.map.indexOf(built.backId);
    const model = searchModel(ex.molblock, { starts: 30, window: 6, rmsd: 0.3 })!;
    const vFront = newmanView(model, model.conformers[0].xyz, fi, bi);
    const oFront = vFront.front.find((g) => g.label === 'O')!;
    expect(oFront.order).toBe(2);
    expect(vFront.front.find((g) => g.label === 'H')!.order).toBeUndefined();

    const doc = new Doc(), m = plainMeasure(doc);
    let nId = 0, nBackId = 0, sId = 0;
    const vBack = newmanView(model, model.conformers[0].xyz, bi, fi);
    doc.edit('Propanal projections', () => {
      // Newman with =O on front C1: 2 lines for =O + 1 line for front H + 3 lines for back C2 = 6 lines + 1 circle
      nId = putNewman(doc, m, { kind: 'newman', front: vFront.front, back: vFront.back, turn: 0, conformer: 0, source: 'stable', look: structuredClone(NEWMAN_LOOK) }, { x: 200, y: 200 });
      // Newman with =O on back C1: both parallel lines of =O start cleanly on the Newman circle perimeter
      nBackId = putNewman(doc, m, { kind: 'newman', front: vBack.front, back: vBack.back, turn: 0, conformer: 0, source: 'stable', look: structuredClone(NEWMAN_LOOK) }, { x: 400, y: 200 });
      // Sawhorse: C1=O bond has order 2 (not a single bond that would add an implicit H as OH)
      sId = putNewman(doc, m, { kind: 'sawhorse', front: vFront.front, back: vFront.back, turn: 0, conformer: 0, source: 'stable', look: structuredClone(NEWMAN_LOOK) }, { x: 600, y: 200 });
    });

    const nf = doc.shapes.get(nId)!.frame!;
    expect(nf.shapes.filter((id) => doc.shapes.get(id)!.kind === 'line').length).toBe(6);

    const nbf = doc.shapes.get(nBackId)!.frame!;
    const circle = nbf.shapes.map((id) => doc.shapes.get(id)!).find((s) => s.kind === 'oval')!;
    const R = (circle.x2 - circle.x1) / 2;
    const backLines = nbf.shapes.map((id) => doc.shapes.get(id)!).filter((s) => s.kind === 'line' && Math.hypot(s.x1 - 400, s.y1 - 200) > 1);
    expect(backLines.length).toBe(3); // 2 parallel lines for =O + 1 line for –H
    for (const ln of backLines) {
      expect(Math.hypot(ln.x1 - 400, ln.y1 - 200)).toBeCloseTo(R, 4);
    }

    const sf = doc.shapes.get(sId)!.frame!;
    const sawAtomSet = new Set(sf.atoms);
    const sawBonds = [...doc.bonds.values()].filter((b) => sawAtomSet.has(b.a1) && sawAtomSet.has(b.a2));
    const doubleBonds = sawBonds.filter((b) => b.order === 2);
    expect(doubleBonds.length).toBe(1);
    const oAtomId = [doubleBonds[0].a1, doubleBonds[0].a2].find((id) => doc.atoms.get(id)!.z === 8)!;
    expect(oAtomId).toBeDefined();
    expect(doc.valenceSum(oAtomId)).toBe(2);
  }, 60000);

  it('assigns CIP (R) descriptors on chiral presets and renders (R) in both Newman and sawhorse', () => {
    // CIP priority rules: IUPAC Recommendations 2013 (Favre and Powell, Nomenclature of Organic
    // Chemistry, RSC, 2014, P-92.1.3); Clayden, Greeves and Warren, Organic Chemistry, 2nd ed., 2012, Ch. 14.
    // (2R)-2-Chloropropanal: C2 carries –Cl (1) > –CH=O (2) > –CH3 (3) > –H (4) -> (2R); C1 is achiral sp2.
    // (2R,3R)-2,3-Butanediol: C2 and C3 each carry –OH (1) > –CH(OH)CH3 (2) > –CH3 (3) > –H (4) -> (2R,3R).
    const chloro = newmanPreset('chloropropanal')!.build();
    const chloroEx = toMolfile(chloro.doc, chloro.doc.atoms.keys());
    const chloroTags = stereoTags(RDKit, chloroEx.molblock, chloroEx.inLabel, undefined, chloroEx.generic);
    expect(chloroTags.atoms).toEqual([[chloroEx.map.indexOf(chloro.backId), 'R']]);

    const diol = newmanPreset('butanediol')!.build();
    const diolEx = toMolfile(diol.doc, diol.doc.atoms.keys());
    const diolTags = stereoTags(RDKit, diolEx.molblock, diolEx.inLabel, undefined, diolEx.generic);
    const diolMap = new Map(diolTags.atoms);
    expect(diolMap.get(diolEx.map.indexOf(diol.frontId))).toBe('R');
    expect(diolMap.get(diolEx.map.indexOf(diol.backId))).toBe('R');

    const fi = diolEx.map.indexOf(diol.frontId), bi = diolEx.map.indexOf(diol.backId);
    const centres = newmanCentres(diol.doc, readMolfile(diolEx.molblock), diolEx.map, fi, bi, (mi) => diolMap.get(mi));
    expect(centres).toEqual([{ z: 6, rs: 'R' }, { z: 6, rs: 'R' }]);

    const model = searchModel(diolEx.molblock, { starts: 30, window: 6, rmsd: 0.3 })!;
    const v = newmanView(model, model.conformers[0].xyz, fi, bi);
    const look = { ...structuredClone(NEWMAN_LOOK), rs: true };
    const doc = new Doc(), m = plainMeasure(doc);
    let nId = 0, sId = 0;
    doc.edit('Butanediol R/S', () => {
      nId = putNewman(doc, m, { kind: 'newman', front: v.front, back: v.back, turn: 0, conformer: 0, source: 'stable', look, centres }, { x: 200, y: 200 });
      sId = putNewman(doc, m, { kind: 'sawhorse', front: v.front, back: v.back, turn: 0, conformer: 0, source: 'stable', look, centres }, { x: 500, y: 200 });
    });

    const nCaps = doc.shapes.get(nId)!.frame!.captions.map((id) => captionText(doc.captions.get(id)!));
    expect(nCaps.filter((t) => t === '(R)').length).toBe(2);

    const sAtoms = doc.shapes.get(sId)!.frame!.atoms.slice(0, 2).map((id) => doc.atoms.get(id)!);
    expect(sAtoms.map((a) => atomStereoText(a, null))).toEqual(['(R)', '(R)']);
  }, 60000);

  it('disables R/S Labels in askNewman when neither bond atom is an R/S stereocenter', async () => {
    HTMLDialogElement.prototype.showModal ??= function () { this.setAttribute('open', ''); };
    HTMLDialogElement.prototype.close ??= function () { this.removeAttribute('open'); };
    const fakeConf = {
      view: { front: [{ atom: 2, angle: 0, label: 'O', size: 0.6, order: 2 }, { atom: 3, angle: 180, label: 'H', size: 0 }], back: [{ atom: 4, angle: 60, label: 'CH3', size: 1.74 }, { atom: 5, angle: 180, label: 'H', size: 0 }, { atom: 6, angle: 300, label: 'H', size: 0 }], frontAtom: 0, backAtom: 1, dihedral: 60 },
      energy: 0,
      index: 0,
    };
    const p = askNewman(
      { reversed: false, kind: 'newman', source: 'stable', index: 0, turn: 0, method: 'mmff', mark: false, linked: false, ideal: true, wedges: true, rs: true, text: { auto: true } },
      { xtb: false, hasStereo: () => false, list: async () => [fakeConf], drawn: async () => fakeConf, paint: () => {}, stop: () => {} },
      false,
    );
    await new Promise((r) => setTimeout(r, 0));
    const dlg = document.querySelector<HTMLDialogElement>('dialog.newman-dialog')!;
    const rsIn = dlg.querySelector<HTMLInputElement>('input[name=rs]')!;
    expect(rsIn.disabled).toBe(true);
    expect(rsIn.checked).toBe(false);
    expect(rsIn.closest('label')!.title).toContain('stereocenter');
    dlg.querySelector<HTMLButtonElement>('[data-act=cancel]')!.click();
    expect(await p).toBeNull();
  });
});
