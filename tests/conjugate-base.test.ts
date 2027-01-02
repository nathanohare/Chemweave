// @vitest-environment jsdom
//
// What the drawing shows while a pKa site is pointed at (src/chem/conjugate-base.ts): the conjugate
// base in place, its new lone pair and charge, where resonance puts that charge, and bond dipoles.
//
// Where the charge of each anion goes is textbook organic chemistry: J. Clayden, N. Greeves,
// S. Warren, Organic Chemistry, 2nd ed., Oxford 2012, ch. 8 (carboxylate, phenoxide, 4-nitrophenoxide,
// enolate; amidinium and guanidinium).

import { createRequire } from 'node:module';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { Doc } from '../src/model';
import { sitePreview, type SiteAsk, type SiteView } from '../src/chem/conjugate-base';
import { implicitHydrogens } from '../src/chem/elements';
import { isLonePair, pairsOn } from '../src/chem/mechanism';
import { chargesByAtoms } from '../src/chem/charge-signs';
import { drawPairs } from '../src/chem/lone-pairs';
import { formulaFromJson } from '../src/chem/formula';
import { toMolfile } from '../src/chem/molfile';
import { plainMeasure } from '../src/chem/reaction';

vi.mock('../src/fonts', () => ({ FONT_GROUPS: [] }));

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { window.requestAnimationFrame = () => 0; RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);
const layOut = async (smiles: string): Promise<string | null> => { const mol = RDKit.get_mol(smiles); try { return mol?.get_new_coords() ?? null; } finally { mol?.delete(); } };

const L = new Doc().style.bondLength;
type A = [x: number, y: number, z?: number, more?: object];
type B = [a: number, b: number, order?: 1 | 2 | 3];
function build(atoms: A[], bonds: B[]) {
  const doc = new Doc();
  const ids = doc.edit('build', () => {
    const at = atoms.map(([x, y, z = 6, more = {}]) => doc.addAtom(200 + x * L, 200 - y * L, z, more).id);
    for (const [a, b, order = 1] of bonds) doc.addBond(at[a], at[b], order);
    return at;
  });
  return { doc, ids };
}
const hexagon: A[] = Array.from({ length: 6 }, (_, k): A => [Math.cos((k * 60 + 30) * Math.PI / 180), Math.sin((k * 60 + 30) * Math.PI / 180)]);
const kekule: B[] = [[0, 1, 2], [1, 2], [2, 3, 2], [3, 4], [4, 5, 2], [5, 0]];
/** The ring with a group on its top atom (1), and others. */
const ring = (atoms: A[], bonds: B[]) => build([...hexagon, ...atoms], [...kekule, ...bonds]);
const up: A = [0, 2, 8];
const nitro = { atoms: [[0, -2, 7, { charge: 1 }], [-0.87, -2.5, 8], [0.87, -2.5, 8, { charge: -1 }]] as A[], bonds: [[4, 7], [7, 8, 2], [7, 9]] as B[] };
const acetic = (oh: A = [1.73, 1, 8]) => build([[0, 0], [0.87, 0.5], [0.87, 1.5, 8], oh], [[0, 1], [1, 2, 2], [1, 3]]);

const look = async (doc: Doc, ask: SiteAsk) => { const p = await sitePreview(doc, ask, layOut); if (!p) throw new Error('nothing to show'); return p; };
const charges = (v: SiteView) => [...v.doc.atoms.values()].reduce((t, a) => t + a.charge, 0);
const hydrogens = (d: Doc, id: number) => { const a = d.atoms.get(id)!; return implicitHydrogens(a.z, d.bondOrderSum(id), a.charge); };

describe('the conjugate base, in place', () => {
  it('has the charge and all the lone pairs of the oxygen that lost H⁺, and leaves the drawing alone', async () => {
    const { doc, ids } = ring([up], [[1, 6]]), version = doc.version;
    const p = await look(doc, { atom: ids[6], z: 8, form: 'base' }), v = p.views[0];
    expect(p.views).toHaveLength(1);
    expect(v.doc.atoms.get(ids[6])).toMatchObject({ charge: -1, x: doc.atoms.get(ids[6])!.x, y: doc.atoms.get(ids[6])!.y });
    expect(hydrogens(v.doc, ids[6])).toBe(0);
    expect(pairsOn(v.doc, ids[6]).filter(isLonePair)).toHaveLength(3);
    // one lone pair and the minus
    expect(v.glow).toHaveLength(2);
    expect(doc.version).toBe(version);
    expect(doc.atoms.get(ids[6])!.charge).toBe(0);
    expect(doc.shapes.size).toBe(0);
    expect([...p.atoms].sort()).toEqual([...ids].sort());
  });

  it('takes a drawn hydrogen off, its pair left where it was', async () => {
    const { doc, ids } = ring([up, [0.87, 2.5, 1]], [[1, 6], [6, 7]]);
    const v = (await look(doc, { atom: ids[6], z: 8, form: 'base' })).views[0];
    expect(v.doc.atoms.has(ids[7])).toBe(false);
    const o = v.doc.atoms.get(ids[6])!, g = v.glow[0];
    expect(((g.x1 + g.x2) / 2 - o.x)).toBeGreaterThan(0);
  });

  it('reads typed labels: OH, and an abbreviated CO2H drawn out', async () => {
    const oh = ring([[0, 2, 8, { label: 'OH' }]], [[1, 6]]);
    expect((await look(oh.doc, { atom: oh.ids[6], z: 8, form: 'base' })).views[0].doc.atoms.get(oh.ids[6])).toMatchObject({ label: null, charge: -1 });
    const acid = ring([[0, 2, 6, { label: 'CO2H' }]], [[1, 6]]);
    const p = await look(acid.doc, { atom: acid.ids[6], z: 8, form: 'base', spread: true });
    expect(p.views).toHaveLength(2);
    expect(p.views.every((v) => v.doc.atoms.get(v.at)!.z === 8 && v.doc.atoms.get(v.at)!.charge === -1)).toBe(true);
    expect(p.views[0].at).not.toBe(p.views[1].at);
  });

  it('shows a carbanion, a free base and a protonated amine', async () => {
    const nitromethane = build([[0, 0], [0.87, 0.5, 7, { charge: 1 }], [0.87, 1.5, 8], [1.73, 0, 8, { charge: -1 }]], [[0, 1], [1, 2, 2], [1, 3]]);
    const c = (await look(nitromethane.doc, { atom: nitromethane.ids[0], z: 6, form: 'base' })).views[0];
    expect(c.doc.atoms.get(nitromethane.ids[0])!.charge).toBe(-1);
    expect(pairsOn(c.doc, nitromethane.ids[0]).filter(isLonePair)).toHaveLength(1);
    const amine = build([[0, 0], [0.87, 0.5, 7]], [[0, 1]]);
    const free = (await look(amine.doc, { atom: amine.ids[1], z: 7, form: 'free' })).views[0];
    expect([charges(free), free.glow.length]).toEqual([0, 1]);
    const acid = (await look(amine.doc, { atom: amine.ids[1], z: 7, form: 'acid' })).views[0];
    expect([charges(acid), acid.glow.length, hydrogens(acid.doc, amine.ids[1])]).toEqual([1, 1, 3]);
  });

  it('shows an amine nearby as its ammonium ion where asked', async () => {
    const gly = build([[0, 0, 7], [0.87, 0.5], [1.73, 0], [1.73, -1, 8], [2.6, 0.5, 8]], [[0, 1], [1, 2], [2, 3, 2], [2, 4]]);
    const v = (await look(gly.doc, { atom: gly.ids[4], z: 8, form: 'base', ions: [gly.ids[0]] })).views[0];
    expect([v.doc.atoms.get(gly.ids[0])!.charge, v.doc.atoms.get(gly.ids[4])!.charge]).toEqual([1, -1]);
  });

  it('shows nothing for an atom with no hydrogen to lose', async () => {
    const { doc, ids } = acetic();
    expect(await sitePreview(doc, { atom: ids[2], z: 8, form: 'base' }, layOut)).toBeNull();
    expect(await sitePreview(doc, { atom: 9999, z: 8, form: 'base' }, layOut)).toBeNull();
  });
});

describe('where resonance puts the charge', () => {
  const places = async (doc: Doc, ask: SiteAsk) => (await look(doc, { ...ask, spread: true })).views;

  it('carboxylate: both oxygens', async () => {
    const { doc, ids } = acetic(), v = await places(doc, { atom: ids[3], z: 8, form: 'base' });
    expect(v.map((x) => x.at)).toEqual([ids[3], ids[2]]);
    expect(v.every((x) => charges(x) === -1 && x.glow.length === 2)).toBe(true);
    // (the curved arrows to the next one, and none from the last)
    expect(v.map((x) => x.doc.arrows.size)).toEqual([2, 0]);
  });

  it('phenoxide: oxygen, both ortho carbons and the para carbon', async () => {
    const { doc, ids } = ring([up], [[1, 6]]), v = await places(doc, { atom: ids[6], z: 8, form: 'base' });
    expect(v[0].at).toBe(ids[6]);
    expect(v.slice(1).map((x) => x.at).sort()).toEqual([ids[0], ids[2], ids[4]].sort());
  });

  it('4-nitrophenoxide: a nitro oxygen too; 3-nitrophenoxide: not', async () => {
    const p = ring([up, ...nitro.atoms], [[1, 6], ...nitro.bonds]);
    expect((await places(p.doc, { atom: p.ids[6], z: 8, form: 'base' })).map((x) => x.at)).toContain(p.ids[8]);
    const m = ring([up, [1.73, -1, 7, { charge: 1 }], [1.73, -2, 8], [2.6, -0.5, 8, { charge: -1 }]], [[1, 6], [5, 7], [7, 8, 2], [7, 9]]);
    expect((await places(m.doc, { atom: m.ids[6], z: 8, form: 'base' })).map((x) => x.at)).not.toContain(m.ids[8]);
  });

  it('a protonated amidine: the plus on both nitrogens, never on carbon', async () => {
    const { doc, ids } = build([[0, 0], [0.87, 0.5], [0.87, 1.5, 7], [1.73, 0, 7]], [[0, 1], [1, 2, 2], [1, 3]]);
    expect((await places(doc, { atom: ids[2], z: 7, form: 'acid' })).map((x) => x.at).sort()).toEqual([ids[2], ids[3]].sort());
  });

  it("aniline: the free base's lone pair in the ring, at the ortho and para carbons", async () => {
    const { doc, ids } = ring([[0, 2, 7]], [[1, 6]]), v = await places(doc, { atom: ids[6], z: 7, form: 'free' });
    expect(v[0].at).toBe(ids[6]);
    expect(v.slice(1).map((x) => x.at).sort()).toEqual([ids[0], ids[2], ids[4]].sort());
  });

  it('an alkoxide: one structure', async () => {
    const { doc, ids } = build([[0, 0], [0.87, 0.5], [1.73, 0, 8]], [[0, 1], [1, 2]]);
    expect(await places(doc, { atom: ids[2], z: 8, form: 'base' })).toHaveLength(1);
  });
});

// no source needed: which form is shown for a site drawn as an ion
describe('a site drawn as its ion', () => {
  it('highlights the minus itself where it sits between two lone pairs', async () => {
    // an imide nitrogen in a five-membered ring, as if succinimide
    const five = Array.from({ length: 5 }, (_, k): A => [0.85 * Math.cos(k * 72 * Math.PI / 180), 0.85 * Math.sin(k * 72 * Math.PI / 180), k ? 6 : 7]);
    const { doc, ids } = build([...five, [0.6, 1.75, 8], [0.6, -1.75, 8]], [[0, 1], [1, 2], [2, 3], [3, 4], [4, 0], [1, 5, 2], [4, 6, 2]]);
    const v = (await look(doc, { atom: ids[0], z: 7, form: 'base' })).views[0], minus = [...v.doc.shapes.values()].find((s) => s.symbol === 'Minus')!;
    expect(v.glow.some((g) => Math.hypot((g.x1 + g.x2 - minus.x1 - minus.x2) / 2, (g.y1 + g.y2 - minus.y1 - minus.y2) / 2) < 0.01)).toBe(true);
  });
  it('an anion is its own conjugate base, and an ammonium has a neutral free base', async () => {
    const o = ring([[0, 2, 8, { charge: -1 }]], [[1, 6]]), n = build([[0, 0], [0.87, 0.5, 7, { charge: 1 }]], [[0, 1]]);
    expect((await look(o.doc, { atom: o.ids[6], z: 8, form: 'base' })).views[0].doc.atoms.get(o.ids[6])!.charge).toBe(-1);
    const free = (await look(n.doc, { atom: n.ids[1], z: 7, form: 'free' })).views[0].doc;
    expect([free.atoms.get(n.ids[1])!.charge, hydrogens(free, n.ids[1])]).toEqual([0, 2]);
    expect((await look(n.doc, { atom: n.ids[1], z: 7, form: 'acid' })).views[0].doc.atoms.get(n.ids[1])!.charge).toBe(1);
  });
  it('no conjugate base of a boronic acid is made up', async () => {
    const { doc, ids } = build([[0, 0], [0.87, 0.5, 5], [0.87, 1.5, 8], [1.73, 0, 8]], [[0, 1], [1, 2], [1, 3]]);
    expect(await sitePreview(doc, { atom: ids[2], z: 8, form: 'base' }, layOut)).toBeNull();
  });
});

it('4-hydroxy-4′-nitrobiphenyl: the charge is shown on the far nitro oxygen, though more ring carbons come first', async () => {
  // Ref: the same text, ch. 8: a para nitro group takes the charge onto its oxygens, here through both rings
  const far: A[] = hexagon.map(([x, y]) => [x, y - 3]);
  const { doc, ids } = build([...hexagon, up, ...far, [0, -5, 7, { charge: 1 }], [-0.87, -5.5, 8], [0.87, -5.5, 8, { charge: -1 }]],
    [...kekule, [1, 6], [4, 8], ...kekule.map(([a, b, o]): B => [a + 7, b + 7, o]), [11, 13], [13, 14, 2], [13, 15]]);
  const v = (await look(doc, { atom: ids[6], z: 8, form: 'base', spread: true })).views;
  expect(v.length).toBeLessThanOrEqual(6);
  expect(v.map((x) => x.at)).toContain(ids[14]);
});

it('draws out a CF₃ label for the dipoles inside it', async () => {
  // trifluoroacetic acid with its CF3 typed as a label: three C–F dipoles
  const { doc, ids } = build([[0, 0, 6, { label: 'CF3' }], [0.87, 0.5], [0.87, 1.5, 8], [1.73, 0, 8]], [[0, 1], [1, 2, 2], [1, 3]]);
  const d: [number, number, number, number] = [ids[0], ids[0], 6, 9], v = (await look(doc, { atom: ids[3], z: 8, form: 'base', dipoles: [d, d, d] })).views[0];
  expect(v.dipoles).toHaveLength(3);
  expect(doc.atoms.get(ids[0])!.label).toBe('CF3');
});

it('draws a dipole beside its bond, the plus end by the positive atom', async () => {
  // fluoroacetic acid: F pulls on the carbon next to the acid
  const { doc, ids } = build([[0, 0, 9], [0.87, 0.5], [1.73, 0], [1.73, -1, 8], [2.6, 0.5, 8]], [[0, 1], [1, 2], [2, 3, 2], [2, 4]]);
  const v = (await look(doc, { atom: ids[4], z: 8, form: 'base', dipoles: [[ids[1], ids[0]]] })).views[0];
  const r = v.doc.arrows.get(v.dipoles[0])!, c = doc.atoms.get(ids[1])!, f = doc.atoms.get(ids[0])!;
  const d = (p: { x: number; y: number }, q: { x: number; y: number }) => Math.hypot(p.x - q.x, p.y - q.y);
  expect(r).toMatchObject({ dipole: true, headStyle: 'full' });
  expect(d(r.tail, c)).toBeLessThan(d(r.tail, f));
  expect(d(r.head, f)).toBeLessThan(d(r.head, c));
});

it('a label with no element of its own in the file is read as what it says', async () => {
  // methanol with its OH typed on an atom left a carbon, as a file without the element gives it
  const { doc, ids } = build([[0, 0], [0.87, 0.5, 6, { label: 'OH' }]], [[0, 1]]);
  const a = (await look(doc, { atom: ids[1], z: 8, form: 'base' })).views[0].doc.atoms.get(ids[1])!;
  expect([a.z, a.charge, a.label ?? null]).toEqual([8, -1, null]);
});

it('the signs and lone pairs drawn for the old charge do not stay on the new one', async () => {
  // ethylammonium drawn with a circled plus: its free base has a lone pair and no plus
  const { doc, ids } = build([[0, 0], [0.87, 0.5], [1.73, 0, 7, { charge: 1 }]], [[0, 1], [1, 2]]);
  doc.edit('sign', () => { chargesByAtoms(doc, plainMeasure(doc), [ids[2]]); for (const s of doc.shapes.values()) if (s.symbol === 'Plus') doc.updateShape(s.id, { symbol: 'CirclePlus' }); });
  expect([...doc.shapes.values()].map((s) => s.symbol)).toEqual(['CirclePlus']);
  const d = (await look(doc, { atom: ids[2], z: 7, form: 'free' })).views[0].doc;
  expect([...d.shapes.values()].map((s) => s.symbol)).toEqual(['LonePair']);
  // glycine with its nitrogen's lone pair shown, protonated for the acid: a plus and no pair
  const g = build([[0, 0, 7], [0.87, 0.5], [1.73, 0], [1.73, -1, 8], [2.6, 0.5, 8]], [[0, 1], [1, 2], [2, 3, 2], [2, 4]]);
  g.doc.edit('pairs', () => { drawPairs(g.doc, plainMeasure(g.doc), g.ids[0], 1); });
  const v = (await look(g.doc, { atom: g.ids[4], z: 8, form: 'base', ions: [g.ids[0]] })).views[0].doc;
  expect(v.atoms.get(g.ids[0])!.charge).toBe(1);
  expect(pairsOn(v, g.ids[0])).toEqual([]);
});

it('the dipole of a C=O inside a CO2H label is on the double bond', async () => {
  // glycolic acid with its acid typed as a label
  const { doc, ids } = build([[0, 0, 8], [0.87, 0.5], [1.73, 0, 6, { label: 'CO2H' }]], [[0, 1], [1, 2]]);
  const v = (await look(doc, { atom: ids[2], z: 8, form: 'base', dipoles: [[ids[2], ids[2], 6, 8]] })).views[0];
  expect(v.dipoles).toHaveLength(1);
  const r = v.doc.arrows.get(v.dipoles[0])!, mid = { x: (r.tail.x + r.head.x) / 2, y: (r.tail.y + r.head.y) / 2 };
  const near = [...v.doc.bonds.values()].map((b) => { const p = v.doc.atoms.get(b.a1)!, q = v.doc.atoms.get(b.a2)!; return { b, d: Math.hypot((p.x + q.x) / 2 - mid.x, (p.y + q.y) / 2 - mid.y) }; }).sort((x, y) => x.d - y.d)[0].b;
  expect(near.order).toBe(2);
});

it('a CO2⁻ label shows its carboxylate', async () => {
  const { doc, ids } = build([[0, 0], [0.87, 0.5, 6, { label: 'CO2-' }]], [[0, 1]]);
  const p = await sitePreview(doc, { atom: ids[1], z: 8, form: 'base' }, layOut);
  expect(p && charges(p.views[0])).toBe(-1);
});

it('takes the α hydrogen of an Et label on a ketone, not its CH₃', async () => {
  // no source needed: which atom becomes the carbanion (2-butanone with its ethyl typed as a label)
  const { doc, ids } = build([[0, 0], [0.87, 0.5], [0.87, 1.5, 8], [1.73, 0, 6, { label: 'Et' }]], [[0, 1], [1, 2, 2], [1, 3]]);
  const v = (await look(doc, { atom: ids[3], z: 6, form: 'base' })).views[0];
  expect(v.doc.atoms.get(v.at)!.charge).toBe(-1);
  expect(v.doc.neighbors(v.at).map((n) => n.id)).toContain(ids[1]);
});

it('takes one H⁺ off a drawn ammonium, never two', async () => {
  // no source needed: which species is drawn (ethylammonium)
  const { doc, ids } = build([[0, 0], [0.87, 0.5], [1.73, 0, 7, { charge: 1 }]], [[0, 1], [1, 2]]);
  const base = (await look(doc, { atom: ids[2], z: 7, form: 'base' })).views[0];
  expect(base.doc.atoms.get(ids[2])!.charge).toBe(0);
  expect(hydrogens(base.doc, ids[2])).toBe(2);
  const free = (await look(doc, { atom: ids[2], z: 7, form: 'free' })).views[0];
  expect(free.doc.atoms.get(ids[2])!.charge).toBe(0);
});

it('shows the N–H of a ring drawn with a circle without its H⁺', async () => {
  // no source needed: which species is drawn (pyrrole's anion, C4H4N⁻)
  const five: A[] = Array.from({ length: 5 }, (_, k): A => [0.85 * Math.cos((k * 72 + 90) * Math.PI / 180), 0.85 * Math.sin((k * 72 + 90) * Math.PI / 180), k ? 6 : 7]);
  const { doc, ids } = build(five, [[0, 1, 1.5], [1, 2, 1.5], [2, 3, 1.5], [3, 4, 1.5], [4, 0, 1.5]] as unknown as B[]);
  const v = (await look(doc, { atom: ids[0], z: 7, form: 'base' })).views[0];
  expect(charges(v)).toBe(-1);
  expect(ids.map((id) => hydrogens(v.doc, id))).toEqual([0, 1, 1, 1, 1]);
});

it.each([
  // no source needed: each is the drawn structure less one H⁺ at the oxygen asked for
  ['hydrogen sulfate', 16, 2, [0, -1]], ['dihydrogen phosphate', 15, 1, [0, 0, -1]],
] as const)('%s loses the H⁺ it has left, whichever oxygen was drawn charged', async (_name, z, oxo, rest) => {
  const around = [[0, 1], [1, 0], [0, -1], [-1, 0]];
  const orders = [...Array<2>(oxo).fill(2), ...rest.map(() => 1 as const)];
  const q = [...Array<number>(oxo).fill(0), ...rest];
  const { doc, ids } = build([[0, 0, z], ...around.map(([x, y], i): A => [x, y, 8, q[i] ? { charge: q[i] } : {}])], orders.map((o, i): B => [0, i + 1, o]));
  const v = (await look(doc, { atom: ids[1 + oxo], z: 8, form: 'base' })).views[0];
  expect(charges(v)).toBe(-2);
  expect(ids.slice(1).reduce((t, id) => t + hydrogens(v.doc, id), 0)).toBe(rest.length - 2);
});

describe('every preview is the drawn structure with one H⁺ less, or one more', () => {
  // no source needed: formulas and charges alone, counted by the engine from the drawing and from the preview
  const read = (smiles: string): Doc => {
    const flat = RDKit.get_mol(smiles), m = RDKit.get_mol(flat.get_new_coords()), j = JSON.parse(m.get_json()), { atoms, bonds = [], conformers } = j.molecules[0];
    flat.delete(); m.delete();
    return build(atoms.map((a: { z?: number; chg?: number }, i: number): A => [conformers[0].coords[i][0] / 1.5, conformers[0].coords[i][1] / 1.5, a.z ?? 6, { charge: a.chg ?? 0 }]), bonds.map((b: { bo?: 1 | 2 | 3; atoms: [number, number] }): B => [...b.atoms, b.bo ?? 1])).doc;
  };
  const made = (doc: Doc) => { const mb = toMolfile(doc, doc.atoms.keys()).molblock, m = RDKit.get_mol(mb); if (!m) throw new Error(mb); const j = JSON.parse(m.get_json()), { formula } = formulaFromJson(j); const [, h = ''] = /H(?![a-z])(\d*)/.exec(formula) ?? ['', '0']; m.delete(); return { h: h === '' ? 1 : Number(h), q: j.molecules[0].atoms.reduce((t: number, a: { chg?: number }) => t + (a.chg ?? 0), 0), rest: formula.replace(/H(?![a-z])\d*/, '').replace(/( \d+)?[+−-]$/, '').trim() }; };
  it.each(['OC(=O)c1ccccc1O', 'OS(=O)(=O)[O-]', '[O-]P(=O)(O)O', '[NH3+]c1ccccc1', '[NH4+]', 'c1cc[nH+]cc1', '[NH3+]CC(=O)[O-]', 'NCC(=O)O', 'CC(=O)CC(C)=O', 'C[N+](=O)[O-]', 'Oc1ccc([N+](=O)[O-])cc1', 'CC(N)=O',
    'c1c[nH]cn1', 'c1ccc2[nH]ccc2c1', 'NC(N)=N', 'CS(=O)(=O)O', 'CS(C)(=O)=O', 'CCS', 'C#N', 'NO', 'O=C1CCC(=O)N1', 'OC(=O)CC(O)(CC(=O)O)C(=O)O', '[O-][n+]1ccccc1'])('%s', async (smiles) => {
    const doc = read(smiles), start = made(doc);
    for (const a of doc.atoms.values()) for (const form of ['base', 'free', 'acid'] as const) for (const spread of [false, true]) {
      // (only what the list ever asks for: an oxidized sulfur or phosphorus is no site)
      if (a.z === 6 && form !== 'base' || a.z > 8 && doc.adj.get(a.id)!.length > 1) continue;
      const p = await sitePreview(doc, { atom: a.id, z: a.z, form, spread }, layOut).catch(() => null);
      for (const v of p?.views ?? []) {
        const now = made(v.doc), by = form === 'base' ? (a.charge < 0 ? 0 : -1) : form === 'free' ? (a.charge > 0 ? -1 : 0) : a.charge > 0 ? 0 : 1;
        expect({ at: a.id, form, spread, ...now }).toEqual({ at: a.id, form, spread, h: start.h + by, q: start.q + by, rest: start.rest });
      }
    }
  });
});
