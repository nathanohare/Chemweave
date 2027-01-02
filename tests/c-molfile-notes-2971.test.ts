// @vitest-environment jsdom
//
// What a save says about a molfile, an SD file and an RXN file (coordinators #2971):
// a name too long for the title line, a coordination bond another program may refuse, and
// Export Molfile with a frame picked that holds no structure.
//
// Molfile values are from BIOVIA's "CTfile Formats" (Dassault Systemes BIOVIA, 2020): the title
// line of a molfile holds 80 characters, and bond type 9 in the V3000 bond block is a coordination
// bond.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { beforeAll, describe, expect, it } from 'vitest';
import { Doc, type Arrow } from '../src/model';
import type { Selection } from '../src/editor/editor';
import { writeMolFile, writeRxnFile, writeSdfFile } from '../src/io/chem-formats';
import { framePicked } from '../src/io/extract-drawing';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);

const ARROW: Omit<Arrow, 'id'> = { tail: { x: 50, y: 0 }, head: { x: 100, y: 0 }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5 };

/** Ethane, CC (PubChem CID 6324), as two bonded carbons. */
function ethane(doc: Doc, x: number): number {
  const a = doc.addAtom(x, 0).id, b = doc.addAtom(x + 14.4, 0).id;
  doc.addBond(a, b, 1);
  return a;
}

/** Aluminum trichloride with diethyl ether on it, the ether's oxygen giving its lone pair to the aluminum (a coordination bond). */
function etherateAdduct(): Doc {
  const doc = new Doc();
  doc.edit('Draw', () => {
    const al = doc.addAtom(0, 0, 13).id;
    for (const [x, y] of [[-14, 8], [-14, -8], [0, 16]]) doc.addBond(al, doc.addAtom(x, y, 17).id, 1);
    const o = doc.addAtom(20, 0, 8).id;
    for (const [x, y] of [[34, 8], [34, -8]]) doc.addBond(o, doc.addAtom(x, y, 6).id, 1);
    doc.addBond(o, al, 1, 'dative');
  });
  return doc;
}

const NOTE_ABOUT_NAME = /the name was shortened to the 80 characters/;
const NOTE_ABOUT_DATIVE = /coordination bond \(type 9\)/;

describe('a name too long for a file\'s title line', () => {
  it('is said with a molfile, and a name that fits is not', () => {
    const doc = new Doc();
    doc.edit('Draw', () => ethane(doc, 0));
    const long = 'Reaction of the starting material with the reagent, run again at room temperature, second try';
    expect(long.length).toBeGreaterThan(80);
    const got = writeMolFile(doc, long);
    expect(got.notes ?? []).toContainEqual(expect.stringMatching(NOTE_ABOUT_NAME));
    // (the title line holds the first 80 characters: CTfile Formats)
    expect(got.text.split('\n')[0]).toBe(long.slice(0, 80));
    expect(writeMolFile(doc, long.slice(0, 80)).notes ?? []).not.toContainEqual(expect.stringMatching(NOTE_ABOUT_NAME));
    expect(writeMolFile(doc, 'Ethane').notes ?? []).toEqual([]);
  });
  it('is said with an RXN file too', () => {
    const doc = new Doc();
    doc.edit('Draw', () => {
      ethane(doc, 0);
      ethane(doc, 140);
      doc.addArrow({ ...ARROW });
    });
    const long = 'Reaction of the starting material with the reagent, run again at room temperature, second try';
    expect(writeRxnFile(doc, long).notes ?? []).toContainEqual(expect.stringMatching(NOTE_ABOUT_NAME));
    expect(writeRxnFile(doc, 'Ethane to ethane').notes ?? []).not.toContainEqual(expect.stringMatching(NOTE_ABOUT_NAME));
  });
});

describe('a coordination bond kept in a saved file', () => {
  it('is said with a molfile, which another program may refuse', () => {
    const got = writeMolFile(etherateAdduct(), 'Adduct');
    expect(got.notes ?? []).toContainEqual(expect.stringMatching(NOTE_ABOUT_DATIVE));
    // the bond is MDL's coordination bond, type 9 (CTfile Formats, V3000 bond block)
    expect(got.text).toMatch(/^M {2}V30 \d+ 9 \d+ \d+$/m);
    // (and a reader that takes the older types only stops at it)
    expect(RDKit.get_mol(got.text)).toBeNull();
  });
  it('is said with an SD file and with an RXN file', () => {
    expect(writeSdfFile(etherateAdduct()).notes ?? []).toContainEqual(expect.stringMatching(NOTE_ABOUT_DATIVE));
    const doc = etherateAdduct();
    doc.edit('Draw', () => {
      ethane(doc, 160);
      doc.addArrow({ ...ARROW, tail: { x: 70, y: 0 }, head: { x: 120, y: 0 } });
    });
    expect(writeRxnFile(doc, 'Adduct').notes ?? []).toContainEqual(expect.stringMatching(NOTE_ABOUT_DATIVE));
  });
  it('is not said where there is none', () => {
    const doc = new Doc();
    doc.edit('Draw', () => ethane(doc, 0));
    expect(writeMolFile(doc, 'Ethane').notes ?? []).not.toContainEqual(expect.stringMatching(NOTE_ABOUT_DATIVE));
    expect(writeSdfFile(doc).notes ?? []).not.toContainEqual(expect.stringMatching(NOTE_ABOUT_DATIVE));
  });
});

describe('Export Molfile with a frame picked', () => {
  it('knows a frame that holds only text and shapes is picked', () => {
    const doc = new Doc();
    const [text, frame, other] = doc.edit('Draw', () => {
      ethane(doc, 0);
      const t = doc.addCaption({ x: 200, y: 200, runs: [{ text: 'Scheme 1' }], justify: 'left' }).id;
      const line = doc.addShape({ kind: 'line', x1: 200, y1: 220, x2: 260, y2: 220 } as never).id;
      const f = doc.addShape({ kind: 'rect', x1: 190, y1: 190, x2: 270, y2: 230, frame: { atoms: [], captions: [t], arrows: [], shapes: [line], padX: 4, padY: 4, fit: false } } as never).id;
      return [t, f, line];
    });
    const sel = (shapes: number[], captions: number[] = []): Selection => ({ atoms: new Set<number>(), bonds: new Set<number>(), captions: new Set(captions), arrows: new Set<number>(), shapes: new Set(shapes) });
    expect(framePicked(doc, sel([frame]))).toBe(true);
    // (a shape of its own, or text, is no frame)
    expect(framePicked(doc, sel([other], [text]))).toBe(false);
    expect(framePicked(doc, sel([]))).toBe(false);
  });
  it('writes nothing when the frame holds no structure, rather than the whole drawing', () => {
    const main = readFileSync(join(__dirname, '..', 'src', 'main.ts'), 'utf8');
    const body = main.slice(main.indexOf('function chemistryInSelection()'), main.indexOf('/** The drawing those atoms are written from'));
    expect(body).toContain('if (!any && framePicked(doc, editor.sel)) return { atoms: [], species: [] };');
    // (the older rule asked for atoms in the frame, so one holding only text and shapes fell through to the drawing)
    expect(body).not.toContain('withFrameMembers(doc, editor.sel).atoms.size');
  });
});
