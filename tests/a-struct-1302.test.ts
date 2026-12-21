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
import { mirrorRule } from '../src/chem/stereo';
import { plainMeasure } from '../src/chem/reaction';
import { pushArrow, pushPins } from '../src/chem/mechanism';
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

describe('Aromatic Rings on a ring with every other bond 1.5', () => {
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
