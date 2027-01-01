// @vitest-environment jsdom
// Small Canvas, slide and saving faults: the R/S labels of the slide master in the slide list, labels joined at a
// later atom (CH3O by its O), a chiral flag stuck to nothing when the last of its structure is erased, Match Focal
// Points under Lock Structures, and the name a Save window is offered.
//
// Which carbons can be stereocenters is from IUPAC's Basic Terminology of Stereochemistry (Pure Appl. Chem. 1996, 68,
// 2193, "stereogenic center": four different groups); OMe is CH3O-, NHMe is CH3NH- and Et is CH3CH2- (the standard
// list of abbreviations, J. Org. Chem., Standard Abbreviations and Acronyms). Elsewhere the engine is a stand-in that answers "S" for
// the first atom, as only when a picture is painted matters.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ts from 'typescript';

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
import { LOCKED_WHY } from '../src/editor/can-run';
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
  it('stays when the other structure is erased', () => {
    const { doc, far, flag, p } = two();
    for (const id of far) doc.edit('Erase', () => p.erase({ kind: 'atom', id }));
    expect(doc.shapes.has(flag)).toBe(true);
  });
});

describe('Match Focal Points under Lock Structures', () => {
  const main = readFileSync(join(__dirname, '..', 'src/main.ts'), 'utf8').replace(/\r\n/g, '\n');
  const runnable = <T>(start: string, name: string, deps: Record<string, unknown>): T => {
    const at = main.indexOf(start);
    expect(at, start).toBeGreaterThan(-1);
    const js = ts.transpileModule(main.slice(at, main.indexOf('\n}\n', at) + 2), { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;
    return new Function(...Object.keys(deps), `${js}; return ${name};`)(...Object.values(deps)) as T;
  };
  /** What the command says with nothing selected and `free` structures drawn since the lock, one with a focal point. */
  const run = async (free: number) => {
    const doc = new Doc(), frags: Set<number>[] = [], said: string[] = [];
    let compared = 0;
    doc.edit('Draw', () => { for (let i = 0; i < 3; i++) { const x = doc.addAtom(0, 40 * i).id, y = doc.addAtom(14, 40 * i).id; doc.addBond(x, y); frags.push(new Set([x, y])); } });
    const ed = { structuresLocked: true, sel: { atoms: new Set<number>(), bonds: new Set<number>() }, hasSelection: () => false, wholeDrawingFragments: () => frags.slice(0, free), changed: () => {} };
    const held = runnable<(n: string) => boolean>('function lockedCommand(', 'lockedCommand', { editor: ed, doc })('match-focal-points');
    await runnable<() => Promise<void>>('async function matchFocalPoints(', 'matchFocalPoints', {
      chem: { ready: true, common: async () => { compared++; return [null]; } }, engineDownText: () => 'down', flash: (m: string) => said.push(m), WHY: { focalMatch: 'two needed' }, LOCKED_WHY,
      editor: ed, doc, focalAtoms: (_d: Doc, f: Set<number>) => (f === frags[0] ? [...f] : []), focalReference: (_d: Doc, own: Set<number>[]) => own[0],
      toMolfile: () => ({ molblock: '', map: [] }), validFocalSpot: () => true, setFocal: () => {}, sameDrawing: () => ({ left: () => false }), shownFragments: () => frags,
    })();
    return { held, said, compared };
  };
  it('compares the structures drawn since the lock', async () => {
    const r = await run(2);
    expect(r.held).toBe(false);
    expect(r.said).not.toContain(LOCKED_WHY);
    expect(r.compared).toBe(1);
  });
  it('says the structures are locked when none is free', async () => {
    const r = await run(0);
    expect([r.held, r.said, r.compared]).toEqual([true, [LOCKED_WHY], 0]);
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
