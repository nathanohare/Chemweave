// Molfiles of fused η⁵ ligands (coordinators #798): an indenyl ring bonded η⁵ to a metal through
// its five-membered ring, the benzo ring fused to it, as in (η⁵-indenyl)(η⁵-cyclopentadienyl)iron.
// Indenyl is C9H7 (the anion of indene, C9H8) and cyclopentadienyl C5H5, so the complex is
// C14H12Fe (Elschenbroich, Organometallics, 3rd ed., Wiley-VCH 2006, ch. 15: indenyl complexes).
// Azaferrocene, (η⁵-pyrrolyl)(η⁵-cyclopentadienyl)iron, is C9H9FeN (pyrrolyl C4H4N), from the
// same chapter. (η⁵-Thiophene)Cr(CO)3 and (η⁵-N-methylpyrrole)Cr(CO)3 hold the neutral ring:
// C4H4S and C5H7N (Elschenbroich, ch. 15). (η³-Benzyl)palladium chloride is C7H7ClPd.

import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { Doc } from '../src/model';
import { toMolfile } from '../src/chem/molfile';
import { writeMolFile } from '../src/io/chem-formats';
import { bondHapto } from '../src/chem/hapto';
import { formulaFromJson } from '../src/chem/formula';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);
const formulaOf = (molblock: string) => {
  const m = RDKit.get_mol(molblock);
  try { return m && m.is_valid() ? formulaFromJson(m.get_json()).formula : null; } finally { m?.delete(); }
};

/**
 * (Indenyl)(Cp)Fe with every ring bond drawn 1½ with a circle; `fusionFirst` lists the indenyl's
 * five-ring from a fusion carbon, else from C1.
 */
function indenylIron(fusionFirst: boolean): Doc {
  const doc = new Doc();
  const L = doc.style.bondLength;
  doc.edit('a', () => {
    const fe = doc.addAtom(0, 0, 26).id;
    const five: number[] = [];
    for (let i = 0; i < 5; i++) {
      const t = (-90 + i * 72) * Math.PI / 180;
      five.push(doc.addAtom(Math.cos(t) * L * 0.85, Math.sin(t) * L * 0.34 - 30).id);
    }
    // five[1] and five[2] are the fusion carbons (3a, 7a); four more carbons make the benzo ring
    const benzo = [five[1], ...Array.from({ length: 4 }, (_, i) => doc.addAtom(L * (1.6 + 0.4 * i), -30 - L * (i < 2 ? 0.5 : -0.5)).id), five[2]];
    for (let i = 0; i < 5; i++) doc.addBond(five[i], five[(i + 1) % 5], 1.5, 'solid', { circle: true });
    for (let i = 0; i < 5; i++) doc.addBond(benzo[i], benzo[i + 1], 1.5, 'solid', { circle: true });
    bondHapto(doc, fe, fusionFirst ? [five[1], five[2], five[3], five[4], five[0]] : five);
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

/** Azaferrocene, every ring bond 1½ with a circle, the pyrrolyl ring listed from its N. */
function azaferrocene(): Doc {
  const doc = new Doc();
  const L = doc.style.bondLength;
  doc.edit('a', () => {
    const fe = doc.addAtom(0, 0, 26).id;
    for (const dy of [-30, 30]) {
      const ring: number[] = [];
      for (let i = 0; i < 5; i++) {
        const t = (-90 + i * 72) * Math.PI / 180;
        ring.push(doc.addAtom(Math.cos(t) * L * 0.85, Math.sin(t) * L * 0.34 + dy, dy < 0 && i === 0 ? 7 : 6).id);
      }
      for (let i = 0; i < 5; i++) doc.addBond(ring[i], ring[(i + 1) % 5], 1.5, 'solid', { circle: true });
      bondHapto(doc, fe, ring);
    }
  });
  return doc;
}

/** A circled five-ring with `hetero` (z) at one position bonded η⁵ to Cr, listed from the heteroatom. */
function heteroOnCr(hetero: number, methyl: boolean): Doc {
  const doc = new Doc();
  const L = doc.style.bondLength;
  doc.edit('a', () => {
    const cr = doc.addAtom(0, 0, 24).id;
    const ring: number[] = [];
    for (let i = 0; i < 5; i++) {
      const t = (-90 + i * 72) * Math.PI / 180;
      ring.push(doc.addAtom(Math.cos(t) * L * 0.85, Math.sin(t) * L * 0.34 - 30, i === 0 ? hetero : 6).id);
    }
    for (let i = 0; i < 5; i++) doc.addBond(ring[i], ring[(i + 1) % 5], 1.5, 'solid', { circle: true });
    if (methyl) doc.addBond(ring[0], doc.addAtom(0, -30 - L * 1.3).id, 1);
    bondHapto(doc, cr, ring);
  });
  return doc;
}

/** (η³-Benzyl)PdCl, the phenyl circled, bonded through CH2, ipso and one ortho carbon in `order`. */
function benzylPd(order: 'ortho' | 'ch2'): Doc {
  const doc = new Doc();
  const L = doc.style.bondLength;
  doc.edit('a', () => {
    const pd = doc.addAtom(0, 0, 46).id;
    const cl = doc.addAtom(-L, 0, 17).id;
    doc.addBond(pd, cl, 1);
    const ring: number[] = [];
    for (let i = 0; i < 6; i++) {
      const t = (i * 60) * Math.PI / 180;
      ring.push(doc.addAtom(L * 2 + Math.cos(t) * L, -30 + Math.sin(t) * L).id);
    }
    for (let i = 0; i < 6; i++) doc.addBond(ring[i], ring[(i + 1) % 6], 1.5, 'solid', { circle: true });
    const ch2 = doc.addAtom(L, -30).id;
    doc.addBond(ch2, ring[3], 1);
    bondHapto(doc, pd, order === 'ortho' ? [ring[2], ring[3], ch2] : [ch2, ring[3], ring[2]]);
  });
  return doc;
}

describe('η⁵ and η³ ligands that stay as they were', () => {
  it('keep a neutral thiophene or N-methylpyrrole neutral when the ring is listed from its heteroatom', () => {
    const s = heteroOnCr(16, false);
    expect(formulaOf(toMolfile(s, s.atoms.keys()).molblock)).toBe('C4H4CrS');
    const n = heteroOnCr(7, true);
    expect(formulaOf(toMolfile(n, n.atoms.keys()).molblock)).toBe('C5H7CrN');
  });

  it('keep an η³-benzyl listed from its ortho carbon readable', () => {
    const doc = benzylPd('ortho');
    expect(formulaOf(toMolfile(doc, doc.atoms.keys()).molblock)).toBe('C7H7ClPd');
  });
});

describe('fused η⁵ ligands in molfiles', () => {
  it('give the engine a pyrrolyl anion when the ring is listed from its N', () => {
    const doc = azaferrocene();
    expect(formulaOf(toMolfile(doc, doc.atoms.keys()).molblock)).toBe('C9H9FeN');
  });

  it('give the engine an indenyl anion, C9H7, whichever five-ring carbon is listed first', () => {
    for (const fusionFirst of [false, true]) {
      const doc = indenylIron(fusionFirst);
      expect(formulaOf(toMolfile(doc, doc.atoms.keys()).molblock)).toBe('C14H12Fe');
    }
  });

  it('write a file that reads back as C14H12Fe', () => {
    for (const fusionFirst of [false, true]) expect(formulaOf(writeMolFile(indenylIron(fusionFirst)).text)).toBe('C14H12Fe');
  });
});
