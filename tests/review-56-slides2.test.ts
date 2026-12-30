// @vitest-environment jsdom
//
// Presentation fixes from a review of the app: canvas slides' pages, Save As's conversion, Layout on
// several slides, the notes' bullets, the rulers' and guides' presses and Check Accessibility in Slide
// Master view. main.ts runs the whole app when imported, so its functions are taken from its source
// and run with what they use passed in (the pattern of tests/canvas-lows-937.test.ts).

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import ts from 'typescript';
import { Doc, type Caption } from '../src/model';
import { Deck, pageFills, firstSlideNumber } from '../src/deck/deck';
import { splitCanvas } from '../src/deck/canvas-export';
import * as slideView from '../src/deck/slide-view';
import * as checks from '../src/deck/deck-checks';
import { Renderer } from '../src/render/renderer';
import { SlideList } from '../src/ui/slide-list';
import { checkDrawing, repeatedTitles, type Issue } from '../src/accessibility';
import { defaultView, rulerText, type SlideView } from '../src/deck/guides';
import * as notesLook from '../src/deck/notes-look';
import { lineStart } from '../src/text/line-start';

vi.mock('../src/deck/slide-view', async (orig) => ({
  ...(await orig<typeof import('../src/deck/slide-view')>()),
  // (the slide list's pictures need a real canvas)
  paintSlide: () => undefined,
}));
const { recordSlide } = slideView;
// (no canvas in the test page: narrow letters, a fifth of an em each)
const ctx: unknown = new Proxy({}, {
  get: (_t, k) => (k === 'measureText' ? (s: string) => ({ width: s.length * 20 }) : k === 'createLinearGradient' || k === 'createPattern' || k === 'createRadialGradient' ? () => ({ addColorStop: () => undefined }) : () => undefined),
  set: () => true,
});
(HTMLCanvasElement.prototype as unknown as { getContext: () => unknown }).getContext = () => ctx;

const mainText = readFileSync(join(__dirname, '..', 'src/main.ts'), 'utf8').replace(/\r\n/g, '\n');

/** The text of main.ts from `start` to the first `end` after it. */
function mainBody(start: string, end = '\n}\n'): string {
  const at = mainText.indexOf(start);
  expect(at, start).toBeGreaterThan(-1);
  return mainText.slice(at, mainText.indexOf(end, at) + end.length);
}
/** A function of main.ts made runnable, with what it uses from the rest of the app passed in. */
function runnable<T>(src: string, name: string, deps: Record<string, unknown>): T {
  const js = ts.transpileModule(src, { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;
  return new Function(...Object.keys(deps), `${js}; return ${name};`)(...Object.values(deps)) as T;
}

function deck(n = 3): Deck {
  const d = Deck.blank(new Doc());
  d.attach();
  for (let i = 1; i < n; i++) d.addSlide('title-content');
  return d;
}
const noop = () => undefined;

describe('a canvas slide\'s pages for PDF, print and Export Picture', () => {
  type Pages = (d: Deck, i: number) => { page: ReturnType<Deck['page']>; doc: Doc }[];
  const slidePages = () => runnable<Pages>(mainBody('function slidePages('), 'slidePages', { splitCanvas });
  function canvasDeck(): Deck {
    const d = deck(1);
    d.addCanvasSlide();
    d.setCanvas({ keys: [{ id: 1, x: 0, y: 0, zoom: 1 }, { id: 2, x: 2000, y: 0, zoom: 1 }] });
    d.setRefs({ list: [{ id: 'r1', authors: ['Researcher, A.'], title: 'An example', journal: 'J. Example', year: '2020' }] } as never);
    d.current!.refs = ['r1'];
    return d;
  }
  const said = (p: { page: ReturnType<Deck['page']>; doc: Doc }) => JSON.stringify(recordSlide(p.page, p.doc));

  it('have the slide\'s references on every keyframe', () => {
    const d = canvasDeck();
    const pages = slidePages()(d, 1);
    expect(pages).toHaveLength(2);
    for (const p of pages) {
      expect(p.page.refs).toEqual(d.page(1).refs);
      expect(said(p)).toContain('Example');
    }
    // and none on a slide that shows none
    delete d.current!.refs;
    expect(slidePages()(d, 1).some((p) => p.page.refs)).toBe(false);
  });

  it('leave out the layout\'s own items when the slide has its own copies of them', () => {
    const d = canvasDeck();
    expect(slidePages()(d, 1).some((p) => p.page.ownItems)).toBe(false);
    d.current!.ownItems = true;
    expect(slidePages()(d, 1).every((p) => p.page.ownItems)).toBe(true);
  });
});

describe('ChemDraw objects made pictures on Save As', () => {
  const convert = (d: Deck) => runnable<(d: Deck) => void>(`${mainBody('function convertDeckChemdraw(')}\n${mainBody('function convertSlidesChemdraw(')}`, 'convertDeckChemdraw', {})(d);
  const mark = (d: Deck, i: number) => { const doc = d.docOf(i); doc.bulk(() => { doc.addAtom(50, 50, 6, { ole: { id: i + 1, prog: 'ChemDraw.Document.6.0' } } as never); }); };
  const marks = (d: Deck) => d.slides.map((_, i) => [...d.docOf(i).atoms.values()].filter((a) => a.ole).length);

  it('are one Undo step on all the slides, and an older edit is undone after it', () => {
    const d = deck(4);
    d.go(1);
    d.host.edit('Older edit', () => { d.host.addAtom(10, 10); });
    d.go(2);
    for (const i of [0, 1, 2]) mark(d, i);
    const steps = d.historyLength;
    convert(d);
    expect(marks(d)).toEqual([0, 0, 0, 0]);
    expect(d.historyLength).toBe(steps + 1);
    expect(d.undoLabel).toBe('Convert ChemDraw Objects to Pictures');
    d.undo();
    expect(marks(d)).toEqual([1, 1, 1, 0]);
    d.redo();
    expect(marks(d)).toEqual([0, 0, 0, 0]);
    d.undo();
    d.undo();
    expect(d.docOf(1).atoms.size).toBe(1);
    expect(marks(d)).toEqual([1, 1, 1, 0]);
  });

  it('make no step where there are none', () => {
    const d = deck(2);
    const steps = d.historyLength, edits = d.edits;
    convert(d);
    expect([d.historyLength, d.edits]).toEqual([steps, edits]);
  });

  it('are undone after Slide Master view closes when they were converted in it, and the view stays as it was', () => {
    const d = deck(3);
    for (const i of [0, 1, 2]) mark(d, i);
    d.openMasterView();
    let told = 0;
    d.onSwitch = () => { told++; };
    const steps = d.historyLength;
    convert(d);
    expect(d.inMasterView).toBe(true);
    expect(d.historyLength).toBe(steps);
    expect(told).toBe(0);
    d.closeMasterView();
    expect(marks(d)).toEqual([0, 0, 0]);
    while (d.undoLabel && d.undoLabel !== 'Convert ChemDraw Objects to Pictures') d.undo();
    d.undo();
    expect(marks(d)).toEqual([1, 1, 1]);
  });
});

describe('Layout on the slides picked in the slide list', () => {
  const run = (d: Deck, picked: number[], l: string) => runnable<(l: string) => void>(mainBody('function setLayout('), 'setLayout', { deckNow: () => d, leaveSlideBox: noop, finishTyping: noop, pickedSlides: () => picked })(l);

  it('changes them all in one Undo step', () => {
    const d = deck(5);
    d.go(3);
    const title = [...d.docOf(2).captions.values()].find((c) => c.ph === 'title')!;
    d.docOf(2).bulk(() => d.docOf(2).updateCaption(title.id, { runs: [{ text: 'Kept' }] }));
    const steps = d.historyLength;
    run(d, [1, 2, 3], 'title-only');
    expect(d.slides.map((s) => s.layout)).toEqual(['title', 'title-only', 'title-only', 'title-only', 'title-content']);
    expect(d.historyLength).toBe(steps + 1);
    // each slide's empty text box went, its title stayed
    for (const i of [1, 2, 3]) expect([...d.docOf(i).captions.values()].map((c) => c.ph)).toEqual(['title']);
    d.undo();
    expect(d.slides.map((s) => s.layout)).toEqual(['title', 'title-content', 'title-content', 'title-content', 'title-content']);
    for (const i of [1, 2, 3]) expect(d.docOf(i).captions.size).toBe(2);
    expect(d.docOf(2).captions.get(title.id)!.runs[0].text).toBe('Kept');
    d.redo();
    expect(d.slides.filter((s) => s.layout === 'title-only')).toHaveLength(3);
  });

  it('puts slides that had different layouts back each as it was, and makes no step when all have it already', () => {
    const d = deck(3);
    run(d, [0, 1, 2], 'blank');
    expect(d.slides.every((s) => s.layout === 'blank')).toBe(true);
    const steps = d.historyLength;
    run(d, [0, 1, 2], 'blank');
    expect(d.historyLength).toBe(steps);
    d.undo();
    expect(d.slides.map((s) => s.layout)).toEqual(['title', 'title-content', 'title-content']);
  });
});

describe('Layout and the slide list\'s picks', () => {
  (Element.prototype as { scrollIntoView: () => void }).scrollIntoView = noop;
  /** A deck with its slide list, told of its changes as main.ts tells it, and Layout on what is picked there. */
  function listed(n: number) {
    const d = deck(n);
    d.go(0);
    const el = document.createElement('div');
    document.body.append(el);
    const list = new SlideList(el, { go: (i) => d.go(i), remove: noop, duplicate: noop, add: noop, copy: noop, cut: noop, paste: noop, menu: noop });
    list.show(d);
    let pages = d.slides;
    d.onChange = () => { if (d.slides !== pages) { pages = d.slides; list.rebuild(); } else list.switched(); };
    const click = (i: number, ctrlKey = false) => (list as unknown as { onClick(e: MouseEvent, i: number): void }).onClick(new MouseEvent('click', { ctrlKey }), i);
    const layout = (l: string) => runnable<(l: string) => void>(mainBody('function setLayout('), 'setLayout', { deckNow: () => d, leaveSlideBox: noop, finishTyping: noop, pickedSlides: () => list.pickedList() })(l);
    return { d, list, click, layout };
  }
  const changed = (d: Deck) => d.slides.flatMap((s, i) => (s.layout === 'blank' ? [i] : []));

  it('the slide showing is changed after it was Ctrl+clicked out of the picks', () => {
    const { d, list, click, layout } = listed(5);
    click(1);
    click(2, true);
    click(3, true);
    click(3, true);
    layout('blank');
    expect(d.current!.layout).toBe('blank');
  });

  it('another picked slide shows in place of one Ctrl+clicked out of the picks', () => {
    const { d, list, click, layout } = listed(5);
    click(1);
    click(2, true);
    click(3, true);
    click(3, true);
    layout('blank');
    expect(d.index).toBe(2);
    expect(list.pickedList()).toEqual([1, 2]);
    expect(changed(d)).toEqual([1, 2]);
  });

  it('a slide Ctrl+clicked out that does not show leaves the one showing, and the last one picked stays', () => {
    const { d, list, click } = listed(5);
    click(1);
    click(3, true);
    click(1, true);
    expect([d.index, list.pickedList()]).toEqual([3, [3]]);
    click(3, true);
    expect([d.index, list.pickedList()]).toEqual([3, [3]]);
  });

  it('layouts picked in Slide Master view are not slides picked once it closes', () => {
    const { d, click, layout } = listed(5);
    click(1);
    d.openMasterView();
    click(2);
    click(3, true);
    d.closeMasterView();
    layout('blank');
    expect(changed(d)).toEqual([1]);
  });

  it('opening and closing Slide Master view each leave only the page showing picked', () => {
    const { d, list, click } = listed(5);
    click(1);
    click(2, true);
    d.openMasterView();
    expect(list.pickedList()).toEqual([d.index]);
    click(1);
    click(2, true);
    click(3, true);
    d.closeMasterView();
    expect(list.pickedList()).toEqual([2]);
  });

  it('slides picked in the list are let go when Outline View hides it', () => {
    const { d, list, click, layout } = listed(5);
    click(1);
    click(3, true);
    const outlineView = { shown: false, show: (v: boolean) => { outlineView.shown = v; } };
    const el = document.createElement('div');
    runnable<(v: string) => void>(mainBody('function setSlideView('), 'setSlideView', {
      deckNow: () => d, ws: { active: { mode: 'slides' } }, flash: noop, finishTyping: noop, sorterOn: false, setSorter: noop, outlineView, notesView: { shown: false }, slideList: list, $: () => el,
      editor: {}, resize: noop, showSlideState: noop, showSlideViewButtons: noop, slideViewNow: () => 'outline', overlay: el,
    })('outline');
    expect(list.pickedList()).toEqual([d.index]);
    layout('blank');
    expect(changed(d)).toEqual([3]);
  });

  it('Undo and Redo go to the first slide changed when none of them shows, and stay on one that was', () => {
    const { d } = listed(5);
    d.setLayout('blank', [2, 3]);
    d.go(0);
    d.undo();
    expect(d.index).toBe(2);
    d.go(3);
    d.redo();
    expect(d.index).toBe(3);
    d.go(4);
    d.undo();
    expect(d.index).toBe(2);
  });
});

describe('Enter in the speaker notes', () => {
  /** The notes box with `text` and a caret, after Enter. A | is where the caret is. */
  function enter(shown: string, shiftKey = false): string {
    let start = shown.indexOf('|'), text = shown.replace('|', ''), on: (e: unknown) => void = noop;
    let end = text.indexOf('|');
    if (end < 0) end = start; else text = text.replace('|', '');
    const notesBox = {
      get value() { return text; }, get selectionStart() { return start; }, get selectionEnd() { return end; },
      addEventListener: (_: string, f: typeof on) => { on = f; },
      setRangeText: (t: string, a: number, b: number) => { text = text.slice(0, a) + t + text.slice(b); start = end = a + t.length; },
      setSelectionRange: (a: number, b: number) => { start = a; end = b; },
    };
    const { NOTE_BULLET, enterOnBullet } = notesLook as typeof notesLook & Record<string, unknown>;
    runnable<unknown>(mainBody("notesBox.addEventListener('keydown', (e) => {", '\n});\n'), 'null', { notesBox, lineStart, NOTE_BULLET, enterOnBullet, notesTyped: noop, formatNotes: noop });
    on({ key: 'Enter', shiftKey, preventDefault: noop, stopPropagation: noop });
    return `${text.slice(0, start)}|${text.slice(start)}`;
  }

  it('in front of a line\'s bullet puts an empty bulleted line above it, not a second bullet', () => {
    expect(enter('|• First point')).toBe('• \n|• First point');
    expect(enter('•| First point')).toBe('• \n•| First point');
    expect(enter('Intro\n|• First point\n• Next')).toBe('Intro\n• \n|• First point\n• Next');
  });

  it('elsewhere works as before', () => {
    expect(enter('• |First')).toBe('• \n• |First');
    expect(enter('• Fi|rst')).toBe('• Fi\n• |rst');
    expect(enter('• First|\nPlain')).toBe('• First\n• |\nPlain');
    expect(enter('• One\n• |')).toBe('• One\n|');
    expect(enter('|• \nNext')).toBe('|\nNext');
    expect(enter('|Plain')).toBe('\n|Plain');
    expect(enter('|')).toBe('\n|');
    expect(enter('|• First', true)).toBe('\n|• First');
    expect(enter('• Fi|rs|t')).toBe('• Fi\n|t');
  });
});

describe('Slide guides and rulers', () => {
  afterEach(() => { for (const id of [1, 2]) window.dispatchEvent(new PointerEvent('pointercancel', { pointerId: id })); });
  /** A deck whose slide's top left is at (100, 100) on the screen, at one pixel a point. */
  function guides(view?: Partial<SlideView>) {
    const d = deck(1);
    if (view) d.settings.view = { ...defaultView(d.size), ...view };
    const before = { steps: d.historyLength, edits: d.edits, view: structuredClone(d.settings.view) };
    const host = document.createElement('div');
    const drag = runnable<((...a: unknown[]) => void) & { shown: () => { view: SlideView } | null }>(`let guideDrag = null, dropGuideDrag = null;\n${mainBody('function slideViewOf(')}\n${mainBody('function startGuideDrag(')}`, 'Object.assign(startGuideDrag, { shown: () => guideDrag })', {
      finishTyping: noop, host, defaultView, rulerText, addEventListener: window.addEventListener.bind(window), removeEventListener: window.removeEventListener.bind(window),
      renderer: { overlay: document.createElement('canvas'), view: { ox: 100, oy: 100, scale: 1 }, repaintAll: noop }, editor: { requestScene: noop },
      rulerPrefs: { units: 'in', from: 'corner' }, guideTip: { show: noop, hide: noop },
    });
    const ev = (type: string, x: number, y: number, pointerType: string, pointerId = 1, more = {}) => new PointerEvent(type, { clientX: x, clientY: y, pointerType, pointerId, ...more });
    const move = (x: number, y: number, t: string, id = 1, more = {}) => window.dispatchEvent(ev('pointermove', x, y, t, id, more));
    const up = (x: number, y: number, t: string, id = 1) => window.dispatchEvent(ev('pointerup', x, y, t, id));
    /** A press on the top ruler, at the screen's `y`. */
    const ruler = (x: number, y: number, t: string) => {
      const v = d.settings.view ?? defaultView(d.size);
      const next = { ...v, showGuides: true, guides: { x: [...v.guides.x], y: [...v.guides.y, -1e6] } };
      drag(d, next, { axis: 'y', i: next.guides.y.length - 1 }, ev('pointerdown', x, y, t), 'Add Guide', v);
    };
    /** A press on the first up-and-down guide (Ctrl: a copy of it). */
    const guide = (x: number, t: string, copy = false) => {
      const v = d.settings.view!;
      const next = { ...v, guides: { x: [...v.guides.x, ...(copy ? [v.guides.x[0]] : [])], y: [...v.guides.y] } };
      drag(d, next, { axis: 'x', i: copy ? next.guides.x.length - 1 : 0 }, ev('pointerdown', x, 300, t), copy ? 'Copy guide' : 'Move guide');
    };
    const untouched = () => { expect({ steps: d.historyLength, edits: d.edits, view: d.settings.view }).toEqual(before); };
    return { d, move, up, ruler, guide, untouched, shown: drag.shown };
  }

  for (const t of ['mouse', 'touch', 'pen']) {
    it(`a click on a ruler changes nothing (${t})`, () => {
      const g = guides();
      g.ruler(300, 9, t);
      g.up(300, 9, t);
      g.untouched();
      // nor one where the zoomed-in slide runs under the ruler
      g.ruler(300, 109, t);
      g.move(301, 110, t);
      g.up(301, 110, t);
      g.untouched();
    });

    it(`a new guide let go off the slide leaves the guides as they were (${t})`, () => {
      const g = guides();
      g.ruler(300, 9, t);
      g.move(300, 200, t);
      g.move(300, 20, t);
      g.up(300, 20, t);
      g.untouched();
    });

    it(`a click on a guide does not move it, and a drag does (${t})`, () => {
      // 101 points is between the ruler's steps, as a guide placed with Alt is
      const g = guides({ showGuides: true, guides: { x: [101], y: [] } });
      g.guide(204, t);
      g.move(205, 301, t);
      g.up(205, 301, t);
      g.untouched();
      g.guide(204, t);
      g.move(250, 300, t);
      g.up(250, 300, t);
      expect(g.d.settings.view!.guides.x[0]).toBeCloseTo(148.5);
      expect(g.d.undoLabel).toBe('Move guide');
      g.d.undo();
      expect(g.d.settings.view!.guides.x).toEqual([101]);
    });
  }

  it('a press on a ruler does not show hidden guides until it is dragged', () => {
    const g = guides();
    g.ruler(300, 9, 'mouse');
    expect(g.shown()).toBeNull();
    g.move(301, 10, 'mouse');
    expect(g.shown()).toBeNull();
    g.move(300, 190, 'mouse');
    expect(g.shown()!.view).toMatchObject({ showGuides: true, guides: { y: [270, 90] } });
    g.up(300, 190, 'mouse');
    expect(g.shown()).toBeNull();
  });

  it('a drag onto the slide still adds a guide, and one dragged off is still removed, each in one step', () => {
    const g = guides();
    g.ruler(300, 9, 'mouse');
    g.move(300, 190, 'mouse');
    g.up(300, 190, 'mouse');
    expect(g.d.settings.view).toMatchObject({ showGuides: true, guides: { y: [270, 90] } });
    expect(g.d.undoLabel).toBe('Add Guide');
    const h = guides({ showGuides: true, guides: { x: [100], y: [50] } });
    h.guide(200, 'mouse');
    h.move(40, 300, 'mouse');
    h.up(40, 300, 'mouse');
    expect(h.d.settings.view!.guides).toEqual({ x: [], y: [50] });
    expect(h.d.undoLabel).toBe('Remove Guide');
    h.d.undo();
    expect(h.d.settings.view!.guides).toEqual({ x: [100], y: [50] });
  });

  it('a Ctrl+drag that copies nothing makes no step, and a second finger does not carry the guide', () => {
    const g = guides({ showGuides: true, guides: { x: [100], y: [] } });
    g.guide(200, 'mouse', true);
    g.up(200, 300, 'mouse');
    g.untouched();
    g.guide(200, 'mouse', true);
    g.move(40, 300, 'mouse');
    g.up(40, 300, 'mouse');
    g.untouched();
    g.guide(200, 'touch');
    g.move(400, 300, 'touch', 2);
    g.up(400, 300, 'touch', 2);
    g.move(290, 300, 'touch');
    g.up(290, 300, 'touch');
    expect(g.d.settings.view!.guides.x[0]).toBeCloseTo(189);
  });

  it('a finger on a ruler drags a guide rather than scrolling the page', () => {
    const css = readFileSync(join(__dirname, '..', 'src/app.css'), 'utf8');
    expect(css.slice(css.indexOf('\n.slide-ruler {'), css.indexOf('}', css.indexOf('\n.slide-ruler {')))).toContain('touch-action: none');
  });
});

describe('Check Accessibility in Slide Master view', () => {
  function checked(d: Deck) {
    // (measured as drawn, by a renderer of the test's own standing in for the screen's)
    const captionBoxesOn = 'captionBoxesOn' in slideView ? slideView.captionBoxesOn : undefined;
    const nothing = { getContext: () => null } as unknown as HTMLCanvasElement;
    const screen = new Renderer(nothing, nothing);
    const check = runnable<() => Issue[]>(mainBody('function accessibilityIssues('), 'accessibilityIssues', {
      siActive: () => false, NO_SI_ACCESSIBILITY: '', pageFills, sheetActive: () => false, docActive: () => false, deckNow: () => d, ws: { active: { mode: 'slides' } }, doc: d.host,
      checkDrawing, repeatedTitles, firstSlideNumber, renderer: { captionBox: (c: Caption) => { screen.useStyle(d.host); return screen.captionBox(c); } }, captionBoxesOn, deckIssues: checks.deckIssues,
    });
    return () => check().map((x) => [x.rule, x.where, x.detail]);
  }
  const withTitle = () => {
    const d = deck(3);
    d.docOf(1).bulk(() => { for (const c of [...d.docOf(1).captions.values()]) if (c.ph === 'title') d.docOf(1).updateCaption(c.id, { runs: [{ text: 'Results' }] }); });
    return d;
  };

  it('checks the deck\'s own slides, as it does with the view closed, and leaves the view open', () => {
    const d = withTitle(), check = checked(d);
    const closed = check();
    expect(closed.length).toBeGreaterThan(0);
    d.openMasterView();
    const pages = d.slides.length;
    expect(check()).toEqual(closed);
    expect(d.inMasterView).toBe(true);
    expect(d.slides).toHaveLength(pages);
  });

  it('judges contrast on the master as the view has it now, and changes nothing', () => {
    const d = withTitle(), check = checked(d);
    expect(check().some(([rule]) => rule === 'contrast')).toBe(false);
    d.openMasterView();
    d.setMaster({ ...d.master, background: d.master.titleColor });
    const was = { steps: d.historyLength, edits: d.edits, slides: d.slides.slice(), index: d.index, real: d.outOfView(() => d.slides.map((_, i) => JSON.stringify(d.docOf(i).contents()))) };
    const open = check();
    expect(open.some(([rule, where]) => rule === 'contrast' && String(where).includes('slide 2'))).toBe(true);
    expect({ steps: d.historyLength, edits: d.edits, slides: d.slides.slice(), index: d.index, real: d.outOfView(() => d.slides.map((_, i) => JSON.stringify(d.docOf(i).contents()))) }).toEqual(was);
    d.closeMasterView();
    expect(check()).toEqual(open);
  });

  it('measures the slide being edited as the view closed does', () => {
    const d = withTitle(), check = checked(d);
    // ten narrow letters over a dark box: by half an em a letter their middle is past the box's edge
    d.host.edit('Text', () => { d.host.addCaption({ x: 100, y: 400, runs: [{ text: 'iiiiiiiiii', size: 20 }] }); d.host.addShape({ kind: 'rect', x1: 95, y1: 380, x2: 135, y2: 410, filled: true, fillColor: '#202020' }); });
    const closed = check();
    expect(closed.some(([rule]) => rule === 'contrast')).toBe(true);
    d.openMasterView();
    expect(check()).toEqual(closed);
  });
});
