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
import { tidyTurnMorph, turnHolder } from '../src/morph/turn-pairing';
import { placeContents } from '../src/design/energy';
import { Deck } from '../src/deck/deck';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { extractDrawing, insertDrawing } from '../src/io/clipboard';
import { AnimateDialog } from '../src/ui/animate-dialog';
import { Renderer, withMeasure } from '../src/render/renderer';
import { arialWidth } from '../src/text-metrics';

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

describe('Save Pairing on a turn step, in the Animate Reaction window', () => {
  it('keeps the pairing with the drawing, in one Undo step, and it is there when the window opens again', () => withMeasure((t, z) => arialWidth(t, z), () => {
    const noCanvas = { getContext: () => null } as unknown as HTMLCanvasElement;
    // (jsdom has no modal windows: opened and closed as the browser does)
    const proto = HTMLDialogElement.prototype as unknown as { showModal?: () => void; close?: () => void };
    if (!proto.showModal) proto.showModal = function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
    if (!proto.close) proto.close = function (this: HTMLDialogElement) { this.removeAttribute('open'); this.dispatchEvent(new Event('close')); };
    const { doc, left, right } = turnScheme();
    // a pairing to start from, so the editor has pairs to keep
    doc.edit('Animation Pairing', () => setTurnMorph(doc, planOf(doc).groups[1], { pairs: [[left[0], right[2]]] }));
    const hooks = {
      doc: () => doc, renderer: () => new Renderer(noCanvas, noCanvas), selectedAtoms: () => new Set<number>(),
      setMorph: () => { throw new Error('no arrow'); }, name: () => 'scheme', flash: () => undefined, onSlide: () => false, slide: () => null, putOnSlide: () => undefined,
    };
    const dlg = new AnimateDialog(hooks);
    dlg.open();
    const edit = [...document.querySelectorAll('button')].find((b) => b.textContent === 'Edit Pairing…')!;
    expect(edit).toBeTruthy();
    // (a structure too large to pair is told so here too)
    (dlg as unknown as { steps: { large?: boolean }[] }).steps[0].large = true;
    edit.click();
    expect((dlg as unknown as { pairPane: HTMLElement }).pairPane.textContent).toContain('too many atoms to be paired automatically');
    const save = [...document.querySelectorAll('button')].find((b) => b.textContent === 'Save Pairing')!;
    expect(save).toBeTruthy();
    const exact = [...document.querySelectorAll('label')].find((l) => l.textContent?.startsWith('Use only my pairs'))!.querySelector('input')!;
    exact.checked = true;
    save.click();
    expect(savedMorph(doc, planOf(doc), 0)).toEqual({ pairs: [[left[0], right[2]]], exact: true });
    doc.undo();
    expect(savedMorph(doc, planOf(doc), 0)).toEqual({ pairs: [[left[0], right[2]]] });
    doc.redo();
    dlg.close();
    // opened again, the window starts from the saved pairing
    const again = new AnimateDialog(hooks);
    again.open();
    expect((again as unknown as { morphs: unknown[] }).morphs[0]).toEqual({ pairs: [[left[0], right[2]]], exact: true });
    again.close();
  }));
});

describe('the atom that keeps a turn step\'s pairing', () => {
  /** The scheme, with the repair the editor runs as each change finishes. */
  const tidied = () => { const t = turnScheme(); t.doc.beforeCommit = (before) => { tidyTurnMorph(t.doc, before); }; return t; };
  const holders = (doc: Doc) => [...doc.atoms.values()].filter((a) => a.turnMorph).map((a) => a.id);

  it('is not a point of attachment or a multicentre point, which files keep no tag on', () => {
    const { doc, right } = turnScheme();
    doc.edit('Attach', () => doc.updateAtom(Math.min(...right), { attach: 'Wavy' }));
    expect(turnHolder(doc, right)).toBe([...right].sort((a, b) => a - b)[1]);
  });

  it('moves to another atom of the structure when its atom is deleted, in the same Undo step', () => {
    const { doc, left, right } = tidied();
    const m: MorphStep = { pairs: [[left[1], right[1]], [left[2], right[2]]] };
    doc.edit('Animation Pairing', () => setTurnMorph(doc, planOf(doc).groups[1], m));
    const holder = holders(doc)[0];
    expect(holder).toBe(right[0]);
    doc.edit('Delete', () => doc.removeAtom(holder));
    expect(holders(doc)).toHaveLength(1);
    expect(right).toContain(holders(doc)[0]);
    expect(savedMorph(doc, planOf(doc), 0)).toEqual(m);
    doc.undo();
    expect(holders(doc)).toEqual([holder]);
  });

  it('moves with the part its pairs land on when the structure is split', () => {
    const { doc, left, right } = tidied();
    doc.edit('Animation Pairing', () => setTurnMorph(doc, planOf(doc).groups[1], { pairs: [[left[2], right[2]]] }));
    expect(holders(doc)).toEqual([right[0]]);
    const bond = [...doc.bonds.values()].find((b) => (b.a1 === right[0] && b.a2 === right[1]) || (b.a1 === right[1] && b.a2 === right[0]))!;
    doc.edit('Delete', () => doc.removeBond(bond.id));
    expect(holders(doc)).toEqual([right[1]]);
  });

  it('is taken off the other structure when the two swap sides', () => {
    const { doc, left, right } = turnScheme();
    doc.edit('Animation Pairing', () => setTurnMorph(doc, right, { pairs: [[left[0], right[0]]] }));
    // the structures moved so the other one now comes after the sign
    doc.edit('Animation Pairing', () => setTurnMorph(doc, left, { pairs: [[right[0], left[0]]] }, right));
    expect(holders(doc)).toEqual([Math.min(...left)]);
  });
});

describe('a saved pairing naming atoms that are gone', () => {
  it('is saved without those pairs, and read back with the rest', () => {
    const { doc, left, right } = turnScheme();
    const holder = Math.min(...right);
    // a pair naming an atom no longer in the drawing
    doc.edit('Pair', () => doc.updateAtom(holder, { turnMorph: { pairs: [[left[0], right[2]], [left[1], 999]], shifts: [[999, left[0], right[0]]] } }));
    const xml = writeCdxml(doc);
    const tag = /Name="Chem Illustrator turn animation" Value="([^"]*)"/.exec(xml)![1].replace(/&quot;/g, '"');
    const once = JSON.parse(tag);
    expect((typeof once === 'string' ? JSON.parse(once) : once).pairs).toHaveLength(1);
    const again = readCdxml(xml).doc;
    expect(savedMorph(again, planOf(again), 0)?.pairs).toHaveLength(1);
    expect(savedMorph(again, planOf(again), 0)?.shifts).toBeUndefined();
  });

  it('read from a file, keeps the entries whose atoms are there', () => {
    const { doc, left, right } = turnScheme();
    doc.edit('Pair', () => setTurnMorph(doc, right, { pairs: [[left[0], right[2]], [left[1], right[1]]] }));
    // a file whose tag names a node that is not in it
    const xml = writeCdxml(doc).replace(/(Name="Chem Illustrator turn animation" Value=")([^"]*)"/, (_all, a: string, v: string) => {
      const once = JSON.parse(v.replace(/&quot;/g, '"'));
      const inner = (typeof once === 'string' ? JSON.parse(once) : once) as { pairs: string[][] };
      inner.pairs[1][1] = '99999';
      const out = typeof once === 'string' ? JSON.stringify(JSON.stringify(inner)) : JSON.stringify(inner);
      return a + out.replace(/"/g, '&quot;') + '"';
    });
    const again = readCdxml(xml).doc;
    expect(savedMorph(again, planOf(again), 0)?.pairs).toHaveLength(1);
  });
});

describe('a turn step\'s pairing in structures copied whole', () => {
  it('names the copies when an energy diagram places a structure', () => {
    const { doc, left, right } = turnScheme();
    doc.edit('Pair', () => setTurnMorph(doc, right, { pairs: [[left[0], right[2]]] }));
    const target = new Doc();
    const placed = target.edit('Place', () => placeContents(target, { atoms: [...doc.atoms.values()], bonds: [...doc.bonds.values()], captions: [], arrows: [], shapes: [] }, 10, 10));
    const held = [...target.atoms.values()].filter((a) => a.turnMorph);
    expect(held).toHaveLength(1);
    const [[a, b]] = held[0].turnMorph!.pairs!;
    expect(placed.atoms).toContain(a);
    expect(placed.atoms).toContain(b);
    expect(target.atoms.get(a)!.z).toBe(6);
    expect(target.atoms.get(b)!.z).toBe(8);
  });

  it('names the copies when a slide takes its own copy of the layout\'s items', () => {
    const { doc, left, right } = turnScheme();
    doc.edit('Pair', () => setTurnMorph(doc, right, { pairs: [[left[0], right[2]]] }));
    const d = Deck.blank(new Doc());
    d.attach();
    d.addSlide('title-content');
    d.master.items = { atoms: [...doc.atoms.values()].map((a) => structuredClone(a)), bonds: [...doc.bonds.values()].map((b) => structuredClone(b)), captions: [], arrows: [], shapes: [] };
    d.setOwnItems([1], true);
    d.go(1);
    const held = [...d.host.atoms.values()].filter((a) => a.turnMorph);
    expect(held).toHaveLength(1);
    const [[a, b]] = held[0].turnMorph!.pairs!;
    expect(d.host.atoms.get(a)?.z).toBe(6);
    expect(d.host.atoms.get(b)?.z).toBe(8);
  });
});
