// The record of what a ChemDraw file's R/S label first meant goes with its drawing when a slide is
// swapped out, so a configuration changed here never shows the file's old label again.
import { describe, it, expect } from 'vitest';
import { Doc } from '../src/model';
import { LiveStereo } from '../src/chem/live-stereo';

describe('a file’s stereo label after the slide is switched', () => {
  it('stays dropped once the configuration was changed', async () => {
    const d = new Doc();
    let at = 0;
    d.edit('Draw', () => {
      const c = d.addAtom(0, 0);
      for (const [x, y, z] of [[14, 0, 8], [-7, 12, 9], [-7, -12, 7]]) d.addBond(c.id, d.addAtom(x, y, z).id, 1, z === 8 ? 'wedge' : 'solid');
      at = c.id;
    });
    d.atoms.get(at)!.stereoLabel = { label: 'S', fromFile: true } as never;
    let says = 'S';
    const live = new LiveStereo(d, async (jobs) => jobs.map(() => ({ ok: true, atoms: [[0, says]] as [number, string][], bonds: [] })));
    d.stereo = live;
    await live.update();
    expect(live.asFirst('a', at)).toBe(true);
    // (the wedge is changed: the rules now say R, whatever the file said)
    says = 'R';
    d.edit('Flip', () => { const a = d.atoms.get(at)!; d.updateAtom(at, { x: a.x + 1 }); });
    await live.update();
    expect(live.asFirst('a', at)).toBe(false);
    const slot = new Doc();
    d.swap(slot);
    await live.update();
    d.swap(slot);
    await live.update();
    expect(live.asFirst('a', at)).toBe(false);
  });
});
