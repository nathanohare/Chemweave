// @vitest-environment jsdom
// Slides by their own numbers in a show and in Find Structure in Files, a file changed before the browser is asked again,
// dashboard rows and arrow sizes from files, and molecules alike but for a double bond in Animate Reaction.
import { afterEach, describe, expect, it, vi } from 'vitest';

const ui = vi.hoisted(() => ({ asked: [] as string[], answer: 0 }));
vi.mock('../src/ui/keep-ui', async (original) => ({
  ...(await original<object>()),
  notice: () => {}, closeNotice: () => {}, hasNotice: () => false,
  choose: async (title: string) => { ui.asked.push(title); return ui.answer; },
}));
vi.mock('../src/deck/slide-view', async (orig) => ({
  ...(await orig<object>()),
  paintSlide: () => ({ x: 0, y: 0, k: 1 }), drawDrawing: () => undefined, drawCanvasUnder: () => undefined, drawScreen: () => undefined, drawKeyTitle: () => undefined,
}));
vi.mock('@tauri-apps/api/core', () => ({ isTauri: () => false }));
vi.mock('../src/fonts', () => ({ registerBundledFonts: () => undefined }));
vi.mock('../src/deck/show-link', async (orig) => ({
  ...(await orig<object>()),
  ShowLink: class { open() { return Promise.resolve(); } send() {} close() {} },
}));

import { Deck } from '../src/deck/deck';
import { Player } from '../src/deck/playback';
import { cleanStyle } from '../src/drawing-styles';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { DEFAULT_KEEP } from '../src/keep/prefs';
import { Keeper } from '../src/keep/keeper';
import { memoryStore } from '../src/keep/store';
import { foundInFile, foundInSlides, slideDrawings, spotText, type FileReaders } from '../src/library/structures';
import { Doc } from '../src/model';
import { resolve } from '../src/morph/mapping';
import { sceneOf } from '../src/morph/scene';
import { Renderer } from '../src/render/renderer';
import { tileGrid, tileRow } from '../src/sheet/tile-sizes';
import { ACS_1996 } from '../src/style';
import { arialWidth } from '../src/text-metrics';
import { Presenter } from '../src/ui/present';
import { PresenterView } from '../src/ui/presenter-view';
import type { Tab, Workspace } from '../src/workspace';

const noop = () => undefined;
(HTMLCanvasElement.prototype as unknown as { getContext: () => unknown }).getContext = () => new Proxy({} as Record<string, unknown>, {
  get: (t, k) => (k in t ? t[k as string] : k === 'measureText' ? (s: string) => ({ width: arialWidth(s, 10) }) : noop), set: (t, k, v) => { t[k as string] = v; return true; },
});
(globalThis as { requestAnimationFrame?: unknown }).requestAnimationFrame = () => 1;
afterEach(() => { document.body.replaceChildren(); vi.unstubAllGlobals(); vi.restoreAllMocks(); ui.asked.length = 0; });

/** Three slides, the second hidden, numbered from `first`. */
function deck(first?: number): Deck {
  const d = Deck.blank(new Doc());
  d.attach();
  d.setLayout('blank');
  d.addSlide('blank'); d.addSlide('blank');
  d.slides[1].hidden = true;
  if (first !== undefined) d.setSettings({ ...d.settings, firstNumber: first });
  return d;
}

describe('Slide Show ▸ slides numbered from another number', () => {
  for (const [name, make] of [['the slide show', () => new Presenter()], ['Presenter View', () => new PresenterView()]] as const) {
    it(`has them so in All Slides and when a number is typed, in ${name}`, async () => {
      vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
      vi.spyOn(window, 'open').mockReturnValue(null);
      for (const [first, badges, typed] of [[5, ['5', '7'], '7'], [0, ['0', '2'], '2'], [undefined, ['1', '3'], '3']] as const) {
        const show = make();
        try {
          await show.start(deck(first), 0, { windowed: true } as never);
          const on = show as unknown as { player: Player; onKey(e: KeyboardEvent): void };
          const key = (k: string) => on.onKey(new KeyboardEvent('keydown', { key: k, cancelable: true }));
          key('g');
          const slides = [...document.querySelectorAll('.show-grid-slide')];
          expect(slides.map((b) => b.querySelector('span')!.textContent)).toEqual(badges);
          expect(slides.map((b) => b.getAttribute('aria-label'))).toEqual(badges.map((n) => `Slide ${n}`));
          key('Escape');
          key(typed); key('Enter');
          expect(on.player.i).toBe(2);
          key(badges[0]); key('Enter');
          expect(on.player.i).toBe(0);
        } finally { show.stop(); document.body.replaceChildren(); }
      }
    });
  }
});

describe('Find Structure in Files ▸ a presentation numbered from another number', () => {
  it('names its slides so', async () => {
    const d = deck(5), doc = d.docOf(2);
    d.go(2);
    doc.edit('Draw', () => { const a = doc.addAtom(100, 100), b = doc.addAtom(130, 100); doc.addBond(a.id, b.id); });
    const texts = (f: { spot: Parameters<typeof spotText>[0] }[]) => f.map((x) => spotText(x.spot));
    expect(texts(foundInSlides(3, (i) => d.docOf(i), 5))).toEqual(['slide 7']);
    expect(texts(foundInSlides(3, (i) => d.docOf(i)))).toEqual(['slide 3']);
    const readers = { slides: async () => slideDrawings({ slides: d.slides.map((_, i) => ({ contents: d.docOf(i).contents() })), master: d.master, settings: d.settings }) } as unknown as FileReaders;
    expect(texts(await foundInFile(new Uint8Array([0x50, 0x4b, 3, 4]), 'a.pptx', readers))).toEqual(['slide 7']);
  });
});

describe('Save in the browser after a reload', () => {
  const run = async (leave: 'granted' | 'denied', modified: number, how: 'saved' | 'autosaved' = 'saved') => {
    let state = 'prompt', requests = 0;
    const said: string[] = [];
    const handle = {
      name: 'a.cdxml', queryPermission: async () => state, requestPermission: async () => { requests++; return (state = leave); },
      getFile: async () => { if (state !== 'granted') throw new DOMException('no', 'NotAllowedError'); return { lastModified: modified, size: 2 }; },
    };
    const tab = { id: 1, name: 'a.cdxml', mode: 'drawing', ref: { kind: 'handle', handle }, stamp: { modified: 1, size: 2 }, dirty: true } as unknown as Tab;
    const prefs = { ...DEFAULT_KEEP, versionsKeep: 0, versionsDays: 0, autoSave: true, recoveryMinutes: 0, lockFiles: false };
    const keeper = new Keeper({ ws: { tabs: [tab], fileTabs: [tab] } as unknown as Workspace, prefs: () => prefs, setPrefs: () => {}, flash: (m) => { said.push(m); }, refresh: () => {} }, memoryStore());
    return { went: await keeper.beforeWrite(tab, tab.ref, tab.name, how), requests, said };
  };
  it('asks for permission first, and then about a file changed meanwhile', async () => {
    ui.answer = 0;
    expect(await run('granted', 90_000)).toMatchObject({ went: 'stop', requests: 1 });
    expect(ui.asked).toEqual(['File Changed on Disk']);
    expect(await run('granted', 1)).toMatchObject({ went: 'go', requests: 1 });
    const no = await run('denied', 90_000);
    expect(no).toMatchObject({ went: 'stop', requests: 1 });
    expect(no.said[0]).toContain('didn’t allow saving to a.cdxml');
    // (AutoSave asks for nothing: only a click or key may)
    expect((await run('granted', 90_000, 'autosaved')).requests).toBe(0);
    expect(ui.asked).toHaveLength(1);
  });
});

describe('sizes from a file', () => {
  it('has a dashboard row no lower than its box takes', () => {
    expect([1, 19, 20, 60, 5000, 0, -3, undefined, NaN].map(tileRow)).toEqual([20, 20, 20, 60, 2000, 60, 60, 60, 60]);
    expect(tileGrid({ cols: 12, rowH: 3 }, 1200).rowH).toBe(20);
  });
  it('has arrows no wider than the Drawing Style window takes', () => {
    const big = { arrowWidth: 12, arrowHeadLength: 90, arrowHeadWidth: 25 }, most = { arrowWidth: 5, arrowHeadLength: 30, arrowHeadWidth: 15 };
    expect(cleanStyle({ ...ACS_1996, ...big })).toMatchObject(most);
    const doc = new Doc();
    doc.style = { ...doc.style, ...big };
    doc.edit('Draw', () => { const a = doc.addAtom(0, 0), b = doc.addAtom(14.4, 0); doc.addBond(a.id, b.id); });
    expect(readCdxml(writeCdxml(doc)).doc.style).toMatchObject(most);
  });
});

describe('Animate Reaction ▸ molecules alike but for a double bond', () => {
  /** A chain of carbons at x: its double bond after atom `at`, drawn cis or zigzag. */
  const chain = (doc: Doc, x: number, n: number, at: number, cis = false) => {
    const ids: number[] = [];
    for (let i = 0; i < n; i++) ids.push(doc.addAtom(x + i * 12.5, cis && (i === 0 || i === n - 1) ? 7.2 : cis ? 0 : i % 2 ? 7.2 : 0).id);
    for (let i = 1; i < n; i++) doc.addBond(ids[i - 1], ids[i], i === at + 1 ? 2 : 1);
    return ids;
  };
  /** Which molecule of the second list each of the first goes to. */
  const goes = (from: ((d: Doc, x: number) => number[])[], to: ((d: Doc, x: number) => number[])[]) => {
    const doc = new Doc();
    let a: number[][] = [], b: number[][] = [];
    doc.edit('Draw', () => { a = from.map((f, i) => f(doc, i * 100)); b = to.map((f, i) => f(doc, 1000 + i * 100)); });
    const r = new Renderer(document.createElement('canvas'), document.createElement('canvas'));
    const map = resolve({}, sceneOf(doc, a.flat(), r), sceneOf(doc, b.flat(), r)).nmap;
    return a.map((ids) => [...new Set(ids.map((id) => b.findIndex((m) => m.includes(Number(map.get(String(id)))))))]);
  };
  const one = (d: Doc, x: number) => chain(d, x, 4, 0), two = (d: Doc, x: number) => chain(d, x, 4, 1), cis = (d: Doc, x: number) => chain(d, x, 4, 1, true);
  const water = (d: Doc, x: number) => [d.addAtom(x, 0, 8).id];
  it('go to their own where the order changes', () => {
    expect(goes([one, two], [two, one])).toEqual([[1], [0]]);
    expect(goes([cis, two], [two, cis])).toEqual([[1], [0]]);
    expect(goes([one, cis, two], [two, one, cis])).toEqual([[1], [2], [0]]);
    expect(goes([one, water, two], [two, water, one])).toEqual([[2], [1], [0]]);
  });
  it('keep their partners where there are too many to compare', () => {
    const at = (i: number) => (d: Doc, x: number) => chain(d, x, 6, i);
    const n = 150, map = goes(Array.from({ length: n }, (_, i) => at(i % 3)), Array.from({ length: n }, (_, i) => at((i + 1) % 3)));
    expect(map.filter((to) => to.length !== 1 || to[0] < 0)).toEqual([]);
  }, 60_000);
  it('stay in their places where none is another\'s, and isomerize where they do', () => {
    expect(goes([one, two], [one, two])).toEqual([[0], [1]]);
    expect(goes([two, two], [two, two])).toEqual([[0], [1]]);
    expect(goes([one], [two])).toEqual([[0]]);
    expect(goes([one, two], [two, two])).toEqual([[0], [1]]);
  });
});
