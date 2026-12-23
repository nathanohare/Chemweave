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
import { sheetTurn } from '../src/editor/perspective';
import { anglesTurn } from '../src/chem/perspective';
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
/** Rotate in Perspective: every atom about the drawing's middle, by degrees round the page's x, y and z. */
function tip(doc: Doc, ...by: [number, number, number]): void {
  const [a, b, c] = by.map((d) => (d * Math.PI) / 180), at = [...doc.atoms.values()], mx = at.reduce((s, p) => s + p.x, 0) / at.length, my = at.reduce((s, p) => s + p.y, 0) / at.length;
  const spin = (p: number, q: number, w: number): [number, number] => [p * Math.cos(w) - q * Math.sin(w), p * Math.sin(w) + q * Math.cos(w)];
  doc.edit('Rotate in Perspective', () => {
    for (const p of at) {
      let x = p.x - mx, y = p.y - my, z = p.depth ?? 0;
      [y, z] = spin(y, z, a); [z, x] = spin(z, x, b); [x, y] = spin(x, y, c);
      doc.updateAtom(p.id, { x: mx + x, y: my + y, depth: z, xyz: [mx + x, my + y, -z] });
    }
  });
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

  it('never takes a stereocenter away without saying so, in any pose', () => {
    const got: string[] = [];
    for (const x of [0, 15, 60, 120]) for (const y of [0, 45, 120]) for (const z of [0, 30]) {
      const { doc, ed, said } = chairAt('b-glc-chair', 0), was = smilesOf(doc);
      tip(doc, x, y, z);
      if (smilesOf(doc) !== was) { got.push(`rotate ${x} ${y} ${z}`); continue; }
      ed.flattenSelection();
      if (smilesOf(doc) !== was) got.push(`${x} ${y} ${z} ${said.length}`);
    }
    expect(got).toEqual([]);
  });

  it('flattens one tilted with Rotate in Perspective at once, whose wedges say what it is', () => {
    for (const id of ['b-glc-chair', 'a-glc-chair']) for (const at of [[0, 15, 0], [30, 20, 0], [45, 45, 45]] as const) {
      const { doc, ed, said } = chairAt(id, 0), was = smilesOf(doc);
      doc.edit('Rotate in Perspective', () => { sheetTurn(doc, doc.atoms.keys()).apply(doc, anglesTurn(...at), true); });
      ed.flattenSelection();
      expect([deep(doc), said, smilesOf(doc)], `${id} ${at}`).toEqual([false, [], was]);
    }
  });

  it('keeps the depth of one upside down and says so, and flattens it when it is chosen again', () => {
    const { doc, ed, said } = chairAt('b-glc-chair', 180);
    expect(smilesOf(doc)).toBe(canonical(BETA_GLUCOSE));
    const steps = doc.undoStack.length;
    ed.flattenSelection();
    expect(deep(doc)).toBe(true);
    expect(doc.undoStack.length).toBe(steps);
    expect(said).toEqual([expect.stringMatching(/^A structure keeps its depth.*choose Flatten again/)]);
    ed.flattenSelection();
    expect(deep(doc)).toBe(false);
    expect(said[1]).toMatch(/no longer all show the same configuration/);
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

/** Two atoms with a label between them. */
function joined(label: string, x: number, y: number, z = 6): { doc: Doc; id: number } {
  const doc = new Doc();
  let id = 0;
  doc.bulk(() => {
    const a = doc.addAtom(0, 0, x), l = doc.addAtom(20, 0, z, { label }), b = doc.addAtom(40, 0, y);
    id = l.id; doc.addBond(a.id, l.id); doc.addBond(l.id, b.id);
  });
  return { doc, id };
}
const between = (label: string, x: number, y: number): string[] => { const { doc, id } = joined(label, x, y); return atomWarnings(doc, doc.atoms.get(id)!); };

describe('a label between two atoms with its oxygens typed first', () => {
  it('says how to type it, between two metals too', () => {
    for (const [label, better] of [['O2SCH2', 'SO2CH2'], ['O2SNH', 'SO2NH'], ['O2SO', 'SO2O'], ['(O)CCH2', 'COCH2'], ['O2SeCH2', 'SeO2CH2']]) for (const [x, y] of [[78, 46], [78, 6], [6, 6]]) {
      expect([label, x, y, between(label, x, y)]).toEqual([label, x, y, [expect.stringContaining(`Type ${better} for`)]]);
      expect([better, between(better, x, y)]).toEqual([better, []]);
    }
    // (a double bond at either end)
    for (const ends of [[2, 1], [1, 2]] as const) {
      const { doc, id } = joined('(O)CCH', 6, 6);
      doc.edit('Order', () => { [...doc.bonds.keys()].forEach((k, i) => doc.updateBond(k, { order: ends[i] })); });
      expect([ends, atomWarnings(doc, doc.atoms.get(id)!)]).toEqual([ends, [expect.stringContaining('Type COCH for')]]);
    }
    // (a bridging sulfinate or carboxylate is on its O, as typed)
    for (const label of ['O2SMe', 'O2SPh', 'O2CMe']) expect([label, between(label, 78, 46)]).toEqual([label, []]);
  });
});

describe('a label between two atoms typed as it is shown on the left of a structure', () => {
  // (read by the rules of the names: –NH–C(=O)– is an amide's, –O–C(=O)– an ester's; IUPAC Blue Book 2013, P-66.1 and P-65.6.3)
  it('is the group it shows, each bond at its own end, in saved files too', () => {
    for (const [label, smi] of [['HNOC', 'CNC(=O)F'], ['NHOC', 'CNC(=O)F'], ['OOC', 'COC(=O)F'], ['OH2C', 'COCF'], ['H2COC', 'CCC(=O)F'], ['NHO2S', 'CNS(=O)(=O)F'],
      ['OCH2C', 'CC(=O)CF'], ['OOCH2C', 'COC(=O)CF'], ['OCOH2C', 'CC(=O)OCF'], ['HNOCH2C', 'CNC(=O)CF']]) {
      const { doc, id } = joined(label, 6, 9);
      expect([label, smilesOf(doc), atomWarnings(doc, doc.atoms.get(id)!)]).toEqual([label, canonical(smi), []]);
      expect([label, smilesOf(readCdxml(writeCdxml(doc)).doc)]).toEqual([label, canonical(smi)]);
      const again = new Doc();
      again.bulk(() => addMolfile(again, molfileToSave(doc, [...doc.atoms.keys()], '', {}).molblock, 0, 0));
      expect([label, smilesOf(again)]).toEqual([label, canonical(smi)]);
    }
    // (groups with one place for a bond, and whole ones)
    for (const label of ['HOOC', 'HOC', 'H3COC', 'EtOC', 'H2C', 'NH2C', 'HOH2C', 'COOC', 'NHCOOC', 'CH2OC', 'H2OC']) expect([label, linkRead(label)]).toEqual([label, null]);
  });
});

describe('SeCH2 between two atoms', () => {
  it('has a bond at each end', () => {
    for (const [label, smi] of [['SeCH2', 'C[Se]CF'], ['CH2Se', 'CC[Se]F'], ['SeCH2CH2Se', 'C[Se]CC[Se]F']]) expect([label, smilesOf(joined(label, 6, 9).doc)]).toEqual([label, canonical(smi)]);
  });
});

describe('the lone pairs of a label between two atoms', () => {
  it('are those of an atom with one of the two bonds', () => {
    // (an ether's O has two lone pairs, an amine's N one, two bonds and an octet; textbook, Clayden, Greeves and Warren, Organic Chemistry, 2nd ed., ch. 4)
    for (const [label, z, n] of [['OCH2', 8, 2], ['OCH2CH2', 8, 2], ['NHCO', 7, 1], ['SCH2', 16, 2], ['CONH', 6, 0]] as const) {
      const { doc, id } = joined(label, 6, 6, z);
      expect([label, pairCount(doc, id)]).toEqual([label, n]);
      // (from a file that names no element for the label)
      const file = joined(label, 6, 6, 6);
      expect([label, pairCount(file.doc, file.id)]).toEqual([label, n]);
    }
  });
});

describe('a Haworth ring', () => {
  const sugar = () => { const doc = new Doc(); doc.bulk(() => { placeTemplate(doc, templateById('b-glc')!, freePlacement({ x: 200, y: 200 }, doc.style.bondLength)); }); return doc; };
  it('with a group moved to its other side is another structure for a Newman projection', () => {
    const doc = sugar(), was = structureKey(doc, doc.atoms.keys()), read = smilesOf(doc);
    // (the CH2OH: on a ring carbon away from the bold front edge)
    const arm = [...doc.atoms.values()].find((a) => a.label === 'CH2OH')!, b = doc.bonds.get(doc.adj.get(arm.id)![0])!;
    const on = doc.atoms.get(b.a1 === arm.id ? b.a2 : b.a1)!;
    doc.edit('Move', () => doc.updateAtom(arm.id, { y: 2 * on.y - arm.y }));
    expect(smilesOf(doc)).not.toBe(read);
    expect(structureKey(doc, doc.atoms.keys())).not.toBe(was);
    doc.edit('Move', () => doc.moveAtoms([...doc.atoms.keys()], 30, 10));
    const moved = structureKey(doc, doc.atoms.keys());
    doc.undo();
    expect(structureKey(doc, doc.atoms.keys())).toBe(moved);
    // (one saved before the sides counted is met in its own form)
    const old = moved.replace(/,?\d+[\^_]/g, '').replace('2;^', '2;');
    expect(structureKey(doc, doc.atoms.keys(), old)).toBe(old);
  });
  it('is another structure where no group stated a side when the key was made', () => {
    const doc = sugar(), now = structureKey(doc, doc.atoms.keys()), none = now.replace(/,?\d+[\^_]/g, '');
    expect(none.startsWith('2;^')).toBe(true);
    expect(structureKey(doc, doc.atoms.keys(), none)).toBe(now);
  });
  it('is named as one when Contract Label leaves it drawn', () => {
    const doc = sugar();
    expect(groupStereoLoss(doc, doc.atoms.keys())).toMatch(/Haworth projection/);
  });
});
