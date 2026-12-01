// @vitest-environment jsdom
// A sawhorse is drawn as a structure, so its two middle atoms must be the atoms of the bond it
// shows: a C-O or C-N bond is not drawn as C-C, and a charge or an isotope on either atom is kept.
//
// Textbook molecules only: methanol (H3C-OH), the methylammonium ion (H3C-NH3+), 13C-labeled
// methanol, methoxy and dimethylamino groups, nitromethane (H3C-N+(=O)O-) and dimethyl sulfoxide
// ((H3C)2S=O), drawn as in Clayden, Greeves and Warren, Organic Chemistry, 2nd ed. (Oxford
// University Press, 2012). Atomic numbers C 6, N 7, O 8, S 16 from the IUPAC Periodic Table of the
// Elements (https://iupac.org/what-we-do/periodic-table-of-elements/).
import { describe, it, expect } from 'vitest';
import { Doc } from '../src/model';
import { NEWMAN_LOOK, putNewman, type NewmanData } from '../src/design/newman';
import { putTorsion, type TorsionData } from '../src/design/torsion';
import { extrema, fitProfile } from '../src/chem/torsion-profile';
import { plainMeasure } from '../src/chem/reaction';
import type { NewmanGroup } from '../src/chem/newman';
import { writeCdxml } from '../src/io/cdxml-write';
import { readCdxml } from '../src/io/cdxml';
import { newmanCentres } from '../src/design/newman';
import { toMolfile } from '../src/chem/molfile';
import { readMolfile } from '../src/io/chem-formats';
import { labelSpec } from '../src/chem/labels';
import { labelHydrogens } from '../src/chem/hydrogen-count';

const g = (atom: number, angle: number, label: string): NewmanGroup => ({ atom, angle, label, size: label === 'H' ? 0 : 1 });
const front = [g(1, 0, 'CH3'), g(2, 120, 'H'), g(3, 240, 'H')], back = [g(4, 60, 'H'), g(5, 180, 'H'), g(6, 300, 'H')];
const sawhorse = (more: Partial<NewmanData> = {}): NewmanData => ({ kind: 'sawhorse', front, back, turn: 0, conformer: 0, source: 'angle', look: structuredClone(NEWMAN_LOOK), ...more });

/** The two middle atoms of a sawhorse: the first two atoms it made (the front one, then the back one). */
function middle(doc: Doc, id: number) {
  const [f, b] = doc.shapes.get(id)!.frame!.atoms.map((a) => doc.atoms.get(a)!);
  return { f, b };
}

describe('sawhorse middle atoms', () => {
  it('are the elements of the bond (C-O, N-C), not carbon', () => {
    const doc = new Doc();
    const m = plainMeasure(doc);
    let id = 0;
    doc.edit('Sawhorse', () => { id = putNewman(doc, m, sawhorse({ centres: [{ z: 8, charge: 0, isotope: 0 }, { z: 7, charge: 0, isotope: 0 }] }), { x: 300, y: 300 }); });
    const { f, b } = middle(doc, id);
    expect(f.z).toBe(8);
    expect(b.z).toBe(7);
  });

  it('keep the charge and isotope of the atoms', () => {
    const doc = new Doc();
    const m = plainMeasure(doc);
    let id = 0;
    doc.edit('Sawhorse', () => { id = putNewman(doc, m, sawhorse({ centres: [{ z: 7, charge: 1, isotope: 15 }, { z: 6, charge: 0, isotope: 13 }] }), { x: 300, y: 300 }); });
    const { f, b } = middle(doc, id);
    expect([f.z, f.charge, f.isotope]).toEqual([7, 1, 15]);
    expect([b.z, b.charge, b.isotope]).toEqual([6, 0, 13]);
  });

  it('are carbon when the projection keeps no atoms (older files)', () => {
    const doc = new Doc();
    const m = plainMeasure(doc);
    let id = 0;
    doc.edit('Sawhorse', () => { id = putNewman(doc, m, sawhorse(), { x: 300, y: 300 }); });
    const { f, b } = middle(doc, id);
    expect([f.z, f.charge, f.isotope, b.z]).toEqual([6, 0, 0, 6]);
  });

  it('stay when the projection is turned and when the file is saved and opened', () => {
    const doc = new Doc();
    const m = plainMeasure(doc);
    const d = sawhorse({ centres: [{ z: 8, charge: 0, isotope: 0 }, { z: 6, charge: 0, isotope: 0 }] });
    let id = 0;
    doc.edit('Sawhorse', () => { id = putNewman(doc, m, d, { x: 300, y: 300 }); });
    doc.edit('Turn', () => { putNewman(doc, m, { ...d, turn: 60 }, { x: 300, y: 300 }, id); });
    expect(middle(doc, id).f.z).toBe(8);
    const back = readCdxml(writeCdxml(doc)).doc;
    const s = [...back.shapes.values()].find((x) => x.newman)!;
    expect(s.newman!.centres).toEqual(d.centres);
  });
});

describe('sawhorse middle atoms that are not carbon', () => {
  /** The hydrogens a drawn atom shows of its own (none for a label of the bare symbol). */
  const ownH = (doc: Doc, id: number) => {
    const a = doc.atoms.get(id)!;
    return a.label ? labelHydrogens(a.label, a.z) : labelSpec(a.z, a.label, a.charge, a.isotope, doc.valenceSum(id), doc.degree(id))?.hCount;
  };

  it('keep two bonds on the O of methanol, and no hydrogen of their own', () => {
    // methanol down its C-O bond: three H in front on the C, the one H behind on the O
    const doc = new Doc();
    const m = plainMeasure(doc);
    let id = 0;
    const d = sawhorse({ back: [g(4, 180, 'H')], centres: [{ z: 6 }, { z: 8 }] });
    doc.edit('Sawhorse', () => { id = putNewman(doc, m, d, { x: 300, y: 300 }); });
    const { b } = middle(doc, id);
    expect(b.z).toBe(8);
    expect(doc.degree(b.id)).toBe(2);
    expect(ownH(doc, b.id)).toBe(0);
  });

  it('show no hydrogens of their own when a group is double bonded (nitromethane N+, DMSO S)', () => {
    // every group is drawn with a single bond, so the valence rule would add an H to N+ (NH+) and to S (SH)
    for (const [z, charge, back] of [
      [7, 1, [g(4, 90, 'O'), g(5, 270, 'O')]],
      [16, 0, [g(4, 90, 'O'), g(5, 270, 'CH3')]],
    ] as const) {
      const doc = new Doc();
      const m = plainMeasure(doc);
      let id = 0;
      doc.edit('Sawhorse', () => { id = putNewman(doc, m, sawhorse({ back: [...back], centres: [{ z: 6 }, { z, charge }] }), { x: 300, y: 300 }); });
      const { b } = middle(doc, id);
      expect([b.z, b.charge]).toEqual([z, charge]);
      expect(ownH(doc, b.id)).toBe(0);
      // and a carbon stays an unlabeled carbon
      expect(middle(doc, id).f.label).toBeNull();
    }
  });

  it('are the O or N of a bond to a label (MeO, Me2N, NH3+), with its charge, not the carbon it is drawn on', () => {
    for (const [label, z, charge] of [['MeO', 8, 0], ['OMe', 8, 0], ['Me2N', 7, 0], ['NH3+', 7, 1]] as const) {
      const doc = new Doc();
      let c = 0, l = 0;
      doc.edit('Draw', () => { c = doc.addAtom(0, 0, 6).id; l = doc.addAtom(14.4, 0, 6, { label }).id; doc.addBond(c, l); });
      const ex = toMolfile(doc, [c, l], '');
      const fi = ex.map.indexOf(c), bi = ex.map.indexOf(l);
      expect(newmanCentres(doc, readMolfile(ex.molblock), ex.map, fi, bi)).toEqual([{ z: 6 }, { z, ...(charge ? { charge } : {}) }]);
      // looked at from the other end, the other way round
      expect(newmanCentres(doc, readMolfile(ex.molblock), ex.map, bi, fi)).toEqual([{ z, ...(charge ? { charge } : {}) }, { z: 6 }]);
    }
  });

  it('gives the O of a 13C-marked atom labeled OMe no isotope', () => {
    // (the 13 is on the drawn carbon the label stands on, which the label replaces: no oxygen-13)
    const doc = new Doc();
    const [c, label] = doc.edit('Draw', () => {
      const c = doc.addAtom(0, 0);
      const label = doc.addAtom(14.4, 0, 6, { label: 'OMe', group: 'OC', isotope: 13 });
      doc.addBond(c.id, label.id);
      return [c.id, label.id];
    });
    const ex = toMolfile(doc, [c, label], '');
    const centres = newmanCentres(doc, readMolfile(ex.molblock), ex.map, ex.map.indexOf(c), ex.map.indexOf(label))!;
    expect(centres[1].z).toBe(8);
    expect(centres[1].isotope).toBeUndefined();
  });

  it('draws the oxygen isotope from an expanded abbreviation in a sawhorse', () => {
    // Oxygen-18 mass number and atomic number: NIST Atomic Weights and Isotopic Compositions for Oxygen.
    const doc = new Doc();
    const [c, label] = doc.edit('Draw', () => {
      const c = doc.addAtom(0, 0);
      const label = doc.addAtom(14.4, 0, 6, { label: 'OMe', group: '[18O]C' });
      doc.addBond(c.id, label.id);
      return [c.id, label.id];
    });
    const ex = toMolfile(doc, [c, label], '');
    const centres = newmanCentres(doc, readMolfile(ex.molblock), ex.map, ex.map.indexOf(c), ex.map.indexOf(label))!;
    const projection = new Doc();
    const id = projection.edit('Sawhorse', () => putNewman(projection, plainMeasure(projection), sawhorse({ centres }), { x: 300, y: 300 }));
    expect(middle(projection, id).b).toMatchObject({ z: 8, isotope: 18 });
  });

  it('keep the isotope and radical of the drawn atoms', () => {
    // 13C-labeled methanol, and the methoxyl radical H3C-O•
    const doc = new Doc();
    let c = 0, o = 0;
    doc.edit('Draw', () => { c = doc.addAtom(0, 0, 6, { isotope: 13 }).id; o = doc.addAtom(14.4, 0, 8, { radical: 'doublet' }).id; doc.addBond(c, o); });
    const ex = toMolfile(doc, [c, o], '');
    const centres = newmanCentres(doc, readMolfile(ex.molblock), ex.map, ex.map.indexOf(c), ex.map.indexOf(o))!;
    expect(centres).toEqual([{ z: 6, isotope: 13 }, { z: 8, radical: 'doublet' }]);
    const doc2 = new Doc();
    let id = 0;
    doc2.edit('Sawhorse', () => { id = putNewman(doc2, plainMeasure(doc2), sawhorse({ back: [g(4, 180, 'CH3')], centres }), { x: 300, y: 300 }); });
    const { f, b } = middle(doc2, id);
    expect([f.isotope, b.radical]).toEqual([13, 'doublet']);
  });

  it('are carbon when a file gives an element that does not exist', () => {
    const doc = new Doc();
    let id = 0;
    const bad = [{ z: 999, charge: 'x', isotope: -3 }, { z: 'O' }] as unknown as [{ z: number }, { z: number }];
    doc.edit('Sawhorse', () => { id = putNewman(doc, plainMeasure(doc), sawhorse({ centres: bad }), { x: 300, y: 300 }); });
    const { f, b } = middle(doc, id);
    expect([f.z, f.charge, f.isotope, f.label, b.z]).toEqual([6, 0, 0, null, 6]);
  });
});

describe('the boxed sawhorse of a torsion chart', () => {
  it('draws the atoms of its bond', () => {
    const points = Array.from({ length: 24 }, (_, i) => ({ phi: i * 15, energy: 1.5 * (1 + Math.cos((3 * i * 15 * Math.PI) / 180)) }));
    const profile = fitProfile(points);
    const d: TorsionData = {
      profile, extrema: extrema(profile), front, back, centres: [{ z: 8, charge: 0, isotope: 0 }, { z: 6, charge: 0, isotope: 0 }], phi0: 60,
      unit: 'kcal/mol', insets: 'all', names: 'textbook', barriers: true, barrierColor: '#1a56db', digits: 1,
      w: 26 * 14.4, h: 8 * 14.4, look: structuredClone(NEWMAN_LOOK), sawhorse: true, points,
    };
    const doc = new Doc();
    const m = plainMeasure(doc);
    let id = 0;
    doc.edit('Chart', () => { id = putTorsion(doc, m, d, { x: 100, y: 200 }); });
    const atoms = doc.shapes.get(id)!.frame!.atoms.map((a) => doc.atoms.get(a)!);
    expect(atoms.slice(0, 2).map((a) => a.z)).toEqual([8, 6]);
    // without them, carbon
    const doc2 = new Doc();
    let id2 = 0;
    doc2.edit('Chart', () => { id2 = putTorsion(doc2, plainMeasure(doc2), { ...d, centres: undefined }, { x: 100, y: 200 }); });
    expect(doc2.shapes.get(id2)!.frame!.atoms.slice(0, 2).map((a) => doc2.atoms.get(a)!.z)).toEqual([6, 6]);
  });
});
