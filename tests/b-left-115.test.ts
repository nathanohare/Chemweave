// @vitest-environment jsdom
//
// Marks on an atom that is deleted or copied, charges in numbered repeat groups in a Stoichiometry Table, and hydrogen
// bonds to small molecules typed by their formulas.
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { structureRemover } from '../src/chem/move-structure';
import { makePin, marksOf } from '../src/chem/pins';
import { insertDrawing } from '../src/io/clipboard';
import { putOrbital } from '../src/chem/orbitals';
import { contactAtom, isLoneCompound, readSpecies } from '../src/chem/species';
import { stoichRows, type StoichAnalyze } from '../src/chem/stoich-rows';
import { toMolfile } from '../src/chem/molfile';
import { plainMeasure } from '../src/chem/reaction';
import { makeSmart } from '../src/chem/smart-scheme';
import { Editor } from '../src/editor/editor';
import { extractDrawing } from '../src/io/extract-drawing';
import { Doc, type Shape } from '../src/model';
import { bracketsAround } from '../src/objects';
import { Renderer } from '../src/render/renderer';
import { addPi } from './orbital-kit';
import { factIndexOfSets } from '../src/cli/ops';

vi.mock('../src/fonts', () => ({ FONT_GROUPS: [] }));
window.requestAnimationFrame = () => 0;
beforeAll(() => {
  // (jsdom has no canvas: one that draws nothing and measures every character 5 units wide)
  const noop = () => undefined;
  const ctx: unknown = new Proxy({}, {
    get: (_t, k) => (k === 'measureText' ? (s: string) => ({ width: s.length * 5, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 })
      : k === 'createLinearGradient' || k === 'createPattern' || k === 'createRadialGradient' ? () => ({ addColorStop: noop }) : noop),
    set: () => true,
  });
  (HTMLCanvasElement.prototype as unknown as { getContext: () => unknown }).getContext = () => ctx;
});
afterEach(() => { document.body.innerHTML = ''; });

const emptySel = () => ({ atoms: new Set<number>(), bonds: new Set<number>(), captions: new Set<number>(), arrows: new Set<number>(), shapes: new Set<number>() });
/** An editor of a drawing. */
function editorOf(doc: Doc) {
  const host = document.createElement('div'), scene = document.createElement('canvas'), overlay = document.createElement('canvas');
  host.append(scene, overlay);
  document.body.append(host);
  return new Editor(doc, new Renderer(scene, overlay), host);
}

/** An oxygen with a lone pair, a radical dot, a circled plus and a p orbital, on a carbon with a lone pair of its own. */
function marked() {
  const doc = new Doc(), L = doc.style.bondLength;
  let o = 0, c = 0, bond = 0;
  const mark = (id: number, symbol: string) => { const a = doc.atoms.get(id)!; doc.addShape({ kind: 'symbol', symbol, x1: a.x - 2, y1: a.y - 8, x2: a.x + 2, y2: a.y - 6, pin: makePin(doc, 'atom', [id], { x: a.x, y: a.y - 7 }) ?? undefined } as Omit<Shape, 'id'>); };
  doc.edit('Draw', () => {
    o = doc.addAtom(100, 100, 8).id; c = doc.addAtom(100 + L, 100, 7).id;
    bond = doc.addBond(o, c, 1).id;
    for (const symbol of ['LonePair', 'Electron', 'CirclePlus']) mark(o, symbol);
    putOrbital(doc, { kind: 'p', look: 'shaded', angle: 90, size: 20 }, { x: 100, y: 100 }, o);
    mark(c, 'LonePair');
  });
  const editor = editorOf(doc);
  return { doc, editor, o, c, bond, on: (id: number) => [...doc.shapes.values()].filter((s) => s.pin?.ref[0] === id).length };
}

describe('marks on an atom', () => {
  it('Delete takes the lone pairs, dots, signs and orbitals of an atom with it, and Undo brings them back', () => {
    const { doc, editor, o, c, on } = marked(), all = doc.shapes.size, his = on(o);
    expect(his).toBeGreaterThan(3);
    editor.sel = { ...emptySel(), atoms: new Set([o]) };
    editor.deleteSelection();
    expect(doc.atoms.has(o)).toBe(false);
    expect(doc.shapes.size).toBe(all - his);
    expect(on(c)).toBe(1);
    doc.undo();
    expect(doc.shapes.size).toBe(all);
    expect(on(o)).toBe(his);
  });
  it('the eraser does too', () => {
    const { doc, editor, o, on } = marked(), all = doc.shapes.size, his = on(o);
    doc.edit('Erase', () => (editor as unknown as { erase(h: { kind: 'atom'; id: number }): void }).erase({ kind: 'atom', id: o }));
    expect(doc.shapes.size).toBe(all - his);
  });
  it('a copy of the atom has its lone pair and dot, and what Cut takes away it copies', () => {
    const { doc, editor, o, c, bond, on } = marked();
    const copy = (ids: number[], bonds: number[] = []) => extractDrawing(doc, { ...emptySel(), atoms: new Set(ids), bonds: new Set(bonds) }).shapes.size;
    expect(copy([o])).toBe(2);
    expect(copy([c])).toBe(1);
    expect(copy([o, c], [bond])).toBe(3);
    editor.sel = { ...emptySel(), atoms: new Set([o]) };
    expect(editor.cutTargets().took.shapes.size).toBe(on(o));
  });
  it('stuck to the atom again where they are pasted, without the neighbor their place was told by', () => {
    const { doc, editor, o } = marked(), out = new Doc();
    editor.sel = { ...emptySel(), atoms: new Set([o]) };
    insertDrawing(out, extractDrawing(doc, editor.cutTargets().took), { x: 300, y: 300 });
    const id = [...out.atoms.keys()][0], n = out.shapes.size;
    expect(n).toBeGreaterThan(3);
    expect([...out.shapes.values()].filter((s) => s.pin?.ref[0] === id)).toHaveLength(n);
    out.edit('Delete', () => { for (const s of marksOf(out, new Set([id]))) out.removeShape(s); });
    expect(out.shapes.size).toBe(0);
  });
  it('Clear takes them with a bare carbon, and so does taking a structure out of a reaction', () => {
    const doc = new Doc();
    const id = doc.edit('Draw', () => { const a = doc.addAtom(100, 100, 6).id; doc.addShape({ kind: 'symbol', symbol: 'LonePair', x1: 98, y1: 92, x2: 102, y2: 92, pin: makePin(doc, 'atom', [a], { x: 100, y: 92 }) ?? undefined } as Omit<Shape, 'id'>); return a; });
    const kept = doc.contents(), editor = editorOf(doc);
    editor.atomKey(id, 'clear');
    expect([doc.atoms.size, doc.shapes.size]).toEqual([0, 0]);
    const other = new Doc();
    other.restoreContents(kept);
    other.edit('Remove', () => { structureRemover(other)([...other.atoms.keys()]); });
    expect([other.atoms.size, other.shapes.size]).toEqual([0, 0]);
  });
  it('a plain + beside an atom with no charge stays', () => {
    const doc = new Doc();
    const id = doc.edit('Draw', () => { const a = doc.addAtom(100, 100, 6).id; doc.addShape({ kind: 'symbol', symbol: 'Plus', x1: 108, y1: 88, x2: 114, y2: 94, pin: makePin(doc, 'atom', [a], { x: 111, y: 91 }) ?? undefined } as Omit<Shape, 'id'>); return a; });
    expect(marksOf(doc, new Set([id]))).toEqual([]);
  });
  it('a π orbital is worked out again for the atoms left, and goes with the last of them', () => {
    // butadiene and allyl: E. Hückel, Z. Phys. 1931, 70, 204. The two atoms of ethylene have 1/√2 each
    const doc = new Doc(), L = doc.style.bondLength;
    const ids = doc.edit('Draw', () => {
      const a = [0, 1, 2, 3].map((i) => doc.addAtom(100 + i * L * 0.866, i % 2 ? 100 - L / 2 : 100, 6).id);
      doc.addBond(a[0], a[1], 2); doc.addBond(a[1], a[2], 1); doc.addBond(a[2], a[3], 2);
      return a;
    });
    addPi(doc, ids);
    const on = () => new Set([...doc.shapes.values()].filter((s) => s.orb?.pi && s.pin).map((s) => s.pin!.ref[0]));
    expect(on().size).toBe(4);
    const editor = editorOf(doc);
    editor.sel = { ...emptySel(), atoms: new Set([ids[0]]) };
    editor.deleteSelection();
    expect(on()).toEqual(new Set([ids[2], ids[3]]));
    editor.sel = { ...emptySel(), atoms: new Set(ids.slice(1)), bonds: new Set(doc.bonds.keys()) };
    editor.deleteSelection();
    expect(doc.shapes.size).toBe(0);
  });
  it.each([['propene', [2, 1], [0, 1]], ['butadiene, its first double bond', [2, 1, 2], [0, 1]], ['butadiene, all of it', [2, 1, 2], [0, 1, 2, 3]]] as const)('a π orbital of %s, cut and pasted, is stuck to its atoms', (_name, orders, on) => {
    // no source needed: what the orbital is stuck to
    const doc = new Doc(), L = doc.style.bondLength;
    const ids = doc.edit('Draw', () => { const a = [0, ...orders].map((_o, i) => doc.addAtom(100 + i * L * 0.866, i % 2 ? 100 - L / 2 : 100, 6).id); orders.forEach((o, i) => doc.addBond(a[i], a[i + 1], o)); return a; });
    addPi(doc, on.map((k) => ids[k]), {}, true);
    const editor = editorOf(doc), took = new Set(on.map((k) => ids[k]));
    editor.sel = { ...emptySel(), atoms: took, bonds: new Set([...doc.bonds.values()].filter((b) => took.has(b.a1) && took.has(b.a2)).map((b) => b.id)) };
    const out = new Doc();
    out.edit('Draw', () => { insertDrawing(out, extractDrawing(doc, editor.cutTargets().took), { x: 300, y: 300 }); });
    const parts = [...out.shapes.values()].filter((s) => s.orb?.pi);
    expect(parts.length).toBe(2 * on.length);
    expect(new Set(parts.map((s) => s.pin?.ref[0]))).toEqual(new Set(out.atoms.keys()));
    out.edit('Move', () => { for (const x of [...out.atoms.values()]) out.updateAtom(x.id, { x: x.x + 50 }); });
    expect(new Set([...out.shapes.values()].map((s) => s.pin?.ref[0]))).toEqual(new Set(out.atoms.keys()));
    expect(marksOf(out, new Set(out.atoms.keys())).length).toBe(out.shapes.size);
  });
  it('a species of a Smart Scheme edited in its box keeps its orbitals and lone pairs', () => {
    // no source needed: what is kept
    const doc = new Doc(), editor = editorOf(doc);
    const frame = doc.edit('Setup', () => {
      const cap = (x: number, text: string) => doc.addCaption({ x, y: 100, runs: [{ text }], justify: 'center' }).id, a = cap(40, 'A'), b = cap(200, 'B');
      const arrow = doc.addArrow({ tail: { x: 70, y: 100 }, head: { x: 170, y: 100 }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 8, headWidth: 2.5,
        step: { reactants: [`c${a}`], products: [`c${b}`], above: [], below: [], plusses: [], manual: true } }).id;
      return makeSmart(doc, plainMeasure(doc), { ...emptySel(), captions: new Set([a, b]), arrows: new Set([arrow]) })!;
    });
    const water = marked().doc, held = () => [...doc.shapes.values()].filter((s) => s.pin?.on === 'atom' && doc.atoms.has(s.pin.ref[0])).length;
    expect(editor.smartPutSlotStructure(frame, 0, water)).toBe(true);
    const first = held();
    expect(first).toBeGreaterThan(4);
    const again = new Doc();
    again.restoreContents(editor.smartSlotContents(frame, 0)!);
    expect(again.shapes.size).toBe(water.shapes.size);
    expect(editor.smartPutSlotStructure(frame, 0, again)).toBe(true);
    expect(held()).toBe(first);
    expect(editor.smartStepToHolder(frame, 0, 'above')).toBe(true);
    expect(editor.smartPutStepStructure(frame, 0, 'above', marked().doc)).toBe(true);
    expect(editor.smartStepContents(frame, 0, 'above')!.shapes.length).toBe(water.shapes.size);
  });
});

describe('charges and hydrogen bonds', () => {
  it('a Stoichiometry Table counts a charge once for each unit of a numbered repeat group', async () => {
    // ⁻O–[CH2–NH2⁺]2–CH3 is a cation, though the unit drawn and its end cancel: with a methane beside it, one row, not two molecules
    const analyze: StoichAnalyze = async (mols) => ({ results: mols.map(() => ({ formula: 'read', mw: 1 })) });
    const chain = (repeat: string, beside: [number, { charge?: number }]) => {
      const d = new Doc(), atoms: number[] = [];
      d.edit('Draw', () => {
        const a = [0, 1, 2, 3].map((i) => d.addAtom(100 + i * 12.47, i % 2 ? 92.8 : 100, i === 2 ? 7 : i ? 6 : 8, i === 2 ? { charge: 1 } : i ? {} : { charge: -1 }));
        for (let i = 0; i < 3; i++) d.addBond(a[i].id, a[i + 1].id, 1);
        const [l, r] = bracketsAround({ x1: 106, y1: 84, x2: 131, y2: 108 }, 'square');
        d.addShape({ ...l, grp: 1 }); d.addShape({ ...r, grp: 1, repeat });
        atoms.push(...a.map((x) => x.id), d.addAtom(200, 100, ...beside).id);
      });
      return { d, atoms };
    };
    const rows = async (repeat: string) => {
      const { d, atoms } = chain(repeat, [6, {}]);
      return (await stoichRows(d, [{ role: 'Reactant', atoms, species: [] } as unknown as Parameters<typeof stoichRows>[1][number]], analyze)).length;
    };
    expect(await rows('2')).toBe(1);
    expect(await rows('1')).toBe(2);
    // (grouped with a chloride, the chain has the pair's values: it is the cation)
    const { d, atoms } = chain('2', [17, { charge: -1 }]);
    d.edit('Group', () => { for (const id of atoms) d.updateAtom(id, { grp: 5 }); });
    expect(factIndexOfSets(d)).toEqual([0, -1]);
  });
  // The atoms that take a hydrogen bond, an oxygen of C=O and of NO2 and the nitrogen of an amine: M. H. Abraham et al., J. Chem. Soc., Perkin Trans. 2 1990, 521
  it.each([['CH3NO2', 8], ['CH3CHO', 8], ['PhCHO', 8], ['CH3NH2', 7], ['HCONH2', 8], ['CH3COCH3', 8], ['(CH3)2CO', 8], ['PhNO2', 8], ['HCHO', 8], ['EtCHO', 8], ['CH3CONH2', 8], ['PhCOCH3', 8], ['CH3COPh', 8]])('a hydrogen bond to a typed %s is on the atom that takes it', (label, z) => {
    const read = readSpecies(label)!;
    expect(read.graph.atoms[contactAtom(label, read.graph)].z).toBe(z);
    const d = new Doc();
    let id = 0;
    d.edit('Draw', () => { const o = d.addAtom(0, 0, 8).id; id = d.addAtom(30, 0, 6, { label }).id; const b = d.addBond(o, id, 1); d.updateBond(b.id, { display: 'hydrogen' }); });
    expect(isLoneCompound(d.atoms.get(id)!)).toBe(true);
    const lines = toMolfile(d, d.atoms.keys(), '', { files: true } as Parameters<typeof toMolfile>[3]).molblock.split('\n');
    const atoms = lines.flatMap((l) => { const m = /^M {2}V30 (\d+) ([A-Z][a-z]?) /.exec(l); return m ? [[m[1], m[2]]] : []; }), bond = lines.map((l) => /^M {2}V30 \d+ 10 (\d+) (\d+)/.exec(l)).find(Boolean);
    const symbol = z === 8 ? 'O' : 'N', ends = bond ? [bond[1], bond[2]].map((k) => atoms.find((a) => a[0] === k)![1]).sort() : [];
    expect(ends).toEqual([symbol, 'O'].sort());
  });
});
