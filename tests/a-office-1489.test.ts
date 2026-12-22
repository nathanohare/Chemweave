// @vitest-environment jsdom
// R/S and E/Z labels (Show Stereo Labels) in pictures of drawings that are not the one in the
// window. A drawing keeps only that a label is shown; its text comes from the chemistry engine.
//
// Expected labels, from PubChem: L-alanine is (2S)-2-aminopropanoic acid (CID 5950,
// https://pubchem.ncbi.nlm.nih.gov/compound/5950), D-alanine (2R) (CID 71080,
// https://pubchem.ncbi.nlm.nih.gov/compound/71080), and trans-2-butene (E)-but-2-ene (CID 62695,
// https://pubchem.ncbi.nlm.nih.gov/compound/62695). As drawn here, with the N toward the viewer
// and so the H at the back, N, COOH, CH3 run counterclockwise for the L form.

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';
import { strFromU8, unzipSync } from 'fflate';

vi.mock('@tauri-apps/api/core', () => ({ isTauri: () => false, invoke: async () => { throw new Error('no'); } }));

import { Doc, type Contents } from '../src/model';
import { ACS_1996 } from '../src/style';
import { stereoTags } from '../src/chem/stereo';
import { LiveStereo, type StereoJob, type StereoRunner } from '../src/chem/live-stereo';
import { Workspace, type WorkspaceHooks } from '../src/workspace';
import { newDocument, objectRun, runStyleOf } from '../src/document/document';
import { FigurePictures } from '../src/document/figures';
import { StructurePictures } from '../src/ui/structure-pictures';
import { docxDepsWith, pptxOptionsWith, type OfficePictureDeps } from '../src/io/office-options';
import { recordSlide } from '../src/deck/slide-view';
import { recordPicture } from '../src/render/picture';
import { writeBatchItem } from '../src/io/batch-convert';
import { writeDrawing } from '../src/cli/ops';
import { itemsToSvg } from '../src/render/svg';
import type { Item } from '../src/render/vector';

// (found rather than imported, so on code without it the tests fail on what they check)
type Engine = typeof import('../src/chem/off-screen-stereo');
const found = import.meta.glob('../src/chem/off-screen-stereo.ts');
let engine: Engine | null = null;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => {
  RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')();
  engine = ((await Object.values(found)[0]?.()) as Engine | undefined) ?? null;
}, 30000);

let calls = 0;
const run: StereoRunner = async (jobs: StereoJob[]) => { calls++; return jobs.map((j) => stereoTags(RDKit, j.molblock, j.skip, undefined, j.generic)); };
beforeEach(() => { calls = 0; engine?.setStereoEngine(run); });
afterEach(() => { engine?.setStereoEngine(null); vi.useRealTimers(); });

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 40, 0, 0, 0, 30]);
const deps: OfficePictureDeps = { png: async () => PNG, svgToPng: async () => PNG, chemdraw: () => false };

/** Alanine with its label shown, the L form (S) or the D form (R); gives its stereocenter. */
function alanine(doc: Doc, x: number, form: 'L' | 'D' = 'L'): number {
  let id = 0;
  doc.bulk(() => {
    const c = doc.addAtom(x, 100, 6, { showStereo: true });
    const me = doc.addAtom(x - 12.5, 92.8), n = doc.addAtom(x, 114.4, 7), acid = doc.addAtom(x + 12.5, 92.8);
    const o = doc.addAtom(x + 12.5, 78.4, 8), oh = doc.addAtom(x + 25, 100, 8);
    doc.addBond(c.id, me.id); doc.addBond(c.id, n.id, 1, form === 'L' ? 'wedge' : 'hashWedge'); doc.addBond(c.id, acid.id);
    doc.addBond(acid.id, o.id, 2); doc.addBond(acid.id, oh.id);
    id = c.id;
  });
  return id;
}
/** trans-2-Butene with its label shown. */
function butene(doc: Doc, x: number): void {
  doc.bulk(() => {
    const a = doc.addAtom(x, 100), b = doc.addAtom(x + 12.5, 92.8), c = doc.addAtom(x + 25, 100), d = doc.addAtom(x + 37.5, 92.8);
    doc.addBond(a.id, b.id); doc.updateBond(doc.addBond(b.id, c.id, 2).id, { showStereo: true }); doc.addBond(c.id, d.id);
  });
}
const contentsOf = (f: (d: Doc) => void): Contents => { const d = new Doc(); f(d); return d.contents(); };

/** The R/S and E/Z labels drawn in an SVG (not those in the drawing kept inside it). */
const labelsIn = (svg: string): string[] => (svg.replace(/<metadata[\s\S]*?<\/metadata>/g, '').replace(/<[^>]+>/g, '').replace(/\s+/g, '').match(/\((?:R|S|E|Z)\)/g) ?? []).sort();
const labelsDrawn = (items: Item[]): string[] => labelsIn(itemsToSvg(items, { x1: 0, y1: 0, x2: 900, y2: 600 }));
const labelsInZip = (data: string | Uint8Array): string[] => Object.entries(unzipSync(data as Uint8Array)).filter(([k]) => k.endsWith('.svg')).flatMap(([, v]) => labelsIn(strFromU8(v))).sort();

function workspace(over: Partial<WorkspaceHooks> = {}): { ws: Workspace; host: Doc } {
  const host = new Doc();
  const hooks: WorkspaceHooks = {
    leave: () => {}, enter: () => {}, changed: () => {}, flash: () => {}, measure: (t: string, s: number) => t.length * s * 0.5,
    pptx: pptxOptionsWith(deps),
    sheets: { read: async () => { throw new Error('no'); }, write: async () => '' },
    documents: {
      read: async () => ({ doc: newDocument(), warnings: [] }),
      write: async (t, name, notes) => (await import('../src/io/docx-write')).writeDocx(t, { ...docxDepsWith(deps), warn: (n) => notes.push(n) }, name),
    },
    ...over,
  };
  return { ws: new Workspace(host, hooks), host };
}

/** A presentation showing its last slide of three: L-alanine, trans-2-butene, D-alanine. */
function deckOfThree(over?: Partial<WorkspaceHooks>) {
  const w = workspace(over);
  const tab = w.ws.newSlides();
  const deck = tab.deck!;
  alanine(w.host, 200);
  deck.addSlide('blank');
  butene(w.host, 200);
  deck.addSlide('blank');
  const center = alanine(w.host, 200, 'D');
  return { ...w, tab, deck, center };
}

describe('stereo labels in a saved PowerPoint file', () => {
  it('are in the pictures of the slide showing and of the others', async () => {
    const { ws, host, tab } = deckOfThree();
    const live = new LiveStereo(host, run);
    host.stereo = live;
    await live.update();
    expect(labelsInZip((await ws.encode(tab, 'x.pptx')).data)).toEqual(['(E)', '(R)', '(S)']);
  });

  it('are of the slide as it is, saved right after an edit', async () => {
    const { ws, host, tab } = deckOfThree();
    host.stereo = new LiveStereo(host, run);
    expect(labelsInZip((await ws.encode(tab, 'x.pptx')).data)).toEqual(['(E)', '(R)', '(S)']);
  });

  it('are of the slides as they are when another slide is gone to while they are worked out', async () => {
    let going: (() => void) | null = null;
    const { ws, tab, deck } = deckOfThree();
    engine?.setStereoEngine(async (jobs) => { going?.(); going = null; return run(jobs); });
    going = () => deck.go(0);
    expect(labelsInZip((await ws.encode(tab, 'x.pptx')).data)).toEqual(['(E)', '(R)', '(S)']);
    expect(deck.index).toBe(0);
  });

  it('typed by hand stay as typed', async () => {
    const { ws, host, tab, center } = deckOfThree();
    host.edit('type', () => host.updateAtom(center, { stereoLabel: { text: '(Z)', dx: 0, dy: 12, size: 8, manual: true } }));
    expect(labelsInZip((await ws.encode(tab, 'x.pptx')).data)).toEqual(['(E)', '(S)', '(Z)']);
  });

  it('are left out, and said, when the engine fails, and the file is still saved', async () => {
    const { ws, tab } = deckOfThree();
    engine!.setStereoEngine(async () => { throw new Error('stopped'); });
    const got = await ws.encode(tab, 'x.pptx');
    expect(labelsInZip(got.data)).toEqual([]);
    expect(got.note).toContain('could not be calculated');
  });

  it('are said to be left out of a ChemDraw file too', async () => {
    const { ws, host } = workspace();
    const tab = ws.active;
    alanine(host, 100);
    engine!.setStereoEngine(async () => { throw new Error('stopped'); });
    expect((await ws.encode(tab, 'x.cdxml')).note).toContain('could not be calculated');
  });
});

describe('stereo labels in a document', () => {
  const withFigure = (ws: Workspace) => {
    const tab = ws.newDocument();
    const t = tab.document!.t;
    t.objects[1] = { kind: 'drawing', contents: contentsOf((d) => { alanine(d, 100); butene(d, 200); }) };
    t.runs = [objectRun(1, runStyleOf(t.styles.Normal)), ...t.runs];
    return { tab, t };
  };

  it('are in the pictures of a saved Word file', async () => {
    const { ws } = workspace();
    const { tab } = withFigure(ws);
    expect(labelsInZip((await ws.encode(tab, 'x.docx')).data)).toEqual(['(E)', '(S)']);
  });

  it('are drawn on the page once they are known', async () => {
    const pics = new FigurePictures();
    const c = contentsOf((d) => alanine(d, 100));
    expect(labelsDrawn(pics.record(c, ACS_1996).pic!.items)).toEqual([]);
    const heard = new Promise<void>((r) => engine!.onStereoWorkedOut(r));
    // (its size was worked out without them: the document is laid out again)
    expect(pics.takeLoadingSeen()).toBe(true);
    await heard;
    expect(labelsDrawn(pics.record(c, ACS_1996).pic!.items)).toEqual(['(S)']);
    expect(pics.record(c, ACS_1996)).toBe(pics.record(c, ACS_1996));
    expect(calls).toBe(1);
  });
});

describe('stereo labels in a spreadsheet', () => {
  it('are in the pictures of cells when the workbook is written', async () => {
    const pics = new StructurePictures(() => ACS_1996);
    let drawn: string[] = [];
    const { ws } = workspace({
      sheets: { read: async () => { throw new Error('no'); }, write: async (book) => {
        const st = book.sheet.cell(0, 0)!.structure!;
        drawn = labelsDrawn(recordPicture(pics.doc(st))!.items);
        return new Uint8Array();
      } },
    });
    const tab = ws.newSheet();
    tab.book!.sheet.setStructure(0, 0, contentsOf((d) => alanine(d, 100, 'D')));
    // (shown in the grid before they were known: that picture is not kept)
    const st = tab.book!.sheet.cell(0, 0)!.structure!;
    const shown = () => labelsDrawn((pics as unknown as { record(s: typeof st): { pic: { items: Item[] } } }).record(st).pic.items);
    expect(shown()).toEqual([]);
    await ws.encode(tab, 'x.xlsx');
    expect(drawn).toEqual(['(R)']);
    expect(shown()).toEqual(['(R)']);
  });
});

describe('stereo labels of slides not showing', () => {
  it('are drawn as the slide list, slide shows, printouts and PDFs draw a slide', async () => {
    const { ws, tab, deck } = deckOfThree();
    await (ws as Partial<Workspace>).labelsReady?.call(ws, tab);
    expect(deck.slides.map((_, i) => labelsDrawn(recordSlide(deck.page(i), deck.docOf(i))))).toEqual([['(S)'], ['(E)'], ['(R)']]);
  });
});

describe('stereo labels in converted files', () => {
  it('are drawn by Batch Convert', async () => {
    const doc = new Doc();
    alanine(doc, 100); butene(doc, 200);
    expect(labelsIn(await writeBatchItem({ name: 'x', doc }, 'svg') as string)).toEqual(['(E)', '(S)']);
  });

  it('are drawn by the command line', async () => {
    const doc = new Doc();
    alanine(doc, 100, 'D'); butene(doc, 200);
    expect(labelsIn((await writeDrawing({ name: 'x', doc }, 'svg')).data as string)).toEqual(['(E)', '(R)']);
  });
});

describe('waiting for the engine', () => {
  it('is over after a while, and a file after that does not wait again until the engine answers', async () => {
    vi.useFakeTimers();
    let answer: () => void = () => {};
    engine!.setStereoEngine((jobs) => new Promise((r) => { answer = () => { void run(jobs).then(r); }; }));
    const doc = new Doc(), other = new Doc();
    alanine(doc, 100); alanine(other, 300);
    const first = engine!.stereoReady([doc]);
    await vi.advanceTimersByTimeAsync(engine!.STEREO_WAIT_MS);
    expect(await first).toBe(false);
    expect(await engine!.stereoReady([other])).toBe(false);
    answer();
    await vi.advanceTimersByTimeAsync(1);
    expect(await engine!.stereoReady([doc])).toBe(true);
  });

  it('asks nothing for drawings with no label shown, or none at all', async () => {
    const doc = new Doc();
    const c = alanine(doc, 100);
    doc.edit('hide', () => doc.updateAtom(c, { showStereo: undefined }));
    expect(await engine!.stereoReady([doc, new Doc()])).toBe(true);
    expect(recordPicture(doc)).not.toBeNull();
    expect(calls).toBe(0);
  });

  it('does not ask again for every repaint after a failure, and asks again when the engine is back', async () => {
    engine!.setStereoEngine(async () => { calls++; throw new Error('stopped'); });
    const doc = new Doc();
    alanine(doc, 100);
    recordPicture(doc);
    await new Promise((r) => setTimeout(r, 0));
    recordPicture(doc); recordPicture(doc);
    await new Promise((r) => setTimeout(r, 0));
    expect(calls).toBe(1);
    engine!.retryStereo();
    recordPicture(doc);
    await new Promise((r) => setTimeout(r, 0));
    expect(calls).toBe(2);
  });

  it('follows an edit made since, and leaves a label from the file as the file has it', async () => {
    const doc = new Doc();
    const c = alanine(doc, 100);
    await engine!.stereoReady([doc]);
    expect(doc.stereo!.atom(c)).toBe('S');
    const n = [...doc.bonds.values()].find((b) => b.display === 'wedge')!;
    doc.edit('flip', () => doc.updateBond(n.id, { display: 'hashWedge' }));
    await engine!.stereoReady([doc]);
    expect(doc.stereo!.atom(c)).toBe('R');
    doc.edit('file', () => doc.updateAtom(c, { stereoLabel: { text: '(S)', dx: 0, dy: 12, size: 8, fromFile: true } }));
    expect(labelsDrawn(recordPicture(doc)!.items)).toEqual(['(S)']);
  });
});
