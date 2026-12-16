// @vitest-environment jsdom
// Hidden structures (a ChemDraw object hidden in the Selection Pane) stay in written files: only
// whole-drawing canvas commands, Find Structure in Files and Add Numbered leave them out (follow-up
// to coordinators #1237; outside review of PR #1202).
import { describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { docToScene, writeKetFile, writeMrvFile } from '../src/io/chem-formats';
import { schemeItems, plainMeasure, reactionSteps } from '../src/chem/reaction';
import { foundIn, structuresIn } from '../src/library/structures';

const PROG = 'ChemDraw.Document.6.0';

/** A zigzag propane at (x, y); `hidden`: part of a ChemDraw object hidden in the Selection Pane. */
function propane(doc: Doc, x: number, y: number, hidden: boolean): number[] {
  const L = doc.style.bondLength;
  const ids: number[] = [];
  doc.edit('Draw', () => {
    const a = doc.addAtom(x, y), b = doc.addAtom(x + L * 0.87, y - L / 2), c = doc.addAtom(x + L * 1.74, y);
    doc.addBond(a.id, b.id); doc.addBond(b.id, c.id);
    ids.push(a.id, b.id, c.id);
    if (hidden) for (const id of ids) doc.updateAtom(id, { ole: { id: 1, prog: PROG, hidden: true } });
  });
  return ids;
}

describe('files keep a hidden structure', () => {
  it('writes a hidden structure into MRV and KET files beside a shown one', () => {
    const doc = new Doc();
    propane(doc, 0, 0, false);
    propane(doc, 200, 0, true);
    expect(docToScene(doc).scene.mols).toHaveLength(2);
    expect((writeKetFile(doc).text.match(/"type":\s*"molecule"/g) ?? []).length).toBe(2);
    expect((writeMrvFile(doc).text.match(/<molecule\b/g) ?? []).length).toBe(2);
  });

  it('leaves a hidden structure out of the structures Find Structure in Files and Add Numbered use', () => {
    const doc = new Doc();
    const shown = propane(doc, 0, 0, false);
    propane(doc, 200, 0, true);
    expect(structuresIn(doc).map((s) => s.atoms.sort((a, b) => a - b))).toEqual([shown]);
  });

  it('leaves a hidden counterion grouped with a shown cation out of a Find Structure hit', () => {
    // (a methylammonium CH₃NH₃⁺ grouped with a bromide Br⁻ hidden in the Selection Pane)
    const doc = new Doc();
    let c = 0, n = 0, br = 0;
    doc.edit('Draw', () => {
      const a = doc.addAtom(0, 0, 6), b = doc.addAtom(14, 0, 7, { charge: 1 }), x = doc.addAtom(60, 0, 35, { charge: -1 });
      doc.addBond(a.id, b.id);
      c = a.id; n = b.id; br = x.id;
      for (const id of [c, n, br]) doc.updateAtom(id, { grp: 1 });
      doc.updateAtom(br, { ole: { id: 1, prog: PROG, hidden: true } });
    });
    const hits = foundIn(doc, { kind: 'drawing' } as Parameters<typeof foundIn>[1]);
    expect(hits.map((h) => [...h.atoms].sort((p, q) => p - q))).toEqual([[c, n].sort((p, q) => p - q)]);
  });

  it('still leaves the hidden structure out of the scheme items canvas commands use', () => {
    const doc = new Doc();
    propane(doc, 0, 0, false);
    propane(doc, 200, 0, true);
    const m = plainMeasure(doc);
    expect(schemeItems(doc, m)).toHaveLength(1);
    expect(schemeItems(doc, m, { keepHidden: true })).toHaveLength(2);
  });

  it('reads a hidden reaction arrow as a step for a file', () => {
    const doc = new Doc();
    propane(doc, 0, 0, false);
    propane(doc, 200, 0, false);
    doc.edit('Arrow', () => doc.addArrow({ tail: { x: 60, y: -5 }, head: { x: 180, y: -5 }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5, hidden: true }));
    const m = plainMeasure(doc);
    const items = schemeItems(doc, m, { keepHidden: true });
    expect(reactionSteps(doc, items)).toHaveLength(0);
    expect(reactionSteps(doc, items, { keepHidden: true })).toHaveLength(1);
  });
});
