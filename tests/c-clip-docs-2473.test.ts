// @vitest-environment jsdom
//
// Paste from a menu where the browser refuses or shows only part of the clipboard, room for arrowheads in
// Arrange, an SI project's drawing style, and documents: text pasted into a box, links under a filled box,
// and zooming beside an original picture. The clipboard is made up; no chemistry values are checked.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { docMode } from './doc-mode-harness';
import { plainMeasure } from '../src/chem/reaction';
import { applyArrange, planArrange } from '../src/chem/scheme-arrange';
import type { DocFile } from '../src/document/doc-file';
import { objectRun } from '../src/document/document';
import * as clipboard from '../src/io/clipboard';
import { Doc } from '../src/model';
import { siDrawingStyle } from '../src/si/drawing-style';
import { ACS_1996 } from '../src/style';
import type { TextLayout } from '../src/text/layout';

/** The browser's clipboard, holding these (an Error: named, and not given). */
const board = (...held: Record<string, string | Error>[]): string[] => {
  const asked: string[] = [];
  const items = held.map((data) => ({ types: Object.keys(data), getType: async (t: string) => { const v = data[t]; if (v instanceof Error) throw v; return { text: async () => v, arrayBuffer: async () => new TextEncoder().encode(v).buffer }; } }));
  vi.stubGlobal('navigator', { clipboard: { read: async () => { asked.push('read'); return items; }, readText: async () => { asked.push('readText'); return ''; } } });
  return asked;
};
const no = async () => { throw new DOMException('Read permission denied.', 'NotAllowedError'); };
/** A drawing copied here; `refused`: the browser takes no copy. */
const copied = async (refused = false): Promise<void> => {
  const doc = new Doc();
  doc.edit('Draw', () => { doc.addAtom(0, 0, 8); });
  vi.stubGlobal('ClipboardItem', class { });
  vi.stubGlobal('navigator', { clipboard: { write: refused ? no : async () => undefined, writeText: async () => undefined } });
  await clipboard.copyDrawing(doc, false);
  expect(clipboard.copyWasRefused()).toBe(refused);
};
afterEach(() => { clipboard.forgetCopy(); vi.unstubAllGlobals(); });

describe('Paste from a menu', () => {
  it('does not bring back the last drawing for the browser’s refusal when text was copied here after it', async () => {
    const ta = document.createElement('textarea');
    ta.value = 'words';
    document.body.append(ta);
    ta.select();
    const text = [() => ta.dispatchEvent(new Event('copy', { bubbles: true })), async () => { await navigator.clipboard.writeText('words'); }];
    for (const copy of text) {
      await copied();
      expect((await clipboard.readWebMenu()).kind).toBe('drawing');
      await copy();
      vi.stubGlobal('navigator', { clipboard: { read: no } });
      expect((await clipboard.readWebMenu()).kind).toBe('nothing');
    }
    ta.remove();
  });
  it('does not take a click on the browser’s own question for another window', async () => {
    const blurs = async () => { window.dispatchEvent(new Event('blur')); await no(); };
    for (const asking of [{ read: blurs }, { readText: blurs }]) {
      await copied();
      vi.stubGlobal('navigator', { clipboard: asking });
      for (let i = 0; i < 2; i++) expect((await clipboard.readWebMenu()).kind).toBe('drawing');
    }
  });
  it('gives the last drawing when a picture is there that can not be read and nothing else was copied', async () => {
    await copied();
    board({ 'image/png': new Error('DataError') });
    expect((await clipboard.readWebMenu()).kind).toBe('drawing');
    window.dispatchEvent(new Event('blur'));
    board({ 'image/png': new Error('DataError') });
    expect((await clipboard.readWebMenu()).kind).toBe('nothing');
  });
  it('does not bring back the last drawing when the browser refuses and the person has been in another window', async () => {
    for (const refusing of [{ read: no, readText: no }, { readText: no }]) {
      await copied();
      vi.stubGlobal('navigator', { clipboard: refusing });
      // (nothing else can have been copied since: still that drawing)
      expect((await clipboard.readWebMenu()).kind).toBe('drawing');
      window.dispatchEvent(new Event('blur'));
      expect((await clipboard.readWebMenu()).kind).toBe('nothing');
      // (a drawing copied after coming back is what the clipboard holds again)
      await copied();
      vi.stubGlobal('navigator', { clipboard: refusing });
      expect((await clipboard.readWebMenu()).kind).toBe('drawing');
    }
  });
  it('does not bring back the last drawing for an empty clipboard once the person has been in another window', async () => {
    const failing = async () => { throw new DOMException('Not now.', 'SecurityError'); };
    const empty: (() => void)[] = [() => { board(); }, () => { board({ 'text/plain': ' \n' }); }, () => vi.stubGlobal('navigator', { clipboard: { read: failing, readText: failing } }), () => vi.stubGlobal('navigator', { clipboard: { readText: async () => '' } })];
    for (const [i, hold] of empty.entries()) {
      await copied();
      hold();
      expect([i, (await clipboard.readWebMenu()).kind]).toEqual([i, 'drawing']);
      window.dispatchEvent(new Event('blur'));
      expect([i, (await clipboard.readWebMenu()).kind]).toEqual([i, 'nothing']);
    }
    // (leaving the window to answer the browser's question with Allow is no copy)
    await copied();
    vi.stubGlobal('navigator', { clipboard: { read: async () => { window.dispatchEvent(new Event('blur')); return []; } } });
    for (let i = 0; i < 2; i++) expect((await clipboard.readWebMenu()).kind).toBe('drawing');
  });
  it('does not ask for the clipboard when the last copy never reached it', async () => {
    await copied(true);
    const asked = board({ 'text/plain': 'older' });
    expect((await clipboard.readWebMenu()).kind).toBe('drawing');
    expect(asked).toEqual([]);
  });
  it('takes HTML with no text beside it, not the last drawing', async () => {
    await copied();
    board({ 'text/html': '<hr>' });
    expect(await clipboard.readWebMenu()).toEqual({ kind: 'nothing', html: '<hr>' });
    board({ 'text/html': new Error('DataError') });
    expect((await clipboard.readWebMenu()).kind).toBe('nothing');
  });
  it('takes HTML with no text beside it from a paste event too', async () => {
    await copied();
    const e = new Event('paste');
    Object.defineProperty(e, 'clipboardData', { value: { getData: (t: string) => (t === 'text/html' ? '<hr>' : ''), types: ['text/html'], files: [], items: [] } });
    expect(await clipboard.readPasteEvent(e as ClipboardEvent)).toEqual({ kind: 'nothing', html: '<hr>' });
  });
  it('takes the next kind of picture when the first can not be read', async () => {
    board({ 'image/webp': new Error('DataError'), 'image/svg+xml': '<svg/>' });
    expect(await clipboard.readWebMenu()).toMatchObject({ kind: 'picture', mime: 'image/svg+xml' });
    // (or is there with nothing in it)
    board({ 'image/webp': '', 'image/svg+xml': '<svg/>' });
    expect(await clipboard.readWebMenu()).toMatchObject({ kind: 'picture', mime: 'image/svg+xml' });
  });
});

describe('Arrange, with long arrowheads', () => {
  /** How long each arrow is, along its curve. */
  const lengths = (n: number, how: object, steps: [number, number][] = []): number[] => {
    const doc = new Doc();
    doc.style = { ...ACS_1996, arrowHeadLength: 60 };
    const m = plainMeasure(doc), atoms = new Set<number>();
    doc.edit('Draw', () => { for (let i = 0; i < n; i++) { const a = doc.addAtom(100 * i, 0, 6), b = doc.addAtom(100 * i + 14, 0, 8); doc.addBond(a.id, b.id, 1); atoms.add(a.id).add(b.id); } });
    const first = [...doc.atoms.keys()].filter((_, i) => !(i % 2)), arrows = new Set<number>();
    doc.edit('Draw', () => { for (const [a, b] of steps) arrows.add(doc.addArrow({ headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 60, headWidth: 2, tail: { x: 100 * a + 20, y: 0 }, head: { x: 100 * b, y: 0 }, step: { reactants: [`a${first[a]}`], products: [`a${first[b]}`], above: [], below: [], manual: true } }).id); });
    applyArrange(doc, m, planArrange(doc, m, { atoms, captions: new Set(), arrows, shapes: new Set() } as never, how as never)!);
    return [...doc.arrows.values()].map((r) => {
      const chord = Math.hypot(r.head.x - r.tail.x, r.head.y - r.tail.y), t = Math.abs(r.sweep ?? 0) * (Math.abs(r.sweep ?? 0) > 7 ? Math.PI / 180 : 1);
      return t > 1e-3 ? chord * (t / 2) / Math.sin(t / 2) : chord;
    });
  };
  it('makes room for the head on the arrow that turns down to the next row', () => {
    const all = lengths(4, { kind: 'snake', perRow: 2 });
    expect(all).toHaveLength(3);
    for (const l of all) expect(l).toBeGreaterThan(60);
  });
  it('makes room for the heads round a cycle', () => {
    const all = lengths(3, { kind: 'cycle' });
    expect(all).toHaveLength(3);
    for (const l of all) expect(l).toBeGreaterThan(60);
    // (and round two that share a species)
    const two = lengths(5, { kind: 'cycle' }, [[0, 1], [1, 2], [2, 0], [0, 3], [3, 4], [4, 0]]);
    expect(two).toHaveLength(6);
    for (const l of two) expect(l).toBeGreaterThan(60);
  });
});

describe('The drawing style of an SI project', () => {
  it('leaves out a chain angle of nothing, and text sizes that are no share of the others', () => {
    const style = (drawing_style: object) => siDrawingStyle({ drawing_style } as never), usual = siDrawingStyle({});
    const bad = style({ chainAngle: 0, captionSizeRatio: 0, arrowTextSizeRatio: 40 });
    expect([bad.chainAngle, bad.captionSizeRatio, bad.arrowTextSizeRatio]).toEqual([usual.chainAngle, usual.captionSizeRatio, usual.arrowTextSizeRatio]);
    // (and settings of Clean Up that are none)
    expect(style({ scheme: { stepDistance: -50, textAlign: 'sideways', fit: 'yes' } }).scheme).toBeUndefined();
    expect(style({ scheme: { textAlign: 'left' } }).scheme).toEqual({ textAlign: 'left' });
    // (nor does a style bring settings in with a prototype)
    expect((siDrawingStyle(JSON.parse('{"drawing_style":{"__proto__":{"idLook":"none"}}}')) as { idLook?: unknown }).idLook).toBeUndefined();
    expect(style({ chainAngle: 109, captionSizeRatio: 0.8, arrowTextSizeRatio: 1.2 })).toMatchObject({ chainAngle: 109, captionSizeRatio: 0.8, arrowTextSizeRatio: 1.2 });
  });
});

describe('Text with a citation in it, copied from the document', () => {
  it('keeps the size and font given by hand when it is pasted into a text box', async () => {
    let clip: { text?: string; html?: string } = {};
    const { f, ta, dm } = await docMode({ runs: [{ text: 'Big', size: 20, font: 'Georgia' }, { text: ' plain' }, objectRun(1, {}), objectRun(2, {})], paras: [{}],
      references: [{ id: 'r1', type: 'article', title: 'A Title', authors: ['Doe, J.'], year: '2020' }],
      objects: { 1: { kind: 'cite', refs: ['r1'] }, 2: { kind: 'textbox', runs: [{ text: 'Box ' }], w: 150 } } } as never, { readPaste: async () => clip, flash: () => {} });
    const paste = async (from: number, to: number) => {
      f.ed.select(from, to);
      const set: Record<string, string> = {}, e = new Event('copy', { bubbles: true, cancelable: true });
      Object.defineProperty(e, 'clipboardData', { value: { setData: (k: string, v: string) => { set[k] = v; }, getData: () => '', types: [], files: [] } });
      ta.dispatchEvent(e);
      clip = { text: set['text/plain'], html: set['text/html'] };
      f.editBox(2)!.setCaret(4);
      await dm.paste(null);
      f.endBox();
      const runs = (f.t.objects[2] as { runs: { text: string; size?: number; font?: string }[] }).runs.map((r) => [r.text, r.size, r.font]);
      f.ed.undo();
      return runs;
    };
    const big = ['Big', 20, 'Georgia'];
    // (as the same text with no citation in it does)
    expect(await paste(0, 9)).toContainEqual(big);
    expect(await paste(0, 10)).toContainEqual(big);
  }, 60000);
});

describe('A compound number or link under a text box that floats over it', () => {
  interface Inside { siUi: { follow(id: number): void }; view: { scroller: HTMLElement; toDoc(x: number, y: number): { x: number; y: number } }; reading: boolean }
  const LINK = 'https://example.org/';
  const middle = (lay: TextLayout, what: (g: { text: string; obj?: number }) => boolean) => {
    for (const l of lay.lines) for (const g of l.pieces) if (what(g)) return { x: g.x + g.w / 2, y: l.y - 2 };
    throw new Error('not laid out');
  };
  const float = (x: number, y: number) => ({ wrap: 'front', x, y, xFrom: 'page', yFrom: 'page' });
  const page = (boxes: object[]) => docMode({ runs: [{ text: 'See ' }, objectRun(5, {}), { text: ' ' }, { text: 'here', link: LINK }, ...boxes.map((_, i) => objectRun(10 + i, {}))], paras: [{}], siLink: { path: '/si/project.json', title: 'Project SI' },
    objects: { 5: { kind: 'seq', name: 'Compound', si: { '': 'c-1' } }, ...Object.fromEntries(boxes.map((b, i) => [10 + i, b])) } } as never);
  /** The page with these boxes over the number (or the link), the first lowest, each `dx` (30) left of it and above it, and the pointer's place there. */
  const under = async (boxes: ({ dx?: number } & object)[], link = false) => {
    const what = (g: { text: string; obj?: number }) => (link ? g.text.includes('here') : g.obj === 5);
    const apart = await page(boxes.map(() => ({ kind: 'textbox', runs: [], w: 60, h: 60, float: float(400, 400) })));
    const p = middle(apart.f.layout().text, what);
    const { dm, f } = await page(boxes.map(({ dx = 30, ...b }) => ({ kind: 'textbox', runs: [], w: 60, h: 60, float: float(p.x - dx, p.y - dx), ...b })));
    const inside = dm as unknown as Inside, s = inside.view.scroller;
    expect(middle(f.layout().text, what)).toEqual(p);
    for (const k of ['clientWidth', 'clientHeight']) Object.defineProperty(s, k, { value: 5000, configurable: true });
    s.setPointerCapture = () => undefined;
    const zero = inside.view.toDoc(0, 0), one = inside.view.toDoc(1, 1);
    return { inside, s, where: { clientX: (p.x - zero.x) / (one.x - zero.x), clientY: (p.y - zero.y) / (one.y - zero.y), bubbles: true, cancelable: true } };
  };
  /** What a Ctrl+click at the number follows, and whether the pointer tells of it there. */
  const at = async (...boxes: object[]): Promise<[number | null, boolean]> => {
    const { inside, s, where } = await under(boxes);
    let followed: number | null = null;
    vi.spyOn(inside.siUi, 'follow').mockImplementation((id) => { followed = id; });
    s.dispatchEvent(new PointerEvent('pointermove', { ...where, ctrlKey: true }));
    const told = !!s.title;
    s.dispatchEvent(new PointerEvent('pointerdown', { ...where, button: 0, buttons: 1, ctrlKey: true }));
    return [followed, told];
  };
  const filled = { fill: '#ffffff' };
  it('is not followed or told of where the box or shape is filled', async () => {
    for (const box of [filled, { ...filled, geo: 'ellipse' }, { look: { shadow: 'soft' } }]) expect(await at(box), JSON.stringify(box)).toEqual([null, false]);
    // (a box with no fill on top of the filled one)
    expect(await at(filled, {})).toEqual([null, false]);
  }, 60000);
  it('is where the box has no fill, and beside the edge of a circle', async () => {
    expect(await at({})).toEqual([5, true]);
    expect(await at({ ...filled, geo: 'ellipse', dx: 3 })).toEqual([5, true]);
    expect(await at({ ...filled, geo: 'ellipse', look: { shadow: 'soft' }, dx: 3 })).toEqual([5, true]);
  }, 60000);
  it('is not followed as a link by a click in Read Mode, or offered by a right-click', async () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    for (const [box, seen] of [[{ ...filled, geo: 'rect' }, false], [{ geo: 'rect' }, true]] as const) {
      const { inside, s, where } = await under([box], true);
      s.dispatchEvent(new PointerEvent('pointermove', { ...where, ctrlKey: true }));
      expect(s.title.includes(LINK), JSON.stringify(box)).toBe(seen);
      s.dispatchEvent(new MouseEvent('contextmenu', { ...where, button: 2 }));
      expect(document.body.textContent!.includes('Open Link'), JSON.stringify(box)).toBe(seen);
      open.mockClear();
      inside.reading = true;
      s.dispatchEvent(new PointerEvent('pointerdown', { ...where, button: 0, buttons: 1 }));
      await vi.waitFor(() => { expect(open.mock.calls.length > 0 || !!document.querySelector('dialog[open]')).toBe(seen); });
    }
    open.mockRestore();
  }, 60000);
});

describe('Zooming beside an original picture', () => {
  it('keeps the point under the pointer where it is', async () => {
    const { dm } = await docMode({ runs: [{ text: 'A' }], paras: [{}] });
    const view = (dm as unknown as { view: { zoom: number; scroller: HTMLElement; setZoom(z: number, at?: { x: number; y: number }): void; toDoc(x: number, y: number): { x: number; y: number } } }).view;
    Object.defineProperty(view.scroller, 'clientWidth', { value: 1200, configurable: true });
    const el = document.createElement('div');
    dm.comments.extras = () => [{ el, y: 0, width: 600 * view.zoom + 22, widthAt: (z) => 600 * z + 22 }];
    view.setZoom(0.1);
    dm.comments.update();
    const before = view.toDoc(150, 100);
    view.setZoom(0.9, { x: 150, y: 100 });
    const after = view.toDoc(150, 100);
    expect([after.x, after.y].map((v) => +v.toFixed(3))).toEqual([before.x, before.y].map((v) => +v.toFixed(3)));
  }, 60000);
});
