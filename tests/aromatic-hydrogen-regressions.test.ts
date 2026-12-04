// @vitest-environment jsdom

import { expect, it } from 'vitest';
import { Doc, PARTIAL } from '../src/model';
import { aromaticBondInRing, kekulize } from '../src/chem/aromatic';
import { implicitHydrogens } from '../src/chem/elements';
import { toMolfile } from '../src/chem/molfile';
import { readMol } from '../src/chem/axial';
import { Editor } from '../src/editor/editor';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { pictureMeasure, Renderer, withMeasure } from '../src/render/renderer';

function aromaticRing(elements: number[], circle = false) {
  const doc = new Doc();
  return doc.edit('Draw Ring', () => {
    const ids = elements.map((z, i) => {
      const angle = 2 * Math.PI * i / elements.length;
      return doc.addAtom(30 * Math.cos(angle), 30 * Math.sin(angle), z).id;
    });
    const bonds = ids.map((id, i) => doc.addBond(id, ids[(i + 1) % ids.length], 1.5, 'solid', { circle }).id);
    return { doc, ids, bonds };
  });
}

function renderer(): Renderer {
  const canvas = document.createElement('canvas');
  canvas.getContext = () => null;
  return new Renderer(canvas, canvas);
}

// 1,4-Dihydropyridine has NH at N1 and a saturated C4 (IUPAC Blue Book, 2013, hydrogenation
// prefixes). The dimethyl drawing substitutes methyl for each C4 H, keeping carbon tetravalent.
it('keeps double bonds off a carbon labeled CH2 or CMe2', () => {
  for (const label of ['CH2', 'CMe2']) {
    const { doc, ids, bonds } = aromaticRing([7, 6, 6, 6, 6, 6], true);
    doc.edit('Label', () => doc.updateAtom(ids[3], { label }));
    expect(doc.hasRingNH(ids[0]), label).toBe(true);
    const exported = toMolfile(doc, ids);
    const c = exported.map.indexOf(ids[3]);
    expect(readMol(exported.molblock)!.nbrs[c].filter((b) => exported.map[b.to] >= 0).map((b) => b.order)).toEqual([1, 1]);
    expect(doc.edit('Kekulize', () => kekulize(doc, [])), label).toBe(1);
    expect([bonds[2], bonds[3]].map((id) => doc.bonds.get(id)!.order), label).toEqual([1, 1]);
  }
});

// NIST Chemistry WebBook, 1H-pyrrole (C4H5N). The extra bonds are drawing annotations.
it('keeps pyrrole NH with hydrogen, ionic, and partial bonds', () => {
  for (const [order, display] of [[1, 'hydrogen'], [1, 'ionic'], [PARTIAL, 'solid']] as const) {
    const { doc, ids } = aromaticRing([7, 6, 6, 6, 6]);
    doc.edit('Draw Bond', () => {
      const other = doc.addAtom(60, 0, 8).id;
      doc.addBond(ids[0], other, order, display);
    });
    expect(doc.hasRingNH(ids[0]), display).toBe(true);
    expect(implicitHydrogens(7, doc.valenceSum(ids[0]), 0), display).toBe(1);
  }
});

// Imidazole has one NH (NIST Chemistry WebBook, 1H-imidazole, C3H4N2).
it('preserves NH typed on a ring nitrogen through edits and CDXML', () => {
  const { doc, ids } = aromaticRing([6, 6, 7, 6, 6], true);
  const editor = new Editor(doc, renderer(), document.createElement('div'));
  editor.paused = true;
  expect(doc.hasRingNH(ids[2])).toBe(true);
  doc.edit('Label', () => editor.applyLabel(ids[2], 'NH'));
  expect(doc.atoms.get(ids[2])!.label).toBe('NH');
  const reopened = readCdxml(writeCdxml(doc)).doc;
  expect([...reopened.atoms.values()].find((a) => a.z === 7)?.label).toBe('NH');
  doc.edit('Change Element', () => editor.applyLabel(ids[0], 'N'));
  expect(doc.hasRingNH(ids[0])).toBe(false);
  expect(doc.edit('Kekulize', () => kekulize(doc, []))).toBe(1);
  expect(doc.atoms.get(ids[2])!.label).toBe('NH');
});

// A synthetic larger cycle uses the same alternating-bond constraint as 1H-pyrrole
// (OpenStax Organic Chemistry, Aromatic Heterocycles). The distant cut tests the cache.
it('redraws a cached NH after a distant ring bond is removed and undone', () => {
  const { doc, ids, bonds } = aromaticRing([7, ...Array<number>(12).fill(6)]);
  const r = renderer();
  const hasH = () => withMeasure(pictureMeasure, () =>
    r.atomInfo(doc, doc.atoms.get(ids[0])!).layout?.runs.some((run) => run.text === 'H') ?? false);
  r.invalidate(doc);
  expect(hasH()).toBe(true);
  doc.edit('Delete Bond', () => doc.removeBond(bonds[6]));
  r.invalidate(doc);
  expect(doc.hasRingNH(ids[0])).toBe(false);
  expect(hasH()).toBe(false);
  doc.undo();
  r.invalidate(doc);
  expect(hasH()).toBe(true);
});

// 2-Methylpyridine has no N–H (NIST Chemistry WebBook, 2-picoline, C6H7N).
it('treats a pendant aromatic bond as single when inferring ring NH and exporting', () => {
  const { doc, ids } = aromaticRing([7, 6, 6, 6, 6, 6]);
  const pendant = doc.edit('Draw Bond', () => {
    const id = doc.addAtom(60, 30).id;
    doc.addBond(ids[1], id, 1.5);
    return id;
  });
  expect(implicitHydrogens(7, doc.valenceSum(ids[0]), 0)).toBe(0);
  const exported = toMolfile(doc, doc.atoms.keys());
  const ringC = exported.map.indexOf(ids[1]);
  const end = exported.map.indexOf(pendant);
  expect(readMol(exported.molblock)!.nbrs[end].map((b) => [b.to, b.order])).toEqual([[ringC, 1]]);
});

// Pyrazinium (protonated pyrazine, C4H5N2+): the NH+ nitrogen keeps a ring double bond, as in
// pyridinium, and the other N has no H (IUPAC Gold Book, "onium compounds"; pyrazine C4H4N2,
// NIST Chemistry WebBook).
it('keeps a typed NH on a ring cation in the alternating bonds', () => {
  const { doc, ids } = aromaticRing([7, 6, 6, 7, 6, 6], true);
  const editor = new Editor(doc, renderer(), document.createElement('div'));
  editor.paused = true;
  doc.edit('Charge', () => doc.updateAtom(ids[0], { charge: 1 }));
  doc.edit('Label', () => editor.applyLabel(ids[0], 'NH'));
  expect(doc.hasRingNH(ids[3])).toBe(false);
  expect(doc.edit('Kekulize', () => kekulize(doc, []))).toBe(1);
  const orders = (id: number) => (doc.adj.get(id) ?? []).map((bid) => doc.bonds.get(bid)!.order).sort();
  expect(orders(ids[0])).toEqual([1, 2]);
  expect(orders(ids[3])).toEqual([1, 2]);
});

// Pyrazinium again (IUPAC Gold Book, "onium compounds"; pyrazine C4H4N2, NIST Chemistry WebBook),
// with the charge typed in the label ("NH+", "NMe+") rather than set on the atom: still the other N
// has no H, and the cation keeps its ring double bond.
it('keeps a ring cation whose charge is typed in its label in the alternating bonds', () => {
  for (const label of ['NH+', 'NMe+']) {
    const { doc, ids } = aromaticRing([7, 6, 6, 7, 6, 6], true);
    doc.edit('Label', () => doc.updateAtom(ids[0], { label }));
    expect(doc.atoms.get(ids[0])!.charge, label).toBe(0);
    expect(doc.hasRingNH(ids[3]), label).toBe(false);
    expect(implicitHydrogens(7, doc.valenceSum(ids[3]), 0), label).toBe(0);
  }
});

// Pyrrole C4H5N has its H on N (NIST Chemistry WebBook). Asking whether a ring N has its H after
// a change looks at that ring's own atoms, not at every atom of a large drawing.
it('asks about a ring NH after a change without walking the whole drawing', () => {
  const doc = new Doc();
  const nitrogens = doc.edit('Draw', () => Array.from({ length: 400 }, (_, r) => {
    const ids = [7, 6, 6, 6, 6].map((z, i) => doc.addAtom(200 * r + 30 * Math.cos(2 * Math.PI * i / 5), 30 * Math.sin(2 * Math.PI * i / 5), z).id);
    ids.forEach((id, i) => doc.addBond(id, ids[(i + 1) % 5], 1.5));
    return ids[0];
  }));
  expect(doc.hasRingNH(nitrogens[0])).toBe(true);
  const get = doc.adj.get.bind(doc.adj);
  let looks = 0;
  doc.adj.get = (id: number) => { looks++; return get(id); };
  for (let r = 0; r < 10; r++) {
    doc.edit('Move', () => doc.updateAtom(nitrogens[399], { x: 200 * 399 + 30 + r }));
    expect(doc.hasRingNH(nitrogens[r])).toBe(true);
  }
  // (ten questions about five-atom rings, in a drawing of 2000 atoms: fewer looks in all than
  // one pass over the drawing would take)
  expect(looks).toBeLessThan(doc.atoms.size);
});

// Pyrrole's ring bonds are in a ring (NIST Chemistry WebBook, pyrrole C4H5N). What was worked out
// during a step that was given up, with the change counter put back (Doc.restoreVersion), is not
// kept for a later version with the same number.
it('forgets ring bonds worked out in a step that was given up', () => {
  const { doc, ids, bonds } = aromaticRing([7, 6, 6, 6, 6]);
  const other = doc.edit('Draw', () => doc.addAtom(200, 0).id);
  const version = doc.version;
  doc.begin('Save');
  doc.updateBond(bonds[0], { order: 1 });
  const during = doc.version;
  expect(aromaticBondInRing(doc, bonds[2])).toBe(false);
  doc.abandon();
  doc.restoreVersion(version);
  for (let x = 201; doc.version < during; x++) doc.edit('Move', () => doc.updateAtom(other, { x }));
  expect(doc.version).toBe(during);
  expect(aromaticBondInRing(doc, bonds[2])).toBe(true);
  expect(doc.hasRingNH(ids[0])).toBe(true);
});
