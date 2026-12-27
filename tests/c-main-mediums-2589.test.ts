// @vitest-environment jsdom
//
// The mediums of the sweep of the main program and the desktop (coordinators #2589) that are about
// what the app keeps. src/main.ts is too large to run in a test, so what it does is read from the
// file itself, as the other guards on it are; what the fixes put in modules of their own is run.

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import * as ws from '../src/workspace';
import { descriptorSigNow } from '../src/editor/attached';

const main = readFileSync('src/main.ts', 'utf8').replace(/\r\n/g, '\n');
/** The body of a function of main.ts, up to the line that closes it. */
const fn = (head: string): string => { const i = main.indexOf(head); expect(i, head).toBeGreaterThan(-1); return main.slice(i, main.indexOf('\n}\n', i)); };

describe('speaker notes written in two views', () => {
  it('are filled in again from the slide when the view changes, with what was typed saved first', () => {
    const b = fn('function setSlideView(');
    // (leaving the Notes Page: nothing of the box is left to be written back over the newer notes)
    expect(b).toContain("if (v !== 'notes' && notesView.shown) {");
    expect(b).toContain('notesBack(d);');
    // (and going to it: what was typed in the box is saved before the page shows the same notes)
    expect(b).toContain("if (v === 'notes' && !notesView.shown) {\n    flushNotes();");
    const back = fn('function notesBack(');
    expect(back).toContain('clearTimeout(notesTimer);');
    expect(back).toContain('notesFor = null;');
    expect(back).toContain('if (deck) showNotes(deck.current);');
  });
});

describe('descriptors that could not be worked out again', () => {
  it('say why instead of keeping the numbers of the structure as it was', () => {
    const b = fn('async function refreshDescriptors(');
    expect(b).toContain('const { r, refused, ex, why } = await weighed(atoms, groups);');
    expect(b).toContain('runs: textRuns(why)');
    expect(b).toContain('problem: true');
    // (and the numbers come back, with the mark taken off, once the structure can be weighed again)
    expect(b).toContain('problem: undefined');
    // (the engine's own reason is carried out of weighed for it)
    expect(fn('async function weighed(')).toContain('why: r?.error');
  });

  it('are worked out again by the signature, which the mark does not change', () => {
    const doc = new Doc();
    let a = 0;
    doc.edit('Draw', () => { a = doc.addAtom(0, 0, 6).id; doc.addBond(a, doc.addAtom(14.4, 0, 8).id, 1); });
    const atoms = new Set(doc.atoms.keys());
    const sig = descriptorSigNow(doc, { role: 'descriptors', atoms: [...atoms], show: ['formula'] } as never, atoms, undefined, []).sig;
    const marked = descriptorSigNow(doc, { role: 'descriptors', atoms: [...atoms], show: ['formula'], sig, problem: true } as never, atoms, undefined, []);
    expect(marked.current).toBe(true);
  });
});

describe('an SD record whose numbered repeat group cannot be drawn out', () => {
  it('is kept with no formula and no weight, and said once', () => {
    const b = fn('  fromMolfiles: async (mbs, notes, said = { stopped: \'\' }) => {');
    expect(b).toContain('const left = numberedLeft(d, [...d.atoms.keys()]);');
    expect(b).toContain("formula: generic || left ? '' : r.formula, mw: generic || left ? 0 : r.mw");
    expect(b).toContain('const numberedNote = numbered ?');
  });
});

describe('the journal check on a canvas slide', () => {
  it('finds what it found where it is on the canvas, and leaves a fix that would land elsewhere', () => {
    const view = fn('function canvasFigureView(');
    expect(view).toContain('const view = keyRect(key, deck.size);');
    expect(view).toContain('k: deck.size.w / Math.max(1e-6, view.x2 - view.x1)');
    expect(main).toContain('const sel = editor.touching(v ? where.map((r) => onCanvasAt(r, v)) : where);');
    expect(main).toContain('if (!canvasAsDrawn(canvasFigureView())) { flash(CANVAS_MOVED_WHY, 8000); return false; }');
  });
});

describe('a drawing whose own file type leaves something out', () => {
  // (through the namespace, so this file still loads on the code before the fix, where it is not exported)
  const drawingFileLoses = (d: Doc, ext: string): boolean => (ws as { drawingFileLoses?: (d: Doc, ext: string) => boolean }).drawingFileLoses!(d, ext);
  const drawn = (add: (d: Doc) => void): Doc => { const d = new Doc(); d.edit('draw', () => { d.addBond(d.addAtom(0, 0, 6).id, d.addAtom(14.4, 0, 6).id, 1); add(d); }); return d; };

  it('is told from one of structures alone, which every type keeps', () => {
    expect(drawingFileLoses(drawn(() => {}), 'mol')).toBe(false);
    // (a repeat bracket is kept as an SRU, so it is not something left out)
    expect(drawingFileLoses(drawn((d) => { d.addShape({ kind: 'bracket', bracket: 'square', x1: 0, y1: 10, x2: 0, y2: -10, repeat: 'n' }); }), 'mol')).toBe(false);
    // (a Chemweave or ChemDraw file keeps everything, so nothing is left out of one)
    expect(drawingFileLoses(drawn((d) => { d.addShape({ kind: 'rect', x1: 0, y1: 0, x2: 10, y2: 10 }); }), 'cdxml')).toBe(false);
  });

  it('is told by what it holds beyond them', () => {
    expect(drawingFileLoses(drawn((d) => { d.addShape({ kind: 'rect', x1: 0, y1: 0, x2: 10, y2: 10 }); }), 'mol')).toBe(true);
    expect(drawingFileLoses(drawn((d) => { d.addCaption({ x: 0, y: 30, runs: [{ text: 'Scheme 1' }] }); }), 'mol')).toBe(true);
    // (a Marvin or Ketcher file keeps text and straight arrows, and so loses neither)
    expect(drawingFileLoses(drawn((d) => { d.addCaption({ x: 0, y: 30, runs: [{ text: 'Scheme 1' }] }); }), 'mrv')).toBe(false);
  });

  it('is copied as a Chemweave file by Save Workspace, as a workbook read from a CSV file is', () => {
    const w = readFileSync('src/workspace.ts', 'utf8').replace(/\r\n/g, '\n');
    expect(w).toContain("const drawingLoses = (t.mode === 'drawing' || t.mode === 'design') && !t.book && !t.document && drawingFileLoses(this.docOf(t), extensionOf(t.name));");
    expect(w).toContain('const ext = t.wordInside ? DOCX.extension : drawingLoses ? SAVE_TYPES[t.mode][0].extension');
  });
});
