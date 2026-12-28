// @vitest-environment jsdom
//
// Review of the molfile and SMILES export fixes (outside review, batch A): reaction SMILES and
// SMILES lists with and/or stereo groups, crossed double bonds only from real files, ferrocene
// files other programs read, and H-first labels' isotopes.
//
// References:
// - CXSMILES: ChemAxon, "ChemAxon Extended SMILES and SMARTS - CXSMILES and CXSMARTS": the extras
//   follow the SMILES after a space, between bars; enhanced stereo is a:, &n: and on: with atom
//   indices counted from 0 in the order the atoms are written; in a reaction they are counted across
//   the whole reaction SMILES (reactants, then agents, then products). RDKit reads and writes
//   reaction CXSMILES the same way.
// - Daylight SMILES file format (.smi): one SMILES per line, then whitespace and the name; RDKit's
//   SmilesMolSupplier and ChemAxon read a CXSMILES there as the SMILES with its |…| block.
// - BIOVIA CTfile Formats (2020): V2000 bond stereo 3 is "cis or trans (either) double bond";
//   V3000 VAL= is the atom's valence; bond type 9 is a coordination bond.
// - DL-alanine, PubChem CID 602: CC(N)C(=O)O, six heavy atoms. Methanol CID 887: CO. Methyl
//   DL-alaninate: CC(N)C(=O)OC. Ferrocene, CID 7611: C10H10Fe. (E/Z)-but-2-ene, CID 7908: CC=CC.

import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { Doc } from '../src/model';
import { reactionGroupNames, reactionSmiles, isReactionSmiles, splitReactionSmiles } from '../src/chem/reaction-io';
import { enhancedGroupsFor } from '../src/model';
import { addMolfile, readMolfile } from '../src/io/chem-formats';
import { smilesMolblock } from '../src/chem/smiles-molfile';
import { respond } from '../src/worker/chem-respond';
import { splitSmilesList, readBatchFile } from '../src/io/batch-convert';
import { readDrawings, smilesLines, structures } from '../src/cli/ops';
import { readScene, sceneToDoc, writeMolFile, writeKetFile, keptMolfileDoc } from '../src/io/chem-formats';
import { molblockContents } from '../src/io/sheet-files';
import { speciesMolfiles, toMolfile } from '../src/chem/molfile';
import { bondHapto } from '../src/chem/hapto';
import { ACS_1996 } from '../src/style';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);

describe('a reaction SMILES with a racemic species', () => {
  it('has one |…| block at the end, indices counted across the reaction, a group for each species', () => {
    const s = reactionSmiles({ reactants: ['C[C@H](N)C(=O)O |&1:1|', 'CO'], agents: [], products: ['C[C@H](N)C(=O)OC |&1:1|'] });
    // (alanine's atoms 0-5, methanol's 6-7, the ester's from 8: its stereocentre is 9)
    expect(s).toBe('C[C@H](N)C(=O)O.CO>>C[C@H](N)C(=O)OC |&1:1,&2:9|');
    expect(isReactionSmiles(s)).toBe(true);
  });

  it('counts bracket atoms, two-letter elements and agents too', () => {
    const s = reactionSmiles({ reactants: ['ClC[C@H](Br)[NH3+] |o1:2|'], agents: ['[Na+].[Cl-] |a:0|'], products: ['[C@@H](F)(Cl)Br |&1:0|'] });
    expect(s).toBe('ClC[C@H](Br)[NH3+]>[Na+].[Cl-]>[C@@H](F)(Cl)Br |o1:2,a:5,&1:7|');
  });

  it('pastes back with each species\' and/or groups: the inverse of copying', () => {
    // (racemic alanine, its stereocentre in an AND group: ChemAxon Extended SMILES, "Enhanced stereo")
    const parts = { reactants: ['C[C@H](N)C(=O)O |&1:1|', 'CO'], agents: [], products: ['C[C@H](N)C(=O)OC |&1:1|'] };
    const leftOut: string[] = [];
    // (each group keeps the name it has in the reaction: the ester's is &2 there)
    expect(splitReactionSmiles(reactionSmiles(parts), leftOut)).toEqual({ ...parts, products: ['C[C@H](N)C(=O)OC |&2:1|'] });
    expect(leftOut).toEqual([]);
    const more = { reactants: ['ClC[C@H](Br)[NH3+] |o1:2|'], agents: ['[Na+] |a:0|', '[Cl-]'], products: ['[C@@H](F)(Cl)Br |&1:0|'] };
    expect(splitReactionSmiles(reactionSmiles(more))).toEqual(more);
    // the racemic reactant reads as racemic again (V3000 MDLV30/STERAC1, BIOVIA CTfile Formats 2020)
    const mb = smilesMolblock(RDKit, splitReactionSmiles(reactionSmiles(parts)).reactants[0])!;
    expect(mb).toMatch(/MDLV30\/STERAC1 ATOMS=\(1 2\)/);
    // two of another program's species in one group: both keep the group's one name, so the paste
    // numbers them as one group (outside review of #976)
    expect(splitReactionSmiles('C[C@H](N)C(=O)O.C[C@H](O)CC>> |&1:1,7,o2:9|').reactants).toEqual(['C[C@H](N)C(=O)O |&1:1|', 'C[C@H](O)CC |&1:1,o2:3|']);
  });

  it('pastes one group spanning two species as one group, and two groups as two (outside review of #976)', () => {
    // as Paste Reaction does: each species through the engine (which numbers its own groups from 1),
    // then its groups matched to the reaction's by atom
    const paste = (text: string) => {
      const p = splitReactionSmiles(text);
      const species = [...p.reactants, ...p.agents, ...p.products];
      const mols = species.map((x) => smilesMolblock(RDKit, x)!);
      const local = reactionGroupNames(species, mols.map((mb) => readMolfile(mb)!.atoms));
      const doc = new Doc();
      const shared = enhancedGroupsFor(doc, local.flatMap((m) => [...m.entries()].map(([k, n]) => ({ type: k.startsWith('and') ? 'and' as const : 'or' as const, group: n }))));
      let ids: number[][] = [];
      doc.edit('Paste Reaction', () => { ids = mols.map((mb, k) => addMolfile(doc, mb, 0, 0, { groups: (t, g) => shared(t, local[k].get(t + g) ?? g) })); });
      return ids.map((list) => list.map((id) => doc.atoms.get(id)!.enhStereo).filter((e) => e).map((e) => `${e!.type}${e!.group ?? ''}`));
    };
    // (alanine's stereocentre is its atom 1; the second species' is atom 7 of the reaction)
    expect(paste('C[C@H](N)C(=O)O.C[C@H](O)CC>> |&1:1,7|')).toEqual([['and1'], ['and1']]);
    // what Copy Reaction as SMILES writes for two racemic species of their own
    expect(paste('C[C@H](N)C(=O)O.CO>>C[C@H](N)C(=O)OC |&1:1,&2:9|')).toEqual([['and1'], [], ['and2']]);
    // an explicit [H] counts in the reaction's atom indices but the engine leaves it out of the
    // molfile: the groups still go to the stereocentres (outside review of #1078). In the first
    // species [H] is atom 0 and the stereocentre atom 1; the second species starts at atom 7 (and in the last two the other way round).
    expect(paste('[H][C@@](C)(N)C(=O)O.C[C@H](O)CC>> |&1:1,8|')).toEqual([['and1'], ['and1']]);
    expect(paste('[H][C@@](C)(N)C(=O)O.C[C@H](O)CC>> |&2:1,&1:8|')).toEqual([['and2'], ['and1']]);
    expect(paste('C[C@H](O)CC.[H][C@@](C)(N)C(=O)O>> |&1:1,&2:6|')).toEqual([['and1'], ['and2']]);
  });

  it('copies a group spanning two species as one group, and two groups as two (outside review of #1078)', () => {
    // as Copy Reaction as SMILES does: each species' engine molfile with the drawing's groups, its
    // SMILES from the engine (which numbers each one's groups from 1), then the reaction SMILES
    const copy = (text: string, viaClipboard = false, far = false) => {
      const p = splitReactionSmiles(text);
      const species = [...p.reactants, ...p.agents, ...p.products];
      const mols = species.map((x) => smilesMolblock(RDKit, x)!);
      const local = reactionGroupNames(species, mols.map((mb) => readMolfile(mb)!.atoms));
      const doc = new Doc();
      const shared = enhancedGroupsFor(doc, []);
      let ids: number[][] = [];
      doc.edit('Paste Reaction', () => { ids = mols.map((mb, k) => addMolfile(doc, mb, 0, 0, { groups: (t, g) => shared(t, local[k].get(t + g) ?? g) })); });
      // (far from the page's corner the engine writes fewer decimals of each coordinate: review of #1078)
      if (far) doc.edit('Move', () => doc.moveAtoms(ids.flat(), 20000, 18000));
      const engine = ids.map((list) => speciesMolfiles(doc, new Set(list), '', { smiles: true }).engine.molblock);
      const smiles = viaClipboard
        ? engine.map((mb) => (respond(RDKit, { type: 'molToSmiles', id: 1, molblock: mb, asDrawn: true }) as { smiles: string }).smiles)
        : (respond(RDKit, { type: 'analyze', id: 1, mols: engine.map((molblock) => ({ molblock, map: [] })) }) as { results: { smiles: string; smilesAsDrawn?: string }[] }).results.map((r) => r.smilesAsDrawn ?? r.smiles);
      return reactionSmiles({ reactants: smiles.slice(0, p.reactants.length), agents: [], products: smiles.slice(p.reactants.length) }, true);
    };
    // one group over both reactants: one field with both stereocentres
    for (const clip of [false, true]) {
      expect(copy('C[C@H](N)C(=O)O.C[C@H](O)CC>> |&1:1,7|', clip)).toMatch(/ \|&1:\d+,\d+\|$/);
      // two groups (and the &2 given to the second): two fields
      expect(copy('C[C@H](N)C(=O)O.C[C@H](O)CC>> |&2:1,&1:7|', clip)).toMatch(/ \|&1:\d+,&2:\d+\|$/);
      // far from the corner: still one group and two groups, never two groups made one
      expect(copy('C[C@H](N)C(=O)O.C[C@H](O)CC>> |&1:1,7|', clip, true)).toMatch(/ \|&1:\d+,\d+\|$/);
      expect(copy('C[C@H](N)C(=O)O.C[C@H](O)CC>> |&2:1,&1:7|', clip, true)).toMatch(/ \|&1:\d+,&2:\d+\|$/);
    }
  });

  it('names what it can\'t give back to a species, rather than dropping it unsaid', () => {
    const leftOut: string[] = [];
    const p = splitReactionSmiles('CC(=O)O.OC>[H+]>CC(=O)OC.O |f:0.1,&1:20|', leftOut);
    expect(p).toEqual({ reactants: ['CC(=O)O', 'OC'], agents: ['[H+]'], products: ['CC(=O)OC', 'O'] });
    expect(leftOut).toEqual(['fragment groups', 'stereo groups']);
  });

  it('is plain when no species has extras', () => {
    expect(reactionSmiles({ reactants: ['CCO'], agents: [], products: ['CC=O'] })).toBe('CCO>>CC=O');
  });
});

describe('a SMILES list with CXSMILES', () => {
  it('keeps the |…| block with the SMILES, not as the name', () => {
    expect(splitSmilesList('C[C@H](N)C(=O)O |&1:1|\tDL-alanine\nCCO ethanol\n')).toEqual([
      { smiles: 'C[C@H](N)C(=O)O |&1:1|', name: 'DL-alanine' }, { smiles: 'CCO', name: 'ethanol' }]);
    expect(splitSmilesList('C[C@H](N)C(=O)O |&1:1|')).toEqual([{ smiles: 'C[C@H](N)C(=O)O |&1:1|', name: '' }]);
  });

  it('with old Mac line ends, is read line by line by the command line too (coordinators #1546)', async () => {
    const { drawings, total } = await readDrawings('x.smi', new TextEncoder().encode('CCO first\r# note\rCCC second\r'));
    expect([drawings.map((d) => d.name), total]).toEqual([['first', 'second'], 2]);
  });

  it('written by the command line, reads back with the and group and the name', async () => {
    const text = 'C[C@H](N)C(=O)O |&1:1|\tDL-alanine\n';
    const { drawings } = await readDrawings('x.smi', new TextEncoder().encode(text));
    expect(drawings.map((d) => d.name)).toEqual(['DL-alanine']);
    expect([...drawings[0].doc.atoms.values()].some((a) => a.enhStereo?.type === 'and')).toBe(true);
    const written = String((await smilesLines(drawings)).data);
    expect(written).toMatch(/^\S+ \|&1:\d+\|\tDL-alanine\n$/);
    const again = await readDrawings('y.smi', new TextEncoder().encode(written));
    expect((await structures(again.drawings[0].doc))[0].smiles).toBe((await structures(drawings[0].doc))[0].smiles);
  });
});

describe('a double bond the engine marks "either"', () => {
  /** The engine's molfile for CC=CC: RDKit writes stereo 3 on a double bond the SMILES leaves open. */
  const butene = () => { const m = RDKit.get_mol('CC=CC'); try { return m.get_molblock(); } finally { m.delete(); } };

  it('is drawn crossed from a SMILES list, and plain from a molfile that is neither a file nor a SMILES', async () => {
    expect(butene()).toMatch(/^ {2}\d {2}\d {2}2 {2}3$/m);
    const deps = { style: ACS_1996, smilesToMol: async () => butene(), molToSmiles: async () => 'CC=CC' };
    const { items } = await readBatchFile('x.smi', new TextEncoder().encode('CC=CC butene\n'), deps);
    expect([...items[0].doc.bonds.values()].find((b) => b.order === 2)?.display).toBe('wavy');
    const d = sceneToDoc(readScene('mol', butene())!, ACS_1996).doc;
    expect([...d.bonds.values()].find((b) => b.order === 2)?.display).toBe('solid');
  });

  it('is drawn crossed from a real file: a molfile opened, an SD record in the Spreadsheet', async () => {
    const deps = { style: ACS_1996, smilesToMol: async () => null, molToSmiles: async () => null };
    const { items } = await readBatchFile('x.mol', new TextEncoder().encode(butene()), deps);
    expect([...items[0].doc.bonds.values()].find((b) => b.order === 2)?.display).toBe('wavy');
    const c = molblockContents(butene(), ACS_1996, { fromFile: true })!;
    expect(c.bonds.find((b) => b.order === 2)?.display).toBe('wavy');
  });
});

describe('a molfile kept in an SI project', () => {
  /** The engine's molfile for CC=CC: RDKit writes stereo 3 on a double bond the SMILES leaves open. */
  const butene = () => { const m = RDKit.get_mol('CC=CC'); try { return m.get_molblock(); } finally { m.delete(); } };
  const shown = (mol: string) => [...keptMolfileDoc(mol, ACS_1996)!.bonds.values()].find((b) => b.order === 2)?.display;

  it('draws a double bond the engine left open plain (a structure from a name or SMILES)', () => {
    expect(butene().split('\n')[1]).toMatch(/RDKit/);
    expect(shown(butene())).toBe('solid');
  });

  it('draws a crossed double bond the person drew, or one from another program\'s file, crossed', () => {
    // (drawn here: saved with stereo 3, BIOVIA CTfile Formats 2020, V2000 bond block "either")
    const doc = new Doc();
    doc.edit('a', () => {
      const ids = [0, 1, 2, 3].map((i) => doc.addAtom(i * 20, i % 2 ? 10 : 0).id);
      doc.addBond(ids[0], ids[1], 1); doc.addBond(ids[1], ids[2], 2, 'wavy'); doc.addBond(ids[2], ids[3], 1);
    });
    const mine = writeMolFile(doc).text;
    expect(mine).toMatch(/^ {2}\d {2}\d {2}2 {2}3$/m);
    expect(shown(mine)).toBe('wavy');
    // another program's file (its own program line), copied into the project
    const theirs = butene().replace(/^(.*\n).*RDKit.*$/m, '$1  Example 2D');
    expect(shown(theirs)).toBe('wavy');
  });
});

/** Ferrocene: two cyclopentadienyl rings (drawn with circles) bonded η⁵ to one iron. */
function ferrocene(): Doc {
  const doc = new Doc();
  const L = doc.style.bondLength;
  doc.edit('a', () => {
    const fe = doc.addAtom(0, 0, 26).id;
    for (const dy of [-30, 30]) {
      const ring: number[] = [];
      for (let i = 0; i < 5; i++) {
        const t = (-90 + i * 72) * Math.PI / 180;
        ring.push(doc.addAtom(Math.cos(t) * L * 0.85, Math.sin(t) * L * 0.85 * 0.4 + dy).id);
      }
      for (let i = 0; i < 5; i++) doc.addBond(ring[i], ring[(i + 1) % 5], 1.5, 'solid', { circle: true });
      bondHapto(doc, fe, ring);
    }
  });
  return doc;
}

describe('a ferrocene file drawn with circles', () => {
  it('is read by RDKit itself, as Fe(C5H5)2, neutral', () => {
    const text = writeMolFile(ferrocene()).text;
    expect(text).not.toMatch(/CHG=/);
    // (each ring written Kekulé, its one carbon without a double bond with valence 3)
    expect(text.match(/^M {2}V30 \d+ C .* VAL=3$/gm)).toHaveLength(2);
    const m = RDKit.get_mol(text);
    expect(m && m.is_valid()).toBe(true);
    const atoms = JSON.parse(m.get_json()).molecules[0].atoms as { z?: number; impHs?: number }[];
    m.delete();
    // 10 C with 10 H, Fe, and the two "*" atoms of the hapto bonds
    expect(atoms.filter((a) => (a.z ?? 6) === 6).length).toBe(10);
    expect(atoms.reduce((t, a) => t + (a.impHs ?? 0), 0)).toBe(10);
  });

  it('opens again with circles and no labels', () => {
    const doc = ferrocene();
    const back = sceneToDoc(readScene('mol', writeMolFile(doc).text)!, doc.style, null, { fromFile: true }).doc;
    expect([...back.atoms.values()].filter((a) => a.charge || a.label)).toEqual([]);
    const ringBonds = [...back.bonds.values()].filter((b) => back.atoms.get(b.a1)!.z === 6 && back.atoms.get(b.a2)!.z === 6);
    expect(ringBonds).toHaveLength(10);
    expect(ringBonds.every((b) => b.order === 1.5 && b.circle)).toBe(true);
  });

  it('reads a file without changing the molecule it was given', () => {
    const doc = ferrocene();
    const scene = readScene('mol', writeMolFile(doc).text)!;
    const was = JSON.stringify(scene);
    sceneToDoc(scene, doc.style, null, { fromFile: true });
    expect(JSON.stringify(scene)).toBe(was);
    // (so drawing it twice gives the same: circles both times)
    const again = sceneToDoc(scene, doc.style, null, { fromFile: true }).doc;
    expect([...again.bonds.values()].filter((b) => b.circle)).toHaveLength(10);
  });

  it('keeps a Kekulé ring Kekulé unless it is the pattern written here (valence 3 on the carbon with no double bond)', () => {
    // the valence moved to a carbon with a double bond: not the C5H5 written for a circle
    let text = writeMolFile(ferrocene()).text.replace(/ VAL=3$/gm, '');
    const dbl = /^M {2}V30 \d+ 2 (\d+) \d+/m.exec(text)!;
    text = text.split('\n').map((l) => (l.startsWith(`M  V30 ${dbl[1]} C `) ? `${l} VAL=4` : l)).join('\n');
    const back = sceneToDoc(readScene('mol', text)!, ACS_1996, null, { fromFile: true }).doc;
    expect([...back.bonds.values()].filter((b) => b.circle)).toEqual([]);
    expect([...back.bonds.values()].some((b) => b.order === 2)).toBe(true);
  });

  it('written to KET leaves out the hapto bonds and keeps the rings as the engine has them, charged', () => {
    const w = writeKetFile(ferrocene());
    expect(w.notes?.join(' ')).toMatch(/hapto/);
    const j = JSON.parse(w.text);
    const charges = Object.values(j).flatMap((n) => ((n as { atoms?: { charge?: number }[] }).atoms ?? []).map((a) => a.charge ?? 0));
    expect(charges.filter((c) => c === -1)).toHaveLength(2);
    expect(charges.filter((c) => c === 2)).toHaveLength(1);
  });
});

describe('an H-first label', () => {
  it('puts no deuterium mass on the label\'s N (HN with isotope 2 is not [2NH])', () => {
    const doc = new Doc();
    doc.edit('a', () => {
      const a = doc.addAtom(0, 0).id, n = doc.addAtom(12, 7, 1, { label: 'HN', isotope: 2 }).id, c = doc.addAtom(24, 0).id;
      doc.addBond(a, n); doc.addBond(n, c);
    });
    expect(toMolfile(doc, doc.atoms.keys()).molblock).not.toMatch(/^M {2}ISO/m);
  });
});
