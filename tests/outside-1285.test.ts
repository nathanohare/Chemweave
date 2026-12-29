// @vitest-environment jsdom
//
// Outside review of #1285 (chemistry files and structure commands): what a pasted RXN file's
// repeat brackets do, and what Clean Up Reaction does with them. Every file and drawing is built here.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it, expect } from 'vitest';
import ts from 'typescript';
import { Doc, usedStereoGroups, enhancedGroupsFor, enhancedGroupsFrom } from '../src/model';
import { newArrowSizes, ACS_1996 } from '../src/style';
import { addMolfile, readMolfile, countQueries, queryNotes, writeMolFile, molfileNote, molfileToSave, writeMrvFile, writeRxnFile, writeKetFile, writeCmlFile, readScene, sceneToDoc } from '../src/io/chem-formats';
import { addChiralFlag } from '../src/chem/chiral-flag';
import { readCdxml } from '../src/io/cdxml';
import { speciesMolfiles } from '../src/chem/molfile';
import { rxnBlock, parseRxn, reactionFileGroups, isRxn, rxnWrittenHere, reactionGroupNames, splitReactionSmiles } from '../src/chem/reaction-io';
import { bracketsAround } from '../src/objects';
import { repeatGroups, expandNumbered } from '../src/chem/polymer';
import { plainMeasure } from '../src/chem/reaction';
import { moveStructure } from '../src/chem/move-structure';
import { atomsBox } from '../src/editor/arrange';
import { applySchemePlan } from '../src/chem/scheme-layout';
import { pastedReactionNote } from '../src/editor/can-run';

const mainText = readFileSync(join(__dirname, '..', 'src/main.ts'), 'utf8').replace(/\r\n/g, '\n');
/** The text of a top-level function of main.ts, to its closing brace. */
function mainBody(start: string): string {
  const at = mainText.indexOf(start);
  expect(at, start).toBeGreaterThan(-1);
  return mainText.slice(at, mainText.indexOf('\n}\n', at) + 2);
}
/** A function of main.ts made runnable, with what it uses from the rest of the app passed in. */
function runnable<T>(src: string, name: string, deps: Record<string, unknown>): T {
  const js = ts.transpileModule(src, { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;
  return new Function(...Object.keys(deps), `${js}; return ${name};`)(...Object.values(deps)) as T;
}

/** CH3–[CH2–CH2]3–CH3, n-octane (PubChem CID 356), drawn as butane with a bracketed ×3 group. */
function octane(): Doc {
  const doc = new Doc();
  doc.style = { ...ACS_1996 };
  doc.edit('d', () => {
    const a = [0, 1, 2, 3].map((i) => doc.addAtom(312 + i * 12.47, i % 2 ? 92.8 : 100));
    for (let i = 0; i < 3; i++) doc.addBond(a[i].id, a[i + 1].id, 1);
    const [l, r] = bracketsAround({ x1: 318, y1: 84, x2: 343, y2: 108 }, 'square');
    doc.addShape(l);
    doc.addShape({ ...r, repeat: '3' });
  });
  return doc;
}

describe('Paste Reaction keeps a pasted species\' repeat brackets round its atoms', () => {
  it('pastes a copied RXN file\'s n-octane with its brackets round the two middle carbons', async () => {
    const src = octane();
    const mol = speciesMolfiles(src, new Set(src.atoms.keys()), '', { maps: true }).file.molblock;
    // ethane, CC (PubChem CID 6324), then n-octane; the RXN file as Copy Reaction as RXN writes it
    const eth = new Doc();
    eth.style = { ...ACS_1996 };
    eth.edit('e', () => { const a = eth.addAtom(0, 0), b = eth.addAtom(12.47, 0); eth.addBond(a.id, b.id); });
    const ethMol = speciesMolfiles(eth, new Set(eth.atoms.keys()), '', {}).file.molblock;
    const text = rxnBlock({ reactants: [ethMol], agents: [], products: [mol] });
    const doc = new Doc();
    doc.style = { ...ACS_1996 };
    const m = plainMeasure(doc);
    let selected: number[] = [];
    const editor = { measure: () => m, cleanUpReaction: () => false, placeClear: () => {}, structuresLocked: false, sel: null as unknown };
    const pasteReaction = runnable<(t: string, c: { x: number; y: number }, quiet?: boolean) => Promise<boolean>>(mainBody('async function pasteReaction('), 'pasteReaction', {
      is3D: () => false, flatten3D: async (m: string) => ({ molblock: m, failed: false }),
      askStereoGroups: async () => 'renumber', reactionFileGroups,
      isRxn, parseRxn, splitReactionSmiles, readMolfile, countQueries, queryNotes, addMolfile, doc, moveStructure, rxnWrittenHere, reactionGroupNames,
      usedStereoGroups, enhancedGroupsFor, enhancedGroupsFrom, atomsBox, newArrowSizes, pastedReactionNote, isReactionSmiles: () => false,
      chem: { smilesToMol: async () => null }, sameDrawing: () => ({ left: () => false }), flash: () => {},
      finishTyping: () => {}, renderer: { useStyle: () => {}, captionFrame: () => ({ x1: 0, y1: 0, x2: 5, y2: 5 }) }, editor, placingPage: () => null,
      selectPastedReaction: (_a: number[], _c: number[], _r: number[], s: number[] = []) => { selected = s; }, keepPasteInsideTold: async () => null,
      console,
    });
    expect(await pasteReaction(text, { x: 1000, y: 700 })).toBe(true);
    const groups = repeatGroups(doc);
    expect(groups).toHaveLength(1);
    // (the two middle carbons of the drawn butane are the group's unit: BIOVIA CTfile Formats, MUL
    // sgroup's parent atoms, read back here as the bracketed atoms)
    expect(groups[0].inner).toHaveLength(2);
    expect(groups[0].count).toBe(3);
    // the brackets are selected with the reaction, so moving it keeps them round their atoms
    expect(new Set(selected)).toEqual(new Set([groups[0].label.id, groups[0].other.id]));
  });

  it('gives the brackets a molfile adds back to its caller', () => {
    const src = octane();
    const mol = speciesMolfiles(src, new Set(src.atoms.keys()), '', { maps: true }).file.molblock;
    const doc = new Doc();
    doc.style = { ...ACS_1996 };
    const shapes: number[] = [];
    doc.edit('p', () => { addMolfile(doc, mol, 0, 0, { shapes }); });
    expect(shapes).toHaveLength(2);
    expect(shapes.every((id) => doc.shapes.get(id)?.kind === 'bracket')).toBe(true);
  });
});

describe('Clean Up Reaction moves a structure\'s repeat brackets with it', () => {
  it('keeps the brackets round the atoms they enclose when the structure moves', () => {
    const doc = octane();
    const m = plainMeasure(doc);
    const atoms = [...doc.atoms.keys()];
    const before = repeatGroups(doc)[0].inner.length;
    // a plan that moves the structure 100 to the right (as Clean Up Reaction makes one)
    applySchemePlan(doc, m, { shifts: new Map([['a' + atoms[0], { x: 100, y: 0 }]]), plusses: [], arrows: new Map() } as unknown as Parameters<typeof applySchemePlan>[2]);
    expect(doc.atoms.get(atoms[0])!.x).toBeCloseTo(412);
    const g = repeatGroups(doc);
    expect(g).toHaveLength(1);
    expect(g[0].inner.length).toBe(before);
    expect(g[0].inner.length).toBe(2);
  });
});

describe('Save As MRV, KET and CML keep two Rac-flagged structures as two racemates', () => {
  /** (S)-alanine at (x, y) with a Rac flag (as fix-f8a-chem.test.ts draws it). */
  function racAlanineAt(d: Doc, x: number, y: number): void {
    const L = ACS_1996.bondLength;
    d.bulk(() => {
      const ca = d.addAtom(x, y), me = d.addAtom(x - L * 0.87, y + L / 2), n = d.addAtom(x, y - L, 7), c = d.addAtom(x + L * 0.87, y + L / 2), o1 = d.addAtom(x + L * 1.73, y, 8), o2 = d.addAtom(x + L * 0.87, y + L * 1.5, 8);
      d.addBond(ca.id, me.id, 1, 'hashWedge'); d.addBond(ca.id, n.id); d.addBond(ca.id, c.id); d.addBond(c.id, o1.id, 2); d.addBond(c.id, o2.id);
      addChiralFlag(d, [ca.id, me.id, n.id, c.id, o1.id, o2.id], 'Racemic');
    });
  }
  it('writes each racemate its own and group, so reopening the file keeps them apart', () => {
    const d = new Doc();
    d.style = { ...ACS_1996 };
    racAlanineAt(d, 0, 0);
    racAlanineAt(d, 8 * ACS_1996.bondLength, 0);
    for (const [fmt, w] of [['mrv', writeMrvFile(d)], ['ket', writeKetFile(d)], ['cml', writeCmlFile(d)]] as const) {
      const back = sceneToDoc(readScene(fmt, w.text)!, ACS_1996).doc;
      const groups = new Set([...back.atoms.values()].flatMap((a) => (a.enhStereo?.type === 'and' ? [a.enhStereo.group ?? 1] : [])));
      // (no source needed: group numbers, not a chemistry answer) two racemates, two and groups
      expect(groups.size, fmt).toBe(2);
    }
  });
});

describe('a repeat group drawn as one pair of brackets is drawn out unit by unit in other programs\' files', () => {
  it('writes CH3–[CH2–CH2]3–CH3 in one pair shape as n-octane with no two atoms on one spot', () => {
    // n-octane, C8H18 (PubChem CID 356): eight carbons, seven bonds
    const doc = new Doc();
    doc.style = { ...ACS_1996 };
    doc.edit('d', () => {
      const a = [0, 1, 2, 3].map((i) => doc.addAtom(312 + i * 12.47, i % 2 ? 92.8 : 100));
      for (let i = 0; i < 3; i++) doc.addBond(a[i].id, a[i + 1].id, 1);
      doc.addShape({ kind: 'bracket', bracket: 'square', x1: 318, y1: 119, x2: 318, y2: 74, pair: true, repeat: '3' });
    });
    expect(repeatGroups(doc)[0].inner).toHaveLength(2);
    const back = sceneToDoc(readScene('mrv', writeMrvFile(doc).text)!, ACS_1996).doc;
    const atoms = [...back.atoms.values()];
    expect(atoms).toHaveLength(8);
    expect(back.bonds.size).toBe(7);
    const spots = new Set(atoms.map((t) => `${Math.round(t.x * 10)},${Math.round(t.y * 10)}`));
    expect(spots.size).toBe(8);
    // Save As MOL draws the group out the same way (with its brackets as a multiple group)
    // (the atom block's x and y columns, BIOVIA CTfile Formats V2000: the file holds all eight atoms)
    const lines = speciesMolfiles(doc, new Set(doc.atoms.keys()), '', {}).file.molblock.split('\n');
    const n = Number(lines[3].slice(0, 3));
    expect(n).toBe(8);
    expect(new Set(lines.slice(4, 4 + n).map((l) => l.slice(0, 20))).size).toBe(8);
  });
});

describe('a structure drawn out longer in a saved file moves what is beside it clear', () => {
  it('keeps the drawn-out chain clear of the arrow and the starting material in Marvin, Ketcher and CML files', () => {
    // ethane (PubChem CID 6324), an arrow, then CH3–[CH2–CH2]3–CH3, n-octane (PubChem CID 356)
    const doc = octane();
    doc.edit('r', () => {
      const e1 = doc.addAtom(225, 100), e2 = doc.addAtom(237.47, 100); doc.addBond(e1.id, e2.id);
      doc.addArrow({ tail: { x: 250, y: 100 }, head: { x: 300, y: 100 }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5 });
    });
    for (const [fmt, w] of [['mrv', writeMrvFile(doc)], ['ket', writeKetFile(doc)], ['cml', writeCmlFile(doc)]] as const) {
      const sc = readScene(fmt, w.text)!;
      const chain = sc.mols.find((m) => m.atoms.length === 8)!, eth = sc.mols.find((m) => m.atoms.length === 2)!;
      expect(chain, fmt).toBeDefined();
      const lo = Math.min(...chain.atoms.map((a) => a.x)), hi = Math.max(...chain.atoms.map((a) => a.x));
      const ethHi = Math.max(...eth.atoms.map((a) => a.x)), ethLo = Math.min(...eth.atoms.map((a) => a.x));
      // (no source needed: places in the file, not a chemistry answer) the starting material, the
      // arrow and the chain one after another, none over another (CML has no arrow)
      const arrow = sc.arrows[0];
      if (fmt !== 'cml') {
        expect(Math.min(arrow.x1, arrow.x2), fmt).toBeGreaterThan(ethHi);
        expect(lo, fmt).toBeGreaterThan(Math.max(arrow.x1, arrow.x2));
      } else expect(lo > ethHi || hi < ethLo, fmt).toBe(true);
    }
  });
});

describe('Save As MOL says when a numbered group inside one drawn out is written as one unit', () => {
  it('notes CH3–[CH2–[CH2]5000–CH2]2–CH3\'s inner group, too large to draw out', () => {
    // (no source needed: whether a note is given, not a chemistry answer)
    const doc = new Doc();
    doc.style = { ...ACS_1996 };
    doc.edit('d', () => {
      const a = [0, 1, 2, 3, 4].map((i) => doc.addAtom(300 + i * 12.47, i % 2 ? 92.8 : 100));
      for (let i = 0; i < 4; i++) doc.addBond(a[i].id, a[i + 1].id, 1);
      const [ol, or] = bracketsAround({ x1: 306, y1: 78, x2: 343, y2: 114 }, 'square');
      doc.addShape(ol); doc.addShape({ ...or, repeat: '2' });
      const [il, ir] = bracketsAround({ x1: 319, y1: 86, x2: 331, y2: 106 }, 'square');
      doc.addShape(il); doc.addShape({ ...ir, repeat: '5000' });
    });
    const groups = repeatGroups(doc);
    expect(groups.map((g) => g.inner.length).sort()).toEqual([1, 3]);
    expect(writeMolFile(doc).notes.join(' ')).toMatch(/1 numbered repeat group inside a group drawn out written as one unit/);
    expect(molfileNote('Saved', molfileToSave(doc, [...doc.atoms.keys()]))).toMatch(/1 numbered repeat group inside a group drawn out was written as one unit/);
  });
});

describe('drawing out repeat groups for a file has one budget, label atoms and every structure counted', () => {
  /** CH3–[CH2–CH2]n–CH3 drawn at (x, y), the middle atoms labelled `label` if given. */
  function butaneAt(doc: Doc, x: number, y: number, n: string, label?: string): void {
    doc.edit('d', () => {
      const a = [0, 1, 2, 3].map((i) => doc.addAtom(x + i * 12.47, y + (i % 2 ? -7.2 : 0), 6, label && (i === 1 || i === 2) ? { label } : {}));
      for (let i = 0; i < 3; i++) doc.addBond(a[i].id, a[i + 1].id, 1);
      const [l, r] = bracketsAround({ x1: x + 6, y1: y - 16, x2: x + 31, y2: y + 8 }, 'square');
      doc.addShape(l);
      doc.addShape({ ...r, repeat: n });
    });
  }
  it('counts the atoms a label is written as against the cap', () => {
    // (no source needed: whether a group is drawn out, not a chemistry answer) two labels of 100
    // atoms each, (CH2)99CH3, ×20: 4,000 atoms written, past the 2,000 drawn out
    const doc = new Doc();
    doc.style = { ...ACS_1996 };
    butaneAt(doc, 300, 100, '20', '(CH2)99CH3');
    expect(expandNumbered(doc, doc.atoms.keys(), repeatGroups(doc))).toBeNull();
    expect((writeCmlFile(doc).notes ?? []).join(' ')).toMatch(/1 numbered repeat group written as one unit/);
    // (a Marvin file keeps the one not drawn out as a multiple group with its count: nothing lost, nothing said)
    const mrv = writeMrvFile(doc);
    expect(mrv.text.match(/role="MultipleSgroup"[^>]*/g)).toEqual([expect.stringContaining('title="20"')]);
    expect(mrv.notes ?? []).toEqual([]);
  });
  it('stops drawing groups out once the whole file has drawn out its budget', () => {
    // twelve structures of CH3–[CH2–CH2]900–CH3, each under the cap of one structure (1,802 atoms),
    // 21,576 atoms added in all: the last is written as its unit, and said
    const doc = new Doc();
    doc.style = { ...ACS_1996 };
    for (let k = 0; k < 12; k++) butaneAt(doc, 300, 100 + k * 60, '900');
    expect((writeCmlFile(doc).notes ?? []).join(' ')).toMatch(/1 numbered repeat group written as one unit/);
    // (a Marvin file keeps the one not drawn out as a multiple group with its count: nothing lost, nothing said)
    const mrv = writeMrvFile(doc);
    expect(mrv.text.match(/role="MultipleSgroup"[^>]*/g)).toEqual([expect.stringContaining('title="900"')]);
    expect(mrv.notes ?? []).toEqual([]);
  });
});

describe('a CDXML and group numbered with a fraction', () => {
  it('reads EnhancedStereoGroupNum 2.5 as a whole group number, so its molfile has a valid STERAC collection', () => {
    // (no source needed: a group number, not a chemistry answer; the XML is built here)
    const xml = '<?xml version="1.0"?><CDXML><page><fragment><n id="1" p="10 10" EnhancedStereoType="And" EnhancedStereoGroupNum="2.5"/><n id="2" p="24 10"/><b id="3" B="1" E="2"/></fragment></page></CDXML>';
    const a = [...readCdxml(xml).doc.atoms.values()][0];
    expect(a.enhStereo?.type).toBe('and');
    expect(Number.isInteger(a.enhStereo?.group)).toBe(true);
  });
});

describe('the save note on numbered repeat groups left undrawn counts each group once, and only those saved', () => {
  it('says nothing in an RXN file of a group in a structure outside the reaction', () => {
    // (no source needed: whether a note is given, not a chemistry answer) ethane to ethane, and
    // CH3–[CH2–CH2]5000–CH3 apart from the reaction
    const doc = new Doc();
    doc.style = { ...ACS_1996 };
    doc.edit('d', () => {
      const a = [0, 1, 2, 3].map((i) => doc.addAtom(312 + i * 12.47, i % 2 ? 292.8 : 300));
      for (let i = 0; i < 3; i++) doc.addBond(a[i].id, a[i + 1].id, 1);
      const [l, r] = bracketsAround({ x1: 318, y1: 284, x2: 343, y2: 308 }, 'square');
      doc.addShape(l);
      doc.addShape({ ...r, repeat: '5000' });
      const e1 = doc.addAtom(100, 100), e2 = doc.addAtom(112.47, 100); doc.addBond(e1.id, e2.id);
      const p1 = doc.addAtom(200, 100), p2 = doc.addAtom(212.47, 100); doc.addBond(p1.id, p2.id);
      doc.addArrow({ tail: { x: 125, y: 100 }, head: { x: 190, y: 100 }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5 });
    });
    expect((writeRxnFile(doc).notes ?? []).join(' ')).not.toMatch(/numbered repeat group/);
    // (a CML or Marvin document holds every structure, the chain too: the CML file says so)
    expect((writeCmlFile(doc).notes ?? []).join(' ')).toMatch(/1 numbered repeat group written as one unit/);
    // (a Marvin file keeps the one not drawn out as a multiple group with its count: nothing lost, nothing said)
    const mrv = writeMrvFile(doc);
    expect(mrv.text.match(/role="MultipleSgroup"[^>]*/g)).toEqual([expect.stringContaining('title="5000"')]);
    expect(mrv.notes ?? []).toEqual([]);
  });
  it('counts one group round two separate structures once', () => {
    // (no source needed: a count of groups) two methane carbons in one pair of brackets ×3
    const doc = new Doc();
    doc.style = { ...ACS_1996 };
    doc.edit('d', () => {
      doc.addAtom(325, 90); doc.addAtom(335, 104);
      const [l, r] = bracketsAround({ x1: 318, y1: 84, x2: 343, y2: 108 }, 'square');
      doc.addShape(l);
      doc.addShape({ ...r, repeat: '3' });
    });
    const notes = (writeMrvFile(doc).notes ?? []).join(' ');
    expect(notes).toMatch(/1 numbered repeat group written as one unit/);
    expect(notes).not.toMatch(/2 numbered repeat groups/);
  });
});
