// @vitest-environment jsdom
//
// Flip, Preserve Stereochemistry on a Haworth sugar with a wavy anomeric bond, and on one whose front edge is tapered
// (wedge, bold, wedge). Every drawing is built here from the program's own templates.
//
// Sources: Haworth projections, IUPAC Nomenclature of Carbohydrates, 2-Carb-6.4 and 2-Carb-7.2 (Pure Appl. Chem. 1996,
// 68, 1919, doi:10.1351/pac199668101919): the front edge thick, the groups above or below the ring; a wavy bond for an
// anomer not said (2-Carb-6). A flip that keeps the configuration gives the same molecule, so each drawing's SMILES, and
// the face each group is on, is compared with its own before the flip.
import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { Doc, type Bond } from '../src/model';
import { toMolfile } from '../src/chem/molfile';
import { templateById, placeTemplate, freePlacement } from '../src/chem/templates';
import { haworthRings } from '../src/chem/haworth';
import { Editor } from '../src/editor/editor';
import { Renderer } from '../src/render/renderer';
import { plainMeasure } from '../src/chem/reaction';

window.requestAnimationFrame = () => 0;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 60000);
const smilesOf = (doc: Doc): string => { const m = RDKit.get_mol(toMolfile(doc, doc.atoms.keys()).molblock); try { return m.get_smiles() as string; } finally { m.delete(); } };

function template(id: string, mirror = false): Doc {
  const doc = new Doc();
  doc.bulk(() => placeTemplate(doc, templateById(id)!, { ...freePlacement({ x: 200, y: 200 }, doc.style.bondLength), mirror: false }));
  // (an L sugar: the D sugar's mirror image, its bold edge still in front)
  if (mirror) flip(doc, 'h', false);
  return doc;
}
function editorOf(doc: Doc): Editor {
  const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
  host.append(scene, overlay);
  document.body.append(host);
  const ed = new Editor(doc, new Renderer(scene, overlay), host);
  ed.paused = true;
  const pm = plainMeasure(doc);
  Object.assign(ed, { measure: () => pm, fullMeasure: () => pm });
  ed.setTool('select');
  return ed;
}
function flip(doc: Doc, axis: 'h' | 'v', keep = true): Editor {
  const ed = editorOf(doc);
  ed.sel.atoms = new Set(doc.atoms.keys());
  ed.sel.bonds = new Set(doc.bonds.keys());
  ed.flip(axis, keep);
  return ed;
}
const looks = (doc: Doc) => [...doc.bonds.values()].map((b) => b.display);
const boldBonds = (doc: Doc) => [...doc.bonds.values()].filter((b) => b.display === 'bold');
const end = (b: Bond, from: number) => (b.a1 === from ? b.a2 : b.a1);

/** The ring atoms of the one Haworth ring drawn, and the ring atom at each end of its bold run. */
function ringOf(doc: Doc) { const [h] = haworthRings(doc, new Set(doc.atoms.keys())); expect(h).toBeDefined(); return h; }

/** Its anomeric bond, from the ring carbon beside the ring O (or S) to its OH or base, drawn wavy. */
function wavyAnomer(doc: Doc): void {
  const h = ringOf(doc), own = new Set(h.ring);
  const hetero = h.ring.find((id) => [8, 16].includes(doc.atoms.get(id)!.z) && !doc.atoms.get(id)!.label)!;
  const bond = [...doc.adj.get(hetero)!].map((x) => end(doc.bonds.get(x)!, hetero)).filter((id) => own.has(id))
    .flatMap((c) => [...doc.adj.get(c)!].map((x) => doc.bonds.get(x)!).filter((b) => !own.has(end(b, c)) && doc.atoms.get(end(b, c))!.z !== 6)).at(0)!;
  expect(bond).toBeDefined();
  doc.bulk(() => doc.updateBond(bond.id, { display: 'wavy' }));
}
/** The bold run's first and last bonds drawn as wedges, their wide ends on the bold bond between; false when the run has no bond between them. */
function taper(doc: Doc): boolean {
  const h = ringOf(doc), bold = boldBonds(doc);
  if (bold.length < 3) return false;
  doc.bulk(() => {
    for (const at of h.edge) {
      const b = bold.find((x) => x.a1 === at || x.a2 === at)!;
      doc.updateBond(b.id, { a1: at, a2: end(b, at), display: 'wedge' });
    }
  });
  return true;
}
function thio(doc: Doc): void {
  const h = ringOf(doc), o = h.ring.find((id) => doc.atoms.get(id)!.z === 8)!;
  doc.bulk(() => doc.updateAtom(o, { z: 16, label: null }));
}
/** Each group's face times the way the ring runs, as seen from above (n: from the front edge to the ring's middle): the
 *  configuration a Haworth projection shows, C4 and C5 too, which the engine does not read; a mirror image turns every sign. */
function faces(doc: Doc, h: ReturnType<typeof ringOf>): number[] {
  const P = (id: number) => doc.atoms.get(id)!;
  const mid = (ids: number[]) => ({ x: ids.reduce((t, id) => t + P(id).x, 0) / ids.length, y: ids.reduce((t, id) => t + P(id).y, 0) / ids.length });
  const front = mid([...h.bold].flatMap((x) => [doc.bonds.get(x)!.a1, doc.bonds.get(x)!.a2])), c = mid(h.ring), n = { x: c.x - front.x, y: c.y - front.y };
  const area = h.ring.reduce((t, id, i) => { const p = P(id), q = P(h.ring[(i + 1) % h.ring.length]); return t + p.x * q.y - q.x * p.y; }, 0);
  return h.groups.flatMap((g) => [...doc.adj.get(g.at)!].map((x) => end(doc.bonds.get(x)!, g.at)).filter((id) => g.atoms.includes(id))
    .map((id) => Math.sign((P(id).x - P(g.at).x) * n.x + (P(id).y - P(g.at).y) * n.y) * Math.sign(area)));
}
const PYRANOSES = ['b-glc', 'a-glc', 'b-gal', 'a-man', 'a-rha'];
const FURANOSES = ['b-rib', 'a-rib', 'a-ara', 'adenosine'];

function keeps(make: () => Doc, name: string) {
  for (const axis of ['h', 'v'] as const) {
    const doc = make();
    const before = looks(doc), smi = smilesOf(doc), h = ringOf(doc), was = faces(doc, h);
    const ed = flip(doc, axis);
    expect([name, axis, ed.lastFlipHaworths]).toEqual([name, axis, 1]);
    expect([name, axis, looks(doc)]).toEqual([name, axis, before]);
    expect([name, axis, smilesOf(doc)]).toEqual([name, axis, smi]);
    expect(was.every((f) => Math.abs(f) === 1)).toBe(true);
    expect([name, axis, faces(doc, h)]).toEqual([name, axis, was]);
    // (one undo step)
    doc.undo();
    expect([name, axis, smilesOf(doc)]).toEqual([name, axis, smi]);
  }
}

describe('Flip, Preserve Stereochemistry on a Haworth sugar with a wavy anomeric bond', () => {
  it('is read as a Haworth ring, and shows no anomer', () => {
    const d = template('b-glc'), plain = (smilesOf(d).match(/\[C@/g) ?? []).length;
    wavyAnomer(d);
    expect(ringOf(d).ring).toHaveLength(6);
    expect((smilesOf(d).match(/\[C@/g) ?? []).length).toBe(plain - 1);
  });
  it('keeps its bold front edge, its wavy bond and its molecule: D and L, pyranoses and furanoses', () => {
    for (const id of [...PYRANOSES, ...FURANOSES]) for (const l of [false, true]) keeps(() => { const d = template(id, l); wavyAnomer(d); return d; }, `${l ? 'L ' : ''}${id}`);
  });
  it('and a thio sugar, its ring O made S', () => {
    for (const id of ['b-glc', 'b-rib']) keeps(() => { const d = template(id); thio(d); wavyAnomer(d); return d; }, `thio ${id}`);
  });
});

describe('Flip, Preserve Stereochemistry on a Haworth sugar with a tapered front edge', () => {
  it('keeps the wedge, bold, wedge edge and its molecule: D and L, alpha and beta, pyranoses and furanoses', () => {
    for (const id of [...PYRANOSES, ...FURANOSES]) for (const l of [false, true]) keeps(() => { const d = template(id, l); expect([id, taper(d)]).toEqual([id, true]); return d; }, `${l ? 'L ' : ''}${id}`);
  });
  it('and a thio sugar, or one with a wavy anomeric bond too', () => {
    keeps(() => { const d = template('b-glc'); thio(d); taper(d); return d; }, 'thio');
    keeps(() => { const d = template('b-glc'); wavyAnomer(d); taper(d); return d; }, 'wavy');
  });
  it('turned on the page', () => {
    for (const deg of [90, 45, -30]) keeps(() => { const d = template('b-glc'); taper(d); const ed = editorOf(d); ed.sel.atoms = new Set(d.atoms.keys()); ed.sel.bonds = new Set(d.bonds.keys()); ed.rotateBy(deg); return d; }, `${deg}`);
  });
  it('but reads no wedge as a taper with its wide end away from the bold bond, or alone beside one bold bond', () => {
    const none = (change: (d: Doc) => void) => { const d = template('b-glc'); taper(d); d.bulk(() => change(d)); expect(haworthRings(d, new Set(d.atoms.keys()))).toEqual([]); };
    none((d) => { const w = [...d.bonds.values()].find((b) => b.display === 'wedge')!; d.updateBond(w.id, { a1: w.a2, a2: w.a1 }); });
    none((d) => { const w = [...d.bonds.values()].find((b) => b.display === 'wedge')!; d.updateBond(w.id, { display: 'solid' }); });
    none((d) => { const w = [...d.bonds.values()].find((b) => b.display === 'wedge')!; d.updateBond(w.id, { display: 'hashWedge' }); });
  });
});
