// A label read from a ChemDraw file stays dropped on a drawing outside the window whose wedge was removed.
import { describe, expect, it } from 'vitest';
import { Doc, frozenStereo } from '../src/model';
import { setStereoEngine } from '../src/chem/off-screen-stereo';

describe('a file’s label on a drawing outside the window with its only wedge removed', () => {
  it('is not shown as still the file’s', () => {
    setStereoEngine(async (jobs) => jobs.map(() => ({ ok: true, atoms: [], bonds: [] })));
    const d = new Doc();
    let at = 0;
    d.edit('Draw', () => {
      const c = d.addAtom(0, 0);
      for (const [x, y, z] of [[14, 0, 8], [-7, 12, 9], [-7, -12, 7]]) d.addBond(c.id, d.addAtom(x, y, z).id);
      at = c.id;
    });
    d.atoms.get(at)!.stereoLabel = { label: 'S', fromFile: true } as never;
    d.firstLabels = new Map([['a' + at, 'S']]);
    const kept = frozenStereo(Doc.offScreenStereo!(d), [at], []);
    expect(kept?.asFirst!('a', at)).toBe(false);
    setStereoEngine(null);
  });
});
