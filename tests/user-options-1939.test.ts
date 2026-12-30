// @vitest-environment jsdom
//
// Options people can choose, and what each does either way: nudge distances, the mouse wheel, the end of a slide
// show, a GIF that loops, stereo labels without parentheses and their size, deuterium as D. The defaults are what the
// program did before. Values are the tests' own settings (the structures are textbook ones).

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/deck/slide-view', async (orig) => ({
  ...(await orig<typeof import('../src/deck/slide-view')>()),
  paintSlide: (c: HTMLCanvasElement, w: number, h: number, dpr: number, p: { size: { w: number; h: number } }) => {
    c.width = Math.round(w * dpr);
    c.height = Math.round(h * dpr);
    const k = Math.min(w / p.size.w, h / p.size.h);
    return { x: (w - p.size.w * k) / 2, y: (h - p.size.h * k) / 2, k };
  },
  drawDrawing: () => undefined,
}));
vi.mock('@tauri-apps/api/core', () => ({ isTauri: () => false }));

import { Doc, type Atom, type StereoInfo } from '../src/model';
import { Deck } from '../src/deck/deck';
import { Editor } from '../src/editor/editor';
import { Renderer } from '../src/render/renderer';
import { COMMAND_NAMES, nameNudges } from '../src/editor/keymap';
import { DEFAULT_NUDGE, nudgeStep, parseNudge, wheelZooms } from '../src/editor/input-prefs';
import { DEFAULT_SETTINGS, parseSettings } from '../src/settings';
import { readShowPr, showPrXml, type ShowSetup } from '../src/deck/show-setup';
import { deckData } from '../src/deck/show-link';
import { encodeGif } from '../src/morph/gif';
import { Presenter } from '../src/ui/present';
import { PresenterView } from '../src/ui/presenter-view';
import { setUpShow } from '../src/ui/show-setup-dialog';
import { StylePanel } from '../src/ui/style-panel';
import { formulaOf, moleculeFormula } from '../src/ui/crystal-dialog';
import { atomStereoText, axialStyle, bondStereoText, setStereoSize, setStereoText, stereoDisagrees, StereoPlacer } from '../src/chem/stereo';
import { stereoLook } from '../src/chem/stereo-look';
import { writePptx } from '../src/io/pptx-write';
import { readPptx } from '../src/io/pptx-read';
import { defaultMaster, WIDE } from '../src/deck/deck';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { arialWidth } from '../src/text-metrics';

const noop = () => undefined;
const PPTX = { async picture() { return null; }, async svgToPng() { return new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 40, 0, 0, 0, 30]); } };
const ctx: unknown = new Proxy({}, {
  get: (_t, k) => (k === 'measureText' ? (s: string) => ({ width: s.length * 5, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 })
    : k === 'getTransform' ? () => new DOMMatrix()
    : k === 'createLinearGradient' || k === 'createPattern' || k === 'createRadialGradient' ? () => ({ addColorStop: noop })
    : noop),
  set: () => true,
});

beforeEach(() => {
  (HTMLCanvasElement.prototype as unknown as { getContext: () => unknown }).getContext = () => ctx;
  window.requestAnimationFrame = () => 1;
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.open = true; };
  HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) { this.open = false; };
  (globalThis as unknown as { Path2D?: unknown }).Path2D ??= class { constructor() { return new Proxy(this, { get: () => () => {} }); } };
});
afterEach(() => {
  document.body.innerHTML = '';
  Object.assign(stereoLook, { parens: true, size: 75 });
  axialStyle.helicity = false;
  nameNudges(DEFAULT_NUDGE.small, DEFAULT_NUDGE.large);
});

describe('nudge distances', () => {
  it('are 1 and 10 pt until changed, and read only as distances', () => {
    expect(DEFAULT_SETTINGS.nudge).toEqual({ small: 1, large: 10, pages: false });
    expect(parseSettings(JSON.stringify({ nudge: { small: 0.25, large: 36 } })).nudge).toEqual({ small: 0.25, large: 36, pages: false });
    expect(parseNudge({ small: 0, large: -3 })).toEqual(DEFAULT_NUDGE);
    expect(parseNudge({ small: 'far', large: null })).toEqual(DEFAULT_NUDGE);
    expect(parseNudge(null)).toEqual(DEFAULT_NUDGE);
    expect(nudgeStep('', 4)).toBe(4);
    expect(nudgeStep('2.5', 4)).toBe(2.5);
    expect(nudgeStep(1e9, 4)).toBe(500);
  });
  it('are in the commands\' names', () => {
    nameNudges(0.5, 20);
    expect(COMMAND_NAMES['nudge-left']).toBe('Nudge Left 0.5 pt');
    expect(COMMAND_NAMES['nudge-far-down']).toBe('Nudge Down 20 pt');
  });
});

describe('the mouse wheel', () => {
  const setup = () => {
    const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
    host.append(scene, overlay);
    document.body.append(host);
    const r = new Renderer(scene, overlay);
    r.resize(500, 300, 1);
    const ed = new Editor(new Doc(), r, host);
    const wheel = (o: WheelEventInit) => {
      const was = { ...r.view };
      overlay.dispatchEvent(new WheelEvent('wheel', { deltaY: 100, bubbles: true, cancelable: true, ...o }));
      return r.view.scale !== was.scale ? 'zoom' : r.view.oy !== was.oy ? 'scroll' : r.view.ox !== was.ox ? 'sideways' : 'nothing';
    };
    return { ed, wheel };
  };
  const key = (type: string, k: string, o: KeyboardEventInit = {}) => window.dispatchEvent(new KeyboardEvent(type, { key: k, ...o }));

  it('scrolls, and zooms with Ctrl, until changed', () => {
    const { wheel } = setup();
    expect(DEFAULT_SETTINGS.wheel).toBe('scroll');
    expect(wheel({})).toBe('scroll');
    expect(wheel({ ctrlKey: true })).toBe('zoom');
    expect(wheel({ metaKey: true })).toBe('zoom');
    expect(wheel({ shiftKey: true })).toBe('sideways');
  });
  it('zooms, and scrolls with Ctrl, when set so', () => {
    const { ed, wheel } = setup();
    ed.wheelDoes = () => 'zoom';
    expect(wheel({})).toBe('zoom');
    expect(wheel({ shiftKey: true })).toBe('sideways');
    key('keydown', 'Control', { ctrlKey: true });
    expect(wheel({ ctrlKey: true })).toBe('scroll');
    // (one of two held Ctrl keys let go)
    key('keyup', 'Control', { ctrlKey: true });
    expect(wheel({ ctrlKey: true })).toBe('scroll');
    key('keyup', 'Control');
    expect(wheel({ metaKey: true })).toBe('scroll');
  });
  it('a sideways turn, or two fingers across a trackpad, scrolls sideways either way', () => {
    const { ed, wheel } = setup();
    for (const does of ['scroll', 'zoom'] as const) { ed.wheelDoes = () => does; expect(wheel({ deltaX: 60, deltaY: 0 })).toBe('sideways'); }
  });
  it('a Ctrl pressed before this window had the keys counts as held once the pointer moves', () => {
    const { ed, wheel } = setup();
    ed.wheelDoes = () => 'zoom';
    const move = (ctrlKey: boolean) => window.dispatchEvent(new MouseEvent('pointermove', { ctrlKey }));
    move(true);
    expect(wheel({ ctrlKey: true })).toBe('scroll');
    move(false);
    expect(wheel({ ctrlKey: true })).toBe('zoom');
  });
  it('a trackpad\'s pinch (a wheel with Ctrl and no key held) zooms either way', () => {
    const { ed, wheel } = setup();
    for (const does of ['scroll', 'zoom'] as const) { ed.wheelDoes = () => does; expect(wheel({ ctrlKey: true })).toBe('zoom'); }
    // (a Ctrl let go in another window is not still held)
    key('keydown', 'Control', { ctrlKey: true });
    window.dispatchEvent(new Event('blur'));
    expect(wheel({ ctrlKey: true })).toBe('zoom');
    expect(wheelZooms('zoom', { ctrlKey: true, metaKey: false, shiftKey: false, deltaX: 0, deltaY: 9 }, true)).toBe(false);
  });
  it('is read from the settings file only when it is one of the two', () => {
    expect(parseSettings('{"wheel":"zoom"}').wheel).toBe('zoom');
    expect(parseSettings('{"wheel":"spin"}').wheel).toBe('scroll');
  });
});

describe('End with black slide', () => {
  const root = (xml: string) => new DOMParser().parseFromString(`<p:presentationPr xmlns:p="p">${xml}</p:presentationPr>`, 'application/xml').documentElement;
  const deck = () => { const d = Deck.blank(new Doc()); d.attach(); d.addSlide('blank'); return d; };
  const blank = (s: unknown) => (s as { blank: string | null }).blank;
  const next = (s: unknown) => (s as { next(): void }).next();

  it('goes with the presentation, and a new one has nothing to save', () => {
    expect(showPrXml({ type: 'speaker' }, [])).toBe('');
    for (const s of [{ type: 'speaker', noEndScreen: true }, { type: 'window', noEndScreen: true, from: 2, to: 3 }] as ShowSetup[]) expect(readShowPr(root(showPrXml(s, [])))).toEqual(s);
    expect(readShowPr(root('<p:showPr showNarration="1"><p:present/><p:sldAll/><p:extLst><p:ext uri="{OTHER}"/></p:extLst></p:showPr>'))).toEqual({ type: 'speaker' });
  });
  it('off: the show stays on the last slide; on: the end screen comes, then the show ends', async () => {
    const show = new Presenter();
    await show.start(deck(), 1, { windowed: true, noEndScreen: true });
    next(show); next(show); next(show);
    expect(blank(show)).toBeNull();
    expect(show.running).toBe(true);
    show.stop();
    await show.start(deck(), 1, { windowed: true });
    next(show);
    expect(blank(show)).toBe('end');
    next(show);
    expect(show.running).toBe(false);
  });
  it('is still off when the .pptx file is saved and opened again', async () => {
    const show: ShowSetup = { type: 'speaker', noEndScreen: true };
    const bytes = await writePptx({ size: { ...WIDE }, master: defaultMaster(), slides: [{ id: 1, layout: 'blank', doc: new Doc(), notes: '' }] as never, settings: { show } as never }, PPTX);
    expect(readPptx(bytes).settings?.show).toEqual(show);
  });
  it('off in Presenter View too', async () => {
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
    vi.spyOn(window, 'open').mockReturnValue(null);
    const pv = new PresenterView();
    try {
      await pv.start(deck(), 1, { noEndScreen: true });
      next(pv); next(pv);
      expect(blank(pv)).toBeNull();
      expect(pv.running).toBe(true);
    } finally { pv.stop(); vi.unstubAllGlobals(); vi.restoreAllMocks(); }
  });
  it('is a check box in Set Up Show, off limits while the show loops', async () => {
    const got = setUpShow(undefined, [], 5);
    const d = [...document.querySelectorAll<HTMLDialogElement>('dialog.show-setup')].pop()!;
    const box = (t: RegExp) => [...d.querySelectorAll<HTMLInputElement>('input[type=checkbox]')].find((i) => t.test(i.parentElement!.textContent!))!;
    const form = d.querySelector('form')!;
    expect(box(/black/).checked).toBe(true);
    box(/Loop/).checked = true;
    form.dispatchEvent(new Event('change'));
    expect(box(/black/).disabled).toBe(true);
    box(/Loop/).checked = false;
    box(/black/).checked = false;
    form.dispatchEvent(new Event('change'));
    form.dispatchEvent(new Event('submit', { cancelable: true }));
    expect(await got).toEqual({ type: 'speaker', noEndScreen: true });
  });
});

describe('Loop GIF', () => {
  const frame = { data: new Uint8ClampedArray(4 * 4 * 4).fill(255), width: 4, height: 4 };
  const text = async (loop?: number | null) => String.fromCharCode(...(await encodeGif(1, () => frame, 40, loop)));
  it('on, the file says to play for ever; off, it has no loop block, so it plays once', async () => {
    // (the Netscape 2.0 application extension: a count of 0 is for ever)
    expect(await text()).toContain('NETSCAPE2.0\x03\x01\x00\x00\x00');
    const once = await text(null);
    expect(once).not.toContain('NETSCAPE');
    // the first frame's own block follows the colors straight away
    expect(once.slice(13 + 6, 13 + 8)).toBe('\x21\xf9');
  });
});

describe('stereo labels without parentheses, and their size', () => {
  const file = (text: string) => `<?xml version="1.0" encoding="UTF-8" ?><CDXML BondLength="30" LineWidth="1"><page id="1"><fragment id="2"><n id="10" p="50 50" AS="S" ShowAtomStereo="yes"><objecttag TagType="Unknown" Name="stereo"><t p="55 45"><s size="4.5">${text}</s></t></objecttag></n><n id="11" p="80 50"/><b id="20" B="10" E="11"/></fragment></page></CDXML>`;
  const rules = (d: string | null | undefined, asFirst = false): StereoInfo => ({ atom: () => d, bond: () => d, asFirst: () => asFirst });
  const own = () => {
    const doc = new Doc();
    const [a, b] = doc.edit('d', () => { const p = doc.addAtom(0, 0, 6, { showStereo: true }).id, q = doc.addAtom(14, 0).id; doc.addBond(p, q); return [p, q]; });
    doc.stereo = { atom: (id) => (id === a ? 'R' : null), bond: () => null };
    return { doc, a, b, atom: () => doc.atoms.get(a)! };
  };

  it('follow the setting on atoms and bonds, and a typed label stays as typed', () => {
    const { doc, a, atom } = own();
    const bond = { ...[...doc.bonds.values()][0], showStereo: true };
    expect(atomStereoText(atom(), doc.stereo)).toBe('(R)');
    stereoLook.parens = false;
    expect(atomStereoText(atom(), doc.stereo)).toBe('R');
    expect(bondStereoText(bond, rules('E'))).toBe('E');
    axialStyle.helicity = true;
    expect(bondStereoText(bond, rules('Ra'))).toBe('M');
    doc.edit('t', () => setStereoText(doc, 'a', a, '(R*)', arialWidth));
    expect(atomStereoText(atom(), doc.stereo)).toBe('(R*)');
  });
  it('off, a file\'s own labels lose their parentheses, and on, bare ones get them; either way they keep their middle', () => {
    const { doc } = readCdxml(file('(S)'));
    const a = doc.atoms.get(10)!;
    doc.stereo = rules('S', true);
    const at = (t: string, x = a) => { const p = new StereoPlacer(doc, arialWidth).atom(x, t); return p.x + arialWidth(t, p.size) / 2; };
    const middle = at('(S)');
    stereoLook.parens = false;
    expect(atomStereoText(a, doc.stereo)).toBe('S');
    expect(at('S')).toBeCloseTo(middle, 6);
    // (one the rules can't answer for, and one that says more than a descriptor)
    expect(atomStereoText(a, rules(undefined))).toBe('S');
    expect(atomStereoText(readCdxml(file('(R*)')).doc.atoms.get(10)!, rules('S', true))).toBe('(R*)');
    stereoLook.parens = true;
    const bare = readCdxml(file('S')).doc.atoms.get(10)!;
    expect(atomStereoText(bare, rules('S', true))).toBe('(S)');
    expect(at('(S)', bare)).toBeCloseTo(at('S', bare), 6);
    // (another descriptor after an edit is a label with or without parentheses all the same)
    expect(at('(R)', bare)).toBeCloseTo(at('S', bare), 6);
  });
  it('saved without parentheses, they come back with them when the setting is on again', () => {
    const { doc } = own();
    stereoLook.parens = false;
    const out = writeCdxml(doc);
    expect(out).toMatch(/<s [^>]*>R<\/s>/);
    stereoLook.parens = true;
    const back = readCdxml(out).doc;
    back.stereo = rules('R', true);
    expect(atomStereoText([...back.atoms.values()].find((x) => x.stereoLabel)!, back.stereo)).toBe('(R)');
    expect(writeCdxml(back)).toMatch(/<s [^>]*>\(R\)<\/s>/);
  });
  it('a file\'s label agrees with the rules with or without parentheses, and one that disagrees is still warned of', () => {
    const labeled = (text: string) => readCdxml(file(text)).doc.atoms.get(10)! as Atom;
    for (const parens of [true, false]) {
      stereoLook.parens = parens;
      for (const t of ['(S)', 'S']) expect(stereoDisagrees('a', labeled(t), rules('S', true)), t).toBeNull();
      expect(stereoDisagrees('a', labeled('(S)'), rules('R', true))).toEqual({ file: '(S)', rules: parens ? '(R)' : 'R' });
    }
  });
  it('a label the file and the rules differ on is saved with the file\'s descriptor, parentheses off', () => {
    const { doc } = readCdxml(file('(S)'));
    doc.stereo = rules('R', true);
    doc.source = null;
    stereoLook.parens = false;
    const n = [...new DOMParser().parseFromString(writeCdxml(doc), 'application/xml').querySelectorAll('n')].find((e) => e.getAttribute('id') === '10')!;
    expect(n.querySelector('s')!.textContent).toBe('S');
    expect(n.getAttribute('AS')).toBe('S');
  });
  it('are as large as the setting says, saved so, and read back the same', () => {
    const { doc, atom } = own();
    const size = () => new StereoPlacer(doc, arialWidth).atom(atom(), '(R)').size;
    expect(size()).toBeCloseTo(0.75 * doc.style.labelSize, 6);
    stereoLook.size = 100;
    expect(size()).toBeCloseTo(doc.style.labelSize, 6);
    const back = readCdxml(writeCdxml(doc)).doc;
    expect([...back.atoms.values()].find((x) => x.stereoLabel)!.stereoLabel!.size).toBeCloseTo(doc.style.labelSize, 1);
  });
  it('the Style panel sizes the selected label about its middle, in one Undo step, and the file says so', () => {
    const { doc, a, atom } = own();
    document.body.innerHTML = '<section id="s"><h2>Style</h2><div id="b"></div></section>';
    const sel = { atoms: new Set([a]), bonds: new Set<number>(), captions: new Set<number>(), arrows: new Set<number>(), shapes: new Set<number>() };
    new StylePanel(document.getElementById('s')!, document.getElementById('b')!, doc, () => sel as never, noop).refresh(true);
    const row = [...document.querySelectorAll('#b label')].find((l) => /^Label size/.test(l.textContent ?? ''))!;
    const input = row.querySelector('input') ?? document.getElementById((row as HTMLLabelElement).htmlFor) as HTMLInputElement;
    const mid = () => { const p = new StereoPlacer(doc, arialWidth).atom(atom(), '(R)'); return [p.x + arialWidth('(R)', p.size) / 2, p.y - 0.358 * p.size]; };
    const was = mid();
    input.value = '12';
    input.dispatchEvent(new Event('change', { bubbles: true }));
    expect(atom().stereoLabel!.size).toBe(12);
    mid().forEach((v, i) => expect(v).toBeCloseTo(was[i], 6));
    // still the automatic label: it follows the structure
    expect(atomStereoText(atom(), rules('S'))).toBe('(S)');
    doc.undo();
    expect(atom().stereoLabel).toBeUndefined();
  });
  it('a label resized in an opened file is saved at its new size', () => {
    const { doc } = readCdxml(file('(S)'));
    doc.stereo = rules('S', true);
    doc.edit('Stereo Label Size', () => setStereoSize(doc, [10], [], 9, arialWidth));
    const out = writeCdxml(doc);
    expect(out).toContain('size="9"');
    expect(readCdxml(out).doc.atoms.get(10)!.stereoLabel!.size).toBe(9);
  });
  it('a resized label the rules can no longer decide is not shown with what it said before', () => {
    const { doc, a, atom } = own();
    doc.edit('Stereo Label Size', () => setStereoSize(doc, [a], [], 12, arialWidth));
    expect(atomStereoText(atom(), doc.stereo)).toBe('(R)');
    expect(atomStereoText(atom(), rules(undefined))).toBeNull();
    doc.stereo = rules(undefined);
    expect(writeCdxml(doc)).not.toContain('(R)');
  });
  it('resizing a file\'s label with the parentheses off keeps the file\'s text and the label\'s middle', () => {
    const { doc } = readCdxml(file('(S)'));
    const label = () => doc.atoms.get(10)!;
    doc.stereo = rules('S', true);
    stereoLook.parens = false;
    const mid = () => { const p = new StereoPlacer(doc, arialWidth).atom(label(), 'S'); return p.x + arialWidth('S', p.size) / 2; };
    const was = mid();
    doc.edit('Stereo Label Size', () => setStereoSize(doc, [10], [], 9, arialWidth));
    expect(mid()).toBeCloseTo(was, 6);
    expect(label().stereoLabel!.text).toBe('(S)');
    stereoLook.parens = true;
    expect(atomStereoText(label(), doc.stereo)).toBe('(S)');
  });
  it('a resized label keeps its middle when the parentheses are switched', () => {
    const { doc, a, atom } = own();
    const mid = () => { const t = atomStereoText(atom(), doc.stereo)!, p = new StereoPlacer(doc, arialWidth).atom(atom(), t); return p.x + arialWidth(t, p.size) / 2; };
    doc.edit('Stereo Label Size', () => setStereoSize(doc, [a], [], 12, arialWidth));
    const was = mid();
    stereoLook.parens = false;
    expect(mid()).toBeCloseTo(was, 6);
    doc.edit('Stereo Label Size', () => setStereoSize(doc, [a], [], 20, arialWidth));
    expect(mid()).toBeCloseTo(was, 6);
    stereoLook.parens = true;
    expect(mid()).toBeCloseTo(was, 6);
  });
  it('a file\'s axial label saved without its parentheses keeps the file\'s descriptor', () => {
    const { doc } = readCdxml(file('(Ra)').replace('AS="S"', 'AS="R"'));
    stereoLook.parens = false;
    const n = [...new DOMParser().parseFromString(writeCdxml(doc), 'application/xml').querySelectorAll('n')].find((e) => e.getAttribute('id') === '10')!;
    expect([n.querySelector('s')!.textContent, n.getAttribute('AS')]).toEqual(['Ra', 'R']);
  });
  it('are read from the settings file within their range', () => {
    expect([DEFAULT_SETTINGS.stereoParens, DEFAULT_SETTINGS.stereoSize]).toEqual([true, 75]);
    const s = parseSettings('{"stereoParens":false,"stereoSize":900}');
    expect([s.stereoParens, s.stereoSize]).toEqual([false, 150]);
    expect(parseSettings('{"stereoSize":"big"}').stereoSize).toBe(75);
  });
  it('go to the audience\'s window, with the way chiral axes are written', () => {
    Object.assign(stereoLook, { parens: false, size: 90 });
    axialStyle.helicity = true;
    const d = Deck.blank(new Doc());
    d.attach();
    expect(deckData(d).stereo).toEqual({ helicity: true, freeDonors: false, parens: false, size: 90 });
  });
});

describe('deuterium in a crystal structure\'s formula', () => {
  // Deuterium may be written D, as in D2O (IUPAC Red Book 2005, IR-3.3.2); chloroform-d is CDCl3, one hydrogen in all.
  const chloroform = ['C', 'D', 'Cl', 'Cl', 'Cl'].map((el) => ({ el }));
  it('is D, or counted with the hydrogens', () => {
    expect(formulaOf(chloroform)).toBe('CDCl3');
    expect(formulaOf(chloroform, undefined, false)).toBe('CHCl3');
    expect(formulaOf([{ el: 'O' }, { el: 'H' }, { el: 'D' }], undefined, false)).toBe('H2O');
    expect(moleculeFormula(chloroform.map((a, i) => ({ ...a, label: `${a.el}${i}` })) as never, undefined, undefined, false)).toBe('CHCl3');
  });
});
