// @vitest-environment jsdom
//
// Structures and labels (outside review): typed labels (Ac is acetyl, C2H3 keeps its carbons, a
// radical cation keeps its charge), isotopes and radicals drawn, Contract Label's charge, a name's
// stereochemistry, H-Dots in a flip, a chair's lone stereocentre, enhanced stereo through reaction
// SMILES and pasted species, and the energy diagram's moving hydrogen.
//
// Chemistry used, from these books (chapters and sections not cited where not checked):
// - "Ac" is the acetyl group, CH3C(=O)–, and acetone (CH3COCH3) is C3H6O (PubChem CID 180);
//   "Pr" is propyl. Actinium is element 89 and berkelium 97 (IUPAC periodic table).
// - A mass number is written as a left superscript, ¹³C (IUPAC, Nomenclature of Inorganic
//   Chemistry, Recommendations 2005, the "Red Book").
// - The nitro group is drawn charge-separated, –N⁺(=O)O⁻, overall neutral (Clayden, Greeves and
//   Warren, Organic Chemistry, 2nd ed.).
// - A doublet radical has one unpaired electron, drawn as one dot; a singlet carbene has its two
//   nonbonding electrons paired (drawn as a pair, as a lone pair is), a triplet carbene has them
//   unpaired (two separate dots) (Clayden, Greeves and Warren, Organic Chemistry, 2nd ed.).
//   TEMPO's N–O• oxygen carries the unpaired electron besides its lone pairs (PubChem CID 2724126).
// - 2-Butanol's C2 is a stereocentre; 2-methylcyclohexanone's C2 is its only stereocentre and the
//   compound is chiral (Eliel and Wilen, Stereochemistry of Organic Compounds, 1994).
// - An "&1" CXSMILES field marks an AND (racemic) group (ChemAxon, "ChemAxon Extended SMILES and
//   SMARTS"); two structures' &1 groups are two separate mixtures (BIOVIA CTfile Formats 2020,
//   MDLV30/STERACn).
// - The energy diagram's hydrogen count is a counting rule, not a chemistry value: each hydrogen is
//   either drawn as its own atom or counted in its neighbour's label, never both and never neither.

import { describe, it, expect, beforeAll, onTestFinished } from 'vitest';
import { createRequire } from 'node:module';
import { Doc } from '../src/model';
import { Editor } from '../src/editor/editor';
import { Renderer } from '../src/render/renderer';
import { labelSpec, layoutLabel } from '../src/chem/labels';
import { recordPicture } from '../src/render/picture';
import { descriptorSig, stereoSig } from '../src/editor/attached';
import { stepRing, viewRingOf } from '../src/chem/ring-views';
import { speciesMolfiles } from '../src/chem/molfile';
import { addMolfile } from '../src/io/chem-formats';
import { respond } from '../src/worker/chem-respond';
import { hydrogensOn } from '../src/chem/qm-bonds';
import { descriptorSigNow } from '../src/editor/attached';
import { copyDrawing, insertDrawing, extractDrawing } from '../src/io/clipboard';
import { toMolfile } from '../src/chem/molfile';
import { sheetTurn } from '../src/editor/perspective';
import { cleanUpOptions, turnOption } from '../src/chem/cleanup';
import { drawSkeleton } from '../src/design/energy';
import { plainMeasure } from '../src/chem/reaction';
import type { Attachment } from '../src/model';
import { writeMark } from '../src/chem/label-marks';
import { writeCdxml } from '../src/io/cdxml-write';

// Loaded in beforeAll, so that on the code before this file's fixes (where the module does not
// exist yet) only the radical-dot tests fail and the rest of the file still runs.
let radicalDotSpots: typeof import('../src/render/radical-dots').radicalDotSpots;
beforeAll(async () => {
  const load = Object.values(import.meta.glob<typeof import('../src/render/radical-dots')>('../src/render/radical-dots.ts'))[0];
  if (load) ({ radicalDotSpots } = await load());
});

window.requestAnimationFrame = () => 0;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => {
  RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')();
}, 30000);

function editorFor(doc: Doc): Editor {
  const scene = document.createElement('canvas'), overlay = document.createElement('canvas');
  const host = document.createElement('div');
  host.append(scene, overlay);
  document.body.append(host);
  const ed = new Editor(doc, new Renderer(scene, overlay), host);
  ed.paused = true;
  return ed;
}

/** A carbon chain end: C–C, returning the end atom. */
function chainEnd(): { doc: Doc; end: number } {
  const doc = new Doc();
  let end = 0;
  doc.edit('Build', () => {
    const a = doc.addAtom(100, 100);
    const b = doc.addAtom(114, 100);
    doc.addBond(a.id, b.id, 1);
    end = b.id;
  });
  return { doc, end };
}

describe('typed labels', () => {
  it('Shift+A and typing Ac make an acetyl label, not actinium; the periodic table still makes actinium', () => {
    const { doc, end } = chainEnd();
    const ed = editorFor(doc);
    doc.edit('Label', () => ed.applyLabel(end, 'Ac'));
    const a = doc.atoms.get(end)!;
    expect(a.label).toBe('Ac');
    expect(a.z).not.toBe(89);
    // CH3–Ac is acetone, C3H6O (PubChem CID 180): the label is acetyl's C2H3O
    const ex = toMolfile(doc, doc.atoms.keys());
    const res = respond(RDKit, { type: 'analyze', id: 1, mols: [{ molblock: ex.molblock, map: ex.map }] } as never) as { results: { formula: string }[] };
    expect(res.results[0].formula).toBe('C3H6O');
    // Pr (propyl), Np (naphthyl) and Ts (tosyl) too
    for (const g of ['Pr', 'Np', 'Ts']) {
      doc.edit('Label', () => ed.applyLabel(end, g));
      expect(doc.atoms.get(end)!.label).toBe(g);
      expect(doc.atoms.get(end)!.z).toBe(6);
    }
    // the periodic table's pick is the element: actinium, Z = 89
    ed.sel.atoms.clear();
    ed.sel.atoms.add(end);
    ed.pickElement(89);
    expect(doc.atoms.get(end)!.label).toBeNull();
    expect(doc.atoms.get(end)!.z).toBe(89);
  });

  it('symbols with no group of their own, and a metal place, stay elements', () => {
    const { doc, end } = chainEnd();
    const ed = editorFor(doc);
    // berkelium (97) is no group's abbreviation here
    doc.edit('Label', () => ed.applyLabel(end, 'Bk'));
    expect(doc.atoms.get(end)!.label).toBeNull();
    expect(doc.atoms.get(end)!.z).toBe(97);
    // Pr at an atom with two bonds is praseodymium (59), not propyl
    let mid = 0;
    doc.edit('Build', () => {
      const m = doc.addAtom(200, 100), x = doc.addAtom(186, 100), y = doc.addAtom(214, 100);
      doc.addBond(m.id, x.id); doc.addBond(m.id, y.id);
      mid = m.id;
    });
    doc.edit('Label', () => ed.applyLabel(mid, 'Pr'));
    expect(doc.atoms.get(mid)!.label).toBeNull();
    expect(doc.atoms.get(mid)!.z).toBe(59);
  });

  it("an actinium atom whose label box closes unchanged stays actinium; Text-tool Ac becomes acetyl", () => {
    const { doc, end } = chainEnd();
    const ed = editorFor(doc);
    doc.edit('Actinium', () => doc.updateAtom(end, { z: 89 }));
    doc.edit('Label', () => ed.applyLabel(end, 'Ac'));
    expect(doc.atoms.get(end)!.z).toBe(89);
    expect(doc.atoms.get(end)!.label).toBeNull();
    // text "Ac" turned into an atom is the acetyl group (text measured by a stand-in canvas)
    const real = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = (() => ({ font: '', measureText: (t: string) => ({ width: t.length * 6 }) })) as never;
    onTestFinished(() => { HTMLCanvasElement.prototype.getContext = real; });
    let cap = 0;
    doc.edit('Text', () => { cap = doc.addCaption({ x: 300, y: 300, runs: [{ text: 'Ac' }], justify: 'left' }).id; });
    expect((ed as unknown as { atomFromText(c: number, t: string): boolean }).atomFromText(cap, 'Ac')).toBe(true);
    const made = [...doc.atoms.values()].find((a) => a.label === 'Ac' || (a.z === 89 && a.id !== end));
    expect(made?.label).toBe('Ac');
    expect(made?.z).not.toBe(89);
  });

  it('typing C2H3 or O2H keeps the label, not one heavy atom', () => {
    const { doc, end } = chainEnd();
    const ed = editorFor(doc);
    doc.edit('Label', () => ed.applyLabel(end, 'C2H3'));
    expect(doc.atoms.get(end)!.label).toBe('C2H3');
    doc.edit('Label', () => ed.applyLabel(end, 'O2H'));
    expect(doc.atoms.get(end)!.label).toBe('O2H');
    // CH3 on a chain end is still the plain carbon (its normal three hydrogens)
    doc.edit('Label', () => ed.applyLabel(end, 'CH3'));
    expect(doc.atoms.get(end)!.label).toBeNull();
    expect(doc.atoms.get(end)!.z).toBe(6);
  });

  it('relabeling an atom shown with a radical-cation sign keeps its charge', () => {
    const { doc, end } = chainEnd();
    const ed = editorFor(doc);
    doc.edit('Ion', () => {
      doc.updateAtom(end, { z: 7, charge: 1, hideCharge: true, radical: 'doublet' });
      doc.addShape({ kind: 'symbol', symbol: 'RadicalCation', x1: 118, y1: 94, x2: 122, y2: 94 });
    });
    doc.edit('Label', () => ed.applyLabel(end, 'N'));
    expect(doc.atoms.get(end)!.charge).toBe(1);
    expect(doc.atoms.get(end)!.hideCharge).toBe(true);
  });
});

describe('isotopes and radicals drawn', () => {
  it('a ¹³C methyl shows its mass number raised before the C', () => {
    const spec = labelSpec(6, null, 0, 13, 1, 1)!;
    const lay = layoutLabel(spec, [{ x: -1, y: 0, len: 14 }], 10, (t, s) => t.length * s * 0.6);
    const iso = lay.runs.find((r) => r.text === '13');
    const c = lay.runs.find((r) => r.text === 'C')!;
    expect(iso).toBeDefined();
    expect(iso!.dx).toBeLessThan(c.dx);
    expect(iso!.dy).toBeLessThan(c.dy);
    // a bond to the right: the hydrogens come first and the number stays next to the C (H₃¹³C)
    const left = layoutLabel(labelSpec(6, null, 0, 13, 1, 1)!, [{ x: 1, y: 0, len: 14 }], 10, (t, s) => t.length * s * 0.6);
    const lc = left.runs.find((r) => r.text === 'C')!, li = left.runs.find((r) => r.text === '13')!, lh = left.runs.find((r) => r.text === 'H')!;
    expect(lh.dx).toBeLessThan(li.dx);
    expect(li.dx).toBeLessThan(lc.dx);
    expect(lc.dx - li.dx).toBeLessThan(3 * 10 * 0.6);
    // deuterium keeps its own symbol, with no number
    const d = layoutLabel(labelSpec(1, null, 0, 2, 1, 1)!, [{ x: -1, y: 0, len: 14 }], 10, (t, s) => t.length * s * 0.6);
    expect(d.runs.map((r) => r.text)).toEqual(['D']);
  });

  it('a radical with no dot drawn gets its dot; one drawn by hand is not doubled', () => {
    const { doc, end } = chainEnd();
    doc.edit('Radical', () => doc.updateAtom(end, { radical: 'doublet' }));
    const a = doc.atoms.get(end)!;
    expect(radicalDotSpots(doc, a, [], 10)).toHaveLength(1);
    const plain = chainEnd();
    const withDot = recordPicture(doc)!.items.length;
    expect(withDot).toBeGreaterThan(recordPicture(plain.doc)!.items.length);
    doc.edit('Dot', () => { doc.addShape({ kind: 'symbol', symbol: 'Electron', x1: 114, y1: 94, x2: 114, y2: 94 }); });
    expect(radicalDotSpots(doc, doc.atoms.get(end)!, [], 10)).toHaveLength(0);
  });

  it('a singlet carbene shows a pair, a triplet two separate dots', () => {
    const { doc, end } = chainEnd();
    const gap = (p: { x: number; y: number }[]) => Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y);
    doc.edit('Carbene', () => doc.updateAtom(end, { radical: 'singlet' }));
    const singlet = radicalDotSpots(doc, doc.atoms.get(end)!, [], 10);
    expect(singlet).toHaveLength(2);
    doc.edit('Carbene', () => doc.updateAtom(end, { radical: 'triplet' }));
    const triplet = radicalDotSpots(doc, doc.atoms.get(end)!, [], 10);
    expect(triplet).toHaveLength(2);
    // the pair sits close together, as a lone pair's dots; the triplet's are well apart
    expect(gap(singlet)).toBeLessThan(4);
    expect(gap(triplet)).toBeGreaterThan(1.5 * gap(singlet));
  });

  it("a neighbour's own dot doesn't hide this atom's", () => {
    const { doc, end } = chainEnd();
    // two radical ends 14 apart; a dot drawn by hand nearer the other end (x 100) than this one
    // (not stuck to either, as a file can have it: built without the pins an edit adds)
    doc.bulk(() => {
      doc.updateAtom(end, { radical: 'doublet' });
      const other = [...doc.atoms.keys()].find((id) => id !== end)!;
      doc.updateAtom(other, { radical: 'doublet' });
      doc.addShape({ kind: 'symbol', symbol: 'Electron', x1: 106, y1: 96, x2: 106, y2: 96 });
    });
    expect([...doc.shapes.values()][0].pin).toBeUndefined();
    expect(radicalDotSpots(doc, doc.atoms.get(end)!, [], 10)).toHaveLength(1);
  });

  it("a lone pair drawn beside a doublet radical (TEMPO's O) doesn't hide its dot", () => {
    const { doc, end } = chainEnd();
    doc.edit('Radical', () => {
      doc.updateAtom(end, { z: 8, radical: 'doublet' });
      doc.addShape({ kind: 'symbol', symbol: 'LonePair', x1: 112, y1: 93, x2: 116, y2: 93 });
    });
    expect(radicalDotSpots(doc, doc.atoms.get(end)!, [], 10)).toHaveLength(1);
  });
});

describe('Contract Label', () => {
  it('a charge-separated nitro group contracted leaves no charge on the label atom', () => {
    const doc = new Doc();
    let n = 0, o1 = 0, o2 = 0;
    doc.edit('Build', () => {
      const c = doc.addAtom(100, 100);
      // (with marks left from a label it had once)
      const nn = doc.addAtom(114, 100, 7, { charge: 1, labelMarks: writeMark({ italic: true }) });
      const a = doc.addAtom(121, 88, 8);
      const b = doc.addAtom(121, 112, 8, { charge: -1 });
      doc.addBond(c.id, nn.id, 1);
      doc.addBond(nn.id, a.id, 2);
      doc.addBond(nn.id, b.id, 1);
      n = nn.id; o1 = a.id; o2 = b.id;
      // (a hidden-charge ⊖ beside the O⁻, and a sign nearest the carbon outside the group)
      doc.updateAtom(b.id, { hideCharge: true });
      doc.addShape({ kind: 'symbol', symbol: 'CircleMinus', x1: 125, y1: 114, x2: 129, y2: 118 });
      doc.addShape({ kind: 'symbol', symbol: 'Plus', x1: 101, y1: 91, x2: 105, y2: 95 });
    });
    const ed = editorFor(doc);
    for (const id of [n, o1, o2]) ed.sel.atoms.add(id);
    expect(ed.contractLabel('NO2', ['NO2'])).toBeNull();
    const a = doc.atoms.get(n)!;
    expect(a.group).toContain('+');
    expect(a.group).toContain('-');
    expect(a.charge).toBe(0);
    expect(a.labelMarks).toBeUndefined();
    // the ⊖ drawn by the O⁻ went with it; the + beside the carbon outside the group stays
    expect([...doc.shapes.values()].map((x) => x.symbol)).toEqual(['Plus']);
    // one undo step brings the atoms back
    doc.undo();
    expect(doc.atoms.get(n)!.charge).toBe(1);
    expect(doc.atoms.has(o2)).toBe(true);
  });
});

/** (R)/(S)-2-butanol drawn with C2's OH wedged or hashed. */
function butanol(display: 'wedge' | 'hashWedge'): { doc: Doc; atoms: Set<number> } {
  const doc = new Doc();
  const ids: number[] = [];
  doc.bulk(() => {
    const c1 = doc.addAtom(100, 110), c2 = doc.addAtom(112, 103), c3 = doc.addAtom(124, 110), c4 = doc.addAtom(136, 103);
    const o = doc.addAtom(112, 89, 8);
    doc.addBond(c1.id, c2.id); doc.addBond(c2.id, c3.id); doc.addBond(c3.id, c4.id);
    doc.addBond(c2.id, o.id, 1, display);
    ids.push(c1.id, c2.id, c3.id, c4.id, o.id);
  });
  return { doc, atoms: new Set(ids) };
}

describe('an attached name follows the stereochemistry', () => {
  it('a wedge made a hash, or the structure mirrored, changes the signature; moving it does not', () => {
    const w = butanol('wedge'), h = butanol('hashWedge');
    expect(stereoSig(w.doc, w.atoms)).not.toBe(stereoSig(h.doc, h.atoms));
    expect(descriptorSig(w.doc, w.atoms, undefined, undefined, true)).not.toBe(descriptorSig(h.doc, h.atoms, undefined, undefined, true));
    // without a name it is the same (the formula doesn't change)
    expect(descriptorSig(w.doc, w.atoms)).toBe(descriptorSig(h.doc, h.atoms));
    const before = stereoSig(w.doc, w.atoms);
    w.doc.edit('Move', () => w.doc.moveAtoms([...w.atoms], 40, 25));
    expect(stereoSig(w.doc, w.atoms)).toBe(before);
    // mirrored left to right with the wedge kept: the other enantiomer
    w.doc.edit('Mirror', () => { for (const id of w.atoms) { const a = w.doc.atoms.get(id)!; w.doc.updateAtom(id, { x: 400 - a.x }); } });
    expect(stereoSig(w.doc, w.atoms)).not.toBe(before);
  });
});

/** 1,4-Dimethylcyclohexane, flat, each methyl drawn with the bond style given. */
function dimethylCyclohexane(d1: 'wedge' | 'hashWedge', d4: 'wedge' | 'hashWedge'): { doc: Doc; atoms: Set<number> } {
  const doc = new Doc();
  const L = doc.style.bondLength;
  doc.bulk(() => {
    const ring: number[] = [];
    for (let k = 0; k < 6; k++) {
      const t = (-90 + 60 * k) * Math.PI / 180;
      ring.push(doc.addAtom(200 + L * Math.cos(t), 200 + L * Math.sin(t)).id);
    }
    ring.forEach((id, k) => doc.addBond(id, ring[(k + 1) % 6], 1));
    for (const [k, d] of [[0, d1], [3, d4]] as const) {
      const a = doc.atoms.get(ring[k])!;
      doc.addBond(ring[k], doc.addAtom(a.x, a.y + (k === 0 ? -L : L)).id, 1, d);
    }
  });
  return { doc, atoms: new Set(doc.atoms.keys()) };
}

/** Decalin, flat, with the H on each ring-fusion carbon drawn as a dot or a dash. */
function decalin(h1: 'dot' | 'dash', h2: 'dot' | 'dash'): { doc: Doc; atoms: Set<number> } {
  const doc = new Doc();
  const L = doc.style.bondLength;
  doc.bulk(() => {
    const at = (x: number, y: number) => doc.addAtom(200 + x * L, 200 + y * L).id;
    const s = Math.sqrt(3) / 2;
    // the two fusion carbons, then the four more of each ring
    const a = at(0, -0.5), b = at(0, 0.5);
    const left = [at(-s, 1), at(-2 * s, 0.5), at(-2 * s, -0.5), at(-s, -1)];
    const right = [at(s, 1), at(2 * s, 0.5), at(2 * s, -0.5), at(s, -1)];
    doc.addBond(a, b);
    for (const r of [left, right]) { doc.addBond(b, r[0]); for (let k = 0; k < 3; k++) doc.addBond(r[k], r[k + 1]); doc.addBond(r[3], a); }
    doc.updateAtom(a, { hDot: h1 });
    doc.updateAtom(b, { hDot: h2 });
  });
  return { doc, atoms: new Set(doc.atoms.keys()) };
}

describe('an attached name follows the stereochemistry of centres with like neighbours', () => {
  // cis- and trans-1,4-dimethylcyclohexane and cis- and trans-decalin are diastereomers
  // (Eliel & Wilen, Stereochemistry of Organic Compounds, Wiley 1994, ch. 11): the name changes
  it('a methyl of 1,4-dimethylcyclohexane changed from a wedge to a hash changes the signature', () => {
    const cis = dimethylCyclohexane('wedge', 'wedge'), trans = dimethylCyclohexane('wedge', 'hashWedge');
    expect(stereoSig(cis.doc, cis.atoms)).not.toBe(stereoSig(trans.doc, trans.atoms));
  });
  it('an H-dot made an H-dash on decalin changes the signature', () => {
    const cis = decalin('dot', 'dot'), trans = decalin('dot', 'dash');
    expect(stereoSig(cis.doc, cis.atoms)).not.toBe(stereoSig(trans.doc, trans.atoms));
  });
  it('a name saved before like neighbours and H-dots were counted is taken up, then worked out again after a flip', () => {
    for (const legacy of [false, true]) {
      const { doc, atoms } = dimethylCyclohexane('wedge', 'wedge');
      // the signature as an older version saved it
      const older = descriptorSig(doc, atoms, undefined, undefined, true, legacy, true);
      expect(older).not.toBe(descriptorSig(doc, atoms, undefined, undefined, true));
      const a = { role: 'descriptors', atoms: [...atoms], show: ['name'], sig: older } as unknown as Attachment;
      const was = doc.version;
      expect(descriptorSigNow(doc, a, atoms).current).toBe(true);
      expect(a.sig).toBe(descriptorSig(doc, atoms, undefined, undefined, true));
      expect(doc.version).toBe(was);
      // a methyl's wedge made a hash afterwards (cis to trans): worked out again
      const bond = [...doc.bonds.values()].find((b) => b.display === 'wedge')!;
      doc.edit('Hash', () => doc.updateBond(bond.id, { display: 'hashWedge' }));
      expect(descriptorSigNow(doc, a, atoms).current, `legacy ${legacy}`).toBe(false);
    }
  });
  it('a name saved now is worked out again when the structure is given its first H-dot', () => {
    // decalin with no H-dot leaves its ring fusion open; given one, it is cis- or trans-decalin,
    // two diastereomers (Eliel & Wilen, Stereochemistry of Organic Compounds, Wiley 1994, ch. 11)
    const { doc, atoms } = decalin('dot', 'dot');
    const fusion = [...doc.atoms.values()].filter((x) => x.hDot).map((x) => x.id);
    doc.edit('No H-dots', () => fusion.forEach((id) => doc.updateAtom(id, { hDot: undefined })));
    const a = { role: 'descriptors', atoms: [...atoms], show: ['name'], sig: descriptorSig(doc, atoms, undefined, undefined, true) } as unknown as Attachment;
    expect(descriptorSigNow(doc, a, atoms).current).toBe(true);
    doc.edit('H-Dot', () => doc.updateAtom(fusion[0], { hDot: 'dot' }));
    expect(descriptorSigNow(doc, a, atoms).current).toBe(false);
  });
  it('an H-dot on an atom without exactly three neighbours is left out of the signature', () => {
    // (the mark stands for the H of a ring-fusion carbon with three bonds drawn; the molfile writes
    // it only there, so on a carbon with more bonds it says nothing about the structure)
    const doc = new Doc();
    const c = doc.edit('Star', () => {
      const mid = doc.addAtom(200, 200).id;
      for (let k = 0; k < 4; k++) doc.addBond(mid, doc.addAtom(200 + 30 * Math.cos(k * Math.PI / 2), 200 + 30 * Math.sin(k * Math.PI / 2)).id);
      return mid;
    });
    const atoms = new Set(doc.atoms.keys());
    const before = stereoSig(doc, atoms);
    doc.edit('H-Dot', () => doc.updateAtom(c, { hDot: 'dot' }));
    expect(stereoSig(doc, atoms)).toBe(before);
  });
});

/** 2-Methylcyclohexanone, flat, with C2's methyl wedged, then drawn as a chair. */
function methylCyclohexanoneChair(): { doc: Doc; atoms: Set<number>; methylBond: number } {
  const doc = new Doc();
  const L = doc.style.bondLength;
  const ring: number[] = [];
  let methylBond = 0;
  doc.bulk(() => {
    for (let k = 0; k < 6; k++) {
      const t = (-90 + 60 * k) * Math.PI / 180;
      ring.push(doc.addAtom(200 + L * Math.cos(t), 200 + L * Math.sin(t)).id);
    }
    ring.forEach((id, k) => doc.addBond(id, ring[(k + 1) % 6], 1));
    const out = (k: number, z: number) => {
      const t = (-90 + 60 * k) * Math.PI / 180, a = doc.atoms.get(ring[k])!;
      return doc.addAtom(a.x + L * Math.cos(t), a.y + L * Math.sin(t), z);
    };
    doc.addBond(ring[0], out(0, 8).id, 2);
    methylBond = doc.addBond(ring[1], out(1, 6).id, 1, 'wedge').id;
  });
  const got = viewRingOf(doc, ring);
  if (!('ring' in got)) throw new Error(got.why);
  doc.edit('Chair', () => { stepRing(doc, got.ring, 'chair'); });
  return { doc, atoms: new Set(doc.atoms.keys()), methylBond };
}

describe('an attached name follows a chair drawing', () => {
  it("mirroring a chair (its configuration shown by its shape) changes the signature", () => {
    const { doc, atoms, methylBond } = methylCyclohexanoneChair();
    // the shape shows the face now, with no wedge
    expect(doc.bonds.get(methylBond)!.display).toBe('solid');
    const before = stereoSig(doc, atoms);
    doc.edit('Mirror', () => { for (const id of atoms) { const a = doc.atoms.get(id)!; doc.updateAtom(id, { x: 600 - a.x }); } });
    expect(stereoSig(doc, atoms)).not.toBe(before);
  });

  it('a name saved before signatures held stereochemistry is taken up without being worked out again', () => {
    const { doc, atoms } = butanol('wedge');
    const legacy = descriptorSig(doc, atoms);
    const a = { role: 'descriptors', atoms: [...atoms], show: ['name'], sig: legacy } as unknown as Attachment;
    const was = doc.version;
    const now = descriptorSigNow(doc, a, atoms);
    expect(now.current).toBe(true);
    expect(a.sig).toBe(descriptorSig(doc, atoms, undefined, undefined, true));
    // nothing changed in the drawing (no undo step, not marked changed)
    expect(doc.version).toBe(was);
    expect(doc.canUndo?.() ?? false).toBe(false);
    // the hash made a wedge afterwards: worked out again
    const bond = [...doc.bonds.values()].find((b) => b.display === 'wedge')!;
    doc.edit('Hash', () => doc.updateBond(bond.id, { display: 'hashWedge' }));
    expect(descriptorSigNow(doc, a, atoms).current).toBe(false);
  });
});

describe('Flip, Keeping Configuration', () => {
  it('turns a ring-fusion H-Dot into an H-Dash, in one undo step', () => {
    const doc = new Doc();
    let fused = 0;
    doc.edit('Build', () => {
      const a = doc.addAtom(100, 100, 6, { hDot: 'dot' }), b = doc.addAtom(114, 100), c = doc.addAtom(107, 88);
      doc.addBond(a.id, b.id); doc.addBond(b.id, c.id); doc.addBond(c.id, a.id);
      fused = a.id;
    });
    const ed = editorFor(doc);
    for (const id of doc.atoms.keys()) ed.sel.atoms.add(id);
    for (const id of doc.bonds.keys()) ed.sel.bonds.add(id);
    ed.flip('h', true);
    expect(doc.atoms.get(fused)!.hDot).toBe('dash');
    doc.undo();
    expect(doc.atoms.get(fused)!.hDot).toBe('dot');
    // a plain flip (the mirror image) leaves it, and says the configuration changed
    expect(ed.flip('h', false)).toBe('stereo');
    expect(doc.atoms.get(fused)!.hDot).toBe('dot');
  });
});

/** A three-membered ring with an H-Dot on one atom. */
function hDotRing(): { doc: Doc; fused: number } {
  const doc = new Doc();
  let fused = 0;
  doc.bulk(() => {
    const a = doc.addAtom(100, 100, 6, { hDot: 'dot' }), b = doc.addAtom(114, 100), c = doc.addAtom(107, 88), d = doc.addAtom(100, 114);
    doc.addBond(a.id, b.id); doc.addBond(b.id, c.id); doc.addBond(c.id, a.id); doc.addBond(a.id, d.id);
    fused = a.id;
  });
  return { doc, fused };
}

describe('H-Dots turned over with the other mirror images', () => {
  it('3-D Rotation: a flat sheet seen from behind shows an H-Dash', () => {
    const { doc, fused } = hDotRing();
    const turn = sheetTurn(doc, doc.atoms.keys());
    // half a turn about the page's up and down
    doc.edit('Turn', () => turn.apply(doc, [-1, 0, 0, 0, 1, 0, 0, 0, -1]));
    expect(doc.atoms.get(fused)!.hDot).toBe('dash');
    doc.edit('Turn back', () => turn.apply(doc, [1, 0, 0, 0, 1, 0, 0, 0, 1]));
    expect(doc.atoms.get(fused)!.hDot).toBe('dot');
  });

  it('3-D Rotation: a structure with depth (turned as a solid) turned round shows an H-Dash', () => {
    const { doc, fused } = hDotRing();
    // (one atom well off the page: the structure turns as a solid, not a flat sheet)
    const far = [...doc.atoms.keys()].find((id) => doc.atoms.get(id)!.y === 114)!;
    doc.bulk(() => { for (const id of doc.atoms.keys()) doc.updateAtom(id, { depth: id === far ? 12 : 0 }); });
    const turn = sheetTurn(doc, doc.atoms.keys());
    doc.edit('Turn', () => turn.apply(doc, [-1, 0, 0, 0, 1, 0, 0, 0, -1]));
    expect(doc.atoms.get(fused)!.hDot).toBe('dash');
  });

  it("Clean Up's flipped layout turns it over", () => {
    const { doc, fused } = hDotRing();
    const ed = editorFor(doc);
    const best = cleanUpOptions(doc, new Set(doc.atoms.keys()))[0];
    ed.applyCleanUp([turnOption(best, 0, true)]);
    expect(doc.atoms.get(fused)!.hDot).toBe('dash');
  });
});

describe('a chair with one stereocentre', () => {
  it("2-methylcyclohexanone's methyl, drawn plain, is wavy on the chair (either face)", () => {
    const doc = new Doc();
    const L = doc.style.bondLength;
    const ring: number[] = [];
    let methylBond = 0;
    doc.bulk(() => {
      for (let k = 0; k < 6; k++) {
        const t = (-90 + 60 * k) * Math.PI / 180;
        ring.push(doc.addAtom(200 + L * Math.cos(t), 200 + L * Math.sin(t)).id);
      }
      ring.forEach((id, k) => doc.addBond(id, ring[(k + 1) % 6], 1));
      const out = (k: number, z: number) => {
        const t = (-90 + 60 * k) * Math.PI / 180, a = doc.atoms.get(ring[k])!;
        return doc.addAtom(a.x + L * Math.cos(t), a.y + L * Math.sin(t), z);
      };
      doc.addBond(ring[0], out(0, 8).id, 2);
      methylBond = doc.addBond(ring[1], out(1, 6).id, 1).id;
    });
    const got = viewRingOf(doc, ring);
    if (!('ring' in got)) throw new Error(got.why);
    doc.edit('Chair', () => { stepRing(doc, got.ring, 'chair'); });
    expect(doc.bonds.get(methylBond)!.display).toBe('wavy');
  });
});

describe('reaction SMILES and enhanced stereo', () => {
  it('a racemic (&1) species copied as reaction SMILES keeps its group', () => {
    const { doc, atoms } = butanol('wedge');
    doc.edit('Rac', () => doc.updateAtom([...atoms][1], { enhStereo: { type: 'and', group: 1 } }));
    const { file, engine } = speciesMolfiles(doc, atoms, '', { maps: true, smiles: true });
    // the RXN file's molfile is the one Save As MOL writes: V3000, which holds the and group
    // (BIOVIA CTfile Formats, V3000 MDLV30/STERAC collections), with the reason the copied RXN
    // V3000 file's message gives (Copy Reaction as RXN makes a step with it RXN V3000)
    expect(file.molblock).toContain('V3000');
    expect(file.molblock).toContain('MDLV30/STERAC1');
    expect(file.v3000Because).toBeTruthy();
    const res = respond(RDKit, { type: 'analyze', id: 1, mols: [{ molblock: engine.molblock, map: engine.map }] } as never) as { results: { smiles: string }[] };
    expect(res.results[0].smiles).toContain('&1:');
  });

  it('two pasted species each numbered &1 stay two groups', () => {
    const { doc: src, atoms } = butanol('wedge');
    src.edit('Rac', () => src.updateAtom([...atoms][1], { enhStereo: { type: 'and', group: 1 } }));
    const mb = speciesMolfiles(src, atoms, '', { smiles: true }).engine.molblock;
    const doc = new Doc();
    let a: number[] = [], b: number[] = [];
    doc.edit('Paste Reaction', () => { a = addMolfile(doc, mb, 0, 0); b = addMolfile(doc, mb, 100, 0); });
    const groupOf = (ids: number[]) => ids.map((id) => doc.atoms.get(id)!.enhStereo).find((e) => e)!;
    expect(groupOf(a)).toEqual({ type: 'and', group: 1 });
    expect(groupOf(b)).toEqual({ type: 'and', group: 2 });
  });
});

describe('CDXML labels with a mass number', () => {
  it('a ¹⁸O label is placed where an ¹⁶O one is (ChemDraw draws the number from Isotope)', () => {
    const make = (iso: number) => {
      const doc = new Doc();
      doc.bulk(() => {
        const c = doc.addAtom(100, 100), o = doc.addAtom(114.4, 100, 8, iso ? { isotope: iso } : {});
        doc.addBond(c.id, o.id, 1);
      });
      const xml = writeCdxml(doc);
      const t = /<n[^>]*Element="8"[^>]*>\s*<t([^>]*)>/.exec(xml)?.[1] ?? '';
      return { p: /\sp="([^"]*)"/.exec(t)?.[1], box: /BoundingBox="([^"]*)"/.exec(t)?.[1], xml };
    };
    const plain = make(0), heavy = make(18);
    expect(heavy.xml).toContain('Isotope="18"');
    expect(heavy.p).toBeDefined();
    expect(heavy.p).toBe(plain.p);
    expect(heavy.box).toBe(plain.box);
  });
});

describe('copy and paste keeps stereo groups apart', () => {
  it('a structure drawn &1 pasted into a drawing with an &1 becomes &2', () => {
    const { doc, atoms } = butanol('wedge');
    const centre = [...atoms][1];
    doc.edit('Rac', () => doc.updateAtom(centre, { enhStereo: { type: 'and', group: 1 } }));
    const sel = { atoms: new Set(atoms), bonds: new Set(doc.bonds.keys()), captions: new Set<number>(), arrows: new Set<number>(), shapes: new Set<number>() };
    const copied = extractDrawing(doc, sel);
    const pasted = insertDrawing(doc, copied, { x: 300, y: 100 });
    const groups = [...pasted.atoms].map((id) => doc.atoms.get(id)!.enhStereo).filter((e) => e);
    expect(groups).toEqual([{ type: 'and', group: 2 }]);
    expect(doc.atoms.get(centre)!.enhStereo).toEqual({ type: 'and', group: 1 });
    void copyDrawing;
  });
});

describe('energy diagram skeleton', () => {
  it("a hydrogen on the move (full bond to O, partial to N) isn't also counted in O's label", () => {
    // water's O with two H, one passing to an ammonia N (a proton transfer's transition state)
    const atoms = [
      { el: 'O', x: 0, y: 0, z: 0 }, { el: 'H', x: 0.96, y: 0, z: 0 }, { el: 'H', x: -0.24, y: 0.93, z: 0 },
      { el: 'N', x: 2.3, y: 0, z: 0 },
    ];
    const bonds = [
      { i: 0, j: 1, order: 1, partial: false }, { i: 0, j: 2, order: 1, partial: false },
      { i: 1, j: 3, order: 1, partial: true },
    ];
    // O's label counts only the H that is not drawn on its own: OH, not OH2
    expect(hydrogensOn(atoms as never, bonds, 0)).toBe(1);
  });

  it('a moving hydrogen left out of the drawing is counted in its label instead', () => {
    const atoms = [
      { el: 'O', x: 0, y: 0, z: 0 }, { el: 'H', x: 0.96, y: 0, z: 0 }, { el: 'H', x: -0.24, y: 0.93, z: 0 },
      { el: 'N', x: 2.3, y: 0, z: 0 },
    ];
    const bonds = [
      { i: 0, j: 1, order: 1, partial: false }, { i: 0, j: 2, order: 1, partial: false },
      { i: 1, j: 3, order: 1, partial: true },
    ];
    const label = (hidden: Set<number>) => {
      const doc = new Doc();
      let texts: string[] = [];
      doc.edit('Skeleton', () => {
        const d = drawSkeleton(doc, plainMeasure(doc), atoms as never, bonds, undefined, { x1: 0, y1: 0, x2: 200, y2: 200 }, 14, false, hidden);
        texts = d.captions.map((id) => doc.captions.get(id)!.runs.map((r) => r.text).join(''));
      });
      return texts;
    };
    // drawn: O's label is OH or HO (the moving H is its own atom); hidden: H2O or OH2, nothing lost
    const oxygen = (t: string[]) => t.find((x) => x.includes('O'));
    expect(oxygen(label(new Set()))).toMatch(/^(OH|HO)$/);
    expect(oxygen(label(new Set([1])))).toMatch(/^(OH2|H2O)$/);
  });
});
