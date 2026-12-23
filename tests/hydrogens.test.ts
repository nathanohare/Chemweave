// Showing and hiding hydrogens: CH3 at chain ends, H atoms drawn or hidden.

import { createRequire } from 'node:module';
import { beforeAll, describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { addExplicitHydrogens, chainEnds, methylState, removableHydrogens, setMethylStyle, toggleChainEndLabels, toggleExplicitHydrogens, writeTerminalMethyls } from '../src/chem/hydrogens';
import { labelSpec } from '../src/chem/labels';
import { toMolfile } from '../src/chem/molfile';
import { angleOf, sub } from '../src/geom';

const L = new Doc().style.bondLength;

/** Ethanol drawn as C–C–O. */
function ethanol() {
  const doc = new Doc();
  const [c1, c2, o] = doc.edit('e', () => {
    const c1 = doc.addAtom(0, 0), c2 = doc.addAtom(12, -7), o = doc.addAtom(24, 0, 8);
    doc.addBond(c1.id, c2.id, 1); doc.addBond(c2.id, o.id, 1);
    return [c1.id, c2.id, o.id];
  });
  return { doc, c1, c2, o };
}

describe('CH3 at chain ends', () => {
  it('writes out the end carbon and takes it off again', () => {
    const { doc, c1 } = ethanol();
    expect(chainEnds(doc, [])).toEqual([c1]);
    const r = doc.edit('s', () => toggleChainEndLabels(doc, []));
    expect(r).toEqual({ count: 1, shown: true });
    const a = doc.atoms.get(c1)!;
    const spec = labelSpec(a.z, a.label, a.charge, a.isotope, doc.valenceSum(c1), doc.degree(c1), true, !!a.showCarbon)!;
    expect(spec.tokens[0].text).toBe('C');
    expect(spec.hCount).toBe(3);
    expect(doc.edit('h', () => toggleChainEndLabels(doc, [])).shown).toBe(false);
    expect(doc.atoms.get(c1)!.showCarbon).toBeUndefined();
  });
});

describe('H atoms', () => {
  it('draws an atom\'s hydrogens as atoms and hides them again', () => {
    const { doc, c2, o } = ethanol();
    expect(doc.edit('a', () => addExplicitHydrogens(doc, [c2, o]))).toBe(3);
    expect(doc.atoms.size).toBe(6);
    // the O–H stays (on a heteroatom); the two on carbon go
    expect(removableHydrogens(doc, [])).toHaveLength(2);
    expect(doc.edit('r', () => toggleExplicitHydrogens(doc, []))).toEqual({ removed: 2, added: 0 });
    expect(doc.atoms.size).toBe(4);
  });

  it('keeps an H on a wedge, which shows the stereochemistry', () => {
    const { doc, c2 } = ethanol();
    doc.edit('w', () => { const h = doc.addAtom(12, -19, 1); doc.addBond(c2, h.id, 1, 'wedge'); });
    expect(removableHydrogens(doc, [])).toEqual([]);
  });
});

describe('Terminal methyls as CH3 or Me', () => {
  it('writes methyl ends as Me, and other chain ends with C and H', () => {
    const { doc, c1, o } = ethanol();
    // ethanol's O end is not carbon, so only C1 is a chain end
    expect(doc.edit('s', () => toggleChainEndLabels(doc, [], 'Me'))).toEqual({ count: 1, shown: true });
    expect(doc.atoms.get(c1)!.label).toBe('Me');
    expect(methylState(doc, [])).toBe('Me');
    expect(doc.atoms.get(o)!.label).toBeNull();
    // hiding takes Me off too
    expect(doc.edit('h', () => toggleChainEndLabels(doc, [], 'Me')).shown).toBe(false);
    expect(doc.atoms.get(c1)!.label).toBeNull();
    expect(doc.atoms.get(c1)!.z).toBe(6);
    expect(methylState(doc, [])).toBe('hidden');
  });

  it('switches shown ends between CH3 and Me and leaves hidden ones alone', () => {
    const { doc, c1 } = ethanol();
    doc.edit('s', () => toggleChainEndLabels(doc, [], 'CH3'));
    expect(doc.edit('m', () => setMethylStyle(doc, [], 'Me'))).toBe(1);
    expect(doc.atoms.get(c1)!.label).toBe('Me');
    expect(doc.atoms.get(c1)!.showCarbon).toBeUndefined();
    expect(doc.edit('c', () => setMethylStyle(doc, [], 'CH3'))).toBe(1);
    expect(doc.atoms.get(c1)!.label).toBeNull();
    expect(doc.atoms.get(c1)!.showCarbon).toBe(true);
    doc.edit('h', () => writeTerminalMethyls(doc, [], 'hidden'));
    expect(doc.edit('m', () => setMethylStyle(doc, [], 'Me'))).toBe(0);
    expect(doc.atoms.get(c1)!.label).toBeNull();
  });

  it('keeps a CH2 end written with C and H in the Me style', () => {
    const doc = new Doc();
    let c2 = 0;
    doc.edit('d', () => {
      const a = doc.addAtom(0, 0);
      c2 = doc.addAtom(12, 0).id;
      doc.addBond(a.id, c2, 2);
    });
    doc.edit('s', () => writeTerminalMethyls(doc, [], 'Me'));
    // ethylene's ends are CH2, not methyls
    expect(doc.atoms.get(c2)!.label).toBeNull();
    expect(doc.atoms.get(c2)!.showCarbon).toBe(true);
    expect(methylState(doc, [])).toBe('CH3');
  });
});

describe('H atoms with an atom-map number (outside review of #920)', () => {
  it('stay when the hydrogens are hidden: the map pairs them with an atom across a reaction', () => {
    const { doc, c2 } = ethanol();
    doc.edit('a', () => addExplicitHydrogens(doc, [c2]));
    const hs = doc.neighbors(c2).filter((n) => n.z === 1).map((n) => n.id);
    expect(hs).toHaveLength(2);
    doc.edit('m', () => { doc.atoms.get(hs[0])!.mapNo = 7; });
    expect(removableHydrogens(doc, [])).toEqual([hs[1]]);
    doc.edit('t', () => toggleExplicitHydrogens(doc, []));
    expect(doc.atoms.get(hs[0])?.mapNo).toBe(7);
  });
});

describe('a stereocentre\'s hydrogen', () => {
  let RDKit: any;
  beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);
  const smiles = (doc: Doc): string => { const m = RDKit.get_mol(toMolfile(doc, doc.atoms.keys()).molblock), n = RDKit.get_mol(m.get_smiles()); try { return n.get_smiles(); } finally { m.delete(); n.delete(); } };
  // (no source needed: the same drawing before and after, read by RDKit)
  it.each([[90, 210, 330], [150, 30, 270], [90, 210, 0], [180, 0, 90], [120, 240, 0], [200, 340, 90], [90, 170, 10], [90, 150, 30], [90, 200, 0]])('keeps its configuration once shown, bonds at %s, %s and %s°', (...at) => {
    const wrong: unknown[] = [];
    for (const look of ['wedge', 'hashWedge', 'hollowWedge'] as const) for (let w = 0; w < 3; w++) for (const second of ['none', 'same', 'other'] as const) {
      const doc = new Doc();
      let c = 0;
      doc.edit('x', () => {
        c = doc.addAtom(100, 100, 6).id;
        at.forEach((t, i) => { const r = (t * Math.PI) / 180, o = doc.addAtom(100 + L * Math.cos(r), 100 + L * Math.sin(r), [8, 7, 6][i]); doc.addBond(c, o.id, 1, i === w ? look : second === 'none' || i !== (w + 1) % 3 ? 'solid' : (look === 'hashWedge') === (second === 'same') ? 'hashWedge' : 'wedge'); });
      });
      const was = smiles(doc);
      doc.edit('h', () => { addExplicitHydrogens(doc, [c]); });
      // (two wedges that don't settle it without the hydrogen may with it)
      if (was.includes('@') && smiles(doc) !== was) wrong.push([look, w, second, was, smiles(doc), Math.round(angleOf(sub([...doc.atoms.values()].find((x) => x.z === 1)!, doc.atoms.get(c)!)) * 180 / Math.PI)]);
    }
    expect(wrong).toEqual([]);
  });
});
