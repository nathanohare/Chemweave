// @vitest-environment jsdom
//
// A step across an equivalency sign ('(turn)' in Animate Reaction) has no arrow to keep its
// pairing on, so a pairing chosen by hand is kept on the structure after the sign: saved and read
// back with the drawing (CDXML), undone in one step, and copied with the structures.

import { describe, it, expect, vi, beforeEach } from 'vitest';

const files = vi.hoisted(() => ({ openFileDialog: vi.fn(), showError: vi.fn(async () => undefined) }));
const mapping = vi.hoisted(() => ({ steps: [] as unknown[] }));
vi.mock('../src/io/files', async (orig) => ({ ...(await orig<typeof import('../src/io/files')>()), ...files }));
vi.mock('../src/morph/numbers', async (orig) => ({ ...(await orig<typeof import('../src/morph/numbers')>()), readMapping: vi.fn(() => mapping.steps) }));

import { Doc, type MorphStep } from '../src/model';
import { planOf, savedMorph, setTurnMorph } from '../src/morph/clip';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { extractDrawing, insertDrawing } from '../src/io/clipboard';
import { AnimateDialog } from '../src/ui/animate-dialog';

/** Propan-1-ol drawn twice, the second copy turned over, with an equivalency sign between them. */
function turnScheme() {
  const doc = new Doc();
  const L = doc.style.bondLength;
  const left: number[] = [], right: number[] = [];
  doc.edit('Draw', () => {
    const chain = (x0: number, dir: number, out: number[]) => {
      [6, 6, 8].forEach((z, i) => out.push(doc.addAtom(x0 + dir * i * L * 0.87, i % 2 ? -L / 2 : 0, z).id));
      doc.addBond(out[0], out[1]); doc.addBond(out[1], out[2]);
    };
    chain(0, 1, left);
    chain(200, -1, right);
    // the sign: two short level lines, one over the other
    doc.addShape({ kind: 'line', x1: 90, y1: -6, x2: 110, y2: -6 } as never);
    doc.addShape({ kind: 'line', x1: 90, y1: 0, x2: 110, y2: 0 } as never);
  });
  return { doc, left, right };
}

describe('a hand pairing on a turn step', () => {
  it('is read as a turn step with no arrow', () => {
    const { doc } = turnScheme();
    const plan = planOf(doc);
    expect(plan.kinds).toEqual(['turn']);
    expect(plan.arrows).toEqual([null]);
  });

  it('is kept on the second structure, in one Undo step', () => {
    const { doc, left, right } = turnScheme();
    const plan = planOf(doc);
    const m: MorphStep = { pairs: [[left[0], right[2]], [left[2], right[0]]], exact: true };
    doc.edit('Animation Pairing', () => setTurnMorph(doc, plan.groups[1], m));
    expect(savedMorph(doc, planOf(doc), 0)).toEqual(m);
    // on one atom of the second structure only
    expect([...doc.atoms.values()].filter((a) => a.turnMorph).map((a) => a.id)).toEqual([Math.min(...right)]);
    doc.undo();
    expect(savedMorph(doc, planOf(doc), 0)).toBeUndefined();
    doc.redo();
    // set again, then cleared
    doc.edit('Animation Pairing', () => setTurnMorph(doc, plan.groups[1], undefined));
    expect([...doc.atoms.values()].some((a) => a.turnMorph)).toBe(false);
  });

  it('comes back when the drawing is saved as CDXML and opened again', () => {
    const { doc, left, right } = turnScheme();
    const plan = planOf(doc);
    doc.edit('Animation Pairing', () => setTurnMorph(doc, plan.groups[1], { pairs: [[left[0], right[2]], [left[1], right[1]]], exact: true, shifts: [[left[0], left[1], right[0]]] }));
    const xml = writeCdxml(doc);
    expect(xml).toContain('Chem Illustrator turn animation');
    const again = readCdxml(xml).doc;
    // (each atom found again by where it sits from the first one: the file may move the drawing)
    const o1 = doc.atoms.get(left[0])!, o2 = [...again.atoms.values()].find((b) => b.z === 6 && ![...again.atoms.values()].some((c) => c.x < b.x - 1e-6))!;
    const at = (d: Doc, id: number) => { const a = doc.atoms.get(id)!; return [...d.atoms.values()].find((b) => Math.hypot(b.x - o2.x - (a.x - o1.x), b.y - o2.y - (a.y - o1.y)) < 1e-2)!.id; };
    const m = savedMorph(again, planOf(again), 0);
    expect(m).toEqual({ pairs: [[at(again, left[0]), at(again, right[2])], [at(again, left[1]), at(again, right[1])]], exact: true, shifts: [[at(again, left[0]), at(again, left[1]), at(again, right[0])]] });
    // and a second save writes the same
    expect(writeCdxml(again)).toBe(writeCdxml(readCdxml(writeCdxml(again)).doc));
  });

  it('names the copies of its atoms when the structures are pasted', () => {
    const { doc, left, right } = turnScheme();
    const plan = planOf(doc);
    doc.edit('Animation Pairing', () => setTurnMorph(doc, plan.groups[1], { pairs: [[left[0], right[2]]] }));
    const target = new Doc();
    insertDrawing(target, extractDrawing(doc, null), { x: 300, y: 300 });
    const m = savedMorph(target, planOf(target), 0);
    expect(m?.pairs?.length).toBe(1);
    const [[a, b]] = m!.pairs!;
    expect(target.atoms.get(a)?.z).toBe(6);
    expect(target.atoms.get(b)?.z).toBe(8);
    expect(target.atoms.get(b)!.x).toBeGreaterThan(target.atoms.get(a)!.x);
    // the second structure copied on its own takes no pair naming an atom left behind
    const only = new Set(right);
    const part = extractDrawing(doc, { atoms: only, bonds: new Set(), captions: new Set(), arrows: new Set(), shapes: new Set() });
    expect([...part.atoms.values()].some((x) => x.turnMorph)).toBe(false);
  });
});

describe('Import Pairing on a turn step', () => {
  beforeEach(() => { files.openFileDialog.mockResolvedValue({ name: 'p.mapping.json', text: '{}' }); });

  it('keeps the pairing in the drawing, in one Undo step', async () => {
    const { doc, left, right } = turnScheme();
    const plan = planOf(doc);
    mapping.steps = [{ pairs: [[left[0], right[2]]] }];
    const fake = {
      hooks: { doc: () => doc, setMorph: () => { throw new Error('no arrow'); } },
      plan, steps: [{}], morphs: [] as unknown[],
      rebuild: () => undefined, say: () => undefined,
    };
    await (AnimateDialog.prototype as unknown as { importMapping(): Promise<void> }).importMapping.call(fake);
    expect(savedMorph(doc, planOf(doc), 0)).toEqual({ pairs: [[left[0], right[2]]] });
    doc.undo();
    expect(savedMorph(doc, planOf(doc), 0)).toBeUndefined();
  });
});
