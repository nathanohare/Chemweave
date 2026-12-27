// A label with two different groups on its atom, CMe(OH), between two bonds with a wedge from it: the text doesn't say which group is on which side.
import { createRequire } from 'node:module';
import { beforeAll, describe, expect, it } from 'vitest';
import { expandBetween } from '../src/chem/expand-bridge';
import { expandInPlace, expandWithMolblock, inPlaceSmiles } from '../src/chem/expand';
import { toMolfile } from '../src/chem/molfile';
import { atomWarnings } from '../src/chem/warnings';
import { molExportNotes, molNoteSentences, writeMolFile } from '../src/io/chem-formats';
import { Doc, type BondDisplay } from '../src/model';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);
const smiles = (doc: Doc, files = false): string => { const m = RDKit.get_mol(toMolfile(doc, doc.atoms.keys(), '', { files }).molblock); try { return m.get_smiles(); } finally { m.delete(); } };
const molfileOf = (text: string): string => { const m = RDKit.get_mol(text); try { m.set_new_coords(); return m.get_molblock(); } finally { m.delete(); } };

/** O–C–label–C–N in a zigzag turned by `deg`, with a wedge or hash from the label to one side. */
function chain(label: string, deg = 0, second = false, display: BondDisplay = 'wedge'): { doc: Doc; id: number } {
  const doc = new Doc(), t = (deg * Math.PI) / 180;
  const at = (x: number, y: number, z = 6, more = {}) => doc.addAtom(x * Math.cos(t) - y * Math.sin(t), x * Math.sin(t) + y * Math.cos(t), z, more).id;
  const id = doc.edit('Draw', () => {
    const a = at(0, 0, 6, { label }), l = at(-17, 10), r = at(17, 10);
    doc.addBond(l, at(-34, 0, 8)); doc.addBond(r, at(34, 0, 7));
    doc.addBond(a, l, 1, second ? 'solid' : display); doc.addBond(a, r, 1, second ? display : 'solid');
    return a;
  });
  return { doc, id };
}
const each = (fn: (deg: number, second: boolean, display: BondDisplay) => void) => { for (const deg of [0, 40, 115, 200, 290]) for (const second of [false, true]) for (const display of ['wedge', 'hashWedge'] as const) fn(deg, second, display); };
const expand = ({ doc, id }: { doc: Doc; id: number }) => doc.edit('Expand Label', () => { expandInPlace(doc, id, molfileOf(inPlaceSmiles(doc, doc.atoms.get(id)!)!)); });

describe('a label with two groups on its atom, between two bonds', () => {
  it('Expand Label makes up no R or S', () => {
    for (const label of ['CMe(OH)', 'C(OH)Me', 'CMeEt', 'P(O)Ph', 'SnMePh']) each((deg, second, display) => {
      const one = chain(label, deg, second, display), before = smiles(one.doc);
      expand(one);
      expect(one.doc.atoms.get(one.id)!.label).toBeNull();
      expect([before, smiles(one.doc)], `${label} ${deg} ${second} ${display}`).toEqual([before.replace(/@/g, ''), before]);
      one.doc.undo();
      expect([...one.doc.bonds.values()].some((b) => b.display === display)).toBe(true);
    });
  });
  it('a file has a plain bond for its wedge, and says so', () => {
    for (const label of ['CMe(OH)', 'P(O)Ph']) each((deg, second, display) => {
      const { doc } = chain(label, deg, second, display);
      expect(smiles(doc, true), `${label} ${deg}`).not.toMatch(/@/);
    });
    const { doc } = chain('CMe(OH)'), ex = toMolfile(doc, doc.atoms.keys(), '', { files: true });
    expect(ex.wedgesUnsaid).toBe(1);
    expect(molExportNotes(ex)).toEqual(['a wedge from a label such as CMe(OH), or CHMe with its bonds in a straight line, written as a plain bond (nothing says which side each group is on)']);
    expect(molNoteSentences([ex])).toEqual(['A wedge from a label such as CMe(OH), or CHMe with its bonds in a straight line, was written as a plain bond, since nothing says which side each group is on.']);
    expect(writeMolFile(doc).notes).toEqual(molExportNotes(ex));
  });
  it('Check Structure says that its wedge shows no R or S', () => {
    const says = (label: string, display: BondDisplay = 'wedge') => { const { doc, id } = chain(label, 0, false, display); return atomWarnings(doc, doc.atoms.get(id)!).join(' '); };
    for (const label of ['CMe(OH)', 'P(O)Ph']) { expect(says(label), label).toMatch(/shows no R or S/); expect(says(label, 'solid'), label).toBe(''); }
    // (one group, or two alike, say the same as before)
    for (const label of ['CHMe', 'CMe2', 'SiMe2', 'CHMeCH2', 'CMe2CH2']) expect(says(label), label).toBe('');
  });
  it('a wedge to a label with one group, or two alike, stays as it is drawn', () => {
    for (const label of ['CHMe', 'CMe2']) { const { doc } = chain(label); expect(toMolfile(doc, doc.atoms.keys(), '', { files: true }).wedgesUnsaid, label).toBeUndefined(); }
    expect(smiles(chain('CHMe').doc, true)).toMatch(/@/);
    const two = chain('CMe2');
    expand(two);
    expect([...two.doc.bonds.values()].some((b) => b.display === 'wedge')).toBe(true);
  });
  it('a hydrogen bond to the label changes nothing', () => {
    each((deg, second, display) => {
      const one = chain('CMe(OH)', deg, second, display);
      one.doc.edit('Draw', () => one.doc.addBond(one.id, one.doc.addAtom(0, 40, 8).id, 1, 'hydrogen'));
      expect(atomWarnings(one.doc, one.doc.atoms.get(one.id)!).join(' ')).toMatch(/shows no R or S/);
      expand(one);
      expect(smiles(one.doc), `${deg} ${second} ${display}`).not.toMatch(/@/);
    });
  });
  it('groups written two ways are alike, and keep their wedge', () => {
    for (const label of ['CMe(CH3)', 'CMeCH3', 'CEt(CH2CH3)', 'C(CH(CH3)OH)(CH(OH)CH3)']) {
      const { doc, id } = chain(label);
      expect([toMolfile(doc, doc.atoms.keys(), '', { files: true }).wedgesUnsaid, atomWarnings(doc, doc.atoms.get(id)!).join()], label).toEqual([undefined, '']);
    }
  });
  it('a selection without the wedge has no note of it, nor an and/or group for the plain atom', () => {
    const { doc, id } = chain('CMe(OH)');
    expect(toMolfile(doc, [id], '', { files: true }).wedgesUnsaid).toBeUndefined();
    doc.edit('Flag', () => doc.updateAtom(id, { enhStereo: { type: 'or', group: 1 } }));
    expect(toMolfile(doc, doc.atoms.keys(), '', { files: true }).molblock).not.toMatch(/STEREL/);
  });
  it('on one bond, a wedge from it shows no R or S either', () => {
    for (const label of ['CMe(OH)', 'CHMeEt', 'P(O)MePh']) for (const display of ['wedge', 'hashWedge'] as const) {
      const doc = new Doc();
      const id = doc.edit('Draw', () => {
        const a = doc.addAtom(0, 0, 6, { label }).id, l = doc.addAtom(-17, 10, 6).id;
        doc.addBond(l, doc.addAtom(-34, 0, 8).id); doc.addBond(a, l, 1, display);
        return a;
      });
      expect(smiles(doc, true), label).not.toMatch(/@/);
      const one = RDKit.get_mol(label === 'P(O)MePh' ? '*P(=O)(C)c1ccccc1' : label === 'CHMeEt' ? '*C(C)CC' : '*C(C)O');
      one.set_new_coords(); const text = one.get_molblock(); one.delete();
      doc.edit('Expand Label', () => { expandWithMolblock(doc, id, text); });
      expect([[...doc.atoms.values()].some((a) => a.label === label), [...doc.bonds.values()].some((b) => b.display === display), smiles(doc).includes('@')], label).toEqual([false, false, false]);
    }
    // (two alike, or a flat carbon, say the same as before)
    for (const label of ['CMe2(OH)', 'CO2H', 'NMeEt', 'OMe']) {
      const doc = new Doc(), id = doc.edit('Draw', () => { const a = doc.addAtom(0, 0, 6, { label }).id; doc.addBond(a, doc.addAtom(-17, 10).id, 1, 'wedge'); return a; });
      expect(atomWarnings(doc, doc.atoms.get(id)!).join(' '), label).not.toMatch(/shows no R or S/);
    }
  });
  /** CH3–CHF–label or O–C–label, with a wedge from the label, its only bond. */
  const one = (label: string, more: object = {}): { doc: Doc; id: number } => {
    const doc = new Doc();
    const id = doc.edit('Draw', () => { const a = doc.addAtom(0, 0, 6, { label, ...more }).id, l = doc.addAtom(-17, 10).id; doc.addBond(l, doc.addAtom(-34, 0, 8).id); doc.addBond(a, l, 1, 'wedge'); return a; });
    return { doc, id };
  };
  const flagged = ({ doc, id }: { doc: Doc; id: number }): boolean => /shows no R or S/.test(atomWarnings(doc, doc.atoms.get(id)!).join(' '));
  it('on one bond, a charge kept beside the label counts', () => {
    for (const [label, charge] of [['NMeEt', 1], ['NMeEtPr', 1], ['BMeEt', -1]] as const) {
      const x = one(label, { charge });
      expect([flagged(x), smiles(x.doc).includes('@'), smiles(x.doc, true).includes('@')], label).toEqual([true, false, false]);
    }
    expect(flagged(one('CHMeCO2', { charge: -1 }))).toBe(true);
  });
  it('on one bond, an atom that can have no R or S keeps its wedge', () => {
    for (const [label, more] of [['NO2', {}], ['CMeEt', { radical: 'doublet' }], ['CMeEt', { charge: 1 }], ['NMeEt', { charge: -1 }], ['BMeEt', { charge: 1 }], ['SMe', {}], ['PdMeCl', {}]] as const) expect(flagged(one(label, more)), label).toBe(false);
  });
  it('a metal with two different groups shows no R or S either', () => {
    for (const label of ['PdMeCl', 'TiMeCl', 'ZnMeCl', 'PtClMe']) each((deg, second, display) => {
      const { doc, id } = chain(label, deg, second, display);
      expect([flagged({ doc, id }), smiles(doc).includes('@'), smiles(doc, true).includes('@')], label).toEqual([true, false, false]);
    });
    const two = chain('PdCl2');
    expect([flagged(two), toMolfile(two.doc, two.doc.atoms.keys(), '', { files: true }).wedgesUnsaid]).toEqual([false, undefined]);
  });
  it('groups that differ only in their own stereo are different, and one drawn two ways is not', () => {
    const drawn = (group: string): boolean => { const { doc, id } = chain('CX2'); doc.edit('Group', () => doc.updateAtom(id, { group })); return flagged({ doc, id }); };
    expect([drawn('C([C@H](C)O)[C@@H](C)O'), drawn('C(/C=C/C)/C=C\\C'), drawn('C(c1ccccc1)c1cccnc1'), drawn('C([CH]C)CC')]).toEqual([true, true, true, true]);
    expect([drawn('C([C@H](C)O)[C@H](C)O'), drawn('C([C@H](C)O)[C@@H](O)C'), drawn('C(/C=C/C)/C=C/C'), drawn('C(c1ccccc1)C1=CC=CC=C1'), drawn('C(c1ccccc1C)C1=C(C)C=CC=C1')]).toEqual([false, false, false, false, false]);
  });
  it('a label with a bond at each end has no R or S at the end with two groups, however the drawing is turned', () => {
    for (const label of ['CMe(OH)CH2', 'CH2CMe(OH)', 'CMe(OH)CMe2']) {
      let marked = 0;
      each((deg, second, display) => {
        const x = chain(label, deg, second, display), warns = flagged(x);
        marked += warns ? 1 : 0;
        expect([smiles(x.doc).includes('@'), smiles(x.doc, true).includes('@')], `${label} ${deg} ${second} ${display}`).toEqual([false, false]);
        expect(toMolfile(x.doc, x.doc.atoms.keys(), '', { files: true }).wedgesUnsaid ?? 0).toBe(warns ? 1 : 0);
        x.doc.edit('Expand Label', () => { expect(expandBetween(x.doc, x.id).length).toBeGreaterThan(1); });
        expect([smiles(x.doc).includes('@'), [...x.doc.bonds.values()].some((b) => b.display !== 'solid')]).toEqual([false, !warns]);
      });
      // (half of them: the wedge at the end with two groups, not at the other)
      expect(marked, label).toBe(10);
    }
  });
  it('an and/or mark on its first atom stays where a wedge stays there, in a file and after Expand Label', () => {
    // (the first atom, CHMe, meets the bond on the left)
    for (const [label, first, stays] of [['CHMeCMe(OH)', true, true], ['CHMeCMe(OH)', false, false], ['CH2CMe(OH)', false, false], ['CMe(OH)CHMe', true, false]] as const) {
      const x = chain(label, 0, !first), other = [...x.doc.bonds.values()].find((b) => b.a1 === x.id && b.display === 'solid')!;
      x.doc.edit('Flag', () => { x.doc.updateAtom(x.id, { enhStereo: { type: 'or', group: 1 } }); if (label.startsWith('CHMe') && first) x.doc.updateBond(other.id, { display: 'wedge' }); });
      expect(/STEREL/.test(toMolfile(x.doc, x.doc.atoms.keys(), '', { files: true }).molblock), `${label} ${first}`).toBe(stays);
      x.doc.edit('Expand Label', () => { expandBetween(x.doc, x.id); });
      expect([...x.doc.atoms.values()].some((a) => a.enhStereo), `${label} ${first}`).toBe(stays);
    }
  });
  it('an and/or mark goes with its own atom whichever side of the drawing moves when the label is drawn out', () => {
    for (const long of [false, true]) for (const [label, at] of [['CHMeCMe(OH)', 'first'], ['CHMeCH2', 'first'], ['CH2CHMe', 'second']] as const) {
      const doc = new Doc(), L = doc.style.bondLength;
      const { id, near } = doc.edit('Draw', () => {
        const x = doc.addAtom(0, 0, 6, { label }).id, l = doc.addAtom(-L, 0, 9).id;
        const r = doc.addAtom(L, 0, 17).id;
        doc.addBond(x, l, 1, at === 'first' ? 'wedge' : 'solid'); doc.addBond(x, r, 1, at === 'second' || label.includes('OH') ? 'wedge' : 'solid');
        const near = at === 'first' ? l : r;
        // (a chain on one end or the other, so that the other end is the side that moves)
        let from = long ? l : r;
        for (let k = 1; k < 5; k++) { const next = doc.addAtom((long ? -1 : 1) * L * (k + 1), 0, 8).id; doc.addBond(from, next); from = next; }
        doc.updateAtom(x, { enhStereo: { type: 'or', group: 1 } });
        return { id: x, near };
      });
      doc.edit('Expand Label', () => { expandBetween(doc, id); });
      const marked = [...doc.atoms.values()].filter((a) => a.enhStereo);
      expect(marked.length, `${label} ${long}`).toBe(1);
      expect(doc.bondBetween(marked[0].id, near)?.display, `${label} ${long}`).toMatch(/wedge|hash/);
    }
  });
  it('a lone pair given to its boron or metal is one of its four groups', () => {
    const wedges = (label: string, given: number, sigma = 1, endAttach?: number, group?: string): number => {
      const doc = new Doc(), L = doc.style.bondLength;
      const id = doc.edit('Draw', () => {
        const x = doc.addAtom(0, 0, 6, { label, ...(group ? { group } : {}) }).id;
        doc.addBond(x, doc.addAtom(-L, 0, 9).id, 1, 'wedge');
        if (sigma === 2) doc.addBond(x, doc.addAtom(L, 0, 17).id);
        for (let k = 0; k < given; k++) doc.addBond(doc.addAtom((k - 0.5) * L, L, 7).id, x, 1, 'dative', endAttach === undefined ? {} : { endAttach });
        return x;
      });
      return Number(flagged({ doc, id }));
    };
    expect([wedges('BMeEt', 1), wedges('AlMeEt', 1), wedges('PdMeCl', 1)]).toEqual([1, 1, 1]);
    // (drawn to a letter of the first atom, or to a contracted group's label, it is that atom's too)
    expect([wedges('AlMeEt', 1, 1, 1), wedges('PdMeCl', 1, 1, 1), wedges('BX2', 1, 1, 1, 'B(C)CC')]).toEqual([1, 1, 1]);
    // (a hydride is one of the bonds round a metal)
    expect([wedges('PdHMeCl', 1), wedges('RhH2MeCl', 1), wedges('PdHMeCl', 0), wedges('PdMeCl', 1)]).toEqual([0, 0, 1, 1]);
    // (one to a later atom is that atom's: the B of PdMe(CH2BMe2), which leaves Pd with three bonds)
    expect([wedges('PdMe(CH2BMe2)', 1, 1, 8), wedges('PdMe(CH2BMe2)', 1)]).toEqual([0, 1]);
    // (tin with a lone pair more than its four bonds is drawn in space: two alike on it, or a double bond, or none alike)
    expect([wedges('SnMe2Cl', 1), wedges('Sn(=O)Me', 1), wedges('SnMeEtPh', 1), wedges('SnMeEtPh', 0)]).toEqual([0, 0, 0, 1]);
    // (three bonds are flat; two alike are no stereocenter; five round a metal are drawn in space)
    expect([wedges('BMeEt', 0), wedges('BMe2', 1), wedges('PdMeCl', 1, 2), wedges('PdMeCl', 2)]).toEqual([0, 0, 0, 0]);
  });
  it('an acid\'s two oxygens, alike in the anion, make no R or S', () => {
    for (const label of ['P(O)(O)', 'PO2', 'P(O)(OH)', 'SO2'] as const) {
      const x = label === 'SO2' ? one(label, { charge: -1 }) : chain(label);
      if (label !== 'SO2') x.doc.edit('Charge', () => x.doc.updateAtom(x.id, { charge: -1 }));
      expect([smiles(x.doc).includes('@'), smiles(x.doc, true).includes('@')], label).toEqual([false, false]);
    }
  });
  it('a group of any size from a file is compared in little time', () => {
    const big = (n: number): string => `C(${'C'.repeat(n)})${'C'.repeat(n - 1)}O`;
    const { doc, id } = chain('CX2');
    for (const n of [200, 900]) {
      doc.edit('Group', () => doc.updateAtom(id, { group: big(n) }));
      flagged({ doc, id });
      const t = performance.now();
      expect(flagged({ doc, id }), String(n)).toBe(true);
      expect(performance.now() - t, String(n)).toBeLessThan(1000);
    }
  });
  it('a written hydrogen is no group, a deuterium is, and marks on an alkene with two alike ends say nothing', () => {
    const drawn = (group: string): boolean => { const { doc, id } = chain('CX2'); doc.edit('Group', () => doc.updateAtom(id, { group })); return flagged({ doc, id }); };
    expect([drawn('C([H])C'), drawn('C([2H])C'), drawn('C(/C=C(C)/C)/C=C(C)\\C')]).toEqual([false, true, false]);
  });
  it('on one bond, an N that gives its pair to a metal or boron has four groups', () => {
    const x = one('NMeEt');
    expect(flagged(x)).toBe(false);
    x.doc.edit('Draw', () => x.doc.addBond(x.id, x.doc.addAtom(17, 10, 5).id, 1, 'dative'));
    expect(flagged(x)).toBe(true);
  });
  it('Expand Label takes an and/or mark off with the wedge, and one undo brings both back', () => {
    const x = chain('CMe(OH)');
    x.doc.edit('Flag', () => x.doc.updateAtom(x.id, { enhStereo: { type: 'or', group: 1 } }));
    expand(x);
    expect(x.doc.atoms.get(x.id)!.enhStereo).toBeUndefined();
    expect(toMolfile(x.doc, x.doc.atoms.keys(), '', { files: true }).molblock).not.toMatch(/STEREL/);
    x.doc.undo();
    expect([x.doc.atoms.get(x.id)!.enhStereo, [...x.doc.bonds.values()].some((b) => b.display === 'wedge')]).toEqual([{ type: 'or', group: 1 }, true]);
  });
  it('a wedge drawn to a later atom of the label is that atom\'s', () => {
    const { doc, id } = chain('CMe2OCH2'), bid = [...doc.bonds.values()].find((b) => b.display === 'wedge')!.id;
    doc.edit('Attach', () => doc.updateBond(bid, { beginAttach: 'CMe2OCH2'.lastIndexOf('C') }));
    expect(flagged({ doc, id })).toBe(false);
  });
});
