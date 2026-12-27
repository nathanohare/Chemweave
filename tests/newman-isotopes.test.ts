// @vitest-environment jsdom
// Isotopes on Newman and sawhorse projections (#1307): every group with D, T, ¹³C, ¹⁵N or ¹⁸O on
// each of its atoms in turn, left and right of the bond, is drawn as what it is: a sawhorse read back
// has the same atoms and the same mass (RDKit's), and a Newman projection's label says the isotopes.
import { describe, it, expect, beforeAll } from 'vitest';
import { createRequire } from 'node:module';
import { Molecule, Resources } from 'openchemlib';
import { Doc } from '../src/model';
import { toMolfile } from '../src/chem/molfile';
import { addFileNicknames, atomLabelGraph, labelGraph, labelSpec, layoutLabel, parseSmiles, removeNickname, tokenize } from '../src/chem/labels';
import { SYMBOLS, elementNumber, implicitHydrogens } from '../src/chem/elements';
import { groupLabel, groupSmiles, newmanView, type NewmanMol } from '../src/chem/newman';
import { captionText, drawNewman, NEWMAN_LOOK, reversedLabel, sawhorseLabel, type NewmanData } from '../src/design/newman';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { cases, caseName } from './matrix';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => {
  RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')();
  Resources.registerFromNodejs();
}, 30000);

// Relative atomic masses of the nuclides, u (NIST, Atomic Weights and Isotopic Compositions, version 4.1,
// physics.nist.gov/Comp, from the 2012 atomic mass evaluation)
const MASS: Record<string, number> = {
  '1H': 1.00782503223, '2H': 2.01410177812, '3H': 3.0160492779, '12C': 12, '13C': 13.00335483507,
  '14N': 14.00307400443, '15N': 15.00010889888, '16O': 15.99491461957, '18O': 17.99915961286,
  '19F': 18.99840316273, '32S': 31.9720711744, '28Si': 27.97692653465,
};
const COMMON: Record<string, number> = { H: 1, C: 12, N: 14, O: 16, F: 19, S: 32, Si: 28 };

// (each written as SMILES from its joining atom)
const GROUPS: Record<string, string> = {
  CH3: 'C', CH2CH3: 'CC', OH: 'O', OCH3: 'OC', NH2: 'N', NMe2: 'N(C)C', NHMe: 'NC', CHO: 'C=O', Ac: 'C(=O)C', CO2H: 'C(=O)O', CO2Me: 'C(=O)OC', CO2Et: 'C(=O)OCC',
  CONH2: 'C(=O)N', CN: 'C#N', 'C≡CH': 'C#C', 'CH=CH2': 'C=C', iPr: 'C(C)C', tBu: 'C(C)(C)C', Ph: 'c1ccccc1', Bn: 'Cc1ccccc1', CH2OH: 'CO', OAc: 'OC(=O)C', OBz: 'OC(=O)c1ccccc1',
  CF3: 'C(F)(F)F', SMe: 'SC', SO3H: 'S(=O)(=O)O', SiMe3: '[Si](C)(C)C', N3: 'N=[N+]=[N-]', NCO: 'N=C=O', tolyl: 'c1ccc(C)cc1', cyclohexyl: 'C1CCCCC1', TBSO: 'O[Si](C)(C)C(C)(C)C', NHBoc: 'NC(=O)OC(C)(C)C',
  // charged
  NO2: '[N+](=O)[O-]', 'CO2−': 'C(=O)[O-]', 'O−': '[O-]', 'NH3+': '[NH3+]', 'NMe3+': '[N+](C)(C)C', 'CH2NH2+CH3': 'C[NH2+]C', 'CH=NH2+': 'C=[NH2+]',
};

/** The group on a carbon (atom 0) of a C–C bond with every hydrogen an atom: the group's joining atom is atom 2. */
function molecule(smi: string): NewmanMol {
  const g = parseSmiles(smi);
  const atoms: NewmanMol['atoms'] = [{ z: 6, charge: 0 }, { z: 6, charge: 0 }], bonds: NewmanMol['bonds'] = [{ a: 0, b: 1, order: 1 }, { a: 0, b: 2, order: 1 }];
  const add = (z: number, to: number) => { atoms.push({ z, charge: 0 }); bonds.push({ a: to, b: atoms.length - 1, order: 1 }); };
  for (const x of g.atoms) atoms.push({ z: x.z, charge: x.charge });
  // (the benzene rings here are bonded in order round the ring: alternating double bonds)
  const arom = g.bonds.filter((b) => b.order === 1.5);
  const doubled = new Set<number>();
  for (const b of g.bonds) {
    let order = b.order;
    if (arom.includes(b)) { order = !doubled.has(b.a) && !doubled.has(b.b) ? 2 : 1; if (order === 2) { doubled.add(b.a); doubled.add(b.b); } }
    bonds.push({ a: b.a + 2, b: b.b + 2, order, ...(b.order === 1.5 ? { aromatic: true } : {}) });
  }
  g.atoms.forEach((x, i) => {
    const used = bonds.filter((b) => b.a === i + 2 || b.b === i + 2).reduce((t, b) => t + b.order, 0);
    const h = x.hCount ?? implicitHydrogens(x.z, used, x.charge);
    for (let k = 0; k < h; k++) add(1, i + 2);
  });
  for (const c of [0, 1]) while (bonds.filter((b) => b.a === c || b.b === c).length < 4) add(1, c);
  return { atoms, bonds };
}

/** Coordinates of the bond's own groups (the rest of the group on atom 2 anywhere: only its joining atom counts). */
function place(m: NewmanMol): number[] {
  const xyz = m.atoms.map((_, i) => [i, 0, 0]).flat();
  const put = (i: number, p: number[]) => p.forEach((v, k) => { xyz[3 * i + k] = v; });
  put(0, [0, 0, 0]); put(1, [0, 0, 1.5]); put(2, [0, 1, -0.5]);
  const on = (c: number) => m.bonds.filter((b) => (b.a === c || b.b === c)).map((b) => (b.a === c ? b.b : b.a)).filter((x) => x > 2);
  const [p, q] = on(0);
  put(p, [0.87, -0.5, -0.5]); put(q, [-0.87, -0.5, -0.5]);
  on(1).forEach((h, k) => put(h, [Math.sin(1 + 2.1 * k), Math.cos(1 + 2.1 * k), 2]));
  return xyz;
}

const measure = { captionBox: () => ({ x1: 0, y1: 0, x2: 0, y2: 0 }) } as never;
function draw(m: NewmanMol, kind: 'newman' | 'sawhorse', side: 'left' | 'right') {
  const v = newmanView(m, place(m), 0, 1, { turn: side === 'left' ? -80 : 80 });
  const doc = new Doc();
  const d: NewmanData = { kind, front: v.front, back: v.back, turn: 0, conformer: 0, source: 'stable', look: { ...NEWMAN_LOOK, ideal: false } };
  let parts = { captions: [] as number[], atoms: [] as number[] | undefined };
  doc.edit('t', () => { parts = drawNewman(doc, measure, d, { x: 100, y: 100 }) as never; });
  const g = v.front.find((x) => x.atom === 2)!;
  return { doc, parts, g };
}

/** The atoms of a molecule by nuclide: { '12C': 3, '2H': 1 }, counted from the 3-D model. */
function nuclides(m: NewmanMol): Record<string, number> {
  const out: Record<string, number> = {};
  for (const a of m.atoms) { const s = SYMBOLS[a.z], k = `${a.mass ?? COMMON[s]}${s}`; out[k] = (out[k] ?? 0) + 1; }
  return Object.fromEntries(Object.entries(out).sort());
}
/** The same, read from a drawn structure's molfile. */
function drawnNuclides(molblock: string): Record<string, number> {
  const mol = Molecule.fromMolfile(molblock), out: Record<string, number> = {};
  mol.ensureHelperArrays(Molecule.cHelperNeighbours);
  const add = (k: string, n: number) => { if (n) out[k] = (out[k] ?? 0) + n; };
  for (let i = 0; i < mol.getAllAtoms(); i++) { const s = SYMBOLS[mol.getAtomicNo(i)] ?? '*'; add(`${mol.getAtomMass(i) || COMMON[s]}${s}`, 1); add('1H', mol.getImplicitHydrogens(i)); }
  return Object.fromEntries(Object.entries(out).sort());
}
const monoisotopic = (n: Record<string, number>) => Object.entries(n).reduce((t, [k, c]) => t + MASS[k] * c, 0);

/** Every way of putting one nuclide in the group: on each of its atoms, and on all of them. */
function labelings(m: NewmanMol, nuclide: string): NewmanMol[] {
  const mass = parseInt(nuclide, 10), z = elementNumber(nuclide.replace(/^\d+/, ''))!;
  const own = new Set<number>([2]);
  for (let grew = true; grew;) { grew = false; for (const b of m.bonds) for (const [p, q] of [[b.a, b.b], [b.b, b.a]]) if (own.has(p) && q > 1 && !own.has(q)) { own.add(q); grew = true; } }
  const at = [...own].filter((i) => m.atoms[i].z === z);
  const sets = at.length > 1 ? [...at.map((i) => [i]), at] : at.map((i) => [i]);
  return sets.map((s) => ({ ...m, atoms: m.atoms.map((a, i) => (s.includes(i) ? { ...a, mass } : a)) }));
}

const NUCLIDES = ['2H', '3H', '13C', '15N', '18O'] as const;
const SIGNS: Record<string, RegExp> = { '2H': /D|R\*/, '3H': /T|R\*/, '13C': /¹³C|R\*/, '15N': /¹⁵N|R\*/, '18O': /¹⁸O|R\*/ };

describe('isotopes on a sawhorse projection', () => {
  for (const nuclide of NUCLIDES) it(`${nuclide} is on its own atom in every group, by formula and mass`, () => {
    const bad: string[] = [];
    let n = 0;
    for (const c of cases({ group: Object.keys(GROUPS), side: ['left', 'right'] as const })) for (const m of labelings(molecule(GROUPS[c.group]), nuclide)) {
      n++;
      const { doc, g } = draw(m, 'sawhorse', c.side);
      const ex = toMolfile(doc, doc.atoms.keys());
      const want = nuclides(m), got = drawnNuclides(ex.molblock);
      const rd = RDKit.get_mol(ex.molblock);
      const mw = rd ? JSON.parse(rd.get_descriptors()).exactmw as number : NaN;
      rd?.delete();
      // (no source needed: 0.002 u is how close RDKit's mass must be to the NIST one)
      const why = ex.generic.length ? 'a label can’t be read' : JSON.stringify(want) !== JSON.stringify(got) ? `atoms ${JSON.stringify(got)}` : Math.abs(mw - monoisotopic(want)) > 0.002 ? `mass ${mw}` : '';
      // (saved as a ChemDraw file and opened again it is the same)
      const again = readCdxml(writeCdxml(doc)).doc, back = drawnNuclides(toMolfile(again, again.atoms.keys()).molblock);
      if (JSON.stringify(back) !== JSON.stringify(want)) bad.push(`${caseName(c)} as ${g.label}: saved and opened ${JSON.stringify(back)}`);
      if (why) bad.push(`${caseName(c)} as ${g.label} (${g.group ?? '-'}): ${why}`);
    }
    expect(n).toBeGreaterThan(10);
    expect(bad).toEqual([]);
  }, 60_000);

  it('on the left has the bond at the joining atom', () => {
    const bad: string[] = [];
    for (const group of Object.keys(GROUPS)) for (const nuclide of NUCLIDES) for (const m of labelings(molecule(GROUPS[group]), nuclide)) {
      const { doc, g } = draw(m, 'sawhorse', 'left');
      // (the front atom's groups lean toward the reader: the one drawn for atom 2 is found by its text)
      const a = [...doc.atoms.values()].find((x) => (g.group ? x.group === g.group : false));
      if (!a?.label) continue;
      const to = [...doc.adj.get(a.id)!].map((b) => doc.bonds.get(b)!).map((b) => doc.atoms.get(b.a1 === a.id ? b.a2 : b.a1)!)[0];
      const len = Math.hypot(to.x - a.x, to.y - a.y), dir = { x: (to.x - a.x) / len, y: (to.y - a.y) / len };
      const lay = layoutLabel(labelSpec(a.z, a.label, a.charge, a.isotope, 1, 1)!, [dir], 10, (t, s) => t.length * 0.6 * s);
      const at = lay.runs.find((r) => r.size === 10 && r.dx <= 0.01 && r.dx + r.text.length * 6 >= -0.01);
      if (!at || !at.text.includes(SYMBOLS[a.z][0]) && !/Ph|Bn/.test(at.text)) bad.push(`${group} ${nuclide} as ${a.label}: ${at?.text}`);
    }
    expect(bad).toEqual([]);
  });

  it('saved and opened again gives its labels no meaning elsewhere', () => {
    const m = molecule('C(=O)OC'); m.atoms[2] = { ...m.atoms[2], mass: 13 };
    const d3 = molecule('OC'); for (const b of d3.bonds) if (b.a === 3 && d3.atoms[b.b].z === 1) d3.atoms[b.b] = { ...d3.atoms[b.b], mass: 2 };
    for (const x of [m, d3]) readCdxml(writeCdxml(draw(x, 'sawhorse', 'right').doc));
    expect(labelGraph('CO2CH3')!.atoms.some((a) => a.iso)).toBe(false);
    expect(tokenize('OCD3')).toHaveLength(3);
  });

  /** Mass `m` on the group's atom k (0 the joining one) and these masses on that atom's hydrogens, in turn. */
  const twoKinds = (smi: string, mass: number, hs: number[], k = 0) => {
    const m = molecule(smi);
    m.atoms[k + 2] = { ...m.atoms[k + 2], ...(mass ? { mass } : {}) };
    const at = m.bonds.filter((b) => b.a === k + 2 && m.atoms[b.b].z === 1).map((b) => b.b);
    hs.forEach((h, i) => { if (h) m.atoms[at[i]] = { ...m.atoms[at[i]], mass: h }; });
    return m;
  };

  it('keeps two nuclides at once in one group, also saved and opened', () => {
    const bad: string[] = [];
    for (const [smi, mass, hs] of [['O', 18, [2]], ['O', 18, [3]], ['N', 15, [2]], ['N', 15, [2, 2]], ['N', 15, [2, 3]], ['N', 15, [3, 3]], ['C', 13, [2, 2, 2]], ['C', 13, [2, 3]], ['S', 34, [2]], ['CC', 13, [2, 3]],
      ['[NH3+]', 15, [2, 2]], ['[NH2+]C', 15, [2]], ['NC', 15, [2]], ['CC(C)C', 13, [3]], ['C(=O)O', 13, []], ['Cc1ccccc1', 13, [2, 2]]] as [string, number, number[]][]) for (const side of ['left', 'right'] as const) {
      const m = twoKinds(smi, mass, hs), want = JSON.stringify(nuclides(m)), { doc, g } = draw(m, 'sawhorse', side);
      const back = readCdxml(writeCdxml(doc)).doc, twice = readCdxml(writeCdxml(back)).doc;
      for (const [when, d] of [['drawn', doc], ['opened', back], ['opened twice', twice]] as const) {
        const got = JSON.stringify(drawnNuclides(toMolfile(d, d.atoms.keys()).molblock));
        if (got !== want) bad.push(`${g.label} ${side} ${when}: ${got}, not ${want}`);
      }
    }
    expect(bad).toEqual([]);
  });

  it('keeps a hydrogen given its mass, ¹H, on a group of one atom', () => {
    const bad: string[] = [];
    for (const [smi, mass, hs] of [['C', 0, [1, 2, 2]], ['C', 0, [1]], ['C', 0, [1, 1, 1]], ['C', 0, [1, 2, 3]], ['C', 13, [1]], ['N', 0, [1]], ['N', 15, [1, 2]], ['O', 0, [1]], ['O', 18, [1]], ['S', 0, [1]], ['[NH3+]', 0, [1, 2]]] as [string, number, number[]][]) for (const side of ['left', 'right'] as const) {
      const m = twoKinds(smi, mass, hs), want = JSON.stringify(nuclides(m)), { doc, g } = draw(m, 'sawhorse', side), back = readCdxml(writeCdxml(doc)).doc;
      for (const [when, d] of [['drawn', doc], ['opened', back]] as const) {
        const ex = toMolfile(d, d.atoms.keys()), got = JSON.stringify(drawnNuclides(ex.molblock));
        const rd = RDKit.get_mol(ex.molblock), smiles = rd ? String(rd.get_smiles()) : '';
        rd?.delete();
        if (ex.generic.length || got !== want || !smiles || smiles.includes('*')) bad.push(`${g.label} ${side} ${when}: ${got} ${smiles}, not ${want}`);
      }
    }
    expect(bad).toEqual([]);
  });

  it('never writes iPr right after a T, which would read as titanium', () => {
    for (const [smi, hs, text] of [['CC(C)C', [3], 'CHTCH(CH3)2'], ['NC(C)C', [3], 'NTCH(CH3)2'], ['CC(C)C', [3, 3], 'CT2iPr'], ['CC(C)C', [2], 'CHDiPr']] as [string, number[], string][]) {
      const m = twoKinds(smi, 0, hs);
      expect(groupLabel(m, 2, 0)).toBe(text);
      expect(tokenize(text).map((t) => t.text)).not.toContain('Ti');
    }
  });

  it('on the left turns a label with a charge or a mass number inside it once, not twice', () => {
    const spelled = (label: string) => {
      const s = sawhorseLabel(label, true);
      const lay = layoutLabel(labelSpec(elementNumber(s.el)!, s.label, 0, s.isotope ?? 0, 1, 1)!, [{ x: 1, y: 0 }], 10, (t, z) => t.length * z);
      return lay.runs.slice().sort((p, q) => p.dx - q.dx).map((r) => r.text).join('');
    };
    for (const [label, drawn] of [['NHD+CH3', 'H3CDHN+'], ['ND2+CH3', 'H3CD2N+'], ['OD+CH3', 'H3CDO+'], ['CH2NHD+CH3', 'H3CDHN+H2C'], ['¹⁵NC', 'C¹⁵N'], ['C¹⁵N', '¹⁵NC'], ['¹³CH2CH3', 'H3CH213C'],
      // (an R* typed by hand turns as OR does)
      ['OR*', 'R*O'], ['CHR*', 'R*HC'], ['NR*2', 'R*2N'], ['CO2R*', 'R*O2C'], ['OR', 'RO']]) expect(spelled(label), label).toBe(drawn);
  });

  it('saved and opened again names no group after one with isotopes its label doesn’t show, whatever the group', () => {
    const plain = ['CH2iPr', 'CH2tBu', 'CH2Ph', 'CO2CH3', 'OiPr', 'SiMe3', 'C6H5'];
    const ways: [string, string][] = [['CH2iPr', '[13CH2][CH]([CH3])[CH3]'], ['CH2tBu', '[13CH2][C]([CH3])([CH3])[CH3]'], ['CH2Ph', '[13CH2]c1ccccc1'], ['CO2CH3', '[13C](=[O])[O][CH3]'], ['OiPr', '[18O][CH]([CH3])[CH3]'], ['SiMe3', '[29Si]([CH3])([CH3])[CH3]'], ['C6H5', 'c1[13cH]cccc1']];
    for (const [label, group] of ways) {
      const doc = new Doc();
      doc.edit('t', () => { const c = doc.addAtom(0, 0, 6); doc.addBond(c.id, doc.addAtom(20, 0, 6, { label, group }).id); });
      const back = readCdxml(writeCdxml(doc)).doc;
      // (its own atom keeps the group)
      expect([...back.atoms.values()].find((a) => a.label === label)?.group, label).toBe(group);
    }
    for (const label of plain) expect(labelGraph(label)!.atoms.filter((a) => a.iso), label).toEqual([]);
  });

  it('saved and opened again gives R no meaning elsewhere', () => {
    // an azide's NR, an amidinium's CR and a trimethylammonium's N+R, then an amine with a long chain, written NR
    for (const smi of ['N=[N+]=[N-]', 'C(N)=[NH2+]', '[N+](C)(C)C', 'S(=O)(=O)[O-]']) readCdxml(writeCdxml(draw(molecule(smi), 'sawhorse', 'right').doc));
    for (const label of ['NR', 'CR', 'SR']) {
      expect(labelGraph(label)!.atoms, label).toHaveLength(2);
      expect(labelGraph(label)!.atoms[1].dummy, label).toBe(true);
    }
    expect(labelGraph('N+R')).toBeNull();
    const { doc } = draw(molecule('N(C)CCCCCCCC'), 'sawhorse', 'right');
    expect([...doc.atoms.values()].map((a) => a.label)).toContain('NR');
    expect(toMolfile(doc, doc.atoms.keys()).generic).toHaveLength(1);
  });

  it('gives Ar no meaning from a file either: it is the aryl group, not argon', () => {
    for (const label of ['OAr', 'NHAr', 'CO2Ar', 'COAr', 'Ar2N']) expect(addFileNicknames({ [label]: '[O]c1ccc([N+](=O)[O-])cc1' }).added, label).toEqual([]);
  });

  it('a name that is no formula is still learned from the file', () => {
    expect(addFileNicknames({ Qxz: '[13CH2][CH3]' }).added).toEqual(['Qxz']);
    removeNickname('Qxz');
  });

  it('a label over a drawn ¹³C that joins by another atom doesn’t take its mass number from it when opened', () => {
    for (const [z, label, isotope] of [[6, 'OMe', 13], [6, 'NMe2', 14], [7, 'NMe2', 13], [8, 'OMe', 18], [1, 'HN', 2]] as const) {
      const doc = new Doc();
      doc.edit('t', () => { const c = doc.addAtom(0, 0, 6); doc.addBond(c.id, doc.addAtom(20, 0, z, { label, isotope }).id); });
      const iso = (d: Doc) => toMolfile(d, d.atoms.keys()).molblock.split('\n').filter((l) => l.startsWith('M  ISO'));
      const back = readCdxml(writeCdxml(doc)).doc;
      expect([...back.atoms.values()].find((a) => a.label), label).toMatchObject({ z, isotope });
      expect(iso(back), label).toEqual(iso(doc));
    }
  });

  it('draws D and T on the bond itself', () => {
    for (const [mass, text] of [[2, 'D'], [3, 'T']] as const) {
      const m = molecule('C');
      const h = m.bonds.find((b) => b.a === 0 && b.b > 2)!.b;
      m.atoms[h] = { ...m.atoms[h], mass };
      const { doc } = draw(m, 'sawhorse', 'right');
      expect([...doc.atoms.values()].filter((a) => a.z === 1 && a.isotope === mass)).toHaveLength(1);
      expect(drawnNuclides(toMolfile(doc, doc.atoms.keys()).molblock)).toEqual(nuclides(m));
      expect([...draw(m, 'newman', 'right').doc.captions.values()].map(captionText)).toContain(text);
    }
  });
});

describe('isotopes on a Newman projection', () => {
  it('are said by the label of every group, forwards and backwards', () => {
    const bad: string[] = [];
    for (const group of Object.keys(GROUPS)) for (const nuclide of NUCLIDES) for (const m of labelings(molecule(GROUPS[group]), nuclide)) for (const side of ['left', 'right'] as const) {
      const { doc, g } = draw(m, 'newman', side);
      if (!SIGNS[nuclide].test(g.label)) bad.push(`${group} ${nuclide}: ${g.label}`);
      const want = side === 'left' ? reversedLabel(g.label) : g.label;
      if (![...doc.captions.values()].map(captionText).includes(want)) bad.push(`${group} ${nuclide} ${side}: no ${want}`);
    }
    expect(bad).toEqual([]);
  });

  /** The label with these mass numbers on these atoms of the molecule (2: the joining atom). */
  const label = (smi: string, marks: Record<number, number>) => { const m = molecule(smi); for (const [i, mass] of Object.entries(marks)) m.atoms[Number(i)] = { ...m.atoms[Number(i)], mass }; return groupLabel(m, 2, 0); };
  /** Mass 2 on every hydrogen of the group's atom k (0 the joining one). */
  const deuterated = (smi: string, ...ks: number[]) => { const m = molecule(smi); for (const b of m.bonds) if (ks.includes(b.a - 2) && b.a > 1 && m.atoms[b.b].z === 1) m.atoms[b.b] = { ...m.atoms[b.b], mass: 2 }; return groupLabel(m, 2, 0); };

  it('are written as chemists write them', () => {
    // IUPAC Red Book 2005, IR-3.2 (the mass number raised before the symbol) and IR-3.3.2 (D and T for deuterium and tritium)
    expect(deuterated('C=O', 0)).toBe('CDO');
    expect(deuterated('C(=O)O', 2)).toBe('CO2D');
    expect(deuterated('C#C', 1)).toBe('C≡CD');
    expect(deuterated('C=C', 0)).toBe('CD=CH2');
    expect(deuterated('C=C', 1)).toBe('CH=CD2');
    expect(deuterated('C(=O)C', 2)).toBe('COCD3');
    expect(deuterated('N(C)C', 1, 2)).toBe('N(CD3)2');
    expect(deuterated('C(C)C', 0)).toBe('CD(CH3)2');
    expect(deuterated('C(C)C', 1)).toBe('CH(CH3)CD3');
    expect(deuterated('C(C)(C)C', 1, 2, 3)).toBe('C(CD3)3');
    expect(deuterated('c1ccccc1', 1, 2, 3, 4, 5)).toBe('C6D5');
    expect(deuterated('Cc1ccccc1', 0)).toBe('CD2Ph');
    expect(deuterated('[N+](C)(C)C', 1, 2, 3)).toBe('N(CD3)3+');
    expect(deuterated('[NH3+]', 0)).toBe('ND3+');
    expect(label('C(=O)OC', { 2: 13 })).toBe('¹³CO2CH3');
    expect(label('C(=O)O', { 3: 18 })).toBe('C¹⁸OOH');
    expect(label('C(=O)O', { 4: 18 })).toBe('CO¹⁸OH');
    expect(label('C(=O)O', { 3: 18, 4: 18 })).toBe('C¹⁸O2H');
    expect(label('C#N', { 3: 15 })).toBe('C¹⁵N');
    expect(label('[N+](=O)[O-]', { 2: 15 })).toBe('¹⁵NO2');
    expect(label('N=[N+]=[N-]', { 2: 15 })).toBe('¹⁵NN2');
    expect(label('CC', { 3: 13 })).toBe('CH2¹³CH3');
  });

  it('written on the left have the joining atom next to the bond', () => {
    for (const [fwd, back] of [['¹³CH3', 'H3¹³C'], ['CHD2', 'D2HC'], ['CH2¹³CH3', 'H3¹³CH2C'], ['C(CD3)3', '(D3C)3C'], ['CD=CH2', 'H2C=DC'], ['C≡CD', 'DC≡C'], ['C¹⁸OOH', 'HO¹⁸OC'], ['N(CD3)3+', '(D3C)3N+'], ['CH2R*', 'R*H2C'], ['CD=NH2+', 'H2N+=DC'], ['CH2NHD+CH3', 'H3CDHN+H2C'], ['¹³CO2−', 'O2¹³C−'],
      // (labels with no isotope too, their bonds and brackets turned round: #1809)
      ['CH3', 'H3C'], ['CO2−', 'O2C−'], ['CH=CH2', 'H2C=HC'], ['B(OH)2', '(HO)2B']]) expect(reversedLabel(fwd), fwd).toBe(back);
  });
});

describe('groups with no isotope', () => {
  it('are written as before', () => {
    const want: Record<string, string> = {
      CH3: 'CH3', CH2CH3: 'CH2CH3', OH: 'OH', OCH3: 'OMe', NH2: 'NH2', NMe2: 'NMe2', NHMe: 'NHMe', CHO: 'CHO', Ac: 'Ac', CO2H: 'CO2H', CO2Me: 'CO2Me', CO2Et: 'CO2Et', CONH2: 'CONH2', CN: 'CN', 'C≡CH': 'C≡CH', 'CH=CH2': 'CH=CH2',
      iPr: 'iPr', tBu: 'tBu', Ph: 'Ph', Bn: 'Bn', CH2OH: 'CH2OH', OAc: 'OAc', OBz: 'OBz', CF3: 'CF3', SMe: 'SMe', SiMe3: 'SiMe3', NO2: 'NO2', 'CO2−': 'CO2−', 'O−': 'O−', 'NH3+': 'NH3+', 'CH2NH2+CH3': 'CH2NH2+CH3',
    };
    for (const [k, text] of Object.entries(want)) expect(groupLabel(molecule(GROUPS[k]), 2, 0), k).toBe(text);
    for (const k of ['CH3', 'Ph', 'iPr', 'CO2Me', 'CO2−', 'NO2', 'tolyl', 'TBSO']) expect(groupSmiles(molecule(GROUPS[k]), 2, 0), k).toBeUndefined();
    // (no source needed: tetramethylammonium's NMe3 part, spelled out atom by atom; the same as the code before gave)
    expect(groupSmiles(molecule(GROUPS['NMe3+']), 2, 0)).toBe('[N+]([CH3])([CH3])[CH3]');
  });
});

describe('a group drawn as a label', () => {
  const view = (m: NewmanMol, text: string) => newmanView(m, place(m), 0, 1, { drawn: (i) => (i === 2 ? text : null) }).front.find((g) => g.atom === 2)!;
  it('keeps the label unless the group has isotopes the label doesn’t say', () => {
    expect(view(molecule('OC'), 'OMe')).toMatchObject({ label: 'OMe' });
    const o18 = molecule('OC'); o18.atoms[2] = { ...o18.atoms[2], mass: 18 };
    expect(view(o18, 'OMe').label).toBe('¹⁸OCH3');
    const d3 = molecule('OC'); for (const b of d3.bonds) if (b.a === 3 && d3.atoms[b.b].z === 1) d3.atoms[b.b] = { ...d3.atoms[b.b], mass: 2 };
    const g = view(d3, 'OCD3');
    expect(g.label).toBe('OCD3');
    expect(atomLabelGraph(g)!.atoms.filter((a) => a.iso === 2)).toHaveLength(3);
    expect(labelGraph('OCD3')!.atoms.filter((a) => a.iso === 2)).toHaveLength(3);
    expect(tokenize('OCD3')).toHaveLength(3);
  });
});
