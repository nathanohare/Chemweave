// @vitest-environment jsdom
// Split Hapto Bond, and a ligand drawn with a line from the metal to each of its atoms: the ligand
// keeps the formula and the electron count it has with one bond to its middle.
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';
import { Doc, isMetalAtom, type Atom, type BondDisplay } from '../src/model';
import { TEMPLATES, freePlacement, placeTemplate } from '../src/chem/templates';
import { bondHapto, haptoEnd, joinHapto, splitHapto } from '../src/chem/hapto';
import { toMolfile } from '../src/chem/molfile';
import { hasImplicitH, implicitHydrogens } from '../src/chem/elements';
import { Editor } from '../src/editor/editor';
import { Renderer } from '../src/render/renderer';
import { countElectrons } from '../src/chem/electrons';
import { StructureChecks } from '../src/chem/warnings';
import { readCdxml } from '../src/io/cdxml';
import { writeCml } from '../src/io/cml';
import { writeCdxml } from '../src/io/cdxml-write';
import { readScene, sceneToDoc, writeCmlFile, writeKetFile, writeMolFile, writeMrvFile, type ChemFormat } from '../src/io/chem-formats';

vi.stubGlobal('ResizeObserver', class { observe() { /* no layout in jsdom */ } unobserve() { /* nor here */ } disconnect() { /* nor here */ } });
window.requestAnimationFrame = () => 0;

let RDKit: { get_mol(s: string): { get_descriptors(): string; delete(): void } };
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); });

// Masses of the most abundant isotopes: NIST, Atomic Weights and Isotopic Compositions
// (physics.nist.gov/cgi-bin/Compositions/stand_alone.pl; Wang et al., Chin. Phys. C 2017, 41, 030003).
const ISOTOPE: Record<string, number> = { H: 1.00782503, C: 12, N: 14.003074, O: 15.99491462, Si: 27.97692653, Cl: 34.96885268, Cr: 51.94050623, Fe: 55.93493633, Ru: 101.9043441, Al: 26.98153853, Pd: 105.9034804, W: 183.95093092 };
const massOf = (formula: string) => [...formula.matchAll(/([A-Z][a-z]?)(\d*)/g)].reduce((t, [, el, n]) => t + ISOTOPE[el] * Number(n || 1), 0);

function exactMass(doc: Doc, files = false): number {
  const m = RDKit.get_mol(toMolfile(doc, [...doc.atoms.keys()], '', { files }).molblock);
  try { return (JSON.parse(m.get_descriptors()) as { exactmw: number }).exactmw; } finally { m.delete(); }
}
/** The hydrogens the drawing counts on its unlabeled atoms. */
const drawnH = (doc: Doc) => [...doc.atoms.values()].filter((a) => !a.multi && !a.label && hasImplicitH(a.z))
  .reduce((t, a) => t + implicitHydrogens(a.z, doc.valenceSum(a.id), a.charge), 0);
const warnings = (doc: Doc) => { const c = new StructureChecks(doc); c.update(); return [...c.bonds.values()].flat(); };
const hapto = (doc: Doc) => [...doc.bonds.values()].filter((b) => haptoEnd(doc, b)).map((b) => b.id);
const split = (doc: Doc) => { const ids = hapto(doc); doc.edit('Split Hapto Bond', () => ids.forEach((id) => splitHapto(doc, id))); };
const electrons = (doc: Doc) => countElectrons(doc, [...doc.atoms.values()].find((a) => isMetalAtom(a))!.id)
  .map((c) => ({ dn: c.dn, l: c.l, x: c.x, z: c.z, ligands: c.ligands.map((r) => `${r.count} ${r.name} ${r.type}`).sort() }));

interface Ligand {
  n: number; orders: number | number[]; open?: boolean; metal?: number; atoms?: Record<number, Partial<Atom>>;
  /** Groups on its atoms: [element, order of the bond]. */ on?: Record<number, [number, number]>;
  /** A ring fused to its first two atoms: the orders of its new bonds. */ fused?: number[];
}
const CP = [2, 1, 2, 1, 1], ARENE = [2, 1, 2, 1, 2, 1];
/** A ring (or an open chain) and a metal, not bonded yet. */
function ligand(o: Ligand): { doc: Doc; ids: number[]; metal: number } {
  const doc = new Doc();
  let ids: number[] = [], metal = 0;
  doc.edit('Draw', () => {
    ids = Array.from({ length: o.n }, (_, i) => doc.addAtom(200 + 14 * Math.cos(i * 2 * Math.PI / o.n), 100 + 14 * Math.sin(i * 2 * Math.PI / o.n), 6, o.atoms?.[i] ?? {}).id);
    for (let i = 0; i < (o.open ? o.n - 1 : o.n); i++) doc.addBond(ids[i], ids[(i + 1) % o.n], Array.isArray(o.orders) ? o.orders[i] : o.orders);
    for (const [i, [z, order]] of Object.entries(o.on ?? {})) doc.addBond(ids[+i], doc.addAtom(300 + 20 * +i, 50, z).id, order);
    if (o.fused) {
      const chain = [ids[0], ...o.fused.slice(1).map((_, i) => doc.addAtom(400 + 14 * i, 100 + 9 * (i % 2)).id), ids[1]];
      o.fused.forEach((order, i) => doc.addBond(chain[i], chain[i + 1], order));
    }
    metal = doc.addAtom(200, 160, o.metal ?? 26).id;
  });
  return { doc, ids, metal };
}
/** The same with a line from the metal to each of its atoms. */
function onLines(o: Ligand, display: BondDisplay = 'solid', order = 1, reverse = false): Doc {
  const { doc, ids, metal } = ligand(o);
  doc.edit('Draw', () => { for (const id of ids) reverse ? doc.addBond(id, metal, order, display) : doc.addBond(metal, id, order, display); });
  return doc;
}
/** The same bonded through its middle. */
function onMiddle(o: Ligand): Doc {
  const { doc, ids, metal } = ligand(o);
  doc.edit('Draw', () => bondHapto(doc, metal, ids));
  return doc;
}

const template = (id: string) => {
  const doc = new Doc();
  doc.edit('Template', () => placeTemplate(doc, TEMPLATES.find((t) => t.id === id)!, freePlacement({ x: 200, y: 200 }, doc.style.bondLength)));
  return doc;
};

describe('Split Hapto Bond', () => {
  it('keeps the formula of each complex in the templates, drawn and saved', () => {
    const cases: [string, string][] = [
      ['ferrocene', 'C10H10Fe'], ['decamethylferrocene', 'C20H30Fe'], ['bis-benzene-cr', 'C12H12Cr'], ['arene-cr-co3', 'C9H6CrO3'], ['cymene-ru-dimer', 'C20H28Cl4Ru2'],
    ];
    for (const [id, formula] of cases) {
      const doc = template(id), h = drawnH(doc);
      expect([id, exactMass(doc).toFixed(2)]).toEqual([id, massOf(formula).toFixed(2)]);
      split(doc);
      expect(hapto(doc)).toEqual([]);
      expect([id, exactMass(doc).toFixed(2), exactMass(doc, true).toFixed(2), drawnH(doc)]).toEqual([id, massOf(formula).toFixed(2), massOf(formula).toFixed(2), h]);
    }
  });
  it('keeps the formula and the electron count of every template with a hapto bond, and gives them back when undone', () => {
    let n = 0;
    for (const t of TEMPLATES) {
      const doc = template(t.id);
      if (!hapto(doc).length || t.id === 'tebbe') continue;
      n++;
      const metal = [...doc.atoms.values()].some((a) => isMetalAtom(a));
      const now = () => [t.id, exactMass(doc).toFixed(3), drawnH(doc), metal && t.id !== 'uranocene' ? electrons(doc).map((c) => [c.dn, c.l + c.x]) : null];
      const before = now();
      split(doc);
      const eta2 = ['alkene-complex', 'ethylene', 'cod', 'nbd'].includes(t.id);
      // (an alkene becomes a metallacyclopropane, whose two bonds count as X2 for its L)
      expect(eta2 ? now().slice(0, 3) : now()).toEqual(eta2 ? before.slice(0, 3) : before);
      doc.undo();
      expect(now()).toEqual(before);
    }
    expect(n).toBeGreaterThan(40);
  });
  it('draws a split alkene as a metallacyclopropane and an alkyne as a metallacyclopropene, with their hydrogens', () => {
    for (const [order, after, formula] of [[2, 1, 'C2H4Fe'], [3, 2, 'C2H2Fe']] as const) {
      const doc = onMiddle({ n: 2, orders: [order], open: true });
      expect(exactMass(doc)).toBeCloseTo(massOf(formula), 2);
      split(doc);
      const pi = [...doc.bonds.values()].find((b) => !isMetalAtom(doc.atoms.get(b.a1)) && !isMetalAtom(doc.atoms.get(b.a2)))!;
      expect([pi.order, doc.bonds.size]).toEqual([after, 3]);
      expect(exactMass(doc)).toBeCloseTo(massOf(formula), 2);
      doc.undo();
      expect(doc.bonds.get(pi.id)!.order).toBe(order);
    }
  });
  /** Add Hapto Bond on the metal and these atoms, from the menu or with the Hapto Bond tool. */
  const join = (doc: Doc, metal: number, ids: number[], tool = false) => {
    if (tool) { doc.edit('Add Hapto Bond', () => joinHapto(doc, metal, ids)); return; }
    const ed = new Editor(doc, new Renderer(document.createElement('canvas'), document.createElement('canvas')), document.createElement('div'));
    ed.paused = true;
    for (const id of [metal, ...ids]) ed.sel.atoms.add(id);
    ed.bondMetalToRing();
  };
  it('is taken back by Add Hapto Bond: the alkene has its double bond again', () => {
    for (const tool of [false, true]) {
      const { doc, ids, metal } = ligand({ n: 2, orders: [2], open: true });
      doc.edit('Draw', () => bondHapto(doc, metal, ids));
      split(doc);
      join(doc, metal, ids, tool);
      expect([hapto(doc).length, doc.bondBetween(ids[0], ids[1])!.order]).toEqual([1, 2]);
      expect(exactMass(doc)).toBeCloseTo(massOf('C2H4Fe'), 2);
    }
  });
  it('gives an alkyne its triple bond back, with its hydrogens: on one metal, on two, with groups, on a nitrile', () => {
    for (const tool of [false, true]) {
      const { doc, ids, metal } = ligand({ n: 2, orders: [3], open: true, metal: 74 });
      doc.edit('Draw', () => bondHapto(doc, metal, ids));
      split(doc);
      join(doc, metal, ids, tool);
      expect([hapto(doc).length, doc.bondBetween(ids[0], ids[1])!.order]).toEqual([1, 3]);
      expect(exactMass(doc)).toBeCloseTo(massOf('C2H2W'), 2);
      expect(drawnH(doc)).toBe(2);
    }
    // a second metal on the same alkyne, as in Co2(CO)6(C2H2)
    const two = ligand({ n: 2, orders: [3], open: true });
    const other = two.doc.edit('Draw', () => { const m = two.doc.addAtom(200, 40, 26).id; for (const x of [two.metal, m]) bondHapto(two.doc, x, two.ids); return m; });
    split(two.doc);
    for (const m of [two.metal, other]) { join(two.doc, m, two.ids); expect(drawnH(two.doc)).toBe(2); }
    expect([hapto(two.doc).length, two.doc.bondBetween(two.ids[0], two.ids[1])!.order]).toEqual([2, 3]);
    // but-2-yne and acetonitrile
    for (const o of [{ on: { 0: [6, 1], 1: [6, 1] } }, { atoms: { 1: { z: 7 } }, on: { 0: [6, 1] } }] as Partial<Ligand>[]) {
      const { doc, ids, metal } = ligand({ n: 2, orders: [3], open: true, ...o });
      doc.edit('Draw', () => bondHapto(doc, metal, ids));
      const h = drawnH(doc);
      split(doc);
      join(doc, metal, ids);
      expect([doc.bondBetween(ids[0], ids[1])!.order, drawnH(doc)]).toEqual([3, h]);
    }
  });
  it('Add Hapto Bond raises no other bond: a double bond between CH2 labels or full carbons, one of a split ring, the nitrogens of a hydrazine', () => {
    const cases: { doc: Doc; metal: number; pair: number[]; order: number }[] = [];
    for (const o of [{ atoms: { 0: { label: 'CH2' }, 1: { label: 'CH2' } } }, { atoms: { 0: { label: 'CHPh' }, 1: { label: 'CHPh' } } }, { on: { 0: [8, 2] } }] as Partial<Ligand>[]) {
      const ene = ligand({ n: 2, orders: [2], open: true, ...o });
      ene.doc.edit('Draw', () => { for (const id of ene.ids) ene.doc.addBond(ene.metal, id); });
      cases.push({ doc: ene.doc, metal: ene.metal, pair: ene.ids, order: 2 });
    }
    const cp = ligand({ n: 5, orders: CP });
    cp.doc.edit('Draw', () => bondHapto(cp.doc, cp.metal, cp.ids));
    split(cp.doc);
    cases.push({ doc: cp.doc, metal: cp.metal, pair: [cp.ids[0], cp.ids[1]], order: 2 }, { doc: cp.doc, metal: cp.metal, pair: [cp.ids[1], cp.ids[2]], order: 1 });
    const n = ligand({ n: 4, orders: 1, open: true, atoms: { 1: { z: 7 }, 2: { z: 7 } } });
    n.doc.edit('Draw', () => { for (const i of [1, 2]) { n.doc.addBond(n.metal, n.ids[i]); n.doc.addBond(n.ids[i], n.doc.addAtom(150, 40 * i).id); } });
    cases.push({ doc: n.doc, metal: n.metal, pair: [n.ids[1], n.ids[2]], order: 1 });
    for (const c of cases) { join(c.doc, c.metal, c.pair); expect(c.doc.bondBetween(c.pair[0], c.pair[1])!.order).toBe(c.order); }
  });
  it('keeps the formula beside an atom with a bond of its own to the metal: a tuck-in cyclopentadienyl, an alkyne and its CH2', () => {
    for (const orders of [CP, 1.5]) {
      const { doc, ids, metal } = ligand({ n: 5, orders, on: { 0: [6, 1] } });
      const ch2 = [...doc.atoms.values()].find((a) => a.id !== metal && !ids.includes(a.id))!.id;
      doc.edit('Draw', () => { bondHapto(doc, metal, ids); doc.addBond(metal, ch2); });
      expect(exactMass(doc)).toBeCloseTo(massOf('C6H6Fe'), 2);
      split(doc);
      expect(exactMass(doc)).toBeCloseTo(massOf('C6H6Fe'), 2);
      expect(drawnH(doc)).toBe(6);
    }
    const yne = ligand({ n: 3, orders: [3, 1], open: true });
    yne.doc.edit('Draw', () => { bondHapto(yne.doc, yne.metal, yne.ids.slice(0, 2)); yne.doc.addBond(yne.metal, yne.ids[2]); });
    expect(exactMass(yne.doc)).toBeCloseTo(massOf('C3H3Fe'), 2);
    split(yne.doc);
    expect(exactMass(yne.doc)).toBeCloseTo(massOf('C3H3Fe'), 2);
    expect(drawnH(yne.doc)).toBe(3);
  });
  it('gives partial bonds, which take no hydrogen, where a line would take one: an agostic C–H, two atoms of a benzene ring', () => {
    const cases: [Doc, string][] = [];
    const agostic = ligand({ n: 2, orders: [1], open: true, atoms: { 1: { z: 1 } } });
    agostic.doc.edit('Draw', () => bondHapto(agostic.doc, agostic.metal, agostic.ids));
    cases.push([agostic.doc, 'CH4Fe']);
    for (const orders of [1.5, ARENE]) {
      const { doc, ids, metal } = ligand({ n: 6, orders, metal: 24 });
      doc.edit('Draw', () => bondHapto(doc, metal, [ids[1], ids[2]]));
      cases.push([doc, 'C6H6Cr']);
    }
    for (const [doc, formula] of cases) {
      expect(exactMass(doc)).toBeCloseTo(massOf(formula), 2);
      split(doc);
      expect(exactMass(doc)).toBeCloseTo(massOf(formula), 2);
      expect(hapto(doc)).toEqual([]);
    }
    // (the metal still has their pair: the covalent bond classification's L; M. L. H. Green, J. Organomet. Chem. 1995, 500, 127)
    for (const [doc] of cases) expect(electrons(doc)).toEqual([expect.objectContaining({ l: 1, x: 0 })]);
  });
  it('keeps the formula of a ring that is on a second metal too, by a bond of one of its carbons', () => {
    // no source needed: a phenyl C6H5 and a cyclopentadienyl C5H4 less the hydrogen the second metal replaces
    for (const [o, z, formula] of [[{ n: 6, orders: ARENE, metal: 24 }, 46, 'C6H5CrPd'], [{ n: 5, orders: CP }, 46, 'C5H4FePd'], [{ n: 5, orders: CP }, 13, 'C5H4AlFe']] as const) {
      const { doc, ids, metal } = ligand({ ...o, orders: [...o.orders] });
      doc.edit('Draw', () => { bondHapto(doc, metal, ids); doc.addBond(ids[0], doc.addAtom(260, 100, z).id, 1); });
      const was = exactMass(doc);
      expect([formula, was.toFixed(2)]).toEqual([formula, massOf(formula).toFixed(2)]);
      split(doc);
      expect([formula, exactMass(doc).toFixed(2)]).toEqual([formula, was.toFixed(2)]);
    }
  });
  it('gives the metal the electrons it had, split at a C–H on a full carbon, an H2 or an Si–H', () => {
    const cases = [
      ligand({ n: 2, orders: [1], open: true, metal: 74, atoms: { 0: { z: 1 }, 1: { z: 1 } } }),
      ligand({ n: 2, orders: [1], open: true, metal: 74, atoms: { 0: { z: 14 }, 1: { z: 1 } }, on: { 0: [6, 1] } }),
      ligand({ n: 2, orders: [1], open: true, metal: 22, atoms: { 1: { z: 1 } }, on: { 0: [6, 1] } }),
    ];
    // (three groups on the Si and the C, so neither has a hydrogen left to lose)
    for (const c of cases.slice(1)) c.doc.edit('Groups', () => { for (const x of [320, 340]) c.doc.addBond(c.ids[0], c.doc.addAtom(x, 90).id, 1); });
    for (const { doc, ids, metal } of cases) {
      doc.edit('Draw', () => bondHapto(doc, metal, ids));
      const was = electrons(doc);
      split(doc);
      expect(electrons(doc)).toEqual(was);
    }
  });
  it('keeps the metal bonded to each atom in the structure the 3-D model is built from', () => {
    const doc = onLines({ n: 5, orders: CP });
    const block = toMolfile(doc, [...doc.atoms.keys()], '', { coordination: true }).molblock;
    // (type 9: a coordination bond, BIOVIA CTfile formats)
    expect(block.match(/^[ \d]{6} {2}9 /gm)?.length).toBe(5);
  });
  it('is taken back by a drag with the Hapto Bond tool from the metal to the bond\'s middle', () => {
    const { doc, ids, metal } = ligand({ n: 2, orders: [2], open: true, metal: 78 });
    doc.edit('Draw', () => bondHapto(doc, metal, ids));
    const was = electrons(doc);
    split(doc);
    const ed = new Editor(doc, new Renderer(document.createElement('canvas'), document.createElement('canvas')), document.createElement('div'));
    ed.paused = true;
    const at = (id: number) => { const a = doc.atoms.get(id)!; return { x: a.x, y: a.y }; }, p = at(ids[0]), q = at(ids[1]);
    doc.edit('Drag', () => (ed as unknown as { dragHapto(d: object, p: object): void }).dragHapto({ start: at(metal) }, { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 }));
    expect([hapto(doc).length, doc.bondBetween(ids[0], ids[1])!.order, doc.bondBetween(metal, ids[0])]).toEqual([1, 2, undefined]);
    expect(electrons(doc)).toEqual(was);
  });
  it('Add Hapto Bond on two atoms of a ring on lines raises no bond, whichever way the lines were drawn', () => {
    for (const reverse of [false, true]) {
      const doc = onLines({ n: 6, orders: ARENE, metal: 24 }, 'solid', 1, reverse), metal = [...doc.atoms.values()].find((a) => isMetalAtom(a))!.id, ids = [...doc.atoms.keys()].filter((id) => id !== metal);
      doc.edit('Add Hapto Bond', () => joinHapto(doc, metal, [ids[1], ids[2]]));
      expect([reverse, doc.bondBetween(ids[1], ids[2])!.order]).toEqual([reverse, 1]);
    }
  });
});

describe('a five-membered ring with a lone pair on its heteroatom', () => {
  const rings: [string, Partial<Atom>, string][] = [['thiophene', { z: 16 }, 'C4H4SCr'], ['furan', { z: 8 }, 'C4H4OCr'], ['pyrrole', { z: 7, label: 'NH' }, 'C4H5NCr']];
  it('gives the metal three pairs, as an arene does, through its middle and on lines', () => {
    // (covalent bond classification: a neutral six-electron ligand is L3; M. L. H. Green, J. Organomet. Chem. 1995, 500, 127)
    for (const [name, atom] of rings) for (const make of [onMiddle, onLines]) {
      expect([name, electrons(make({ n: 5, orders: [1, 2, 1, 2, 1], atoms: { 0: atom }, metal: 24 }))]).toEqual([name, [expect.objectContaining({ l: 3, x: 0 })]]);
    }
  });
  it('is still pyrrole once saved on lines and opened again', () => {
    const doc = onLines({ n: 5, orders: [1, 2, 1, 2, 1], atoms: { 0: { z: 7, label: 'NH' } }, metal: 24 });
    for (const [format, text] of [['mol', writeMolFile(doc).text], ['cml', writeCmlFile(doc).text]] as const) {
      expect([format, exactMass(sceneToDoc(readScene(format, text)!, doc.style).doc).toFixed(2)]).toEqual([format, massOf('C4H5NCr').toFixed(2)]);
    }
    // (and a pyrrolyl a pyrrolyl)
    const anion = onLines({ n: 5, orders: [1, 2, 1, 2, 1], atoms: { 0: { z: 7 } } });
    for (const [format, text] of [['mol', writeMolFile(anion).text], ['cml', writeCmlFile(anion).text]] as const) {
      expect([format, exactMass(sceneToDoc(readScene(format, text)!, anion.style).doc).toFixed(2)]).toEqual([format, massOf('C4H4NFe').toFixed(2)]);
    }
  });
});

describe('a ligand with a line from the metal to each of its atoms', () => {
  const label = (text: string) => Object.fromEntries([0, 1, 2, 3, 4].map((i) => [i, { label: text }]));
  const cases: [string, Ligand, string][] = [
    ['C5H4CH3', { n: 5, orders: CP, on: { 0: [6, 1] } }, 'C6H7Fe'], ['C5H4CH3, aromatic', { n: 5, orders: 1.5, on: { 0: [6, 1] } }, 'C6H7Fe'],
    ['five CMe labels', { n: 5, orders: CP, atoms: label('CMe') }, 'C10H15Fe'], ['five CH labels', { n: 5, orders: CP, atoms: label('CH') }, 'C5H5Fe'],
    ['a CSiMe3 label', { n: 5, orders: CP, atoms: { 0: { label: 'CSiMe3' } } }, 'C8H13SiFe'],
    ['indenyl', { n: 5, orders: 1.5, fused: [1.5, 1.5, 1.5, 1.5, 1.5] }, 'C9H7Fe'],
    ['benzene', { n: 6, orders: ARENE, metal: 24 }, 'C6H6Cr'], ['benzene, aromatic', { n: 6, orders: 1.5, metal: 24 }, 'C6H6Cr'],
    ['naphthalene', { n: 6, orders: ARENE, metal: 24, fused: [1, 2, 1, 2, 1] }, 'C10H8Cr'],
    ['cyclobutadiene', { n: 4, orders: [2, 1, 2, 1] }, 'C4H4Fe'], ['cyclooctatetraene', { n: 8, orders: [2, 1, 2, 1, 2, 1, 2, 1] }, 'C8H8Fe'],
    ['azulene, by its seven-ring', { n: 7, orders: [1, 2, 1, 2, 1, 2, 1], fused: [2, 1, 2, 1] }, 'C10H8Fe'],
    ['an allyl with a CH3', { n: 3, orders: [2, 1], open: true, on: { 1: [6, 1] } }, 'C4H7Fe'], ['butadiene', { n: 4, orders: [2, 1, 2], open: true }, 'C4H6Fe'],
    ['pyrrolyl', { n: 5, orders: [1, 2, 1, 2, 1], atoms: { 0: { z: 7 } } }, 'C4H4NFe'], ['pyridine', { n: 6, orders: ARENE, atoms: { 0: { z: 7 } } }, 'C5H5NFe'],
  ];
  it('has the formula it has bonded through its middle, drawn, saved and opened from CDXML', () => {
    for (const [name, o, formula] of cases) {
      const lines = onLines(o), middle = onMiddle(o), mass = massOf(formula).toFixed(2);
      expect([name, exactMass(middle).toFixed(2)]).toEqual([name, mass]);
      expect([name, exactMass(lines).toFixed(2), exactMass(lines, true).toFixed(2), drawnH(lines)]).toEqual([name, mass, mass, drawnH(middle)]);
      expect([name, exactMass(readCdxml(writeCdxml(lines)).doc).toFixed(2)]).toEqual([name, mass]);
    }
  });
  it('has it, and its lines, saved as a molfile, MRV, CML or KET file and opened', () => {
    const files: [ChemFormat, (doc: Doc) => string][] = [['mol', (d) => writeMolFile(d).text], ['mol', (d) => writeMolFile(d, '', { v3000: true }).text], ['mrv', (d) => writeMrvFile(d).text], ['cml', (d) => writeCmlFile(d).text], ['ket', (d) => writeKetFile(d).text]];
    for (const [name, o, formula] of cases.filter(([n]) => ['C5H4CH3', 'benzene', 'butadiene', 'an allyl with a CH3'].includes(n))) for (const [format, write] of files) {
      const doc = onLines(o), opened = sceneToDoc(readScene(format, write(doc))!, doc.style).doc;
      expect([name, format, exactMass(opened).toFixed(2), opened.bonds.size]).toEqual([name, format, massOf(formula).toFixed(2), doc.bonds.size]);
    }
  });
  it('has it with dative, ionic, hydrogen, dashed and partial lines too, whichever way they were drawn', () => {
    const looks: [BondDisplay, number][] = [['dative', 1], ['ionic', 1], ['hydrogen', 1], ['dashed', 1], ['solid', 0.5]];
    for (const [display, order] of looks) for (const reverse of [false, true]) {
      const doc = onLines({ n: 5, orders: CP }, display, order, reverse);
      for (const files of [false, true]) expect([display, reverse, files, exactMass(doc, files).toFixed(2)]).toEqual([display, reverse, files, massOf('C5H5Fe').toFixed(2)]);
      expect(drawnH(doc)).toBe(5);
    }
  });
  it('has it where a Cp ring is drawn with its charge', () => {
    for (const orders of [1.5, CP]) {
      const doc = onLines({ n: 5, orders, atoms: { 4: { charge: -1 } } });
      expect([exactMass(doc).toFixed(2), exactMass(doc, true).toFixed(2), drawnH(doc)]).toEqual([massOf('C5H5Fe').toFixed(2), massOf('C5H5Fe').toFixed(2), 5]);
    }
  });
  it('gives the metal the electrons it gives bonded through its middle', () => {
    for (const [name, o] of cases) if (!o.atoms || o.n !== 5) expect([name, electrons(onLines(o))]).toEqual([name, electrons(onMiddle(o))]);
    // (Cp is L2X, benzene L3, an allyl LX: Green, J. Organomet. Chem. 1995, 500, 127)
    const types = (o: Ligand) => electrons(onLines(o))[0].ligands;
    expect([types({ n: 5, orders: CP }), types({ n: 6, orders: ARENE }), types({ n: 3, orders: [2, 1], open: true })])
      .toEqual([['1 η⁵-C₅ ring L2X'], ['1 η⁶-arene L3'], ['1 η³-allyl LX']]);
  });
  it('leaves a metallacycle and a metallacyclopropene as drawn, with bonds of their own', () => {
    // (a ferracyclopentene, Fe on both ends of but-2-ene-1,4-diyl; a ferracyclopropene: each line takes a hydrogen's place)
    const five = ligand({ n: 4, orders: [1, 2, 1], open: true });
    five.doc.edit('Draw', () => { for (const i of [0, 3]) five.doc.addBond(five.metal, five.ids[i]); });
    expect(exactMass(five.doc)).toBeCloseTo(massOf('C4H6Fe'), 2);
    expect(exactMass(onLines({ n: 2, orders: [2], open: true }))).toBeCloseTo(massOf('C2H2Fe'), 2);
    expect(electrons(five.doc)[0].x).toBe(2);
  });
  it('leaves the open face of a boron cage as drawn, each boron with its own hydrogen', () => {
    // (a square of BH under a boron, joined to one another: no π-ligand, so nothing in it changes)
    const { doc, ids, metal } = ligand({ n: 4, orders: 1, atoms: { 0: { z: 5 }, 1: { z: 5 }, 2: { z: 5 }, 3: { z: 5 } } });
    const top = doc.edit('Draw', () => { const t = doc.addAtom(200, 100, 5).id; for (const id of ids) doc.addBond(t, id); return t; });
    const before = ids.map((id) => doc.valenceSum(id));
    doc.edit('Draw', () => { for (const id of ids) doc.addBond(metal, id); });
    expect([before, doc.haptoWritten(ids[0])?.spokes.size ?? 0, doc.degree(top)]).toEqual([[3, 3, 3, 3], 0, 4]);
  });
  it('is not made of a phenyl on a solid bond and contacts drawn to the carbons beside it', () => {
    for (const display of ['dative', 'ionic', 'hydrogen'] as const) {
      const { doc, ids, metal } = ligand({ n: 6, orders: ARENE });
      doc.edit('Draw', () => { doc.addBond(metal, ids[0]); for (const i of [1, 5]) doc.addBond(metal, ids[i], 1, display); });
      expect(drawnH(doc)).toBe(5);
    }
  });
  it('keeps the hydrogens on the boron and nitrogen of a 1,2-azaborine', () => {
    const doc = onLines({ n: 6, orders: [1, 1, 2, 1, 2, 1], atoms: { 0: { z: 5 }, 1: { z: 7 } }, metal: 24 });
    expect(drawnH(doc)).toBe(6);
    expect(exactMass(doc)).toBeCloseTo(exactMass(onMiddle({ n: 6, orders: [1, 1, 2, 1, 2, 1], atoms: { 0: { z: 5 }, 1: { z: 7 } }, metal: 24 })), 3);
  });
  it('has its hydrogens stated in CML, and no CH label once opened from CML or a molfile', () => {
    for (const o of [{ n: 5, orders: CP }, { n: 5, orders: 1.5 }, { n: 6, orders: ARENE, metal: 24 }]) {
      const doc = onLines(o), cml = writeCml(doc.contents(), 'x');
      const stated = [...cml.matchAll(/<[^>]*elementType="C"[^>]*>/g)].map(([tag]) => /hydrogenCount="(\d)"/.exec(tag)?.[1]);
      // (a Cp's circled ring too: it is written with its double bonds and its charge, as one on a hapto bond is; coordinators #2061)
      expect(stated).toEqual(Array(o.n).fill('1'));
      for (const [format, text] of [['cml', writeCmlFile(doc).text], ['mol', writeMolFile(doc).text]] as const) {
        const back = sceneToDoc(readScene(format, text)!, doc.style).doc;
        expect([...back.atoms.values()].filter((a) => a.z === 6 && a.label)).toEqual([]);
      }
    }
  });
  it('has no warning about its aromatic bonds where they are right', () => {
    const lines = (o: Ligand) => warnings(onLines(o));
    for (const [, o] of cases) if (o.orders === 1.5) expect(lines(o)).toEqual([]);
    expect(lines({ n: 3, orders: 1.5, open: true, on: { 1: [6, 1] } })).toEqual([]);
  });
});
