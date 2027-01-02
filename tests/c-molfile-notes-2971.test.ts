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
import ts from 'typescript';
import { describe, expect, it, vi } from 'vitest';
import { Doc, type Arrow } from '../src/model';
import type { Selection } from '../src/editor/editor';
import { molfileToKeep, molfileToSave, molNoteSentences, writeMolFile, writeRxnFile, writeSdfFile, type MolNoteSource } from '../src/io/chem-formats';
import { bondHapto } from '../src/chem/hapto';
import { sdFile } from '../src/cli/ops';
import { drawingFileLoses } from '../src/workspace';
import { framePicked, withFrameMembers } from '../src/io/extract-drawing';

vi.mock('../src/fonts', () => ({ FONT_GROUPS: [] }));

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

/** An empty selection. */
const empty = (): Selection => ({ atoms: new Set<number>(), bonds: new Set<number>(), captions: new Set<number>(), arrows: new Set<number>(), shapes: new Set<number>() });

const NOTE_ABOUT_NAME = /the name was shortened to the 80 characters/;
const NOTE_ABOUT_DATIVE = /coordination bond is written as MDL bond type 9/;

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
    const got = writeRxnFile(doc, long);
    expect(got.notes ?? []).toContainEqual(expect.stringMatching(NOTE_ABOUT_NAME));
    // (the name is line 2 of an RXN header: CTfile Formats, RXN header block)
    expect(got.text.split('\n')[1]).toBe(long.slice(0, 80));
    expect(writeRxnFile(doc, 'Ethane to ethane').notes ?? []).not.toContainEqual(expect.stringMatching(NOTE_ABOUT_NAME));
  });
});

describe('a name too long, said as a sentence', () => {
  it('is in the message Export Molfile and Batch Convert show, and left out where a Full Name item holds the whole name', async () => {
    const doc = new Doc();
    doc.edit('Draw', () => ethane(doc, 0));
    const long = 'Reaction of the starting material with the reagent, run again at room temperature, second try';
    expect(molNoteSentences([molfileToSave(doc, [...doc.atoms.keys()], long)]).join(' ')).toMatch(/The name was shortened to the 80 characters/);
    // (the command line's SD file writes the whole name in a Full Name item, so nothing is lost and nothing is said)
    const sd = await sdFile([{ name: long, doc }]);
    expect(sd.data).toContain('> <Full Name>');
    expect(sd.notes.join(' ')).not.toMatch(/shortened/);
  });
});

describe('a coordination bond kept in a saved file', () => {
  it('is said with a molfile, which another program may refuse', () => {
    const got = writeMolFile(etherateAdduct(), 'Adduct');
    expect(got.notes ?? []).toContainEqual(expect.stringMatching(NOTE_ABOUT_DATIVE));
    // the bond is MDL's coordination bond, type 9 (CTfile Formats, V3000 bond block)
    expect(got.text).toMatch(/^M {2}V30 \d+ 9 \d+ \d+$/m);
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
  it('is said the same way by a molfile and an SD file of a metal label, and by the message Export Molfile shows', () => {
    // a label standing for a metal with its carbonyls, which the file writes with a coordination bond for each
    // (no source needed: how many bonds the file writes, not a chemistry answer)
    const doc = new Doc();
    doc.edit('Draw', () => {
      const a = doc.addAtom(0, 0, 6, { label: 'Cr(CO)3' }).id;
      doc.addBond(a, doc.addAtom(14.4, 0).id, 1);
    });
    const three = /the 3 coordination bonds are written as MDL bond type 9/;
    expect(writeMolFile(doc, 'Label').notes ?? []).toContainEqual(expect.stringMatching(three));
    expect(writeSdfFile(doc).notes ?? []).toContainEqual(expect.stringMatching(three));
    // (Export Molfile, Copy as Molfile Text, Batch Convert and the command line say it as a sentence)
    expect(molNoteSentences([molfileToSave(doc, [...doc.atoms.keys()], 'Label')]).join(' ')).toMatch(/Coordination bonds were written as MDL bond type 9, which some programs can't open\./);
  });
  it('and a saved file keeps the drawing, so Save Workspace does not write it as .cdxml instead', () => {
    // (the note is about what the file keeps, not about something left out)
    expect(drawingFileLoses(etherateAdduct(), 'mol')).toBe(false);
    expect(drawingFileLoses(etherateAdduct(), 'sdf')).toBe(false);
  });
  it('names hapto bonds as hapto, not as coordination bonds', () => {
    // azaferrocene, an iron between a cyclopentadienyl and a pyrrolyl ring, each bonded η⁵ (one hapto bond a ring)
    // (no source needed: how the file writes the two bonds drawn, not a chemistry answer)
    const doc = new Doc();
    const L = doc.style.bondLength;
    doc.edit('Draw', () => {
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
    const said = (writeMolFile(doc, 'Sandwich').notes ?? []).join(' ');
    expect(said).toMatch(/the 2 hapto bonds are written as MDL bond type 9/);
    expect(said).not.toMatch(/coordination bond/);
  });
  it('is not said of the molfile the Compound Library and an SI compound keep, which stays in the app', () => {
    const doc = etherateAdduct(), ids = [...doc.atoms.keys()];
    const mols: MolNoteSource[] = [];
    molfileToKeep(doc, ids, [], undefined, mols);
    expect(molNoteSentences(mols).join(' ')).not.toMatch(/bond type 9/);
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
    const sel = (shapes: number[], captions: number[] = []): Selection => ({ ...empty(), captions: new Set(captions), shapes: new Set(shapes) });
    expect(framePicked(doc, sel([frame]))).toBe(true);
    // (a shape of its own, or text, is no frame)
    expect(framePicked(doc, sel([other], [text]))).toBe(false);
    expect(framePicked(doc, sel([]))).toBe(false);
  });
  it('writes nothing when the frame holds no structure, rather than the whole drawing', () => {
    const doc = new Doc();
    let frame = 0, other = 0;
    doc.edit('Draw', () => {
      other = ethane(doc, 0);
      const t = doc.addCaption({ x: 200, y: 200, runs: [{ text: 'Scheme 1' }], justify: 'left' }).id;
      const line = doc.addShape({ kind: 'line', x1: 200, y1: 220, x2: 260, y2: 220 } as never).id;
      frame = doc.addShape({ kind: 'rect', x1: 190, y1: 190, x2: 270, y2: 230, frame: { atoms: [], captions: [t], arrows: [], shapes: [line], padX: 4, padY: 4, fit: false } } as never).id;
    });
    // chemistryInSelection as the app runs it (Export Molfile, Copy as Molfile Text, Copy as SMILES)
    const main = readFileSync(join(__dirname, '..', 'src', 'main.ts'), 'utf8').replace(/\r\n/g, '\n');
    const at = main.indexOf('function chemistryInSelection(');
    const js = ts.transpileModule(main.slice(at, main.indexOf('\n}\n', at) + 2), { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;
    const asked = (shapes: number[]) => {
      const sel = { ...empty(), shapes: new Set(shapes) };
      const deps = {
        doc, editor: { sel, measure: () => null }, withFrameMembers, framePicked, pickedWithFrames: () => withFrameMembers(doc, sel, true),
        selectedSpecies: () => [], loneAtomStructure: () => null, drawnAtomIds: () => [other], drawingSpecies: () => [], groupedIons: () => [], placeSpecies: () => [],
      };
      return new Function(...Object.keys(deps), `${js}; return chemistryInSelection;`)(...Object.values(deps))() as { atoms: number[]; species: unknown[] };
    };
    expect(asked([frame])).toEqual({ atoms: [], species: [] });
    // (with nothing picked the whole drawing is still written)
    expect(asked([]).atoms).toEqual([other]);
  });
});
