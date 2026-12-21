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
import { descriptorSig, descriptorSigNow, stereoSig } from '../src/editor/attached';
import { POINTS } from '../src/editor/arrange';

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
    // (each label bonded to a methyl, whose three H are counted too; ammonia NH3 and carbon
    // monoxide CO, PubChem CIDs 222 and 281; the (CH2)n chains as in ethyl butanoate C6H12O2,
    // CID 7762, and ethylbenzene C8H10, CID 7500, less the H the metal takes)
    const RD = await createRequire(import.meta.url)('@rdkit/rdkit')();
    const want: [string, number][] = [['PtCl2(en)', 8], ['PdCl2(PPh3)2', 30], ['PdCl2(dppe)', 24], ['Ni(COD)2', 24],
      ['PtCl(NH3)2', 6], ['Fe(CO)4', 0], ['Zn(CH2)3CO2Et', 11], ['Mg(CH2)2Ph', 9]];
    for (const [label, h] of want) {
      for (const files of [false, true]) {
        const d = new Doc();
        d.bulk(() => { const me = d.addAtom(0, 0, 6), x = d.addAtom(30, 0, 6); d.updateAtom(x.id, { label }); d.addBond(me.id, x.id, 1); });
        const m = RD.get_mol(toMolfile(d, new Set(d.atoms.keys()), '', { files }).molblock);
        const why = `${label}${files ? ' in a file' : ''}`;
        expect(m, why).toBeTruthy();
        try {
          // (an H atom line: V2000 has its symbol in columns 32-34, V3000 after the atom's number)
          const all = m.add_hs();
          expect((all.match(/^.{31}H /gm) ?? []).length + (all.match(/^M {2}V30 \d+ H /gm) ?? []).length, why).toBe(h + 3);
        } finally { m.delete(); }
      }
    }
  }, 30000);
  it('reads such a label back from a file as the label (round trip)', () => {
    for (const label of ['PtCl2(en)', 'PdCl2(PPh3)2', 'CH2PdCl2(dppe)', 'Fe(CO)4', 'PtCl(NH3)2', 'Zn(CH2)3CO2Et']) {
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
  /** A 1,2,…,n-polychlorocycloalkane with each Cl wedged (1) or hashed (−1), in ring order (0: a CH2, no Cl); `turned`: drawn as on the back of the page. */
  const ring = (faces: number[], turned = false): Doc => {
    const d = new Doc(), n = faces.length, sx = turned ? -1 : 1;
    d.bulk(() => {
      const at = faces.map((_, i) => d.addAtom(sx * 30 * Math.cos((i * 2 * Math.PI) / n), 30 * Math.sin((i * 2 * Math.PI) / n)).id);
      at.forEach((id, i) => d.addBond(id, at[(i + 1) % n], 1));
      faces.forEach((f, i) => {
        if (!f) return;
        const cl = d.addAtom(sx * 60 * Math.cos((i * 2 * Math.PI) / n), 60 * Math.sin((i * 2 * Math.PI) / n), 17).id;
        d.addBond(at[i], cl, 1, f > 0 ? 'wedge' : 'hashWedge');
      });
    });
    return d;
  };
  const sig = (d: Doc) => stereoSig(d, new Set(d.atoms.keys()));
  it('distinguishes clustered and alternating marks beyond sixteen bonds, #1425', () => {
    // Drawing fixtures for the signature. The marks are separated by seventeen edges.
    const sparse = (f: number[]) => ring(Array.from({ length: 68 }, (_, i) => i % 17 ? 0 : f[i / 17]));
    expect(sig(sparse([1, 1, -1, -1]))).not.toBe(sig(sparse([1, -1, 1, -1])));
  });
  it('three up then three down is not the alternating isomer', () => {
    expect(sig(ring([1, 1, 1, -1, -1, -1]))).not.toBe(sig(ring([1, -1, 1, -1, 1, -1])));
  });
  it('the same drawing turned round the ring keeps its signature', () => {
    expect(sig(ring([1, 1, 1, -1, -1, -1]))).toBe(sig(ring([-1, 1, 1, 1, -1, -1])));
  });
  it('the α isomer is not its mirror image, and the page turned over with every wedge flipped is the same', () => {
    // α-1,2,3,4,5,6-hexachlorocyclohexane, the chiral one (PubChem CID 727): two up, one down,
    // one up, two down round the ring
    const alpha = [1, 1, -1, 1, -1, -1];
    expect(sig(ring(alpha))).not.toBe(sig(ring(alpha.map((f) => -f))));
    expect(sig(ring(alpha))).toBe(sig(ring(alpha.map((f) => -f), true)));
  });
  it('no two stereoisomers of a polychlorocycloalkane share a signature, rings of 4 to 8', async () => {
    // the isomers told apart by the chemistry engine (RDKit), each drawing as written
    const RD = await createRequire(import.meta.url)('@rdkit/rdkit')();
    for (let n = 4; n <= 8; n++) {
      const isomerOf = new Map<string, string>();
      for (let m = 0; m < 1 << n; m++) for (const turned of [false, true]) {
        const d = ring(Array.from({ length: n }, (_, i) => ((m >> i) & 1 ? 1 : -1)), turned);
        const mol = RD.get_mol(toMolfile(d, new Set(d.atoms.keys())).molblock);
        const smiles = mol.get_smiles();
        mol.delete();
        const s = sig(d);
        expect(isomerOf.get(s) ?? smiles, `ring of ${n}`).toBe(smiles);
        isomerOf.set(s, smiles);
      }
    }
  }, 60000);
  it('tells apart like centres three bonds apart: 1,4,7,10-tetrachlorocyclododecane (review of PR #1083)', async () => {
    // every wedge pattern of the four centres, each drawing as written and turned over, against
    // the isomers RDKit tells apart
    const RD = await createRequire(import.meta.url)('@rdkit/rdkit')();
    const isomerOf = new Map<string, string>();
    for (let m = 0; m < 16; m++) for (const turned of [false, true]) {
      const faces = Array.from({ length: 12 }, (_, i) => (i % 3 ? 0 : (m >> (i / 3)) & 1 ? 1 : -1));
      const d = ring(faces, turned);
      const mol = RD.get_mol(toMolfile(d, new Set(d.atoms.keys())).molblock);
      const smiles = mol.get_smiles();
      mol.delete();
      const s = sig(d);
      expect(isomerOf.get(s) ?? smiles, faces.join(',')).toBe(smiles);
      isomerOf.set(s, smiles);
    }
  }, 30000);
  it('tells apart like centres ten bonds apart: 1,2,11,12-tetrachlorocycloicosane (review)', async () => {
    const RD = await createRequire(import.meta.url)('@rdkit/rdkit')();
    const faces = (f: number[]) => Array.from({ length: 20 }, (_, i) => (i === 0 ? f[0] : i === 1 ? f[1] : i === 10 ? f[2] : i === 11 ? f[3] : 0));
    const a = ring(faces([1, 1, 1, 1])), b = ring(faces([1, 1, -1, -1]));
    const smi = (d: Doc) => { const m = RD.get_mol(toMolfile(d, new Set(d.atoms.keys())).molblock); try { return m.get_smiles(); } finally { m.delete(); } };
    expect(smi(a)).not.toBe(smi(b));
    expect(sig(a)).not.toBe(sig(b));
  });
  it('tells apart two kinds of like centres: 1,2,3,6,7,8-hexachlorocyclodecane (review)', async () => {
    // (two drawings of different isomers, as RDKit tells them apart, that once shared a signature)
    const RD = await createRequire(import.meta.url)('@rdkit/rdkit')();
    const a = ring([-1, -1, -1, 0, 0, 1, 1, -1, 0, 0]), b = ring([-1, -1, 0, 0, -1, 1, -1, 0, 0, 1]);
    const smi = (d: Doc) => { const m = RD.get_mol(toMolfile(d, new Set(d.atoms.keys())).molblock); try { return m.get_smiles(); } finally { m.delete(); } };
    expect(smi(a)).not.toBe(smi(b));
    expect(sig(a)).not.toBe(sig(b));
  });
  it('stays quick on a long chain with a wedge on every other carbon (review)', () => {
    const d = new Doc();
    d.bulk(() => {
      let prev = -1;
      for (let i = 0; i < 1500; i++) {
        const c = d.addAtom(i * 26, i % 2 ? 15 : 0).id;
        if (prev >= 0) d.addBond(prev, c, 1);
        if (i % 2 === 0) d.addBond(c, d.addAtom(i * 26, -30, 17).id, 1, i % 4 ? 'wedge' : 'hashWedge');
        prev = c;
      }
    });
    const t = performance.now();
    sig(d);
    expect(performance.now() - t).toBeLessThan(2000);
  });
  it('takes up a name saved before like centres were told apart, while the drawing is as it was', () => {
    const d = ring([1, 1, 1, -1, -1, -1]);
    const ids = new Set(d.atoms.keys());
    const a = { role: 'descriptors' as const, atoms: [...ids], side: 'below' as const, gap: 4, shift: 0, show: ['name' as const], sig: descriptorSig(d, ids, POINTS, [], true, false, 'v2') };
    expect(descriptorSigNow(d, a, ids, POINTS, []).current).toBe(true);
    expect(a.sig).toBe(descriptorSig(d, ids, POINTS, [], true));
  });
});

// The outside review of PR #1083. Phosphine PH3 (PubChem CID 24404) is a whole molecule, as
// ammonia is; an acyl group's carbon, CH3C(O)–Mn(CO)5 (acetylpentacarbonylmanganese), is bonded to
// the metal and to the structure, so it is not carbon monoxide.
describe('neutral ligands on a metal label: the outside review of #1083', () => {
  it('a lone metal label with neutral ligands is saved with its coordination bonds and read back as the label', async () => {
    const RD = await createRequire(import.meta.url)('@rdkit/rdkit')();
    // (H counts: none for Fe(CO)5, 12 for RhCl(COD) as 1,5-cyclooctadiene C8H12, 30 for two PPh3)
    for (const [label, h] of [['Fe(CO)5', 0], ['RhCl(COD)', 12], ['PdCl2(PPh3)2', 30]] as const) {
      const d = new Doc();
      d.bulk(() => { const a = d.addAtom(0, 0, 6); d.updateAtom(a.id, { label }); });
      const block = toMolfile(d, new Set(d.atoms.keys()), '', { files: true }).molblock;
      expect((block.match(/^M {2}V30 \d+ 9 /gm) ?? []).length, label).toBeGreaterThan(0);
      const m = RD.get_mol(block);
      expect(m, label).toBeTruthy();
      try { expect((m.add_hs().match(/^M {2}V30 \d+ H /gm) ?? []).length + (m.add_hs().match(/^.{31}H /gm) ?? []).length, label).toBe(h); } finally { m.delete(); }
      expect(readMolfile(block)?.atoms.map((a) => a.sym), label).toEqual([label]);
    }
  }, 30000);
  it('an acyl label, C(O)Mn(CO)5 on a methyl, keeps its C=O and its carbon bonded to the metal', async () => {
    const RD = await createRequire(import.meta.url)('@rdkit/rdkit')();
    const acyl = RD.get_qmol('[CH3][C+0](=O)[Mn]');
    try {
      for (const files of [false, true]) {
        const d = new Doc();
        d.bulk(() => { const me = d.addAtom(0, 0, 6), x = d.addAtom(30, 0, 6); d.updateAtom(x.id, { label: 'C(O)Mn(CO)5' }); d.addBond(me.id, x.id, 1); });
        const m = RD.get_mol(toMolfile(d, new Set(d.atoms.keys()), '', { files }).molblock);
        expect(m, `files ${files}`).toBeTruthy();
        try { expect(m.get_substruct_match(acyl), `files ${files}`).not.toBe('{}'); } finally { m.delete(); }
      }
    } finally { acyl.delete(); }
  }, 30000);
  it('a file whose coordination bond leaves another atom than the label\'s donor is not read as the label', () => {
    const d = new Doc();
    d.bulk(() => { const a = d.addAtom(0, 0, 6), b = d.addAtom(30, 0, 6); d.updateAtom(b.id, { label: 'PdCl2(PPh3)2' }); d.addBond(a.id, b.id, 1); });
    const block = toMolfile(d, new Set(d.atoms.keys()), '', { files: true }).molblock;
    const sym = new Map([...block.matchAll(/^M {2}V30 (\d+) ([A-Z][a-z]?) /gm)].map((x) => [x[1], x[2]]));
    const bonds = [...block.matchAll(/^M {2}V30 \d+ (\d+) (\d+) (\d+)/gm)].map((x) => ({ line: x[0], t: x[1], a: x[2], b: x[3] }));
    const coord = bonds.find((x) => x.t === '9')!;
    const donor = sym.get(coord.a) === 'P' ? coord.a : coord.b;
    // (one of the P's phenyl carbons, which gives the bond instead)
    const ring = bonds.find((x) => x.t === '1' && (x.a === donor || x.b === donor) && sym.get(x.a === donor ? x.b : x.a) === 'C')!;
    const carbon = ring.a === donor ? ring.b : ring.a;
    const parts = coord.line.split(' ');
    parts[parts.length - (coord.a === donor ? 2 : 1)] = carbon;
    const moved = block.replace(coord.line, parts.join(' '));
    expect(moved).not.toBe(block);
    const back = readMolfile(moved);
    expect(back).toBeTruthy();
    expect(back!.atoms.some((a) => a.sym === 'P')).toBe(true);
    // (nor one written from the metal to its donor, the wrong way round for a coordination bond)
    const turned = coord.line.split(' ');
    [turned[turned.length - 2], turned[turned.length - 1]] = [turned[turned.length - 1], turned[turned.length - 2]];
    const back2 = readMolfile(block.replace(coord.line, turned.join(' ')));
    expect(back2).toBeTruthy();
    expect(back2!.atoms.some((a) => a.sym === 'P')).toBe(true);
    // (the file as written still reads as the label)
    expect(readMolfile(block)?.atoms.map((a) => a.sym)).toEqual(['C', 'PdCl2(PPh3)2']);
  });
  it('a methyl written with its hydrogens on a metal is not a lone-pair donor (review)', () => {
    // (CH3PtCl on a drawn carbon, as the review wrote it: the C–Pt bond is covalent, not a lone pair)
    const d = new Doc();
    d.bulk(() => { const me = d.addAtom(0, 0, 6), x = d.addAtom(30, 0, 6); d.updateAtom(x.id, { label: 'CH3PtCl' }); d.addBond(me.id, x.id, 1); });
    const block = toMolfile(d, new Set(d.atoms.keys()), '').molblock;
    // (the engine's molfile keeps a bond from the label's carbon, atom 2, to the Pt)
    const syms = [...block.matchAll(/^\s+-?[\d.]+\s+-?[\d.]+\s+-?[\d.]+ ([A-Z][a-z]?) /gm)].map((x) => x[1]);
    const pt = syms.indexOf('Pt') + 1;
    expect(pt).toBeGreaterThan(0);
    expect(block.split('\n').some((l) => /^\s*\d+\s+\d+\s+1\s/.test(l) && l.trim().split(/\s+/).slice(0, 2).map(Number).includes(pt) && l.trim().split(/\s+/).slice(0, 2).map(Number).includes(2))).toBe(true);
  });
  it('a CO-first label joined only by a dative bond reads back as the label (review)', () => {
    const d = new Doc();
    d.bulk(() => { const n = d.addAtom(0, 0, 7), x = d.addAtom(30, 0, 6); d.updateAtom(x.id, { label: 'COMn(CO)5' }); d.addBond(n.id, x.id, 1, 'dative'); });
    expect(readMolfile(toMolfile(d, new Set(d.atoms.keys()), '', { files: true }).molblock)?.atoms.map((a) => a.sym)).toEqual(['N', 'COMn(CO)5']);
  });
  it('a text box naming a metal with neutral ligands is saved with its coordination bonds', () => {
    const sp = readSpecies('Fe(CO)5', { fragments: true })!;
    const block = toMolfile(new Doc(), [], '', { species: [{ graph: sp.graph, x: 0, y: 0, text: sp.body }], files: true, v3000: true }).molblock;
    expect((block.match(/^M {2}V30 \d+ 9 /gm) ?? []).length).toBe(5);
  });
  it('PH3 on a metal gives it a lone pair, as NH3 does: no covalent bond to the engine, a coordination bond in a file', async () => {
    const RD = await createRequire(import.meta.url)('@rdkit/rdkit')();
    for (const [label, sym] of [['PtCl(PH3)2', 'P'], ['PtCl(NH3)2', 'N']] as const) {
      expect(labelTip(label, [1])?.formula, label).toBe(sym === 'P' ? 'ClH6P2Pt' : 'ClH6N2Pt');
      const d = new Doc();
      d.bulk(() => { const me = d.addAtom(0, 0, 6), x = d.addAtom(30, 0, 6); d.updateAtom(x.id, { label }); d.addBond(me.id, x.id, 1); });
      const engine = toMolfile(d, new Set(d.atoms.keys()), '').molblock;
      const m = RD.get_mol(engine);
      expect(m, label).toBeTruthy();
      // (each P or N with its three hydrogens and nothing else)
      const q = RD.get_qmol(`[${sym}H3;X3]`);
      try { expect(JSON.parse(m.get_substruct_matches(q)).length, label).toBe(2); } finally { q.delete(); m.delete(); }
      const file = toMolfile(d, new Set(d.atoms.keys()), '', { files: true }).molblock;
      expect((file.match(/^M {2}V30 \d+ 9 /gm) ?? []).length, `${label} in a file`).toBe(2);
    }
  }, 30000);
});

describe('chelating ligands and the label tooltip\'s picture: the outside review of #1083', () => {
  it('a chelating ligand gets a coordination bond from each donor atom in a file, and reads back as the label', async () => {
    const RD = await createRequire(import.meta.url)('@rdkit/rdkit')();
    // (ethylenediamine C2H8N2 and dppe C26H24P2, PubChem, keep all their hydrogens: 8 and 24, plus the methyl's 3)
    // (Xantphos C39H32OP2, PubChem CID 636044; 4,4′-di-tert-butyl-2,2′-bipyridine C18H24N2, CID 2734659)
    for (const [label, coord, h] of [['PtCl2(en)', 2, 8], ['PdCl2(dppe)', 2, 24], ['Pt(en)2', 4, 16], ['PdCl2(Xantphos)', 2, 32], ['PdCl2(dtbbpy)', 2, 24]] as const) {
      const d = new Doc();
      d.bulk(() => { const me = d.addAtom(0, 0, 6), x = d.addAtom(30, 0, 6); d.updateAtom(x.id, { label }); d.addBond(me.id, x.id, 1); });
      const block = toMolfile(d, new Set(d.atoms.keys()), '', { files: true }).molblock;
      expect((block.match(/^M {2}V30 \d+ 9 /gm) ?? []).length, label).toBe(coord);
      const m = RD.get_mol(block);
      expect(m, label).toBeTruthy();
      try { expect((m.add_hs().match(/^M {2}V30 \d+ H /gm) ?? []).length, label).toBe(h + 3); } finally { m.delete(); }
      expect(readMolfile(block)?.atoms.map((a) => a.sym), label).toEqual(['C', label]);
    }
  }, 30000);
  it('a file written with one coordination bond per chelate, as before, still reads back as the label', () => {
    const d = new Doc();
    d.bulk(() => { const me = d.addAtom(0, 0, 6), x = d.addAtom(30, 0, 6); d.updateAtom(x.id, { label: 'PtCl2(en)' }); d.addBond(me.id, x.id, 1); });
    const block = toMolfile(d, new Set(d.atoms.keys()), '', { files: true }).molblock;
    const lines = block.split('\n');
    const last = lines.map((l, i) => (/^M {2}V30 \d+ 9 /.test(l) ? i : -1)).filter((i) => i >= 0).pop()!;
    lines.splice(last, 1);
    // (one bond fewer in the counts line, and the bonds numbered on)
    const counts = lines.findIndex((l) => l.startsWith('M  V30 COUNTS'));
    lines[counts] = lines[counts].replace(/^(M {2}V30 COUNTS \d+ )(\d+)/, (_, a, n) => `${a}${+n - 1}`);
    expect(readMolfile(lines.join('\n'))?.atoms.map((a) => a.sym)).toEqual(['C', 'PtCl2(en)']);
  });
  it('the tooltip\'s picture has the same hydrogens as its formula', async () => {
    const RD = await createRequire(import.meta.url)('@rdkit/rdkit')();
    // (Fe(CO)5: no H, C5FeO5; PtCl2(en): the en's 8; PtCl2(PH3)2: the 6 of two phosphines)
    for (const [label, h] of [['Fe(CO)5', 0], ['PtCl2(en)', 8], ['PtCl2(PH3)2', 6]] as const) {
      const tip = labelTip(label, [1])!;
      const m = RD.get_mol(tip.smiles);
      expect(m, `${label}: ${tip.smiles}`).toBeTruthy();
      try {
        // (an H atom line: V2000 has its symbol in columns 32-34, V3000 after the atom's number)
        const all = m.add_hs();
        expect((all.match(/^.{31}H /gm) ?? []).length + (all.match(/^M {2}V30 \d+ H /gm) ?? []).length, `${label}: ${tip.smiles}`).toBe(h);
        // (and the ligand stays joined to the metal: one piece with the * where the group joins)
        expect(m.get_smiles(), `${label}: ${tip.smiles}`).not.toContain('.');
      } finally { m.delete(); }
    }
  }, 30000);
});

describe('the SMILES guard reads a dative bond as a bond (review of PR #1083)', () => {
  it('N->[Pt] is one piece, and a ring closed by one is a ring', async () => {
    const { smilesGraph } = await import('../src/chem/engine-guard');
    expect(smilesGraph('*N->[Pt]Cl').edges.length).toBe(3);
    expect(smilesGraph('N1CCN->[Pt]<-1').edges.length).toBe(5);
  });
});

describe('NiPr2 and PtBu2 after a bracketed chain (review of PR #1083)', () => {
  it('(CH2)2NiPr2 is a diisopropylamino group and (CH2)3PtBu2 a di-tert-butylphosphino group, while (PPh3)2NiPr2 stays nickel', async () => {
    const { labelGraph } = await import('../src/chem/labels');
    for (const l of ['(CH2)2NiPr2', '(CH2)3PtBu2']) expect(labelGraph(l, 1)?.atoms.some((a) => a.z === 28 || a.z === 78 || a.z === 59), l).toBe(false);
    expect(labelGraph('(PPh3)2NiPr2', 0)?.atoms.some((a) => a.z === 28)).toBe(true);
  });
});
