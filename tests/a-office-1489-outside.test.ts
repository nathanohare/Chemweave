// @vitest-environment jsdom
// R/S and E/Z labels in pictures: labels from ChemDraw's file on a structure edited since, labels that
// come after a show has started, and an engine that stops (outside review of batch 1489).
//
// Expected labels, from PubChem: L-alanine is (2S)-2-aminopropanoic acid (CID 5950,
// https://pubchem.ncbi.nlm.nih.gov/compound/5950), D-alanine (2R) (CID 71080,
// https://pubchem.ncbi.nlm.nih.gov/compound/71080).

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';

vi.setConfig({ testTimeout: 30_000 });

import { Doc } from '../src/model';
import { atomStereoText, stereoTags } from '../src/chem/stereo';
import { LiveStereo, type StereoRunner } from '../src/chem/live-stereo';
import { extractDrawing } from '../src/io/clipboard';
import { writeCdxml } from '../src/io/cdxml-write';
import { Deck } from '../src/deck/deck';
import * as showLink from '../src/deck/show-link';
import * as workspace from '../src/workspace';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
const run: StereoRunner = async (jobs) => jobs.map((j) => stereoTags(RDKit, j.molblock, j.skip, undefined, j.generic));
// (found rather than imported, so on code without it the tests fail on what they check: there the window's own engine
// is all there is, and nothing is waited for)
type Engine = typeof import('../src/chem/off-screen-stereo');
const found = import.meta.glob('../src/chem/off-screen-stereo.ts');
let engine: Engine | null = null, only: StereoRunner | null = null;
const setStereoEngine = (f: StereoRunner | null) => { only = f; engine?.setStereoEngine(f); };
const askStereo: StereoRunner = (jobs) => (engine ? engine.askStereo(jobs) : only!(jobs));
const stereoReady = async (docs: Doc[]): Promise<boolean> => (engine ? engine.stereoReady(docs) : true);
beforeAll(async () => {
  RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')();
  engine = ((await Object.values(found)[0]?.()) as Engine | undefined) ?? null;
}, 30000);
beforeEach(() => setStereoEngine(run));
afterEach(() => setStereoEngine(null));

/** L-Alanine with its label shown; `file`: a label its ChemDraw file came with. */
function alanine(doc: Doc, file?: string): { center: number; flip: () => void } {
  let center = 0, wedge = 0;
  doc.bulk(() => {
    const c = doc.addAtom(100, 100, 6, { showStereo: true, ...(file ? { stereoLabel: { text: file, dx: 0, dy: 12, size: 8, fromFile: true } } : {}) });
    const me = doc.addAtom(87.5, 92.8), n = doc.addAtom(100, 114.4, 7), acid = doc.addAtom(112.5, 92.8);
    const o = doc.addAtom(112.5, 78.4, 8), oh = doc.addAtom(125, 100, 8);
    doc.addBond(c.id, me.id); wedge = doc.addBond(c.id, n.id, 1, 'wedge').id; doc.addBond(c.id, acid.id);
    doc.addBond(acid.id, o.id, 2); doc.addBond(acid.id, oh.id);
    center = c.id;
  });
  return { center, flip: () => doc.edit('flip', () => doc.updateBond(wedge, { display: 'hashWedge' })) };
}
const shown = (d: Doc, id: number) => atomStereoText(d.atoms.get(id)!, d.stereo);

/** L-Alanine from a ChemDraw file in the window, its label drawn once and its wedge flipped a moment ago. */
async function editedInWindow() {
  const doc = new Doc();
  const a = alanine(doc, '(S)');
  const live = new LiveStereo(doc, askStereo);
  doc.stereo = live;
  await live.update();
  expect(shown(doc, a.center)).toBe('(S)');
  a.flip();
  return { doc, center: a.center };
}

describe("a label from ChemDraw's file on a structure edited a moment ago", () => {
  it('is waited for in the window, and is then the new one', async () => {
    const { doc, center } = await editedInWindow();
    expect(await stereoReady([doc])).toBe(true);
    expect(shown(doc, center)).toBe('(R)');
  });

  it('is the new one in a copy', async () => {
    const { doc, center } = await editedInWindow();
    const copy = extractDrawing(doc, null);
    expect(await stereoReady([copy])).toBe(true);
    expect(shown(copy, center)).toBe('(R)');
  });

  it('stays as the file has it in a copy when the edit did not change it', async () => {
    const doc = new Doc();
    // (a label the rules disagree with stands until the structure changes)
    const { center } = alanine(doc, '(R)');
    const live = new LiveStereo(doc, askStereo);
    doc.stereo = live;
    await live.update();
    expect(shown(doc, center)).toBe('(R)');
    doc.edit('move', () => doc.updateAtom(center, { x: 100.5 }));
    const copy = extractDrawing(doc, null);
    await stereoReady([copy]);
    expect(shown(copy, center)).toBe('(R)');
  });
});

/** As a message between the two windows. */
const sent = <T,>(m: T): T => structuredClone(m);

describe("the audience's window, which has no chemistry engine", () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const link = showLink as any;

  it('is sent the labels that come after the show has started, once', async () => {
    const deck = Deck.blank(new Doc());
    deck.attach();
    const { center } = alanine(deck.docOf(0));
    const there = showLink.deckFromData(sent(showLink.deckData(deck)));
    expect(shown(there.docOf(0), center)).toBeNull();
    const seen = new Map<number, number>();
    link.newLabels(deck, seen);
    await stereoReady([deck.docOf(0)]);
    const news = sent(link.newLabels(deck, seen));
    expect(news).toHaveLength(1);
    expect(link.newLabels(deck, seen)).toEqual([]);
    setStereoEngine(null);
    const was = there.docOf(0).stereo?.version ?? 0;
    for (const [i, labels] of news) link.takeLabels(there, i, labels);
    expect(shown(there.docOf(0), center)).toBe('(S)');
    // (the player paints a slide again when this has changed)
    expect(there.docOf(0).stereo!.version).not.toBe(was);
  });

  it("shows a label from ChemDraw's file as the presenter's does, where the rules say otherwise and where there is none any more", async () => {
    const deck = Deck.blank(new Doc());
    deck.attach();
    const host = deck.docOf(0);
    const { center } = alanine(host, '(R)');
    const live = new LiveStereo(host, askStereo);
    host.stereo = live;
    await live.update();
    const audience = () => { const d = showLink.deckFromData(sent(showLink.deckData(deck))); return shown(d.docOf(0), center); };
    expect([shown(host, center), audience()]).toEqual(['(R)', '(R)']);
    // (its methyl made a second amino group: two alike groups, so no stereocenter)
    const me = [...host.atoms.values()].find((a) => a.x === 87.5)!;
    host.edit('achiral', () => host.updateAtom(me.id, { z: 7 }));
    await live.update();
    expect([shown(host, center), audience()]).toEqual([null, null]);
  });
});

describe('an engine that stops', () => {
  it('leaves no label from before the edit in a saved ChemDraw file', async () => {
    const doc = new Doc();
    let broken = false;
    setStereoEngine(async (jobs) => { if (broken) throw new Error('stopped'); return run(jobs); });
    const { flip } = alanine(doc);
    doc.stereo = new LiveStereo(doc, askStereo);
    expect(await stereoReady([doc])).toBe(true);
    expect(writeCdxml(doc)).toContain('AS="S"');
    broken = true;
    flip();
    expect(await stereoReady([doc])).toBe(false);
    expect(writeCdxml(doc)).not.toContain('AS="S"');
  });
});

describe('a structure drawn on the Slide Master', () => {
  it('has its label waited for with the slides', async () => {
    const deck = Deck.blank(new Doc());
    deck.attach();
    const drawn = new Doc();
    alanine(drawn);
    deck.master.items = drawn.contents();
    let asked = 0;
    setStereoEngine(async (jobs) => { asked += jobs.length; return run(jobs); });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    expect(await (workspace as any).masterLabelsReady(deck, Promise.resolve(true))).toBe(true);
    expect(asked).toBe(1);
  });
});
