// Coordinators batch #936 (structure chemistry mediums): metal labels with neutral ligands, a
// formula with COD in capitals, and a stereo signature for like centres.
import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { toMolfile } from '../src/chem/molfile';
import { readMolfile } from '../src/io/chem-formats';
import { Doc } from '../src/model';
import { labelTip } from '../src/chem/label-tip';
import { readSpecies } from '../src/chem/species';
import { groupFormula } from '../src/chem/label-tip';
import { stereoSig } from '../src/editor/attached';

// Formulas of the free ligands, from PubChem: 1,2-bis(diphenylphosphino)ethane C26H24P2,
// ethylenediamine C2H8N2, triphenylphosphine C18H15P, 1,5-cyclooctadiene C8H12. Each complex is
// the metal, its chlorides and the free ligands, as a neutral ligand gives its metal a lone pair.
describe('a drawn metal label with neutral ligands keeps the ligands\' hydrogens (from #922)', () => {
  it('counts PdCl2(dppe), PtCl2(en), PdCl2(PPh3)2, Pd(PPh3)4, RhCl(COD) and Ni(COD)2 right', () => {
    const want: [string, string][] = [
      ['PdCl2(dppe)', 'C26H24Cl2P2Pd'], ['PtCl2(en)', 'C2H8Cl2N2Pt'], ['PdCl2(PPh3)2', 'C36H30Cl2P2Pd'],
      ['Pd(PPh3)4', 'C72H60P4Pd'], ['RhCl(COD)', 'C8H12ClRh'], ['Ni(COD)2', 'C16H24Ni'],
    ];
    for (const [label, formula] of want) expect(labelTip(label, [1])?.formula, label).toBe(formula);
  });
  it('puts each PPh3 of PdCl2(PPh3)2 on the Pd, not one P on the other', () => {
    expect(labelTip('Pd(PPh3)Cl', [1])?.formula).toBe('C18H15ClPPd');
  });
  it('gives the chemistry engine and files the free ligands\' hydrogens', async () => {
    const RD = await createRequire(import.meta.url)('@rdkit/rdkit')();
    const want: [string, number][] = [['PtCl2(en)', 8], ['PdCl2(PPh3)2', 30], ['PdCl2(dppe)', 24], ['Ni(COD)2', 24]];
    for (const [label, h] of want) {
      for (const files of [false, true]) {
        const d = new Doc();
        d.bulk(() => { const a = d.addAtom(0, 0, 6); d.updateAtom(a.id, { label }); });
        const m = RD.get_mol(toMolfile(d, new Set(d.atoms.keys()), '', { files }).molblock);
        expect(m, label).toBeTruthy();
        try {
          // (a V2000 atom line has its symbol in columns 32-34)
          expect((m.add_hs().match(/^.{31}H /gm) ?? []).length, `${label}${files ? ' in a file' : ''}`).toBe(h);
        } finally { m.delete(); }
      }
    }
  }, 30000);
  it('reads such a label back from a file as the label (round trip)', () => {
    for (const label of ['PtCl2(en)', 'PdCl2(PPh3)2', 'CH2PdCl2(dppe)']) {
      const d = new Doc();
      d.bulk(() => { const a = d.addAtom(0, 0, 6), b = d.addAtom(30, 0, 6); d.updateAtom(b.id, { label }); d.addBond(a.id, b.id, 1); });
      const back = readMolfile(toMolfile(d, new Set(d.atoms.keys()), '', { files: true }).molblock);
      expect(back?.atoms.map((a) => a.sym), label).toEqual(['C', label]);
    }
  });
});

describe('RhCl(COD) in capitals read as a formula (from #928)', () => {
  it('is rhodium, chloride and cycloocta-1,5-diene, not a D for deuterium', () => {
    const s = readSpecies('RhCl(COD)', { fragments: true });
    expect(s?.kind).toBe('formula');
    expect(groupFormula(s!.graph, 0)).toBe('C8H12ClRh');
  });
});

describe('a stereo signature tells like centres apart by where they sit (from #928)', () => {
  /** 1,2,3,4,5,6-hexachlorocyclohexane with each Cl wedged (1) or hashed (−1), in ring order. */
  const hch = (faces: number[]): Doc => {
    const d = new Doc();
    d.bulk(() => {
      const ring = faces.map((_, i) => d.addAtom(30 * Math.cos((i * Math.PI) / 3), 30 * Math.sin((i * Math.PI) / 3)).id);
      ring.forEach((id, i) => d.addBond(id, ring[(i + 1) % 6], 1));
      faces.forEach((f, i) => {
        const cl = d.addAtom(60 * Math.cos((i * Math.PI) / 3), 60 * Math.sin((i * Math.PI) / 3), 17).id;
        d.addBond(ring[i], cl, 1, f > 0 ? 'wedge' : 'hashWedge');
      });
    });
    return d;
  };
  it('three up then three down is not the alternating isomer', () => {
    const a = hch([1, 1, 1, -1, -1, -1]), b = hch([1, -1, 1, -1, 1, -1]);
    expect(stereoSig(a, new Set(a.atoms.keys()))).not.toBe(stereoSig(b, new Set(b.atoms.keys())));
  });
  it('the same drawing turned round the ring keeps its signature', () => {
    const a = hch([1, 1, 1, -1, -1, -1]), b = hch([-1, 1, 1, 1, -1, -1]);
    expect(stereoSig(a, new Set(a.atoms.keys()))).toBe(stereoSig(b, new Set(b.atoms.keys())));
  });
});
