// An SI compound's structure.mol (and a Compound Library entry) is kept as the molfile written for
// files, while every formula, weight, SMILES and check is worked out from the engine's molfile of
// it (engineMolfileOf). The new functions are imported inside the tests, so this file loads on the
// code before them.
import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'module';
import { Doc } from '../src/model';
import { bondHapto } from '../src/chem/hapto';
import { addChiralFlag } from '../src/chem/chiral-flag';
import { molFacts } from '../src/si/chem';
import { molfileProblems } from '../src/si/live-si';
import { ACS_1996 } from '../src/style';

const L = 14.4;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 60000);

const kept = async () => {
  const m = await import('../src/io/chem-formats') as Record<string, unknown>;
  expect(typeof m.molfileToKeep).toBe('function');
  expect(typeof m.engineMolfileOf).toBe('function');
  return {
    keep: (d: Doc) => (m.molfileToKeep as (d: Doc, ids: number[]) => string)(d, [...d.atoms.keys()]),
    engine: (mol: string) => (m.engineMolfileOf as (mol: string, style: typeof ACS_1996) => string)(mol, ACS_1996),
  };
};

/** Ferrocene drawn with two η⁵-Cp rings on Fe (Crabtree, The Organometallic Chemistry of the Transition Metals, ch. 5). */
function ferrocene(): Doc {
  const doc = new Doc();
  doc.edit('Fc', () => {
    const fe = doc.addAtom(100, 100, 26).id;
    for (const cy of [60, 140]) {
      const n = 5, r = L / (2 * Math.sin(Math.PI / n));
      const cp = Array.from({ length: n }, (_, i) => doc.addAtom(100 + 1.3 * r * Math.cos((2 * Math.PI * i) / n + 0.3), cy + 0.8 * r * Math.sin((2 * Math.PI * i) / n + 0.3)).id);
      cp.forEach((id, i) => doc.addBond(id, cp[(i + 1) % n], i === 0 || i === 2 ? 2 : 1));
      bondHapto(doc, fe, cp);
    }
  });
  return doc;
}

/** Cr(CO)₆ drawn with plain Cr–C bonds and C≡O triple bonds, no charges (Miessler, Fischer and Tarr, Inorganic Chemistry, 5th ed., 13.3.1). */
function chromiumHexacarbonyl(): Doc {
  const doc = new Doc();
  doc.edit('Cr(CO)6', () => {
    const cr = doc.addAtom(0, 0, 24);
    for (let i = 0; i < 6; i++) {
      const ang = (i / 6) * 2 * Math.PI;
      const c = doc.addAtom(20 * Math.cos(ang), 20 * Math.sin(ang), 6);
      const o = doc.addAtom(40 * Math.cos(ang), 40 * Math.sin(ang), 8);
      doc.addBond(c.id, o.id, 3);
      doc.addBond(c.id, cr.id, 1);
    }
  });
  return doc;
}

describe('an SI structure kept as the molfile written for files', () => {
  it('gives an organometallic compound its formula and weight, worked out from the engine molfile', async () => {
    const { keep, engine } = await kept();
    // ferrocene, C10H10Fe, 186.03; chromium hexacarbonyl, C6CrO6, 220.06 (CRC Handbook of Chemistry
    // and Physics, 97th ed., Physical Constants of Inorganic Compounds)
    for (const [d, formula, mw] of [[ferrocene(), 'C10H10Fe', 186.03], [chromiumHexacarbonyl(), 'C6CrO6', 220.06]] as const) {
      const mol = keep(d);
      const f = molFacts(RDKit, engine(mol));
      expect(f?.info?.formula, formula).toBe(formula);
      expect(f!.info!.mw).toBeCloseTo(mw, 1);
      expect(f!.generic).toEqual([]);
      // (the same engine molfile, read again, is not worked out a second time)
      expect(engine(mol)).toBe(engine(mol));
    }
    // (the hapto rings are kept as V3000 coordination bonds to "*" atoms, which the engine alone can't weigh)
    expect(keep(ferrocene())).toMatch(/V3000/);
  });

  it('keeps no atom-map numbers, so none reach the SI SMILES', async () => {
    const { keep, engine } = await kept();
    // ethanol, CCO, with map numbers drawn on its atoms (as a reaction drawing has them)
    const d = new Doc();
    d.edit('EtOH', () => {
      const a = d.addAtom(0, 0, 6, { mapNo: 1 }), b = d.addAtom(L, -L / 2, 6, { mapNo: 2 }), o = d.addAtom(2 * L, 0, 8, { mapNo: 3 });
      d.addBond(a.id, b.id, 1);
      d.addBond(b.id, o.id, 1);
    });
    const mol = keep(d);
    expect(mol.split('\n').slice(4, 7).every((l) => Number(l.slice(60, 63)) === 0)).toBe(true);
    const m = RDKit.get_mol(engine(mol));
    try { expect(m.get_smiles()).toBe('CCO'); } finally { m.delete(); }
  });

  it('a structure with a Rac chiral flag is kept as V3000, can be set back through the live SI tools, and is weighed', async () => {
    const { keep, engine } = await kept();
    // alanine, C3H7NO2, 89.09 (CRC Handbook of Chemistry and Physics, 97th ed.), drawn with a hashed wedge and a Rac flag
    const d = new Doc();
    d.edit('Ala', () => {
      const ca = d.addAtom(0, 0), me = d.addAtom(-L * 0.87, L / 2), n = d.addAtom(0, -L, 7), c = d.addAtom(L * 0.87, L / 2), o1 = d.addAtom(L * 1.73, 0, 8), o2 = d.addAtom(L * 0.87, L * 1.5, 8);
      d.addBond(ca.id, me.id, 1, 'hashWedge'); d.addBond(ca.id, n.id); d.addBond(ca.id, c.id); d.addBond(c.id, o1.id, 2); d.addBond(c.id, o2.id);
      addChiralFlag(d, [ca.id, me.id, n.id, c.id, o1.id, o2.id], 'Racemic');
    });
    const mol = keep(d);
    expect(mol).toMatch(/V3000/);
    expect(mol).toMatch(/MDLV30\/STERAC1/);
    expect(molfileProblems(mol)).toEqual([]);
    const f = molFacts(RDKit, engine(mol));
    expect(f?.info?.formula).toBe('C3H7NO2');
    expect(f!.info!.mw).toBeCloseTo(89.09, 1);
    expect(f!.generic).toEqual([]);
    // and the ferrocene one, V3000 with its hapto bonds, can be set back too
    expect(molfileProblems(keep(ferrocene()))).toEqual([]);
  });
});

describe('kept molfiles, as the outside review found them', () => {
  /** A V3000 molfile with these atom lines (M  V30 written before each) and one bond, from atom 1 to 2. */
  const v3 = (atoms: string[], n = 2) => `\n  Chemweav          2D\n\n  0  0  0     0  0            999 V3000\nM  V30 BEGIN CTAB\nM  V30 COUNTS ${n} 1 0 0 0\nM  V30 BEGIN ATOM\n${atoms.map((l) => `M  V30 ${l}`).join('\n')}\nM  V30 END ATOM\nM  V30 BEGIN BOND\nM  V30 1 1 1 2\nM  V30 END BOND\nM  V30 END CTAB\nM  END\n`;

  it('a structure kept with a label such as OMe can be set back through the live SI tools', async () => {
    const { keep } = await kept();
    // methyl acetate, CH3C(=O)OCH3 (IUPAC, Nomenclature of Organic Chemistry, 2013, P-65.6.3.2), its methoxy group drawn as the label OMe
    const d = new Doc();
    d.edit('ester', () => {
      const me = d.addAtom(0, 0, 6), c = d.addAtom(L, -L / 2, 6), o = d.addAtom(L, -1.5 * L, 8), ome = d.addAtom(2 * L, 0, 8, { label: 'OMe' });
      d.addBond(me.id, c.id); d.addBond(c.id, o.id, 2); d.addBond(c.id, ome.id);
    });
    const mol = keep(d);
    expect(mol).toMatch(/M {2}SMT +\d+ OMe/);
    expect(molfileProblems(mol)).toEqual([]);
  });

  it('a V3000 molfile: its atoms\' spots compared as numbers in x and y, its lines that go on joined, and an atom list refused', () => {
    // (two atoms differing only in z, or written 0 and 0.0, are drawn on the same spot)
    expect(molfileProblems(v3(['1 C 0 0 0 0', '2 C 0 0 1 0']))).toEqual([expect.stringMatching(/same spot/)]);
    expect(molfileProblems(v3(['1 C 0 0 0 0', '2 C 0.0 0 0 0']))).toEqual([expect.stringMatching(/same spot/)]);
    // (atom lines a writer broke at 80 characters, each going on with "-", BIOVIA CTfile Formats 2020, V3000)
    expect(molfileProblems(v3(['1 C 1000.1234 1000.1234 0 0 CHG=1 -', 'VAL=4', '2 C 2000.1234 1000.1234 0 0 CHG=-1 -', 'VAL=4']))).toEqual([]);
    // (an atom list, carbon or nitrogen, is a query: it has no formula)
    expect(molfileProblems(v3(['1 C 0 0 0 0', '2 [C,N] 1.5 0 0 0']))).toEqual([expect.stringMatching(/atom list/)]);
    expect(molfileProblems(v3(['1 C 0 0 0 0', '2 NOT [C,N] 1.5 0 0 0']))).toEqual([expect.stringMatching(/atom list/)]);
    expect(molfileProblems(v3(['1 C 0 0 0 0', '2 O 1.5 0 0 0']))).toEqual([]);
  });

  it('a V3000 line of unclosed brackets is read in one pass', async () => {
    const { readMolfile } = await import('../src/io/chem-formats');
    const mol = v3(['1 C 0 0 0 0', `2 O 1.5 0 0 0 X=${'('.repeat(200000)}`]);
    const t = performance.now();
    readMolfile(mol);
    expect(performance.now() - t).toBeLessThan(2000);
  });

  it('only a molfile kept here as written for files is worked out again for the engine', async () => {
    const { engine } = await kept();
    const { toMolfile } = await import('../src/chem/molfile');
    // (one written for the engine here before structures were kept for files: Cr(CO)6 with its dative Cr–C bonds, type 9)
    const old = toMolfile(chromiumHexacarbonyl(), chromiumHexacarbonyl().atoms.keys(), '').molblock;
    expect(old).toMatch(/^ +\d+ +\d+ +9 +0$/m);
    expect(engine(old)).toBe(old);
    // (another program's, here a 3-D L-alanine whose configuration is in its z coordinates, with a 13C
    // as the atom line's mass difference: the drawing would keep neither)
    const other = '\n  OtherPrg          3D\n\n  6  5  0  0  0  0  0  0  0  0999 V2000\n'
      + '    0.0000    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0\n'
      + '    1.0270    0.0000    0.7260 N   0  0  0  0  0  0  0  0  0  0  0  0\n'
      + '   -1.0270    0.0000    0.7260 C   1  0  0  0  0  0  0  0  0  0  0  0\n'
      + '    0.0000    1.2580   -0.7260 C   0  0  0  0  0  0  0  0  0  0  0  0\n'
      + '    0.0000    2.3500   -0.1500 O   0  0  0  0  0  0  0  0  0  0  0  0\n'
      + '    0.0000    1.2580   -2.1000 O   0  0  0  0  0  0  0  0  0  0  0  0\n'
      + '  1  2  1  0\n  1  3  1  0\n  1  4  1  0\n  4  5  2  0\n  4  6  1  0\nM  END\n';
    expect(engine(other)).toBe(other);
    // (one of ours that can't be read whole, its bond to an atom 3 that isn't there, goes to the engine as it is)
    const cut = '\n  Chemweav          2D\n\n  2  1  0  0  0  0  0  0  0  0999 V2000\n    0.0000    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0\n    1.0000    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0\n  1  3  1  0\nM  END\n';
    expect(engine(cut)).toBe(cut);
  });

  it('an η³-allyl on palladium kept as written for files goes to the engine as the allyl anion on Pd⁺, as drawn', async () => {
    const { keep, engine } = await kept();
    // (allylpalladium chloride, PubChem CID 2734086, here one C3H5 on a PdCl: in the ionic model the
    // η³-allyl is the allyl anion, C3H5⁻, on Pd(II), Crabtree, The Organometallic Chemistry of the Transition Metals, ch. 5)
    const doc = new Doc();
    doc.edit('a', () => {
      const c = [doc.addAtom(-12, -20).id, doc.addAtom(0, -27).id, doc.addAtom(12, -20).id];
      doc.addBond(c[0], c[1], 2); doc.addBond(c[1], c[2]);
      const pd = doc.addAtom(0, 0, 46).id;
      doc.addBond(pd, doc.addAtom(0, 14, 17).id);
      bondHapto(doc, pd, c);
    });
    const m = RDKit.get_mol(engine(keep(doc)));
    try {
      expect(m.get_smiles()).toContain('[CH2-]');
      expect(m.get_smiles()).toContain('[Pd+]');
      expect(JSON.parse(m.get_descriptors()).NumRadicalElectrons ?? 0).toBe(0);
    } finally { m.delete(); }
  });
});
