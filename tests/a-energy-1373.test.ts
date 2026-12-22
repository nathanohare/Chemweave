// @vitest-environment jsdom
//
// Energy diagrams keep which atoms they drew for each species (Frame.speciesAtoms), so a species changed
// by hand in any way is still that species when the diagram is drawn again. The structures are plain
// carbon chains and water's lone O, used only for their atoms and places: no chemistry value is checked.

import { describe, expect, it } from 'vitest';
import { Doc, type Contents } from '../src/model';
import { plainMeasure } from '../src/chem/reaction';
import { mergeAtom } from '../src/chem/join';
import { ENERGY_DEFAULTS, putEnergy, type EnergyData } from '../src/design/energy';
import { writeCdxml } from '../src/io/cdxml-write';
import { readCdxml } from '../src/io/cdxml';
import { insertDrawing, nativeDrawing, nativeDrawingText } from '../src/io/clipboard';
import { Deck } from '../src/deck/deck';
import { writePptx, type PptxOptions } from '../src/io/pptx-write';
import { readPptx } from '../src/io/pptx-read';

const L = 14.4;

// (a 1 x 1 picture for each drawing: the test reads the drawing's own data from the file, not its picture)
const PNG = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0));
const render: PptxOptions = { async picture(d) { const b = d.bounds(); return b ? { png: PNG, svg: '<svg xmlns="http://www.w3.org/2000/svg"/>', box: b } : null; }, async svgToPng() { return PNG; } };

/** Straight chains of these many carbons (or one atom of element `z`), side by side: one species of separate molecules. */
const chains = (sizes: number[], z = 6): Contents => {
  const t = new Doc();
  t.edit('d', () => sizes.forEach((n, i) => {
    let last: number | undefined;
    for (let j = 0; j < n; j++) {
      const a = t.addAtom(i * 80 + j * L, (j % 2) * 4, z);
      if (last !== undefined) t.addBond(last, a.id, 1);
      last = a.id;
    }
  }));
  return t.contents();
};

function drawing(...species: Contents[]) {
  const d: EnergyData = { ...ENERGY_DEFAULTS, quantity: 'ΔG', unit: 'kcal/mol', w: 300, h: 160, paths: [{ name: '', color: '#000000', points: species.map((drawn, i) => ({ label: `S${i}`, g: i * 10, drawn })) }] };
  const doc = new Doc();
  const m = plainMeasure(doc);
  const id = doc.edit('e', () => putEnergy(doc, m, d, { x: 100, y: 100 }));
  const frame = () => doc.shapes.get(id)!;
  /** The atoms drawn for species i (the diagram lists its species' atoms first, one species after another). */
  const drawn = (i = 0) => { const f = frame().frame!, from = species.slice(0, i).reduce((n, c) => n + c.atoms.length, 0); return f.speciesAtoms?.[i] ?? f.atoms.slice(from, from + species[i].atoms.length); };
  return { doc, id, frame, drawn, redraw: () => redrawIn(doc) };
}

/** Draw the diagram in a drawing again, twice (a second copy would be found by the second). */
function redrawIn(doc: Doc): void {
  const s = [...doc.shapes.values()].find((x) => x.energy)!;
  for (let k = 0; k < 2; k++) doc.edit('re', () => putEnergy(doc, plainMeasure(doc), doc.shapes.get(s.id)!.energy!, { x: 100, y: 100 }, s.id));
}

/** Turn atoms by `deg` about the first of them. */
function turn(doc: Doc, ids: number[], deg: number): void {
  const c = { ...doc.atoms.get(ids[0])! }, r = (deg * Math.PI) / 180;
  for (const id of ids) {
    const a = doc.atoms.get(id)!, dx = a.x - c.x, dy = a.y - c.y;
    doc.updateAtom(id, { x: c.x + dx * Math.cos(r) - dy * Math.sin(r), y: c.y + dx * Math.sin(r) + dy * Math.cos(r) });
  }
}
/** The angle of the line from the first to the last atom, in degrees. */
const angle = (doc: Doc, ids: number[]) => { const a = doc.atoms.get(ids[0])!, b = doc.atoms.get(ids[ids.length - 1])!; return (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI; };

describe('Energy diagrams: a species changed by hand is drawn once when the diagram is drawn again', () => {
  it('a species\' atom bonded into your own molecule elsewhere leaves that molecule where it is', () => {
    for (const species of [chains([4]), chains([1], 8)]) for (const size of [1, 2, 8]) {
      const { doc, frame, drawn, redraw } = drawing(species);
      const mine: number[] = [];
      doc.edit('mine', () => {
        for (let j = 0; j < size; j++) {
          const a = doc.addAtom(700 + j * L, 600 + (j % 2) * 4, 7);
          if (j) doc.addBond(mine[j - 1], a.id, 1);
          mine.push(a.id);
        }
        // the species' last atom, taken off it and stuck to the chain
        const x = drawn()[drawn().length - 1];
        for (const b of [...(doc.adj.get(x) ?? [])]) doc.removeBond(b);
        doc.updateAtom(x, { x: 700 - L, y: 604 });
        doc.addBond(x, mine[0], 1);
      });
      redraw();
      for (const [j, id] of mine.entries()) expect(doc.atoms.get(id)).toMatchObject({ x: 700 + j * L, z: 7 });
      expect(frame().energy!.paths[0].points[0].drawn!.atoms.some((a) => a.z === 7)).toBe(false);
    }
  });

  it.each([0, L / 2, 2 * L])('a group larger than the species bonded to it is the species\' own, moved %d across', (dx) => {
    const { doc, frame, drawn, redraw } = drawing(chains([1], 8));
    doc.edit('group', () => {
      const o = doc.atoms.get(drawn()[0])!;
      let last = o.id;
      for (let j = 1; j < 5; j++) { const a = doc.addAtom(o.x + j * L, o.y + (j % 2) * 4, 6); doc.addBond(last, a.id, 1); last = a.id; }
      for (const a of [...doc.atoms.values()]) doc.updateAtom(a.id, { x: a.x + dx });
    });
    redraw();
    expect(frame().energy!.paths[0].points[0].drawn!.atoms).toHaveLength(5);
    expect(doc.atoms.size).toBe(5);
  });

  it('turned, it stays turned, and one Undo takes the redraw back', () => {
    const { doc, id, drawn } = drawing(chains([4]), chains([4]));
    const was = angle(doc, drawn());
    doc.edit('turn', () => turn(doc, drawn(), 30));
    const before = doc.contents();
    doc.edit('re', () => putEnergy(doc, plainMeasure(doc), doc.shapes.get(id)!.energy!, { x: 100, y: 100 }, id));
    const after = doc.contents();
    doc.undo();
    expect(doc.contents()).toEqual(before);
    doc.redo();
    expect(doc.contents()).toEqual(after);
    redrawIn(doc);
    expect(doc.atoms.size).toBe(8);
    expect(angle(doc, drawn()) - was).toBeCloseTo(30, 1);
    expect(angle(doc, drawn(1))).toBeCloseTo(was, 1);
  });

  it('edited and moved well away from its place', () => {
    const { doc, drawn, redraw } = drawing(chains([4]));
    doc.edit('edit', () => { doc.updateAtom(drawn()[3], { z: 8 }); doc.moveAtoms(drawn(), 3 * L, L); });
    redraw();
    expect([...doc.atoms.values()].map((a) => a.z)).toEqual([6, 6, 6, 8]);
  });

  it('of two molecules, the larger one moved', () => {
    const { doc, drawn, redraw } = drawing(chains([3, 2]));
    const gap = () => doc.atoms.get(drawn()[3])!.x - doc.atoms.get(drawn()[0])!.x;
    const was = gap();
    doc.edit('move', () => doc.moveAtoms(drawn().slice(0, 3), L, 0));
    redraw();
    expect(doc.atoms.size).toBe(5);
    expect(gap()).toBeCloseTo(was - L, 1);
  });

  it('of two molecules with one deleted, the same molecule put beside it by hand stays its own', () => {
    const { doc, id, drawn, redraw } = drawing(chains([3, 2]));
    const gone = drawn().slice(3), at = gone.map((x) => ({ ...doc.atoms.get(x)! }));
    const hand = doc.edit('by hand', () => {
      for (const x of gone) doc.removeAtom(x);
      const [p, q] = at.map((a) => doc.addAtom(a.x, a.y + 1.5 * L));
      doc.addBond(p.id, q.id, 1);
      const f = doc.shapes.get(id)!.frame!;
      doc.updateShape(id, { frame: { ...f, atoms: [...f.atoms, p.id, q.id] } });
      return [p.id, q.id];
    });
    const place = hand.map((x) => ({ ...doc.atoms.get(x)! }));
    redraw();
    expect(hand.map((x) => doc.atoms.get(x))).toEqual(place);
    expect(doc.atoms.size).toBe(5);
    expect(doc.shapes.get(id)!.energy!.paths[0].points[0].drawn!.atoms.length).toBe(3);
  });

  it('of one atom, its element changed', () => {
    const { doc, drawn, redraw } = drawing(chains([1], 8));
    doc.edit('element', () => doc.updateAtom(drawn()[0], { z: 16 }));
    redraw();
    expect([...doc.atoms.values()].map((a) => a.z)).toEqual([16]);
  });

  it('in a diagram whose file kept neither its margins nor its species\' atoms', () => {
    const { doc, id, drawn, redraw } = drawing(chains([4]));
    doc.edit('old file', () => {
      const s = doc.shapes.get(id)!;
      const { margins: _m, ...energy } = s.energy!, { speciesAtoms: _s, ...frame } = s.frame!;
      const last = drawn()[3];
      doc.updateShape(id, { energy, frame });
      doc.updateAtom(last, { z: 8 });
    });
    redraw();
    expect([...doc.atoms.values()].map((a) => a.z)).toEqual([6, 6, 6, 8]);
  });

  it('a copy put on the diagram by hand stays, wherever the drawn one was moved', () => {
    const { doc, id, drawn, redraw } = drawing(chains([3]));
    const at = drawn().map((x) => ({ ...doc.atoms.get(x)! }));
    doc.edit('swap', () => {
      doc.moveAtoms(drawn(), 0, 4 * L);
      const [a, b, c] = at.map((p) => doc.addAtom(p.x, p.y).id);
      doc.addBond(a, b, 1); doc.addBond(b, c, 1);
      const f = doc.shapes.get(id)!.frame!;
      doc.updateShape(id, { frame: { ...f, atoms: [...f.atoms, a, b, c] } });
    });
    redraw();
    expect(doc.atoms.size).toBe(6);
  });
});

describe('Energy diagrams: which atoms each species has is kept', () => {
  /** A two-species diagram with one atom of the first deleted, and that species turned after `go` made or read a copy of the drawing. */
  const kept = async (go: (doc: Doc) => Doc | Promise<Doc>) => {
    const { doc, drawn } = drawing(chains([4]), chains([4]));
doc.edit('delete', () => doc.removeAtom(drawn()[0]));
    const back = await go(doc);
    const f = [...back.shapes.values()].find((x) => x.energy)!.frame!;
    expect(f.speciesAtoms!.map((l) => l.map((x) => back.atoms.has(x)))).toEqual([[false, true, true, true], [true, true, true, true]]);
    expect(f.speciesAtoms![0][0]).toBe(0);
    back.edit('turn', () => turn(back, f.speciesAtoms![0].slice(1), 70));
    redrawIn(back);
    expect(back.atoms.size).toBe(7);
  };

  it('in a CDXML file', () => kept((doc) => readCdxml(writeCdxml(doc)).doc));

  it('in a PowerPoint file', () => kept(async (doc) => {
    const blank = Deck.blank(new Doc());
    const bytes = await writePptx({ size: blank.size, master: blank.master, slides: [{ layout: 'blank', doc, notes: '' }] } as Parameters<typeof writePptx>[0], render);
    const back = new Doc();
    back.edit('read', () => back.restoreContents(readPptx(bytes).slides[0].contents));
    return back;
  }));

  it('in a copy pasted into another drawing', () => kept((doc) => {
    const out = new Doc();
    out.edit('some atoms', () => { for (let k = 0; k < 9; k++) out.addAtom(k * 30, 900); });
    insertDrawing(out, nativeDrawing(nativeDrawingText(doc))!, { x: 300, y: 300 });
    out.edit('those gone', () => { for (const a of [...out.atoms.values()]) if (a.y === 900) out.removeAtom(a.id); });
    return out;
  }));

  it('after an atom is joined onto another', () => {
    const { doc, drawn } = drawing(chains([3]));
    const [a, b, c] = drawn();
    const by = doc.edit('join', () => { const n = doc.addAtom(0, 0).id; mergeAtom(doc, n, c); return n; });
    expect(drawn()).toEqual([a, b, by]);
    doc.edit('join two of it', () => mergeAtom(doc, a, by));
    expect(drawn()).toEqual([a, b, 0]);
  });

  it('lists that do not fit the diagram, in a damaged file, are left alone', () => {
    for (const speciesAtoms of [[], [[]], [[1, 1, 1, 1], [1, 1, 1, 1]], [null, 3], [[9e9, -1, NaN, 0], []]] as unknown as number[][][]) {
      const { doc, id, frame, redraw } = drawing(chains([4]), chains([4]));
      doc.edit('damage', () => doc.updateShape(id, { frame: { ...frame().frame!, speciesAtoms } }));
      redraw();
      expect(doc.atoms.size).toBe(8);
    }
  });
});
