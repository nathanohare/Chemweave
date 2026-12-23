// What a MOL file keeps of a structure on a metal and of cis and trans at an abbreviation (coordinators #1849 and #1843), read by
// the real chemistry engine. One describe for each line of changes/c-hapto-1849.md, in its order.

import { describe, expect, it } from 'vitest';
import { structures } from '../src/cli/ops';
import { countElectrons } from '../src/chem/electrons';
import { bondHapto, haptoEnd, splitHapto } from '../src/chem/hapto';
import { addNicknames, removeNickname } from '../src/chem/labels';
import { addMolfile, molfileToSave, readScene, sceneToDoc, writeKetFile, writeMolFile, writeSdfFile } from '../src/io/chem-formats';
import { bracketsAround } from '../src/objects';
import { Doc, isMetalAtom, type Atom } from '../src/model';

const formulas = async (d: Doc) => ((await structures(d)) as unknown as { formula: string }[]).map((s) => s.formula);
const smiles = async (d: Doc) => ((await structures(d)) as unknown as { smiles: string }[]).map((s) => s.smiles).join('.');
const electrons = (d: Doc) => { const m = [...d.atoms.values()].find((a) => isMetalAtom(a))!; return countElectrons(d, m.id).map((c) => c.electrons); };
const opened = (mol: string) => { const d = new Doc(); d.edit('open', () => { addMolfile(d, mol, 0, 0); }); return d; };
const reopened = (d: Doc) => opened(molfileToSave(d, [...d.atoms.keys()]).molblock);
const split = (d: Doc) => { const ids = [...d.bonds.values()].filter((b) => haptoEnd(d, b)).map((b) => b.id); d.edit('split', () => ids.forEach((id) => splitHapto(d, id))); return d; };
type At = [number, number, number, Partial<Atom>?];
/** Atoms, their bonds, and metals each bonded to the middle of them all. */
const on = (atoms: At[], bonds: [number, number, number][], metals: [number, number, number][]) => {
  const d = new Doc();
  d.edit('draw', () => {
    const ids = atoms.map(([x, y, z, p]) => d.addAtom(x, y, z, p ?? {}).id);
    for (const [a, b, n] of bonds) d.addBond(ids[a], ids[b], n);
    for (const [x, y, z] of metals) bondHapto(d, d.addAtom(x, y, z).id, ids);
  });
  return d;
};
const ring = (first: Partial<Atom>, order: (k: number) => number, z = 7) => on(Array.from({ length: 5 }, (_, k): At => [12 * Math.cos(1.2566 * k), 12 * Math.sin(1.2566 * k), k ? 6 : z, k ? {} : first]), [0, 1, 2, 3, 4].map((k) => [k, (k + 1) % 5, order(k)]), [[0, 40, 26]]);
const kekule = (k: number) => (k === 1 || k === 3 ? 2 : 1);

describe('a pyrrole on a metal, saved as MOL', () => {
  it('keeps its N–H', async () => {
    // no source needed: pyrrole is C4H5N, and each drawing is compared with itself
    for (const d of [ring({ label: 'NH' }, kekule), ring({ label: 'NH' }, () => 1.5)]) {
      expect(await formulas(d)).toEqual(['C4H5FeN']);
      const e = reopened(d);
      expect(await formulas(e)).toEqual(['C4H5FeN']);
      expect(electrons(e)).toEqual(electrons(d));
      expect(await formulas(reopened(e))).toEqual(['C4H5FeN']);
    }
  });
  it('and a pyrrolyl and an N-methylpyrrole stay as they were', async () => {
    // no source needed: pyrrolyl is C4H4N, N-methylpyrrole C5H7N
    for (const [d, f] of [[ring({}, kekule), 'C4H4FeN'], [ring({ label: 'NMe' }, kekule), 'C5H7FeN']] as const) {
      expect(await formulas(d)).toEqual([f]);
      expect(await formulas(reopened(d))).toEqual([f]);
    }
  });
});

describe('a contact split into two partial bonds, saved as MOL', () => {
  it('stays on its metal: H2, Si–H, C–H, and an alkene or ketone on two metals', async () => {
    const cases: [string, Doc][] = [
      ['H2', on([[-6, 0, 1], [6, 0, 1]], [[0, 1, 1]], [[0, 20, 26]])],
      ['SiH', on([[-7, 0, 14], [7, 0, 1]], [[0, 1, 1]], [[0, 20, 26]])],
      ['CH', on([[-7, 0, 6], [7, 0, 1]], [[0, 1, 1]], [[0, 20, 26]])],
      ['ethylene on two', on([[-7, 0, 6], [7, 0, 6]], [[0, 1, 2]], [[0, 20, 26], [0, -20, 26]])],
      ['acetone on two', on([[-7, 0, 6, { label: 'CMe2' }], [7, 0, 8]], [[0, 1, 2]], [[0, 20, 26], [0, -20, 26]])],
    ];
    for (const [name, d] of cases) {
      const whole = await formulas(d), e = electrons(d);
      const back = reopened(split(d));
      expect(await formulas(back), name).toEqual(whole);
      expect(electrons(back), name).toEqual(e);
    }
  });
  it('and is said to be written as a hapto bond, while a lone partial bond is left out', () => {
    const h2 = (writeMolFile(split(on([[-6, 0, 1], [6, 0, 1]], [[0, 1, 1]], [[0, 20, 26]]))).notes ?? []).join(' ');
    expect(h2).toMatch(/written as one hapto bond/);
    expect(h2).not.toMatch(/left out/);
    const d = new Doc();
    d.edit('one', () => { d.addBond(d.addAtom(0, 0, 26).id, d.addAtom(20, 0, 6).id, 0.5); });
    expect(writeMolFile(d).notes?.join(' ')).toMatch(/partial bonds left out/);
  });
  it('is left out on zinc and magnesium, which would open with other hydrogens', async () => {
    for (const z of [30, 12]) {
      const d = new Doc();
      d.edit('draw', () => {
        const [m, o, c] = [d.addAtom(0, 0, z), d.addAtom(0, 20, 8), d.addAtom(20, 20, 6)].map((a) => a.id);
        d.addBond(c, o, 2);
        d.addBond(m, o, 0.5);
        d.addBond(m, c, 0.5);
      });
      const mol = writeMolFile(d);
      expect(mol.notes?.join(' ')).toMatch(/partial bonds left out/);
      expect(mol.text).not.toMatch(/ENDPTS/);
    }
  });
  /** H2 split on a metal typed as `label`. */
  const h2On = (label: string, z: number) => {
    const d = new Doc();
    d.edit('draw', () => {
      const [m, p, q] = [d.addAtom(0, 0, z, { label }), d.addAtom(-6, 20, 1), d.addAtom(6, 20, 1)].map((a) => a.id);
      d.addBond(p, q);
      for (const h of [p, q]) d.addBond(m, h, 0.5);
    });
    return d;
  };
  it('is on the metal of a label that starts with its ligand', async () => {
    for (const [label, z, metal] of [['ClPd', 17, 'Pd'], ['MePt', 6, 'Pt'], ['PhPd', 6, 'Pd'], ['CpRu', 6, 'Ru'], ['PdCl', 46, 'Pd']] as const) {
      const d = h2On(label, z), mol = writeMolFile(d).text;
      const at = /^M {2}V30 \d+ 9 \d+ (\d+) ENDPTS/m.exec(mol)![1];
      expect(mol.split('\n').map((l) => /^M {2}V30 (\d+) ([A-Z][a-z]?) /.exec(l)).find((m) => m?.[1] === at)![2], label).toBe(metal);
      let e = d;
      for (let save = 1; save <= 3; save++) {
        e = reopened(e);
        expect([...e.atoms.values()].map((a) => a.label).filter(Boolean), `${label}, save ${save}`).toEqual([label]);
        expect(await formulas(e), `${label}, save ${save}`).toEqual(await formulas(d));
      }
    }
  });
  it('is left out on zinc, magnesium and aluminum however the label is written', () => {
    for (const [label, z] of [['MeZn', 6], ['ClZn', 17], ['BrMg', 35], ['Me2Al', 6], ['AlMe2', 13]] as const) {
      const mol = writeMolFile(h2On(label, z));
      expect(mol.notes?.join(' '), label).toMatch(/partial bonds left out/);
      expect(mol.text, label).not.toMatch(/ENDPTS/);
    }
  });
  it('is left out for an alkene and a C–H of it together, which one hapto bond would count wrong', () => {
    const d = new Doc();
    d.edit('draw', () => {
      const [m, a, b, h] = ([[0, 0, 26], [-7, 20, 6], [7, 20, 6], [20, 20, 1]] as const).map(([x, y, z]) => d.addAtom(x, y, z).id);
      d.addBond(a, b, 2);
      d.addBond(b, h);
      for (const k of [a, b, h]) d.addBond(m, k, 0.5);
    });
    const mol = writeMolFile(d);
    expect(mol.notes?.join(' ')).toMatch(/partial bonds left out/);
    expect(electrons(reopened(d))).toEqual(electrons(d));
  });
  it('names the atom of a label that it meets', () => {
    const d = new Doc();
    d.edit('draw', () => {
      const ru = d.addAtom(20, 20, 44).id, h = d.addAtom(40, 0, 1).id, si = d.addAtom(20, 0, 6, { label: 'CH2SiMe2' }).id;
      d.addBond(d.addAtom(0, 0, 6).id, si);
      d.addBond(si, h, 1, 'solid', { beginAttach: 4 });
      d.addBond(ru, h, 0.5);
      d.addBond(ru, si, 0.5, 'solid', { endAttach: 4 });
    });
    const mol = writeMolFile(d).text, ends = /ENDPTS=\(2 (\d+) (\d+)\)/.exec(mol)!.slice(1);
    const symbol = (k: string) => mol.split('\n').map((l) => /^M {2}V30 (\d+) ([A-Z][a-z]?) /.exec(l)).find((m) => m?.[1] === k)![2];
    expect(ends.map(symbol).sort()).toEqual(['H', 'Si']);
  });
  it('is kept whole inside numbered brackets', () => {
    const d = new Doc();
    d.edit('draw', () => {
      const [a, b, c, fe, h1, h2] = ([[0, 0, 6], [30, 0, 6], [60, 0, 6], [30, 20, 26], [24, 40, 1], [36, 40, 1]] as const).map(([x, y, z]) => d.addAtom(x, y, z).id);
      for (const [p, q] of [[a, b], [b, c], [b, fe], [h1, h2]]) d.addBond(p, q);
      for (const h of [h1, h2]) d.addBond(fe, h, 0.5);
      const [left, right] = bracketsAround({ x1: 15, y1: -10, x2: 45, y2: 60 }, 'square');
      d.addShape(left);
      d.addShape({ ...right, repeat: '3' });
    });
    const e = sceneToDoc(readScene('mol', writeMolFile(d).text)!, d.style).doc;
    expect([...e.shapes.values()].map((s) => s.repeat).filter(Boolean)).toEqual(['3']);
    const middle = [...e.atoms.values()].find((a) => a.multi)!;
    expect(middle.multi!.map((k) => e.atoms.get(k)!.z)).toEqual([1, 1]);
    expect([...e.bonds.values()].filter((b) => b.a1 === middle.id || b.a2 === middle.id).length).toBe(1);
  });
});

describe('a label with two atoms that could give the metal a pair', () => {
  it('is still bonded by the same one after two saves', () => {
    for (const [label, at, el] of [['HOCH2CH2NH2', 9, 'N'], ['Me2NCH2CH2OH', 10, 'O'], ['H2NCH2CH2OH', 2, 'N']] as const) {
      let d = new Doc();
      d.edit('draw', () => {
        const pt = d.addAtom(40, 0, 78).id;
        d.addBond(d.addAtom(0, 0, 6, { label }).id, pt, 1, 'solid', { beginAttach: at });
        for (const y of [-20, 20]) d.addBond(pt, d.addAtom(60, y, 17).id);
      });
      for (let save = 1; save <= 3; save++) {
        const mol = molfileToSave(d, [...d.atoms.keys()]).molblock;
        // (the donor: the atom the V3000 coordination bond, type 9, starts from)
        const donor = /^M {2}V30 \d+ 9 (\d+) /m.exec(mol)![1];
        expect(mol.split('\n').map((l) => /^M {2}V30 (\d+) ([A-Z][a-z]?) /.exec(l)).find((m) => m?.[1] === donor)![2], `${label}, save ${save}`).toBe(el);
        d = opened(mol);
      }
    }
  });
  it('is still bonded by the N of a long one', () => {
    const label = `HO${'CH2'.repeat(16)}NH2`, d = new Doc();
    d.edit('draw', () => { d.addBond(d.addAtom(0, 0, 6, { label }).id, d.addAtom(40, 0, 78).id, 1, 'solid', { beginAttach: label.length - 2 }); });
    for (let e = d, save = 1; save <= 3; save++) {
      e = reopened(e);
      expect([...e.bonds.values()].map((b) => label.slice((b.beginAttach || b.endAttach || 1) - 1))[0], `save ${save}`).toMatch(/^(2NH2|NH2)$/);
    }
  });
  it('is still bonded by the N in an SD file too', () => {
    const d = new Doc();
    d.edit('draw', () => { d.addBond(d.addAtom(0, 0, 6, { label: 'HOCH2CH2NH2' }).id, d.addAtom(40, 0, 78).id, 1, 'solid', { beginAttach: 9 }); });
    const e = sceneToDoc(readScene('sdf', writeSdfFile(d).text)!, d.style).doc;
    expect([...e.bonds.values()].map((b) => 'HOCH2CH2NH2'.slice((b.beginAttach || b.endAttach || 1) - 1))[0]).toMatch(/^(2NH2|NH2)$/);
  });
});

describe('an abbreviation in another program\'s MOL file', () => {
  /** CH3–CH=CH–CH3 with its last two carbons a group named `name`. */
  const butene = (y: number, name = 'CHMe') => ['', '  Other', '', '  4  3  0  0  0  0  0  0  0  0999 V2000',
    ...[[-1.2, 0.7], [0, 0], [1.4, 0], [2.6, y]].map(([x, v]) => `${x.toFixed(4).padStart(10)}${v.toFixed(4).padStart(10)}    0.0000 C   0  0`),
    '  1  2  1  0', '  2  3  2  0', '  3  4  1  0', 'M  STY  1   1 SUP', 'M  SAL   1  2   3   4', 'M  SBL   1  1   2', `M  SMT   1 ${name}`, 'M  END', ''].join('\n');
  it('on a double bond drawn cis or trans keeps it cis or trans', async () => {
    // no source needed: cis has both methyl groups on one side in the file's own places, trans one on each
    for (const [y, want] of [[0.7, 'C/C=C\\C'], [-0.7, 'C/C=C/C']] as const) {
      const d = opened(butene(y));
      expect(await smiles(d)).toBe(want);
      expect(await smiles(reopened(d))).toBe(want);
    }
  });
  it('on a double bond marked as either stays neither', async () => {
    // no source needed: the file says that the bond is cis or trans
    const mol = butene(0.7).replace('  2  3  2  0', '  2  3  2  3');
    expect(await smiles(sceneToDoc(readScene('mol', mol)!, new Doc().style, null, { fromFile: true }).doc)).toBe('CC=CC');
  });
  it('and a label drawn here, saved as KET, or with a large ring of its own, stays a label', async () => {
    addNicknames({ Zr14x2: 'C1CC=CCCCCCCCCCC1' });
    try {
      for (const [label, order] of [['CHMe', 2], ['NOH', 2], ['Zr14x2', 1]] as const) {
        const d = new Doc();
        d.edit('draw', () => { const c = d.addAtom(0, 0, 6).id; d.addBond(d.addAtom(-12, 7, 6).id, c); d.addBond(c, d.addAtom(14, 0, 6, { label }).id, order); });
        for (const e of [sceneToDoc(readScene('ket', writeKetFile(d).text)!, d.style).doc, reopened(d)]) {
          expect([...e.atoms.values()].map((a) => a.label).filter(Boolean)).toEqual([label]);
          expect(await smiles(e)).toBe(await smiles(d));
        }
      }
    } finally { removeNickname('Zr14x2'); }
  });
  it('of a trans-cyclooctene isn\'t taken for a name defined here with no cis or trans', async () => {
    addNicknames({ TCOx: 'C1CCC=CCCC1' });
    try {
      // (the ring laid out with its C=C trans: C4 and C7 on opposite sides of C5=C6)
      const at: [number, number][] = [[3, 2.2], [1.6, 2.6], [0.2, 2.1], [-0.7, 0.9], [0, 0], [1.4, 0], [2.1, -1.1], [3.5, 0.6]];
      const ringMol = (places: [number, number][]) => ['', '  Other', '', '  9  9  0  0  0  0  0  0  0  0999 V2000',
        ...[...places, [4.2, 3] as const].map(([x, v]) => `${x.toFixed(4).padStart(10)}${v.toFixed(4).padStart(10)}    0.0000 C   0  0`),
        ...[1, 2, 3, 4, 5, 6, 7, 8].map((k) => `${String(k).padStart(3)}${String(k % 8 + 1).padStart(3)}  ${k === 5 ? 2 : 1}  0`), '  1  9  1  0',
        'M  STY  1   1 SUP', 'M  SAL   1  8   1   2   3   4   5   6   7   8', 'M  SBL   1  1   9', 'M  SMT   1 TCOx', 'M  END', ''].join('\n');
      const trans = opened(ringMol(at));
      expect([...trans.atoms.values()].some((a) => a.label === 'TCOx')).toBe(false);
      expect(await smiles(trans)).toMatch(/\/C=C\/|\\C=C\\/);
      // (the same ring laid out cis is the name's)
      const cis = opened(ringMol(at.map(([x, y], k) => (k === 6 ? [2.1, 1.1] : [x, y]) as [number, number])));
      expect([...cis.atoms.values()].map((a) => a.label)).toContain('TCOx');
    } finally { removeNickname('TCOx'); }
  });
});
