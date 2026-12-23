// @vitest-environment jsdom
//
// Decision (#1755, 2026-12-23): "Mark it as a polymer". A polymer (brackets labeled n) is kept with its repeat unit
// and marked as a polymer with n unknown, in the Compound Library and for the Assistant; a search for butane doesn't
// find CH3–[CH2CH2]n–CH3.
import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import * as assistant from '../../src/chem/assistant-smiles';
import { substructureMatches } from '../../src/chem/props';
import * as index from '../../src/library/file-index';
import { compoundText, emptyLibrary, parseLibrary } from '../../src/library/library';
import * as structures from '../../src/library/structures';
import { addMolfile } from '../../src/io/chem-formats';
import { bracketsAround } from '../../src/objects';
import { addChiralFlag } from '../../src/chem/chiral-flag';
import { Doc } from '../../src/model';
import type { PolymerSmiles } from '../../src/chem/polymer-smiles';
import * as window_ from '../../src/ui/compound-library';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);
/** The engine's SMILES, as chem-respond.ts writes it (null for one it can't read). */
const toSmiles = async (mb: string): Promise<string | null> => {
  const m = RDKit.get_mol(mb);
  if (!m) return null;
  try { return /MDLV30\/STE/.test(mb) ? m.get_cxsmiles(JSON.stringify({ CX_ENHANCEDSTEREO: true })) : m.get_smiles(); } finally { m.delete(); }
};
/** A zigzag chain of these labels (null: carbon), with brackets round atoms `from` to `to`. */
function chain(labels: (string | null)[], brackets: [from: number, to: number, label: string][], x0 = 300): Doc {
  const doc = new Doc();
  doc.edit('d', () => {
    const a = labels.map((label, i) => doc.addAtom(x0 + i * 12.47, i % 2 ? 92.8 : 100, 6, label ? { label } : {}));
    for (let i = 1; i < a.length; i++) doc.addBond(a[i - 1].id, a[i].id, 1);
    for (const [from, to, label] of brackets) {
      const [l, r] = bracketsAround({ x1: x0 + from * 12.47 - 6.2, y1: 84, x2: x0 + to * 12.47 + 6.2, y2: 108 }, 'square');
      doc.addShape(l);
      doc.addShape({ ...r, repeat: label });
    }
  });
  return doc;
}
const PE: [(string | null)[], [number, number, string][]] = [[null, null, null, null], [[1, 2, 'n']]];

/** The polymer writer (found by name, so this file also runs on code from before it was there, and fails there for what that code does). */
const written = import.meta.glob<typeof import('../../src/chem/polymer-smiles')>('../../src/chem/polymer-smiles.ts');
const polymerSmiles = async (form: Parameters<typeof import('../../src/chem/polymer-smiles').polymerSmiles>[0], engine: (mol: string) => Promise<string | null>): Promise<PolymerSmiles | null> => (await Object.values(written)[0]!()).polymerSmiles(form, engine);

/** What the library and the file index make of a drawing's one structure. */
async function polymerOf(doc: Doc) {
  const [f] = structures.foundIn(doc, { kind: 'drawing' });
  return f.polymer ? polymerSmiles(f.polymer, toSmiles) : null;
}

describe('decision: a polymer in the Compound Library and in files', () => {
  it('is written with its repeat unit marked, the same whichever way round it is drawn', async () => {
    // (CXSMILES "Sg:n:<atoms>:<label>:ht", a structural repeat unit: ChemAxon Extended SMILES. Expected values:
    // no source needed: each is the drawing written out by hand)
    expect(await polymerOf(chain(...PE))).toEqual({ smiles: 'CCCC |Sg:n:1,2:n:ht|', unit: '*CC*', parts: '*CC*.*C.*C' });
    const peg = await polymerOf(chain([null, null, null, 'O', null], [[1, 3, 'n']]));
    expect(peg).toMatchObject({ smiles: 'CCCOC |Sg:n:1,2,3:n:ht|', unit: '*CCO*' });
    expect(await polymerOf(chain([null, 'O', null, null, null], [[1, 3, 'n']]))).toEqual(peg);
    // (the same molecule with other brackets is another polymer)
    expect((await polymerOf(chain([null, null, null, 'O', null], [[2, 3, 'n']])))?.smiles).not.toBe(peg!.smiles);
    // (a count is no polymer, nor is a structure with no brackets; a counted group inside a polymer's is drawn out: O and 7 C)
    expect(await polymerOf(chain([null, null, null, null], [[1, 2, '3']]))).toBeNull();
    expect(await polymerOf(chain([null, null, null, null], []))).toBeNull();
    // (no source needed: the unit written out by hand)
    expect((await polymerOf(chain([null, 'O', null, null, null, null], [[1, 4, 'n'], [2, 3, '3']])))?.unit).toBe('*CCCCCCCO*');
  });

  it('has every atom of an abbreviation in the brackets marked, not only its first', async () => {
    // (no source needed: polystyrene's unit, eight carbons, and a CF2 unit, written out by hand)
    const styrene = chain([null, null, null, null], [[1, 2, 'n']]);
    styrene.edit('d', () => { const at = [...styrene.atoms.values()][2]; styrene.addBond(at.id, styrene.addAtom(at.x, at.y - 9, 6, { label: 'Ph' }).id, 1); });
    const marked = (s: string) => /Sg:n:([\d,]+):/.exec(s)![1].split(',').length;
    expect(marked((await polymerOf(styrene))!.smiles)).toBe(8);
    expect(marked((await polymerOf(chain([null, 'CF2', null], [[1, 1, 'n']])))!.smiles)).toBe(3);
  });

  it('that is racemic has a racemic repeat unit, also with several units', async () => {
    const racemic = (d: Doc) => {
      const at = [...d.atoms.values()][2];
      d.edit('d', () => { d.addBond(at.id, d.addAtom(at.x, at.y - 14, 8).id, 1, 'wedge'); addChiralFlag(d, d.atoms.keys(), 'Racemic'); });
      return polymerOf(d);
    };
    // (no source needed: & marks a racemate's stereocenters, ChemAxon Extended SMILES; one center a unit)
    const one = await racemic(chain([null, null, null, null, null, null, null], [[1, 2, 'n']]));
    expect(one!.smiles).toMatch(/&1:\d+/);
    expect(one!.unit).toMatch(/@.* \|&1:\d+\|$/);
    const two = await racemic(chain([null, null, null, null, 'O', null], [[1, 2, 'n'], [3, 4, 'm']]));
    const [, body, center] = /^(\S+) \|&1:(\d+)\|$/.exec(two!.unit)!;
    expect(body.match(/\[[^\]]*\]|[A-Z*]/g)![Number(center)]).toContain('@');
  });

  it('of blocks with stereo groups of their own keeps them apart, and one group or one flag over both is one', async () => {
    // (no source needed: two centers in groups &1 and &2 are independent, in one group they change together: ChemAxon Extended SMILES)
    const block = (groups: [number, number] | null, type: 'and' | 'or' = 'and', ends = false) => {
      const d = chain([null, null, null, null, 'O', null], [[1, 2, 'n'], [3, 4, 'm']]);
      const ids = [...d.atoms.keys()];
      d.edit('s', () => {
        [1, 3].forEach((k, i) => {
          const at = d.atoms.get(ids[k])!, branch = d.addAtom(at.x, at.y - 7, 9);
          d.addBond(at.id, branch.id, 1, 'wedge');
          if (groups) d.updateAtom(at.id, { enhStereo: { type, group: groups[i] } });
        });
        if (ends) for (const [k, dx] of [[0, -12.47], [5, 12.47]] as const) {
          const at = d.atoms.get(ids[k])!;
          d.addBond(at.id, d.addAtom(at.x + dx, at.y - 7.2, 17).id, 1);
          d.addBond(at.id, d.addAtom(at.x, at.y + (k ? -14.4 : 14.4), 9).id, 1, 'wedge');
        }
      });
      if (!groups) d.edit('f', () => { addChiralFlag(d, d.atoms.keys(), 'Racemic'); });
      return polymerOf(d);
    };
    const tags = (s: string) => [...s.slice(s.indexOf('|')).matchAll(/([&o]\d+):(\d+(?:,\d+)*)/g)].map((m) => [m[1], m[2].split(',').length]).sort();
    for (const [type, k] of [['and', '&'], ['or', 'o']] as const) {
      const apart = (await block([1, 2], type))!, same = (await block([1, 1], type))!;
      for (const s of [apart.unit, apart.parts]) expect(tags(s), s).toEqual([[`${k}1`, 1], [`${k}2`, 1]]);
      for (const s of [same.unit, same.parts]) expect(tags(s), s).toEqual([[`${k}1`, 2]]);
      expect(RDKit.get_mol(apart.unit)).not.toBeNull();
    }
    expect(tags((await block(null))!.unit)).toEqual([['&1', 2]]);
    // (both end groups' centers too: one flag, one group)
    expect(tags((await block(null, 'and', true))!.parts)).toEqual([['&1', 4]]);
  });

  it('keeps its range however its dash is typed', async () => {
    for (const label of ['10-20', '10–20', '10 - 20']) expect((await polymerOf(chain([null, null, null, null], [[1, 2, label]])))!.smiles, label).toContain(':10-20:');
  });

  it('in another program\'s molfile is read as one', async () => {
    // (BIOVIA CTfile Formats: an SRU S-group, its atoms (SAL), crossing bonds (SBL) and label (SMT))
    const file = (sgroup: string[]) => ['', '  Mrv0541 01012600002D', '', '  4  3  0  0  0  0            999 V2000',
      ...[0, 1, 2, 3].map((i) => `${(i * 0.7145).toFixed(4).padStart(10)}${(i % 2 ? 0.4125 : 0).toFixed(4).padStart(10)}    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0`),
      '  1  2  1  0  0  0  0', '  2  3  1  0  0  0  0', '  3  4  1  0  0  0  0', ...sgroup, 'M  END', ''].join('\n');
    const read = async (mb: string) => { const d = new Doc(); d.edit('d', () => { addMolfile(d, mb, 100, 100, { fromFile: true }); }); return polymerOf(d); };
    expect(await read(file(['M  STY  1   1 SRU', 'M  SAL   1  2   2   3', 'M  SBL   1  2   1   3', 'M  SMT   1 n']))).toMatchObject({ smiles: 'CCCC |Sg:n:1,2:n:ht|', unit: '*CC*' });
    expect(await read(file([]))).toBeNull();
  });

  it('with several repeat groups is the same however it is drawn, each copy of one its own group', async () => {
    // (no source needed: each is the drawing written out by hand)
    const block = await polymerOf(chain([null, null, null, null, 'O', null], [[1, 2, 'n'], [3, 4, 'm']]));
    expect(block).toMatchObject({ smiles: 'CCCCOC |Sg:n:1,2:n:ht,Sg:n:3,4:n:ht|', unit: '*CC*.*CO*' });
    expect(await polymerOf(chain([null, 'O', null, null, null, null], [[1, 2, 'm'], [3, 4, 'n']]))).toEqual(block);
    // a polymer inside a group counted twice
    const twice = await polymerOf(chain([null, null, null, 'O', null, null], [[1, 4, '2'], [2, 3, 'm']]));
    expect(twice?.unit).toBe('*CO*');
    expect(twice?.smiles.match(/Sg:n:\d+,\d+:n:ht/g)).toHaveLength(2);
    // (an ion typed beside its unit is once in each copy, as a drawn one is; no source needed: the unit written out by hand)
    const ion = chain([null, null, null, null, null, null], [[1, 4, '2'], [2, 3, 'm']]);
    ion.edit('t', () => {
      for (const a of ion.atoms.values()) ion.updateAtom(a.id, { grp: 1 });
      ion.updateAtom([...ion.atoms.keys()][3], { z: 7, charge: 1 });
      ion.addCaption({ x: 300 + 2.3 * 12.47, y: 104, runs: [{ text: 'Cl' }, { text: '−', script: 'super' }], grp: 1 } as never);
    });
    const salt = await polymerOf(ion);
    // no source needed: one unit, CH2 and NH2+, as drawn, and its chloride
    expect(salt?.unit.split('.').sort()).toEqual(['*C[NH2+]*', '[Cl-]']);
    expect(salt?.smiles.match(/\[Cl-\]/g)).toHaveLength(2);
    // (each chloride is in one copy's group: two of C, N and Cl)
    expect(salt?.smiles.match(/Sg:n:\d+,\d+,\d+:n:ht/g)).toHaveLength(2);
    // (deuterium in the unit is in every unit)
    const d = chain([null, null, null, null], [[1, 2, 'n']]);
    d.edit('d', () => { const c = [...d.atoms.values()][1], at = d.addAtom(c.x, c.y + 10, 1, { isotope: 2 }); d.addBond(c.id, at.id, 1); });
    expect((await polymerOf(d))?.smiles).toMatch(/Sg:n:\d+,\d+,\d+:n:ht/);
  });

  it('is not butane: a search finds it by its repeat unit only', async () => {
    const file = (doc: Doc, path: string) => ({ path, size: 1, modified: 1, doc });
    const files = [file(chain(...PE), '/polyethylene.cdxml'), file(chain([null, null, null, null], []), '/butane.cdxml'), file(chain([null, null, null, 'OH'], [[1, 2, 'n']]), '/other ends.cdxml')];
      const search = async (query: string, mode: index.SearchMode, unit?: string) => (await index.searchFiles(files, query, mode, index.emptyIndex(), {
      read: async (p) => new TextEncoder().encode(p),
      found: async (_, p) => structures.foundIn(files.find((f) => f.path === p)!.doc, { kind: 'drawing' }),
      smiles: (mbs) => Promise.all(mbs.map(toSmiles)),
      polymer: (form) => polymerSmiles(form, toSmiles),
      contains: async (q, list) => substructureMatches(RDKit, q, list).results,
    }, unit)).hits.map((h) => [h.path, h.exact]);
    // butane, CCCC: PubChem CID 7843
    expect(await search('CCCC', 'contains')).toEqual([['/butane.cdxml', true]]);
    expect(await search('CCCC', 'exact')).toEqual([['/butane.cdxml', true]]);
    // ethane, CC (PubChem CID 6324), is in the unit whatever n is
    expect((await search('CC', 'contains')).map(([p]) => p)).toEqual(['/polyethylene.cdxml', '/butane.cdxml', '/other ends.cdxml']);
    // (an end group is found too, on its own: hydroxyl, O as in water, PubChem CID 962)
    expect((await search('O', 'contains')).map(([p]) => p)).toEqual(['/other ends.cdxml']);
    // the polymer itself: exact, or with other ends
    const pe = (await polymerOf(chain(...PE)))!;
    expect(await search(pe.smiles, 'exact', pe.unit)).toEqual([['/polyethylene.cdxml', true]]);
    expect(await search(pe.smiles, 'contains', pe.unit)).toEqual([['/polyethylene.cdxml', true], ['/other ends.cdxml', false]]);
  });

  it('that the engine gave no answer for is asked again, not kept as one that can\'t be read', async () => {
    const ix = index.emptyIndex();
    const got = await index.searchFiles([{ path: '/a.cdxml', size: 1, modified: 1 }], 'CC', 'contains', ix, {
      read: async () => new Uint8Array(), found: async () => structures.foundIn(chain(...PE), { kind: 'drawing' }),
      smiles: (mbs) => Promise.all(mbs.map(toSmiles)), polymer: () => Promise.reject(new Error('stopped')), contains: async (_, list) => list.map(() => false),
    });
    expect(got.failed.map((f) => f.path)).toEqual(['/a.cdxml']);
    expect(index.freshEntry(ix, { path: '/a.cdxml', size: 1, modified: 1 })).toBeNull();
  });

  it('is its own entry, marked, and one an earlier version kept as butane is found to be marked', async () => {
    const pe = (await polymerOf(chain(...PE)))!;
    const drawing = chain(...PE).contents();
    const butane = { molfile: 'M  END', smiles: 'CCCC', formula: 'C4H10', mw: 58.12 };
    const { lib, added } = window_.addStructures(emptyLibrary(), [{ ...butane }, { ...butane, ...pe, formula: '', mw: 0, drawing }], '');
    expect(added.map((c) => [c.smiles, c.unit, c.formula])).toEqual([['CCCC', undefined, 'C4H10'], [pe.smiles, '*CC*', '']]);
    // (nor does typing butane's SMILES find it)
    expect(added.map((c) => compoundText(c).includes('cccc'))).toEqual([true, false]);
    // (kept when the library is read again)
    expect(parseLibrary(JSON.stringify(lib)).compounds.map((c) => c.unit)).toEqual([undefined, '*CC*']);
    expect(window_.polymersToMark(lib)).toEqual([]);
    const old = window_.addStructures(emptyLibrary(), [{ ...butane, drawing }], '').lib;
    expect(window_.polymersToMark(old).map((c) => c.smiles)).toEqual(['CCCC']);
    // (one from another program's SD file, whose brackets were left out of the drawing: its record has the repeat unit)
    for (const line of ['M  STY  1   1 SRU', 'M  STY  2   1 SUP   2 SRU', 'M  V30 1 SRU 1 ATOMS=(2 2 3) LABEL=n']) {
      const sd = window_.addStructures(emptyLibrary(), [{ ...butane, molfile: `\n\n\n${line}\nM  END`, drawing: chain([null, null, null, null], []).contents() }], '').lib;
      expect(window_.polymersToMark(sd).map((c) => c.smiles), line).toEqual(['CCCC']);
    }
    const counted = window_.addStructures(emptyLibrary(), [{ ...butane, drawing: chain([null, null, null, null], [[1, 2, '3']]).contents() }], '').lib;
    expect(window_.polymersToMark(counted)).toEqual([]);
  });
});

describe('a polymer sent to the Assistant', () => {
  it('goes with its repeat unit marked and said to be a polymer, never as one unit alone', async () => {
    const send = (doc: Doc) => assistant.structuresSmiles(doc, [new Set(doc.atoms.keys())], toSmiles);
    const got = await send(chain(...PE));
    expect(got.smiles).toEqual(['CCCC |Sg:n:1,2:n:ht|']);
    expect(got.count).toBe(1);
    expect(got.note).toContain('is a polymer, not one molecule. Its repeat unit is *CC*');
    // (a molecule goes as before, with nothing said)
    expect(await send(chain([null, null, null, null], []))).toEqual({ smiles: ['CCCC'], count: 1, note: '' });
  });
});
