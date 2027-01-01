// @vitest-environment jsdom
// Small Canvas, slide and saving faults: the R/S labels of the slide master in the slide list, labels joined at a
// later atom (CH3O by its O), a chiral flag stuck to nothing when the last of its structure is erased, and
// the name a Save window is offered.
//
// Which carbons can be stereocenters is from IUPAC's Basic Terminology of Stereochemistry (Pure Appl. Chem. 1996, 68,
// 2193, "stereogenic center": four different groups); OMe is CH3O-, NHMe is CH3NH- and Et is CH3CH2- (the standard
// list of abbreviations, J. Org. Chem., Standard Abbreviations and Acronyms). Elsewhere the engine is a stand-in that answers "S" for
// the first atom, as only when a picture is painted matters.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Labelled = { stereo: { atom(id: number): string | null | undefined } | null; atoms: Map<number, { showStereo?: boolean }> };
const drawn = vi.hoisted(() => ({ labels: [] as unknown[], behind: null as null | (() => Labelled) }));
vi.mock('@tauri-apps/api/core', () => ({ isTauri: () => false, invoke: async () => { throw new Error('no'); } }));
vi.mock('../src/deck/slide-view', async (orig) => ({
  ...(await orig<typeof import('../src/deck/slide-view')>()),
  // (the label of what the master draws behind the slide, as its picture has it)
  paintSlide: (c: HTMLCanvasElement, w: number, h: number) => { c.width = w; c.height = h; const d = drawn.behind!(); drawn.labels.push(d.stereo?.atom([...d.atoms.keys()][0]) ?? null); return { x: 0, y: 0, k: 1 }; },
}));

import { Doc } from '../src/model';
import { Deck } from '../src/deck/deck';
import { itemsDoc } from '../src/deck/behind';
import { SlideList } from '../src/ui/slide-list';
import { onStereoWorkedOut, setStereoEngine } from '../src/chem/off-screen-stereo';
import { possibleStereocentres } from '../src/chem/stereo';
import { addChiralFlag } from '../src/chem/chiral-flag';
import { Editor } from '../src/editor/editor';
import { Renderer } from '../src/render/renderer';
import { PICTURE, saveFileDialog } from '../src/io/files';
import { browserParts } from './c-si-helpers';

const nothing = new Proxy({}, { get: (_t, k) => (k === 'measureText' ? (s: string) => ({ width: s.length * 5, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 }) : () => undefined), set: () => true });
beforeEach(() => {
  browserParts();
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class { observe() {} disconnect() {} unobserve() {} };
  (Element.prototype as { scrollIntoView: () => void }).scrollIntoView = () => {};
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => nothing) as never);
});
afterEach(() => { setStereoEngine(null); vi.useRealTimers(); vi.restoreAllMocks(); document.body.replaceChildren(); });

describe('the R/S labels of structures on the slide master', () => {
  it('come into the slide list\'s pictures when they are known', async () => {
    setStereoEngine(async (jobs) => jobs.map(() => ({ ok: true, atoms: [[0, 'S']], bonds: [] })));
    vi.useFakeTimers();
    const deck = Deck.blank(new Doc()), on = new Doc();
    deck.attach();
    on.bulk(() => {
      const c = on.addAtom(100, 100, 6, { showStereo: true });
      const me = on.addAtom(87, 93), n = on.addAtom(100, 114, 7), acid = on.addAtom(113, 93), o = on.addAtom(113, 78, 8), oh = on.addAtom(125, 100, 8);
      on.addBond(c.id, me.id); on.addBond(c.id, n.id, 1, 'wedge'); on.addBond(c.id, acid.id); on.addBond(acid.id, o.id, 2); on.addBond(acid.id, oh.id);
    });
    deck.master = { ...deck.master, items: on.contents() };
    drawn.behind = () => itemsDoc(deck.master.items!, deck.master, deck.slides[0].layout) as unknown as Labelled;
    drawn.labels.length = 0;
    const el = document.createElement('div'), no = () => {};
    document.body.append(el);
    const list = new SlideList(el, { go: no, remove: no, duplicate: no, add: no, copy: no, cut: no, paste: no, menu: no });
    const stop = onStereoWorkedOut(() => list.labelsCame());
    list.show(deck);
    await vi.advanceTimersByTimeAsync(3000);
    stop();
    expect(drawn.labels.at(-1)).toBe('S');
    expect(drawn.labels.length).toBeLessThanOrEqual(2);
  });
});

describe('a label whose bond joins a later atom of it', () => {
  /** Whether a carbon with these two labels, a hydrogen and an ethyl group can be a stereocenter; `at`: the atom of the first label its bond joins. */
  const stereocenter = (label: string, at: number, other: string, more: object = {}): boolean => {
    const d = new Doc();
    let id = 0;
    d.edit('Draw', () => {
      const c = d.addAtom(0, 0), a = d.addAtom(-20, 0, 6, { label, ...more }), b = d.addAtom(20, 0, 6, { label: other }), e = d.addAtom(0, 20), f = d.addAtom(10, 35), g = d.addAtom(25, 35);
      id = c.id;
      d.addBond(c.id, a.id, 1, 'solid', { endAttach: at }); d.addBond(c.id, b.id); d.addBond(c.id, e.id); d.addBond(e.id, f.id); d.addBond(f.id, g.id);
    });
    return possibleStereocentres(d, d.atoms.keys()).has(id);
  };
  it('is the same group as the one written from that atom', () => {
    // (2 × OMe, 2 × NHMe and 2 × Et: two groups the same, so no stereocenter)
    for (const [label, at, other] of [['CH3O', 3, 'OMe'], ['CH3O', 3, 'OCH3'], ['CH3NH', 3, 'NHMe'], ['CH3CH2', 3, 'Et'], ['CH3OCH2', 4, 'CH2OMe']] as const) expect(stereocenter(label, at, other), `${label} ${other}`).toBe(false);
  });
  it('is still another group than a different one', () => {
    for (const [label, at, other] of [['CH3O', 3, 'OEt'], ['CH3NH', 3, 'NH2'], ['CH3CH2', 3, 'OMe']] as const) expect(stereocenter(label, at, other), `${label} ${other}`).toBe(true);
    // (carbon-13 in the first methyl of one alone: four different groups)
    expect(stereocenter('CH3O', 3, 'OMe', { isotope: 13 })).toBe(true);
  });
});

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function editor(doc: Doc): { ed: Editor; p: any } {
  // (no painting: a frame asked for here would come after the test, when its canvas is gone)
  window.requestAnimationFrame = () => 0;
  const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
  host.append(scene, overlay);
  document.body.append(host);
  const ed = new Editor(doc, new Renderer(scene, overlay), host);
  ed.paused = true;
  return { ed, p: ed };
}

describe('a racemic flag stuck to nothing', () => {
  /** Ethane with the flag beside it, and a second ethane further off. */
  const two = () => {
    const doc = new Doc();
    let a: number[] = [], bond = 0, far: number[] = [], flag = 0;
    doc.edit('Draw', () => {
      a = [doc.addAtom(0, 0).id, doc.addAtom(14, 0).id]; bond = doc.addBond(a[0], a[1])!.id;
      far = [doc.addAtom(120, 0).id, doc.addAtom(134, 0).id]; doc.addBond(far[0], far[1]);
    });
    // (as one read from a file is, outside a step: a step sticks it to the structure beside it)
    doc.bulk(() => { flag = addChiralFlag(doc, a, 'Racemic')!; doc.updateShape(flag, { pin: undefined }); });
    expect(doc.shapes.get(flag)!.pin).toBeUndefined();
    return { doc, a, bond, far, flag, ...editor(doc) };
  };
  it('goes with its structure when the eraser takes its bond', () => {
    const { doc, bond, far, flag, p } = two();
    doc.edit('Erase', () => p.erase({ kind: 'bond', id: bond }));
    expect([...doc.atoms.keys()]).toEqual(far);
    expect(doc.shapes.has(flag)).toBe(false);
  });
  it('goes with the last atom of its structure, and stays until then', () => {
    const { doc, a, flag, p } = two();
    doc.edit('Erase', () => p.erase({ kind: 'atom', id: a[0] }));
    expect(doc.shapes.has(flag)).toBe(true);
    doc.edit('Erase', () => p.erase({ kind: 'atom', id: a[1] }));
    expect(doc.shapes.has(flag)).toBe(false);
  });
  it('stays when Delete takes the end of its structure beside it, and goes with the bond that is all of it', () => {
    const doc = new Doc(), ids: number[] = [];
    let flag = 0;
    doc.bulk(() => {
      for (let i = 0; i < 7; i++) ids.push(doc.addAtom(14 * i, 0).id);
      // (drawn towards the end that goes, so its own bond is the last taken out)
      for (let i = 6; i > 0; i--) doc.addBond(ids[i], ids[i - 1]);
      flag = addChiralFlag(doc, [ids[0]], 'Racemic')!;
      doc.updateShape(flag, { pin: undefined });
    });
    const { ed } = editor(doc), none = () => new Set<number>();
    ed.sel = { atoms: new Set(ids.slice(0, 3)), bonds: new Set([...doc.bonds.values()].filter((b) => Math.max(b.a1, b.a2) <= ids[2]).map((b) => b.id)), captions: none(), arrows: none(), shapes: none() };
    ed.deleteSelection();
    expect([doc.atoms.size, doc.shapes.has(flag)]).toEqual([4, true]);
    const one = two();
    one.ed.sel = { atoms: none(), bonds: new Set([one.bond]), captions: none(), arrows: none(), shapes: none() };
    one.ed.deleteSelection();
    expect([one.doc.atoms.size, one.doc.shapes.has(one.flag)]).toEqual([2, false]);
  });
  it('stays when the other structure is erased', () => {
    const { doc, far, flag, p } = two();
    for (const id of far) doc.edit('Erase', () => p.erase({ kind: 'atom', id }));
    expect(doc.shapes.has(flag)).toBe(true);
  });
});

describe('the name a Save window is offered', () => {
  const offered = async (name: string) => {
    const got: string[] = [];
    (window as unknown as { showSaveFilePicker?: unknown }).showSaveFilePicker = async (o: { suggestedName: string }) => { got.push(o.suggestedName); return { name: o.suggestedName }; };
    try { await saveFileDialog(name, PICTURE); } finally { delete (window as unknown as { showSaveFilePicker?: unknown }).showSaveFilePicker; }
    return got[0];
  };
  it('is cut to what a disk can hold, with its extension', async () => {
    for (const title of ['A very long title '.repeat(20), 'β-lactam '.repeat(40)]) {
      const name = await offered(`${title}.png`);
      expect(new TextEncoder().encode(name).length).toBeLessThanOrEqual(255);
      expect(name.startsWith(title.slice(0, 60))).toBe(true);
      expect(name.endsWith('.png')).toBe(true);
    }
  });
  it('is left as it is when it fits', async () => {
    for (const name of ['Scheme 1.png', 'Compound 1.5.png', 'no extension']) expect(await offered(name)).toBe(name);
  });
});
