// @vitest-environment jsdom
//
// R and S beside a coordinated phosphorus: which metals are counted, what the free ligand's letter is worked out from, and that
// neither changes the other centers or brings back a label from a file that an edit made wrong.
import { createRequire } from 'node:module';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { LiveStereo, type StereoRunner } from '../src/chem/live-stereo';
import { metalCounted } from '../src/chem/held-ligand';
import { setStereoEngine, stereoReady } from '../src/chem/off-screen-stereo';
import { atomStereoText, donorStereo, stereoTags } from '../src/chem/stereo';
import { Doc, type BondDisplay } from '../src/model';

vi.mock('../src/fonts', () => ({ FONT_GROUPS: [] }));

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);
afterEach(() => { donorStereo.free = false; setStereoEngine(null); });
const run: StereoRunner = async (jobs) => jobs.map((j) => stereoTags(RDKit, j.molblock, j.skip, undefined, j.generic));

/** An atom or a label joined to `from`, 20 from it at `at` degrees counterclockwise from the right. */
function put(doc: Doc, from: number, is: number | string, at: number, display: BondDisplay = 'solid'): number {
  const p = doc.atoms.get(from)!, x = p.x + 20 * Math.cos(at * Math.PI / 180), y = p.y - 20 * Math.sin(at * Math.PI / 180);
  const id = typeof is === 'number' ? doc.addAtom(x, y, is).id : doc.addAtom(x, y, 6, { label: is }).id;
  doc.addBond(from, id, 1, display);
  return id;
}
/** What is drawn, and the atom to ask about. */
function drawn(z: number, more: (doc: Doc, center: number) => void): { doc: Doc; id: number; live: LiveStereo } {
  const doc = new Doc(), id = doc.edit('Draw', () => { const c = doc.addAtom(0, 0, z).id; more(doc, c); return c; }), live = new LiveStereo(doc, run);
  doc.stereo = live;
  return { doc, id, live };
}
const phosphine = (metal: string | number, display: BondDisplay = 'dative') => drawn(15, (doc, p) => { put(doc, p, 6, 90, 'wedge'); put(doc, p, 'Ph', 30); put(doc, p, 'Et', 150); put(doc, p, metal, 270, display); });

describe('R and S at and beside a coordinated phosphorus', () => {
  it('counts a metal wherever its label has it', async () => {
    // (by hand: the metal, phenyl, ethyl, methyl, the methyl in front: counterclockwise seen from the front, R. On its own phenyl, ethyl, methyl, lone pair: S)
    for (const label of ['PdCl', 'ClPd', 'PdCl2', 'Cl2Pd', 'ClAu', 'Cl3Rh']) for (const bond of ['dative', 'solid'] as const) {
      const { doc, id, live } = phosphine(label, bond);
      await live.update();
      expect(`${live.atom(id)}${metalCounted(doc, id)}`, `${label} ${bond}`).toBe(`R (${label.replace(/Cl\d?/, '')} counted; free ligand S)`);
    }
  });

  it('ranks the groups of every other center with the metal on, whichever letter the phosphorus has', async () => {
    for (const bond of ['solid', 'dative'] as const) {
      const { doc, id, live } = drawn(6, (d, c) => {
        put(d, c, 6, 90, 'wedge');
        const p = put(d, c, 15, 330), q = put(d, c, 15, 210);
        for (const at of [30, 270]) put(d, p, 6, at);
        put(d, p, 'AuCl', 330, bond);
        for (const at of [150, 270]) put(d, put(d, q, 6, at), 6, at + 30);
      });
      // (by hand: the P on gold (Au, C, C), the other P (C, C, lone pair), methyl, H behind: clockwise, R. By the free ligand PEt2 would come before PMe2, S)
      for (const free of [false, true, false]) {
        donorStereo.free = free;
        await live.redo();
        expect(live.atom(id), `${bond} ${free}`).toBe('R');
      }
      doc.edit('Show', () => doc.updateAtom(id, { showStereo: true }));
      donorStereo.free = true;
      doc.stereo = null;
      setStereoEngine(run);
      await stereoReady([doc]);
      expect(doc.stereo!.atom(id)).toBe('R');
      setStereoEngine(null);
    }
  });

  it('does not bring back a file’s label that an edit made wrong when the setting is changed and changed back', async () => {
    const { doc, id, live } = phosphine(46), text = () => atomStereoText(doc.atoms.get(id)!, live);
    doc.edit('Label', () => doc.updateAtom(id, { stereoLabel: { text: '(R)', fromFile: true } }));
    await live.update();
    expect(text()).toBe('(R)');
    donorStereo.free = true;
    await live.redo();
    doc.edit('Turn over', () => { for (const b of [...doc.bonds.values()]) if (b.display === 'wedge') doc.updateBond(b.id, { display: 'hashWedge' }); });
    await live.update();
    donorStereo.free = false;
    await live.redo();
    // (no source needed: a hash for the wedge turns the R of the file over)
    expect([live.atom(id), text()]).toEqual(['S', '(S)']);
    doc.undo();
    await live.update();
    expect(text()).toBe('(R)');
  });

  it('does not show a file’s label edited before the setting was changed', async () => {
    const { doc, id, live } = phosphine(46), text = () => atomStereoText(doc.atoms.get(id)!, live);
    doc.edit('Label', () => doc.updateAtom(id, { stereoLabel: { text: '(R)', fromFile: true } }));
    await live.update();
    expect(text()).toBe('(R)');
    doc.edit('Turn over', () => { for (const b of [...doc.bonds.values()]) if (b.display === 'wedge') doc.updateBond(b.id, { display: 'hashWedge' }); });
    await live.update();
    expect(text()).toBe('(S)');
    // (no source needed: the free ligand of the turned drawing has the letter the file gave the other one with its metal; it is worked out now, not the file's)
    donorStereo.free = true;
    await live.redo();
    expect([live.atom(id), live.asFirst('a', id)]).toEqual(['R', false]);
    donorStereo.free = false;
    await live.redo();
    expect(text()).toBe('(S)');
  });

  it('takes the ligand off its own metal only', async () => {
    const { doc, id, live } = drawn(15, (d, p) => {
      put(d, p, 6, 90, 'wedge');
      put(d, p, 46, 270, 'dative');
      for (const [at, on] of [[30, 'BH3'], [150, null]] as const) {
        const q = put(d, put(d, put(d, p, 6, at), 6, at), 15, at);
        put(d, q, 6, at + 60); put(d, q, 6, at - 60);
        if (on) put(d, q, on, at, 'dative');
      }
    });
    await live.update();
    // (by hand: Pd, the arm with the borane (B, C, C at its phosphorus), the other arm (C, C, lone pair), methyl in front: R. Without Pd the two arms, methyl, lone pair: S)
    expect(`${live.atom(id)}${metalCounted(doc, id)}`).toBe('R (Pd counted; free ligand S)');
    donorStereo.free = true;
    await live.redo();
    expect(live.atom(id)).toBe('S');
  });

  it('has the free ligand’s letter where the only wedge is on the bond to the metal', async () => {
    // (by hand: aluminum and the like, phenyl, ethyl, methyl. With the metal toward the viewer, phenyl, ethyl, methyl go round clockwise: R; the lone pair in its place, S. A hash is the other of each)
    for (const metal of ['AlCl3', 'GaCl3', 'PdCl2']) for (const [mark, counted, free] of [['wedge', 'R', 'S'], ['hashWedge', 'S', 'R']] as const) {
      const { doc, id, live } = drawn(15, (d, p) => { put(d, p, 6, 90); put(d, p, 'Ph', 30); put(d, p, 'Et', 150); put(d, p, metal, 270, mark); });
      await live.update();
      expect(`${live.atom(id)}${metalCounted(doc, id)}`, `${metal} ${mark}`).toBe(`${counted} (${metal.slice(0, 2)} counted; free ligand ${free})`);
      donorStereo.free = true;
      await live.redo();
      expect(live.atom(id)).toBe(free);
      donorStereo.free = false;
    }
  });

  it('has no letter, with the metal or without, where the wedge on the bond to it contradicts another', async () => {
    const { live, id } = drawn(15, (d, p) => { put(d, p, 6, 90, 'hashWedge'); put(d, p, 'Ph', 30); put(d, p, 'Et', 150); put(d, p, 46, 270, 'wedge'); });
    for (const free of [false, true]) {
      donorStereo.free = free;
      await live.redo();
      expect(live.atom(id), String(free)).toBeNull();
    }
  });
});
