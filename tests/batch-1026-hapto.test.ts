// Molfiles of η⁵-carbazolyl and η⁵,η⁵-pentalenyl metal complexes (coordinators batch #1026):
// - (η⁵-Carbazolyl)(η⁵-cyclopentadienyl)iron: carbazolyl is C12H8N⁻ (carbazole C12H9N deprotonated
//   at N9; PubChem, carbazole) and Cp is C5H5⁻, so the complex is C17H13FeN.
// - Bis(η⁵-cyclopentadienyl)(μ-η⁵:η⁵-pentalenyl)diiron: the pentalene dianion is C8H6²⁻ (pentalene
//   C8H6, PubChem, pentalene; its dianion is the 10π aromatic ring pair with the same atoms) plus two
//   Cp⁻ (C5H5⁻ each, PubChem, cyclopentadienide) and two Fe²⁺, giving C18H16Fe2.

import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { Doc } from '../src/model';
import { toMolfile } from '../src/chem/molfile';
import { readMolfile, writeMolFile } from '../src/io/chem-formats';
import { bondHapto } from '../src/chem/hapto';
import { formulaFromJson } from '../src/chem/formula';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);
const formulaOf = (molblock: string) => {
  const m = RDKit.get_mol(molblock);
  try { return m && m.is_valid() ? formulaFromJson(m.get_json()).formula : null; } finally { m?.delete(); }
};

/** (η⁵-Carbazolyl)(η⁵-Cp)Fe with all three rings of carbazolyl drawn with aromatic 1½ bonds. */
function carbazolylFeCp(): Doc {
  const doc = new Doc();
  const L = doc.style.bondLength;
  doc.edit('carb', () => {
    const fe = doc.addAtom(0, 0, 26).id;
    // central five-membered ring: N9 and four fusion carbons (every carbon is a fusion carbon)
    const five: number[] = [];
    for (let i = 0; i < 5; i++) {
      const t = (-90 + i * 72) * Math.PI / 180;
      five.push(doc.addAtom(Math.cos(t) * L * 0.85, Math.sin(t) * L * 0.34 - 30, i === 0 ? 7 : 6).id);
    }
    // right fused benzene ring on five[1]–five[2], left fused benzene ring on five[3]–five[4]
    const right = [five[1], ...Array.from({ length: 4 }, (_, i) => doc.addAtom(L * (1.6 + 0.4 * i), -30 - L * (i < 2 ? 0.5 : -0.5)).id), five[2]];
    const left = [five[4], ...Array.from({ length: 4 }, (_, i) => doc.addAtom(-L * (1.6 + 0.4 * i), -30 - L * (i < 2 ? 0.5 : -0.5)).id), five[3]];
    for (let i = 0; i < 5; i++) doc.addBond(five[i], five[(i + 1) % 5], 1.5, 'solid', { circle: true });
    for (let i = 0; i < 5; i++) doc.addBond(right[i], right[i + 1], 1.5, 'solid', { circle: true });
    for (let i = 0; i < 5; i++) doc.addBond(left[i], left[i + 1], 1.5, 'solid', { circle: true });
    bondHapto(doc, fe, five);
    // Cp ring
    const cp: number[] = [];
    for (let i = 0; i < 5; i++) {
      const t = (-90 + i * 72) * Math.PI / 180;
      cp.push(doc.addAtom(Math.cos(t) * L * 0.85, Math.sin(t) * L * 0.34 + 30).id);
    }
    for (let i = 0; i < 5; i++) doc.addBond(cp[i], cp[(i + 1) % 5], 1.5, 'solid', { circle: true });
    bondHapto(doc, fe, cp);
  });
  return doc;
}

/**
 * CpFe(μ-η⁵:η⁵-pentalenyl)FeCp with every ring bond drawn 1½ with a circle.
 * `tipFirst` controls whether the first ring lists its tip carbon before its adjacent carbons
 * (which determines whether the shared fusion bond is written single or double by the first ring).
 */
function pentalenylDiiron(tipFirst: boolean): Doc {
  const doc = new Doc();
  const L = doc.style.bondLength;
  doc.edit('pent', () => {
    // Shared fusion carbons c3a and c6a
    const c3a = doc.addAtom(0, -L * 0.5).id;
    const c6a = doc.addAtom(0, L * 0.5).id;
    // Left 5-ring carbons: c1 (adj to c3a), c2 (tip), c3 (adj to c6a)
    const c1 = doc.addAtom(-L * 0.9, -L * 0.8).id;
    const c2 = doc.addAtom(-L * 1.4, 0).id;
    const c3 = doc.addAtom(-L * 0.9, L * 0.8).id;
    // Right 5-ring carbons: c4 (adj to c3a), c5 (tip), c6 (adj to c6a)
    const c4 = doc.addAtom(L * 0.9, -L * 0.8).id;
    const c5 = doc.addAtom(L * 1.4, 0).id;
    const c6 = doc.addAtom(L * 0.9, L * 0.8).id;
    for (const [a, b] of [[c3a, c6a], [c3a, c1], [c1, c2], [c2, c3], [c3, c6a], [c3a, c4], [c4, c5], [c5, c6], [c6, c6a]] as const) {
      doc.addBond(a, b, 1.5, 'solid', { circle: true });
    }
    const fe1 = doc.addAtom(-L * 0.7, -30, 26).id;
    const fe2 = doc.addAtom(L * 0.7, 30, 26).id;
    bondHapto(doc, fe1, tipFirst ? [c2, c1, c3a, c6a, c3] : [c1, c2, c3, c6a, c3a]);
    bondHapto(doc, fe2, [c5, c4, c3a, c6a, c6]);
    for (const [fe, cx, dy] of [[fe1, -L * 0.7, -60], [fe2, L * 0.7, 60]] as const) {
      const cp: number[] = [];
      for (let i = 0; i < 5; i++) {
        const t = (-90 + i * 72) * Math.PI / 180;
        cp.push(doc.addAtom(cx + Math.cos(t) * L * 0.85, Math.sin(t) * L * 0.34 + dy).id);
      }
      for (let i = 0; i < 5; i++) doc.addBond(cp[i], cp[(i + 1) % 5], 1.5, 'solid', { circle: true });
      bondHapto(doc, fe, cp);
    }
  });
  return doc;
}

describe('η⁵-carbazolyl and η⁵,η⁵-pentalenyl molfile export', () => {
  it('exports (η⁵-carbazolyl)FeCp as C17H13FeN (not C17H14FeN) in both engine and file molblocks', () => {
    const doc = carbazolylFeCp();
    const engineMb = toMolfile(doc, doc.atoms.keys()).molblock;
    expect(formulaOf(engineMb)).toBe('C17H13FeN');
    const fileMb = writeMolFile(doc).text;
    expect(fileMb).toMatch(/ N .*VAL=2/);
    expect(formulaOf(fileMb)).toBe('C17H13FeN');
  });

  it('kekulizes both fused five-rings of η⁵,η⁵-pentalenyl with no leftover 1½ bonds and formula C18H16Fe2', () => {
    for (const tipFirst of [true, false]) {
      const doc = pentalenylDiiron(tipFirst);
      const engineMb = toMolfile(doc, doc.atoms.keys()).molblock;
      expect(formulaOf(engineMb)).toBe('C18H16Fe2');
      const parsed = readMolfile(engineMb)!;
      expect(parsed.bonds.some((b) => b.order === 1.5)).toBe(false);
      expect(formulaOf(writeMolFile(doc).text)).toBe('C18H16Fe2');
    }
  });
});
