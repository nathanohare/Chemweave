// @vitest-environment jsdom
//
// Review batch 20, animation panes and Animate Reaction:
//  F148 changing a picked animation's effect keeps its trigger and by-paragraph setting;
//  F665 clearing the After box doesn't store a 0:00 advance time;
//  F666 the Animation Painter doesn't paint an object onto itself;
//  F667 the motion path markers work out what is picked once per redraw;
//  F663 Import Pairing is one Undo step;
//  F664 Animate Reaction doesn't say "Saved" when the file couldn't be written.
// The doc's own undo history and animation lists are the only things checked (no values from chemistry).
import { describe, it, expect, vi, beforeEach } from 'vitest';

const files = vi.hoisted(() => ({
  openFileDialog: vi.fn(),
  saveFileDialog: vi.fn(),
  writeFile: vi.fn(),
  showError: vi.fn(async () => undefined),
}));
vi.mock('../src/io/files', async (orig) => ({ ...(await orig<typeof import('../src/io/files')>()), ...files }));
vi.mock('../src/morph/numbers', async (orig) => ({
  ...(await orig<typeof import('../src/morph/numbers')>()),
  readMapping: vi.fn(() => [{ pairs: [[1, 2]] }, { pairs: [[3, 4]] }, { pairs: [[5, 6]] }]),
  writeMapping: vi.fn(() => '{}'),
}));

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Doc } from '../src/model';
import { Deck } from '../src/deck/deck';
import { AnimationUI } from '../src/ui/animation-ui';
import { AnimateDialog } from '../src/ui/animate-dialog';
import { newAnim, slideParts, type Anim } from '../src/deck/animation';

const noSel = () => ({ atoms: new Set<number>(), bonds: new Set<number>(), captions: new Set<number>(), arrows: new Set<number>(), shapes: new Set<number>() });

describe('F148: changing a picked animation\'s effect', () => {
  const apply = (anims: Anim[], effect: 'wipe') => {
    let got: Anim[] = [];
    const fake = { picked: 0, anims: () => anims, hooks: { doc: () => new Doc(), selection: noSel, flash: () => undefined }, setAnims: (a: Anim[]) => { got = a; } };
    (AnimationUI.prototype as unknown as { applyEffect(e: string, x: boolean): void }).applyEffect.call(fake, effect, false);
    return got;
  };

  it('keeps the trigger (On Click of …)', () => {
    const a: Anim = { ...newAnim({ kind: 'shape', id: 1 }, 'fade'), trigger: { kind: 'shape', id: 9 } };
    const [got] = apply([a], 'wipe');
    expect(got.effect).toBe('wipe');
    expect(got.trigger).toEqual({ kind: 'shape', id: 9 });
  });

  it('keeps a text box animated a paragraph at a time, and does not give it to anything else', () => {
    const text: Anim = { ...newAnim({ kind: 'caption', id: 4 }, 'fade'), byPara: true };
    expect(apply([text], 'wipe')[0].byPara).toBe(true);
    const shape: Anim = { ...newAnim({ kind: 'shape', id: 4 }, 'fade'), byPara: true };
    expect(apply([shape], 'wipe')[0].byPara).toBeUndefined();
  });
});

describe('F665: the After box', () => {
  it('stores nothing, not 0 seconds, when it is emptied', () => {
    // the real ribbon of the app's page
    const page = readFileSync(join(__dirname, '..', 'index.html'), 'utf8');
    // (read as HTML and its scripts taken out as elements, not by a pattern over the text)
    const parsed = new DOMParser().parseFromString(page, 'text/html');
    parsed.querySelectorAll('script').forEach((s) => s.remove());
    document.body.replaceChildren(...[...parsed.body.childNodes].map((n) => document.importNode(n, true)));
    const host = new Doc();
    const deck = Deck.blank(host);
    deck.attach();
    const noop = () => undefined;
    const ui = new AnimationUI(document.querySelector('#ribbon')!, document.querySelector('#anim-section')!, {
      deck: () => deck, doc: () => host, selection: noSel, select: noop, finishTyping: noop, flash: noop, repaint: noop, host: () => document.body, view: () => ({}) as never,
    } as never);
    void ui;
    deck.setTransition({ kind: 'fade', dur: 0.7 } as never);
    const on = document.querySelector<HTMLInputElement>('#tr-after-on')!, after = document.querySelector<HTMLInputElement>('#tr-after')!;
    on.checked = true;
    on.dispatchEvent(new Event('change'));
    expect(deck.current!.transition?.advanceAfter).toBe(5);
    after.value = '';
    after.dispatchEvent(new Event('change'));
    expect(deck.current!.transition?.advanceAfter).toBeUndefined();
    after.value = '7';
    after.dispatchEvent(new Event('change'));
    expect(deck.current!.transition?.advanceAfter).toBe(7);
  });

  it('keeps a time of 0 seconds (go on as soon as the animations have played), as PowerPoint does, and saves it', async () => {
    const page = readFileSync(join(__dirname, '..', 'index.html'), 'utf8');
    const parsed = new DOMParser().parseFromString(page, 'text/html');
    parsed.querySelectorAll('script').forEach((s) => s.remove());
    document.body.replaceChildren(...[...parsed.body.childNodes].map((n) => document.importNode(n, true)));
    const host = new Doc();
    const deck = Deck.blank(host);
    deck.attach();
    const noop = () => undefined;
    void new AnimationUI(document.querySelector('#ribbon')!, document.querySelector('#anim-section')!, {
      deck: () => deck, doc: () => host, selection: noSel, select: noop, finishTyping: noop, flash: noop, repaint: noop, host: () => document.body, view: () => ({}) as never,
    } as never);
    const on = document.querySelector<HTMLInputElement>('#tr-after-on')!, after = document.querySelector<HTMLInputElement>('#tr-after')!;
    after.value = '0';
    on.checked = true;
    on.dispatchEvent(new Event('change'));
    expect(deck.current!.transition?.advanceAfter).toBe(0);
    after.value = '3';
    after.dispatchEvent(new Event('change'));
    after.value = '0';
    after.dispatchEvent(new Event('change'));
    expect(deck.current!.transition?.advanceAfter).toBe(0);
    // PowerPoint writes After 00:00.00 as advTm="0" (ECMA-376 Part 1, 19.3.1.50 transition, advTm)
    const { transitionXml, readTransition } = await import('../src/deck/animation');
    const xml = transitionXml({ kind: 'none', dur: 0.7, advanceAfter: 0 });
    expect(xml).toContain('advTm="0"');
    const sld = new DOMParser().parseFromString(`<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">${xml}</p:sld>`, 'application/xml').documentElement;
    expect(readTransition(sld, noop)?.advanceAfter).toBe(0);
  });

  it('a rehearsed time that rounds to 0 seconds is a tenth of a second, so the slide still shows', () => {
    const deck = Deck.blank(new Doc());
    deck.attach();
    deck.addSlide('blank');
    deck.setTimings(new Map([[0, 0.03], [1, 4.04]]));
    expect(deck.slides.map((s) => s.transition?.advanceAfter)).toEqual([0.1, 4]);
  });

  it('a show in kiosk mode does not warn of slides without timings when a slide goes on After 0 seconds', () => {
    const main = readFileSync(join(__dirname, '..', 'src', 'main.ts'), 'utf8');
    const line = main.split('\n').find((l) => l.includes('In kiosk mode, slides advance only by their timings'));
    expect(line).toBeDefined();
    expect(line).toContain('s.transition?.advanceAfter !== undefined');
  });

  it('an advTm of only spaces is no time, not 0 seconds', async () => {
    const { readTransition } = await import('../src/deck/animation');
    const read = (adv: string) => readTransition(new DOMParser().parseFromString(`<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><p:transition advTm="${adv}"><p:fade/></p:transition></p:sld>`, 'application/xml').documentElement, () => undefined)?.advanceAfter;
    expect(read(' ')).toBeUndefined();
    expect(read('2500')).toBe(2.5);
  });
});

describe('F666: the Animation Painter', () => {
  it('does not paint the object the animations came from onto itself', () => {
    const doc = new Doc();
    const a = doc.edit('a', () => doc.addCaption({ x: 10, y: 10, runs: [{ text: 'A' }], justify: 'left' }));
    doc.edit('b', () => doc.addCaption({ x: 10, y: 80, runs: [{ text: 'B' }], justify: 'left' }));
    const from = slideParts(doc).find((p) => p.sel.captions.has(a.id))!;
    const own = newAnim({ kind: 'caption', id: a.id }, 'fade');
    const sel = noSel();
    sel.captions.add(a.id);
    const setAnims = vi.fn();
    const stopPainter = vi.fn();
    // (the painter's Part came from an earlier slideParts call; paint() makes its own)
    const fake = { painter: { anims: [own], from, sticky: false }, hooks: { doc: () => doc, selection: () => sel }, anims: () => [own], setAnims, stopPainter };
    const painted = (AnimationUI.prototype as unknown as { paint(): boolean }).paint.call(fake);
    expect(painted).toBe(false);
    expect(setAnims).not.toHaveBeenCalled();
    expect(stopPainter).not.toHaveBeenCalled();
  });

  it('still paints another object', () => {
    const doc = new Doc();
    const a = doc.edit('a', () => doc.addCaption({ x: 10, y: 10, runs: [{ text: 'A' }], justify: 'left' }));
    const b = doc.edit('b', () => doc.addCaption({ x: 10, y: 80, runs: [{ text: 'B' }], justify: 'left' }));
    const from = slideParts(doc).find((p) => p.sel.captions.has(a.id))!;
    const own = newAnim({ kind: 'caption', id: a.id }, 'fade');
    const sel = noSel();
    sel.captions.add(b.id);
    const setAnims = vi.fn();
    const fake = { painter: { anims: [own], from, sticky: true }, hooks: { doc: () => doc, selection: () => sel }, anims: () => [own], setAnims, stopPainter: vi.fn() };
    expect((AnimationUI.prototype as unknown as { paint(): boolean }).paint.call(fake)).toBe(true);
    const list = setAnims.mock.calls[0][0] as Anim[];
    expect(list.filter((x) => x.target.id === b.id)).toHaveLength(1);
  });
});

describe('F667: motion path markers', () => {
  it('work out which animations are picked once for the whole redraw', () => {
    const doc = new Doc();
    const shapes = [1, 2, 3].map((n) => doc.edit('s', () => doc.addShape({ kind: 'rect', x: n * 50, y: 10, w: 30, h: 30 } as never)));
    const anims: Anim[] = shapes.map((s) => ({ ...newAnim({ kind: 'shape', id: s.id }, 'path'), pathKind: 'down', path: 'M 0 0 L 0 0.1 E' }));
    const current = vi.fn(() => [1]);
    const ctx = new Proxy({}, { get: (_t, k) => (k === 'measureText' ? () => ({ width: 10 }) : () => undefined), set: () => true }) as unknown as CanvasRenderingContext2D;
    const fake = { showsMarkers: true, anims: () => anims, current, hooks: { doc: () => doc, deck: () => null, selection: noSel } };
    (AnimationUI.prototype as unknown as { drawMarkers(c: CanvasRenderingContext2D, s: number): void }).drawMarkers.call(fake, ctx, 1);
    expect(current).toHaveBeenCalledTimes(1);
  });
});

/** A document with three arrows, and the host's way of setting a pairing (one Undo step each, as the app's). */
function dialogOn(doc: Doc, arrows: number[]) {
  const said: [string, boolean][] = [];
  const fake = {
    hooks: {
      doc: () => doc, name: () => 'scheme.cdxml',
      setMorph: (arrow: number, m: unknown) => doc.edit('Animation Pairing', () => doc.updateArrow(arrow, { morph: m as never })),
    },
    plan: { arrows }, steps: arrows.map(() => ({})), morphs: [] as unknown[],
    rebuild: () => undefined,
    say: (t: string, bad = false) => { said.push([t, bad]); },
    write: (AnimateDialog.prototype as unknown as { write: unknown }).write,
  };
  return { fake, said };
}
const arrowAt = (doc: Doc, y: number) => doc.edit('arrow', () => doc.addArrow({
  headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5,
  tail: { x: 0, y }, head: { x: 80, y },
})).id;

describe('F663: Import Pairing', () => {
  beforeEach(() => { files.openFileDialog.mockResolvedValue({ name: 'p.mapping.json', text: '{}' }); });

  it('is one Undo step for every arrow', async () => {
    const doc = new Doc();
    const arrows = [arrowAt(doc, 0), arrowAt(doc, 50), arrowAt(doc, 100)];
    const { fake } = dialogOn(doc, arrows);
    await (AnimateDialog.prototype as unknown as { importMapping(): Promise<void> }).importMapping.call(fake);
    expect(arrows.map((a) => doc.arrows.get(a)!.morph)).toEqual([{ pairs: [[1, 2]] }, { pairs: [[3, 4]] }, { pairs: [[5, 6]] }]);
    doc.undo();
    expect(arrows.map((a) => doc.arrows.get(a)!.morph)).toEqual([undefined, undefined, undefined]);
  });
});

describe('F664: saving from Animate Reaction', () => {
  beforeEach(() => { files.saveFileDialog.mockResolvedValue({ name: 'p.mapping.json', ref: { kind: 'handle' } }); files.showError.mockClear(); });

  it('says it saved when the file was written', async () => {
    files.writeFile.mockResolvedValue(undefined);
    const { fake, said } = dialogOn(new Doc(), []);
    await (AnimateDialog.prototype as unknown as { exportMapping(): Promise<void> }).exportMapping.call(fake);
    expect(said).toEqual([['Saved p.mapping.json.', false]]);
  });

  it('does not, and says so, when writing the file failed', async () => {
    files.writeFile.mockRejectedValue(new Error('disk full'));
    const { fake, said } = dialogOn(new Doc(), []);
    await (AnimateDialog.prototype as unknown as { exportMapping(): Promise<void> }).exportMapping.call(fake);
    expect(files.showError).toHaveBeenCalled();
    expect(said.some(([t]) => t.startsWith('Saved'))).toBe(false);
    expect(said[said.length - 1]).toEqual(['p.mapping.json was not saved.', true]);
  });
});

it('numbers paragraph clicks before the next animation', () => {
  const doc = new Doc();
  const [a, b] = doc.edit('text', () => [
    doc.addCaption({ x: 20, y: 20, runs: [{ text: 'First\nSecond' }], justify: 'left' }),
    doc.addCaption({ x: 80, y: 80, runs: [{ text: 'Third' }], justify: 'left' }),
  ]);
  const anims = [{ ...newAnim({ kind: 'caption', id: a.id }, 'fade'), byPara: true }, newAnim({ kind: 'caption', id: b.id }, 'fade')];
  const fillText = vi.fn();
  const ctx = new Proxy({}, { get: (_t, k) => k === 'measureText' ? () => ({ width: 10 }) : k === 'fillText' ? fillText : () => undefined, set: () => true }) as CanvasRenderingContext2D;
  const fake = { showsMarkers: true, anims: () => anims, current: () => [], hooks: { doc: () => doc, deck: () => null, selection: noSel } };
  (AnimationUI.prototype as unknown as { drawMarkers(c: CanvasRenderingContext2D, s: number): void }).drawMarkers.call(fake, ctx, 1);
  expect(fillText.mock.calls.map(([t]) => t)).toEqual(['1, 2', '3']);
  // (the whole box fading out between them is a click of its own, as the show plays it)
  anims.splice(1, 0, newAnim({ kind: 'caption', id: a.id }, 'fade', true));
  fillText.mockClear();
  (AnimationUI.prototype as unknown as { drawMarkers(c: CanvasRenderingContext2D, s: number): void }).drawMarkers.call(fake, ctx, 1);
  expect(fillText.mock.calls.map(([t]) => t).join(' ')).toMatch(/3.*4$/);
});

it('edits Key Views without changing their triggers, delays or order', async () => {
  const doc = new Doc();
  const [a, caption] = doc.edit('draw', () => [
    doc.addAtom(20, 20),
    doc.addCaption({ x: 40, y: 40, runs: [{ text: 'Example' }], justify: 'left' }),
  ]);
  const target = { kind: 'atom' as const, id: a.id };
  const trigger = { kind: 'caption' as const, id: caption.id };
  const first: Anim = { ...newAnim(target, 'turn3d'), trigger, start: 'after', delay: 2, dur: 3 };
  const other = newAnim(trigger, 'fade');
  const second: Anim = { ...newAnim(target, 'turn3d'), start: 'with', delay: 1, dur: 4 };
  const anims = [first, other, second];
  const sel = noSel(); sel.atoms.add(a.id);
  const setAnims = vi.fn();
  const fake = { picked: 0, anims: () => anims, setAnims, hooks: {
    deck: () => null, doc: () => doc, selection: () => sel, flash() {},
    keyViews: async () => ({ dur: 3, views: [[1, 0, 0, 0, 0, -1, 0, 1, 0], [1, 0, 0, 0, 1, 0, 0, 0, 1]] }),
  } };
  await AnimationUI.prototype.keyViews.call(fake as unknown as AnimationUI);
  const got = setAnims.mock.calls[0][0] as Anim[];
  expect(got[0]).toMatchObject({ trigger, start: 'after', delay: 2, dur: 3 });
  expect(got[1]).toBe(other);
  expect(got[2]).toMatchObject({ start: 'with', delay: 1, dur: 4 });
});

it('a Key View removed or moved leaves the others their own timing', async () => {
  const doc = new Doc();
  const a = doc.edit('draw', () => doc.addAtom(20, 20));
  const target = { kind: 'atom' as const, id: a.id };
  const anims: Anim[] = [1, 2, 3].map((delay) => ({ ...newAnim(target, 'turn3d'), delay }));
  const sel = noSel(); sel.atoms.add(a.id);
  const setAnims = vi.fn();
  const v = [1, 0, 0, 0, 1, 0, 0, 0, 1];
  const fake = { picked: 0, anims: () => anims, setAnims, hooks: {
    deck: () => null, doc: () => doc, selection: () => sel, flash() {},
    keyViews: async () => ({ dur: anims[0].dur, views: [v, v, v], from: [2, 0, null] }),
  } };
  await AnimationUI.prototype.keyViews.call(fake as unknown as AnimationUI);
  expect((setAnims.mock.calls[0][0] as Anim[]).map((x) => x.delay)).toEqual([3, 1, 0]);
});

it('a Key View removed leaves the others in their places among the other animations', async () => {
  const doc = new Doc();
  const [a, caption] = doc.edit('draw', () => [doc.addAtom(20, 20), doc.addCaption({ x: 40, y: 40, runs: [{ text: 'Example' }], justify: 'left' })]);
  const turn = (delay: number): Anim => ({ ...newAnim({ kind: 'atom', id: a.id }, 'turn3d'), delay });
  const fade = newAnim({ kind: 'caption', id: caption.id }, 'fade');
  const anims: Anim[] = [turn(1), fade, turn(2), turn(3)];
  const sel = noSel(); sel.atoms.add(a.id);
  const setAnims = vi.fn();
  const v = [1, 0, 0, 0, 1, 0, 0, 0, 1];
  const fake = { picked: 0, anims: () => anims, setAnims, hooks: {
    deck: () => null, doc: () => doc, selection: () => sel, flash() {},
    keyViews: async () => ({ dur: anims[0].dur, views: [v, v, v], from: [1, 2, null] }),
  } };
  await AnimationUI.prototype.keyViews.call(fake as unknown as AnimationUI);
  expect((setAnims.mock.calls[0][0] as Anim[]).map((x) => [x.effect, x.delay])).toEqual([['fade', 0], ['turn3d', 2], ['turn3d', 3], ['turn3d', 0]]);
});
