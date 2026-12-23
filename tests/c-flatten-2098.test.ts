// @vitest-environment jsdom

// Flatten on drawings turned with Rotate in Perspective until they are seen almost edge-on (coordinators #2098),
// read by the real chemistry engine.
// One describe for each line of changes/c-flatten-2098.md, in its order.

import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { anglesTurn } from '../src/chem/perspective';
import { toMolfile } from '../src/chem/molfile';
import { Editor } from '../src/editor/editor';
import { sheetTurn } from '../src/editor/perspective';
import { addMolfile } from '../src/io/chem-formats';
import { Doc } from '../src/model';
import { Renderer } from '../src/render/renderer';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);
const smilesOf = (doc: Doc): string => { const m = RDKit.get_mol(toMolfile(doc, doc.atoms.keys()).molblock); try { return m.get_smiles(); } finally { m.delete(); } };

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

/** A molecule drawn flat from its SMILES, turned by degrees about x, y and z, then flattened. */
function flattened(smiles: string, ...at: [number, number, number]) {
  const m = RDKit.get_mol(smiles), block: string = m.get_new_coords(true);
  m.delete();
  const doc = new Doc(), said: string[] = [];
  doc.edit('Paste', () => { addMolfile(doc, block, 200, 200); });
  doc.edit('Rotate in Perspective', () => { sheetTurn(doc, doc.atoms.keys()).apply(doc, anglesTurn(...at), true); });
  const was = smilesOf(doc), ed = new Editor(doc, new Renderer(document.createElement('canvas'), document.createElement('canvas')), document.createElement('div'));
  ed.onNotice = (text) => { said.push(text); };
  ed.sel = all(doc) as typeof ed.sel;
  ed.flattenSelection();
  return { doc, ed, said, was, now: smilesOf(doc), deep: [...doc.atoms.values()].some((a) => a.depth !== undefined || a.xyz) };
}
const EDGE: [number, number, number][] = [90, 270].flatMap((q) => [[q, 0, 0], [q, 0, 15], [q, 60, 0], [0, q, 0]] as [number, number, number][]).concat([[89, 0, 0], [88.5, 0, 0], [0, 88.8, 0]]);
/** The poses in which Flatten changes the molecule. */
const changed = (smiles: string) => EDGE.filter((at) => { const { was, now } = flattened(smiles, ...at); return was !== now; });

describe('Flatten on a stereocenter seen almost edge-on', () => {
  it('never takes its configuration away, a sulfoxide\'s included', () => {
    // no source needed: the same molecule before and after (L-alanine, methyl phenyl sulfoxide, 2-aminobutan-2-ol, menthol)
    for (const smiles of ['C[C@H](N)C(=O)O', 'C[S@](=O)c1ccccc1', 'CC[C@@](C)(N)O', 'CC(C)[C@@H]1CC[C@@H](C)C[C@H]1O']) expect(changed(smiles), smiles).toEqual([]);
  }, 30000);
  it('says so, and flattens it when it is chosen again', () => {
    const { doc, ed, said, deep } = flattened('C[C@H](N)C(=O)O', 90, 0, 15);
    expect(deep).toBe(true);
    expect(said).toEqual([expect.stringMatching(/^A structure keeps its depth.*choose Flatten again/)]);
    ed.flattenSelection();
    expect([...doc.atoms.values()].every((a) => a.depth === undefined && !a.xyz)).toBe(true);
  });
  it('flattens one that shows it, and one with none to lose, at once', () => {
    for (const [smiles, ...at] of [['C[C@H](N)C(=O)O', 30, 40, 0], ['CC(C)O', 90, 0, 0], ['CC=C(C)C', 90, 0, 0], ['C1CCC=CC1', 0, 90, 0]] as const) {
      const { said, deep, was, now } = flattened(smiles, ...at);
      expect([said, deep, now], smiles).toEqual([[], false, was]);
    }
  });
});

describe('Flatten on a double bond seen almost edge-on', () => {
  it('never takes its E or Z away', () => {
    // no source needed: the same molecule before and after ((E)- and (Z)-but-2-ene, cinnamic acid, acetaldoxime)
    for (const smiles of ['C/C=C/C', 'C/C=C\\C', 'O=C(O)/C=C/c1ccccc1', 'C/C=N/O']) expect(changed(smiles), smiles).toEqual([]);
  }, 30000);
});
