// Medium findings from coordination batch #810: the command line.
import { describe, it, expect } from 'vitest';
import { Doc } from '../src/model';
import { textRuns } from '../src/chem/arrow-text';
import { structures, writeDrawing } from '../src/cli/ops';

describe('chemweave info', () => {
  it('assigns a salt to its cation when the counterion comes first, without shifting later facts', async () => {
    const d = new Doc();
    let chloride = 0, sodium = 0, carbon = 0;
    d.edit('Draw', () => {
      // Sodium chloride, PubChem CID 5234. Methane, PubChem CID 297.
      chloride = d.addAtom(0, 0, 17, { charge: -1, grp: 1 }).id;
      sodium = d.addAtom(20, 0, 11, { charge: 1, grp: 1 }).id;
      carbon = d.addAtom(60, 0, 6).id;
    });
    const rows = new Map<number, number>();
    const facts = await structures(d, rows);
    expect(rows.has(chloride)).toBe(false);
    expect(rows.get(sodium)).toBe(0);
    expect(rows.get(carbon)).toBe(1);
    // Sodium chloride, PubChem CID 5234. Methane, PubChem CID 297.
    expect(facts[rows.get(sodium)!].formula).toBe('ClNa');
    expect(facts[rows.get(carbon)!].formula).toBe('CH4');
  });

  it('counts a counterion written as text and grouped with its cation, as the Analysis panel does', async () => {
    // tetramethylammonium drawn, with "BF4−" typed beside it and grouped with it
    const doc = new Doc();
    doc.edit('draw', () => {
      const n = doc.addAtom(100, 100, 7, { charge: 1, grp: 1 });
      for (const [dx, dy] of [[14, 0], [-14, 0], [0, 14], [0, -14]]) doc.addBond(n.id, doc.addAtom(100 + dx, 100 + dy, 6, { grp: 1 }).id);
      doc.addCaption({ x: 140, y: 100, runs: textRuns('BF4−'), justify: 'left', grp: 1 });
    });
    const [s] = await structures(doc);
    // Tetramethylammonium tetrafluoroborate, C4H12BF4N, MW 160.95, neutral (PubChem CID 12621)
    expect(s.formula).toBe('C4H12BF4N');
    expect(s.charge).toBe(0);
    expect(s.mw).toBeCloseTo(160.95, 1);
  });

  it('counts a grouped counterion once, with the charged structure only', async () => {
    // the same salt, with a methane drawn in the same group: CH4 stays CH4 (PubChem CID 297)
    const doc = new Doc();
    doc.edit('draw', () => {
      doc.addAtom(20, 100, 6, { grp: 1 });
      const n = doc.addAtom(100, 100, 7, { charge: 1, grp: 1 });
      for (const [dx, dy] of [[14, 0], [-14, 0], [0, 14], [0, -14]]) doc.addBond(n.id, doc.addAtom(100 + dx, 100 + dy, 6, { grp: 1 }).id);
      doc.addCaption({ x: 140, y: 100, runs: textRuns('BF4−'), justify: 'left', grp: 1 });
    });
    const got = (await structures(doc)).map((s) => s.formula).sort();
    expect(got).toEqual(['C4H12BF4N', 'CH4']);
  });

  it('counts a grouped counterion with a cation whose charge is written in its label (NMe3+)', async () => {
    // tetramethylammonium drawn as a methyl and an "NMe3+" label, with "BF4−" typed and grouped: C4H12BF4N (PubChem CID 12621)
    const doc = new Doc();
    doc.edit('draw', () => {
      const n = doc.addAtom(100, 100, 7, { label: 'NMe3+', grp: 1 });
      doc.addBond(n.id, doc.addAtom(86, 100, 6, { grp: 1 }).id);
      doc.addCaption({ x: 140, y: 100, runs: textRuns('BF4−'), justify: 'left', grp: 1 });
    });
    const [s] = await structures(doc);
    expect(s.formula).toBe('C4H12BF4N');
    expect(s.charge).toBe(0);
  });

  it('counts drawn ions grouped together as one salt: two Na⁺ with one SO₄²⁻ is Na₂SO₄', async () => {
    // sodium sulfate, Na2O4S, neutral (PubChem CID 24436)
    const doc = new Doc();
    doc.edit('draw', () => {
      doc.addAtom(0, 100, 11, { charge: 1, grp: 1 });
      doc.addAtom(30, 100, 11, { charge: 1, grp: 1 });
      const s = doc.addAtom(100, 100, 16, { grp: 1 });
      for (const [dx, dy, q] of [[14, 0, -1], [-14, 0, -1], [0, 14, 0], [0, -14, 0]]) {
        const o = doc.addAtom(100 + dx, 100 + dy, 8, { grp: 1, ...(q ? { charge: q } : {}) });
        doc.addBond(s.id, o.id, q ? 1 : 2);
      }
    });
    const got = await structures(doc);
    expect(got.map((x) => x.formula)).toEqual(['Na2O4S']);
    expect(got[0].charge).toBe(0);
  });
});

describe('chemweave convert to SVG', () => {
  const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAYAAAD0In+KAAAAEUlEQVR4nGP4z8DwHwQZGBgYAD7mA/1jP8qhAAAAAElFTkSuQmCC';
  it('leaves out a cropped picture, saying so, rather than writing it whole under a clip', async () => {
    const doc = new Doc();
    doc.edit('pics', () => {
      doc.addShape({ kind: 'picture', x1: 0, y1: 0, x2: 50, y2: 30, src: PNG, px: { w: 2, h: 1 }, crop: { l: 0.5, t: 0, r: 0, b: 0 } } as never);
      doc.addShape({ kind: 'picture', x1: 100, y1: 0, x2: 150, y2: 30, src: PNG, px: { w: 2, h: 1 } } as never);
    });
    const w = await writeDrawing({ name: 'Example', doc }, 'svg');
    const svg = String(w.data);
    expect(svg.split('<image').length - 1).toBe(1);
    expect(w.notes.join(' ')).toMatch(/1 cropped picture was left out of the SVG file/);
  });
});
