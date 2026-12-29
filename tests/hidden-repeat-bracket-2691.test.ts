// @vitest-environment jsdom
//
// Repeat brackets hidden in the Selection Pane or the Layers panel (coordinators #2691): a structure is read as it
// shows, and the hidden brackets stay with it.
import { describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { heldGroups } from '../src/chem/move-structure';
import { drawnOutMolfile } from '../src/chem/molfile';
import { bracketedCopy, followBrackets, relaidWithBrackets } from '../src/chem/bracket-refit';
import { copiedDrawing, copiedIds } from '../src/io/extract-drawing';
import { libraryPart } from '../src/library/structures';
import { labelBrackets, repeatGroups, repeatLoss, unpairedRepeats, visibleRepeatGroups } from '../src/chem/polymer';

/** Propane drawn as a chain with repeat brackets round its middle carbon, labeled 4 on the closing one: hexane. */
function bracketed(repeat = '4'): { doc: Doc; atoms: number[]; open: number; close: number } {
  const doc = new Doc();
  let atoms: number[] = [], open = 0, close = 0;
  doc.bulk(() => {
    atoms = [0, 1, 2].map((i) => doc.addAtom(i * 40, i % 2 ? 20 : 0).id);
    doc.addBond(atoms[0], atoms[1]); doc.addBond(atoms[1], atoms[2]);
    open = doc.addShape({ kind: 'bracket', bracket: 'square', x1: 20, y1: 50, x2: 20, y2: -30 } as never).id;
    close = doc.addShape({ kind: 'bracket', bracket: 'square', x1: 60, y1: -30, x2: 60, y2: 50, repeat } as never).id;
  });
  return { doc, atoms, open, close };
}
const hide = (doc: Doc, ids: number[], hidden = true) => doc.bulk(() => { for (const id of ids) doc.updateShape(id, { hidden: hidden || undefined }); });
/** How many carbons the chemistry engine is given. */
const carbons = (doc: Doc): number => drawnOutMolfile(doc, doc.atoms.keys()).map.length;
const sorted = (a: number[]) => [...a].sort((p, q) => p - q);

describe('a structure with hidden repeat brackets is read as it shows', () => {
  for (const which of ['the opening bracket', 'the closing bracket', 'both brackets'] as const) {
    it(`reads the drawn atoms alone with ${which} hidden, and the whole count when shown again`, () => {
      const { doc, open, close } = bracketed();
      const ids = which === 'both brackets' ? [open, close] : [which === 'the opening bracket' ? open : close];
      // (CH3-[CH2]4-CH3 is hexane, six carbons; its drawn atoms alone are propane, three)
      expect(carbons(doc)).toBe(6);
      hide(doc, ids);
      expect(carbons(doc)).toBe(3);
      hide(doc, ids, false);
      expect(carbons(doc)).toBe(6);
    });
  }
  it('reads one hidden with its ChemDraw object, and a pair drawn as one shape, the same way', () => {
    const { doc, open, close } = bracketed();
    doc.bulk(() => { for (const id of [open, close]) doc.updateShape(id, { ole: { id: 1, hidden: true } } as never); });
    expect(visibleRepeatGroups(doc)).toEqual([]);
    const one = bracketed();
    one.doc.bulk(() => { one.doc.removeShape(one.open); one.doc.updateShape(one.close, { pair: true, x1: 20, y1: 50, x2: 20, y2: -30 } as never); });
    expect(visibleRepeatGroups(one.doc)).toHaveLength(1);
    hide(one.doc, [one.close]);
    expect(visibleRepeatGroups(one.doc)).toEqual([]);
  });
  it('takes no polymer from a hidden n', () => {
    const { doc, open, close } = bracketed('n');
    hide(doc, [open, close]);
    expect(visibleRepeatGroups(doc)).toEqual([]);
  });
  it('lets no hidden bracket come between two that show', () => {
    const { doc, open, close } = bracketed();
    let stray = 0;
    doc.bulk(() => { stray = doc.addShape({ kind: 'bracket', bracket: 'square', x1: 50, y1: -30, x2: 50, y2: 50, repeat: '9', hidden: true } as never).id; });
    expect(doc.shapes.get(stray)!.hidden).toBe(true);
    expect(visibleRepeatGroups(doc).map((g) => [g.text, sorted([g.label.id, g.other.id])])).toEqual([['4', sorted([open, close])]]);
  });
  it('reads the brackets left showing as the page shows them, as if the hidden ones were deleted', () => {
    // [A]4[B]5 with ]4 and the second [ hidden is drawn as [AB]5
    const chain = (gone: 'hidden' | 'deleted') => {
      const doc = new Doc();
      doc.bulk(() => {
        const c = [0, 1, 2, 3].map((i) => doc.addAtom(i * 40, i % 2 ? 20 : 0).id);
        for (let i = 0; i < 3; i++) doc.addBond(c[i], c[i + 1]);
        const at = (x: number, opens: boolean, repeat?: string) => doc.addShape({ kind: 'bracket', bracket: 'square', x1: x, y1: opens ? 50 : -30, x2: x, y2: opens ? -30 : 50, repeat } as never).id;
        at(20, true); at(100, false, '5');
        for (const id of [at(55, false, '4'), at(65, true)]) { if (gone === 'hidden') doc.updateShape(id, { hidden: true }); else doc.removeShape(id); }
      });
      return doc;
    };
    expect(visibleRepeatGroups(chain('hidden')).map((g) => [g.text, g.inner])).toEqual(visibleRepeatGroups(chain('deleted')).map((g) => [g.text, g.inner]));
    expect(visibleRepeatGroups(chain('hidden')).map((g) => [g.text, g.inner.length])).toEqual([['5', 2]]);
  });
  it('warns of a labeled bracket whose other half is hidden', () => {
    const { doc, open } = bracketed();
    expect(unpairedRepeats(doc)).toEqual([]);
    hide(doc, [open]);
    expect(unpairedRepeats(doc).map((s) => s.repeat)).toEqual(['4']);
  });
  it('still counts the brackets of a structure hidden whole, and locked ones', () => {
    const { doc, atoms, open, close } = bracketed();
    doc.bulk(() => { for (const id of [open, close]) doc.updateShape(id, { locked: true } as never); });
    expect(visibleRepeatGroups(doc)).toHaveLength(1);
    doc.bulk(() => {
      for (const id of atoms) doc.updateAtom(id, { ole: { id: 1, hidden: true } } as never);
      for (const id of [open, close]) doc.updateShape(id, { ole: { id: 1, hidden: true } } as never);
    });
    expect(visibleRepeatGroups(doc).map((g) => g.inner)).toEqual([[atoms[1]]]);
  });
});

describe('hidden repeat brackets stay with their structure', () => {
  it('keeps the group, moves and copies it, and refuses one label for part of it', () => {
    const { doc, atoms, open, close } = bracketed();
    const was = repeatGroups(doc).map((g) => [g.text, g.inner, g.crossing]);
    hide(doc, [open, close]);
    expect(repeatGroups(doc).map((g) => [g.text, g.inner, g.crossing])).toEqual(was);
    expect(heldGroups(doc).map((g) => sorted(g.shapes))).toEqual([sorted([open, close])]);
    const sel = { atoms: new Set(atoms), bonds: new Set(doc.bonds.keys()), captions: new Set<number>(), arrows: new Set<number>(), shapes: new Set<number>() };
    expect(sorted([...copiedIds(doc, sel).shapes])).toEqual(sorted([open, close]));
    expect(repeatLoss(doc, new Set([atoms[0], atoms[1]]))).not.toBeNull();
  });
  it('keeps the brackets that show with their structure when a hidden one lies on them', () => {
    const { doc, atoms, open, close } = bracketed();
    let stray = 0;
    doc.bulk(() => { stray = doc.addShape({ kind: 'bracket', bracket: 'square', x1: 22, y1: 50, x2: 22, y2: -30, hidden: true } as never).id; });
    expect(carbons(doc)).toBe(6);
    const sel = { atoms: new Set(atoms), bonds: new Set(doc.bonds.keys()), captions: new Set<number>(), arrows: new Set<number>(), shapes: new Set<number>() };
    expect(sorted([...copiedIds(doc, sel).shapes])).toEqual(sorted([open, close, stray]));
    // (its copy is hexane too)
    expect(carbons(copiedDrawing(doc, copiedIds(doc, sel)))).toBe(6);
    expect(sorted([...libraryPart(doc, { atoms, ions: [] }, new Map()).shapes])).toEqual(sorted([open, close, stray]));
  });
  it('moves the brackets that show with a new layout, a hidden one on them or not', () => {
    const { doc, atoms, open } = bracketed();
    doc.bulk(() => { doc.addShape({ kind: 'bracket', bracket: 'square', x1: 22, y1: 50, x2: 22, y2: -30, hidden: true } as never); });
    // (laid out afresh 200 to the right)
    const laid = [{ atoms: atoms.map((id): [number, { x: number; y: number }] => [id, { x: doc.atoms.get(id)!.x + 200, y: doc.atoms.get(id)!.y }]), bonds: [] }];
    const fit = relaidWithBrackets(doc, laid);
    expect(fit.layouts).toHaveLength(1);
    const clean = new Doc(), turned = new Doc();
    clean.loadFrom(doc); turned.loadFrom(doc);
    clean.bulk(() => { for (const [id, p] of laid[0].atoms) clean.updateAtom(id, p); for (const [id, e] of fit.brackets) clean.updateShape(id, e); });
    expect(clean.shapes.get(open)!.x1).toBeGreaterThan(200);
    expect(carbons(clean)).toBe(6);
    // (and as each atom is given a place of its own)
    const before = bracketedCopy(turned, new Set(atoms));
    turned.bulk(() => { for (const [id, p] of laid[0].atoms) turned.updateAtom(id, p); followBrackets(turned, before); });
    expect(carbons(turned)).toBe(6);
  });
  it('refuses one label for part of a unit whose brackets show, whatever hidden one lies between them', () => {
    const { doc, atoms } = bracketed();
    // (a hidden bracket past the carbon: with it the closing one goes round nothing)
    doc.bulk(() => { doc.addShape({ kind: 'bracket', bracket: 'square', x1: 50, y1: 50, x2: 50, y2: -30, hidden: true } as never); });
    expect(carbons(doc)).toBe(6);
    expect(repeatLoss(doc, new Set([atoms[0], atoms[1]]))).not.toBeNull();
  });
  it('labels a half-hidden pair once', () => {
    const { doc, open, close } = bracketed();
    hide(doc, [close]);
    doc.bulk(() => labelBrackets(doc, [open], '7'));
    hide(doc, [close], false);
    expect(visibleRepeatGroups(doc).map((g) => g.text)).toEqual(['7']);
  });
});
