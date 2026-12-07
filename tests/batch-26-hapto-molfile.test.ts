// Molfiles of fused η⁵ ligands (coordinators #798): an indenyl ring bonded η⁵ to a metal through
// its five-membered ring, the benzo ring fused to it, as in (η⁵-indenyl)(η⁵-cyclopentadienyl)iron.
// Indenyl is C9H7 (the anion of indene, C9H8) and cyclopentadienyl C5H5, so the complex is
// C14H12Fe (Elschenbroich, Organometallics, 3rd ed., Wiley-VCH 2006, ch. 15: indenyl complexes).
// Azaferrocene, (η⁵-pyrrolyl)(η⁵-cyclopentadienyl)iron, is C9H9FeN (pyrrolyl C4H4N), from the
// same chapter.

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
