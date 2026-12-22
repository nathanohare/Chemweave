// @vitest-environment jsdom
//
// Auto-Animate Steps (review item 48): a scheme on a slide built up a step at a time. Its pieces
// (first species; each arrow with its conditions; each product) move apart in the show and in
// PowerPoint, each click brings the next step, and on a canvas slide the view follows.

import { describe, expect, it, vi } from 'vitest';
import { Doc } from '../src/model';
import { plainMeasure } from '../src/chem/reaction';
import { chemRuns } from '../src/text/chemtext';
import type { Selection } from '../src/editor/arrange';
import { slideParts } from '../src/deck/animation';
import { splitSlide } from '../src/deck/split-slide';
import { AUTO_STEPS_DEFAULTS, markPieces, stepAnims, stepClicks, stepPieces } from '../src/deck/auto-steps';
import { buildOffer } from '../src/ui/build-hint';
import { Deck } from '../src/deck/deck';
import { writePptx, type PptxOptions } from '../src/io/pptx-write';
import { readPptx } from '../src/io/pptx-read';
import { writeCdxml } from '../src/io/cdxml-write';
import { readCdxml } from '../src/io/cdxml';

const all = (): Selection => ({ atoms: new Set(), bonds: new Set(), captions: new Set(), arrows: new Set(), shapes: new Set() });

/** Benzene → (conditions) → text species → text species, close together as a scheme is. */
function scheme() {
  const doc = new Doc();
  const m = plainMeasure(doc);
  doc.edit('make', () => {
    const ring: number[] = [];
    for (let i = 0; i < 6; i++) ring.push(doc.addAtom(14 * Math.cos((i * Math.PI) / 3), 14 * Math.sin((i * Math.PI) / 3)).id);
    for (let i = 0; i < 6; i++) doc.addBond(ring[i], ring[(i + 1) % 6], i % 2 ? 2 : 1);
    const b = doc.addCaption({ x: 120, y: 4, runs: [{ text: 'PhBr' }], justify: 'center' });
    const c = doc.addCaption({ x: 240, y: 4, runs: [{ text: 'PhMgBr' }], justify: 'center' });
    const cond1 = doc.addCaption({ x: 62, y: -10, runs: chemRuns('Br2, FeBr3'), justify: 'center' });
    const cond2 = doc.addCaption({ x: 180, y: -10, runs: chemRuns('Mg, THF'), justify: 'center' });
    const arrow = (x: number, from: string, to: string, above: string) => doc.addArrow({
      headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5,
      tail: { x, y: 0 }, head: { x: x + 50, y: 0 }, step: { reactants: [from], products: [to], above: [above], below: [], manual: true },
    });
    arrow(35, 'a' + ring[0], 'c' + b.id, 'c' + cond1.id);
    arrow(155, 'c' + b.id, 'c' + c.id, 'c' + cond2.id);
  });
  return { doc, m };
}

describe('Auto-Animate Steps', () => {
  it('finds the first species, then each arrow with its conditions and the species it makes', () => {
    const { doc, m } = scheme();
    const pieces = stepPieces(doc, m, all())!;
    expect(pieces.map((p) => `${p.kind}${p.step}`)).toEqual(['first0', 'arrow1', 'product1', 'arrow2', 'product2']);
    expect(pieces[0].sel.atoms.size).toBe(6);
    expect(pieces[0].sel.bonds.size).toBe(6);
    expect(pieces[1].sel.arrows.size).toBe(1);
    expect(pieces[1].sel.captions.size).toBe(1);
    expect(pieces[1].from).toBe('left');
  });

  it('the preview knows what each click brings in, as the build plays it', () => {
    const { doc, m } = scheme();
    const pieces = stepPieces(doc, m, all())!;
    const tag = (ps: typeof pieces) => ps.map((p) => `${p.kind}${p.step}`).join('+');
    let c = stepClicks(pieces, { product: 'after', first: false });
    expect(tag(c.start)).toBe('first0');
    expect(c.clicks.map(tag)).toEqual(['arrow1+product1', 'arrow2+product2']);
    c = stepClicks(pieces, { product: 'click', first: true });
    expect(c.start.length).toBe(0);
    expect(c.clicks.map(tag)).toEqual(['first0', 'arrow1', 'product1', 'arrow2', 'product2']);
    // the same number of clicks as the animations it makes
    const anims = stepAnims(doc, pieces, { ...AUTO_STEPS_DEFAULTS, product: 'click', first: true }, []).anims;
    expect(anims.filter((a) => a.start === 'click').length).toBe(c.clicks.length);
  });

  it('keeps each piece apart in the show and in PowerPoint', () => {
    const { doc, m } = scheme();
    const pieces = stepPieces(doc, m, all())!;
    doc.edit('mark', () => markPieces(doc, pieces));
    const split = splitSlide(doc);
    // the structure, and the two arrows with their conditions (the text species are text)
    expect(split.drawings.length).toBe(3);
    expect(split.drawings.every((d) => d.arrows.size <= 1)).toBe(true);
  });

  it('keeps its pieces through CDXML and PowerPoint, so saving again still animates each step', async () => {
    // (found in the 2026-11-03 review: the marks were lost on reopening, the pieces merged on the next save
    // and both animations then pointed at the same picture)
    const marked = (d: Doc) => [...d.atoms.values(), ...d.captions.values(), ...d.arrows.values()].map((x) => x.piece ?? 0).join(',');
    const { doc, m } = scheme();
    const pieces = stepPieces(doc, m, all())!;
    doc.edit('mark', () => markPieces(doc, pieces));
    const want = marked(doc);
    // CDXML, and a second save of what came back
    const once = readCdxml(writeCdxml(doc)).doc;
    expect(marked(once)).toBe(want);
    expect(marked(readCdxml(writeCdxml(once)).doc)).toBe(want);
    // a marked piece unmarked is unmarked in the file too
    const first = [...once.arrows.values()][0];
    once.edit('unmark', () => { first.piece = undefined; });
    expect([...readCdxml(writeCdxml(once)).doc.arrows.values()][0].piece).toBeUndefined();
    // PowerPoint: each slide picture is CDXML, so the same marks come back and split the same way
    const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 40, 0, 0, 0, 30]);
    const opts: PptxOptions = { async picture(d) { const b = d.bounds(); return b ? { png: PNG, svg: '<svg xmlns="http://www.w3.org/2000/svg"/>', box: b } : null; }, async svgToPng() { return PNG; } };
    const deck = Deck.design(new Doc(), { w: 720, h: 405 });
    const slide = deck.docOf(0);
    slide.restoreContents(doc.contents());
    const { anims } = stepAnims(slide, pieces, AUTO_STEPS_DEFAULTS, []);
    const back = readPptx(await writePptx({ size: deck.size, master: deck.master, slides: [{ layout: 'blank', doc: slide, notes: '', anims }] }, opts)).slides[0];
    const again = new Doc();
    again.restoreContents(back.contents);
    expect(splitSlide(again).drawings.length).toBe(splitSlide(slide).drawings.length);
    const back2 = readPptx(await writePptx({ size: deck.size, master: deck.master, slides: [{ layout: 'blank', doc: again, notes: '', anims: back.anims }] }, opts)).slides[0];
    const targets = (back2.anims ?? []).map((a) => JSON.stringify(a.target));
    expect(new Set(targets).size).toBe(targets.length);
  });

  it('brings each step on a click: its arrow wipes in the way it points, then its product', () => {
    const { doc, m } = scheme();
    const pieces = stepPieces(doc, m, all())!;
    doc.edit('mark', () => markPieces(doc, pieces));
    const { anims } = stepAnims(doc, pieces, AUTO_STEPS_DEFAULTS, []);
    expect(anims.map((a) => a.start)).toEqual(['click', 'after', 'click', 'after']);
    expect(anims.every((a) => a.effect === 'wipe' && a.from === 'left')).toBe(true);
    // every animation names a part of its own
    const parts = slideParts(doc);
    expect(new Set(anims.map((a) => JSON.stringify(a.target))).size).toBe(4);
    expect(parts.length).toBeGreaterThanOrEqual(5);
  });

  it('can bring the first species on a click too, and products with their arrows', () => {
    const { doc, m } = scheme();
    const pieces = stepPieces(doc, m, all())!;
    doc.edit('mark', () => markPieces(doc, pieces));
    const { anims } = stepAnims(doc, pieces, { ...AUTO_STEPS_DEFAULTS, effect: 'fade', first: true, product: 'with' }, []);
    expect(anims.map((a) => a.start)).toEqual(['click', 'click', 'with', 'click', 'with']);
  });

  it('replaces its own earlier animations when run again, keeping others', () => {
    const { doc, m } = scheme();
    const pieces = stepPieces(doc, m, all())!;
    doc.edit('mark', () => markPieces(doc, pieces));
    const other = { target: { kind: 'caption' as const, id: 999 }, effect: 'fade' as const, start: 'click' as const, dur: 0.5, delay: 0 };
    const once = stepAnims(doc, pieces, AUTO_STEPS_DEFAULTS, [other]).anims;
    const again = stepAnims(doc, pieces, AUTO_STEPS_DEFAULTS, once).anims;
    expect(again.length).toBe(once.length);
    expect(again[0]).toEqual(other);
  });

  it('on a canvas slide, follows the steps with a keyframe each and moves the view before each step after the first', () => {
    const { doc, m } = scheme();
    const pieces = stepPieces(doc, m, all())!;
    doc.edit('mark', () => markPieces(doc, pieces));
    const size = { w: 720, h: 405 };
    const { anims, canvas } = stepAnims(doc, pieces, AUTO_STEPS_DEFAULTS, [], { data: { keys: [{ id: 1, x: 0, y: 0, zoom: 1 }] }, size });
    expect(canvas!.keys.length).toBe(2);
    expect(new Set(canvas!.keys.map((k) => k.id)).size).toBe(2);
    expect(anims.map((a) => (a.effect === 'camera' ? 'camera' : a.start))).toEqual(['click', 'after', 'camera', 'after', 'after']);
    expect(anims.find((a) => a.effect === 'camera')!.target.id).toBe(canvas!.keys[1].id);
  });

  it('on a copy of a canvas slide with its own route: the original keeps its keyframes, hidden from the show, in one undo step', () => {
    const host = new Doc();
    const d = Deck.blank(host);
    d.attach();
    d.addCanvasSlide();
    const i = d.index;
    const route = { keys: [{ id: 1, x: 0, y: 0, zoom: 1 }, { id: 2, x: 400, y: 0, zoom: 1 }, { id: 3, x: 800, y: 200, zoom: 1.5 }] };
    d.setCanvas(route, 'Keyframes', i);
    const { doc: made, m } = scheme();
    d.docOf(i).restoreContents(made.contents());
    const was = JSON.stringify(d.slides[i].canvas!.keys);
    const count = d.slides.length;
    // as the app does it
    const sdoc = d.docOf(i);
    const pieces = stepPieces(sdoc, m, all())!;
    const copy = new Doc();
    copy.style = { ...sdoc.style };
    copy.restoreContents(sdoc.contents());
    copy.edit('Auto-Animate Steps', () => markPieces(copy, pieces));
    const out = stepAnims(copy, pieces, AUTO_STEPS_DEFAULTS, d.slides[i].anims ?? [], { data: d.slides[i].canvas!, size: d.size });
    d.copyHidingOriginal(i, copy.contents(), { anims: out.anims, canvas: out.canvas }, 'Auto-Animate Steps');

    expect(d.slides.length).toBe(count + 1);
    expect(d.index).toBe(i + 1);
    const [orig, built] = [d.slides[i], d.slides[i + 1]];
    expect(orig.hidden).toBe(true);
    expect(built.hidden).toBeUndefined();
    expect(JSON.stringify(orig.canvas!.keys)).toBe(was);
    expect(built.canvas!.keys.length).toBe(2);
    expect(built.anims!.some((a) => a.effect === 'camera')).toBe(true);
    // the original drawing is not split into pieces; the copy's is
    expect([...d.docOf(i).atoms.values()].some((a) => a.piece !== undefined)).toBe(false);
    expect([...d.docOf(i + 1).atoms.values()].every((a) => a.piece !== undefined)).toBe(true);

    expect(d.undo()).toBe(true);
    expect(d.slides.length).toBe(count);
    expect(d.slides[i].hidden).toBeUndefined();
    expect(JSON.stringify(d.slides[i].canvas!.keys)).toBe(was);
    expect(d.redo()).toBe(true);
    expect(d.slides[i].hidden).toBe(true);
    expect(d.slides.length).toBe(count + 1);
  });

  it('finds nothing to build without a step', () => {
    const doc = new Doc();
    doc.edit('a', () => doc.addCaption({ x: 0, y: 0, runs: [{ text: 'alone' }], justify: 'left' }));
    expect(stepPieces(doc, plainMeasure(doc), all())).toBeNull();
  });

  it('is offered for a selected scheme of two steps or more that is not animated yet', () => {
    const { doc, m } = scheme();
    const arrows = [...doc.arrows.keys()];
    const sel = (ids: number[]) => ({ atoms: new Set<number>(), captions: new Set<number>(), arrows: new Set(ids), shapes: new Set<number>() });
    const o = buildOffer(doc, m, sel(arrows), false, [])!;
    expect(o.steps).toBe(2);
    expect(o.box.x2).toBeGreaterThan(o.box.x1);
    // one step on its own is not a long scheme (a Smart Scheme of one step is)
    expect(buildOffer(doc, m, sel([arrows[0]]), false, [])).toBeNull();
    expect(buildOffer(doc, m, sel([arrows[0]]), true, [])!.steps).toBe(1);
    // once built, nothing more to offer
    const pieces = stepPieces(doc, m, all())!;
    doc.edit('mark', () => markPieces(doc, pieces));
    const { anims } = stepAnims(doc, pieces, AUTO_STEPS_DEFAULTS, []);
    expect(buildOffer(doc, m, sel(arrows), false, anims)).toBeNull();
  });
});

it('expands a fragment only once per animation piece', () => {
  const { doc, m } = scheme();
  const calls = vi.spyOn(doc, 'fragmentOf');
  const pieces = stepPieces(doc, m, all())!;
  expect(pieces[0].sel.atoms.size).toBe(6);
  // readSlots also walks the fragments. Each pass should traverse a component once.
  const ids = [...pieces[0].sel.atoms];
  const traversals = calls.mock.calls.filter(([id]) => ids.includes(id)).length;
  expect(traversals).toBeLessThan(6);
});
