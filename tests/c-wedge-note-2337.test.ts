// A wedge that a molfile leaves out is said (coordinators issue 2337). Drawings are made here.
import { describe, expect, it, vi } from 'vitest';
import { Doc } from '../src/model';
import { toMolfile } from '../src/chem/molfile';
import { molExportNotes, writeMolFile } from '../src/io/chem-formats';

vi.mock('../src/fonts', () => ({ FONT_GROUPS: [] }));

/** CHMe (or another label) with a wedge to N and a bond to O, `deg` apart. */
const drawn = (label: string, deg: number): Doc => {
  const doc = new Doc(), t = (deg * Math.PI) / 180;
  doc.edit('Draw', () => {
    const id = doc.addAtom(0, 0, 6, { label }).id;
    doc.addBond(id, doc.addAtom(14.4, 0, 7).id, 1, 'wedge');
    doc.addBond(id, doc.addAtom(14.4 * Math.cos(t), 14.4 * Math.sin(t), 8).id, 1);
  });
  return doc;
};
const said = (doc: Doc) => { const ex = toMolfile(doc, doc.atoms.keys(), '', { files: true }); expect(writeMolFile(doc).notes).toEqual(molExportNotes(ex)); return ex.wedgesUnsaid ?? 0; };

describe('A wedge at a label that a molfile has as a plain bond', () => {
  it('is said where the label\'s two bonds are in a straight line', () => {
    // no source needed: how many wedges the drawing has that the file has not
    for (const label of ['CHMe', 'CHOH']) expect([label, said(drawn(label, 180)), said(drawn(label, 120))]).toEqual([label, 1, 0]);
  });
});
