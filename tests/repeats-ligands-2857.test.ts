// @vitest-environment jsdom
//
// Numbered repeat brackets and ligands copied without their metal (coordinators #2857).
// (no source needed for any structure here: made-up compounds, each read before and after it is saved, copied or drawn another way)

import { createRequire } from 'node:module';
import { beforeAll, describe, expect, it } from 'vitest';
import { smilesMolfile } from '../src/chem/molfile';
import { addChiralFlag } from '../src/chem/chiral-flag';
import { Editor, type Selection } from '../src/editor/editor';
import { addMolfile, molfileToSave } from '../src/io/chem-formats';
import { copiedDrawing, copiedIds, ligandBrackets, withoutLeftOut } from '../src/io/extract-drawing';
import { Doc, type BondDisplay } from '../src/model';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);
const smiles = (doc: Doc): string => { const m = RDKit.get_mol(smilesMolfile(doc, doc.atoms.keys()).molblock); try { return m.get_smiles(); } finally { m.delete(); } };

describe('a molfile of a numbered repeat, opened again', () => {
  const F = 9, Cl = 17, Br = 35;
  /** A 12-ring with brackets round two atoms of its top or bottom side, Cl or Br marked on one atom and F on another. */
  const ring = (marked: number, display: BondDisplay, repeat: string, first: number): Doc => {
    const doc = new Doc();
    doc.edit('Draw', () => {
      const at = Array.from({ length: 12 }, (_, i) => doc.addAtom(i < 6 ? i * 17 : (11 - i) * 17, i < 6 ? (i % 2 ? -30 : -20) : i % 2 ? 20 : 30, 6).id);
      at.forEach((id, i) => doc.addBond(id, at[(i + 1) % 12]));
      const on = doc.atoms.get(at[marked])!;
      doc.addBond(at[marked], doc.addAtom(on.x, marked < 6 ? -48 : 48, Cl).id, 1, display);
      doc.addBond(at[8], doc.addAtom(51, 46, F).id);
      doc.addShape({ kind: 'bracket', bracket: 'square', x1: first * 17 - 8.5, y1: 0, x2: first * 17 - 8.5, y2: -60 } as never);
      doc.addShape({ kind: 'bracket', bracket: 'square', x1: first * 17 + 25.5, y1: -60, x2: first * 17 + 25.5, y2: 0, repeat } as never);
    });
    return doc;
  };
  const again = (doc: Doc): Doc => { const back = new Doc(); back.bulk(() => addMolfile(back, molfileToSave(doc, [...doc.atoms.keys()]).molblock, 200, 200)); return back; };

  it('keeps a stereocenter beside the brackets, or in them, where the group is in a ring', () => {
    for (const marked of [1, 2, 3, 4, 6]) for (const display of ['wedge', 'hashWedge'] as const) for (const repeat of ['2', '3']) {
      const doc = ring(marked, display, repeat, 2), want = smiles(doc), back = again(doc);
      expect(want, `${marked}`).toMatch(/@/);
      expect(back.atoms.size, 'one unit drawn').toBe(doc.atoms.size);
      expect(smiles(back), `${marked} ${display} ${repeat}`).toBe(want);
      expect(smiles(again(back)), `${marked} ${display} ${repeat} twice`).toBe(want);
    }
  });
  it('keeps them whatever order another program writes the bonds in', () => {
    // C–C(Cl)–[C(F)–C(Cl)]3–C(F)–C(Br)–C, with a wedge in the brackets
    const doc = new Doc();
    doc.edit('Draw', () => {
      const at = Array.from({ length: 7 }, (_, i) => doc.addAtom(i * 17, (i % 2) * 10, 6).id);
      for (let i = 1; i < 7; i++) doc.addBond(at[i - 1], at[i], 1, i === 3 ? 'wedge' : 'solid');
      [Cl, F, Cl, F, Br].forEach((z, i) => doc.addBond(at[i], doc.addAtom(i * 17, i % 2 ? 30 : -20, z).id));
      doc.addBond(at[6], doc.addAtom(119, 10, Br).id);
      doc.addShape({ kind: 'bracket', bracket: 'square', x1: 25.5, y1: 40, x2: 25.5, y2: -30 } as never);
      doc.addShape({ kind: 'bracket', bracket: 'square', x1: 59.5, y1: -30, x2: 59.5, y2: 40, repeat: '3' } as never);
    });
    const lines = molfileToSave(doc, [...doc.atoms.keys()]).molblock.split('\n'), atoms = parseInt(lines[3].slice(0, 3), 10), n = parseInt(lines[3].slice(3, 6), 10), at = 4 + atoms;
    // (the bonds a bracket crosses are listed by number)
    const turned = [...lines.slice(0, at), ...lines.slice(at, at + n).reverse(), ...lines.slice(at + n).map((l) => (l.startsWith('M  SBL') ? l.slice(0, 13) + (l.slice(13).match(/.{4}/g) ?? []).map((x) => String(n + 1 - Number(x)).padStart(4)).join('') : l))];
    const back = new Doc();
    back.bulk(() => addMolfile(back, turned.join('\n'), 200, 200));
    expect(smiles(doc)).toContain('@');
    expect(smiles(back)).toBe(smiles(doc));
    expect(smiles(again(doc))).toBe(smiles(doc));
  });

  it('keeps the wedges at a chain’s brackets', () => {
    for (const [from, to] of [[1, 0], [2, 3], [0, 1], [3, 2]]) for (const display of ['wedge', 'hashWedge', 'wavy'] as const) {
      const doc = new Doc();
      doc.edit('Draw', () => {
        const at = Array.from({ length: 6 }, (_, i) => doc.addAtom(i * 17, (i % 2) * 10, 6).id);
        for (const [i, z] of [[0, Cl], [1, F], [2, Cl], [3, F], [5, Br]]) doc.addBond(at[i], doc.addAtom(i * 17, (i % 2) * 10 + (i % 2 ? 20 : -20), z).id);
        for (let i = 1; i < 6; i++) if (Math.max(from, to) === i) doc.addBond(at[from], at[to], 1, display); else doc.addBond(at[i - 1], at[i]);
        doc.addShape({ kind: 'bracket', bracket: 'square', x1: 9, y1: 50, x2: 9, y2: -40 } as never);
        doc.addShape({ kind: 'bracket', bracket: 'square', x1: 42, y1: -40, x2: 42, y2: 50, repeat: '3' } as never);
      });
      expect(smiles(again(doc)), `${from}-${to} ${display}`).toBe(smiles(doc));
    }
  });
});

describe('a wavy double bond that crosses a numbered bracket', () => {
  it('is neither cis nor trans in any unit, whichever end it was drawn from', () => {
    for (const [l, r] of [[false, false], [true, false], [false, true], [true, true]]) {
      const doc = new Doc();
      doc.edit('Draw', () => {
        // CH3-CH=[CH-CH]3=CH-CH3, its crossing double bonds wavy
        const at = Array.from({ length: 6 }, (_, i) => doc.addAtom(i * 17, (i % 2) * 10, 6).id);
        for (let i = 1; i < 6; i++) { const wavy = i === 2 || i === 4, turned = i === 2 ? l : i === 4 && r; doc.addBond(at[turned ? i : i - 1], at[turned ? i - 1 : i], wavy ? 2 : 1, wavy ? 'wavy' : 'solid'); }
        doc.addShape({ kind: 'bracket', bracket: 'square', x1: 25.5, y1: 50, x2: 25.5, y2: -40 } as never);
        doc.addShape({ kind: 'bracket', bracket: 'square', x1: 59.5, y1: -40, x2: 59.5, y2: 50, repeat: '3' } as never);
      });
    // (no source needed: a chain of ten carbons as drawn, its double bonds neither cis nor trans)
      expect(smiles(doc), `${l} ${r}`).toBe('CC=CC=CC=CC=CC');
    }
  });
});

describe('a ligand taken without its metal', () => {
  const picked = (atoms: Iterable<number>, more: Partial<Selection> = {}): Selection => ({ atoms: new Set(atoms), bonds: new Set(), captions: new Set(), arrows: new Set(), shapes: new Set(), ...more });
  const groups = (doc: Doc): string => { const m = RDKit.get_mol(smilesMolfile(doc, doc.atoms.keys()).molblock); try { return m.get_cxsmiles(JSON.stringify({ CX_ENHANCEDSTEREO: true })); } finally { m.delete(); } };

  it('leaves the brackets round the whole complex, its charge or its count, on the complex', () => {
    for (const repeat of ['2+', '+', '‡', '2', 'n']) for (const joined of ['dative', 'solid'] as const) {
      const doc = new Doc();
      const own: number[] = [];
      doc.edit('Draw', () => {
        const pd = doc.addAtom(0, 0, 46).id, p = doc.addAtom(20, 0, 15).id;
        own.push(p);
        for (const [x, y] of [[37, 10], [37, -10], [20, 20]]) { const c = doc.addAtom(x, y, 6).id; own.push(c); doc.addBond(p, c); }
        doc.addBond(p, pd, 1, joined);
        doc.addShape({ kind: 'bracket', bracket: 'square', x1: -40, y1: 40, x2: -40, y2: -40 } as never);
        doc.addShape({ kind: 'bracket', bracket: 'square', x1: 60, y1: -40, x2: 60, y2: 40, repeat } as never);
      });
      expect(copiedIds(doc, picked(own)).shapes.size, `${repeat} ${joined} copied`).toBe(0);
      expect(copiedIds(doc, picked(doc.atoms.keys())).shapes.size, `${repeat} ${joined} the whole complex`).toBe(2);
      expect(ligandBrackets(doc, new Set(own)), `${repeat} ${joined} deleted`).toEqual([]);
    }
  });

  /** Two ligands CHF(CH3)–PMe2 on one Pd, mirror images, the stereocenter's F on `mark`, and a chiral flag beside the complex. */
  function pair(mark: BondDisplay, flag: 'Racemic' | 'Relative'): { doc: Doc; own: number[]; toMetal: number[] } {
    const doc = new Doc(), own: number[] = [], toMetal: number[] = [];
    doc.edit('Draw', () => {
      const pd = doc.addAtom(0, 0, 46).id;
      for (const side of [-1, 1]) {
        const [p, me, me2, c, f, end] = [[20, 0, 15], [20, 20, 6], [10, -17, 6], [37, 10, 6], [37, 30, 9], [54, 0, 6]].map(([x, y, z]) => { const { id } = doc.addAtom(side * x, y, z); own.push(id); return id; });
        doc.addBond(p, me); doc.addBond(p, me2); doc.addBond(p, c); doc.addBond(c, f, 1, mark); doc.addBond(c, end);
        toMetal.push(doc.addBond(p, pd, 1, 'dative')!.id);
      }
      addChiralFlag(doc, doc.atoms.keys(), flag);
    });
    return { doc, own, toMetal };
  }

  it('has the Racemic or Relative flag in one group for both, by a wedge or a plain bold or hashed bond, and with the metal’s bonds left out', () => {
    for (const flag of ['Racemic', 'Relative'] as const) for (const mark of ['wedge', 'hashWedge', 'bold', 'hash'] as const) {
      const { doc, own, toMetal } = pair(mark, flag), one = flag === 'Racemic' ? /&1:\d+,\d+\|/ : /o1:\d+,\d+\|/, any = flag === 'Racemic' ? /&\d+:/g : /o\d+:/g;
      const both = groups(copiedDrawing(doc, picked(own)));
      expect(both, `${flag} ${mark}`).toMatch(one);
      expect(both.match(any), `${flag} ${mark}`).toHaveLength(1);
      // (one of them alone: its flag is enough)
      const alone = copiedDrawing(doc, picked(own.slice(0, 6)));
      expect(groups(alone), `${flag} ${mark} alone`).toMatch(any);
      expect([...alone.atoms.values()].some((a) => a.enhStereo)).toBe(false);
      // (the metal's bonds Shift+clicked out of the selection, the metal in it or not)
      for (const ids of [own, [...doc.atoms.keys()]]) {
        const sel = picked(ids, { leftOut: new Set(toMetal) });
        for (const got of [copiedDrawing(doc, sel), withoutLeftOut(doc, sel)]) expect(groups(got).match(any), `${flag} ${mark} left out`).toHaveLength(1);
      }
    }
  });

  it('takes the hydrogens drawn inside its numbered brackets, selected or not', () => {
    const doc = new Doc(), own: number[] = [];
    let h = 0;
    doc.edit('Draw', () => {
      // CH3–CH2–[CH2]3–NH–CH3 on a metal by its N, one H drawn in the brackets
      const at = [[0, 0, 6], [17, 10, 6], [34, 0, 6], [51, 10, 7], [68, 0, 6]].map(([x, y, z]) => { const { id } = doc.addAtom(x, y, z); own.push(id); return id; });
      for (let i = 1; i < at.length; i++) doc.addBond(at[i - 1], at[i]);
      h = doc.addAtom(34, -17, 1).id;
      doc.addBond(at[2], h);
      doc.addBond(at[3], doc.addAtom(34, 40, 46).id, 1, 'dative');
      doc.addShape({ kind: 'bracket', bracket: 'square', x1: 25.5, y1: 60, x2: 25.5, y2: -30 } as never);
      doc.addShape({ kind: 'bracket', bracket: 'square', x1: 42.5, y1: -30, x2: 42.5, y2: 60, repeat: '3' } as never);
    });
    const got = copiedDrawing(doc, picked(own));
    expect(got.atoms.has(h)).toBe(true);
    expect(got.shapes.size).toBe(2);
    // (and Cut takes from the drawing what it copies)
    const ed = Object.assign(Object.create(Editor.prototype), { doc, ownersCache: new Map() }) as Editor;
    ed.sel = picked(own);
    const { took } = ed.cutTargets();
    expect([took.atoms.has(h), took.shapes.size]).toEqual([true, 2]);
    // (its H's written as part of their carbons)
    // (no source needed: three CH2 units, as the brackets say, between CH3CH2 and NHCH3)
    expect(RDKit.get_mol(smiles(got).replaceAll('([H])', '').replace(/^\[H\]/, '')).get_smiles()).toBe(RDKit.get_mol('CCCCCNC').get_smiles());
  });
});
