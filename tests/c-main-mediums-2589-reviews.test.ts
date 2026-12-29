// @vitest-environment jsdom
//
// What the three Claude reviews and the outside review found in the mediums of coordinators #2589
// (Chemweave pull request #1985), fix by fix. The writers and the canvas pages are run; what is in
// src/main.ts, which is too large to run in a test, is read from the file itself.

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import * as ws from '../src/workspace';
import { stepArrowNotes, writeCmlFile, writeKetFile, writeMrvFile, writeRxnFile } from '../src/io/chem-formats';

const main = readFileSync('src/main.ts', 'utf8').replace(/\r\n/g, '\n');
const drawingFileLoses = (d: Doc, ext: string, ketJson = false): boolean => (ws as { drawingFileLoses?: (d: Doc, ext: string, k?: boolean) => boolean }).drawingFileLoses!(d, ext, ketJson);

/** Ethanol and acetic acid side by side, with a plain arrow between them (a reaction to write). */
function reaction(extra: Record<string, unknown> = {}, away = false): Doc {
  const d = new Doc();
  d.edit('draw', () => {
    // CCO and CC(=O)O, as PubChem writes ethanol (CID 702) and acetic acid (CID 176)
    const a = d.addAtom(0, 0, 6), b = d.addAtom(14.4, 0, 6), o = d.addAtom(28.8, 0, 8);
    d.addBond(a.id, b.id, 1); d.addBond(b.id, o.id, 1);
    const p = d.addAtom(120, 0, 6), q = d.addAtom(134.4, 0, 6), r = d.addAtom(148.8, 0, 8), t = d.addAtom(134.4, 14.4, 8);
    d.addBond(p.id, q.id, 1); d.addBond(q.id, r.id, 1); d.addBond(q.id, t.id, 2);
    d.addArrow({ tail: { x: 50, y: 0 }, head: { x: 100, y: 0 }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, ...extra });
    // (a structure drawn well away from the reaction, in no step of it)
    if (away) { const x = d.addAtom(0, 200, 6), y = d.addAtom(14.4, 200, 7); d.addBond(x.id, y.id, 3); }
  });
  return d;
}

describe('an arrow whose look an exchange file cannot keep', () => {
  it('is said by the writer, and the drawing is copied as a Chemweave file', () => {
    // (a plain arrow is kept as it is: nothing to say)
    expect((writeKetFile(reaction()).notes ?? []).join(' ')).not.toContain('plain arrows');
    expect(drawingFileLoses(reaction(), 'ket')).toBe(false);
    // (a no-go arrow, a dashed shaft and a hollow head: a Ketcher or Marvin file holds none of them)
    for (const look of [{ noGo: true }, { line: 'dashed' }, { headType: 'hollow' }, { dipole: true }]) {
      expect((writeKetFile(reaction(look)).notes ?? []).join(' '), JSON.stringify(look)).toContain('written as a plain arrow');
      expect((writeMrvFile(reaction(look)).notes ?? []).join(' '), JSON.stringify(look)).toContain('written as a plain arrow');
      expect(drawingFileLoses(reaction(look), 'ket'), JSON.stringify(look)).toBe(true);
      expect(drawingFileLoses(reaction(look), 'mrv'), JSON.stringify(look)).toBe(true);
    }
  });

  it('is said by Copy Reaction as RXN too, and never for the open head of a retrosynthetic arrow', () => {
    const arrow = (look: Record<string, unknown>) => [...reaction(look).arrows.values()][0];
    expect(stepArrowNotes(arrow({}))).toEqual([]);
    for (const look of [{ noGo: true }, { line: 'dashed' }, { headType: 'hollow' }]) expect(stepArrowNotes(arrow(look)).join(' '), JSON.stringify(look)).toContain('written as a plain arrow');
    expect(stepArrowNotes(arrow({ equilibrium: true, headStyle: 'halfLeft', tailStyle: 'halfLeft' })).join(' ')).toContain('equilibrium');
    expect(main).toContain("const arrow = stepArrowNotes(got.step.arrow, as === 'rxn' ? undefined : 'a reaction SMILES')");
    expect(main.match(/\$\{lost\}\$\{left\}\$\{arrow\}`/g)).toHaveLength(2);
    expect((writeKetFile(reaction({ shaftSpacing: 4, headType: 'angle' })).notes ?? []).join(' ')).not.toContain('plain arrow');
  });

  it('is said for an equilibrium, whose RXN and CML files keep only which species are which', () => {
    const notes = (writeRxnFile(reaction({ equilibrium: true, headStyle: 'halfLeft', tailStyle: 'halfLeft' })).notes ?? []).join(' ');
    expect(notes).toContain('the reaction being an equilibrium is left out');
    expect(drawingFileLoses(reaction({ equilibrium: true, headStyle: 'halfLeft', tailStyle: 'halfLeft' }), 'rxn')).toBe(true);
    expect((writeCmlFile(reaction({ equilibrium: true, headStyle: 'halfLeft', tailStyle: 'halfLeft' })).notes ?? []).join(' ')).toContain('equilibrium');
    // (nor do they keep its look, or a + sign that stands in no reaction)
    for (const look of [{ noGo: true }, { line: 'dashed' }, { headType: 'hollow' }, { headStyle: 'halfLeft' }]) for (const write of [writeRxnFile, writeCmlFile]) {
      expect((write(reaction(look)).notes ?? []).join(' '), JSON.stringify(look)).toContain('written as a plain arrow');
    }
    expect((writeCmlFile(reaction()).notes ?? []).join(' ')).not.toContain('plain arrow');
    const plus = (doc: Doc) => { doc.edit('plus', () => { doc.addCaption({ x: 10, y: 300, runs: [{ text: '+' }] }); }); return doc; };
    expect((writeCmlFile(plus(reaction())).notes ?? []).join(' ')).toContain('a + sign outside the reaction left out');
    // (a plain reaction keeps everything an RXN file holds)
    expect((writeRxnFile(reaction()).notes ?? []).join(' ')).not.toContain('equilibrium');
    expect(drawingFileLoses(reaction(), 'rxn')).toBe(false);
  });
});

describe('a structure drawn away from the reaction', () => {
  it('is said by the RXN writer, which holds the first step alone', () => {
    expect((writeRxnFile(reaction({}, true)).notes ?? []).join(' ')).toContain('drawn away from the reaction left out');
    expect(drawingFileLoses(reaction({}, true), 'rxn')).toBe(true);
    expect((writeRxnFile(reaction()).notes ?? []).join(' ')).not.toContain('drawn away from the reaction');
  });
});

describe('a caption a Marvin or Ketcher file writes as plain text', () => {
  it('leaves the drawing to be copied as a Chemweave file when the caption is tied to a structure', () => {
    const tied = (attach: boolean): Doc => {
      const d = new Doc();
      d.edit('draw', () => {
        d.addBond(d.addAtom(0, 0, 6).id, d.addAtom(14.4, 0, 6).id, 1);
        d.addCaption({ x: 0, y: 30, runs: [{ text: 'C2H6' }], ...(attach ? { attach: { role: 'descriptors', of: [1], show: ['formula'] } } : {}) });
      });
      return d;
    };
    expect(drawingFileLoses(tied(false), 'mrv')).toBe(false);
    expect(drawingFileLoses(tied(true), 'mrv')).toBe(true);
    expect(drawingFileLoses(tied(true), 'ket')).toBe(true);
  });
});

describe('repeat brackets the writers themselves leave out', () => {
  it('do not keep a drawing from being copied as a Chemweave file', () => {
    const brackets = (count: string, inner: boolean): Doc => {
      const d = new Doc();
      d.edit('draw', () => {
        if (inner) d.addBond(d.addAtom(0, 0, 6).id, d.addAtom(14.4, 0, 6).id, 1);
        d.addShape({ kind: 'bracket', bracket: 'square', x1: -5, y1: 10, x2: -5, y2: -10 });
        d.addShape({ kind: 'bracket', bracket: 'square', x1: 20, y1: -10, x2: 20, y2: 10, repeat: count });
      });
      return d;
    };
    // (a pair with nothing in it repeats nothing, and the writers skip it: the file is no poorer for it)
    expect(drawingFileLoses(brackets('n', false), 'mol')).toBe(true);
    // (a Marvin or Ketcher file writes a repeat unit alone, so a group of one is not written there)
    expect(drawingFileLoses(brackets('1', true), 'mrv')).toBe(true);
    expect(drawingFileLoses(brackets('n', true), 'mrv')).toBe(false);
  });
});

describe('Save Workspace copying a Ketcher file under another name', () => {
  it('writes it as Ketcher JSON, not as the ChemDoodle JSON a Save As would write', () => {
    const work = readFileSync('src/workspace.ts', 'utf8').replace(/\r\n/g, '\n');
    expect(work).toContain("const exchange = ext === 'json' && tab.ketJson && (name === tab.name || copy || keepKind) ? KET");
    // (the workspace's own copies say so, since the name is the workspace's and not a Save As)
    expect(work).toContain("'saved', [], tries > 0, 'new', undefined, undefined, true)");
  });
});

describe('the journal check on a canvas keyframe', () => {
  it('takes the page of the keyframe picked, checks the window again between the steps, and leaves its title alone', () => {
    expect(main).toContain('const at = pages[pickedPage(deck)];');
    expect(main).toContain('if (!canvasAsDrawn(figureView)) return null;');
    expect(main).toContain('const mine = where.filter((r) => !inFigureTitle(r));');
    expect(main).toContain('if (issue.where?.length && issue.where.every(inFigureTitle)) { flash(CANVAS_TITLE_WHY, 8000); return false; }');
    const ce = readFileSync('src/deck/canvas-export.ts', 'utf8').replace(/\r\n/g, '\n');
    expect(ce).toContain('function keyframeTitleBox(title: string | undefined, master: Master, size: SlideSize): Rect | undefined {');
  });
});

describe('an SD record the file says repeats another way', () => {
  it('is left out, with the records drawn out once for the whole file', () => {
    const b = main.slice(main.indexOf("  fromMolfiles: async (mbs, notes, said = { stopped: '' }) => {"), main.indexOf("  insert: (c) => insertCompound(c),"));
    // (head to head or either way, or a group the file holds and a drawing cannot: one unit's
    // numbers would be another compound's)
    expect(b).toContain('const refused = docs.map((d, i) => !!d && (!!counts[i].queryRepeats || ((!!counts[i].queryJoins || flat[i].failed) && hasNumbered(d, [...d.atoms.keys()], groupsOf[i]))));');
    // (one budget over the file's records, and the drawing made once and weighed)
    expect(b).toContain('const budget = { left: REPEAT_FILE_CAP };');
    expect(b).toContain('const madeOut = docs.map((d, i) => (d && !refused[i] && groupsOf[i].length ? expandNumbered(d, [...d.atoms.keys()], groupsOf[i], budget) : null));');
    // (and what the file holds is counted from the records that were kept)
    expect(b).toContain('for (let i = 0; i < counts.length; i++) if (made[i]) addQueryCounts(query, counts[i]);');
  });
});
