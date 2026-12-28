// A structure hidden in the drawing (a ChemDraw object from PowerPoint hidden in the Selection Pane)
// is not told by the command line or written into a picture's alt text.
import { describe as suite, it, expect } from 'vitest';
import { Doc } from '../src/model';
import { describe, captionTexts } from '../src/cli/ops';
import { drawingSmilesWith } from '../src/io/office-options';

/** Ethane, and a second ethane that is hidden. */
function two(): Doc {
  const d = new Doc();
  d.edit('Draw', () => {
    d.addBond(d.addAtom(0, 0).id, d.addAtom(14, 0).id);
    const c = d.addAtom(100, 0), o = d.addAtom(114, 0);
    d.addBond(c.id, o.id);
    for (const a of [c, o]) a.ole = { id: 1, hidden: true } as never;
  });
  return d;
}

suite('a hidden structure', () => {
  it('is left out of alt text', async () => {
    const seen: string[] = [];
    await drawingSmilesWith(two(), async (mb) => { seen.push(mb); return 'CC'; });
    expect(seen).toHaveLength(1);
    // (the molfile's counts line: two atoms and one bond, the hidden pair left out)
    expect(seen[0]).toMatch(/^  2  1  0/m);
  });
  it('is left out of what the command line reads, and counted', async () => {
    const got = await describe({ name: 'x', doc: two() });
    expect(got.structures.map((s) => s.structure)).toEqual([1]);
    expect(got.hiddenStructures).toBe(1);
    expect(got.counts.atoms).toBe(2);
    const d = two();
    d.edit('Text', () => { d.addCaption({ x: 0, y: 40, runs: [{ text: 'shown' }] } as never); d.addCaption({ x: 0, y: 60, runs: [{ text: 'concealed' }] } as never).hidden = true; });
    expect(captionTexts(d)).toEqual(['shown']);
  });
});
