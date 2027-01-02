// @vitest-environment jsdom
//
// A benzene ring drawn with its double bonds in the other places is the same ring: Map Atoms pairs
// its atoms as it does the other drawing, and marks none of its bonds broken or made. Every drawing
// is made here. (no source needed: drawn input; the two Kekulé structures of benzene are one
// molecule, Clayden, Greeves and Warren, Organic Chemistry, 2nd ed., ch. 7)

import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { Doc } from '../src/model';
import { arialWidth } from '../src/text-metrics';
import { Renderer, withMeasure } from '../src/render/renderer';
import { mapAtoms } from '../src/morph/atom-map';
import { pairByBonds } from '../src/morph/bond-pairs';
import { matchBonds } from '../src/morph/match';
import { resolve } from '../src/morph/mapping';
import { kekuleRing, sceneOf } from '../src/morph/scene';

/* eslint-disable @typescript-eslint/no-explicit-any */
let RDKit: any;
beforeAll(async () => {
  const ctx: unknown = new Proxy({}, { get: (_t, k) => (k === 'measureText' ? (x: string) => ({ width: x.length * 5 }) : () => undefined), set: () => true });
  HTMLCanvasElement.prototype.getContext = (() => ctx) as never;
  RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')();
});

const Z: Record<string, number> = { C: 6, N: 7, O: 8, F: 9, P: 15, Cl: 17 };
/** A molecule: its SMILES, whether its benzene rings are drawn with the double bonds in the other places, and whether its atoms were drawn in the opposite order. */
type Mol = string | { smiles: string; other?: boolean; backwards?: boolean };

/** Draws `from` over an arrow to `to` and maps the atoms: which product atom each starting atom goes to, and how many bonds are marked broken and made. */
function mapped(from: Mol[], to: Mol[], pair?: [number, number]): { partner: number[]; broken: number; made: number } {
  return withMeasure((t, s) => arialWidth(t, s), () => {
    const doc = new Doc(), L = doc.style.bondLength;
    let x = 0;
    const draw = (mols: Mol[]) => mols.map((m, n) => {
      const mol = RDKit.get_mol(typeof m === 'string' ? m : m.smiles), lines: string[] = mol.get_molblock().split('\n'), ring = new Set<number>();
      if (typeof m !== 'string' && m.other) { const q = RDKit.get_qmol('a1aaaaa1'); for (const hit of JSON.parse(mol.get_substruct_matches(q))) for (const b of hit.bonds) ring.add(b); q.delete(); }
      mol.delete();
      const na = parseInt(lines[3].slice(0, 3)), nb = parseInt(lines[3].slice(3, 6)), atoms = lines.slice(4, 4 + na);
      const xs = atoms.map((l) => parseFloat(l.slice(0, 10)) * L / 1.5), ys = atoms.map((l) => parseFloat(l.slice(10, 20)) * L / 1.5), left = Math.min(...xs), mid = (Math.min(...ys) + Math.max(...ys)) / 2;
      if (n) doc.addCaption({ x: x - L * 1.1, y: 4, runs: [{ text: '+' }], justify: 'left' });
      const ids: number[] = [], drawn = (n: number) => { const all = Array.from({ length: n }, (_, i) => i); return typeof m !== 'string' && m.backwards ? all.reverse() : all; };
      for (const i of drawn(na)) ids[i] = doc.addAtom(x + xs[i] - left, ys[i] - mid, Z[atoms[i].slice(31, 34).trim()]).id;
      for (const i of drawn(nb)) {
        const l = lines[4 + na + i], order = parseInt(l.slice(6, 9));
        doc.addBond(ids[parseInt(l.slice(0, 3)) - 1], ids[parseInt(l.slice(3, 6)) - 1], (ring.has(i) ? 3 - order : order) as 1 | 2);
      }
      x += Math.max(...xs) - left + L * 2;
      return ids;
    });
    let a: number[][] = [], b: number[][] = [], arrow = 0;
    doc.edit('Draw', () => {
      a = draw(from);
      arrow = doc.addArrow({ tail: { x, y: 0 }, head: { x: x + L * 4, y: 0 }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5 }).id;
      x += L * 5.5;
      b = draw(to);
    });
    const r = new Renderer(document.createElement('canvas'), document.createElement('canvas'));
    // (Animate Reaction's own pairing first, as the program works it out before Map Atoms is asked)
    resolve({}, sceneOf(doc, a.flat(), r), sceneOf(doc, b.flat(), r));
    const ids = b.flat();
    // (one pair chosen by hand, and nothing from the animation to go by)
    if (pair) {
      const A = sceneOf(doc, a.flat(), r), B = sceneOf(doc, ids, r), { nmap } = pairByBonds(doc, A, B, new Map(), [[String(a.flat()[pair[0]]), String(ids[pair[1]])]]), kept = matchBonds(A, B, nmap);
      return { partner: a.flat().map((id) => ids.indexOf(Number(nmap.get(String(id))))), broken: A.bonds.size - kept.size, made: B.bonds.size - kept.size };
    }
    const map = mapAtoms(doc, r, { arrow });
    return {
      partner: a.flat().map((id) => ids.findIndex((v) => map.numbers.get(v) === map.numbers.get(id))),
      broken: map.broken.length, made: map.made.length,
    };
  });
}

/** The scene of one molecule drawn on its own, to ask about its bonds. */
function scene(smiles: string) {
  return withMeasure((t, s) => arialWidth(t, s), () => {
    const doc = new Doc(), L = doc.style.bondLength;
    const mol = RDKit.get_mol(smiles), lines: string[] = mol.get_molblock().split('\n');
    mol.delete();
    const na = parseInt(lines[3].slice(0, 3)), nb = parseInt(lines[3].slice(3, 6)), atoms = lines.slice(4, 4 + na);
    let ids: number[] = [];
    doc.edit('Draw', () => {
      ids = atoms.map((l) => doc.addAtom(parseFloat(l.slice(0, 10)) * L / 1.5, parseFloat(l.slice(10, 20)) * L / 1.5, Z[l.slice(31, 34).trim()]).id);
      for (let i = 0; i < nb; i++) {
        const l = lines[4 + na + i];
        doc.addBond(ids[parseInt(l.slice(0, 3)) - 1], ids[parseInt(l.slice(3, 6)) - 1], parseInt(l.slice(6, 9)) as 1 | 2);
      }
    });
    const r = new Renderer(document.createElement('canvas'), document.createElement('canvas'));
    return sceneOf(doc, ids, r);
  });
}

describe('Map Atoms where a ring is drawn with its double bonds in the other places', () => {
  it('pairs the ring as it does the other drawing, and breaks none of its bonds', () => {
    // (an aldol: the ring takes no part, so nothing in it is made or broken)
    for (const ketone of ['CC(=O)c1ccccc1Cl', 'CC(=O)c1cccc(C)c1', 'CC(=O)c1cncc(C)c1']) {
      const other = { smiles: ketone, other: true } as const;
      const plain = mapped([ketone, 'CC=O'], [ketone.replace('CC(=O)', 'CC(O)CC(=O)')]);
      expect(mapped([other, 'CC=O'], [ketone.replace('CC(=O)', 'CC(O)CC(=O)')]), ketone).toEqual(plain);
      expect([plain.broken, plain.made], ketone).toEqual([0, 1]);
      // (the ketone is drawn first on each side, and the product's first three atoms are the
      // acetaldehyde's, so each of its atoms pairs with the atom three places along)
      // (the ketone is drawn first on each side, and the product's first three atoms are the
      // acetaldehyde's, so the ketone's atoms pair with the atoms three places along and the
      // acetaldehyde's three with the first three)
      const n = plain.partner.length - 3;
      expect(plain.partner, ketone).toEqual([...Array.from({ length: n }, (_, i) => i + 3), 0, 1, 2]);
    }
  });
});

describe('which way round a benzene ring is paired', () => {
  // (no source needed: drawn input. An oxidation at phosphorus changes nothing on the rings: it makes one P=O bond for each)
  const ways = (smiles: string): Mol[] => [{ smiles }, { smiles, other: true }, { smiles, backwards: true }, { smiles, other: true, backwards: true }];
  it('keeps every substituent on its own atom in a large diphosphine, whichever way each side is drawn', () => {
    const ar = 'c1cccc(-c2cccc(F)c2)c1';
    for (const from of ways(`P(${ar})(${ar})CCP(${ar})${ar}`)) for (const to of ways(`O=P(${ar})(${ar})CCP(=O)(${ar})${ar}`).slice(0, 2)) {
      const got = mapped([from], [to]);
      expect([got.broken, got.made], JSON.stringify([from, to])).toEqual([0, 2]);
    }
  }, 60_000);
  it('and with one pair chosen by hand, a halogen or a methyl never taken for a ring atom', () => {
    for (const ar of ['c1cccc(F)c1', 'c1cccc(C)c1', 'c1cc(F)cc(C)c1']) for (const from of ways(`P(${ar})(${ar})${ar}`)) for (const to of ways(`O=P(${ar})(${ar})${ar}`).slice(0, 2)) {
      // (the phosphorus: the first atom drawn of the phosphine and the second of its oxide)
      const got = mapped([from], [to], [0, 1]);
      expect([got.broken, got.made], JSON.stringify([from, to])).toEqual([0, 1]);
    }
  }, 60_000);
});

describe('a ring of bonds that alternate', () => {
  it('is told from one that does not', () => {
    const ringBonds = (sc: ReturnType<typeof scene>) => [...sc.bonds.keys()].map((k) => kekuleRing(sc, k));
    // benzene and toluene: every ring bond is one of a ring that could be drawn delocalized
    expect(ringBonds(scene('c1ccccc1'))).toEqual([true, true, true, true, true, true]);
    expect(ringBonds(scene('Cc1ccccc1')).filter((x) => x).length).toBe(6);
    // (a ring with one double bond, or two of four, is a ring of its own: cyclohexene and
    // 1,3-cyclohexadiene are not benzene)
    expect(ringBonds(scene('C1CCCCC1')).some((x) => x)).toBe(false);
    expect(ringBonds(scene('C1=CCCCC1')).some((x) => x)).toBe(false);
    expect(ringBonds(scene('C1=CC=CCC1')).some((x) => x)).toBe(false);
    // (a pyridine's nitrogen has one double bond and no hydrogen, so its two drawings are alike too)
    expect(ringBonds(scene('c1ccncc1')).filter((x) => x).length).toBe(6);
    // (a quinone and a 1,4-diene have two atoms with no ring double bond: they are rings of their own)
    expect(ringBonds(scene('O=C1C=CC(=O)C=C1')).some((x) => x)).toBe(false);
    expect(ringBonds(scene('C1=CCC=CC1')).some((x) => x)).toBe(false);
  });
});
