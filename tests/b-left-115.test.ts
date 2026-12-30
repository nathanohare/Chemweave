// @vitest-environment jsdom
//
// Marks on an atom that is deleted or copied, charges in numbered repeat groups in a Stoichiometry Table, and hydrogen
// bonds to small molecules typed by their formulas.
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { factIndexOfSets } from '../src/cli/ops';
import { makePin } from '../src/chem/pins';
import { putOrbital } from '../src/chem/orbitals';
import { contactAtom, isLoneCompound, readSpecies } from '../src/chem/species';
import { stoichRows, type StoichAnalyze } from '../src/chem/stoich-rows';
import { toMolfile } from '../src/chem/molfile';
import { Editor } from '../src/editor/editor';
import { extractDrawing } from '../src/io/extract-drawing';
import { Doc, type Shape } from '../src/model';
import { bracketsAround } from '../src/objects';
import { Renderer } from '../src/render/renderer';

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
/** An oxygen with a lone pair, a radical dot, a circled plus and a p orbital, on a carbon with a lone pair of its own. */
function marked() {
  const doc = new Doc(), L = doc.style.bondLength;
  let o = 0, c = 0, bond = 0;
  const mark = (id: number, symbol: string) => { const a = doc.atoms.get(id)!; doc.addShape({ kind: 'symbol', symbol, x1: a.x - 2, y1: a.y - 8, x2: a.x + 2, y2: a.y - 6, pin: makePin(doc, 'atom', [id], { x: a.x, y: a.y - 7 }) ?? undefined } as Omit<Shape, 'id'>); };
  doc.edit('Draw', () => {
    o = doc.addAtom(100, 100, 8).id; c = doc.addAtom(100 + L, 100, 7).id;
    bond = doc.addBond(o, c, 1).id;
    for (const symbol of ['LonePair', 'Electron', 'CirclePlus']) mark(o, symbol);
    putOrbital(doc, { kind: 'p' } as Parameters<typeof putOrbital>[1], { x: 100, y: 100 }, o);
    mark(c, 'LonePair');
  });
  const host = document.createElement('div'), scene = document.createElement('canvas'), overlay = document.createElement('canvas');
  host.append(scene, overlay);
  document.body.append(host);
  const editor = new Editor(doc, new Renderer(scene, overlay), host);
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
  it('a copy of the atom has them', () => {
    const { doc, o, c, bond, on } = marked();
    const copy = (ids: number[], bonds: number[] = []) => extractDrawing(doc, { ...emptySel(), atoms: new Set(ids), bonds: new Set(bonds) }).shapes.size;
    expect(copy([o])).toBe(on(o));
    expect(copy([c])).toBe(1);
    expect(copy([o, c], [bond])).toBe(on(o) + 1);
  });
});

describe('charges and hydrogen bonds', () => {
  it('a Stoichiometry Table counts a charge once for each unit of a numbered repeat group', async () => {
    // ⁻O–[CH2–NH2⁺]2–CH3 is a cation, though the unit drawn and its end cancel: with a methane beside it, one row, not two molecules
    const analyze: StoichAnalyze = async (mols) => ({ results: mols.map(() => ({ formula: 'read', mw: 1 })) });
    const rows = async (repeat: string) => {
      const d = new Doc(), atoms: number[] = [];
      d.edit('Draw', () => {
        const a = [0, 1, 2, 3].map((i) => d.addAtom(100 + i * 12.47, i % 2 ? 92.8 : 100, i === 2 ? 7 : i ? 6 : 8, i === 2 ? { charge: 1 } : i ? {} : { charge: -1 }));
        for (let i = 0; i < 3; i++) d.addBond(a[i].id, a[i + 1].id, 1);
        const [l, r] = bracketsAround({ x1: 106, y1: 84, x2: 131, y2: 108 }, 'square');
        d.addShape({ ...l, grp: 1 }); d.addShape({ ...r, grp: 1, repeat });
        atoms.push(...a.map((x) => x.id), d.addAtom(200, 100, 6).id);
      });
      return (await stoichRows(d, [{ role: 'Reactant', atoms, species: [] } as unknown as Parameters<typeof stoichRows>[1][number]], analyze)).length;
    };
    expect(await rows('2')).toBe(1);
    expect(await rows('1')).toBe(2);
    expect(factIndexOfSets(new Doc())).toEqual([]);
  });
  // The atoms that take a hydrogen bond, an oxygen of C=O and of NO2 and the nitrogen of an amine: M. H. Abraham et al., J. Chem. Soc., Perkin Trans. 2 1990, 521
  it.each([['CH3NO2', 8], ['CH3CHO', 8], ['PhCHO', 8], ['CH3NH2', 7], ['HCONH2', 8], ['CH3COCH3', 8], ['(CH3)2CO', 8]])('a hydrogen bond to a typed %s is on the atom that takes it', (label, z) => {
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
