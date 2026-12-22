// @vitest-environment jsdom
//
// Draw Next Intermediate after an arrow from or onto a hydrogen that was only written in a label: the step keeps every atom
// and the net charge, whatever was dragged from where. A borohydride's or aluminum hydride's hydrogen goes to the carbon with
// the pair of its bond, and a base takes an acid's hydrogen (J. Clayden, N. Greeves, S. Warren, Organic Chemistry, 2nd ed.,
// Oxford 2012, chapters 6 and 8).

import { createRequire } from 'node:module';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { Doc } from '../src/model';
import { toMolfile } from '../src/chem/molfile';
import { productDrawing, readPushes } from '../src/chem/push-electrons';
import { Editor } from '../src/editor/editor';
import { Renderer } from '../src/render/renderer';
import type { Vec } from '../src/geom';

vi.mock('../src/fonts', () => ({ FONT_GROUPS: [] }));
window.requestAnimationFrame = () => 0;
let RDKit: any;
beforeAll(async () => {
  const noop = () => undefined;
  const ctx: unknown = new Proxy({}, {
    get: (_t, k) => (k === 'measureText' ? (s: string) => ({ width: s.length * 5, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 })
      : k === 'createLinearGradient' || k === 'createPattern' || k === 'createRadialGradient' ? () => ({ addColorStop: noop }) : noop),
    set: () => true,
  });
  (HTMLCanvasElement.prototype as unknown as { getContext: () => unknown }).getContext = () => ctx;
  RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')();
}, 30000);
afterEach(() => { document.body.innerHTML = ''; });

const L = new Doc().style.bondLength;
const at = (d: Doc, id: number): Vec => { const a = d.atoms.get(id)!; return { x: a.x, y: a.y }; };
const way = (deg: number, r = 1): Vec => ({ x: L * r * Math.cos((deg * Math.PI) / 180), y: L * r * Math.sin((deg * Math.PI) / 180) });
const plus = (a: Vec, b: Vec): Vec => ({ x: a.x + b.x, y: a.y + b.y });

function open(doc: Doc) {
  const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
  document.body.append(host);
  host.append(scene, overlay);
  Object.assign(overlay, { setPointerCapture: noopFn, releasePointerCapture: noopFn, hasPointerCapture: () => false });
  const ed = new Editor(doc, new Renderer(scene, overlay), host);
  ed.paused = true;
  const v = (ed as unknown as { r: { view: { scale: number; ox: number; oy: number } } }).r.view;
  v.scale = 4; v.ox = 0; v.oy = 0;
  ed.setTool('arrow-curved');
  const send = (type: string, p: Vec) => {
    const e = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: p.x * 4, clientY: p.y * 4, button: 0, buttons: type === 'pointerup' ? 0 : 1 });
    Object.assign(e, { pointerId: 1, pointerType: 'mouse' });
    overlay.dispatchEvent(e);
  };
  return { ed, send, ghosts: () => (ed as unknown as { hydrogenKept: { ways: Vec[] } | null }).hydrogenKept?.ways ?? [] };
}
const noopFn = () => undefined;

/** Every atom of a drawing, its hydrogens counted, and its net charge, as RDKit reads the drawing. */
function tally(d: Doc): string {
  const mol = RDKit.get_mol(toMolfile(d, d.atoms.keys()).molblock);
  try {
    const n: Record<string, number> = {};
    let q = 0;
    const j = JSON.parse(mol.get_json()), z0 = j.defaults.atom.z, h0 = j.defaults.atom.impHs, q0 = j.defaults.atom.chg;
    for (const a of j.molecules[0].atoms) { const z = a.z ?? z0; n[z] = (n[z] ?? 0) + 1; n[1] = (n[1] ?? 0) + (a.impHs ?? h0); q += a.chg ?? q0; }
    return `${Object.keys(n).map(Number).sort((a, b) => a - b).map((z) => `${z}:${n[z]}`).join(' ')} charge ${q}`;
  } finally { mol.delete(); }
}
const next = (d: Doc, ed: Editor): Doc => productDrawing(d, readPushes(d, ed.measure(), [...d.arrows.values()]))!;

describe('the step a hydride is given in', () => {
  const HYDRIDES: [string, number, string | null, number][] = [['BH4−', 5, null, -1], ['a typed BH4-', 5, 'BH4-', 0], ['AlH4−', 13, 'AlH4-', 0]];
  // the hydrogen dragged from: none (the atom itself), or each of those shown
  const cases = HYDRIDES.flatMap((h) => [-1, 0, 1, 2, 3].map((k) => [...h, k] as const));
  it.each(cases)('%s (%s, %s, %s) to a ketone, dragged from hydrogen %s', (_n, z, label, charge, k) => {
    for (const from of [0, 45, 90, 135, 180, 225, 270, 315]) {
      const doc = new Doc();
      const ids = doc.edit('build', () => {
        const c = doc.addAtom(150, 150, 6).id, o = plus(at(doc, c), way(-90)), m1 = plus(at(doc, c), way(30)), m2 = plus(at(doc, c), way(150));
        const oid = doc.addAtom(o.x, o.y, 8).id;
        doc.addBond(c, oid, 2);
        for (const m of [m1, m2]) doc.addBond(c, doc.addAtom(m.x, m.y, 6).id, 1);
        const b = plus(at(doc, c), way(from, 4));
        return { c, o: oid, b: doc.addAtom(b.x, b.y, z, { label, charge }).id };
      });
      const was = tally(doc), { ed, send, ghosts } = open(doc), b = at(doc, ids.b);
      send('pointermove', b);
      const start = k < 0 ? b : plus(b, { x: ghosts()[k].x * L, y: ghosts()[k].y * L });
      send('pointermove', start); send('pointerdown', start);
      const c = at(doc, ids.c);
      send('pointermove', { x: (start.x + c.x) / 2, y: (start.y + c.y) / 2 }); send('pointermove', c); send('pointerup', c);
      // (the C=O pair goes to the oxygen)
      const mid = plus(c, way(-90, 0.5)), o = at(doc, ids.o);
      ed.clearSelection();
      send('pointermove', mid); send('pointerdown', mid); send('pointermove', plus(mid, { x: 4, y: -4 })); send('pointermove', o); send('pointerup', o);
      expect(doc.arrows.size).toBe(2);
      expect(tally(doc)).toBe(was);
      const p = next(doc, ed), h = [...p.atoms.values()].find((a) => a.z === 1)!;
      expect([from, tally(p)]).toEqual([from, was]);
      expect(p.neighbors(h.id).map((a) => a.id)).toEqual([ids.c]);
      expect(p.bondBetween(ids.b, ids.c)).toBeFalsy();
      expect([p.atoms.get(ids.b)!.charge, p.atoms.get(ids.o)!.charge]).toEqual([0, -1]);
    }
  });
});

describe('the step a base takes an acid’s hydrogen in', () => {
  const ACIDS: [string, number, string | null, number, boolean?, boolean?][] = [
    ['water', 8, null, 0], ['typed H2O', 8, 'H2O', 0, true], ['H3O+', 8, null, 1], ['typed H3O+', 8, 'H3O+', 0, true], ['NH4+', 7, null, 1], ['typed NH4+', 7, 'NH4+', 0, true], ['HCl', 17, null, 0], ['typed HCl', 17, 'HCl', 0, true],
    ...['EtOH', 'CH3CH2OH', 'MeOH', 'PhOH', 'HOAc', 'AcOH', 'CH3COOH', 'CH3CO2H', 'PhCO2H', 'PhCOOH', 'EtCO2H', 'CCl3CO2H', 'CF3CO2H', 'HOOCCOOH', 'HOOCCH2COOH', 'NH2CH2COOH', 'HCO2H', 'HC(O)OH', 'TsOH', 'PhSH'].map((l): [string, number, string, number, boolean] => [l, 6, l, 0, true]),
    // on an ethyl group: the count before the sign is of its groups, not its charge
    ...['NHMe2+', 'NHEt2+', 'NHPh2+', 'NHiPr2+', 'NHBn2+', 'HNMe2+', 'NHMeEt+'].map((l): [string, number, string, number, boolean, boolean] => [`ethyl–${l}`, 7, l, 0, false, true]),
  ];
  it.each(ACIDS)('%s', (_n, z, label, charge, asTyped = false, bonded = false) => {
    for (const from of [0, 90, 180, 270]) {
      const doc = new Doc();
      const ids = doc.edit('build', () => {
        const a = doc.addAtom(150, 150, z, { label, charge, ...(asTyped ? { asTyped: true } : {}) }).id, b = plus(at(doc, a), way(from, 6));
        if (bonded) { const c = plus(at(doc, a), way(from + 150)), e = plus(c, way(from + 210)), id = doc.addAtom(c.x, c.y, 6).id; doc.addBond(a, id); doc.addBond(id, doc.addAtom(e.x, e.y, 6).id); }
        return { a, b: doc.addAtom(b.x, b.y, 8, { charge: -1 }).id };
      });
      const was = tally(doc), { ed, send, ghosts } = open(doc), b = at(doc, ids.b), a = at(doc, ids.a);
      send('pointermove', b); send('pointerdown', b); send('pointermove', plus(a, way(from, 1.5))); send('pointermove', a);
      const w = ghosts()[0], spot = (ed as unknown as { hydrogenKept: { from?: Vec } }).hydrogenKept.from ?? a;
      expect(w).toBeDefined();
      // (the letter the hydrogen is on may be to the side of the label's middle: near enough is taken)
      const boxes = ed.measure().atomBoxes(doc.atoms.get(ids.a)!), xs = [spot.x, ...boxes.map((q) => (q.x1 + q.x2) / 2)];
      for (const x of xs) { send('pointermove', { x: x + w.x * L, y: a.y + w.y * L }); if ((ed as unknown as { hydrogenKept: unknown }).hydrogenKept) break; }
      const to = { x: xs[0] + w.x * L, y: a.y + w.y * L };
      send('pointermove', to); send('pointerup', to);
      const h = [...doc.atoms.values()].find((x) => x.z === 1 && !x.label);
      expect([from, !!h, doc.arrows.size]).toEqual([from, true, 1]);
      expect(tally(doc)).toBe(was);
      // the bond's pair goes to the atom it was on
      const own = doc.bondBetween(ids.a, h!.id)!, mid = { x: (h!.x + doc.atoms.get(ids.a)!.x) / 2, y: (h!.y + doc.atoms.get(ids.a)!.y) / 2 }, oa = at(doc, ids.a);
      expect(own).toBeTruthy();
      ed.clearSelection();
      send('pointermove', mid); send('pointerdown', mid); send('pointermove', plus(mid, { x: 5, y: -5 })); send('pointermove', oa); send('pointerup', oa);
      expect(doc.arrows.size).toBe(2);
      const p = next(doc, ed);
      expect([from, tally(p)]).toEqual([from, was]);
      expect(p.neighbors(h!.id).map((x) => x.id)).toEqual([ids.b]);
      expect([p.atoms.get(ids.a)!.charge, p.atoms.get(ids.a)!.label ?? '']).toEqual([(charge || (/\+$/.test(label ?? '') ? 1 : 0)) - 1, expect.not.stringMatching(/[+−-]$/)]);
    }
  });
});
