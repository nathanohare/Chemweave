// @vitest-environment jsdom
//
// Structure chemistry lows, coordinators #1302. Drawings are made up here in code. The formulas
// expected are counted by hand from the atoms each structure is drawn with, the count written out
// beside each; no value is taken from running the program.
import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { Doc, type BondDisplay } from '../src/model';
import { Editor } from '../src/editor/editor';
import { Renderer } from '../src/render/renderer';
import { toMolfile } from '../src/chem/molfile';
import { writeMolFile } from '../src/io/chem-formats';
import { formulaFromJson } from '../src/chem/formula';
import { splitCharge } from '../src/chem/species';
import { groupGraph } from '../src/chem/group-smiles';
import { rNumberDigits } from '../src/chem/r-numbers';
import { labelSpec, layoutLabel } from '../src/chem/labels';
import { circleRings } from '../src/chem/aromatic';
import { ringDoubles } from '../src/chem/chemgeom';
import { mirrorRule, possibleStereocentres } from '../src/chem/stereo';
import { plainMeasure } from '../src/chem/reaction';
import { bondMiddle, pushArrow, pushPins } from '../src/chem/mechanism';
import { bondHapto } from '../src/chem/hapto';
import { countElectrons } from '../src/chem/electrons';
import { isAromaticAtom } from '../src/chem/sprouts';
import { atomWarnings } from '../src/chem/warnings';
import { freePlacement, placeTemplate, templateById } from '../src/chem/templates';
import { productDrawing, pushArrowsOf, readPushes } from '../src/chem/push-electrons';
import { scripted } from '../src/ui/style-panel';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);
const formula = (molblock: string): string => {
  const m = RDKit.get_mol(molblock);
  expect(m).toBeTruthy();
  try { return formulaFromJson(m.get_json()).formula; } finally { m.delete(); }
};
/** The formula the chemistry engine reads and the one a saved MOL file gives. */
const formulas = (doc: Doc): string[] => [formula(toMolfile(doc, [...doc.atoms.keys()]).molblock), formula(writeMolFile(doc).text)];
const twice = (f: string): string[] => [f, f];

window.requestAnimationFrame = () => 0;
const noop = () => undefined;
const ctx: unknown = new Proxy({}, {
  get: (_t, k) => (k === 'measureText' ? (s: string) => ({ width: s.length * 5, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 })
    : k === 'getTransform' ? () => new DOMMatrix()
    : String(k).startsWith('create') ? () => ({ addColorStop: noop })
    : noop),
  set: () => true,
});
(HTMLCanvasElement.prototype as unknown as { getContext: () => unknown }).getContext = () => ctx;
function editorOn(doc: Doc): Editor {
  document.body.innerHTML = '';
  const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
  host.append(scene, overlay);
  document.body.append(host);
  const ed = new Editor(doc, new Renderer(scene, overlay), host);
  ed.paused = true;
  return ed;
}

describe('a charge with a raised number and its sign typed on the line', () => {
  it.each([
    ['O²−', 'O', -2], ['O²-', 'O', -2], ['SO₄²−', 'SO4', -2], ['CO₃²–', 'CO3', -2], ['[CO₃]²−', 'CO3', -2], ['Fe³+', 'Fe', 3],
    // (as before: the sign raised too, a sign alone, and digits on the line that count atoms)
    ['O²⁻', 'O', -2], ['SO₄²⁻', 'SO4', -2], ['Cl−', 'Cl', -1], ['NH₄⁺', 'NH4', 1], ['BF4−', 'BF4', -1], ['O2²−', 'O2', -2],
  ] as const)('reads %s as %s with charge %i', (text, body, charge) => {
    expect(splitCharge(text)).toEqual({ body, charge });
  });
});

describe('a typed minus after a raised number in the electron count table', () => {
  const html = (t: string) => { const p = document.createElement('p'); p.append(scripted(t)); return p.innerHTML; };
  it('is raised with the number', () => {
    expect(html('O²−')).toBe('O<sup>2−</sup>');
    expect(html('Fe³+ (d⁵)')).toBe('Fe<sup>3+</sup> (d<sup>5</sup>)');
  });
  it('stays on the line between two things', () => {
    expect(html('d⁸−d⁸')).toBe('d<sup>8</sup>−d<sup>8</sup>');
    expect(html('10²−10³')).toBe('10<sup>2</sup>−10<sup>3</sup>');
    expect(html('x²- y²')).toBe('x<sup>2</sup>- y<sup>2</sup>');
  });
  it('is raised when it is a keyboard hyphen, as in O²-', () => {
    expect(html('O²-')).toBe('O<sup>2−</sup>');
    expect(html('Ca²+ O²-')).toBe('Ca<sup>2+</sup> O<sup>2−</sup>');
  });
});

describe('a wedge read beside a lone 1.5 bond', () => {
  // 2-methylcyclohexan-1-ol: C1 has OH, H, C2 and C6, four different groups, so it is a
  // stereocentre; its C–O bond drawn 1.5 in no aromatic ring is read as single in every file
  const ring = (order: 1 | 1.5) => {
    const doc = new Doc();
    const edge = doc.edit('d', () => {
      const c = Array.from({ length: 6 }, (_, k) => doc.addAtom(20 * Math.cos((k * Math.PI) / 3), 20 * Math.sin((k * Math.PI) / 3), 6).id);
      const bonds = c.map((id, k) => doc.addBond(id, c[(k + 1) % 6], 1, k === 0 ? ('bold' as BondDisplay) : 'solid')!.id);
      doc.addBond(c[0], doc.addAtom(40, 0, 8).id, order);
      doc.addBond(c[1], doc.addAtom(20, 35, 6).id);
      return bonds[0];
    });
    return mirrorRule(doc)(doc.bonds.get(edge)!);
  };
  it('turns the bold ring edge at the stereocentre over in a flip that keeps the configuration', () => {
    expect(ring(1)).toBe('hash');
    expect(ring(1.5)).toBe('hash');
  });
});

describe('the flat carbons of a circled Cp ring', () => {
  // ferrocene: each ring carbon is sp2, with two ring neighbors and one H, so none is a stereocentre
  it('are no stereocentres, so a flip keeps the ring\'s bold front edges bold', () => {
    const doc = new Doc();
    doc.edit('d', () => placeTemplate(doc, templateById('ferrocene-12')!, freePlacement({ x: 0, y: 0 }, doc.style.bondLength)));
    const ring = [...doc.bonds.values()].filter((b) => b.order === 1.5);
    expect(ring.length).toBe(10);
    doc.edit('b', () => { for (const b of ring.slice(0, 3)) doc.updateBond(b.id, { display: 'bold' as BondDisplay }); });
    expect(possibleStereocentres(doc, doc.atoms.keys()).size).toBe(0);
    expect(ring.slice(0, 3).map((b) => mirrorRule(doc)(doc.bonds.get(b.id)!))).toEqual(['bold', 'bold', 'bold']);
  });
});

describe('Contract Label on one labeled atom', () => {
  // CH3 with CH2, N, NH or O on it, each with only the hydrogens its label shows: the counts below are 3 H of the
  // methyl and those written
  it.each([[6, 'CH2', 'C2H5'], [7, 'N', 'CH3N'], [7, 'NH', 'CH4N'], [8, 'O', 'CH3O']] as const)('keeps the hydrogens of %i %s', (z, label, want) => {
    const doc = new Doc();
    const id = doc.edit('d', () => { const a = doc.addAtom(20, 0, z, { label }); doc.addBond(doc.addAtom(0, 0, 6).id, a.id); return a.id; });
    expect(formulas(doc)).toEqual(twice(want));
    const ed = editorOn(doc);
    ed.sel.atoms.add(id);
    expect(ed.contractLabel(`Zz${label}`)).toBeNull();
    expect(doc.atoms.get(id)!.label).toBe(`Zz${label}`);
    expect(formulas(doc)).toEqual(twice(want));
  });
});

describe('Contract Label on one radical atom', () => {
  // CH3O•, CH3CH2• and CH3NH•: the 3 H of the methyl and those the radical atom has left (O none, C two, N one)
  it.each([[8, 'O', 'CH3O'], [8, null, 'CH3O'], [7, null, 'CH4N'], [6, null, 'C2H5']] as const)('gives %i %s no hydrogen for its unpaired electron', (z, label, want) => {
    const doc = new Doc();
    const id = doc.edit('d', () => { const a = doc.addAtom(20, 0, z, { label, radical: 'doublet' }); doc.addBond(doc.addAtom(0, 0, 6).id, a.id); return a.id; });
    expect(formulas(doc)).toEqual(twice(want));
    const ed = editorOn(doc);
    ed.sel.atoms.add(id);
    expect(ed.contractLabel(`Zr${z}${label ?? ''}x`)).toBeNull();
    expect(formulas(doc)).toEqual(twice(want));
  });
});

describe('Expand Label on an N or NH that shows its hydrogens', () => {
  // CH3 with an N or NH on it, 3 H of the methyl and those written: drawn out as a plain N, it would be CH3NH2
  it.each([['N', 'CH3N'], ['NH', 'CH4N']])('leaves %s as it is, as the formula and a saved file have it', (label, want) => {
    const doc = new Doc();
    const id = doc.edit('d', () => { const a = doc.addAtom(20, 0, 7, { label }); doc.addBond(doc.addAtom(0, 0, 6).id, a.id); return a.id; });
    expect(formulas(doc)).toEqual(twice(want));
    const ed = editorOn(doc);
    ed.sel.atoms.add(id);
    expect(ed.expandableLabels()).toEqual([]);
    // (one a file left to the valence rule is NH2, and is drawn out as before)
    doc.edit('f', () => doc.updateAtom(id, { label: 'N', fileLabel: true, hByRule: true }));
    expect(ed.expandableLabels().length).toBe(1);
  });
});

describe('Aromatic Rings on a ring with every other bond 1.5', () => {
  it('still draws a circle in the benzo ring of an indenyl on a metal', () => {
    // η5-indenyl: the five-membered ring 1.5 all round, C4=C5 and C6=C7 drawn double in the other
    const doc = new Doc();
    doc.edit('d', () => {
      const five = Array.from({ length: 5 }, (_, k) => doc.addAtom(20 * Math.cos((2 * Math.PI * k) / 5), 20 * Math.sin((2 * Math.PI * k) / 5), 6).id);
      five.forEach((c, k) => doc.addBond(c, five[(k + 1) % 5], 1.5, 'solid', { circle: true }));
      const rest = [[40, -10], [60, 0], [60, 20], [40, 30]].map(([x, y]) => doc.addAtom(x, y, 6).id);
      const path = [five[0], ...rest, five[1]];
      path.slice(1).forEach((c, k) => doc.addBond(path[k], c, k % 2 ? 2 : 1));
      bondHapto(doc, doc.addAtom(0, 60, 26).id, five);
    });
    expect(doc.edit('c', () => circleRings(doc, []))).toBe(1);
  });
  it('leaves it as the cyclohexane every file has, C6H12', () => {
    const doc = new Doc();
    doc.edit('d', () => {
      const c = Array.from({ length: 6 }, (_, k) => doc.addAtom(20 * Math.cos((k * Math.PI) / 3), 20 * Math.sin((k * Math.PI) / 3), 6).id);
      c.forEach((id, k) => doc.addBond(id, c[(k + 1) % 6], k % 2 ? 1.5 : 1));
    });
    expect(formulas(doc)).toEqual(twice('C6H12')); // six CH2
    expect(doc.edit('c', () => circleRings(doc, []))).toBe(0);
    expect(formulas(doc)).toEqual(twice('C6H12'));
  });
  it('still draws a circle in the other ring of a half-circled naphthalene', () => {
    const doc = new Doc();
    doc.edit('d', () => {
      const at = (cx: number, k: number) => doc.addAtom(cx + 20 * Math.cos((k * Math.PI) / 3 + Math.PI / 6), 20 * Math.sin((k * Math.PI) / 3 + Math.PI / 6), 6).id;
      const a = Array.from({ length: 6 }, (_, k) => at(0, k));
      a.forEach((id, k) => doc.addBond(id, a[(k + 1) % 6], 1.5, 'solid', { circle: true }));
      // (fused at a[0] and a[5], the right-hand side; the four other atoms of the second ring in turn)
      const b = [at(34.6, 1), at(34.6, 0), at(34.6, 5), at(34.6, 4)];
      const path = [a[0], ...b, a[5]];
      path.slice(1).forEach((id, k) => doc.addBond(path[k], id, k % 2 ? 2 : 1));
      return a;
    });
    // naphthalene drawn C1=C2–C3=C4 on the second ring: k = 1 and 3 are double
    expect(doc.edit('c', () => circleRings(doc, []))).toBe(1);
  });
});

describe('Cyclopentadiene drawn on an atom that has a double bond', () => {
  it.each([0, 1, 2, 3, 4])('keeps both ring double bonds with the C=O at ring atom %i, as in cyclopentadienone', (k) => {
    for (const shiftPhase of [false, true]) {
      const doc = new Doc();
      const c = doc.edit('d', () => { const a = doc.addAtom(0, 0, 6); doc.addBond(a.id, doc.addAtom(0, 20, 8).id, 2); return a.id; });
      const ids: (number | undefined)[] = Array(5).fill(undefined);
      ids[k] = c;
      const dbl = ringDoubles(doc, ids, { aromatic: true, shiftPhase });
      const ends = dbl.flatMap((d, i) => (d ? [i, (i + 1) % 5] : []));
      // (two double bonds between the four other atoms, each on one of them)
      expect([...ends].sort()).toEqual([0, 1, 2, 3, 4].filter((i) => i !== k));
    }
  });
  it('draws the ring as before where nothing is in the way', () => {
    expect(ringDoubles(new Doc(), Array(5).fill(undefined), { aromatic: true })).toEqual([true, false, true, false, false]);
  });
});

describe('the mass number of a label with a written double bond', () => {
  it('is drawn before its carbon when the label faces left', () => {
    const measure = (s: string, size: number) => (s.length * size) / 2;
    const text = (dir: number) => layoutLabel(labelSpec(6, 'CH=CH2', 0, 13, 1, 1)!, [{ x: dir, y: 0 }], 10, measure).runs.sort((a, b) => a.dx - b.dx).map((r) => r.text).join('');
    expect(text(1)).toBe('13CH=CH2');
    expect(text(-1)).toBe('13CH=CH2');
  });
});

describe('a tin hydride typed hydrogen first', () => {
  it('makes H3Sn a tin atom and keeps its mass number, as SnH3 does', () => {
    for (const label of ['SnH3', 'H3Sn']) {
      const doc = new Doc();
      const id = doc.edit('d', () => { const a = doc.addAtom(20, 0, 50, { isotope: 119 }); doc.addBond(doc.addAtom(0, 0, 6).id, a.id); return a.id; });
      const ed = editorOn(doc);
      doc.edit('Label', () => ed.applyLabel(id, label));
      expect(doc.atoms.get(id)).toMatchObject({ z: 50, label, isotope: 119 });
      const mol = toMolfile(doc, [...doc.atoms.keys()]).molblock;
      expect(mol).toMatch(/^M {2}ISO {2}1 +1 119$/m);
      expect(formula(mol)).toBe('CH6Sn'); // methylstannane, CH3 and SnH3
    }
  });
});

describe('the mass number of an atom typed over', () => {
  const typed = (z: number, isotope: number, label: string) => {
    const doc = new Doc();
    const id = doc.edit('d', () => { const a = doc.addAtom(20, 0, z, { isotope }); doc.addBond(doc.addAtom(0, 0, 6).id, a.id); return a.id; });
    const ed = editorOn(doc);
    doc.edit('Label', () => ed.applyLabel(id, label));
    return { doc, atom: doc.atoms.get(id)!, iso: /^M {2}ISO.*$/m.exec(toMolfile(doc, [...doc.atoms.keys()]).molblock)?.[0] };
  };
  it('goes with the hydrogen or carbon it was on: HN on a deuterium is no 2N', () => {
    for (const label of ['HN', 'NH', 'H3N', 'H2C', 'NH2', 'N']) expect(typed(1, 2, label).iso, label).toBeUndefined();
    for (const label of ['HN', 'N']) expect(typed(6, 13, label).iso, label).toBeUndefined();
  });
  it('stays on a tin typed D3Sn or H3SnCH2, on the tin', () => {
    const d3 = typed(50, 119, 'D3Sn'), chain = typed(50, 119, 'H3SnCH2');
    expect([d3.atom.z, d3.atom.isotope, chain.atom.z, chain.atom.isotope]).toEqual([50, 119, 50, 119]);
    // (the tin is atom 2 of the first, with its three D after it; atom 3 of the second, CH3–CH2–SnH3)
    for (const { doc } of [d3, chain]) {
      const lines = toMolfile(doc, [...doc.atoms.keys()]).molblock.split('\n');
      const iso = lines.find((l) => l.startsWith('M  ISO'))!.trim().split(/\s+/).slice(3).map(Number);
      const at = iso.filter((_, k) => k % 2 === 0)[iso.filter((_, k) => k % 2 === 1).indexOf(119)];
      expect(lines[3 + at].slice(31, 34).trim()).toBe('Sn');
    }
  });
});

describe('a charge on a label written ligand first and bonded by its CH2', () => {
  // CH3–CH2–Pt with an NH3 or a Cl on the Pt: C2, 5 H of the ethyl and 3 of the NH3, whatever the charge
  it.each([['NH3PtCH2', 7, 5, 1, 'C2H8NPt+'], ['NH3PtCH2', 7, 5, -1, 'C2H8NPt−'], ['ClPtCH2', 17, 4, -1, 'C2H5ClPt−'], ['ClPtCH2', 17, 4, 1, 'C2H5ClPt+']] as const)('goes on the metal of %s', (label, z, at, charge, want) => {
    const doc = new Doc();
    doc.edit('d', () => { const l = doc.addAtom(0, 0, z, { label, charge }); doc.addBond(l.id, doc.addAtom(20, 0, 6).id, 1, 'solid', { beginAttach: at }); });
    expect(formulas(doc)).toEqual(twice(want));
    const ids = [...doc.atoms.keys()];
    expect(groupGraph(doc, new Set(ids), ids[1])!.atoms.filter((a) => a.charge).map((a) => [a.z, a.charge])).toEqual([[78, charge]]);
  });
});

describe('a 1.5 bond that can only be single, read elsewhere', () => {
  const ring = (doc: Doc, order: (k: number) => 1 | 1.5, z0 = 6) => {
    const c = Array.from({ length: 6 }, (_, k) => doc.addAtom(20 * Math.cos((k * Math.PI) / 3), 20 * Math.sin((k * Math.PI) / 3), k ? 6 : z0).id);
    return { c, bonds: c.map((id, k) => doc.addBond(id, c[(k + 1) % 6], order(k), 'solid', { plain: order(k) === 1.5 || undefined })!.id) };
  };
  const other = (k: number) => (k % 2 ? 1.5 : 1);
  it('makes no aryl ligand of a cyclohexyl on a metal', () => {
    const doc = new Doc();
    const pd = doc.edit('d', () => {
      const { c } = ring(doc, other);
      const p = doc.addAtom(0, 0, 0, { multi: c.slice(), variable: true, ringOf: c.slice() });
      const m = doc.addAtom(-40, 0, 46);
      doc.addBond(m.id, p.id, 1);
      return m.id;
    });
    expect(countElectrons(doc, pd)[0].ligands.map((l) => l.name)).toEqual(['σ-alkyl']);
  });
  it('makes no aromatic atom for the hotkeys that grow a group', () => {
    const doc = new Doc();
    const { c } = doc.edit('d', () => ring(doc, other));
    expect(isAromaticAtom(doc, c[0])).toBe(false);
    const b = new Doc();
    const benzene = b.edit('d', () => ring(b, () => 1.5));
    expect(isAromaticAtom(b, benzene.c[0])).toBe(true);
  });
  it('drawn as one line has its middle on the line, for a curved arrow', () => {
    const doc = new Doc();
    const { c, bonds } = doc.edit('d', () => ring(doc, other));
    const [p, q] = [doc.atoms.get(c[1])!, doc.atoms.get(c[2])!];
    expect(bondMiddle(doc, plainMeasure(doc), bonds[1])).toEqual({ x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 });
  });
  it('gives a ring carbon with two groups no fifth bond in Check Structure', () => {
    const doc = new Doc();
    const { c } = doc.edit('d', () => { const r = ring(doc, () => 1.5, 8); for (const y of [30, 45]) doc.addBond(r.c[1], doc.addAtom(20, y, 6).id); return r; });
    expect(formulas(doc)).toEqual(twice('C7H14O')); // 2,2-dimethyloxane: C, four CH2, two CH3 and an O
    expect(c.flatMap((id) => atomWarnings(doc, doc.atoms.get(id)!))).toEqual([]);
  });
});

describe('a label bonded by a later atom of it', () => {
  const ethyl = (label: string, z: number, at: number, charge = 0) => {
    const doc = new Doc();
    doc.edit('d', () => { const l = doc.addAtom(0, 0, z, { label, charge }); doc.addBond(l.id, doc.addAtom(20, 0, 6).id, 1, 'solid', { beginAttach: at }); });
    return doc;
  };
  // CH3 joined at the CH2 of NH3PtCH2 (or PH3PtCH2, OH2PtCH2): CH3CH2–Pt with the ligand whole,
  // C2, 5 H of the ethyl and the ligand's own 3 or 2
  it.each([['NH3PtCH2', 7, 5, 'C2H8NPt'], ['PH3PtCH2', 15, 5, 'C2H8PPt'], ['OH2PtCH2', 8, 5, 'C2H7OPt']] as const)('keeps every hydrogen of the ligand in %s', (label, z, at, want) => {
    expect(formulas(ethyl(label, z, at))).toEqual(twice(want));
  });
  // ethyltrihydroxyborate, CH3CH2–B(OH)3 with a −: the boron has its four bonds in the label, so
  // the charge is its own; C2, 5 H of the ethyl and 3 of the OH
  it('puts the charge of B(OH)3CH2 on its boron, not on an O', () => {
    const doc = ethyl('B(OH)3CH2', 5, 6, -1);
    expect(formulas(doc)).toEqual(twice('C2H8BO3−'));
    const ids = [...doc.atoms.keys()];
    expect(toMolfile(doc, ids).molblock).toMatch(/^M {2}CHG {2}1 +1 +-1$/m);
    // (and in a group written from the label's own atoms, with the CH3 in it)
    expect(groupGraph(doc, new Set(ids), ids[1])!.atoms.filter((a) => a.charge).map((a) => a.z)).toEqual([5]);
  });
});

describe('Draw Next Intermediate at a ring atom whose label is bonded by a later atom', () => {
  // the Si of a silabenzene labeled SiCH2, its CH2 carrying a Cl: two ring neighbors and the CH2,
  // so hydroxide's bond is its fourth and the ring can't stay aromatic
  it('says the ring atom would have four bonds', () => {
    const doc = new Doc();
    const L = doc.style.bondLength;
    const { si, o } = doc.edit('d', () => {
      const c = Array.from({ length: 6 }, (_, k) => doc.addAtom(100 + L * Math.cos((Math.PI * k) / 3), 100 + L * Math.sin((Math.PI * k) / 3), k ? 6 : 14, k ? {} : { label: 'SiCH2' }).id);
      c.forEach((id, k) => doc.addBond(id, c[(k + 1) % 6], 1.5));
      doc.addBond(c[0], doc.addAtom(100 + 1.5 * L, 100 - L, 17).id, 1, 'solid', { beginAttach: 2 });
      return { si: c[0], o: doc.addAtom(100 + 3 * L, 100, 8, { charge: -1 }).id };
    });
    const p = pushArrow(doc, plainMeasure(doc), { kind: 'atom', id: o }, { kind: 'atom', id: si })!;
    doc.edit('Arrow', () => doc.addArrow({
      tail: p.tail, head: p.head, sweep: p.sweep, ...(p.bez ? { bez: p.bez } : {}), pin: pushPins(doc, p),
      headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, headLength: 6, headWidth: 1.5,
    }));
    const r = readPushes(doc, plainMeasure(doc), pushArrowsOf(doc, doc.arrows.keys()));
    expect(productDrawing(doc, r)).toBeNull();
    expect(r.issues.some((i) => i.level === 'error' && i.atoms.includes(si) && /aromatic ring/.test(i.text))).toBe(true);
  });
});

describe('R groups counted on an atom with a D', () => {
  it('counts the R of NDR2 and CDR2 as in NHR2 and CHR2, not as R²', () => {
    for (const t of ['NHR2', 'NDR2', 'CHR2', 'CDR2', 'CTR2']) expect(rNumberDigits(t), t).toEqual([]);
    // (one place left: R², with a D as with an H)
    for (const t of ['NHMeR2', 'NDMeR2']) expect(rNumberDigits(t), t).toEqual([5]);
  });
});
