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

describe('descriptors that could not be calculated again', () => {
  it('say why instead of keeping the numbers of the structure as it was', () => {
    const b = fn('async function refreshDescriptors(');
    expect(b).toContain('const { r, refused, ex, why, polymer, whole } = await weighed(atoms, groups);');
    expect(b).toContain('runs: [{ ...look, text: why }]');
    expect(b).toContain('problem: true');
    // (and the numbers come back, with the mark taken off, once the structure can be weighed again)
    expect(b).toContain('problem: undefined');
    // (the signature is left as it was, so a reason is never the last word on a structure)
    expect(b).not.toContain('sig, problem: true');
    // (the engine's own reason is carried out of weighed for it)
    // (an engine that stopped is no answer about the structure: asked again, and never written under it)
    expect(fn('async function weighed(')).toContain('refused: !!r && !r.engineFailed');
    expect(fn('async function weighed(')).toContain('why: r?.engineFailed ? undefined : r?.error');
    expect(fn('async function weighed(')).toContain('const noAnswer = !!w?.r.engineFailed ||');
    // (and a box showing a reason is looked at again, though the structure is as it was)
    expect(b).toContain('if (!atoms.size || (current && !a.problem)) {');
    // (and what was remembered about a structure that could not be weighed is dropped once its
    // numbers are its own again, as Undo can put them back)
    expect(b).toContain('if (atoms.size) descriptorFailed.get(doc.contentsKey)?.delete(c.id);');
  });

  it('are calculated again by the signature, which the mark does not change', () => {
    const doc = new Doc();
    let a = 0;
    doc.edit('Draw', () => { a = doc.addAtom(0, 0, 6).id; doc.addBond(a, doc.addAtom(14.4, 0, 8).id, 1); });
    const atoms = new Set(doc.atoms.keys());
    const sig = descriptorSigNow(doc, { role: 'descriptors', atoms: [...atoms], show: ['formula'] } as never, atoms, undefined, []).sig;
    const marked = descriptorSigNow(doc, { role: 'descriptors', atoms: [...atoms], show: ['formula'], sig, problem: true } as never, atoms, undefined, []);
    expect(marked.current).toBe(true);
  });
});

describe('an SD record with a numbered repeat group', () => {
  it('is weighed drawn out, and left out where it cannot be drawn out', () => {
    const b = fn('  fromMolfiles: async (mbs, notes, said = { stopped: \'\' }) => {');
    // (the record drawn out, as the Analysis panel weighs it, weighed again in its place)
    expect(b).toContain('const weighAs = docs.map((d, i) => (d && !left[i] && hasNumbered(d, [...d.atoms.keys()], groupsOf[i]) ? saltMolfile(d, { atoms: [...d.atoms.keys()], ions: [] }, false, undefined, undefined, repeatGroups(d), madeOut[i]) : null));');
    expect(b).toContain('const rw = await weighMolfiles(again.map((x) => x.mb), said);');
    // (and one whose group can't be drawn out is left out, as such a structure in a drawing is)
    expect(b).toContain('const left = docs.map((d, i) => !!d && (refused[i] || leftNumbered(madeOut[i], groupsOf[i], d.atoms.keys())');
    expect(b).toContain('if (!r || !d || left[i]) return null;');
    // (counted as the structures Add Selected leaves out are, so it is said once and in the same words)
    expect(b).toContain("said.repeats = (said.repeats ?? 0) + left.filter(Boolean).length;");
  });
});

describe('the journal check on a canvas slide', () => {
  it('finds what it found where it is on the canvas, and leaves a fix that would land elsewhere', () => {
    // (the window the page it checked was drawn through, which the page itself says, not a guess at the keyframe)
    expect(main).toContain('figureView = viewOfPart(at.part, deck.size);');
    expect(fn('function viewOfPart(')).toContain('k: size.w / Math.max(1e-6, v.x2 - v.x1)');
    expect(main).toContain('const at = v ? mine.map((r) => onCanvasAt(r, v)) : mine;');
    expect(main).toContain('const sel = editor.touching(at);');
    expect(main).toContain('editor.touchesHeld(at)');
    // (and a fix that would land elsewhere is left to be made on the canvas, with the reason it would)
    expect(main).toContain('if (!canvasAsDrawn(figureView)) { flash(figureView?.moved ? CANVAS_MOVED_WHY : CANVAS_WINDOW_WHY, 8000); return false; }');
  });

  it('is told which window a keyframe page was drawn through, and whether its parts had moved', () => {
    const ce = readFileSync('src/deck/canvas-export.ts', 'utf8').replace(/\r\n/g, '\n');
    expect(ce).toContain('part: { uid, index: 0, count: 0, key: stop.key, view: keyRect(k, size), moved: !!(shifts.length || first.held.length)');
    // (and they are worked out for the figure check, not written to a PowerPoint file)
    expect(readFileSync('src/io/pptx-write.ts', 'utf8')).toContain('const { keep, view: _view, moved: _moved, ...where } = s.part;');
    expect(main).toContain('doc: x.doc, part: x.part }));');
  });
});

describe('a drawing whose own file type leaves something out', () => {
  // (through the namespace, so this file still loads on the code before the fix, where it is not exported)
  const drawingFileLoses = (d: Doc, ext: string, ketJson = false): boolean => (ws as { drawingFileLoses?: (d: Doc, ext: string, k?: boolean) => boolean }).drawingFileLoses!(d, ext, ketJson);
  const drawn = (add: (d: Doc) => void): Doc => { const d = new Doc(); d.edit('draw', () => { d.addBond(d.addAtom(0, 0, 6).id, d.addAtom(14.4, 0, 6).id, 1); add(d); }); return d; };

  /** The two brackets of a repeat group round the structure drawn below, the right one labeled. */
  const bracket = (d: Doc, repeat?: string) => {
    d.addShape({ kind: 'bracket', bracket: 'square', x1: -5, y1: 10, x2: -5, y2: -10 });
    d.addShape({ kind: 'bracket', bracket: 'square', x1: 20, y1: -10, x2: 20, y2: 10, ...(repeat ? { repeat } : {}) });
  };
  const arrow = (d: Doc, extra: Record<string, unknown> = {}) => { d.addArrow({ tail: { x: 0, y: 40 }, head: { x: 40, y: 40 }, ...extra }); };

  it('is told from one of structures alone, which every type keeps', () => {
    expect(drawingFileLoses(drawn(() => {}), 'mol')).toBe(false);
    // (a labeled repeat group is kept as an SRU by the files that write repeat units)
    expect(drawingFileLoses(drawn((d) => bracket(d, 'n')), 'mol')).toBe(false);
    // (a Chemweave or ChemDraw file keeps everything, so nothing is left out of one)
    expect(drawingFileLoses(drawn((d) => { d.addShape({ kind: 'rect', x1: 0, y1: 0, x2: 10, y2: 10 }); }), 'cdxml')).toBe(false);
  });

  it('is told by what it holds beyond them', () => {
    expect(drawingFileLoses(drawn((d) => { d.addShape({ kind: 'rect', x1: 0, y1: 0, x2: 10, y2: 10 }); }), 'mol')).toBe(true);
    expect(drawingFileLoses(drawn((d) => { d.addCaption({ x: 0, y: 30, runs: [{ text: 'Scheme 1' }] }); }), 'mol')).toBe(true);
    // (a Marvin or Ketcher file keeps text and straight arrows; a ChemDoodle file keeps neither text nor brackets)
    expect(drawingFileLoses(drawn((d) => { d.addCaption({ x: 0, y: 30, runs: [{ text: 'Scheme 1' }] }); }), 'mrv')).toBe(false);
    expect(drawingFileLoses(drawn((d) => { d.addCaption({ x: 0, y: 30, runs: [{ text: 'Scheme 1' }] }); }), 'json')).toBe(true);
    expect(drawingFileLoses(drawn((d) => bracket(d, 'n')), 'cml')).toBe(true);
    // (a bracket that repeats nothing is written by none of them)
    expect(drawingFileLoses(drawn((d) => bracket(d)), 'mol')).toBe(true);
    // (an arrow bent or glued to a structure is passed over by every writer, straight arrows or not)
    expect(drawingFileLoses(drawn((d) => arrow(d)), 'ket')).toBe(false);
    expect(drawingFileLoses(drawn((d) => arrow(d, { sweep: 0.4 })), 'ket')).toBe(true);
    expect(drawingFileLoses(drawn((d) => arrow(d)), 'mol')).toBe(true);
    // (an RXN file holds one reaction step: more arrows than one, or an arrow with no reaction to
    // write, which the writer refuses, are both something the file can't be given)
    expect(drawingFileLoses(drawn((d) => arrow(d)), 'rxn')).toBe(true);
    expect(drawingFileLoses(drawn((d) => { arrow(d); arrow(d, { tail: { x: 0, y: 80 }, head: { x: 40, y: 80 } }); }), 'rxn')).toBe(true);
  });

  it('is copied as a .cdxml file by Save Workspace, as a workbook read from a CSV file is copied as a workbook', () => {
    const w = readFileSync('src/workspace.ts', 'utf8').replace(/\r\n/g, '\n');
    expect(w).toContain("const drawingLoses = t.mode === 'drawing' && !t.book && !t.document && drawingFileLoses(this.docOf(t), extensionOf(t.name), !!t.ketJson);");
    expect(w).toContain('const ext = t.wordInside ? DOCX.extension : drawingLoses ? SAVE_TYPES[t.mode][0].extension');
  });
});
