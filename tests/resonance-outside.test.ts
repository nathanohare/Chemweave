// @vitest-environment jsdom
//
// What the outside reviews of Resonance Structures found: a drawn hybrid read as another compound, the
// azide ion, two different ends taken as alike, a sulfonium ylide, and two wrong answers of practice mode.
import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { Doc, type Atom } from '../src/model';
import { pairBox, symbolPin } from '../src/chem/mechanism';
import { toMolfile } from '../src/chem/molfile';
import { plainMeasure, schemeItems } from '../src/chem/reaction';
import { chargeOf, drawLewis, resonanceOf, type Resonance } from '../src/chem/resonance';
import { checkAttempt, checkRedrawn } from '../src/chem/resonance-check';
import { hybridDrawing } from '../src/chem/resonance-draw';
import { compoundLabels } from '../src/chem/scheme-layout';
import { StructureChecks } from '../src/chem/warnings';
import { selectedGroup } from '../src/chem/group-smiles';
import { toggleExplicitHydrogens } from '../src/chem/hydrogens';
import { drawResonance, placePracticeCopy } from '../src/editor/resonance-place';
import { copiedDrawing, extractDrawing } from '../src/io/extract-drawing';
import { readCml, writeCml } from '../src/io/cml';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';

vi.mock('../src/fonts', () => ({ FONT_GROUPS: [] }));
let RDKit: any;
beforeAll(async () => { window.requestAnimationFrame = () => 0; RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);

const L = new Doc().style.bondLength, C30 = Math.sqrt(3) / 2;
type A = [x: number, y: number, z?: number, more?: Partial<Atom>];
type B = [a: number, b: number, order?: number];
function build(atoms: A[], bonds: B[], doc = new Doc()) {
  const ids = doc.edit('build', () => {
    const at = atoms.map(([x, y, z = 6, more = {}]) => doc.addAtom(200 + x * L, 200 - y * L, z, more).id);
    for (const [a, b, order = 1] of bonds) doc.addBond(at[a], at[b], order);
    return at;
  });
  return { doc, ids };
}
const res = (doc: Doc): Resonance => { const r = resonanceOf(doc, doc.atoms.keys()); if (typeof r === 'string') throw new Error(r); return r; };
const smiles = (d: Doc): string => { const m = RDKit.get_mol(toMolfile(d, d.atoms.keys()).molblock); try { return m.get_smiles(); } finally { m.delete(); } };
const ring: A[] = Array.from({ length: 6 }, (_, k): A => [Math.cos((k * 60 + 30) * Math.PI / 180), Math.sin((k * 60 + 30) * Math.PI / 180)]);
const kekule: B[] = [[0, 1, 2], [1, 2], [2, 3, 2], [3, 4], [4, 5, 2], [5, 0]];
const minus = { charge: -1 }, plus = { charge: 1 };
const Y = (x: A, y: A, z: A): A[] => [[C30, 0.5, x[2], x[3]], [0, 0, y[2], y[3]], [C30, 1.5, z[2], z[3]]];
const acetate = () => build([[0, 0], [C30, 0.5], [C30, 1.5, 8], [2 * C30, 0, 8, minus]], [[0, 1], [1, 2, 2], [1, 3]]);

const COMPOUNDS: [string, () => { doc: Doc }][] = [
  ['phenoxide', () => build([...ring, [0, 2, 8, minus]], [...kekule, [1, 6]])],
  ['benzyl cation', () => build([...ring, [0, 2, 6, plus]], [...kekule, [1, 6]])],
  ['acetate', acetate],
  ['nitromethane', () => build([[0, 0], [C30, 0.5, 7, plus], [C30, 1.5, 8], [2 * C30, 0, 8, minus]], [[0, 1], [1, 2, 2], [1, 3]])],
  ['guanidinium', () => build([[0, 0, 7], [C30, 0.5], [C30, 1.5, 7, plus], [2 * C30, 0, 7]], [[0, 1], [1, 2, 2], [1, 3]])],
  ['allyl radical', () => build([[0, 0], [C30, 0.5], [2 * C30, 0, 6, { radical: 'doublet' }]], [[0, 1, 2], [1, 2]])],
  ['methyl azide', () => build([[0, 0], [C30, 0.5, 7], [C30 + 1, 0.5, 7, plus], [C30 + 2, 0.5, 7, minus]], [[0, 1], [1, 2, 2], [2, 3, 2]])],
  ['azide ion', () => build([[0, 0, 7, minus], [1, 0, 7, plus], [2, 0, 7, minus]], [[0, 1, 2], [1, 2, 2]])],
];

describe('a drawn hybrid counts as the compound it is of', () => {
  // (no source needed: the hybrid's SMILES is compared with its own structures', written by RDKit)
  it.each(COMPOUNDS)('%s: SMILES, a saved file and no warnings', (_name, make) => {
    const r = res(make().doc), d = hybridDrawing(r, r.list), back = readCdxml(writeCdxml(d, { name: 'x' })).doc;
    const wants = r.list.filter((c) => c.grade !== 'minor').map((c) => smiles(drawLewis(r, c)));
    expect(wants).toContain(smiles(d));
    expect(smiles(back)).toBe(smiles(d));
    const cml = new Doc(); cml.restoreContents(readCml(writeCml(d.contents(), 'x'))!);
    expect(smiles(cml)).toBe(smiles(d));
    for (const x of [d, back]) { const c = new StructureChecks(x); c.update(); expect([...c.atoms, ...c.bonds]).toEqual([]); }
  });

  // no source needed: which text is a compound's number
  it('Major, Minor and Hybrid under the structures are not compound numbers', () => {
    const { doc } = acetate(), r = res(doc);
    drawResonance(doc, r, r.list, { labels: true, hybrid: true }, plainMeasure);
    expect(doc.captions.size).toBeGreaterThan(2);
    expect(compoundLabels(schemeItems(doc, plainMeasure(doc)), doc, L).size).toBe(0);
  });

  // no source needed: a changed bond is that bond, and the rest of the ion stays
  it('one bond changed by hand is that bond, the rest as it was, and undo brings it back', () => {
    const r = res(acetate().doc), d = hybridDrawing(r, r.list), was = smiles(d);
    const b = [...d.bonds.values()].find((x) => x.hybrid && x.order === 1)!;
    d.edit('order', () => d.updateBond(b.id, { order: 1 }));
    expect(d.bonds.get(b.id)!.hybrid).toBeUndefined();
    expect(smiles(d)).toBe(was);
    d.undo();
    expect(d.bonds.get(b.id)!.hybrid).toBe(1.5);
  });
});

/** A hybrid drawn alone, and the id of each atom it was built from. */
const hybridOf = (x: { doc: Doc; ids: number[] }) => { const r = res(x.doc); return { d: hybridDrawing(r, r.list), ids: x.ids }; };
const shownCharge = (d: Doc) => [...d.atoms.values()].reduce((t, a) => t + (a.hideCharge ? 0 : a.charge), 0);
const propionate = () => build([[-C30, 0.5], [0, 0], [C30, 0.5], [C30, 1.5, 8], [2 * C30, 0, 8, minus]], [[0, 1], [1, 2], [2, 3, 2], [2, 4]]);

// (no source needed: each compares a hybrid with the compound it was drawn from)
describe('commands on a drawn hybrid', () => {
  it.each(COMPOUNDS)('%s: Resonance Structures and Practice read the compound, not its dashed lines', (_name, make) => {
    const r = res(make().doc), d = hybridDrawing(r, r.list), again = res(d);
    const set = (x: Resonance) => x.list.map((c) => `${c.grade} ${smiles(drawLewis(x, c))}`).sort();
    expect(set(again)).toEqual(set(r));
    const { map } = placePracticeCopy(d, again, plainMeasure);
    const copy = extractDrawing(d, { atoms: new Set(map.values()), bonds: new Set(), captions: new Set(), arrows: new Set(), shapes: new Set() });
    expect(smiles(copy)).toBe(smiles(d).split('.')[0]);
    expect([...copy.bonds.values()].some((b) => b.hybrid)).toBe(false);
  });

  it.each([['NMe2', 7, 'NMe2'], ['OMe', 8, 'OMe'], ['NH2', 7, 'NH2']])('a hybrid with a %s label is the same compound after its file is reopened', (_n, z, label) => {
    const { d } = hybridOf(build([[0, 0, 7], [C30, 0.5], [C30, 1.5, 8], [2 * C30, 0, z, { label }]], [[0, 1], [1, 2, 2], [1, 3]]));
    const back = readCdxml(writeCdxml(d, { name: 'x' })).doc;
    expect(smiles(back)).toBe(smiles(d));
    expect([...back.bonds.values()].map((b) => b.hybrid ?? 0).sort()).toEqual([...d.bonds.values()].map((b) => b.hybrid ?? 0).sort());
  });

  it('Contract Label on a carboxylate keeps the carboxylate', () => {
    const plain = propionate(), { d, ids } = hybridOf(propionate()), pick = (doc: Doc, all: number[]) => selectedGroup(doc, all.slice(2));
    expect(pick(d, ids)).toMatchObject({ smiles: (pick(plain.doc, plain.ids) as { smiles: string }).smiles });
  });

  it('a bond too many on a hybrid’s atom has a warning', () => {
    const { d, ids } = hybridOf(propionate());
    d.edit('bond', () => { const a = d.atoms.get(ids[2])!, c = d.addAtom(a.x + 5, a.y + 14); d.addBond(ids[2], c.id); });
    const c = new StructureChecks(d); c.update();
    expect(c.atoms.size).toBeGreaterThan(0);
  });

  it('only the atoms of an ion’s hybrid copied: the charge is shown on its atom, and with its brackets it is not', () => {
    const { d } = hybridOf(propionate()), none = { arrows: new Set<number>() };
    const atoms = copiedDrawing(d, { atoms: new Set(d.atoms.keys()), bonds: new Set(d.bonds.keys()), captions: new Set(), shapes: new Set(), ...none });
    const whole = copiedDrawing(d, { atoms: new Set(d.atoms.keys()), bonds: new Set(d.bonds.keys()), captions: new Set(d.captions.keys()), shapes: new Set(d.shapes.keys()), ...none });
    expect([shownCharge(atoms), shownCharge(whole), shownCharge(d)]).toEqual([-1, 0, 0]);
    expect(smiles(atoms)).toBe(smiles(d));
  });

  it('Show Explicit Hydrogens on a sulfinate’s hybrid adds the methyl’s three and no more', () => {
    const { d } = hybridOf(build([[0, 0], [C30, 0.5, 16], [C30, 1.5, 8], [2 * C30, 0, 8, minus]], [[0, 1], [1, 2, 2], [1, 3]])), was = smiles(d);
    expect(d.edit('H', () => toggleExplicitHydrogens(d, [...d.atoms.keys()])).added).toBe(3);
    const m = RDKit.get_mol(toMolfile(d, d.atoms.keys()).molblock); try { expect(RDKit.get_mol(m.remove_hs()).get_smiles()).toBe(was); } finally { m.delete(); }
  });

  it('phenoxide’s hybrid with one bond, or its oxygen’s element, changed is still the anion its brackets say', () => {
    const phenoxide = () => hybridOf(build([...ring, [0, 2, 8, minus]], [...kekule, [1, 6]])), net = (d: Doc) => [...d.atoms.values()].reduce((t, a) => t + a.charge, 0);
    const one = phenoxide(), b = one.d.bondBetween(one.ids[1], one.ids[6])!;
    one.d.edit('single', () => one.d.updateBond(b.id, { order: 1 }));
    expect(net(one.d)).toBe(-1);
    const other = phenoxide(), o = [...other.d.atoms.values()].find((a) => a.charge)!;
    other.d.edit('S', () => other.d.updateAtom(o.id, { z: 16 }));
    expect(net(other.d)).toBe(-1);
  });

  // The chemistry of a hybrid is its atoms' and bonds' own (chem/hybrid.ts), so a command can't misread it. Only what
  // draws or stores the dashed lines may look at them: a new reader is added here once it is one of those.
  it('only drawing and file code looks at a hybrid’s dashed lines', () => {
    const files = readdirSync('src', { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.ts')).map((f) => f.replace(/\\/g, '/'));
    const readers = files.filter((f) => /\basDrawn\(|\.hybrid\b/.test(readFileSync(`src/${f}`, 'utf8'))).sort();
    expect(readers).toEqual([
      'chem/cleanup.ts', // tells two looks apart
      'chem/double-bond-side.ts', // where the lines run
      'chem/hybrid.ts',
      'chem/push-electrons.ts', // takes the look off a product
      'chem/resonance-draw.ts', // draws one
      'deck/deck.ts', // tells two looks apart
      'editor/editor.ts', // a click with a bond tool, a label typed on a charged atom
      'io/cdxml-write.ts',
      'io/cdxml.ts',
      'io/extract-drawing.ts', // a copy without its brackets shows the charge
      'io/pdf-attached.ts', // (a hybrid PDF, no structure)
      'model.ts', // the look goes when the order is set
      'morph/scene.ts',
      'render/renderer.ts',
    ]);
  });
});

describe('structures the reviews missed', () => {
  const charges = (r: Resonance) => r.list.map((c) => r.frame.sites.map((_s, i) => chargeOf(r.frame, c, i)));

  // Azide ion: N⁻=N⁺=N⁻ is the major structure and N²⁻–N⁺≡N a minor one: Clayden, Greeves, Warren, Organic
  // Chemistry, 2nd ed., Oxford 2012, on azides.
  it('the azide ion has N⁻=N⁺=N⁻ as major from either drawing', () => {
    const sym = res(build([[0, 0, 7, minus], [1, 0, 7, plus], [2, 0, 7, minus]], [[0, 1, 2], [1, 2, 2]]).doc);
    const two = res(build([[0, 0, 7, { charge: -2 }], [1, 0, 7, plus], [2, 0, 7]], [[0, 1], [1, 2, 3]]).doc);
    for (const r of [sym, two]) {
      const q = charges(r), k = q.findIndex((x) => x.join() === '-1,1,-1');
      expect(r.list[k]?.grade).toBe('major');
      expect(r.list.filter((_c, i) => i !== k).map((c) => c.grade)).toContain('minor');
    }
  });

  // Urea: each nitrogen shares its lone pair with C=O, as an amide's does: Clayden et al., 2012, ch. 7.
  it.each([['a label', { label: 'NMe2' }, 7], ['a mass number', { isotope: 15 }, 7]])('two nitrogens told apart by %s each have their structure', (_n, more, z) => {
    const r = res(build(Y([0, 0, 6], [0, 0, 7], [0, 0, 8]).concat([[2 * C30, 0, z, more]]), [[0, 1], [0, 2, 2], [0, 3]]).doc);
    expect(charges(r).filter((q) => q[1] === 1)).toHaveLength(1);
    expect(charges(r).filter((q) => q[3] === 1)).toHaveLength(1);
  });

  // Dimethylsulfonium methylide is Me2S⁺–CH2⁻ or Me2S=CH2: Clayden et al., 2012, ch. 27 (sulfur ylides).
  it('Me2S=CH2 gives the ylide S⁺–C⁻', () => {
    const r = res(build([[0, 0], [C30, 0.5, 16], [C30, 1.5], [2 * C30, 0]], [[0, 1], [1, 2], [1, 3, 2]]).doc);
    expect(charges(r).slice(1)).toEqual([[0, 1, 0, -1]]);
  });
});

describe('practice', () => {
  // no source needed: electrons are counted
  it('an amide nitrogen that keeps its lone pair beside the new C=N has ten electrons', () => {
    const { doc, ids } = build([[0, 0], [C30, 0.5], [C30, 1.5, 8], [2 * C30, 0, 7]], [[0, 1], [1, 2, 2], [1, 3]]);
    const r = res(doc), map = new Map(ids.map((id) => [id, id])), n = ids[3];
    doc.edit('answer', () => {
      doc.updateBond(doc.bondBetween(ids[1], ids[2])!.id, { order: 1 }); doc.updateBond(doc.bondBetween(ids[1], n)!.id, { order: 2 });
      doc.updateAtom(ids[2], { charge: -1 }); doc.updateAtom(n, { charge: 1 });
    });
    expect(checkAttempt(r, doc, map).ok).toBe(true);
    const a = doc.atoms.get(n)!;
    doc.edit('pair', () => { const s = doc.addShape({ kind: 'symbol', symbol: 'LonePair', ...pairBox({ x: a.x, y: a.y + 0.5 * L }, { x: 0, y: 1 }) }); doc.updateShape(s.id, { pin: symbolPin(doc, s)! }); });
    expect(checkAttempt(r, doc, map)).toMatchObject({ ok: false, atoms: [n], text: expect.stringMatching(/nitrogen here has 10 electrons/) });
  });

  // no source needed: the same drawing made in another order
  it.each([[[0, 1, 2, 3]], [[0, 1, 3, 2]], [[3, 2, 1, 0]]])('the other acetate structure drawn from nothing is right, atoms drawn in the order %j', (order) => {
    const { doc } = acetate(), r = res(doc);
    const draw = (up: A, right: A, orders: [number, number]) => {
      const all: A[] = [[10, 0], [10 + C30, 0.5], up, right], at = order.map((k) => all[k]);
      const p = (k: number) => order.indexOf(k);
      return build(at, [[p(0), p(1)], [p(1), p(2), orders[0]], [p(1), p(3), orders[1]]]);
    };
    const other = draw([10 + C30, 1.5, 8, minus], [10 + 2 * C30, 0, 8], [1, 2]).doc;
    expect(checkRedrawn(r, other, other)).toMatchObject({ ok: true, match: 1 });
    const same = draw([10 + C30, 1.5, 8], [10 + 2 * C30, 0, 8, minus], [2, 1]).doc;
    expect(checkRedrawn(r, same, same)).toMatchObject({ ok: false, text: expect.stringContaining('started from') });
  });
});
