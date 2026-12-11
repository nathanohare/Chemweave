// @vitest-environment jsdom
//
// High-severity batch coordinators #795 (from #190 and #393): a contracted label's stereo survives
// Expand Label, and a mirror image meant to keep the molecule keeps the Tebbe reagent readable.

import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { Doc } from '../src/model';
import { toMolfile } from '../src/chem/molfile';
import { expandSmiles, expandWithMolblock, labelSmiles } from '../src/chem/expand';
import { smilesMolblock } from '../src/chem/smiles-molfile';
import { templateById, placeTemplate, freePlacement } from '../src/chem/templates';
import { countElectrons } from '../src/chem/electrons';

let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);
const canon = (smi: string) => { const m = RDKit.get_mol(smi); if (!m) return null; try { return m.get_smiles() as string; } finally { m.delete(); } };
const smilesOf = (doc: Doc) => canon(toMolfile(doc, doc.atoms.keys()).molblock);

describe('a label holding a group with stereo, drawn out (#795, from #190)', () => {
  // (the group as a contracted label keeps it, its first atom where it joins; the whole molecule
  // read with the OH on that atom: (S)- and (R)-butan-2-ol, trans-2-methylcyclohexanol, D-alanine's
  // side reversed; each compared with RDKit's reading of the SMILES written out, OpenSMILES 3.9)
  for (const g of ['[C@H](C)CC', '[C@@H](C)CC', '[C@@H]1CCCC[C@H]1C', '/C=C/C', '/C=C\\C']) {
    it(`keeps ${g} when Expand Label draws it out`, () => {
      const doc = new Doc();
      let id = 0;
      doc.edit('Draw', () => {
        const o = doc.addAtom(0, 0, 8);
        const x = doc.addAtom(doc.style.bondLength, 0, 6, { label: 'Xx', group: g });
        doc.addBond(o.id, x.id);
        id = x.id;
      });
      const mb = smilesMolblock(RDKit, expandSmiles(doc, id, labelSmiles(doc.atoms.get(id)!, 1)!))!;
      doc.edit('Expand Label', () => expandWithMolblock(doc, id, mb));
      expect(smilesOf(doc)).toBe(canon('O' + g));
    });
  }
});

describe('the Tebbe reagent mirrored (#795, from #393)', () => {
  // Cp2Ti(μ-CH2)(μ-Cl)AlMe2: the chloride's bond to aluminum is the one it gives (an ate complex,
  // Cl⁺–Al⁻), whichever way round the drawing is. Mirrored, it was given to Ti instead, leaving Al
  // with four ordinary bonds, which the chemistry engine can't read.
  const want = () => {
    const doc = new Doc();
    doc.bulk(() => placeTemplate(doc, templateById('tebbe')!, freePlacement({ x: 200, y: 200 }, doc.style.bondLength)));
    return smilesOf(doc);
  };
  it('reads the same placed mirrored as placed as drawn', () => {
    const doc = new Doc();
    doc.bulk(() => placeTemplate(doc, templateById('tebbe')!, { ...freePlacement({ x: 200, y: 200 }, doc.style.bondLength), mirror: true }));
    expect(want()).not.toBeNull();
    expect(smilesOf(doc)).toBe(want());
    // (and its titanium is still Ti(IV), d0, 16 electrons, as drawn the right way round)
    const ti = [...doc.atoms.values()].find((a) => a.z === 22)!;
    expect(countElectrons(doc, ti.id).filter((c) => c.symbol === 'Ti').map((c) => [c.oxidation, c.dn, c.electrons])).toEqual([[4, 0, 16]]);
  });
});

describe('fused and bridged templates drawn in perspective read their configuration by depth (#795, from #393)', () => {
  const placed = (id: string, mirror = false) => {
    const doc = new Doc();
    doc.bulk(() => placeTemplate(doc, templateById(id)!, { ...freePlacement({ x: 200, y: 200 }, doc.style.bondLength), mirror }));
    return smilesOf(doc);
  };
  // cis ring fusions, as the templates are named (the trans forms are different compounds):
  // cis-bicyclo[3.3.0]octane, PubChem CID 638091 (rel-(3aR,6aS)-octahydropentalene); cis-perhydroazulene
  // (rel-(3aR,8aS)-decahydroazulene). Each meso or racemic as written, so mirrored it reads the same.
  it('cis-bicyclo[3.3.0]octane is cis', () => {
    expect(placed('bicyclo330')).toBe(canon('C1C[C@H]2CCC[C@H]2C1'));
    expect(placed('bicyclo330', true)).toBe(canon('C1C[C@H]2CCC[C@H]2C1'));
  });
  it('cis-perhydroazulene is cis', () => {
    const cis = [canon('C1CC[C@H]2CCC[C@H]2CC1'), canon('C1CC[C@@H]2CCC[C@H]2CC1')];
    const got = placed('perhydroazulene');
    // (which of the two is cis: the one the 3-D shape in the template file has, its ring-fusion
    // hydrogens on the same face; checked against RDKit's reading of that shape below)
    expect(cis).toContain(got);
    expect(got).toBe(canon(templateXyzSmiles('perhydroazulene')));
  });
  it('camphor reads as one enantiomer, the one its 3-D shape is, placed mirrored too (turned over, as a template placed mirrored is)', () => {
    const got = placed('camphor');
    expect(got).toMatch(/@/);
    expect(got).toBe(canon(templateXyzSmiles('camphor')));
    expect(placed('camphor', true)).toBe(got);
  });
});

/** A template's own 3-D shape (its xyz) as SMILES, read by RDKit from 3-D (no drawing involved). */
function templateXyzSmiles(id: string): string {
  const t = templateById(id) as unknown as { atoms: [number, number, string][]; bonds: [number, number, number][]; xyz: [number, number, number][] };
  const f = (v: number) => v.toFixed(4).padStart(10);
  const lines = ['', '  xyz', '', `${String(t.atoms.length).padStart(3)}${String(t.bonds.length).padStart(3)}  0  0  0  0  0  0  0  0999 V2000`,
    ...t.atoms.map((a, i) => `${f(t.xyz[i][0])}${f(t.xyz[i][1])}${f(t.xyz[i][2])} ${a[2].padEnd(3)} 0  0  0  0  0  0  0  0  0  0  0  0`),
    ...t.bonds.map(([a, b, o]) => `${String(a + 1).padStart(3)}${String(b + 1).padStart(3)}${String(o).padStart(3)}  0`), 'M  END'];
  const m = RDKit.get_mol(lines.join('\n'));
  try { return m.get_smiles(); } finally { m.delete(); }
}
