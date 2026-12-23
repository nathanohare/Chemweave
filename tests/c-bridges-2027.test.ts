// @vitest-environment jsdom
//
// Flatten on a chair that is rotated on the page, and a label between two atoms whose oxygens are typed first
// (coordinators #2027).

import { describe, it, expect, beforeAll } from 'vitest';
import { createRequire } from 'node:module';
import { Doc } from '../src/model';
import { Editor } from '../src/editor/editor';
import { Renderer } from '../src/render/renderer';
import { rotation, snapshot, transform } from '../src/editor/arrange';
import { plainMeasure } from '../src/chem/reaction';
import { toMolfile } from '../src/chem/molfile';
import { atomWarnings } from '../src/chem/warnings';
import { linkRead } from '../src/chem/labels';
import { pairCount } from '../src/chem/lone-pairs';
import { groupStereoLoss } from '../src/chem/group-smiles';
import { structureKey } from '../src/design/newman';
import { addMolfile, molfileToSave } from '../src/io/chem-formats';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { templateById, placeTemplate, freePlacement } from '../src/chem/templates';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);
const canonical = (text: string): string => { const m = RDKit.get_mol(text); try { return m.get_smiles(); } finally { m.delete(); } };
const smilesOf = (doc: Doc): string => canonical(toMolfile(doc, doc.atoms.keys()).molblock);

const noop = () => undefined;
const ctx: unknown = new Proxy({}, {
  get: (_t, k) => (k === 'measureText' ? (s: string) => ({ width: s.length * 5, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 })
    : k === 'getTransform' ? () => new DOMMatrix()
    : k === 'createLinearGradient' || k === 'createPattern' || k === 'createRadialGradient' ? () => ({ addColorStop: noop })
    : noop),
  set: () => true,
});
(HTMLCanvasElement.prototype as unknown as { getContext: () => unknown }).getContext = () => ctx;
window.requestAnimationFrame = () => 0;

const all = (doc: Doc) => ({ atoms: new Set(doc.atoms.keys()), bonds: new Set(doc.bonds.keys()), captions: new Set<number>(), arrows: new Set<number>(), shapes: new Set<number>() });
/** A chair of the template library with its depths, rotated on the page, picked in an editor. */
function chairAt(id: string, deg: number): { doc: Doc; ed: Editor; said: string[] } {
  const doc = new Doc();
  doc.bulk(() => { placeTemplate(doc, templateById(id)!, freePlacement({ x: 200, y: 200 }, doc.style.bondLength)); });
  const snap = snapshot(doc, all(doc), plainMeasure(doc));
  doc.edit('Rotate', () => transform(doc, snap, rotation({ x: 200, y: 200 }, (deg * Math.PI) / 180), false));
  const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
  host.append(scene, overlay);
  document.body.append(host);
  const ed = new Editor(doc, new Renderer(scene, overlay), host), said: string[] = [];
  ed.onNotice = (text) => { said.push(text); };
  ed.sel = all(doc) as typeof ed.sel;
  return { doc, ed, said };
}
const deep = (doc: Doc) => [...doc.atoms.values()].some((a) => a.depth !== undefined || a.xyz);
// β-D-glucopyranose, PubChem CID 64689
const BETA_GLUCOSE = 'C([C@@H]1[C@H]([C@@H]([C@H]([C@@H](O1)O)O)O)O)O';

describe('Flatten on a chair rotated on the page', () => {
  it('never makes another molecule of it', () => {
    const got: string[] = [];
    for (const id of ['b-glc-chair', 'a-glc-chair', 'b-gal-chair', 'b-man-chair']) for (let deg = 0; deg < 360; deg += 15) {
      const { doc, ed } = chairAt(id, deg), was = smilesOf(doc);
      expect(deep(doc)).toBe(true);
      ed.flattenSelection();
      if (smilesOf(doc) !== was) got.push(`${id} ${deg}`);
    }
    expect(got).toEqual([]);
  });

  it('keeps the depth of one upside down and says so, and flattens it when it is chosen again', () => {
    const { doc, ed, said } = chairAt('b-glc-chair', 180);
    expect(smilesOf(doc)).toBe(canonical(BETA_GLUCOSE));
    const steps = doc.undoStack.length;
    ed.flattenSelection();
    expect(deep(doc)).toBe(true);
    expect(doc.undoStack.length).toBe(steps);
    expect(said).toEqual([expect.stringMatching(/^A chair kept its depth.*choose Flatten again/)]);
    ed.flattenSelection();
    expect(deep(doc)).toBe(false);
    expect(said[1]).toMatch(/mirror image/);
    doc.undo();
    expect(smilesOf(doc)).toBe(canonical(BETA_GLUCOSE));
  });

  it('asks again after the drawing changed, and flattens an upright one at once', () => {
    const { doc, ed, said } = chairAt('b-glc-chair', 180);
    ed.flattenSelection();
    doc.edit('Atom', () => doc.addAtom(500, 500, 8));
    ed.flattenSelection();
    expect(deep(doc)).toBe(true);
    expect(said).toHaveLength(2);
    const up = chairAt('b-glc-chair', 0);
    up.ed.flattenSelection();
    expect(deep(up.doc)).toBe(false);
    expect(up.said).toEqual([]);
  });
});

/** Two atoms with a label between them, the first above it and the second below where `lean` is given (how far to the right the first is). */
function joined(label: string, x: number, y: number, z = 6, lean?: number): { doc: Doc; id: number } {
  const doc = new Doc();
  let id = 0;
  doc.bulk(() => {
    const [p, q] = lean === undefined ? [[0, 0], [40, 0]] : [[20 + lean, -20], [20, 20]];
    const a = doc.addAtom(p[0], p[1], x), l = doc.addAtom(20, 0, z, { label }), b = doc.addAtom(q[0], q[1], y);
    id = l.id; doc.addBond(a.id, l.id); doc.addBond(l.id, b.id);
  });
  return { doc, id };
}
const between = (label: string, x: number, y: number): string[] => { const { doc, id } = joined(label, x, y); return atomWarnings(doc, doc.atoms.get(id)!); };

describe('a label between two atoms with its oxygens typed first', () => {
  it('says how to type it, between two metals too', () => {
    for (const [label, better] of [['O2SCH2', 'SO2CH2'], ['O2SNH', 'SO2NH'], ['O2SO', 'SO2O'], ['(O)CCH2', 'COCH2']]) for (const [x, y] of [[78, 46], [78, 6], [6, 6]]) {
      expect([label, x, y, between(label, x, y)]).toEqual([label, x, y, [expect.stringContaining(`Type ${better} for`)]]);
      expect([better, between(better, x, y)]).toEqual([better, []]);
    }
    // (a bridging sulfinate or carboxylate is on its O, as typed)
    for (const label of ['O2SMe', 'O2SPh', 'O2CMe']) expect([label, between(label, 78, 46)]).toEqual([label, []]);
  });
});

describe('a label between two atoms typed as it is shown on the left of a structure', () => {
  // (read by the rules of the names: –NH–C(=O)– is an amide's, –O–C(=O)– an ester's; IUPAC Blue Book 2013, P-66.1 and P-65.6.3)
  it('is the group it shows, each bond at its own end, in saved files too', () => {
    for (const [label, smi] of [['HNOC', 'CNC(=O)F'], ['NHOC', 'CNC(=O)F'], ['OOC', 'COC(=O)F'], ['OH2C', 'COCF'], ['H2COC', 'CCC(=O)F'], ['NHO2S', 'CNS(=O)(=O)F']]) {
      const { doc, id } = joined(label, 6, 9);
      expect([label, smilesOf(doc), atomWarnings(doc, doc.atoms.get(id)!)]).toEqual([label, canonical(smi), []]);
      expect([label, smilesOf(readCdxml(writeCdxml(doc)).doc)]).toEqual([label, canonical(smi)]);
      const again = new Doc();
      again.bulk(() => addMolfile(again, molfileToSave(doc, [...doc.atoms.keys()], '', {}).molblock, 0, 0));
      expect([label, smilesOf(again)]).toEqual([label, canonical(smi)]);
    }
    // (groups with one place for a bond, and whole ones)
    for (const label of ['HOOC', 'HOC', 'H3COC', 'EtOC', 'H2C', 'NH2C', 'HOH2C']) expect([label, linkRead(label)]).toEqual([label, null]);
  });
});

describe('SeCH2 between two atoms', () => {
  it('has a bond at each end', () => {
    for (const [label, smi] of [['SeCH2', 'C[Se]CF'], ['CH2Se', 'CC[Se]F'], ['SeCH2CH2Se', 'C[Se]CC[Se]F']]) expect([label, smilesOf(joined(label, 6, 9).doc)]).toEqual([label, canonical(smi)]);
  });
});

describe('CONH with one neighbor above it and one below', () => {
  it('reads the same when one is moved a little to the side', () => {
    const got = [-1, 0, 1].map((lean) => smilesOf(joined('CONH', 6, 9, 6, lean).doc));
    expect(new Set(got)).toEqual(new Set([canonical('CC(=O)NF')]));
  });
});

describe('the lone pairs of a label between two atoms', () => {
  it('are those of an atom with one of the two bonds', () => {
    // (an ether's O has two lone pairs, an amine's N one, no source needed: from their valence electrons)
    for (const [label, z, n] of [['OCH2', 8, 2], ['OCH2CH2', 8, 2], ['NHCO', 7, 1], ['SCH2', 16, 2], ['CONH', 6, 0]] as const) {
      const { doc, id } = joined(label, 6, 6, z);
      expect([label, pairCount(doc, id)]).toEqual([label, n]);
    }
  });
});

describe('a Haworth ring', () => {
  const sugar = () => { const doc = new Doc(); doc.bulk(() => { placeTemplate(doc, templateById('b-glc')!, freePlacement({ x: 200, y: 200 }, doc.style.bondLength)); }); return doc; };
  it('with a group moved to its other side is another structure for a Newman projection', () => {
    const doc = sugar(), was = structureKey(doc, doc.atoms.keys()), read = smilesOf(doc);
    // (the O of a hydroxy on a ring carbon: on a carbon with three neighbors)
    const next = (id: number) => (doc.adj.get(id) ?? []).map((bid) => { const x = doc.bonds.get(bid)!; return x.a1 === id ? x.a2 : x.a1; });
    const oh = [...doc.atoms.values()].find((a) => next(a.id).length === 1 && doc.degree(next(a.id)[0]) === 3)!;
    const b = doc.bonds.get(doc.adj.get(oh.id)![0])!, on = doc.atoms.get(b.a1 === oh.id ? b.a2 : b.a1)!;
    doc.edit('Move', () => doc.updateAtom(oh.id, { y: 2 * on.y - oh.y }));
    expect(smilesOf(doc)).not.toBe(read);
    expect(structureKey(doc, doc.atoms.keys())).not.toBe(was);
    doc.edit('Move', () => doc.moveAtoms([...doc.atoms.keys()], 30, 10));
    const moved = structureKey(doc, doc.atoms.keys());
    doc.undo();
    expect(structureKey(doc, doc.atoms.keys())).toBe(moved);
  });
  it('is named as one when Contract Label leaves it drawn', () => {
    const doc = sugar();
    expect(groupStereoLoss(doc, doc.atoms.keys())).toMatch(/Haworth projection/);
  });
});
