// @vitest-environment jsdom
//
// Small faults in oxides drawn with an arrow, hapto bonds split into lines, circled carbenes, and repeat brackets beside
// Clean Up, Flip and Paste (coordinators #1853).
//
// Formulas are from PubChem: nitromethane CH3NO2 (CID 6375), N,N-dimethylethylamine oxide C4H11NO by the valences of
// amine oxides (IUPAC Red Book 2005, IR-4.6: R3N→O is R3N⁺–O⁻), propane C3H8 (CID 6334), ferrocene C10H10Fe (CID 7611),
// 1,3-dimethylimidazol-2-ylidene C5H8N2 (no source needed: 1,3-dimethylimidazolium, C5H9N2⁺, without the H⁺ of its C2).

import { writeCdxml } from '../src/io/cdxml-write';
import { inPlaceSmiles, oneBondSmiles } from '../src/chem/expand';
import { beforeAll, describe, expect, it, onTestFinished, vi } from 'vitest';
vi.mock('../src/fonts', () => ({ FONT_GROUPS: [] }));
import { createRequire } from 'node:module';
import { Doc, PARTIAL, type Atom, type Bond, type BondDisplay } from '../src/model';
import { bondHapto, haptoEnd, joinHapto, splitHapto } from '../src/chem/hapto';
import { toMolfile } from '../src/chem/molfile';
import { formulaFromJson } from '../src/chem/formula';
import { countElectrons } from '../src/chem/electrons';
import { StructureChecks } from '../src/chem/warnings';
import { bondStereoText } from '../src/chem/stereo';
import { pairCount } from '../src/chem/lone-pairs';
import { plainMeasure } from '../src/chem/reaction';
import { bracketsAround, paintedBox } from '../src/objects';
import { writeCml } from '../src/io/cml';
import { Editor } from '../src/editor/editor';
import { Renderer } from '../src/render/renderer';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);

type AtomSpec = number | [number, Partial<Atom>];
type BondSpec = [number, number, number?, BondDisplay?, Partial<Bond>?];
/** Atoms (an element, or one with what else it has) at these places or along a zigzag, and their bonds by position in the list. */
function draw(atoms: AtomSpec[], bonds: BondSpec[], at?: [number, number][]): { doc: Doc; ids: number[] } {
  const doc = new Doc();
  let ids: number[] = [];
  doc.edit('Draw', () => {
    ids = atoms.map((a, i) => {
      const [z, more] = Array.isArray(a) ? a : [a, {}], [x, y] = at?.[i] ?? [100 + 14 * i, 100 + 8 * (i % 2)];
      return doc.addAtom(x, y, z, more).id;
    });
    for (const [p, q, order, display, more] of bonds) doc.addBond(ids[p], ids[q], order ?? 1, display ?? 'solid', more ?? {});
  });
  return { doc, ids };
}
const circle = (n: number, x: number, y: number): [number, number][] => Array.from({ length: n }, (_, i) => [x + 14 * Math.cos(2 * Math.PI * i / n), y + 14 * Math.sin(2 * Math.PI * i / n)]);
/** The bonds of a ring drawn with a circle, its first atom number `from`. */
const circled = (n: number, from = 0): BondSpec[] => Array.from({ length: n }, (_, i) => [from + i, from + (i + 1) % n, 1.5, 'solid', { circle: true }]);
/** What the chemistry engine reads the drawing as: its formula, and how many molecules it is. */
function engine(doc: Doc): string {
  const m = RDKit.get_mol(toMolfile(doc, doc.atoms.keys()).molblock);
  if (!m) return 'refused';
  try { return `${formulaFromJson(m.get_json()).formula} ${m.get_smiles().split('.').length}`; } finally { m.delete(); }
}
const checks = (doc: Doc) => { const c = new StructureChecks(doc); c.update(); return c; };
const ligands = (doc: Doc, metal: number) => countElectrons(doc, metal).flatMap((c) => c.ligands.map((r) => `${r.name} ${r.type}`));

/** An editor on an empty page (the test page has no canvas: text is measured as five points a character). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function editor(): { doc: Doc; ed: any } {
  const noop = () => undefined;
  const ctx: unknown = new Proxy({}, {
    get: (_t, k) => (k === 'measureText' ? (t: string) => ({ width: t.length * 5, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 }) : k === 'getTransform' ? () => new DOMMatrix() : noop),
    set: () => true,
  });
  const proto = HTMLCanvasElement.prototype as unknown as { getContext: () => unknown };
  const was = proto.getContext;
  proto.getContext = () => ctx;
  window.requestAnimationFrame = () => 0;
  const doc = new Doc(), scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
  host.append(scene, overlay);
  document.body.append(host);
  overlay.setPointerCapture = noop;
  onTestFinished(() => { proto.getContext = was; host.remove(); });
  const ed = new Editor(doc, new Renderer(scene, overlay), host);
  Object.assign(ed, { measure: () => plainMeasure(doc), fullMeasure: () => plainMeasure(doc) });
  Object.assign(ed.r.view, { ox: 0, oy: 0, scale: 1 });
  return { doc, ed };
}

describe('an oxide drawn with an arrow from an atom inside a label', () => {
  it('is one molecule, the amine oxide or sulfoxide', () => {
    // (CH3–CH2N(CH3)2→O and CH3–CH2SCH3→O; ethyl methyl sulfoxide is C3H8OS)
    for (const [label, at, formula] of [['CH2NMe2', 3, 'C4H11NO 1'], ['CH2N(CH3)2', 3, 'C4H11NO 1'], ['CH2SCH3', 3, 'C3H8OS 1']] as const) {
      const { doc } = draw([6, [6, { label }], 8], [[0, 1], [1, 2, 1, 'dative', { beginAttach: at }]]);
      expect(engine(doc), label).toBe(formula);
    }
  });
  it('is read when the label\'s other bond is at its CH2, not at the atom of the arrow', () => {
    // (no source needed: ethyldimethylamine oxide by its atoms, and ethyldiphenylphosphine oxide)
    for (const [label, formula] of [['NMe2CH2', 'C4H11NO 1'], ['PPh2CH2', 'C14H15OP 1']] as const) {
      expect(engine(draw([6, [6, { label }], 8], [[0, 1, 1, 'solid', { endAttach: 4 }], [1, 2, 1, 'dative']]).doc), label).toBe(formula);
    }
  });
  it('starts from the label\'s nitrogen, phosphorus or sulfur when attached to no letter and the first atom is a carbon', () => {
    // (no source needed: ethyldimethylamine oxide, ethyldiphenylphosphine oxide and ethyl methyl sulfoxide by their atoms)
    for (const [label, formula, z] of [['Me2NCH2', 'C4H11NO 1', 7], ['Ph2PCH2', 'C14H15OP 1', 15], ['CH2NMe2', 'C4H11NO 1', 7], ['MeSCH2', 'C3H8OS 1', 16]] as const) {
      const { doc } = draw([6, [6, { label }], 8], [[0, 1], [1, 2, 1, 'dative']]);
      expect(engine(doc), label).toBe(formula);
      // (in a ChemDraw XML file the bond to the outside meets that atom too)
      const xml = writeCdxml(doc), node = [...xml.matchAll(/<n [^>]*>/g)].find((n) => n[0].includes(` Element="${z}"`)), id = / id="(\d+)"/.exec(node?.[0] ?? '')?.[1];
      expect([...xml.matchAll(/<b [^>]*>/g)].filter((b) => b[0].includes(` B="${id}"`) || b[0].includes(` E="${id}"`)).length, label).toBe(z === 16 ? 3 : 4);
    }
    // (no pair to give in a methoxycarbonylmethyl: still no oxide)
    const { doc } = draw([6, [6, { label: 'MeO2CCH2' }], 8], [[0, 1], [1, 2, 1, 'dative']]);
    expect(engine(doc)).toMatch(/ 2$/);
  });
  it('is not drawn out by Expand Label, which would leave the oxygen on the carbon', () => {
    const { doc } = draw([17, [6, { label: 'Me2NCH2' }], 8], [[0, 1], [1, 2, 1, 'dative']]), atom = [...doc.atoms.values()].find((a) => a.label)!;
    expect(inPlaceSmiles(doc, atom)).toBeNull();
    const alone = draw([[6, { label: 'Me2NCH3' }], 8], [[0, 1, 1, 'dative']]);
    expect(oneBondSmiles(alone.doc, [...alone.doc.atoms.values()].find((a) => a.label)!)?.startsWith('C') ?? false).toBe(false);
  });
  it('has its charge on the atom the arrow starts from, not the label\'s first', () => {
    const { doc } = draw([6, [7, { label: 'NHCH2CH2SCH3' }], 8], [[0, 1], [1, 2, 1, 'dative', { beginAttach: 8 }]]);
    const m = RDKit.get_mol(toMolfile(doc, doc.atoms.keys()).molblock);
    try { expect(m.get_smiles()).toContain('[S+]'); } finally { m.delete(); }
  });
  it('is read at each of two nitrogens of one label', () => {
    // (CH3–CH2N(CH3)CH2N(CH3)2 with an oxygen on each N: C6H16N2O2 by its atoms)
    const { doc } = draw([6, [6, { label: 'CH2NMeCH2NMe2' }], 8, 8], [[0, 1], [1, 2, 1, 'dative', { beginAttach: 3 }], [1, 3, 1, 'dative', { beginAttach: 9 }]]);
    expect(engine(doc)).toBe('C6H16N2O2 1');
  });
  it('is not read where that atom has no pair for an oxide, as an ether\'s oxygen', () => {
    const { doc } = draw([6, [6, { label: 'CH2OCH3' }], 8], [[0, 1], [1, 2, 1, 'dative', { beginAttach: 3 }]]);
    expect(engine(doc)).toMatch(/ 2$/);
  });
});

describe('a nitro group drawn as an NO label with an arrow to an oxygen', () => {
  it('is nitromethane, as with the N=O drawn out', () => {
    for (const label of ['NO', 'N(O)']) expect(engine(draw([6, [7, { label }], 8], [[0, 1], [1, 2, 1, 'dative']]).doc), label).toBe('CH3NO2 1');
    expect(engine(draw([6, 7, 8, 8], [[0, 1], [1, 2, 2], [1, 3, 1, 'dative']]).doc)).toBe('CH3NO2 1');
  });
});

describe('a phosphine oxide drawn with an arrow, its oxygen on a metal by a plain line', () => {
  const oxide = (order: number, display: BondDisplay) => draw([15, 6, 6, 6, 8, 28], [[0, 1], [0, 2], [0, 3], [0, 4, order, display], [4, 5]], [[100, 100], [90, 90], [90, 110], [100, 120], [114, 100], [128, 100]]);
  it('is the phosphine oxide giving the metal a lone pair, not a hydroxide', () => {
    const arrow = oxide(1, 'dative'), double = oxide(2, 'solid');
    // (no source needed: trimethylphosphine oxide, (CH3)3PO, and one Ni)
    expect(engine(arrow.doc)).toBe('C3H9NiOP 1');
    expect(engine(arrow.doc)).toBe(engine(double.doc));
    expect(ligands(arrow.doc, arrow.ids[5])).toEqual(['O L']);
    expect([...checks(arrow.doc).atoms.values()].flat()).toEqual([]);
  });
  it('is that with its oxygen or sulfur typed as a label too, on nickel and on aluminum', () => {
    // (no source needed: the same drawing with the letter typed has the same formula and count)
    const on = (more: Partial<Atom>, z: number) => draw([15, 6, 6, 6, [8, more], z, ...(z === 13 ? [17, 17, 17] : [])], [[0, 1], [0, 2], [0, 3], [0, 4, 1, 'dative'], [4, 5], ...(z === 13 ? [[5, 6], [5, 7], [5, 8]] as BondSpec[] : [])]);
    for (const z of [28, 13]) expect(engine(on({ label: 'O' }, z).doc)).toBe(engine(on({}, z).doc));
    expect(engine(on({ label: 'O' }, 13).doc)).toBe('C3H9AlCl3OP 1');
    const { doc, ids } = on({ label: 'O' }, 28);
    expect(ligands(doc, ids[5])).toEqual(['O L']);
    expect(countElectrons(doc, ids[5])[0].oxidation).toBe(0);
  });
});

describe('lone pairs on the oxygen of an N-oxide typed as a label', () => {
  it('are three, as on the unlabeled one', () => {
    // (no source needed: an O⁻ with one bond has an octet with three lone pairs)
    for (const more of [{}, { label: 'O' }]) {
      const { doc, ids } = draw([7, 6, 6, 6, [8, more]], [[0, 1], [0, 2], [0, 3], [0, 4, 1, 'dative']]);
      expect(pairCount(doc, ids[4])).toBe(3);
    }
  });
});

describe('an imidazol-2-ylidene drawn with a circle', () => {
  it('is read as the carbene, with no message', () => {
    const { doc } = draw([[6, { radical: 'singlet' }], 7, 6, 6, 7, 6, 6], [...circled(5), [1, 5], [4, 6]], [...circle(5, 200, 100), [204, 128], [204, 72]]);
    expect(engine(doc)).toBe('C5H8N2 1');
    const c = checks(doc);
    expect([...c.atoms.values(), ...c.bonds.values()].flat()).toEqual([]);
  });
  it('keeps the hydrogen of each NH beside the carbene', () => {
    // (imidazol-2-ylidene itself, C3H4N2, the carbene tautomer of imidazole, PubChem CID 795)
    expect(engine(draw([[6, { radical: 'singlet' }], 7, 6, 6, 7], circled(5), circle(5, 200, 100)).doc)).toBe('C3H4N2 1');
  });
  it('leaves a circled benzene ring as it was', () => {
    // (benzene, C6H6, PubChem CID 241)
    expect(engine(draw([6, 6, 6, 6, 6, 6], circled(6), circle(6, 200, 100)).doc)).toBe('C6H6 1');
  });
});

describe('a cyclopentadienyl with a two-carbon tether and a line from the metal to every atom', () => {
  it('is an η⁵ ring and a bond to the tether, not a seven-atom ligand', () => {
    const { doc, ids } = draw([6, 6, 6, 6, 6, 6, 6, 22], [[0, 1, 2], [1, 2], [2, 3, 2], [3, 4], [4, 0], [4, 5], [5, 6], ...[0, 1, 2, 3, 4, 5, 6].map((i): BondSpec => [7, i])],
      [...circle(5, 200, 100), [215, 70], [230, 85], [240, 150]]);
    const names = ligands(doc, ids[7]);
    expect(names.some((n) => n.startsWith('η⁵'))).toBe(true);
    expect(names.some((n) => n.startsWith('η⁷'))).toBe(false);
  });
});

describe('a diene drawn with 1½ bonds, its hapto bond split into lines', () => {
  it('keeps the message that those bonds count as single', () => {
    const { doc, ids } = draw([6, 6, 6, 6, 26], [[0, 1, 1.5], [1, 2, 1.5], [2, 3, 1.5]], [[100, 100], [112, 93], [124, 100], [136, 93], [118, 140]]);
    doc.edit('Hapto', () => bondHapto(doc, ids[4], ids.slice(0, 4)));
    const said = () => [...checks(doc).bonds.values()].flat().filter((t) => /counts as a single bond/.test(t)).length;
    expect(said()).toBe(3);
    doc.edit('Split', () => { for (const b of [...doc.bonds.values()]) if (haptoEnd(doc, b)) splitHapto(doc, b.id); });
    expect(said()).toBe(3);
  });
});

describe('Add Hapto Bond on a metallacycle\'s two atoms', () => {
  const order = (first: Partial<Atom>, z = 6) => {
    const { doc, ids } = draw([[z, first], 6, 6, 6, 26], [[0, 1], [0, 2], [0, 3], [0, 4], [1, 4]]);
    doc.edit('Join', () => joinHapto(doc, ids[4], ids.slice(0, 2)));
    return doc.bondBetween(ids[0], ids[1])!.order;
  };
  it('makes no double bond at a carbocation that has no room for one', () => {
    // (no source needed: a carbocation makes three bonds, its fourth orbital empty)
    expect(order({ charge: 1 })).toBe(1);
  });
  it('makes one at an iminium nitrogen, which makes four', () => { expect(order({ charge: 1 }, 7)).toBe(2); });
});

describe('three metals in a triangle with two partial bonds', () => {
  it('count no alkene among their ligands', () => {
    const { doc, ids } = draw([26, 26, 26], [[0, 1], [0, 2, PARTIAL], [1, 2, PARTIAL]], [[100, 100], [130, 100], [115, 74]]);
    for (const id of ids) expect(ligands(doc, id).filter((n) => /alkene/.test(n))).toEqual([]);
  });
});

describe('the CML of a ferrocene with one of its rings split into lines', () => {
  it('has the charge of both rings and of the iron', () => {
    const { doc, ids } = draw([...Array<number>(10).fill(6), 26], [...circled(5), ...circled(5, 5)], [...circle(5, 200, 100), ...circle(5, 200, 200), [200, 150]]);
    let hapto!: Bond;
    doc.edit('Hapto', () => { hapto = bondHapto(doc, ids[10], ids.slice(0, 5))!; bondHapto(doc, ids[10], ids.slice(5, 10)); });
    const read = () => {
      const atoms = [...new DOMParser().parseFromString(writeCml(doc.contents(), 'x'), 'application/xml').getElementsByTagNameNS('*', 'atom')];
      // (iron(II) and two cyclopentadienides, C5H5⁻: N. N. Greenwood and A. Earnshaw, Chemistry of the Elements, 2nd ed., ch. 25)
      return { charges: atoms.map((a) => +(a.getAttribute('formalCharge') ?? 0)).filter((q) => q).sort(), h: atoms.reduce((t, a) => t + +(a.getAttribute('hydrogenCount') ?? 0), 0) };
    };
    expect(read()).toEqual({ charges: [-1, -1, 2], h: 10 });
    doc.edit('Split', () => splitHapto(doc, hapto.id));
    expect(read()).toEqual({ charges: [-1, -1, 2], h: 10 });
  });
});

/** A numbered pair of square brackets round a point. Call inside an edit. */
function around(doc: Doc, x: number, y: number, label: string, w: number, h: number): number[] {
  const [l, r] = bracketsAround({ x1: x - w, y1: y - h, x2: x + w, y2: y + h }, 'square');
  return [doc.addShape(l).id, doc.addShape({ ...r, repeat: label }).id];
}
/** Propane with its first atom here. Call inside an edit. */
function propane(doc: Doc, x: number, y: number): number[] {
  const a = [[0, 0], [12.47, -7.2], [24.94, 0]].map(([dx, dy]) => doc.addAtom(x + dx, y + dy, 6).id);
  doc.addBond(a[0], a[1], 1);
  doc.addBond(a[1], a[2], 1);
  return a;
}

describe('Clean Up of a scheme with an empty pair of repeat brackets where the product would go', () => {
  const scheme = () => {
    const { doc, ed } = editor();
    let product: number[] = [];
    doc.edit('build', () => {
      propane(doc, 100, 200);
      doc.addArrow({ tail: { x: 150, y: 198 }, head: { x: 210, y: 198 }, sweep: 0, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, headLength: 10, headWidth: 2.5 });
      product = propane(doc, 238, 200);
      around(doc, 199, 196, '4', 8, 18);
    });
    return { doc, ed, formula: () => { const m = RDKit.get_mol(toMolfile(doc, product).molblock); try { return formulaFromJson(m.get_json()).formula; } finally { m.delete(); } }, inside: () => product.some((id) => { const a = doc.atoms.get(id)!; return a.x > 191 && a.x < 207; }) };
  };
  it('leaves the product outside them, and says why', () => {
    for (const run of ['cleanUp', 'cleanUpReaction', 'smartCleanScheme']) {
      const s = scheme();
      s.ed[run]();
      expect(s.inside(), run).toBe(false);
      expect(s.ed.schemeHeld, run).toBe(true);
      expect(s.ed.bracketsHeld, run).toBe(false);
    }
  });
  it('tidies the scheme where nothing is in the way', () => {
    const s = scheme();
    s.doc.edit('Delete', () => { for (const id of [...s.doc.shapes.keys()]) s.doc.removeShape(id); });
    expect(s.ed.cleanUpReaction()).toBeTruthy();
    expect(s.inside()).toBe(true);
  });
});

describe('a tall pair of repeat brackets drawn as one shape, pasted over a structure', () => {
  it('is moved clear of it', () => {
    const { doc, ed } = editor();
    let mol: number[] = [], id = 0;
    doc.edit('There before', () => { mol = propane(doc, 188, 150); });
    ed.walls = () => ({ x1: 0, y1: 0, x2: 400, y2: 300 });
    doc.edit('Paste', () => {
      id = doc.addShape({ kind: 'bracket', x1: 260, y1: 50, x2: 260, y2: 250, pair: true, bracket: 'square', repeat: '4' } as never).id;
      ed.sel.shapes = new Set([id]);
      ed.placeClear();
    });
    const b = paintedBox(doc.shapes.get(id)!, doc.style.lineWidth);
    expect(mol.some((a) => { const p = doc.atoms.get(a)!; return p.x > b.x1 && p.x < b.x2 && p.y > b.y1 && p.y < b.y2; })).toBe(false);
    expect(b.x1).toBeGreaterThanOrEqual(-1e-6);
    expect(b.x2).toBeLessThanOrEqual(400 + 1e-6);
  });
});

describe('Flip on a structure with a stereo label from its file that the rules give none for', () => {
  const build = () => {
    const { doc, ed } = editor();
    let bond = 0, ids: number[] = [];
    doc.edit('build', () => {
      ids = [[100, 100], [112, 93], [124, 100], [112, 79], [136, 93]].map(([x, y], i) => doc.addAtom(x, y, i === 3 ? 9 : i === 4 ? 17 : 6).id);
      doc.addBond(ids[0], ids[1], 1);
      bond = doc.addBond(ids[1], ids[2], 1).id;
      doc.addBond(ids[1], ids[3], 1, 'wedge');
      doc.addBond(ids[2], ids[4], 1);
      doc.updateBond(bond, { showStereo: true, stereoLabel: { text: '(Sa)', dx: 0, dy: 10, fromFile: true } as never });
    });
    doc.stereo = { atom: () => null, bond: () => null, asFirst: () => true };
    ed.sel.atoms = new Set(ids);
    return { doc, ed, text: () => bondStereoText(doc.bonds.get(bond)!, doc.stereo), bond };
  };
  it('shows the label of the mirror image', () => {
    const { doc, ed, text } = build();
    // (Sa and Ra are a pair of mirror images: IUPAC 2013 recommendations, chapter P-9)
    expect(ed.flip('h')).toBe('stereo');
    expect(text()).toBe('(Ra)');
    doc.undo();
    expect(text()).toBe('(Sa)');
  });
  it('changes each of several in one label, with its parentheses as they came', () => {
    for (const [from, to] of [['(2R,3S)', '(2S,3R)'], ['M', 'P'], ['(E)', '(E)'], ['(rac)', '(rac)']]) {
      const { doc, ed, bond } = build();
      doc.edit('label', () => doc.updateBond(bond, { stereoLabel: { ...doc.bonds.get(bond)!.stereoLabel!, text: from } }));
      ed.flip('v');
      expect(doc.bonds.get(bond)!.stereoLabel!.text, from).toBe(to);
    }
  });
  it('leaves the label of a structure that shows no configuration, flipped with another that does', () => {
    const { doc, ed } = build();
    let flat = 0;
    doc.edit('add', () => {
      const a = doc.addAtom(300, 100, 6).id, b = doc.addAtom(312, 93, 6).id;
      flat = doc.addBond(a, b, 1).id;
      doc.updateBond(flat, { stereoLabel: { text: '(M)', dx: 0, dy: 10, fromFile: true } as never });
      ed.sel.atoms.add(a).add(b);
    });
    ed.flip('h');
    expect(doc.bonds.get(flat)!.stereoLabel!.text).toBe('(M)');
  });
  it('keeps it where the flip keeps the configuration, and where it was typed by hand', () => {
    const kept = build();
    kept.ed.flip('h', true);
    expect(kept.text()).toBe('(Sa)');
    const typed = build();
    typed.doc.edit('type', () => typed.doc.updateBond(typed.bond, { stereoLabel: { ...typed.doc.bonds.get(typed.bond)!.stereoLabel!, manual: true } }));
    typed.ed.flip('h');
    expect(typed.text()).toBe('(Sa)');
  });
});

describe('Split Hapto Bond on many metallocenes at once', () => {
  it('reads each structure on its own, the others left out of it', () => {
    const one = draw([...Array<number>(5).fill(6), 26], circled(5), [...circle(5, 200, 100), [200, 150]]);
    one.doc.edit('Hapto', () => { bondHapto(one.doc, one.ids[5], one.ids.slice(0, 5)); });
    const got = one.doc.haptoWritten(one.ids[0])!;
    let lone = 0;
    one.doc.edit('Draw', () => { lone = one.doc.addAtom(500, 500, 6).id; });
    expect(one.doc.haptoWritten(lone)).toBeNull();
    expect([...one.doc.haptoWritten(one.ids[0])!.anions.keys()]).toEqual([...got.anions.keys()]);
  });
});
