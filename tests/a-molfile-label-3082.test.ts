// @vitest-environment jsdom
//
// A label between two bonds (CO2, CONH) read from a Molfile is shown turned round after a flip (O2C), as one drawn here is: it stayed CO2 with its two
// bonds crossed over it, which reads as the reverse ester. no source needed: each drawing is compared with the one it was written from.

import { describe, expect, it } from 'vitest';
import { drawingOfMany, structures } from '../src/cli/ops';
import { labelBridge, shownTurned } from '../src/chem/diatomic-bridge';
import { mirrorX, snapshot, transform } from '../src/editor/arrange';
import { addMolfile, readMolfile, sceneToDoc, writeMolFile } from '../src/io/chem-formats';
import { plainMeasure } from '../src/chem/reaction';
import { Doc } from '../src/model';

const inchi = async (doc: Doc): Promise<string> => (await structures(doc)).map((x) => x.inchi).join('\n');

describe('a label between two bonds in a Molfile', () => {
  it('is shown with its text the way its bonds are, as read and once flipped', async () => {
    for (const label of ['CO2', 'CONH', 'SO2NH', 'OCH2']) for (const v3000 of [false, true]) for (const how of ['opened', 'pasted']) for (const mirrored of [false, true]) {
      const { doc } = await drawingOfMany([{ text: 'FCCCCl', kind: 'smiles' }]), at = [...doc.atoms.keys()][2], flip = (d: Doc) => d.edit('Flip', () => transform(d, snapshot(d, { atoms: new Set(d.atoms.keys()), captions: new Set(), bonds: new Set(d.bonds.keys()), arrows: new Set(), shapes: new Set() }, plainMeasure), mirrorX(0), true));
      doc.edit('Label', () => doc.updateAtom(at, { label }));
      if (mirrored) flip(doc);
      const was = await inchi(doc), text = writeMolFile(doc, 'Example', { v3000 }).text, name = `${label} ${v3000} ${how} ${mirrored}`;
      let read = new Doc();
      if (how === 'opened') read = sceneToDoc({ mols: [readMolfile(text)!], arrows: [], pluses: [], texts: [] }, doc.style).doc;
      else read.edit('Paste', () => { addMolfile(read, text, 0, 0); });
      for (const then of ['as read', 'flipped', 'flipped back']) {
        if (then !== 'as read') flip(read);
        const a = [...read.atoms.values()].find((x) => x.label)!;
        expect(await inchi(read), `${name} ${then}`).toBe(was);
        // (the bond at the first letter of its text goes to the left, or to the right where the text is turned round)
        const b = read.bonds.get(labelBridge(read, a)!.left!)!, first = read.atoms.get(b.a1 === a.id ? b.a2 : b.a1)!;
        expect(first.x < a.x, `${name} ${then} shown`).toBe(!shownTurned(read, a));
      }
    }
  });
  it('keeps its bond at the last character of its text until it is flipped, so that the bond does not cross the text', async () => {
    const { doc } = await drawingOfMany([{ text: 'FCCCCl', kind: 'smiles' }]), at = [...doc.atoms.keys()][2];
    doc.edit('Label', () => { [...doc.atoms.keys()].forEach((id, i) => doc.updateAtom(id, { x: 100 + i * 20, y: 100 })); doc.updateAtom(at, { label: 'CO2' }); });
    const read = sceneToDoc({ mols: [readMolfile(writeMolFile(doc, 'Example', { v3000: false }).text)!], arrows: [], pluses: [], texts: [] }, doc.style).doc;
    const a = [...read.atoms.values()].find((x) => x.label)!, ends = () => (read.adj.get(a.id) ?? []).map((bid) => { const b = read.bonds.get(bid)!; return b.a1 === a.id ? b.beginAttach : b.endAttach; }).filter((x) => x !== undefined);
    expect(ends()).toEqual([2]);
    read.edit('Flip', () => transform(read, snapshot(read, { atoms: new Set(read.atoms.keys()), captions: new Set(), bonds: new Set(read.bonds.keys()), arrows: new Set(), shapes: new Set() }, plainMeasure), mirrorX(0), true));
    expect([ends(), shownTurned(read, read.atoms.get(a.id)!)]).toEqual([[], true]);
  });
});
