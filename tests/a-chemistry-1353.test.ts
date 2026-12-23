// @vitest-environment jsdom
//
// Chemistry files and structure commands (batch 1353): what Marvin documents, RXN files, Copy as
// Molfile Text, reaction SMILES and structure naming keep. Every file and drawing is built here.

import { describe, it, expect, beforeAll } from 'vitest';
import { createRequire } from 'node:module';
import { Doc, type Arrow } from '../src/model';
import { ACS_1996 } from '../src/style';
import { writeMrvFile, writeSdfFile, writeRxnFile, writeKetFile, writeCmlFile, readMrv, readScene, sceneToDoc } from '../src/io/chem-formats';
import { speciesMolfiles, toMolfile } from '../src/chem/molfile';
import { rxnBlockV3000, parseRxn } from '../src/chem/reaction-io';
import { readMolfile } from '../src/io/chem-formats';
import { bracketsAround } from '../src/objects';
import { groupsAsInMolblock, reactionSmiles } from '../src/chem/reaction-io';
import { addChiralFlag } from '../src/chem/chiral-flag';

const L = ACS_1996.bondLength;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);
const ARROW: Omit<Arrow, 'id'> = { tail: { x: 0, y: 0 }, head: { x: 50, y: 0 }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5 };

describe('Marvin documents', () => {
  it('says when a resonance arrow outside the reaction is saved as a plain arrow', () => {
    const d = new Doc();
    d.style = { ...ACS_1996 };
    // (no source needed: two drawn chains and arrows, no chemistry answer)
    d.bulk(() => {
      const a = d.addAtom(0, 0), b = d.addAtom(L, 0); d.addBond(a.id, b.id);
      d.addArrow({ ...ARROW, tail: { x: 300, y: 200 }, head: { x: 350, y: 200 }, tailStyle: 'full' });
    });
    const w = writeMrvFile(d);
    expect(readMrv(w.text)!.arrows.map((r) => r.kind)).toEqual(['synthesis']);
    expect((w.notes ?? []).join(' ')).toMatch(/1 retrosynthetic, equilibrium or resonance arrow is saved as a plain arrow/);
    // (a plain reaction arrow gives no note)
    const p = new Doc();
    p.style = { ...ACS_1996 };
    p.bulk(() => { const a = p.addAtom(0, 0), b = p.addAtom(L, 0); p.addBond(a.id, b.id); p.addArrow({ ...ARROW, tail: { x: 300, y: 200 }, head: { x: 350, y: 200 } }); });
    expect((writeMrvFile(p).notes ?? []).join(' ')).not.toMatch(/plain arrow/);
  });
});

describe('reaction SMILES with two racemates', () => {
  /** (S)-alanine at (x, y) with a Rac flag (as fix-f8a-chem.test.ts draws it); its atom ids. */
  function racAlanineAt(d: Doc, x: number, y: number): number[] {
    let ids: number[] = [];
    d.bulk(() => {
      const ca = d.addAtom(x, y), me = d.addAtom(x - L * 0.87, y + L / 2), n = d.addAtom(x, y - L, 7), c = d.addAtom(x + L * 0.87, y + L / 2), o1 = d.addAtom(x + L * 1.73, y, 8), o2 = d.addAtom(x + L * 0.87, y + L * 1.5, 8);
      d.addBond(ca.id, me.id, 1, 'hashWedge'); d.addBond(ca.id, n.id); d.addBond(ca.id, c.id); d.addBond(c.id, o1.id, 2); d.addBond(c.id, o2.id);
      ids = [ca.id, me.id, n.id, c.id, o1.id, o2.id];
      addChiralFlag(d, ids, 'Racemic');
    });
    return ids;
  }

  it('keeps two species with a Rac flag each as two racemates, not one group', () => {
    const d = new Doc();
    d.style = { ...ACS_1996 };
    const a = racAlanineAt(d, 0, 0), b = racAlanineAt(d, 6 * L, 0);
    // each species written for the engine on its own, its groups named as the molfile names them
    // (as Copy Reaction as SMILES does, groupsAsInMolblock)
    const asDrawn = (ids: number[]) => {
      const mb = toMolfile(d, ids, '', { enhanced: true }).molblock;
      const m = RDKit.get_mol(mb);
      try { return groupsAsInMolblock(m.get_cxsmiles(JSON.stringify({ CX_ENHANCEDSTEREO: true })), m.get_cxsmiles(JSON.stringify({ CX_ENHANCEDSTEREO: true, CX_COORDS: true })), mb)!; } finally { m.delete(); }
    };
    const rxn = reactionSmiles({ reactants: [asDrawn(a)], agents: [], products: [asDrawn(b)] }, true);
    // CXSMILES (ChemAxon, Daylight): each racemic centre in its own and group, &1 and &2; alanine's
    // alpha carbon is its second atom in C[C@H](N)C(=O)O, so atoms 1 and 7 (from 0) across the reaction
    // (no source needed: atom positions in the SMILES, not a chemistry answer)
    expect(rxn).toMatch(/\|&1:1,&2:7\|$/);
  });
});

describe('reaction SMILES and RXN files with flagged species (review of #1353)', () => {
  /** (S)-alanine at (x, y) with a Rac flag (as fix-f8a-chem.test.ts draws it); its atom ids. */
  function racAlanineAt(d: Doc, x: number, y: number): number[] {
    let ids: number[] = [];
    d.bulk(() => {
      const ca = d.addAtom(x, y), me = d.addAtom(x - L * 0.87, y + L / 2), n = d.addAtom(x, y - L, 7), c = d.addAtom(x + L * 0.87, y + L / 2), o1 = d.addAtom(x + L * 1.73, y, 8), o2 = d.addAtom(x + L * 0.87, y + L * 1.5, 8);
      d.addBond(ca.id, me.id, 1, 'hashWedge'); d.addBond(ca.id, n.id); d.addBond(ca.id, c.id); d.addBond(c.id, o1.id, 2); d.addBond(c.id, o2.id);
      ids = [ca.id, me.id, n.id, c.id, o1.id, o2.id];
      addChiralFlag(d, ids, 'Racemic');
    });
    return ids;
  }
  /** Each and group's atoms in a molfile, by the group's number (BIOVIA CTfile Formats, V3000 MDLV30/STERACn collections). */
  const andGroups = (mb: string) => new Set((readMolfile(mb)?.atoms ?? []).flatMap((a) => (a.enh?.type === 'and' ? [a.enh.group ?? 1] : [])));

  it('gives every Rac structure its own group across the species, whatever order a species writes its structures in', () => {
    const d = new Doc();
    d.style = { ...ACS_1996 };
    const a = racAlanineAt(d, 0, 0), b = racAlanineAt(d, 6 * L, 0), c = racAlanineAt(d, 12 * L, 0);
    // the starting materials' species holds the second structure drawn before the first; the
    // product is the third. Three racemates: three and groups, none shared by two species
    // (no source needed: group numbers, not a chemistry answer)
    const sm = andGroups(toMolfile(d, [...b, ...a], '', { enhanced: true }).molblock), pr = andGroups(toMolfile(d, c, '', { enhanced: true }).molblock);
    expect(sm.size).toBe(2);
    expect(pr.size).toBe(1);
    for (const g of pr) expect(sm.has(g)).toBe(false);
  });

  it('copies two species with a Rac flag each as RXN V3000 with two separate and groups', () => {
    const d = new Doc();
    d.style = { ...ACS_1996 };
    const a = racAlanineAt(d, 0, 0), b = racAlanineAt(d, 6 * L, 0);
    const fa = speciesMolfiles(d, new Set(a), '', { maps: true }).file, fb = speciesMolfiles(d, new Set(b), '', { maps: true }).file;
    expect(fa.v3000Because).toMatch(/Rac or Rel chiral flag/);
    // this program reads an RXN V3000 file it wrote back with its groups numbered across the
    // reaction (rxnWrittenHere), so the two racemates must not both be STERAC1
    const rxn = rxnBlockV3000({ reactants: [fa.molblock], agents: [], products: [fb.molblock] });
    const back = parseRxn(rxn)!;
    const ga = andGroups(back.reactants[0]), gb = andGroups(back.products[0]);
    expect(ga.size).toBe(1);
    expect(gb.size).toBe(1);
    expect([...ga][0]).not.toBe([...gb][0]);
  });

  it('copies a small species as RXN V2000 although the rest of the drawing has more than 999 bonds', () => {
    const d = new Doc();
    d.style = { ...ACS_1996 };
    let ethanol: number[] = [];
    // ethanol, CCO (PubChem CID 702), beside a chain of 1,002 carbons (1,001 bonds) elsewhere
    d.bulk(() => {
      const c1 = d.addAtom(0, 0), c2 = d.addAtom(L, 0), o = d.addAtom(2 * L, 0, 8);
      d.addBond(c1.id, c2.id); d.addBond(c2.id, o.id);
      ethanol = [c1.id, c2.id, o.id];
      let prev = d.addAtom(0, 10 * L).id;
      for (let i = 1; i < 1002; i++) { const n = d.addAtom(i * L, 10 * L).id; d.addBond(prev, n); prev = n; }
    });
    const f = speciesMolfiles(d, new Set(ethanol), '', { maps: true }).file;
    // (BIOVIA CTfile Formats: V2000 counts three atoms and two bonds in its three columns each)
    expect(f.molblock).toMatch(/V2000/);
    expect(f.v3000Because).toBeUndefined();
  });
});

describe('RXN species\' and groups numbered across the drawing (outside review of #1285)', () => {
  /** (S)-alanine at (x, y) (as fix-f8a-chem.test.ts draws it), with a chiral flag if given, or its alpha carbon in a drawn and group; its atom ids. */
  function alanineAt(d: Doc, x: number, y: number, flag?: 'Racemic' | 'Absolute', and?: number): number[] {
    let ids: number[] = [];
    d.bulk(() => {
      const ca = d.addAtom(x, y, 6, and ? { enhStereo: { type: 'and', group: and } } : {}), me = d.addAtom(x - L * 0.87, y + L / 2), n = d.addAtom(x, y - L, 7), c = d.addAtom(x + L * 0.87, y + L / 2), o1 = d.addAtom(x + L * 1.73, y, 8), o2 = d.addAtom(x + L * 0.87, y + L * 1.5, 8);
      d.addBond(ca.id, me.id, 1, 'hashWedge'); d.addBond(ca.id, n.id); d.addBond(ca.id, c.id); d.addBond(c.id, o1.id, 2); d.addBond(c.id, o2.id);
      ids = [ca.id, me.id, n.id, c.id, o1.id, o2.id];
      if (flag) addChiralFlag(d, ids, flag);
    });
    return ids;
  }
  /** Each and group's number in a species' molfile, as this program reads an RXN V3000 file it wrote back (BIOVIA CTfile Formats, V3000 MDLV30/STERACn). */
  const andOf = (mb: string) => new Set((readMolfile(mb)?.atoms ?? []).flatMap((a) => (a.enh?.type === 'and' ? [a.enh.group ?? 1] : [])));

  it('numbers a Rac flag\'s group in a species with a repeat group drawn out after the groups drawn on other species', () => {
    const d = new Doc();
    d.style = { ...ACS_1996 };
    // species 1: CH3–[CH2–CH2]3–CH3 (n-octane, PubChem CID 356) beside a Rac-flagged alanine;
    // species 2: an alanine whose centre is drawn in and group 1
    const rac = alanineAt(d, 0, 0, 'Racemic');
    let chain: number[] = [];
    d.edit('d', () => {
      const a = [0, 1, 2, 3].map((i) => d.addAtom(312 + i * 12.47, i % 2 ? 92.8 : 100));
      for (let i = 0; i < 3; i++) d.addBond(a[i].id, a[i + 1].id, 1);
      chain = a.map((t) => t.id);
      const [l, r] = bracketsAround({ x1: 318, y1: 84, x2: 343, y2: 108 }, 'square');
      d.addShape(l);
      d.addShape({ ...r, repeat: '3' });
    });
    const drawn = alanineAt(d, 0, 12 * L, undefined, 1);
    const f1 = speciesMolfiles(d, new Set([...rac, ...chain]), '', { maps: true }).file.molblock;
    const f2 = speciesMolfiles(d, new Set(drawn), '', { maps: true }).file.molblock;
    expect(f1).toMatch(/MUL/);
    const back = parseRxn(rxnBlockV3000({ reactants: [f1], agents: [], products: [f2] }))!;
    const g1 = andOf(back.reactants[0]), g2 = andOf(back.products[0]);
    // (no source needed: group numbers, not a chemistry answer) two racemates, two groups
    expect(g1.size).toBe(1);
    expect(g2).toEqual(new Set([1]));
    expect(g1.has(1)).toBe(false);
  });

  it('gives an unflagged wedged structure beside an Abs one a group no other species writes', () => {
    const d = new Doc();
    d.style = { ...ACS_1996 };
    // species 1 and 2: an Abs-flagged alanine beside an unflagged wedged one; species 3: a Rac-flagged alanine
    const s1 = [...alanineAt(d, 0, 0, 'Absolute'), ...alanineAt(d, 4 * L, 0)];
    const s2 = [...alanineAt(d, 0, 8 * L, 'Absolute'), ...alanineAt(d, 4 * L, 8 * L)];
    const s3 = alanineAt(d, 0, 16 * L, 'Racemic');
    const files = [s1, s2, s3].map((ids) => speciesMolfiles(d, new Set(ids), '', { maps: true }).file);
    expect(files[0].v3000Because).toMatch(/with and without an Abs chiral flag/);
    const back = parseRxn(rxnBlockV3000({ reactants: [files[0].molblock, files[1].molblock], agents: [], products: [files[2].molblock] }))!;
    const groups = [...back.reactants, ...back.products].map(andOf);
    // (no source needed: group numbers, not a chemistry answer) three racemic structures, three groups
    for (const g of groups) expect(g.size).toBe(1);
    expect(new Set(groups.map((g) => [...g][0])).size).toBe(3);
  });
});

describe('Copy Reaction as RXN: each species as Save As MOL writes it', () => {
  it('keeps a dative bond as a coordination bond and R1, R2 as numbered R groups', () => {
    const d = new Doc();
    d.style = { ...ACS_1996 };
    let ids: number[] = [];
    // ammonia-borane, H3N→BH3, its N–B bond drawn dative; and R1–O–R2
    // (no source needed: the bond and label kinds, not a chemistry answer)
    d.bulk(() => {
      const n = d.addAtom(0, 0, 7), b = d.addAtom(L, 0, 5);
      d.addBond(n.id, b.id, 1, 'dative');
      const r1 = d.addAtom(0, 3 * L, 0, { label: 'R1' }), o = d.addAtom(L, 3 * L, 8), r2 = d.addAtom(2 * L, 3 * L, 0, { label: 'R2' });
      d.addBond(r1.id, o.id); d.addBond(o.id, r2.id);
      ids = [n.id, b.id];
      ids.push(r1.id, o.id, r2.id);
    });
    const dative = speciesMolfiles(d, new Set(ids.slice(0, 2)), '', { maps: true }).file;
    // BIOVIA CTfile Formats: bond type 9 is a coordination bond, a V3000-only type
    expect(dative.v3000Because).toBeTruthy();
    expect(dative.molblock).toMatch(/M {2}V30 1 9 1 2/);
    const rs = speciesMolfiles(d, new Set(ids.slice(2)), '', { maps: true }).file;
    // BIOVIA CTfile Formats: R# atoms with "M  RGP" giving each one's number
    expect(rs.molblock).toMatch(/R#/);
    expect(rs.molblock).toMatch(/M {2}RGP {2}2 +\d+ +1 +\d+ +2/);
  });

  it('writes a numbered repeat group drawn out, with its brackets', () => {
    // CH3–[CH2–CH2]3–CH3 is n-octane, CCCCCCCC (PubChem CID 356)
    const doc = new Doc();
    doc.edit('d', () => {
      const a = [0, 1, 2, 3].map((i) => doc.addAtom(312 + i * 12.47, i % 2 ? 92.8 : 100));
      for (let i = 0; i < 3; i++) doc.addBond(a[i].id, a[i + 1].id, 1);
      const [l, r] = bracketsAround({ x1: 318, y1: 84, x2: 343, y2: 108 }, 'square');
      doc.addShape(l);
      doc.addShape({ ...r, repeat: '3' });
    });
    const file = speciesMolfiles(doc, new Set(doc.atoms.keys()), '', { maps: true }).file.molblock;
    const read = sceneToDoc(readScene('mol', file)!, ACS_1996).doc;
    expect(read.atoms.size).toBe(4);
    const m = RDKit.get_mol(file);
    // n-octane, CCCCCCCC (PubChem CID 356)
    try { expect(m.get_smiles()).toBe('CCCCCCCC'); } finally { m.delete(); }
    expect(file).toMatch(/MUL/);
  });
});

describe('other programs\' files (SD, RXN, Marvin, Ketcher, CML) with a numbered repeat group', () => {
  it('write the whole molecule, never the drawn unit alone', () => {
    // CH3–[CH2–CH2]3–CH3 is n-octane, CCCCCCCC (PubChem CID 356)
    const doc = new Doc();
    doc.edit('d', () => {
      const a = [0, 1, 2, 3].map((i) => doc.addAtom(312 + i * 12.47, i % 2 ? 92.8 : 100));
      for (let i = 0; i < 3; i++) doc.addBond(a[i].id, a[i + 1].id, 1);
      const [l, r] = bracketsAround({ x1: 318, y1: 84, x2: 343, y2: 108 }, 'square');
      doc.addShape(l);
      doc.addShape({ ...r, repeat: '3' });
    });
    const rec = writeSdfFile(doc).text.split('$$$$')[0];
    const m = RDKit.get_mol(rec);
    // n-octane, CCCCCCCC (PubChem CID 356)
    try { expect(m.get_smiles()).toBe('CCCCCCCC'); } finally { m.delete(); }
    expect((writeMrvFile(doc).text.match(/<atom /g) ?? []).length).toBe(8);
    // (a reaction: the octane as its product, after an arrow from ethane; RXN's product molfile is octane)
    doc.edit('r', () => {
      const e1 = doc.addAtom(200, 100), e2 = doc.addAtom(212.47, 100); doc.addBond(e1.id, e2.id);
      doc.addArrow({ ...ARROW, tail: { x: 230, y: 100 }, head: { x: 290, y: 100 } });
    });
    const rxn = writeRxnFile(doc).text;
    const product = rxn.split('$MOL\n')[2];
    const p = RDKit.get_mol(product);
    // n-octane, CCCCCCCC (PubChem CID 356)
    try { expect(p.get_smiles()).toBe('CCCCCCCC'); } finally { p.delete(); }
  });
  it('say when a numbered repeat group too big to draw out is written as its unit alone', () => {
    // CH3–[CH2–CH2]5000–CH3: more atoms than are drawn out, so a CML file holds the drawn butane
    // (no source needed: whether a note is given, not a chemistry answer)
    const doc = new Doc();
    doc.edit('d', () => {
      const a = [0, 1, 2, 3].map((i) => doc.addAtom(312 + i * 12.47, i % 2 ? 92.8 : 100));
      for (let i = 0; i < 3; i++) doc.addBond(a[i].id, a[i + 1].id, 1);
      const [l, r] = bracketsAround({ x1: 318, y1: 84, x2: 343, y2: 108 }, 'square');
      doc.addShape(l);
      doc.addShape({ ...r, repeat: '5000' });
    });
    expect((writeCmlFile(doc).notes ?? []).join(' ')).toMatch(/1 numbered repeat group written as one unit/);
    // (an SD file holds the unit with its brackets and count, as a MOL file does, so nothing is said)
    const sdf = writeSdfFile(doc);
    expect(sdf.text).toMatch(/^M  SMT +1 +5000$/m);
    expect(sdf.notes ?? []).toEqual([]);
    // (a Marvin file has multiple groups: the unit is written with its count, so nothing is lost and
    // nothing is said; Ketcher's take a count up to 1000 only (its ket/schema.json: "maximum": 1000),
    // so there it is one unit, and said)
    const mrv = writeMrvFile(doc), ket = writeKetFile(doc);
    expect(mrv.text).toMatch(/role="MultipleSgroup" atomRefs="a2 a3" title="5000"/);
    expect(mrv.notes ?? []).toEqual([]);
    expect((JSON.parse(ket.text) as { mol0: { sgroups?: unknown[] } }).mol0.sgroups).toBeUndefined();
    expect(ket.notes).toEqual([expect.stringMatching(/^1 numbered repeat group written as one unit.* a Ketcher file holds only a count up to 1000/)]);
  });
});
