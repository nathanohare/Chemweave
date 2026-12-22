// @vitest-environment jsdom
//
// N-oxides, sulfoxides, phosphine oxides and sulfides drawn with a dative arrow, R3N→O: the same molecules
// as with the charges written, R3N⁺–O⁻, so no hydrogen on the oxygen (IUPAC Red Book 2005, IR-4.6). Each is
// compared with that SMILES, written by hand, by the chemistry engine (RDKit).
import { createRequire } from 'node:module';
import { Resources } from 'openchemlib';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { buildModel } from '../src/chem/model3d-build';
import { implicitHydrogens } from '../src/chem/elements';
import { toMolfile } from '../src/chem/molfile';
import { atomWarnings } from '../src/chem/warnings';
import { plainMeasure } from '../src/chem/reaction';
import { circleRings } from '../src/chem/aromatic';
import { Editor } from '../src/editor/editor';
import { Renderer } from '../src/render/renderer';
import { readScene, sceneToDoc, writeCmlFile } from '../src/io/chem-formats';
import { writeCml } from '../src/io/cml';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { Doc, type Atom, type BondDisplay } from '../src/model';
import { ACS_1996 } from '../src/style';
import { Viewer3d } from '../src/ui/viewer3d';

vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); Resources.registerFromNodejs(); });
window.requestAnimationFrame = () => 0;
const canon = (s: string): string | null => { const m = RDKit.get_mol(s); const out = m?.get_smiles() ?? null; m?.delete(); return out; };

/** `arms` methyls (or `label`) on a center, with a dative arrow from it to `to`. */
function oxide(z: number, arms: number, to: Partial<Atom> = { z: 8 }, label?: string) {
  const doc = new Doc();
  return doc.edit('d', () => {
    const c = doc.addAtom(0, 0, z, label ? { label } : {}), o = doc.addAtom(20, 0, to.z ?? 8, to);
    for (let k = 0; k < arms; k++) doc.addBond(c.id, doc.addAtom(-14 * Math.cos(k - 1), 18 * Math.sin(k - 1), 6).id, 1);
    doc.addBond(c.id, o.id, 1, 'dative');
    return { doc, c: c.id, o: o.id };
  });
}
const CASES: [string, () => ReturnType<typeof oxide>, string, number][] = [
  ['trimethylamine N-oxide', () => oxide(7, 3), 'C[N+](C)(C)[O-]', 9], ['dimethyl sulfoxide', () => oxide(16, 2), 'C[S+](C)[O-]', 6],
  ['trimethylphosphine oxide', () => oxide(15, 3), 'C[P+](C)(C)[O-]', 9], ['trimethylphosphine sulfide', () => oxide(15, 3, { z: 16 }), 'C[P+](C)(C)[S-]', 9],
  ['with the O typed', () => oxide(7, 3, { z: 8, label: 'O' }), 'C[N+](C)(C)[O-]', 9], ['triphenylphosphine oxide, PPh3 typed', () => oxide(15, 0, { z: 8 }, 'PPh3'), '[O-][P+](c1ccccc1)(c1ccccc1)c1ccccc1', 15],
  // (labels on a carbon, as Ph3P typed on a carbon or PPh3 read back from a file)
  ['Me3N typed on a carbon', () => oxide(6, 0, { z: 8 }, 'Me3N'), 'C[N+](C)(C)[O-]', 9], ['SMe2 on a carbon', () => oxide(6, 0, { z: 8 }, 'SMe2'), 'C[S+](C)[O-]', 6],
  ['Ph3P typed on a carbon', () => oxide(6, 0, { z: 8 }, 'Ph3P'), '[O-][P+](c1ccccc1)(c1ccccc1)c1ccccc1', 15],
  // (labels with bonds of their own to the drawing)
  ['NH2 typed', () => oxide(7, 1, { z: 8 }, 'NH2'), 'C[NH2+][O-]', 5], ['N typed', () => oxide(7, 3, { z: 8 }, 'N'), 'C[N+](C)(C)[O-]', 9], ['S typed', () => oxide(16, 2, { z: 8 }, 'S'), 'C[S+](C)[O-]', 6],
];

describe('an oxide drawn with a dative arrow', () => {
  it('is one molecule with no hydrogen on its oxygen, and no warning', () => {
    for (const [name, make, smiles] of CASES) {
      const { doc, o } = make();
      expect([name, canon(toMolfile(doc, [...doc.atoms.keys()]).molblock)]).toEqual([name, canon(smiles)]);
      expect(implicitHydrogens(doc.atoms.get(o)!.z, doc.valenceSum(o), 0), name).toBe(0);
      expect([...doc.atoms.values()].flatMap((a) => atomWarnings(doc, a)), name).toEqual([]);
    }
  });

  it('has the same 3-D model as with its charges: all in one piece, with its own hydrogens', () => {
    for (const [name, make, , h] of CASES) {
      const { doc } = make(), m = buildModel(toMolfile(doc, [...doc.atoms.keys()], '', { coordination: true }).molblock, 1, 1)!;
      expect([name, m.atoms.filter((a) => a.z === 1).length]).toEqual([name, h]);
      // no source needed: one piece has at least one bond fewer than atoms, plus one for each ring (three phenyls)
      expect([name, m.bonds.length]).toEqual([name, m.atoms.length - 1 + (/Ph3/.test(name) ? 3 : 0)]);
    }
  });

  it('keeps its arrow in CDXML and reads the same when opened again', () => {
    const { doc } = oxide(7, 3), again = readCdxml(writeCdxml(doc)).doc;
    expect([...again.bonds.values()].filter((b) => b.display === 'dative')).toHaveLength(1);
    expect(canon(toMolfile(again, [...again.atoms.keys()]).molblock)).toBe(canon('C[N+](C)(C)[O-]'));
  });

  it('is the same after a label, too, is written to a CDXML file and opened again', () => {
    for (const [name, make, smiles] of CASES) {
      const again = readCdxml(writeCdxml(make().doc)).doc;
      expect([name, canon(toMolfile(again, [...again.atoms.keys()]).molblock)]).toEqual([name, canon(smiles)]);
    }
  });

  it('is written with its charges in CML, which has no dative bond, and with no hydrogen on the O in a Word drawing', () => {
    for (const [name, make, smiles] of CASES) {
      const scene = readScene('cml', writeCmlFile(make().doc).text)!, again = sceneToDoc(scene, ACS_1996).doc;
      expect([name, canon(toMolfile(again, [...again.atoms.keys()]).molblock)]).toEqual([name, canon(smiles)]);
    }
    const cml = writeCml(oxide(7, 3).doc.contents(), '{0}', undefined);
    expect(/elementType="O"[^>]*hydrogenCount="(\d)"/.exec(cml)?.[1]).toBe('0');
  });

  it('gives a pair to a metal, or has a hydrogen bond, and is still an oxide', () => {
    const more = (z: number, display: 'dative' | 'hydrogen') => {
      const { doc, o } = oxide(15, 3);
      doc.edit('d', () => doc.addBond(o, doc.addAtom(40, 0, z).id, 1, display));
      return { h: implicitHydrogens(8, doc.valenceSum(o), 0), smiles: canon(toMolfile(doc, [...doc.atoms.keys()], '', { coordination: display === 'dative' }).molblock) };
    };
    // no source needed: trimethylphosphine oxide as above, its O bonded on to a zinc, or beside a water
    expect(more(30, 'dative')).toEqual({ h: 0, smiles: canon('C[P+](C)(C)[O-]->[Zn]') });
    expect(more(8, 'hydrogen')).toEqual({ h: 0, smiles: canon('C[P+](C)(C)[O-].O') });
  });

  it('takes no more pairs than the atom has: a sulfone two, an amine one, a phosphine oxide none', () => {
    const two = (z: number, arms: number, label?: string) => {
      const { doc, c } = oxide(z, arms, { z: 8 }, label);
      doc.edit('d', () => doc.addBond(c, doc.addAtom(0, 20, 8).id, 1, 'dative'));
      return canon(toMolfile(doc, [...doc.atoms.keys()]).molblock);
    };
    // no source needed: dimethyl sulfone with both its S–O bonds as arrows
    expect(two(16, 2)).toBe(canon('C[S+2](C)([O-])[O-]'));
    // (one too many: each is left as it was, separate molecules the engine can still read)
    for (const [z, arms] of [[7, 3], [15, 3], [16, 4]]) expect(two(z, arms), String(z)).not.toBeNull();
    for (const label of ['NO2', 'NMe3+']) {
      const { doc } = oxide(7, label === 'NO2' ? 1 : 0, { z: 8 }, label);
      expect(canon(toMolfile(doc, [...doc.atoms.keys()]).molblock), label).not.toBeNull();
    }
  });

  /** A ring: its atoms, the orders of its bonds, groups on atoms ([atom, element, order]) and oxygens on atoms, by an arrow or with the charges. */
  function ringOxide(zs: number[], orders: number[], on: [number, number, number][], oxygens: number[], arrow: boolean, fused: number[] = []) {
    const doc = new Doc();
    const ids = doc.edit('d', () => {
      const n = zs.length, r = 7.2 / Math.sin(Math.PI / n), at = (i: number, k: number, by = 0) => [k * r * Math.cos(2 * Math.PI * i / n + by), k * r * Math.sin(2 * Math.PI * i / n + by)] as const;
      const ring = zs.map((z, i) => doc.addAtom(...at(i, 1), z).id);
      ring.forEach((id, i) => doc.addBond(id, ring[(i + 1) % n], orders[i]));
      for (const [i, z, order] of on) doc.addBond(ring[i], doc.addAtom(...at(i, 2.1, 0.35), z).id, order);
      oxygens.forEach((i, k) => {
        const o = doc.addAtom(...at(i, 2.1, k ? 0.4 : -0.35), 8, arrow ? {} : { charge: -1 });
        if (!arrow) doc.updateAtom(ring[i], { charge: (doc.atoms.get(ring[i])!.charge ?? 0) + 1 });
        doc.addBond(ring[i], o.id, 1, arrow ? 'dative' : 'solid');
      });
      // (a benzene ring on each of these bonds: the ring's double bond there, and four CH)
      for (const i of fused) {
        const p = doc.atoms.get(ring[i])!, q = doc.atoms.get(ring[(i + 1) % n])!, m = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 }, l = Math.hypot(m.x, m.y), c = { x: m.x * (1 + 12.47 / l), y: m.y * (1 + 12.47 / l) };
        const from = Math.atan2(q.y - c.y, q.x - c.x), turn = Math.sign((q.x - c.x) * (p.y - c.y) - (q.y - c.y) * (p.x - c.x));
        const more = [1, 2, 3, 4].map((k) => doc.addAtom(c.x + 14.4 * Math.cos(from - turn * k * Math.PI / 3), c.y + 14.4 * Math.sin(from - turn * k * Math.PI / 3), 6).id);
        [q.id, ...more].forEach((id, k, all) => doc.addBond(id, all[k + 1] ?? p.id, k % 2 ? 2 : 1));
      }
      return ring;
    });
    return { doc, ids, smiles: () => canon(toMolfile(doc, [...doc.atoms.keys()]).molblock) };
  }

  it('is the same molecule with its rings drawn with a circle: a sulfone with two arrows, a sulfoxide, pyridine N-oxide', () => {
    // no source needed: each written by hand, thiophene and dibenzothiophene S,S-dioxide, thiophene S-oxide and pyridine N-oxide
    for (const [zs, orders, oxygens, fused, smiles] of [
      [[16, 6, 6, 6, 6], [1, 2, 1, 2, 1], [0, 0], [], '[O-][S+2]1([O-])C=CC=C1'], [[16, 6, 6, 6, 6], [1, 2, 1, 2, 1], [0], [], '[O-][S+]1C=CC=C1'],
      [[16, 6, 6, 6, 6], [1, 2, 1, 2, 1], [0, 0], [1, 3], '[O-][S+2]1([O-])c2ccccc2-c2ccccc12'], [[7, 6, 6, 6, 6, 6], [2, 1, 2, 1, 2, 1], [0], [], '[O-][n+]1ccccc1'],
    ] as [number[], number[], number[], number[], string][]) {
      const { doc, smiles: now } = ringOxide(zs, orders, [], oxygens, true, fused);
      expect([smiles, now()]).toEqual([smiles, canon(smiles)]);
      expect(doc.edit('circle', () => circleRings(doc, [])), smiles).toBeGreaterThan(0);
      expect([smiles, now()]).toEqual([smiles, canon(smiles)]);
    }
  });

  it('keeps its configuration when flipped with Preserve Stereochemistry, whatever its stereo bond', () => {
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
    // no source needed: each is compared with itself before the flip, a ring sulfoxide (2-methylthiolane S-oxide) and N-oxide (1,2-dimethylpyrrolidine's)
    for (const [zs, on] of [[[16, 6, 6, 6, 6], [[1, 6, 1]]], [[7, 6, 6, 6, 6], [[0, 6, 1], [1, 6, 1]]]] as [number[], [number, number, number][]][])
      for (const display of ['bold', 'hash', 'dash', 'wedge', 'hashWedge'] as BondDisplay[]) for (const bond of [0, 4]) for (const axis of ['h', 'v'] as const) {
        const shown = [true, false].map((arrow) => {
          const { doc, ids, smiles } = ringOxide(zs, [1, 1, 1, 1, 1], on, [0], arrow);
          const b = doc.bondBetween(ids[bond], ids[(bond + 1) % 5])!;
          doc.edit('d', () => { if (b.a1 !== ids[0]) doc.updateBond(b.id, { a1: b.a2, a2: b.a1 }); doc.updateBond(b.id, { display }); });
          const before = smiles();
          const ed = new Editor(doc, new Renderer(document.createElement('canvas'), document.createElement('canvas')), document.createElement('div'));
          ed.paused = true;
          const pm = plainMeasure(doc);
          Object.assign(ed, { measure: () => pm, fullMeasure: () => pm });
          for (const id of doc.atoms.keys()) ed.sel.atoms.add(id);
          ed.flip(axis, true);
          expect([display, axis, arrow, smiles()]).toEqual([display, axis, arrow, before]);
          expect(before).toContain('@');
          return doc.bonds.get(b.id)!.display;
        });
        expect(shown[0]).toBe(shown[1]);
      }
  });

  it('leaves other dative bonds as they were', () => {
    // no source needed: water on a boron and an ammonia on borane stay two whole molecules
    for (const [from, to, h] of [[8, 5, 3], [7, 5, 3]]) {
      const { doc, o } = oxide(from, 0, { z: to });
      expect(implicitHydrogens(to, doc.valenceSum(o), 0)).toBe(h);
    }
    // an oxygen with a bond of its own is no oxide
    const { doc, o } = oxide(7, 3);
    doc.edit('d', () => doc.addBond(o, doc.addAtom(40, 0, 6).id, 1));
    expect(implicitHydrogens(8, doc.valenceSum(o), 0)).toBe(1);
  });
});

describe('the 3-D Model window', () => {
  it('says that the geometry at a metal is approximate, and nothing for a molecule without one', () => {
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
    const note = (z: number) => {
      const v = new Viewer3d(() => {});
      v.show({ atoms: [{ z, charge: 0 }, { z: 17, charge: 0 }], bonds: [{ a: 0, b: 1, order: 1, aromatic: false }], conformers: [{ xyz: [0, 0, 0, 2.3, 0, 0], energy: null }] }, '3-D Model', () => {});
      return [...document.querySelectorAll<HTMLElement>('.v3d-note')].at(-1)!;
    };
    expect(note(78).textContent).toContain('approximate');
    expect(note(78).hidden).toBe(false);
    expect(note(6).hidden).toBe(true);
    expect(note(11).hidden).toBe(true); // (a sodium salt has no cis or trans)
  });
});
