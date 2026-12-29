// @vitest-environment jsdom
//
// Presentation and Design low-severity fixes (batch 841) that need a page: the update offer and
// What's New, the slide list and Slide Sorter, the slide show (black and white screens, ink, the
// All Slides grid), Presenter View's audience window, and the Reaction morph (charges, radicals and
// Map Atoms). Values are the tests' own settings; the chemistry is textbook: methoxide CH3O− has no
// H on its oxygen where methanol has one, and the methyl radical •CH3 has one unpaired electron
// (Organic Chemistry, 2nd ed., Oxford University Press, ch. 8 and 39).

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// (the pictures of slides painted in the show's All Slides grid, counted)
const gridPaints = vi.hoisted(() => ({ n: 0 }));
vi.mock('../src/deck/slide-view', async (orig) => ({
  ...(await orig<typeof import('../src/deck/slide-view')>()),
  paintSlide: (c: HTMLCanvasElement) => { if (c?.closest?.('.show-grid-slide')) gridPaints.n++; return { x: 0, y: 0, k: 1 }; },
  drawDrawing: () => undefined,
}));
vi.mock('@tauri-apps/api/core', () => ({ isTauri: () => false, invoke: async () => null }));
vi.mock('../src/updates', async (orig) => ({
  ...(await orig<typeof import('../src/updates')>()),
  // (the check itself asks the desktop app: here it finds version 9.9.9)
  findRelease: async () => ({ version: '9.9.9', notes: 'Fixed: Something.', install: async () => {} }),
}));

import { Doc } from '../src/model';
import { Deck } from '../src/deck/deck';
import { Player } from '../src/deck/playback';
import { Presenter } from '../src/ui/present';
import { PresenterView } from '../src/ui/presenter-view';
import { SlideList, type SlideListHooks } from '../src/ui/slide-list';
import { UpdateUI } from '../src/ui/update-ui';
import { Renderer, withMeasure } from '../src/render/renderer';
import { arialWidth } from '../src/text-metrics';
import { sceneOf } from '../src/morph/scene';
import { frame, sameSide } from '../src/morph/frame';
import { chemMap } from '../src/morph/atom-map';

const noop = () => undefined;
const ctx2d = new Proxy({}, { get: (_t, k) => (k === 'measureText' ? () => ({ width: 10 }) : k === 'getImageData' ? () => ({ data: new Uint8ClampedArray(4) }) : noop), set: () => true });
const noCanvas = { getContext: () => null } as unknown as HTMLCanvasElement;
const arial = (fn: () => void) => () => withMeasure((t, s) => arialWidth(t, s), fn);

beforeEach(() => {
  (HTMLCanvasElement.prototype as unknown as { getContext: () => unknown }).getContext = () => ctx2d;
  (Element.prototype as { scrollIntoView: () => void }).scrollIntoView = () => {};
  (globalThis as { requestAnimationFrame?: unknown }).requestAnimationFrame = () => 1;
  HTMLMediaElement.prototype.play = function () { return Promise.resolve(); };
  HTMLMediaElement.prototype.pause = noop;
});
afterEach(() => { vi.restoreAllMocks(); document.body.replaceChildren(); });

function deckOf(n: number): Deck {
  const d = Deck.blank(new Doc());
  d.attach();
  d.setLayout('blank');
  for (let i = 1; i < n; i++) d.addSlide('blank');
  return d;
}
const rect = (x: number, y: number, w: number, h: number) => ({ left: x, top: y, right: x + w, bottom: y + h, width: w, height: h, x, y, toJSON: noop }) as DOMRect;

describe('Updates ▸ the update offer names the channel it checked', () => {
  it('says nothing of Stable for a Latest version, when Stable is chosen while it is found', async () => {
    let calls = 0;
    const host = { unkept: () => [], skipped: () => null, skip: noop, channel: () => (calls++ ? 'stable' as const : 'latest' as const), openPage: noop, closing: async () => {} };
    await new UpdateUI(host).quietCheck();
    const h = document.querySelector('.update-box strong')!;
    expect(h.textContent).toBe('Chemweave 9.9.9 is ready');
  });
});

describe("Help ▸ What's New while an update is offered", () => {
  it('shows the notes, and the offer comes back when they close', () => {
    const host = { unkept: () => [], skipped: () => null, skip: noop, channel: () => 'latest' as const, openPage: noop, closing: async () => {} };
    const ui = new UpdateUI(host);
    const call = (name: string, ...a: unknown[]) => (ui as unknown as Record<string, (...x: unknown[]) => void>)[name](...a);
    call('offer', { version: '9.9.9', notes: 'Added: Something.', install: async () => {} });
    call('showWhatsNew', [{ version: '0.1.9', notes: 'Fixed: Something.' }], '0.1.9');
    const notes = document.querySelector<HTMLElement>('.update-box.whats-new');
    expect(notes).not.toBeNull();
    const offer = [...document.querySelectorAll<HTMLElement>('.update-box')].find((b) => !b.classList.contains('whats-new'))!;
    expect(offer.hidden).toBe(true);
    [...notes!.querySelectorAll('button')].find((b) => b.textContent === 'Close')!.click();
    expect(offer.isConnected && !offer.hidden).toBe(true);
  });

  const whatsNewHost = () => ({ unkept: () => [], skipped: () => null, skip: noop, channel: () => 'latest' as const, openPage: noop, closing: async () => {} });
  const offerBox = () => [...document.querySelectorAll<HTMLElement>('.update-box')].find((b) => !b.classList.contains('whats-new'));

  it('File ▸ Check for Updates shows its offer at once, closing the notes', async () => {
    const ui = new UpdateUI(whatsNewHost());
    (ui as unknown as { showWhatsNew: (f: unknown[], n: string) => void }).showWhatsNew([{ version: '0.1.9', notes: 'Fixed: Something.' }], '0.1.9');
    await ui.check();
    const offer = offerBox();
    expect(offer?.isConnected && !offer.hidden).toBe(true);
    expect(document.querySelector('.update-box.whats-new')).toBeNull();
  });

  it('an offer waiting under the notes shows when the notes leave the page some other way', async () => {
    const ui = new UpdateUI(whatsNewHost());
    (ui as unknown as { showWhatsNew: (f: unknown[], n: string) => void }).showWhatsNew([{ version: '0.1.9', notes: 'Fixed: Something.' }], '0.1.9');
    await ui.quietCheck();
    const offer = offerBox()!;
    expect(offer.hidden).toBe(true);
    document.querySelector('.update-box.whats-new')!.remove();
    await new Promise((r) => setTimeout(r, 0));
    expect(offer.hidden).toBe(false);
  });

  it('an update being installed keeps its progress showing under the notes', async () => {
    const ui = new UpdateUI(whatsNewHost());
    let fail: (e: Error) => void = noop;
    (ui as unknown as { offer: (r: unknown) => void }).offer({ version: '9.9.9', notes: '', install: () => new Promise((_ok, no) => { fail = no; }) });
    const offer = offerBox()!;
    [...offer.querySelectorAll('button')].find((b) => b.textContent === 'Install and Restart')!.click();
    await new Promise((r) => setTimeout(r, 0));
    (ui as unknown as { showWhatsNew: (f: unknown[], n: string) => void }).showWhatsNew([{ version: '0.1.9', notes: 'Fixed: Something.' }], '0.1.9');
    expect(offer.hidden).toBe(false);
    fail(new Error('no disk space'));
    await new Promise((r) => setTimeout(r, 0));
    expect(offer.hidden).toBe(false);
    expect(offer.querySelector('.update-progress')!.textContent).toContain('didn’t install');
  });
});

const listHooks = (deck: Deck): SlideListHooks => ({ go: (i) => deck.go(i), remove() {}, duplicate() {}, add() {}, copy() {}, cut() {}, paste() {}, menu() {} });
function listOf(deck: Deck, grid = false): SlideList {
  const el = document.createElement('div');
  document.body.append(el);
  const list = new SlideList(el, listHooks(deck), { grid });
  list.show(deck);
  return list;
}

describe('Slides ▸ a slide dropped just above the first slide of a section', () => {
  it('goes into that section, not at the end of the one before', () => {
    const d = deckOf(4);
    const a = d.addSection(0, 'A'), b = d.addSection(2, 'B');
    const list = listOf(d);
    const l = list as unknown as { items: (HTMLElement | null)[]; heads: { el: HTMLElement }[]; list: HTMLElement; dragFrom: number[] | null; onDrop: (e: unknown, end?: boolean) => void };
    // the slides one under another, 100 px each, the headings out of the way
    l.items.forEach((it, i) => { if (it) it.getBoundingClientRect = () => rect(0, 1000 + i * 100, 100, 90); });
    for (const h of l.heads) h.el.getBoundingClientRect = () => rect(0, -500, 100, 10);
    l.list.getBoundingClientRect = () => rect(0, 0, 200, 2000);
    // (a column, as app.css sets it: with no style sheet a flex direction reads as "row")
    l.list.style.flexDirection = 'column';
    const moved = d.slides[0];
    l.dragFrom = [0];
    // just above slide 3, the first of B
    l.onDrop({ clientX: 50, clientY: 1000 + 2 * 100 + 5, preventDefault: noop });
    expect(moved.section).toBe(b);
    expect(d.slides.indexOf(moved)).toBe(1);
    expect(d.slides[0].section).toBe(a);
  });
});

describe('Slides ▸ Up and Down in Slide Sorter', () => {
  it('go a row at a time as the rows show, a section starting a row and folded slides passed over', () => {
    const d = deckOf(7);
    d.addSection(0, 'A');
    const b = d.addSection(3, 'B');
    d.addSection(5, 'C');
    const list = listOf(d, true);
    const l = list as unknown as { list: HTMLElement; thumbW: number; onKey: (e: KeyboardEvent) => void };
    // two slides a row
    Object.defineProperty(l.list, 'clientWidth', { value: 2 * (l.thumbW + 40) + 1, configurable: true });
    const key = (k: string) => l.onKey(new KeyboardEvent('keydown', { key: k }));
    // rows: A [0 1] [2], B [3 4], C [5 6]
    d.go(1);
    key('ArrowDown');
    expect(d.index).toBe(2);
    key('ArrowDown');
    expect(d.index).toBe(3);
    key('ArrowUp');
    expect(d.index).toBe(2);
    key('ArrowUp');
    expect(d.index).toBe(0);
    // B folded: down from A's last row goes to C
    d.go(2);
    d.fold(b, true);
    list.show(d);
    key('ArrowDown');
    expect(d.index).toBe(5);
  });

  it('from a slide in a folded section go to the nearest slide that shows', () => {
    const d = deckOf(7);
    d.addSection(0, 'A');
    const b = d.addSection(3, 'B');
    d.addSection(5, 'C');
    d.go(3);
    d.fold(b, true);
    const list = listOf(d, true);
    const l = list as unknown as { list: HTMLElement; thumbW: number; onKey: (e: KeyboardEvent) => void };
    Object.defineProperty(l.list, 'clientWidth', { value: 2 * (l.thumbW + 40) + 1, configurable: true });
    l.onKey(new KeyboardEvent('keydown', { key: 'ArrowDown' }));
    expect(d.index).toBe(5);
    d.go(4);
    l.onKey(new KeyboardEvent('keydown', { key: 'ArrowUp' }));
    expect(d.index).toBe(2);
  });

  it('go by the rows the slides are laid out on, where they are laid out', () => {
    const d = deckOf(6);
    const list = listOf(d, true);
    const l = list as unknown as { items: (HTMLElement | null)[]; list: HTMLElement; thumbW: number; onKey: (e: KeyboardEvent) => void };
    // an estimate of two a row, but three a row laid out
    Object.defineProperty(l.list, 'clientWidth', { value: 2 * (l.thumbW + 40) + 1, configurable: true });
    l.items.forEach((it, i) => {
      Object.defineProperty(it!, 'offsetHeight', { value: 90, configurable: true });
      Object.defineProperty(it!, 'offsetTop', { value: 20 + Math.floor(i / 3) * 120, configurable: true });
    });
    d.go(1);
    l.onKey(new KeyboardEvent('keydown', { key: 'ArrowDown' }));
    expect(d.index).toBe(4);
  });
});

function showWith(d: Deck, opts = {}): Promise<Presenter> {
  const show = new Presenter();
  return show.start(d, 0, { windowed: true, ...opts }).then(() => show);
}
const keyIn = (k: string, more: KeyboardEventInit = {}) => document.querySelector('.present')!.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...more }));

const behind = (p: Player) => (p as unknown as { behind: HTMLCanvasElement | null }).behind;

describe('Slides ▸ a transition under a black screen', () => {
  it('ends behind the screen, and the show stops painting', () => {
    const d = deckOf(2);
    d.slides[1].transition = { kind: 'fade', dur: 0.5 };
    const canvas = document.createElement('canvas');
    document.body.append(canvas);
    const p = new Player(canvas, d);
    p.resize(960, 540, 1);
    p.show(0);
    const cover = vi.fn();
    p.cover = cover;
    p.next();
    const moving = () => (p as unknown as { moving: unknown }).moving;
    expect(moving()).not.toBeNull();
    const now = performance.now();
    p.paint();
    vi.spyOn(performance, 'now').mockReturnValue(now + 5000);
    p.paint();
    expect(moving()).toBeNull();
    expect(p.i).toBe(1);
    expect(cover).toHaveBeenCalled();
    // (the canvas it was played into goes once it has ended)
    expect(behind(p)).toBeNull();
    p.stop();
  });

  it('lets the canvas behind the screen go when the show stops or the screen goes', () => {
    const d = deckOf(3);
    d.slides[1].transition = { kind: 'fade', dur: 0.5 };
    d.slides[2].transition = { kind: 'fade', dur: 0.5 };
    const canvas = document.createElement('canvas');
    document.body.append(canvas);
    const p = new Player(canvas, d);
    p.resize(960, 540, 1);
    p.show(0);
    p.cover = vi.fn();
    p.next();
    p.paint();
    const b = behind(p)!;
    expect(b).not.toBeNull();
    p.stop();
    expect(behind(p)).toBeNull();
    expect(b.width).toBe(0);
    p.show(1);
    p.next();
    p.paint();
    expect(behind(p)).not.toBeNull();
    p.cover = null;
    expect(behind(p)).toBeNull();
    p.stop();
  });
});

describe('Slides ▸ ink under a black or white screen', () => {
  it('hides, and the pen takes no clicks there', async () => {
    const show = await showWith(deckOf(2));
    keyIn('p', { ctrlKey: true });
    const ink = document.querySelector<HTMLCanvasElement>('canvas.show-ink')!;
    expect(ink.style.pointerEvents).toBe('auto');
    keyIn('b');
    expect(ink.style.visibility).toBe('hidden');
    expect(ink.style.pointerEvents).toBe('none');
    keyIn('b');
    expect(ink.style.visibility).toBe('');
    expect(ink.style.pointerEvents).toBe('auto');
    show.stop();
  });
});

describe('Slides ▸ a custom show playing a slide twice', () => {
  it('goes on from the place picked, not the slide\'s first place', async () => {
    const d = deckOf(2);
    const show = await showWith(d, { order: [0, 1, 0, 1] });
    keyIn('g');
    const tiles = document.querySelectorAll<HTMLButtonElement>('.show-grid-slide');
    expect(tiles.length).toBe(4);
    tiles[2].click();
    const p = (show as unknown as { player: Player }).player;
    expect(p.i).toBe(0);
    expect(p.position).toBe(2);
    show.stop();
  });

  it('End goes to the last place of the show in the slide show, not the slide\'s first place', async () => {
    const show = await showWith(deckOf(2), { order: [0, 1, 0] });
    keyIn('End');
    const p = (show as unknown as { player: Player }).player;
    expect([p.i, p.position]).toEqual([0, 2]);
    keyIn('Home');
    expect([p.i, p.position]).toEqual([0, 0]);
    show.stop();
  });
});

/** A Presenter View with a show, without its window: what the audience window's messages do. */
function presenterWith(d: Deck) {
  const pv = Object.create(PresenterView.prototype) as Record<string, unknown>;
  const canvas = document.createElement('canvas');
  const player = new Player(canvas, d);
  player.show(0);
  const sent: unknown[] = [];
  Object.assign(pv, { deck: d, player, link: { send: (m: unknown) => sent.push(m) }, audience: 'none', blank: null, ink: null, root: document.body, typed: '' });
  pv.update = vi.fn();
  return { pv, sent, heard: (m: unknown) => (pv.heard as (m: unknown) => void).call(pv, m) };
}

describe('Slides ▸ a custom show playing a slide twice ▸ Presenter View', () => {
  it('End goes to the last place of the show, here and in the audience window', () => {
    const { pv, sent } = presenterWith(deckOf(2));
    const player = pv.player as Player;
    player.order = [0, 1, 0];
    player.show(0, { pos: 0 });
    (pv.onKey as (e: KeyboardEvent) => void).call(pv, new KeyboardEvent('keydown', { key: 'End' }));
    expect([player.i, player.position]).toEqual([0, 2]);
    expect(sent).toContainEqual({ kind: 'go', i: 0, pos: 2 });
  });
});

describe('Slides ▸ Presenter View when the audience window reloads', () => {
  it('shows the audience window as open again', () => {
    const { pv, heard } = presenterWith(deckOf(2));
    heard({ kind: 'hello' });
    expect(pv.audience).not.toBe('none');
    expect(pv.update).toHaveBeenCalled();
  });

  it('closes the reloaded window when the show ends', () => {
    const { pv, heard } = presenterWith(deckOf(2));
    const win = { closed: false, close: vi.fn() };
    Object.assign(pv, { audience: 'window', audienceWin: win });
    // the window reloads: bye as it unloads, hello as it loads again
    heard({ kind: 'bye' });
    heard({ kind: 'hello' });
    (pv.closeAudience as () => void).call(pv);
    expect(win.close).toHaveBeenCalled();
  });
});

describe('Slides ▸ a key with Ctrl in the audience window', () => {
  it('reaches Presenter View with Ctrl held', () => {
    const { pv, heard } = presenterWith(deckOf(2));
    const got: KeyboardEvent[] = [];
    pv.onKey = (e: KeyboardEvent) => { got.push(e); };
    heard({ kind: 'key', key: 'p', ctrl: true });
    expect(got[0].key).toBe('p');
    expect(got[0].ctrlKey).toBe(true);
  });
});

describe('Slides ▸ Morph and a charged atom', () => {
  it('reads methoxide\'s O− without the H methanol\'s OH has', arial(() => {
    const doc = new Doc();
    const ids = doc.edit('b', () => {
      const c1 = doc.addAtom(0, 0, 6), o1 = doc.addAtom(14.4, 0, 8, { charge: -1 });
      const c2 = doc.addAtom(100, 0, 6), o2 = doc.addAtom(114.4, 0, 8);
      doc.addBond(c1.id, o1.id, 1);
      doc.addBond(c2.id, o2.id, 1);
      return [o1.id, o2.id, c1.id, c2.id];
    });
    const sc = sceneOf(doc, ids, new Renderer(noCanvas, noCanvas));
    expect(sc.nodes.get(String(ids[0]))!.label!.canon).toBe('O');
    expect(sc.nodes.get(String(ids[1]))!.label!.canon).toBe('OH');
  }));
});

describe('Slides ▸ Morph and radicals', () => {
  it('draws a radical\'s dot, and a radical-ion sign with its dot', arial(() => {
    const doc = new Doc();
    const ids = doc.edit('b', () => {
      // •CH3, and a radical cation drawn with its sign on a nitrogen
      const c = doc.addAtom(0, 0, 6, { radical: 'doublet' });
      const n = doc.addAtom(100, 0, 7, { radical: 'doublet', charge: 1, hideCharge: true });
      const c2 = doc.addAtom(114.4, 0, 6);
      doc.addBond(n.id, c2.id, 1);
      return [c.id, n.id, c2.id];
    });
    const sc = sceneOf(doc, ids, new Renderer(noCanvas, noCanvas));
    const methyl = sc.nodes.get(String(ids[0]))!, cation = sc.nodes.get(String(ids[1]))!;
    expect(methyl.dots?.map((g) => g.text)).toEqual(['•']);
    expect(cation.charge!.glyph.text.startsWith('•')).toBe(true);
    const nmap = new Map([...sc.nodes.keys()].map((k) => [k, k]));
    const f = frame(sc, sc, { nmap, bmap: new Map([...sc.bonds.keys()].map((k) => [k, k])), shifts: new Map(), slides: [] }, 0.5);
    expect(f.texts.filter((t) => t.text === '•').length).toBe(1);
  }));

  it('puts a radical-ion sign\'s dot after the head element, not on it, when an H is stacked above it (R2PH•+)', arial(() => {
    // a dimethylphosphine radical cation, (CH3)2PH•+ (textbook radical-ion notation: Clayden, Greeves and Warren,
    // Organic Chemistry, 2nd ed., chapter 37): two bonds below P put its H above it, wider in Arial than P
    const doc = new Doc();
    const ids = doc.edit('b', () => {
      const p = doc.addAtom(100, 100, 15, { radical: 'doublet', charge: 1, hideCharge: true });
      const out = [p.id];
      for (const ang of [210, 330]) {
        const c = doc.addAtom(100 + 14.4 * Math.cos((ang * Math.PI) / 180), 100 - 14.4 * Math.sin((ang * Math.PI) / 180), 6);
        doc.addBond(p.id, c.id, 1);
        out.push(c.id);
      }
      return out;
    });
    const sc = sceneOf(doc, ids, new Renderer(noCanvas, noCanvas));
    const node = sc.nodes.get(String(ids[0]))!;
    const P = node.label!.glyphs.find((g) => g.text === 'P')!, H = node.label!.glyphs.find((g) => g.text === 'H')!;
    // (the H is on a line of its own, and ends past the P)
    expect(H.dy).not.toBeCloseTo(P.dy, 1);
    expect(H.dx + arialWidth('H', H.size)).toBeGreaterThan(P.dx + arialWidth('P', P.size));
    expect(node.charge!.glyph.text).toBe('•+');
    expect(node.charge!.glyph.dx).toBeGreaterThanOrEqual(P.dx + arialWidth('P', P.size) - 0.01);
  }));

  it('draws a radical\'s dot as big as the still drawing\'s, and clear of a charge beside a bare carbon', arial(() => {
    const doc = new Doc();
    const ids = doc.edit('b', () => {
      // a carbon radical cation read from a file: its + beside it, and its dot drawn for it
      const c = doc.addAtom(0, 0, 6, { radical: 'doublet', charge: 1 });
      const l = doc.addAtom(-12.5, 7.2, 6), r = doc.addAtom(12.5, 7.2, 6);
      doc.addBond(c.id, l.id, 1);
      doc.addBond(c.id, r.id, 1);
      return [c.id, l.id, r.id];
    });
    const sc = sceneOf(doc, ids, new Renderer(noCanvas, noCanvas));
    const n = sc.nodes.get(String(ids[0]))!;
    const dot = n.dots![0];
    // (a '•' is about 0.27 em across: the dot is the still one's, 2 × 0.6 pt)
    expect(dot.size * 0.27).toBeCloseTo(1.2, 1);
    const g = n.charge!.glyph;
    const w = arialWidth(g.text, g.size), dw = arialWidth('•', dot.size);
    const sign = { x: g.dx + w / 2, y: g.dy - g.size * 0.35 }, at = { x: dot.dx + dw / 2, y: dot.dy - dot.size * 0.33 };
    expect(Math.hypot(sign.x - at.x, sign.y - at.y)).toBeGreaterThan(g.size * 0.5);
  }));

  it('a radical-ion sign •+ that becomes a plain + crossfades, not stays', arial(() => {
    const doc = new Doc();
    const ids = doc.edit('b', () => {
      const n1 = doc.addAtom(0, 0, 7, { radical: 'doublet', charge: 1, hideCharge: true }), c1 = doc.addAtom(14.4, 0, 6);
      const n2 = doc.addAtom(100, 0, 7, { charge: 1 }), c2 = doc.addAtom(114.4, 0, 6);
      doc.addBond(n1.id, c1.id, 1);
      doc.addBond(n2.id, c2.id, 1);
      return [n1.id, c1.id, n2.id, c2.id];
    });
    const r = new Renderer(noCanvas, noCanvas);
    const A = sceneOf(doc, ids.slice(0, 2), r), B = sceneOf(doc, ids.slice(2), r);
    const nmap = new Map([[String(ids[0]), String(ids[2])], [String(ids[1]), String(ids[3])]]);
    const f = frame(A, B, { nmap, bmap: new Map(), shifts: new Map(), slides: [] }, 0.5);
    const signs = f.texts.filter((t) => t.text.endsWith('+'));
    expect(signs.map((t) => t.text).sort()).toEqual(['+', '•+']);
    expect(signs.every((t) => t.alpha < 1)).toBe(true);
  }));
});

function mapPairs(left: { label?: string }[], leftBonds: [number, number][], right: { label?: string }[], rightBonds: [number, number][]) {
  const doc = new Doc();
  const A: number[] = [], B: number[] = [];
  doc.edit('b', () => {
    left.forEach(({ label }, i) => A.push(doc.addAtom(i * 14.4, 0, 6, { label }).id));
    right.forEach(({ label }, i) => B.push(doc.addAtom(3000 + i * 14.4, 0, 6, { label }).id));
    for (const [x, y] of leftBonds) doc.addBond(A[x], A[y], 1);
    for (const [x, y] of rightBonds) doc.addBond(B[x], B[y], 1);
  });
  const r = new Renderer(noCanvas, noCanvas);
  return { m: chemMap(doc, sceneOf(doc, A, r), sceneOf(doc, B, r), new Map()), A: A.map(String), B: B.map(String) };
}

describe('Slides ▸ Map Atoms with a group label and a plain carbon', () => {
  it('a CO2Me label with no partner leaves the carbons beside it free to pair', arial(() => {
    // CO2Me–CH2–CH3 against CO2Et–CHO: the carbons pair with the labels written with a carbon
    const { m, A, B } = mapPairs([{ label: 'CO2Me' }, {}, {}], [[0, 1], [1, 2]], [{ label: 'CO2Et' }, { label: 'CHO' }], [[0, 1]]);
    expect(m.size).toBe(2);
    expect(m.has(A[0])).toBe(false);
    expect(B.every((b) => [...m.values()].includes(b))).toBe(true);
  }));
});

describe('Slides ▸ Map Atoms on many small structures', () => {
  it('does not copy the whole pairing for every seed it tries', arial(() => {
    const doc = new Doc();
    const A: number[] = [], B: number[] = [];
    doc.edit('b', () => { for (let i = 0; i < 300; i++) { A.push(doc.addAtom(i * 30, 0, 8).id); B.push(doc.addAtom(i * 30, 5000, 8).id); } });
    const r = new Renderer(noCanvas, noCanvas);
    const a = sceneOf(doc, A, r), b = sceneOf(doc, B, r);
    // every read of a map or set of 100 or more (a copy of the pairing reads it whole) is counted:
    // the time grew with the square of the structures before (a copy for each seed tried, some
    // 60,000 reads here and about 4.7 s for a thousand a side), once or so now
    let reads = 0;
    const mapIt = Map.prototype[Symbol.iterator], setIt = Set.prototype[Symbol.iterator];
    Map.prototype[Symbol.iterator] = function (this: Map<unknown, unknown>) { if (this.size >= 100) reads++; return mapIt.call(this); } as typeof mapIt;
    Set.prototype[Symbol.iterator] = function (this: Set<unknown>) { if (this.size >= 100) reads++; return setIt.call(this); } as typeof setIt;
    let m: Map<string, string>;
    try { m = chemMap(doc, a, b, new Map()); } finally { Map.prototype[Symbol.iterator] = mapIt; Set.prototype[Symbol.iterator] = setIt; }
    expect(m.size).toBe(300);
    expect(reads).toBeLessThan(30);
  }));
});

describe('Slides ▸ the slide show\'s All Slides grid, Up and Down on the first or last row', () => {
  it('stay where they are rather than moving sideways, as the Slide Sorter does', async () => {
    const show = await showWith(deckOf(5));
    keyIn('g');
    const tiles = [...document.querySelectorAll<HTMLButtonElement>('.show-grid-slide')];
    // (three a row: 0 1 2 / 3 4)
    tiles.forEach((t, i) => Object.defineProperty(t, 'offsetTop', { value: 20 + Math.floor(i / 3) * 120, configurable: true }));
    const focused = () => tiles.indexOf(document.activeElement as HTMLButtonElement);
    tiles[1].focus();
    keyIn('ArrowUp');
    expect(focused()).toBe(1);
    tiles[3].focus();
    keyIn('ArrowDown');
    expect(focused()).toBe(3);
    // (a row below that is shorter: its last slide)
    tiles[2].focus();
    keyIn('ArrowDown');
    expect(focused()).toBe(4);
    keyIn('ArrowUp');
    expect(focused()).toBe(1);
    show.stop();
  });
});

describe('Slides ▸ Morph: radical dots and radical-ion signs (batch 1311)', () => {
  it('a radical-ion sign after a label has its dot after the label, not in its last letter', arial(() => {
    const doc = new Doc();
    const ids = doc.edit('b', () => {
      // a nitrogen radical cation (an aminium radical, R–NH2•+), drawn with its sign
      const n = doc.addAtom(100, 0, 7, { radical: 'doublet', charge: 1, hideCharge: true });
      const c = doc.addAtom(85.6, 0, 6);
      doc.addBond(n.id, c.id, 1);
      return [n.id, c.id];
    });
    const sc = sceneOf(doc, ids, new Renderer(noCanvas, noCanvas));
    const cation = sc.nodes.get(String(ids[0]))!;
    const g = cation.charge!.glyph;
    expect(g.text.startsWith('•')).toBe(true);
    // (where the label's last letter ends: the 2 of NH2)
    const end = Math.max(...cation.label!.glyphs.map((x) => x.dx + arialWidth(x.text, x.size)));
    expect(g.dx).toBeGreaterThanOrEqual(end - 0.01);
  }));

  it('a dot whose spot moves to the other side of its atom fades across, never passing over the atom', arial(() => {
    const doc = new Doc();
    const ids = doc.edit('b', () => {
      // a methyl-type radical carbon with its partner on the left (dot to the right), and the same with its partner on the right
      const a = doc.addAtom(0, 0, 6, { radical: 'doublet' }), l = doc.addAtom(-14.4, 0, 6);
      const b = doc.addAtom(1000, 0, 6, { radical: 'doublet' }), r = doc.addAtom(1014.4, 0, 6);
      doc.addBond(a.id, l.id, 1);
      doc.addBond(b.id, r.id, 1);
      return [a.id, l.id, b.id, r.id];
    });
    const rr = new Renderer(noCanvas, noCanvas);
    const A = sceneOf(doc, ids.slice(0, 2), rr), B = sceneOf(doc, ids.slice(2), rr);
    const da = A.nodes.get(String(ids[0]))!.dots!, db = B.nodes.get(String(ids[2]))!.dots!;
    // (the two spots are on opposite sides of the carbon)
    expect(da[0].dx * db[0].dx).toBeLessThan(0);
    const nmap = new Map([[String(ids[0]), String(ids[2])], [String(ids[1]), String(ids[3])]]);
    const f = frame(A, B, { nmap, bmap: new Map(), shifts: new Map(), slides: [] }, 0.5);
    const dots = f.texts.filter((t) => t.text === '•');
    expect(dots.length).toBeGreaterThan(0);
    expect(dots.every((t) => t.alpha < 1)).toBe(true);
  }));

  it('tells the side of a dot from the atom to its middle, not to where its glyph is put', arial(() => {
    const doc = new Doc();
    const ids = doc.edit('b', () => {
      // a methyl-type radical carbon with its partner on the left: its dot is on the right
      const a = doc.addAtom(0, 0, 6, { radical: 'doublet' }), l = doc.addAtom(-14.4, 0, 6);
      doc.addBond(a.id, l.id, 1);
      return [a.id, l.id];
    });
    const d = sceneOf(doc, ids, new Renderer(noCanvas, noCanvas)).nodes.get(String(ids[0]))!.dots![0];
    // (the dot's middle, kept with it, is where the glyph is put plus half its width, less its baseline)
    expect(d.spot).toBeDefined();
    expect(d.spot!.x).toBeGreaterThan(d.dx);
    // (no source needed: offsets in points) two spots a little under a right angle apart, whose glyphs' places
    // (moved left 1 and down 1.2, as a dot's are) look more than a right angle apart
    const at = (x: number, y: number) => ({ dx: x - 1, dy: y + 1.2, spot: { x, y } });
    expect(sameSide(at(0.5, -3), at(3, 0.3))).toBe(true);
    expect(sameSide(at(-3, 0), at(3, 0))).toBe(false);
  }));

  it('pairs each dot with the nearest spot, not the one in the same place in the list', async () => {
    const { nearestDots } = await import('../src/morph/frame');
    // (no source needed: offsets in points, a triplet's two dots listed the other way round)
    expect(nearestDots([{ dx: -5, dy: 0 }, { dx: 5, dy: 0 }], [{ dx: 5, dy: 1 }, { dx: -5, dy: 1 }])).toEqual([1, 0]);
    expect(nearestDots([{ dx: -5, dy: 0 }, { dx: 5, dy: 0 }], [{ dx: -5, dy: 1 }, { dx: 5, dy: 1 }])).toEqual([0, 1]);
  });
});

describe('Slides ▸ the slide show\'s All Slides grid and pictures still loading', () => {
  it('paints its slides again once a picture has loaded', async () => {
    const { imageFor } = await import('../src/render/images');
    const show = await showWith(deckOf(2));
    const opened = gridPaints.n;
    keyIn('g');
    await new Promise((r) => setTimeout(r, 20));
    const before = gridPaints.n;
    expect(before).toBe(opened + 2);
    // a picture finishes loading (no source needed: a placeholder picture's data)
    const made: HTMLImageElement[] = [];
    const Was = globalThis.Image;
    globalThis.Image = class extends Was { constructor() { super(); made.push(this); } } as typeof Image;
    try { imageFor('data:image/png;base64,iVBORw0KGgo='); } finally { globalThis.Image = Was; }
    (made[0].onload as () => void)();
    await new Promise((r) => setTimeout(r, 250));
    expect(gridPaints.n).toBe(before + 2);
    show.stop();
  });

  it('paints again a few times at most, and not once what it paints for is gone', async () => {
    const { imageFor, repaintWhenPictures } = await import('../src/render/images');
    let k = 0;
    const loaded = async () => {
      const made: HTMLImageElement[] = [];
      const Was = globalThis.Image;
      globalThis.Image = class extends Was { constructor() { super(); made.push(this); } } as typeof Image;
      try { imageFor(`data:image/png;base64,aVZCT1J3MEtHZ289${k++}`); } finally { globalThis.Image = Was; }
      (made[0].onload as () => void)();
      await new Promise((r) => setTimeout(r, 20));
    };
    let n = 0, alive = true;
    repaintWhenPictures(() => alive, () => { n++; }, 0, 2);
    await loaded();
    await loaded();
    await loaded();
    expect(n).toBe(2);
    let m = 0;
    repaintWhenPictures(() => alive, () => { m++; }, 0);
    await loaded();
    alive = false;
    await loaded();
    expect(m).toBe(1);
  });
});
