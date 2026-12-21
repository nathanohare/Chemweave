// @vitest-environment jsdom
//
// Newman and sawhorse projections, TLC plates and gels, crystal structure pictures, torsional energy
// charts and Map Atoms: one test for each fix, and the cases beside it (drawings saved by earlier
// versions, a structure only moved or turned). Handedness is compared between drawings of one molecule,
// or of its mirror image, made by RDKit; no value here comes from the code under test.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { Doc, type Atom, type BondDisplay, type Shape, type ShapeMath } from '../src/model';
import { ACS_1996 } from '../src/style';
import { Editor } from '../src/editor/editor';
import { POINTS } from '../src/editor/arrange';
import { Renderer, withMeasure } from '../src/render/renderer';
import { arialWidth } from '../src/text-metrics';
import { plainMeasure } from '../src/chem/reaction';
import { addMolfile } from '../src/io/chem-formats';
import { remapFrames } from '../src/io/remap-refs';
import { writeCdxml } from '../src/io/cdxml-write';
import { readCdxml } from '../src/io/cdxml';
import { writePptx, type PptxOptions } from '../src/io/pptx-write';
import { readPptx } from '../src/io/pptx-read';
import { Deck } from '../src/deck/deck';
import { changedMathBox, shapeMathSize } from '../src/deck/equation';
import { readCif } from '../src/chem/cif';
import { askCrystal, crystalFromBlock } from '../src/ui/crystal-dialog';
import { askPlate } from '../src/ui/plate-dialog';
import { fromDataUrl } from '../src/render/images';
import { cropTo } from '../src/objects';
import { fragmentKey, NEWMAN_LOOK, putMark, putNewman, refitNewman, structureKey, type NewmanData } from '../src/design/newman';
import { newPlate, parseMarks, putPlate, refitPlates, spotRows, spotText, type PlateData, type SpotRow } from '../src/design/plates';
import { addFigure } from '../src/cli/figures';
import { putTorsion, type TorsionData } from '../src/design/torsion';
import { applyAtomMap, BROKEN_COLOUR, MADE_COLOUR, mapAtoms } from '../src/morph/atom-map';

(globalThis as unknown as { ResizeObserver?: unknown }).ResizeObserver ??= class { observe() {} disconnect() {} };
(globalThis as unknown as { Path2D?: unknown }).Path2D ??= class { constructor() { return new Proxy(this, { get: () => () => {} }); } };
// (no frames are painted: jsdom has no canvas context)
window.requestAnimationFrame = () => 0;
HTMLCanvasElement.prototype.getContext = (() => new Proxy<Record<string, unknown>>({}, { get: (t, k: string) => (k in t ? t[k] : () => ({ width: 0, addColorStop: () => {} })), set: (t, k: string, v) => { t[k] = v; return true; } })) as never;
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.open = true; };
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) { this.open = false; };

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);

function editorOn(doc: Doc): Editor {
  document.body.innerHTML = '';
  const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
  host.append(scene, overlay);
  document.body.append(host);
  overlay.setPointerCapture = () => {};
  const ed = new Editor(doc, new Renderer(scene, overlay), host);
  ed.setTool('select');
  return ed;
}

/** A structure drawn by RDKit, its atoms in SMILES order. */
function draw(doc: Doc, smiles: string, opts: { hydrogens?: boolean; other?: boolean } = {}): number[] {
  const m = opts.hydrogens ? RDKit.get_mol(smiles, JSON.stringify({ removeHs: false })) : RDKit.get_mol(smiles);
  m.set_new_coords(!!opts.other);
  let ids: number[] = [];
  doc.edit('Draw', () => { ids = addMolfile(doc, m.get_molblock(), 200, 200); });
  m.delete();
  return ids;
}

const group = (label: string, angle: number) => ({ label, angle } as NewmanData['front'][number]);
/** A projection of the bond front–back beside the structure, linked, with its viewing mark. */
function project(doc: Doc, front: number, back: number, extra: Partial<NewmanData> = {}): number {
  const ids = [...doc.fragmentOf(front)];
  const d: NewmanData = {
    kind: 'newman', front: [group('CH3', 0), group('H', 120), group('OH', 240)], back: [group('H', 60), group('CH3', 180), group('H', 300)],
    turn: 0, conformer: 0, source: 'stable', look: structuredClone(NEWMAN_LOOK), link: { atoms: ids, front, back, key: structureKey(doc, ids) }, ...extra,
  };
  let id = 0;
  doc.edit('Newman', () => { d.mark = putMark(doc, d, '#1a56db'); id = putNewman(doc, plainMeasure(doc), d, { x: 500, y: 200 }); });
  return id;
}
/** What an edit makes stale. */
function staleAfter(doc: Doc, f: () => void): number[] {
  let stale: number[] = [];
  doc.beforeCommit = (before) => { stale = refitNewman(doc, before); };
  try { doc.edit('Edit', f); } finally { doc.beforeCommit = null; }
  return stale;
}
/** The key an earlier version saved: no radicals, no stereocenters. */
function oldKey(doc: Doc, front: number): string {
  const ids = [...doc.fragmentOf(front)].sort((p, q) => p - q);
  const atoms = ids.map((id) => { const a = doc.atoms.get(id)!; return `${id}:${a.z}:${a.label ?? ''}:${a.charge}:${a.isotope}`; });
  const bonds = [...doc.bonds.values()].filter((b) => ids.includes(b.a1)).map((b) => `${b.a1}-${b.a2}:${b.order}:${b.display}`).sort();
  return `${atoms.join(',')}|${bonds.join(',')}`;
}
const saveOld = (doc: Doc, frame: number) => doc.edit('Old file', () => {
  const d = doc.shapes.get(frame)!.newman!;
  doc.updateShape(frame, { newman: { ...d, link: { ...d.link!, key: oldKey(doc, d.link!.front) } } });
});
const mirror = (doc: Doc, ids: Iterable<number>) => { for (const id of ids) doc.updateAtom(id, { x: 400 - doc.atoms.get(id)!.x }); };
const turn = (doc: Doc, ids: Iterable<number>, deg: number) => {
  const c = Math.cos((deg * Math.PI) / 180), s = Math.sin((deg * Math.PI) / 180);
  for (const id of ids) { const a = doc.atoms.get(id)!; doc.updateAtom(id, { x: a.x * c - a.y * s + 17, y: a.x * s + a.y * c - 9 }); }
};
/** The stereocenters in a key, by atom: '+' or '-'. */
const hands = (key: string) => new Map((key.split('|').pop() || '').split(',').filter(Boolean).map((h) => [Number(h.slice(0, -1)), h.slice(-1)]));

// (no source needed: these only have stereocenters of many kinds; a drawing is compared with other drawings of the same SMILES)
const STEREO = [
  'CC[C@@H](C)O', 'F[C@](Cl)(Br)C', 'C[C@H](N)C(=O)O', 'O=C(O)[C@H](O)[C@@H](O)C(=O)O',
  'C[S@](=O)CC', 'C[S@+](CC)CCC', 'CC[N@+](C)(CCC)c1ccccc1', 'CC[P@](=O)(OC)c1ccccc1', 'C[P@@](CC)c1ccccc1', 'CC[Si@](C)(F)CCC',
  'OC[C@H]1O[C@@H](O)[C@H](O)[C@@H](O)[C@@H]1O', 'C[C@]12CC[C@H]3[C@@H](CC=C4C[C@@H](O)CC[C@]34C)[C@@H]1CC[C@@H]2O',
  'C1CC[C@H]2CCCC[C@@H]2C1', 'C[C@@H]1CC[C@H](C(C)C)[C@@H](O)C1',
];

describe('a linked projection and the handedness of its structure', () => {
  it('is worked out again after a plain flip turns its structure into the mirror image', () => {
    const doc = new Doc();
    // (no source needed: butan-2-ol as either enantiomer, only its mirror image is asked for)
    const [c1, c2, c3] = draw(doc, 'CC[C@@H](C)O');
    const frame = project(doc, c3, c2, { kind: 'sawhorse' });
    const ed = editorOn(doc);
    const stale: number[][] = [];
    ed.onNewmanStale = (f) => { stale.push(f); };
    ed.sel.atoms = new Set(doc.fragmentOf(c1));
    ed.flip('h');
    return Promise.resolve().then(() => {
      expect(stale).toEqual([[frame]]);
      // the window's recalculation finds the structure changed
      expect(fragmentKey(doc, c3)).not.toBe(doc.shapes.get(frame)!.newman!.link!.key);
      // undone in one step: the structure is the one the projection shows
      doc.undo();
      expect(fragmentKey(doc, c3)).toBe(doc.shapes.get(frame)!.newman!.link!.key);
    });
  });

  it('sees every stereocenter turned over by a mirror image, and none by moving or turning the structure', () => {
    for (const hydrogens of [false, true]) for (const smiles of STEREO) {
      const doc = new Doc();
      const ids = draw(doc, hydrogens ? smiles.replace('[C@@H]', '[C@@]([H])') : smiles, { hydrogens });
      const key = structureKey(doc, ids), was = hands(key);
      const centers = new Set([...doc.bonds.values()].filter((b) => b.display === 'wedge' || b.display === 'hashWedge').map((b) => b.a1));
      expect([...was.keys()].sort(), smiles).toEqual([...centers].sort());
      expect(was.size, smiles).toBeGreaterThan(0);
      for (const deg of [7, 30, 90, 123.4, 180, 269, 330]) {
        doc.edit('Turn', () => turn(doc, ids, deg));
        expect(structureKey(doc, ids), `${smiles} turned ${deg}`).toBe(key);
      }
      doc.edit('Mirror', () => mirror(doc, ids));
      const now = hands(structureKey(doc, ids));
      expect(now.size).toBe(was.size);
      for (const [id, h] of was) expect(now.get(id), `${smiles} atom ${id}`).toBe(h === '+' ? '-' : '+');
    }
  });

  it('reads one molecule drawn two ways (other wedges, other layout) as the same hands', () => {
    let both = 0;
    for (const smiles of STEREO) {
      const a = new Doc(), b = new Doc();
      const ia = draw(a, smiles), ib = draw(b, smiles, { other: true });
      expect(ib).toEqual(ia);
      const ha = hands(structureKey(a, ia)), hb = hands(structureKey(b, ib));
      for (const [id, h] of ha) if (hb.has(id)) { both++; expect(hb.get(id), `${smiles} atom ${id}`).toBe(h); }
    }
    expect(both).toBeGreaterThan(20);
  });

  it('reads a T, a cross with a wedge opposite a hash, an H-Dot and a chair\'s depths, and nothing at a wedge\'s wide end', () => {
    /** Bonds from the middle atom at these angles: display, and depth of the atom there. */
    const star = (arms: [number, BondDisplay, number?][], patch: Partial<Atom> = {}, wide = false) => {
      const doc = new Doc();
      const ids: number[] = [];
      doc.edit('Draw', () => {
        const c = doc.addAtom(200, 200, 6, patch).id;
        ids.push(c);
        arms.forEach(([deg, display, depth], i) => {
          const r = (deg * Math.PI) / 180;
          const o = doc.addAtom(200 + 14 * Math.cos(r), 200 + 14 * Math.sin(r), [9, 17, 35, 6][i], depth === undefined ? {} : { depth }).id;
          ids.push(o);
          if (wide) doc.addBond(o, c, 1, display); else doc.addBond(c, o, 1, display);
        });
      });
      return { doc, ids };
    };
    const flips = ({ doc, ids }: ReturnType<typeof star>) => {
      const key = structureKey(doc, ids), was = hands(key).get(ids[0]);
      for (const deg of [11, 45, 90, 180, 200]) { doc.edit('Turn', () => turn(doc, ids, deg)); expect(structureKey(doc, ids)).toBe(key); }
      doc.edit('Mirror', () => mirror(doc, ids));
      return [was, hands(structureKey(doc, ids)).get(ids[0])].join('');
    };
    expect(['+-', '-+']).toContain(flips(star([[0, 'solid'], [90, 'wedge'], [180, 'solid']])));
    expect(['+-', '-+']).toContain(flips(star([[0, 'wedge'], [90, 'solid'], [180, 'hashWedge'], [270, 'solid']])));
    expect(['+-', '-+']).toContain(flips(star([[0, 'solid'], [120, 'solid'], [240, 'solid']], { hDot: 'dot' })));
    expect(['+-', '-+']).toContain(flips(star([[0, 'solid', 0], [120, 'solid', 0], [240, 'solid', 0], [10, 'solid', 12]], { depth: 4 })));
    expect(flips(star([[0, 'solid'], [120, 'solid'], [240, 'wedge']], {}, true))).toBe('');
  });

  it('keeps a projection saved by an earlier version as it is, and notices the first real change to its structure', () => {
    const doc = new Doc();
    // (no source needed: butan-2-ol with a radical, only compared with itself)
    const ids = draw(doc, 'CC[C@@H](C)O');
    doc.edit('Radical', () => doc.updateAtom(ids[0], { radical: 'doublet' }));
    const frame = project(doc, ids[2], ids[1]);
    // its label moved by hand, then saved with the old key
    const cap = doc.shapes.get(frame)!.frame!.captions[0];
    doc.edit('Hand edit', () => doc.updateCaption(cap, { x: 999 }));
    saveOld(doc, frame);
    const link = () => doc.shapes.get(frame)!.newman!.link!;
    const old = link().key;
    // moved, turned, a highlight, an edit elsewhere: nothing is stale and nothing is redrawn
    expect(staleAfter(doc, () => turn(doc, ids, 40))).toEqual([]);
    expect(staleAfter(doc, () => doc.updateAtom(ids[0], { highlight: '#ffff00' }))).toEqual([]);
    expect(staleAfter(doc, () => { doc.addAtom(900, 900); })).toEqual([]);
    expect(link().key).toBe(old);
    expect(fragmentKey(doc, ids[2], old)).toBe(old);
    expect(doc.captions.get(cap)!.x).toBe(999);
    // flipped: stale, and a recalculation finds it changed; undone, it is up to date again
    expect(staleAfter(doc, () => mirror(doc, ids))).toEqual([frame]);
    expect(fragmentKey(doc, ids[2], link().key)).not.toBe(link().key);
    doc.undo();
    expect(fragmentKey(doc, ids[2], link().key)).toBe(link().key);
    // (and the app's recalculation compares them so, the old key in its own form)
    expect(readFileSync(join(__dirname, '../src/main.ts'), 'utf8')).toContain('fragmentKey(doc, d.link.front, d.link.key) === d.link.key) return;');
    // the radical taken off: stale too
    expect(staleAfter(doc, () => doc.updateAtom(ids[0], { radical: undefined }))).toEqual([frame]);
  });

  it('stays up to date in a copy, whose atoms have other ids', () => {
    const doc = new Doc();
    // (no source needed: a structure copied, compared with itself)
    const ids = draw(doc, 'C[C@@H]1CC[C@H](C(C)C)[C@@H](O)C1');
    const frame = project(doc, ids[1], ids[0]);
    const atoms = new Map<number, number>();
    let copy = 0;
    doc.edit('Copy', () => {
      for (const id of [...ids].reverse()) { const { id: _, ...a } = doc.atoms.get(id)!; atoms.set(id, doc.addAtom(a.x + 300, a.y, a.z, a).id); }
      for (const b of [...doc.bonds.values()].filter((x) => ids.includes(x.a1))) { const { id: _, a1, a2, order, display, ...rest } = b; doc.addBond(atoms.get(a1)!, atoms.get(a2)!, order, display, rest); }
      const { id: _, ...s } = doc.shapes.get(frame)!;
      copy = doc.addShape(structuredClone(s) as Omit<Shape, 'id'>).id;
      remapFrames(doc, { atoms, captions: new Map(), arrows: new Map(), shapes: new Map([[frame, copy]]) });
    });
    expect(staleAfter(doc, () => turn(doc, atoms.values(), 77))).toEqual([]);
    expect(staleAfter(doc, () => mirror(doc, atoms.values()))).toEqual([copy]);
  });

  it('is worked out again when an atom becomes a radical', () => {
    const doc = new Doc();
    // (no source needed: butane)
    const ids = draw(doc, 'CCCC');
    const frame = project(doc, ids[1], ids[2]);
    expect(staleAfter(doc, () => doc.updateAtom(ids[1], { radical: 'doublet' }))).toEqual([frame]);
    expect(fragmentKey(doc, ids[1])).not.toBe(doc.shapes.get(frame)!.newman!.link!.key);
  });

  it('is worked out again when an atom becomes a point of attachment', () => {
    const doc = new Doc();
    const ids = draw(doc, 'CCCC'); // (no source needed: butane)
    const frame = project(doc, ids[1], ids[2]);
    expect(staleAfter(doc, () => doc.updateAtom(ids[0], { attach: 'wavy' }))).toEqual([frame]);
  });

  it('reads the hand RDKit reads, in every drawing whose reading IUPAC gives', () => {
    // Drawn as J. Brecher, Pure Appl. Chem. 2006, 78, 1897 (IUPAC recommendations) calls preferred or
    // acceptable: three bonds as ST-1.2.1 and ST-1.2.2; four as ST-1.1.1, ST-1.1.2 and ST-1.1.3. (T-shaped
    // ones, ST-1.2.12, two plain bonds apart, ST-1.1.10, and the like have no certain reading.)
    // The hands themselves are RDKit's: CIP label of a carbon with F, Cl, Br (and CH3), read from the same molfile.
    const to = (p: number, q: number) => (((q - p) % 360) + 360) % 360;
    const clear = (arms: { deg: number; mark: number }[]) => {
      const s = [...arms].sort((p, q) => to(0, p.deg) - to(0, q.deg)), n = s.length;
      const gaps = s.map((p, i) => ({ p: p.mark, q: s[(i + 1) % n].mark, g: to(p.deg, s[(i + 1) % n].deg) }));
      if (gaps.some((x) => x.g < 20)) return false;
      const wide = gaps.find((x) => x.g >= 178), marks = arms.filter((x) => x.mark);
      const plain = gaps.find((x) => !x.p && !x.q);
      if (n === 3 && marks.length === 1) return !wide;
      if (n === 3) return !!wide && wide.g > 182 && (!wide.p || !wide.q);
      if (marks.length === 1) return !wide;
      if (marks.length === 2) return marks[0].mark !== marks[1].mark && !!plain && plain.g < 178 && gaps.find((x) => x.p && x.q)!.g < plain.g;
      return gaps.every((x) => Math.abs(x.g - 90) < 1e-6 && x.p === -x.q);
    };
    const molfile = (arms: { deg: number; mark: number }[]) => ['', '  test', '', `${String(arms.length + 1).padStart(3)}${String(arms.length).padStart(3)}  0  0  1  0  0  0  0  0999 V2000`,
      `${'0.0000'.padStart(10).repeat(3)} C   0  0`,
      ...arms.map((x, i) => `${(1.5 * Math.cos((x.deg * Math.PI) / 180)).toFixed(4).padStart(10)}${(1.5 * Math.sin((x.deg * Math.PI) / 180)).toFixed(4).padStart(10)}    0.0000 ${['F', 'Cl', 'Br', 'C'][i].padEnd(3)} 0  0`),
      ...arms.map((x, i) => `  1${String(i + 2).padStart(3)}  1${String(x.mark === 1 ? 1 : x.mark === -1 ? 6 : 0).padStart(3)}`), 'M  END', ''].join('\n');
    let seed = 7;
    const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
    const seen = new Map<string, Set<string>>();
    const count = new Map<string, number>();
    const marksOf = [[0, 0, 1], [0, -1, 0], [1, 0, -1], [0, 0, 1, 0], [-1, 0, 0, 0], [1, -1, 0, 0], [0, 1, 0, -1], [1, -1, 1, -1], [1, 1, -1, -1]];
    for (const marks of marksOf) for (let k = 0; k < 400; k++) {
      const square = marks.every(Boolean);
      const order = [0, 90, 180, 270].map((d) => ({ d, r: rnd() })).sort((p, q) => p.r - q.r).map((x) => x.d + 11);
      const arms = marks.map((mark, i) => ({ mark, deg: square ? order[i] : rnd() * 360 }));
      if (!clear(arms)) continue;
      const block = molfile(arms), m = RDKit.get_mol(block);
      const cip = (JSON.parse(m.get_stereo_tags()).CIP_atoms as [number, string][]).find(([i]) => i === 0)?.[1];
      m.delete();
      const doc = new Doc();
      let ids: number[] = [];
      doc.edit('Draw', () => { ids = addMolfile(doc, block, 0, 0); });
      const kind = String(marks.length), name = marks.map((x) => '-0+'[x + 1]).join('');
      count.set(name, (count.get(name) ?? 0) + 1);
      const pair = `${cip} ${hands(structureKey(doc, ids)).get(ids[0])}`;
      seen.set(kind, (seen.get(kind) ?? new Set()).add(pair));
    }
    // each label goes with one hand, always the same one
    for (const pairs of seen.values()) { expect(pairs.size, [...pairs].join('; ')).toBe(2); expect(new Set([...pairs].flatMap((p) => p.split(' '))).size).toBe(4); }
    expect(seen.size).toBe(2);
    for (const marks of marksOf) expect(count.get(marks.map((x) => '-0+'[x + 1]).join('')), String(marks)).toBeGreaterThan(20);
  });

  it('is worked out again when part of its structure is deleted together with its eye mark', () => {
    const doc = new Doc();
    // (no source needed: pentane)
    const ids = draw(doc, 'CCCCC');
    const frame = project(doc, ids[1], ids[2]);
    const mark = doc.shapes.get(frame)!.newman!.mark!;
    const stale = staleAfter(doc, () => {
      for (const x of mark.arrows) doc.removeArrow(x);
      for (const x of mark.shapes) doc.removeShape(x);
      doc.removeAtom(ids[4]);
    });
    expect(stale).toEqual([frame]);
    expect(doc.shapes.get(frame)!.newman!.mark).toBeUndefined();
    expect(doc.shapes.get(frame)!.newman!.link).toBeDefined();
    // the mark deleted with one of the bond's own atoms: the projection lets go of the structure
    const two = project(doc, ids[1], ids[2]), m2 = doc.shapes.get(two)!.newman!.mark!;
    staleAfter(doc, () => { doc.removeArrow(m2.arrows[0]); doc.removeAtom(ids[2]); });
    expect(doc.shapes.get(two)!.newman!.link).toBeUndefined();
  });
});

describe('a projection\'s look', () => {
  const ovals = (doc: Doc, frame: number) => doc.shapes.get(frame)!.newman!.mark!.shapes.filter((x) => doc.shapes.get(x)!.kind === 'oval').length;

  it('draws a viewing mark with the eye of the new style, at once and when its structure moves', () => {
    const doc = new Doc();
    // (no source needed: butane)
    const ids = draw(doc, 'CCCC');
    const frame = project(doc, ids[1], ids[2], { look: { ...structuredClone(NEWMAN_LOOK), eye: 'pupil' } });
    const before = doc.shapes.get(frame)!.newman!.mark!;
    expect(ovals(doc, frame)).toBe(1);
    const ed = editorOn(doc);
    ed.restyleNewman({ ...structuredClone(NEWMAN_LOOK), eye: 'lashes' });
    const mark = doc.shapes.get(frame)!.newman!.mark!;
    expect(mark.eye).toBe('lashes');
    expect(ovals(doc, frame)).toBe(0);
    for (const x of [...before.arrows, ...before.shapes]) expect(doc.arrows.has(x) || doc.shapes.has(x)).toBe(false);
    // one step to undo it all
    doc.undo();
    expect(doc.shapes.get(frame)!.newman!.mark).toEqual(before);
    expect(ovals(doc, frame)).toBe(1);
    // a mark an earlier version left in the old style is drawn in its look's when the structure moves
    doc.edit('Old', () => { const d = doc.shapes.get(frame)!.newman!; doc.updateShape(frame, { newman: { ...d, look: { ...d.look, eye: 'lashes' } } }); });
    // (found again by its own eye on opening the file)
    const back = readCdxml(writeCdxml(doc)).doc;
    const f2 = [...back.shapes.values()].find((s) => s.newman)!;
    expect(f2.newman!.mark?.eye).toBe('pupil');
    doc.edit('Move', () => { for (const id of ids) doc.updateAtom(id, { x: doc.atoms.get(id)!.x + 30 }); });
    expect(doc.shapes.get(frame)!.newman!.mark!.eye).toBe('lashes');
    expect(ovals(doc, frame)).toBe(0);
  });

  it('draws the viewing mark again when one projection\'s eye is changed', () => {
    const doc = new Doc();
    const ids = draw(doc, 'CCCC'); // (no source needed: butane)
    const frame = project(doc, ids[1], ids[2]);
    editorOn(doc).relookNewman(frame, { eye: 'lashes' });
    expect(doc.shapes.get(frame)!.newman!.mark!.eye).toBe('lashes');
    expect(ovals(doc, frame)).toBe(0);
  });

  it('leaves a viewing mark moved by hand where it is when the eye stays the same', () => {
    const doc = new Doc();
    const ids = draw(doc, 'CCCC'); // (no source needed: butane)
    const frame = project(doc, ids[1], ids[2]);
    const arrow = doc.shapes.get(frame)!.newman!.mark!.arrows[0];
    doc.edit('Drag', () => { const a = doc.arrows.get(arrow)!; doc.updateArrow(arrow, { tail: { x: a.tail.x + 5, y: a.tail.y } }); });
    const at = doc.arrows.get(arrow)!.tail.x;
    const { eye: _, ...plain } = structuredClone(NEWMAN_LOOK);
    editorOn(doc).restyleNewman({ ...plain, ...(doc.shapes.get(frame)!.newman!.look.eye ? { eye: doc.shapes.get(frame)!.newman!.look.eye } : {}), dot: true });
    expect(doc.arrows.get(arrow)?.tail.x).toBe(at);
  });

  it('writes a sawhorse\'s labels at the size asked for when atom labels and captions differ', () => {
    const sizes = (labelSize: number, captionSize: number, size?: number) => {
      const doc = new Doc();
      doc.style = { ...ACS_1996, labelSize, captionSize };
      const ids = draw(doc, 'CCCC'); // (no source needed: butane)
      const frame = project(doc, ids[1], ids[2], { kind: 'sawhorse', look: { ...structuredClone(NEWMAN_LOOK), text: { auto: false, ...(size ? { size } : {}) } } });
      // (the renderer writes an atom label at the drawing's label size times the atom's scale)
      return doc.shapes.get(frame)!.frame!.atoms.map((a) => doc.atoms.get(a)!).filter((a) => a.label).map((a) => labelSize * (a.s ?? 1));
    };
    for (const [l, c] of [[10, 14], [6, 6.5], [14, 10], [10, 10]]) {
      const got = sizes(l, c, 10);
      expect(got.length).toBeGreaterThan(0);
      for (const s of got) expect(s).toBeCloseTo(10, 5);
    }
    // none asked for: 2 points under the captions, as in the Newman projection
    for (const s of sizes(10, 14)) expect(s).toBeCloseTo(12, 5);
  });
});

describe('a crystal structure\'s picture cropped', () => {
  const crystal = () => crystalFromBlock(readCif(readFileSync(join(__dirname, 'crystal', 'test-acid.cif'), 'utf8'))[0]);
  const svg = (s: Shape) => new TextDecoder().decode(fromDataUrl(s.src!).bytes);
  const box = (s: Shape) => ({ w: s.x2 - s.x1, h: s.y2 - s.y1 });
  function placed() {
    const doc = new Doc();
    doc.style = { ...ACS_1996 };
    let id = 0;
    doc.edit('Crystal', () => { id = putPlate(doc, POINTS, { ...newPlate('crystal', 14.4), w: 300, h: 200, crystal: crystal() }, { x: 10, y: 20 }); });
    doc.beforeCommit = (before) => refitPlates(doc, before, POINTS);
    return { doc, id, pic: () => doc.shapes.get(id)! };
  }

  it('keeps its size and shows the part left, not the whole squeezed and cut again', () => {
    const { doc, id, pic } = placed();
    const src = pic().src;
    doc.edit('Crop', () => doc.updateShape(id, cropTo(pic(), { l: 0, t: 0, r: 0.5, b: 0 })));
    expect(box(pic())).toEqual({ w: 150, h: 200 });
    expect(pic().src).toBe(src);
    expect(pic().plate).toMatchObject({ w: 300, h: 200 });
    // resized while cropped: drawn again at twice the whole size, the crop kept
    doc.edit('Resize', () => doc.updateShape(id, { x2: pic().x1 + 300, y2: pic().y1 + 400 }));
    expect(pic().plate).toMatchObject({ w: 600, h: 400 });
    expect(pic().px).toEqual({ w: 600, h: 400 });
    expect(pic().crop).toEqual({ l: 0, t: 0, r: 0.5, b: 0 });
    // changed in its window: the part shown keeps its size
    doc.edit('Edit', () => { putPlate(doc, POINTS, { ...pic().plate! }, { x: pic().x1, y: pic().y1 }, id); });
    expect(box(pic())).toEqual({ w: 300, h: 400 });
    expect(pic().plate).toMatchObject({ w: 600, h: 400 });
    // the crop taken off: the whole
    doc.edit('Uncrop', () => doc.updateShape(id, cropTo(pic(), { l: 0, t: 0, r: 0, b: 0 })));
    expect(box(pic())).toEqual({ w: 600, h: 400 });
    expect(pic().plate).toMatchObject({ w: 600, h: 400 });
  });

  it('is left alone by a move after an earlier version drew it squeezed, and drawn whole at the next resize', () => {
    const { doc, id, pic } = placed();
    doc.edit('Old file', () => doc.updateShape(id, { x2: 160, crop: { l: 0, t: 0, r: 0.5, b: 0 } }));
    doc.beforeCommit = null;
    doc.edit('Old file', () => doc.updateShape(id, { src: 'data:image/svg+xml,old', plate: { ...pic().plate!, w: 150 } }));
    doc.beforeCommit = (before) => refitPlates(doc, before, POINTS);
    doc.edit('Move', () => doc.updateShape(id, { x1: pic().x1 + 5, x2: pic().x2 + 5 }));
    expect(pic().src).toBe('data:image/svg+xml,old');
    doc.edit('Edit', () => { putPlate(doc, POINTS, { ...pic().plate! }, { x: pic().x1, y: pic().y1 }, id); });
    expect(box(pic()).w).toBeCloseTo(150, 6);
    expect(pic().plate!.w).toBeCloseTo(300, 6);
  });

  it('is an equation too: changing it keeps the crop and how much it was enlarged', () => {
    const math = { tex: 'a+b', size: 20 } as ShapeMath, longer = { ...math, tex: 'a+b+c+d' };
    const measure = (t: string, s: number) => arialWidth(t, s);
    const a = shapeMathSize(math, measure), b = shapeMathSize(longer, measure);
    // twice its own size, the right half cropped off
    const s = { x1: 10, y1: 20, x2: 10 + a.w, y2: 20 + 2 * a.h, crop: { l: 0, t: 0, r: 0.5, b: 0 }, math };
    const got = changedMathBox(s, longer, measure);
    expect(got.x2 - got.x1).toBeCloseTo(b.w, 6);
    expect(got.y2 - got.y1).toBeCloseTo(2 * b.h, 6);
    // not cropped: twice its own size, as before
    const all = changedMathBox({ ...s, x2: 10 + 2 * a.w, crop: undefined }, longer, measure);
    expect(all.x2 - all.x1).toBeCloseTo(2 * b.w, 6);
  });

  it('keeps its size in the window when an earlier version cropped it and the size is not whole', async () => {
    const { doc, id, pic } = placed();
    doc.beforeCommit = null;
    // as an earlier version left it: the whole squeezed into the box, which a drag had made 150.3 by 200.4
    const old = (w: number, h: number) => doc.edit('Old file', () => doc.updateShape(id, { x1: 10, y1: 20, x2: 10 + w, y2: 20 + h, crop: { l: 0, t: 0, r: 0.5, b: 0 }, plate: { ...pic().plate!, w, h } }));
    const apply = (plate: PlateData) => doc.edit('Edit', () => { putPlate(doc, POINTS, plate, { x: pic().x1, y: pic().y1 }, id); });
    old(150.3, 200.4);
    const got = askCrystal(pic().plate!, 14.4, {} as never);
    document.querySelector('dialog.crystal-dialog form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    apply((await got)!);
    expect(box(pic()).w).toBeCloseTo(150.3, 6);
    expect(box(pic()).h).toBeCloseTo(200.4, 6);
    expect(pic().plate!.w).toBeCloseTo(300.6, 6);
    // a size given back rounded is no change either; one of the two changed leaves the other
    old(150.3, 200.4);
    apply({ ...pic().plate!, w: 150, h: 100 });
    expect(box(pic()).w).toBeCloseTo(150.3, 6);
    expect(box(pic()).h).toBeCloseTo(100, 6);
    // and a new size is the size of the whole
    apply({ ...pic().plate!, w: 304 });
    expect(box(pic()).w).toBeCloseTo(152, 6);
    document.querySelector('dialog.crystal-dialog')?.remove();
  });

  it('keeps its crop through a ChemDraw file and a PowerPoint slide', async () => {
    const { doc, id, pic } = placed();
    doc.edit('Crop', () => doc.updateShape(id, cropTo(pic(), { l: 0.25, t: 0, r: 0.25, b: 0.5 })));
    const check = (s: Shape | undefined) => {
      expect(s?.plate?.kind).toBe('crystal');
      expect(s!.crop!.l).toBeCloseTo(0.25, 3);
      expect(s!.crop!.b).toBeCloseTo(0.5, 3);
      expect(box(s!).w).toBeCloseTo(150, 0);
      expect(s!.plate!.w).toBeCloseTo(300, 0);
      expect(s!.plate!.h).toBeCloseTo(200, 0);
      expect(svg(s!)).toMatch(/width="(300|299\.\d+|300\.\d+)/);
    };
    check([...readCdxml(writeCdxml(doc)).doc.shapes.values()].find((s) => s.plate));
    const deck = Deck.design(new Doc(), { w: 960, h: 540 });
    const d = deck.docOf(0);
    d.edit('Crystal', () => { const { id: _, ...s } = pic(); d.addShape(s); });
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const opts: PptxOptions = { async picture() { return { png, svg: '<svg xmlns="http://www.w3.org/2000/svg"/>', box: { x1: 0, y1: 0, x2: 1, y2: 1 } }; }, async svgToPng() { return png; } };
    const bytes = await writePptx({ size: deck.size, master: deck.master, design: true, slides: [{ layout: 'blank', doc: d, notes: '' }] }, opts);
    check([...readPptx(bytes).slides[0].contents.shapes.values()].find((s) => s.kind === 'picture'));
  });
});

describe('numbers typed for spots and bands', () => {
  const row = (rf: string, more: Partial<SpotRow> = {}): SpotRow => ({ rf, strength: '', size: '', streak: false, color: '', ...more });
  const at = (text: string, kind: 'tlc' | 'gel') => parseMarks(text, kind).map((m) => m.at);
  const bands = (marks: string) => {
    const doc = new Doc();
    doc.style = { ...ACS_1996 };
    let id = 0;
    const d: PlateData = { ...newPlate('gel', 14.4), sizes: false, lanes: [{ label: '1', marks }] };
    doc.edit('Gel', () => { id = putPlate(doc, POINTS, d, { x: 0, y: 0 }); });
    return doc.shapes.get(id)!.frame!.shapes.map((s) => doc.shapes.get(s)!).filter((s) => s.rounded).length;
  };
  afterEach(() => { for (const d of document.querySelectorAll('dialog')) d.remove(); });

  it('draws no gel band for a size of 0', () => {
    expect(bands('10, 0, 5')).toBe(2);
    expect(bands('0')).toBe(0);
    expect(bands('')).toBe(0);
  });

  it('reads a thousands comma in a gel\'s sizes, and a list without spaces as a list', () => {
    expect(at('1,000, 500', 'gel')).toEqual([1000, 500]);
    expect(at('10,000 faint; 1,500 strong blue; 750', 'gel')).toEqual([10000, 1500, 750]);
    expect(at('1,000', 'gel')).toEqual([1000]);
    expect(bands('1,000, 500')).toBe(2);
    expect(spotRows('1,000 faint, 500').map((r) => [r.rf, r.strength])).toEqual([['1000', 'faint'], ['500', '']]);
    expect(at('1,000bp, 500bp', 'gel')).toEqual([1000, 500]);
    // tight throughout: a group of digits starting with 0 can only belong to the number before it
    expect(at('1,000,500', 'gel')).toEqual([1000, 500]);
    expect(at('3,000,2,000,1,500,1,000,500', 'gel')).toEqual([3000, 2000, 1500, 1000, 500]);
    // lists with commas both tight and spaced stay the sizes they were
    expect(at('200,100, 50', 'gel')).toEqual([200, 100, 50]);
    expect(at('250,150,100, 75, 50', 'gel')).toEqual([250, 150, 100, 75, 50]);
    expect(at('500,400\n300', 'gel')).toEqual([500, 400, 300]);
    expect(at('900,800,700; 600', 'gel')).toEqual([900, 800, 700, 600]);
    expect(at('75,100, 250', 'gel')).toEqual([75, 100, 250]);
    expect(at('1,000, 900,800', 'gel')).toEqual([1000, 900, 800]);
    // lists saved earlier with no spaces, or typed so by hand
    expect(at('900,800,700', 'gel')).toEqual([900, 800, 700]);
    expect(at('1000,900,800', 'gel')).toEqual([1000, 900, 800]);
    expect(at('10,8,6, 500,250', 'gel')).toEqual([10, 8, 6, 500, 250]);
    expect(at('10, 8, 6, 1.5', 'gel')).toEqual([10, 8, 6, 1.5]);
    expect(at('0,500, 0,250', 'gel')).toEqual([0.5, 0.25]);
    // an Rf has no thousands: a plate saved earlier reads as it did
    expect(at('0,1', 'tlc')).toEqual([0, 1]);
    expect(at('0,45, 0,3', 'tlc')).toEqual([0.45, 0.3]);
  });

  // The published sizes of common markers: New England Biolabs 1 kb DNA Ladder (N3232), 100 bp DNA Ladder
  // (N3231) and Lambda DNA-HindIII Digest (N3012); Invitrogen 1 Kb Plus DNA Ladder (10787018); Bio-Rad
  // Precision Plus Protein Standards (161-0374), in kDa.
  const MARKERS = {
    kb1: [10000, 8000, 6000, 5000, 4000, 3000, 2000, 1500, 1000, 500],
    bp100: [1517, 1200, 1000, 900, 800, 700, 600, 500, 400, 300, 200, 100],
    lambda: [23130, 9416, 6557, 4361, 2322, 2027, 564, 125],
    plus: [12000, 5000, 2000, 1650, 1000, 850, 650, 500, 400, 300, 200, 100],
    kDa: [250, 150, 100, 75, 50, 37, 25, 20, 15, 10],
  };
  /** Every run of neighboring sizes of a marker, downward and upward. */
  const runs = (sizes: number[]) => sizes.flatMap((_, i) => sizes.slice(i).map((__, n) => sizes.slice(i, i + n + 1))).flatMap((r) => [r, [...r].reverse()]);

  it('reads every run of a marker\'s sizes, however it is separated, as the sizes typed', () => {
    let mixed = 0;
    for (const sizes of Object.values(MARKERS)) for (const run of runs(sizes)) {
      // each gap a tight comma, a spaced one, a semicolon or a line break, in several mixtures
      for (let k = 0; k < 24; k++) {
        const text = run.map((s, i) => (i ? [',', ', ', ';', '\n'][(k * 7 + i * (k + 3) + ((i * i) >> 1)) % (k < 12 ? 2 : 4)] : '') + s).join('');
        expect(at(text, 'gel'), JSON.stringify(text)).toEqual(run);
        mixed++;
      }
    }
    expect(mixed).toBeGreaterThan(5000);
    // written with thousands commas and spaces between
    const comma = (n: number) => String(n).replace(/(\d)(\d{3})$/, '$1,$2');
    for (const sizes of [MARKERS.kb1, MARKERS.bp100, MARKERS.lambda, MARKERS.plus]) for (const run of runs(sizes)) {
      // (one size alone, or none under 10,000 and none with a 0 after its comma, can be either: it stays as it was)
      if (!run.some((s) => s >= 1000 && s % 1000 < 100) && !(run.length > 1 && run.some((s) => s >= 1000 && s < 10000))) continue;
      expect(at(run.map(comma).join(', '), 'gel'), run.map(comma).join(', ')).toEqual(run);
    }
  });

  it('takes a comma in one spot\'s or band\'s box as a decimal comma', async () => {
    // with a unit or an "about" sign beside the number, and a comma left at its end
    expect(at(spotText([row('2,5kb'), row('~2,5'), row('~ 1,5 kb'), row('1,5,'), row('1,000bp')], 'gel'), 'gel')).toEqual([2.5, 2.5, 1.5, 1.5, 1000]);
    expect(at(spotText([row('<0,1'), row('≈0,4')], 'tlc'), 'tlc')).toEqual([0.1, 0.4]);
    // two sizes or more in one box stay sizes
    expect(at(spotText([row('900,800,700')], 'gel'), 'gel')).toEqual([900, 800, 700]);
    expect(at(spotText([row('200,100'), row('100,50')], 'gel'), 'gel')).toEqual([200, 100, 100, 50]);
    expect(at(spotText([row('1,000,500'), row('200,000')], 'gel'), 'gel')).toEqual([1000, 500, 200000]);
    expect(at(spotText([row('0,1'), row('0,45', { strength: 'faint' })], 'tlc'), 'tlc')).toEqual([0.1, 0.45]);
    expect(at(spotText([row(',5'), row('1,000')], 'tlc'), 'tlc')).toEqual([0.5, 1]);
    expect(at(spotText([row('2,5'), row('0,75'), row('0,500')], 'gel'), 'gel')).toEqual([2.5, 0.75, 0.5]);
    expect(at(spotText([row('1,000'), row('12,500'), row('750')], 'gel'), 'gel')).toEqual([1000, 12500, 750]);
    // a list typed into one box is still a list, and points and empty boxes are as they were
    expect(at(spotText([row('0.5, 0.3')], 'tlc'), 'tlc')).toEqual([0.5, 0.3]);
    expect(at(spotText([row('10,8,6')], 'gel'), 'gel')).toEqual([10, 8, 6]);
    expect(spotText([row('0.55', { streak: true }), row(' '), row('0.30')], 'tlc')).toBe('0.55 streak, 0.30');
    // in the windows
    for (const [kind, typed, want] of [['tlc', '0,1', '0.1'], ['tlc', '1,000', '1.000'], ['gel', '2,5', '2.5'], ['gel', '1,000', '1000']] as const) {
      const got = askPlate(kind, { ...newPlate(kind, 14.4), lanes: [{ label: '1', marks: '0.5' }] }, 14.4);
      const input = document.querySelector<HTMLInputElement>('dialog.plate-dialog input[data-k=rf]')!;
      input.value = typed;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      document.querySelector('dialog.plate-dialog form')!.dispatchEvent(new Event('submit', { cancelable: true }));
      expect((await got)!.lanes[0].marks).toBe(want);
    }
  });

  it('says from the command line only that a spot really past the solvent front is past it', async () => {
    const notes = async (marks: string) => (await addFigure(new Doc(), 'tlc', { lanes: [{ label: 'A', marks }] })).notes;
    expect(await notes('0,45')).toEqual([]);
    expect((await notes('0.45, 1.2')).join()).toMatch(/Rf 1\.2 is past the solvent front/);
  });
});

describe('a torsion chart whose maxima have nothing above them', () => {
  // (no source needed: a made-up curve, only its lines are counted)
  const ext = [0, 120, 240].flatMap((phi) => [{ phi, energy: phi ? 3.5 : 5, kind: 'max' as const }, { phi: phi + 60, energy: phi === 120 ? 0 : 1, kind: 'min' as const }]);
  const chart = (more: Partial<TorsionData>) => {
    const doc = new Doc();
    const d = {
      profile: { a0: 2, a: [1.5, 0, 1.5], b: [0, 0, 0], shift: 0, min: 0 }, extrema: ext, front: [group('CH3', 0), group('H', 120), group('H', 240)], back: [group('CH3', 180), group('H', 300), group('H', 60)],
      phi0: 180, unit: 'kcal/mol', insets: 'minima', names: 'none', barriers: false, barrierColor: '#1a56db', digits: 1, w: 374, h: 115, method: '', look: structuredClone(NEWMAN_LOOK), sawhorse: false, layout: 'rows', ...more,
    } as unknown as TorsionData;
    let id = 0;
    doc.edit('Chart', () => { id = putTorsion(doc, plainMeasure(doc), d, { x: 100, y: 200 }); });
    // the gray dotted lines that rise from the plot
    return doc.shapes.get(id)!.frame!.shapes.map((s) => doc.shapes.get(s)!).filter((s) => s.kind === 'line' && s.color === '#b0b0b0' && Math.min(s.y1, s.y2) < 200).length;
  };

  it('draws no dotted lines up from them', () => {
    expect(chart({})).toBe(0);
    // with projections, names or energies above them, the lines are there
    expect(chart({ insets: 'all' })).toBeGreaterThan(0);
    expect(chart({ names: 'textbook' })).toBeGreaterThan(0);
    expect(chart({ barriers: true })).toBeGreaterThan(0);
  });
});

describe('Map Atoms on a scheme of several steps', () => {
  const noCanvas = { getContext: () => null } as unknown as HTMLCanvasElement;
  const arial = (fn: () => void) => () => withMeasure((t, s) => arialWidth(t, s), fn);
  const look = { numbers: true, colours: true, bonds: true };
  /** Structures and arrows ('>') in a row, with '+' between structures on one side. */
  function scheme(items: string[]) {
    const doc = new Doc();
    const bl = doc.style.bondLength, lw = doc.style.lineWidth;
    const mols: number[][] = [], arrows: number[] = [];
    let x = 0, prev = '>';
    for (const s of items) {
      if (s === '>') {
        doc.edit('Arrow', () => { arrows.push(doc.addArrow({ tail: { x, y: 0 }, head: { x: x + bl * 4, y: 0 }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: lw * 10, headWidth: lw * 2.5 }).id); });
        x += bl * 5.5;
      } else {
        if (prev !== '>') doc.edit('Plus', () => { doc.addCaption({ x: x - bl * 1.1, y: 4, runs: [{ text: '+' }], justify: 'left' }); });
        const got = draw(doc, s);
        const xs = got.map((id) => doc.atoms.get(id)!.x), ys = got.map((id) => doc.atoms.get(id)!.y);
        doc.edit('Place', () => doc.moveAtoms(got, x - Math.min(...xs), -(Math.min(...ys) + Math.max(...ys)) / 2));
        x += Math.max(...xs) - Math.min(...xs) + bl * 2;
        mols.push(got);
      }
      prev = s;
    }
    const map = (arrow?: number) => {
      const res = mapAtoms(doc, new Renderer(noCanvas, noCanvas), arrow === undefined ? {} : { arrow });
      let kept = { keptNumbers: 0, keptColours: 0 };
      doc.edit('Map Atoms', () => { kept = applyAtomMap(doc, res, look); });
      return { res, kept };
    };
    const bond = (a: number, b: number) => [...doc.bonds.values()].find((q) => (q.a1 === a && q.a2 === b) || (q.a1 === b && q.a2 === a))!;
    return { doc, mols, arrows, map, bond };
  }
  // Aniline acetylated and the acetanilide hydrolyzed again, an amine's protection and its removal
  // (Clayden, Greeves and Warren, Organic Chemistry, 2nd ed., Oxford, 2012, chapters 21 and 23):
  // acetanilide's N to C=O bond is made in the first step and broken in the second.
  const PROTECT = ['Nc1ccccc1', 'CC(=O)Cl', '>', 'CC(=O)Nc1ccccc1', 'O', '>', 'Nc1ccccc1', 'CC(=O)O'];

  it('marks a bond made in one step and broken in the next red, and counts only the person\'s own highlights as kept', arial(() => {
    const { doc, mols, arrows, map, bond } = scheme(PROTECT);
    const amide = bond(mols[2][1], mols[2][3]).id;
    const { res, kept } = map();
    expect(res.made).toContain(amide);
    expect(res.broken).toContain(amide);
    expect(doc.bonds.get(amide)!.highlight).toBe(BROKEN_COLOUR);
    expect(kept.keptColours).toBe(0);
    // the same whichever step is mapped again, and with every step mapped again
    for (const step of [arrows[0], arrows[1], undefined]) {
      expect(map(step).kept.keptColours).toBe(0);
      expect(doc.bonds.get(amide)!.highlight).toBe(BROKEN_COLOUR);
    }
    // one put on by hand stays, and is the only one counted
    doc.edit('Highlight', () => doc.updateBond(amide, { highlight: '#ffff00' }));
    expect(map().kept.keptColours).toBe(1);
    expect(doc.bonds.get(amide)!.highlight).toBe('#ffff00');
  }));

  it('keeps the made bonds of the step before when one step is mapped', arial(() => {
    // Ethylene glycol acetylated twice (acid chloride and alcohol to ester: Clayden, Greeves and
    // Warren, Organic Chemistry, 2nd ed., Oxford, 2012, chapter 10): the second step leaves the
    // first ester alone.
    const { doc, mols, arrows, map, bond } = scheme(['OCCO', 'CC(=O)Cl', '>', 'CC(=O)OCCO', 'CC(=O)Cl', '>', 'CC(=O)OCCOC(C)=O']);
    const first = bond(mols[2][1], mols[2][3]).id;
    const { res } = map();
    expect(res.made).toContain(first);
    const marks = () => [...doc.bonds.values()].filter((b) => b.highlight).map((b) => `${b.id} ${b.highlight}`).sort();
    const all = marks();
    expect(doc.bonds.get(first)!.highlight).toBe(MADE_COLOUR);
    map(arrows[1]);
    expect(doc.bonds.get(first)!.highlight).toBe(MADE_COLOUR);
    expect(marks()).toEqual(all);
    map(arrows[0]);
    expect(marks()).toEqual(all);
    // the marks of the step mapped go when it is mapped without them
    const one = mapAtoms(doc, new Renderer(noCanvas, noCanvas), { arrow: arrows[1] });
    doc.edit('Map Atoms', () => { applyAtomMap(doc, one, { ...look, bonds: false }); });
    expect(doc.bonds.get(first)!.highlight).toBe(MADE_COLOUR);
    expect(one.made.every((id) => !doc.bonds.get(id)!.highlight)).toBe(true);
  }));

  it('gives no number twice when a structure has left the scheme and every step is mapped again', arial(() => {
    const { doc, mols, map } = scheme(['OCC', 'CC(=O)Cl', '>', 'CC(=O)OCC']); // (no source needed: ethanol and acetyl chloride, only the numbers are counted)
    const chloride = mols[1];
    map();
    expect(chloride.every((id) => doc.atoms.get(id)!.mapNo)).toBe(true);
    // a structure never mapped, with highlights of the person's own in the colors Map Atoms uses
    const other = draw(doc, 'CCO');
    const [b1, b2] = [...doc.bonds.values()].filter((b) => other.includes(b.a1)).map((b) => b.id);
    doc.edit('Highlight', () => { doc.moveAtoms(other, 0, 900); doc.updateBond(b1, { highlight: MADE_COLOUR }); doc.updateBond(b2, { highlight: BROKEN_COLOUR }); });
    // a number put on by hand on the structure that leaves
    doc.edit('Move', () => { doc.moveAtoms(chloride, 0, 500); doc.updateAtom(chloride[0], { atomNumber: '7a', showNumber: true }); for (const c of [...doc.captions.keys()]) doc.removeCaption(c); });
    const { res } = map();
    expect(chloride.some((id) => res.numbers.has(id))).toBe(false);
    expect([b1, b2].map((id) => doc.bonds.get(id)!.highlight)).toEqual([MADE_COLOUR, BROKEN_COLOUR]);
    for (const id of chloride) { expect(doc.atoms.get(id)!.mapNo).toBeUndefined(); expect(doc.atoms.get(id)!.highlight).toBeUndefined(); }
    expect(doc.atoms.get(chloride[0])!.atomNumber).toBe('7a');
    expect([...doc.bonds.values()].filter((b) => chloride.includes(b.a1) && b.highlight)).toEqual([]);
    // undone in one step
    doc.undo();
    expect(chloride.every((id) => doc.atoms.get(id)!.mapNo)).toBe(true);
  }));
});
