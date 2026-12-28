// A slide duplicated or pasted kept a ChemDraw file's stereo label that had been changed since.
import { describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { Deck } from '../src/deck/deck';
import { LiveStereo } from '../src/chem/live-stereo';
import { mirrorFileLabels } from '../src/chem/stereo';

function deck(): { host: Doc; d: Deck } {
  const host = new Doc(), d = Deck.blank(host);
  d.attach();
  let at = 0;
  host.edit('Draw', () => {
    const c = host.addAtom(0, 0);
    for (const [x, y] of [[14, 0], [-7, 12], [-7, -12]]) host.addBond(c.id, host.addAtom(x, y).id);
    at = c.id;
  });
  host.atoms.get(at)!.stereoLabel = { label: 'S', fromFile: true } as never;
  host.firstLabels = new Map([['a' + at, 'S']]);
  return { host, d };
}

describe('a copied slide', () => {
  it('keeps what was first read of its labels when duplicated', () => {
    const { host, d } = deck();
    const first = [...host.firstLabels!];
    d.duplicate();
    expect([...(d.docOf(1).firstLabels ?? [])]).toEqual(first);
  });

  it('keeps it when pasted', () => {
    const { host, d } = deck();
    const first = [...host.firstLabels!];
    d.pasteSlides(d.copySlides());
    expect([...(d.docOf(1).firstLabels ?? [])]).toEqual(first);
  });
});

/** A centre with a wedge and a file's label (S), with an engine that answers what the test says. */
async function labelled(say: () => string): Promise<{ host: Doc; at: number; live: LiveStereo; mirror: () => void }> {
  const host = new Doc();
  let at = 0;
  host.edit('Draw', () => {
    const c = host.addAtom(0, 0);
    for (const [x, y, z] of [[14, 0, 8], [-7, 12, 9], [-7, -12, 7]]) host.addBond(c.id, host.addAtom(x, y, z).id);
    at = c.id;
    host.updateBond([...host.bonds.keys()][0], { display: 'wedge' });
  });
  host.edit('Label', () => host.updateAtom(at, { stereoLabel: { text: '(S)', fromFile: true } as never }));
  const live = new LiveStereo(host, async (jobs) => jobs.map(() => ({ ok: true, atoms: [0, 1, 2, 3].map((i) => [i, say()]), bonds: [] }) as never));
  host.stereo = live;
  await live.update();
  const mirror = (): void => {
    host.edit('Mirror', () => {
      for (const a of [...host.atoms.values()]) host.updateAtom(a.id, { x: -a.x });
      const ids = new Set(host.atoms.keys());
      mirrorFileLabels(host, ids, ids, () => true);
    });
  };
  return { host, at, live, mirror };
}

describe('a ChemDraw label mirrored with its structure', () => {
  it('is still the file’s, also before the new answer is in, and the unmirrored one again after undo', async () => {
    let answer = 'S';
    const { host, at, live, mirror } = await labelled(() => answer);
    expect([live.atom(at), live.asFirst('a', at)]).toEqual(['S', true]);
    mirror();
    expect(host.atoms.get(at)!.stereoLabel!.text).toBe('(R)');
    answer = 'R';
    const coming = live.update();
    live.asFirst('a', at);
    await coming;
    expect(live.asFirst('a', at)).toBe(true);
    host.undo();
    answer = 'S';
    await live.update();
    expect(live.asFirst('a', at)).toBe(true);
  });

  it('stays void when an edit had made it so', async () => {
    let answer = 'S';
    const { host, at, live, mirror } = await labelled(() => answer);
    expect(live.asFirst('a', at)).toBe(true);
    host.edit('Change', () => host.updateBond([...host.bonds.keys()][0], { display: 'hash' }));
    answer = 'R';
    await live.update();
    expect(live.asFirst('a', at)).toBe(false);
    mirror();
    answer = 'S';
    await live.update();
    expect(live.asFirst('a', at)).toBe(false);
  });
});
