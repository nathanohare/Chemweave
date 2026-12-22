// @vitest-environment jsdom
// Charged labels saved as CDXML and reopened, with the charge typed in the label (I3-) and beside it from the
// charge tool (I3 and a −): the same species again, and the atoms and bonds written inside the label are that
// species' too, since other programs read those (outside review of PR #1516).
import { createRequire } from 'node:module';
import { beforeAll, describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { oneBondSmiles } from '../src/chem/expand';
import { labelTip } from '../src/chem/label-tip';
import { toMolfile } from '../src/chem/molfile';
import { readKet } from '../src/io/chem-formats';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';

let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); });
const canonical = (text: string): string | null => {
  let m: any = null;
  try { m = RDKit.get_mol(text); return m?.is_valid() ? m.get_smiles() : null; } catch { return null; } finally { m?.delete(); }
};
const structure = (d: Doc) => canonical(toMolfile(d, d.atoms.keys()).molblock);

/** The label alone, or on a CH3 from the left or the right. */
const drawn = (label: string, charge: number, on: 'none' | 'left' | 'right' = 'none', z = 6): Doc => {
  const d = new Doc();
  d.edit('Draw', () => {
    const a = d.addAtom(30, 30, z, { label, ...(charge ? { charge } : {}) }).id;
    if (on !== 'none') d.addBond(d.addAtom(on === 'left' ? 4 : 56, 30).id, a);
  });
  return d;
};
/** The label's own atoms in the file, each "element charge", and its bond orders, both sorted. */
const inside = (cdxml: string) => {
  const f = new DOMParser().parseFromString(cdxml, 'text/xml').querySelector('n > fragment')!;
  const own = [...f.children].filter((e) => e.nodeName === 'n' && e.getAttribute('NodeType') !== 'ExternalConnectionPoint');
  const ids = new Set(own.map((e) => e.getAttribute('id')));
  return {
    charges: own.filter((e) => e.getAttribute('Charge')).map((e) => `${e.getAttribute('Element') ?? 6} ${e.getAttribute('Charge')}`).sort(),
    orders: [...f.children].filter((e) => e.nodeName === 'b' && ids.has(e.getAttribute('B')) && ids.has(e.getAttribute('E'))).map((e) => Number(e.getAttribute('Order') ?? 1)).sort(),
  };
};

// Alone: triiodide, azide, sulfate, carbonate, thiocyanate, cyanate, cyanide, dinitrogen(1+) and dioxygen(1+), IUPAC
// Red Book 2005, table IX; tribromide as Br− and Br2 side by side, the engine taking no bromine with two bonds.
const ALONE: [typed: string, label: string, charge: number, smiles: string, charges: string[], orders: number[]][] = [
  ['I3-', 'I3', -1, 'I[I-]I', ['53 -1'], [1, 1]],
  ['Br3-', 'Br3', -1, 'BrBr.[Br-]', ['35 -1'], [1]],
  ['N3-', 'N3', -1, '[N-]=[N+]=[N-]', ['7 -1', '7 -1', '7 1'], [2, 2]],
  ['SO4--', 'SO4', -2, '[O-]S(=O)(=O)[O-]', ['8 -1', '8 -1'], [1, 1, 2, 2]],
  ['CO3--', 'CO3', -2, '[O-]C(=O)[O-]', ['8 -1', '8 -1'], [1, 1, 2]],
  ['HSO4-', 'HSO4', -1, 'OS(=O)(=O)[O-]', ['8 -1'], [1, 1, 2, 2]],
  ['H2PO4-', 'H2PO4', -1, 'OP(=O)(O)[O-]', ['8 -1'], [1, 1, 1, 2]],
  ['SCN-', 'SCN', -1, 'N#C[S-]', ['16 -1'], [1, 3]],
  ['OAc-', 'OAc', -1, 'CC(=O)[O-]', ['8 -1'], [1, 1, 2]],
  ['N2+', 'N2', 1, 'N#[N+]', ['7 1'], [3]],
  ['O2+', 'O2', 1, 'O=[O+]', ['8 1'], [2]],
];
// On a CH3: methanediazonium, methanesulfinate, methanesulfonate, acetate, methyl sulfate and
// methyltriphenylphosphonium (functional parents and ions, IUPAC 2013 recommendations, P-65, P-72 and P-73).
const BONDED: typeof ALONE = [
  ['N2+', 'N2', 1, 'C[N+]#N', ['7 1'], [3]],
  ['SO2-', 'SO2', -1, 'CS(=O)[O-]', ['8 -1'], [1, 2]],
  ['SO3-', 'SO3', -1, 'CS(=O)(=O)[O-]', ['8 -1'], [1, 2, 2]],
  ['CO2-', 'CO2', -1, 'CC(=O)[O-]', ['8 -1'], [1, 2]],
  ['OSO3-', 'OSO3', -1, 'COS(=O)(=O)[O-]', ['8 -1'], [1, 1, 2, 2]],
  ['NMe3+', 'NMe3', 1, 'C[N+](C)(C)C', ['7 1'], [1, 1, 1]],
  ['PPh3+', 'PPh3', 1, 'C[P+](c1ccccc1)(c1ccccc1)c1ccccc1', ['15 1'], [...Array(12).fill(1), ...Array(9).fill(2)]],
];

describe('a charged label saved as CDXML', () => {
  for (const [on, list] of [['none', ALONE], ['left', BONDED], ['right', BONDED]] as const) {
    for (const [typed, label, charge, smiles, charges, orders] of list) {
      for (const [how, d] of [['typed', drawn(typed, 0, on)], ['from the charge tool', drawn(label, charge, on)]] as const) {
        it(`${typed} ${how}${on === 'none' ? ', alone' : `, bonded on the ${on}`}`, () => {
          const want = canonical(smiles), file = writeCdxml(d);
          expect(want).toBeTruthy();
          expect(structure(d)).toBe(want);
          expect(inside(file)).toEqual({ charges, orders });
          const back = readCdxml(file).doc;
          expect(structure(back)).toBe(want);
          // (and once more, the label as reopened)
          const again = writeCdxml(back);
          expect(inside(again)).toEqual({ charges, orders });
          expect(structure(readCdxml(again).doc)).toBe(want);
        });
      }
    }
  }
});

describe('a typed charge on a later atom of the label stays there when the file is reopened', () => {
  // ethanediazonium, ethanesulfinate, propanoate, ethanaminium, ethoxide, ethanethiolate and 4-methylbenzenediazonium
  // (IUPAC 2013 recommendations, P-72 and P-73)
  const later: [string, string][] = [
    ['CH2N2+', 'CC[N+]#N'], ['CH2SO2-', 'CCS(=O)[O-]'], ['CH2CO2-', 'CCC(=O)[O-]'], ['CH2NH3+', 'CC[NH3+]'],
    ['CH2O-', 'CC[O-]'], ['CH2S-', 'CC[S-]'], ['C6H4N2+', 'Cc1ccc([N+]#N)cc1'],
  ];
  for (const [label, smiles] of later) {
    for (const on of ['left', 'right'] as const) {
      it(`${label}, bonded on the ${on}`, () => {
        const d = drawn(label, 0, on), want = canonical(smiles);
        expect(structure(d)).toBe(want);
        const back = readCdxml(writeCdxml(d)).doc;
        expect(structure(back)).toBe(want);
        expect([...back.atoms.values()].find((a) => a.label)!.label).toBe(label);
        expect(structure(readCdxml(writeCdxml(back)).doc)).toBe(want);
      });
    }
  }
  it('while a charge put beside such a label stays on its first atom', () => {
    // (the CH2 the charge tool gives it to: 2-carboxyethan-1-ide's carbanion)
    const d = drawn('CH2CO2', -1, 'left'), back = readCdxml(writeCdxml(d)).doc;
    const a = [...back.atoms.values()].find((x) => x.label)!;
    expect([a.label, a.charge]).toEqual(['CH2CO2', -1]);
    expect(structure(back)).toBe(structure(d));
  });
});

describe('the same labels elsewhere', () => {
  it('the tooltip draws N2 and SO2 with the charge beside them', () => {
    // the diazonio and sulfinate groups; no source needed: the SMILES of the group the label names, joined at the *
    expect(labelTip('N2', [1], undefined, undefined, 1)).toMatchObject({ smiles: '*[N+]#N', formula: 'N2+' });
    expect(labelTip('SO2', [1], undefined, undefined, -1)).toMatchObject({ smiles: '*S(=O)[O-]', formula: 'O2S−' });
  });
  it('Expand Label draws out a typed N2+', () => {
    const d = drawn('N2+', 0, 'left');
    // (no source needed: the diazonio group)
    expect(oneBondSmiles(d, [...d.atoms.values()].find((a) => a.label)!)).toBe('[N+]#N');
  });
});

describe('a mass number on a later atom of a label', () => {
  /** Element and mass of each atom with one, in the molfile. */
  const masses = (d: Doc) => {
    const lines = toMolfile(d, d.atoms.keys()).molblock.split('\n');
    const f = lines.find((l) => l.startsWith('M  ISO'))?.trim().split(/\s+/).slice(3) ?? [];
    return f.length ? [lines[3 + Number(f[0])].slice(31, 34).trim(), Number(f[1])] : null;
  };
  for (const [label, z, iso, sym] of [['HOCH2', 8, 18, 'O'], ['H2NCH2', 7, 15, 'N'], ['H3SnCH2', 50, 119, 'Sn'], ['OMe', 8, 18, 'O'], ['HOCH2', 6, 13, 'C']] as const) {
    it(`${iso} on the ${sym} of ${label} is on it when the CDXML is reopened`, () => {
      const d = new Doc();
      d.edit('Draw', () => { d.addBond(d.addAtom(4, 30).id, d.addAtom(30, 30, z, { label, isotope: iso }).id); });
      expect(masses(d)).toEqual([sym, iso]);
      expect(masses(readCdxml(writeCdxml(d)).doc)).toEqual([sym, iso]);
    });
  }
});

describe('groups in a Ketcher file', () => {
  const ket = (atoms: unknown[], bonds: unknown[], sgroups: unknown[]) => JSON.stringify({ root: { nodes: [{ $ref: 'mol0' }] }, mol0: { type: 'molecule', atoms, bonds, sgroups } });
  it('tens of thousands of abbreviations and multiple groups open at once, with the 200 a drawing takes', () => {
    const n = 20_000;
    const atoms = Array.from({ length: n }, (_, i) => ({ label: 'C', location: [i, 0, 0] }));
    const text = ket(atoms, [], [
      ...atoms.map((_, i) => ({ type: 'SUP', atoms: [i], name: 'Me' })),
      ...atoms.map((_, i) => ({ type: 'MUL', atoms: [i], mul: 2 })),
    ]);
    const from = performance.now(), scene = readKet(text)!;
    expect(performance.now() - from).toBeLessThan(4000);
    expect(scene.mols[0].units ?? scene.mols[0].repeats).toHaveLength(200);
    expect(scene.mols[0].unitsLeft).toBe(n - 200);
  });
  it('an azo group drawn cis or trans keeps its atoms, whose geometry the label N2 can\'t say', () => {
    const atoms = [['C', -1.3, 0.75], ['N', 0, 0], ['N', 1.2, 0.7], ['C', 2.5, 0]].map(([label, x, y]) => ({ label, location: [x, y, 0] }));
    const at = (stereo: number) => readKet(ket(atoms, [{ type: 1, atoms: [0, 1] }, { type: 2, atoms: [1, 2], ...(stereo ? { stereo } : {}) }, { type: 1, atoms: [2, 3] }], [{ type: 'SUP', atoms: [1, 2], name: 'N2' }]))!.mols[0];
    expect(at(0).atoms.map((a) => a.sym)).toEqual(['C', 'N', 'N', 'C']);
    // (a crossed double bond says neither: the label, as before)
    expect(at(3).atoms.map((a) => a.sym)).toEqual(['C', 'N2', 'C']);
  });
});
