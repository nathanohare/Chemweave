// @vitest-environment jsdom
// A copy made right after an edit has the R/S labels of the drawing as it is, and a copy that had to
// wait for them does not replace one made after it. In the Windows app, whose clipboard can wait.
//
// Expected labels, from PubChem: L-alanine is (2S)-2-aminopropanoic acid (CID 5950,
// https://pubchem.ncbi.nlm.nih.gov/compound/5950), D-alanine (2R) (CID 71080,
// https://pubchem.ncbi.nlm.nih.gov/compound/71080).

import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';

const writes = vi.hoisted(() => {
  Object.defineProperty(navigator, 'userAgent', { value: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chemweave', configurable: true });
  return [] as Uint8Array[];
});
vi.mock('@tauri-apps/api/core', () => ({
  isTauri: () => true,
  invoke: async (cmd: string, args: unknown) => { if (cmd === 'clipboard_write') writes.push(new Uint8Array(args as Uint8Array)); return null; },
}));
// (jsdom has no canvas: the bitmap beside the metafile is stood in for)
vi.mock('../src/render/picture', async (orig) => ({
  ...(await orig<typeof import('../src/render/picture')>()),
  pictureCanvas: () => ({ canvas: { width: 1, height: 1 }, dpi: 300 }),
  canvasDib: () => new Uint8Array(44),
}));

import { Doc } from '../src/model';
import { stereoTags } from '../src/chem/stereo';
import { LiveStereo, type StereoRunner } from '../src/chem/live-stereo';
import { drawingInPicture } from '../src/io/picture-drawing';
import * as clipboard from '../src/io/clipboard';
const { copyDrawing, copyDrawingTold, copySvg, forgetCopy, setSmilesMaker, unpackFormats } = clipboard;

// (found rather than imported, so on code without it the tests fail on what they check)
type Engine = typeof import('../src/chem/off-screen-stereo');
const found = import.meta.glob('../src/chem/off-screen-stereo.ts');
let engine: Engine | null = null;
const setStereoEngine = (r: StereoRunner | null) => engine?.setStereoEngine(r);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => {
  engine = ((await Object.values(found)[0]?.()) as Engine | undefined) ?? null;
  RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); setSmilesMaker(async () => 'x');
}, 30000);
afterEach(() => { setStereoEngine(null); writes.length = 0; });
const run: StereoRunner = async (jobs) => jobs.map((j) => stereoTags(RDKit, j.molblock, j.skip, undefined, j.generic));

/** L-Alanine in the window, its label shown. */
function alanine(): { doc: Doc; live: LiveStereo; flip: () => void } {
  const doc = new Doc();
  let wedge = 0;
  doc.bulk(() => {
    const c = doc.addAtom(100, 100, 6, { showStereo: true }), me = doc.addAtom(87.5, 92.8), n = doc.addAtom(100, 114.4, 7), acid = doc.addAtom(112.5, 92.8);
    const o = doc.addAtom(112.5, 78.4, 8), oh = doc.addAtom(125, 100, 8);
    doc.addBond(c.id, me.id); wedge = doc.addBond(c.id, n.id, 1, 'wedge').id; doc.addBond(c.id, acid.id);
    doc.addBond(acid.id, o.id, 2); doc.addBond(acid.id, oh.id);
  });
  const live = new LiveStereo(doc, engine?.askStereo ?? run);
  doc.stereo = live;
  return { doc, live, flip: () => doc.edit('flip', () => doc.updateBond(wedge, { display: 'hashWedge' })) };
}
const labels = (block: Uint8Array) => new Set(unpackFormats(block).flatMap(([, d]) => new TextDecoder().decode(d).match(/\((?:R|S)\)/g) ?? []));

describe('a copy of the drawing in the window', () => {
  it('made right after a wedge is flipped has the new label', async () => {
    setStereoEngine(run);
    const { doc, live, flip } = alanine();
    await live.update();
    flip();
    await copyDrawing(doc, null);
    expect(labels(writes[0])).toEqual(new Set(['(R)']));
  });

  it('is of the drawing as it was copied, whatever comes to the window meanwhile', async () => {
    let meanwhile = () => {};
    setStereoEngine(async (jobs) => { meanwhile(); return run(jobs); });
    const { doc } = alanine();
    meanwhile = () => { meanwhile = () => {}; doc.swap(new Doc()); };
    await copyDrawing(doc, null);
    expect(labels(writes[0])).toEqual(new Set(['(S)']));
  });

  it('with something hidden holds nothing of a drawing that comes to the window meanwhile', async () => {
    let meanwhile = () => {};
    setStereoEngine(async (jobs) => { meanwhile(); return run(jobs); });
    const { doc } = alanine();
    doc.edit('hidden', () => doc.addAtom(200, 100, 6, { hidden: true }));
    // (the other tab's drawing: sulfur, one of the two hidden)
    const other = new Doc();
    other.bulk(() => { other.addAtom(0, 0, 16, { hidden: true }); other.addAtom(40, 0, 16); });
    meanwhile = () => { meanwhile = () => {}; doc.swap(other); };
    await copyDrawing(doc, null);
    // (the drawing inside the metafile: what the picture shows of it)
    const text = drawingInPicture(unpackFormats(writes[0]).find(([k]) => k === 'CF_ENHMETAFILE')![1])!;
    expect(text).toContain('Element="7"');
    expect(text).not.toContain('Element="16"');
  });

  it('as SVG that had to wait does not replace one made after it', async () => {
    const turn = clipboard.copyTurnNow();
    forgetCopy();
    expect(await copySvg('<svg xmlns="http://www.w3.org/2000/svg"/>', null, turn)).toContain('Not copied');
    expect(writes).toHaveLength(0);
  });

  it('that had to wait does not replace one made after it', async () => {
    let answer = () => {};
    setStereoEngine((jobs) => new Promise((r) => { answer = () => { void run(jobs).then(r); }; }));
    const slow = copyDrawingTold(alanine().doc, null);
    await new Promise((r) => setTimeout(r, 0));
    const water = new Doc();
    water.bulk(() => { water.addAtom(0, 0, 8); });
    await copyDrawing(water, null);
    answer();
    const got = await slow;
    expect(writes).toHaveLength(1);
    // (so Cut leaves the drawing where it is)
    expect(got.onClipboard).toBe(false);
    expect(got.message).toContain('Not copied');
  });

  it('says when labels had to be left out', async () => {
    setStereoEngine(async () => { throw new Error('stopped'); });
    expect((await copyDrawing(alanine().doc, null)).toLowerCase()).toContain(engine!.STEREO_LEFT_OUT.slice(0, -1).toLowerCase());
    expect(writes).toHaveLength(1);
  });
});
