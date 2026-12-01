// @vitest-environment jsdom
//
// Structures and labels (outside review): typed labels (Ac is acetyl, C2H3 keeps its carbons, a
// radical cation keeps its charge), isotopes and radicals drawn, Contract Label's charge, a name's
// stereochemistry, H-Dots in a flip, a chair's lone stereocentre, enhanced stereo through reaction
// SMILES and pasted species, and the energy diagram's moving hydrogen.
//
// Chemistry used: "Ac" is the acetyl group, CH3C(=O)– (IUPAC 2013 recommendations, P-65.1.7.4,
// and the ACS Guide to Scholarly Communication's list of abbreviations); actinium is element 89
// (IUPAC periodic table). A mass number is written as a left superscript, ¹³C (IUPAC Red Book 2005,
// IR-3.3). The nitro group is drawn charge-separated, –N⁺(=O)O⁻, overall neutral (Clayden, Organic
// Chemistry, 2nd ed., ch. 2). 2-Butanol's C2 is a stereocentre (Clayden, ch. 14); 2-methyl-
// cyclohexanone's C2 is its only stereocentre and the compound is chiral (Eliel and Wilen,
// Stereochemistry of Organic Compounds, 1994, ch. 11). An "&1" CXSMILES field marks an AND
// (racemic) group (ChemAxon, "ChemAxon Extended SMILES and SMARTS"); two structures' &1 groups are
// two separate mixtures (BIOVIA CTfile Formats 2020, MDLV30/STERACn).

import { describe, it, expect, beforeAll } from 'vitest';
import { createRequire } from 'node:module';
import { Doc } from '../src/model';
import { Editor } from '../src/editor/editor';
import { Renderer } from '../src/render/renderer';
import { labelSpec, layoutLabel } from '../src/chem/labels';
import { radicalDotSpots } from '../src/render/radical-dots';
import { recordPicture } from '../src/render/picture';
import { descriptorSig, stereoSig } from '../src/editor/attached';
import { stepRing, viewRingOf } from '../src/chem/ring-views';
import { speciesMolfiles } from '../src/chem/molfile';
import { addMolfile } from '../src/io/chem-formats';
import { respond } from '../src/worker/chem-respond';
import { hydrogensOn } from '../src/chem/qm-bonds';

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
    // Pr (propyl) and Ts (tosyl) too
    doc.edit('Label', () => ed.applyLabel(end, 'Ts'));
    expect(doc.atoms.get(end)!.label).toBe('Ts');
    // the periodic table's pick is the element: actinium, Z = 89
    ed.sel.atoms.clear();
    ed.sel.atoms.add(end);
    ed.pickElement(89);
    expect(doc.atoms.get(end)!.label).toBeNull();
    expect(doc.atoms.get(end)!.z).toBe(89);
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

  it('relabelling an atom shown with a radical-cation sign keeps its charge', () => {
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
    // a carbene's pair
    doc.edit('Carbene', () => doc.updateAtom(end, { radical: 'singlet' }));
    expect(radicalDotSpots(doc, doc.atoms.get(end)!, [], 10)).toHaveLength(2);
    doc.edit('Dot', () => { doc.updateAtom(end, { radical: 'doublet' }); doc.addShape({ kind: 'symbol', symbol: 'Electron', x1: 114, y1: 94, x2: 114, y2: 94 }); });
    expect(radicalDotSpots(doc, doc.atoms.get(end)!, [], 10)).toHaveLength(0);
  });
});

describe('Contract Label', () => {
  it('a charge-separated nitro group contracted leaves no charge on the label atom', () => {
    const doc = new Doc();
    let n = 0, o1 = 0, o2 = 0;
    doc.edit('Build', () => {
      const c = doc.addAtom(100, 100);
      const nn = doc.addAtom(114, 100, 7, { charge: 1 });
      const a = doc.addAtom(121, 88, 8);
      const b = doc.addAtom(121, 112, 8, { charge: -1 });
      doc.addBond(c.id, nn.id, 1);
      doc.addBond(nn.id, a.id, 2);
      doc.addBond(nn.id, b.id, 1);
      n = nn.id; o1 = a.id; o2 = b.id;
    });
    const ed = editorFor(doc);
    for (const id of [n, o1, o2]) ed.sel.atoms.add(id);
    expect(ed.contractLabel('NO2', ['NO2'])).toBeNull();
    const a = doc.atoms.get(n)!;
    expect(a.group).toContain('+');
    expect(a.group).toContain('-');
    expect(a.charge).toBe(0);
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
    // the RXN file's molfile stays V2000
    expect(file.molblock).toContain('V2000');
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
});
