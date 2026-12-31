// @vitest-environment jsdom
//
// Expand Label keeps what a label says: no hydrogen for NO2 on its own, and one sign for a charge.
//
// Nitrogen dioxide has an unpaired electron and no hydrogen, and a carboxylate's charge is on one of its oxygens as
// drawn: J. Clayden, N. Greeves, S. Warren, Organic Chemistry, 2nd ed., Oxford 2012, ch. 2 and 7.

import { createRequire } from 'node:module';
import { beforeAll, expect, it, vi } from 'vitest';
import { Doc } from '../src/model';
import { oneBondSmiles } from '../src/chem/expand';
import { ruleHydrogens } from '../src/chem/hydrogen-count';
import { makePin } from '../src/chem/pins';
import { Editor } from '../src/editor/editor';
import { Renderer } from '../src/render/renderer';

vi.mock('../src/fonts', () => ({ FONT_GROUPS: [] }));
window.requestAnimationFrame = () => 0;
const ctx: unknown = new Proxy({}, { get: (_t, k) => (k === 'measureText' ? (s: string) => ({ width: String(s).length * 5, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 }) : () => undefined), set: () => true });
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { HTMLCanvasElement.prototype.getContext = (() => ctx) as never; RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);

function expand(doc: Doc, id: number): void {
  const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
  host.append(scene, overlay);
  const m = RDKit.get_mol((doc.degree(id) ? '*' : '') + oneBondSmiles(doc, doc.atoms.get(id)!)), block: string = m.get_new_coords(true);
  m.delete();
  expect(new Editor(doc, new Renderer(scene, overlay), host).expandLabels([{ id, template: false }], new Map([[id, block]]))).toBe(1);
}

it('NO2 on its own is drawn out as nitrogen dioxide, with no hydrogen', () => {
  const doc = new Doc(), id = doc.edit('add', () => doc.addAtom(100, 100, 7, { label: 'NO2' }).id);
  expand(doc, id);
  expect([...doc.atoms.values()].map((a) => [a.z, ruleHydrogens(a.z, doc.bondOrderSum(a.id), a.charge, a.radical)]).sort()).toEqual([[7, 0], [8, 0], [8, 0]]);
  expect([...doc.atoms.values()].filter((a) => a.radical).length).toBe(1);
});

it('a circled charge on a label isn’t left beside the new atom’s own', () => {
  const doc = new Doc(), id = doc.edit('add', () => { const a = doc.addAtom(100, 100, 6), b = doc.addAtom(114.4, 100, 6, { label: 'CO2', charge: -1, hideCharge: true }); doc.addBond(a.id, b.id); return b.id; });
  doc.edit('sign', () => doc.addShape({ kind: 'symbol', symbol: 'CircleMinus', x1: 120, y1: 88, x2: 124, y2: 92, pin: makePin(doc, 'atom', [id], { x: 122, y: 90 }) } as never));
  expand(doc, id);
  expect([...doc.atoms.values()].filter((a) => a.charge && !a.hideCharge).map((a) => [a.z, a.charge])).toEqual([[8, -1]]);
  expect(doc.shapes.size).toBe(0);
});
