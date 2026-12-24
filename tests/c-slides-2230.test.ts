// @vitest-environment jsdom
// Slides, low batch (coordinators issue 2230): Compare's links and references, a paragraph added to text whose every
// paragraph is animated, the text bar beside toolboxes, the Problems box and Check Accessibility on slides that don't show.
// The behavior expected is what each command says it does; the references are made up.

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { Deck, WIDE, defaultMaster } from '../src/deck/deck';
import { followParas, newAnim, type Anim } from '../src/deck/animation';
import { SlideComparePane } from '../src/ui/slide-compare';
import { CaptionEditor, type EditorHost } from '../src/ui/caption-editor';
import type { Reference } from '../src/document/references';
import type * as DeckChecks from '../src/deck/deck-checks';

const noop = () => undefined;
// (no canvas in the test page: narrow letters, a fifth of an em each)
beforeEach(() => {
  HTMLCanvasElement.prototype.getContext = (() => { const ctx = { font: '', measureText: (t: string) => ({ width: t.length * 0.2 * Number(/([\d.]+)px/.exec(ctx.font)?.[1] ?? 10) }) }; return ctx; }) as never;
});
afterEach(() => { document.body.replaceChildren(); });

/** A deck of slides with these titles, and on each a text box and a rectangle linking to the slide `links` names. */
function deckOf(titles: string[], links: Record<string, string> = {}, attach = false): Deck {
  const d = Deck.blank(new Doc());
  if (attach) d.attach();
  for (let i = 1; i < titles.length; i++) d.addSlide('title-content');
  d.editSlides('Fill', titles.map((_, i) => i), (doc, i) => {
    for (const c of [...doc.captions.values()]) if (c.ph === 'title') doc.updateCaption(c.id, { runs: [{ text: titles[i] }] });
    const to = links[titles[i]];
    if (!to) return;
    const link = `#slide=${d.slides[titles.indexOf(to)].id}`;
    doc.addCaption({ x: 100, y: 400, runs: [{ text: 'See ' }, { text: 'this slide', link }, { text: ' too' }], justify: 'left' });
    doc.addShape({ kind: 'rect', x1: 300, y1: 300, x2: 340, y2: 330, link });
  });
  return d;
}
const titleOf = (d: Deck, i: number) => d.docOf(i).contents().captions.find((c) => c.ph === 'title')?.runs.map((r) => r.text).join('') ?? null;
/** The titles of the slides that the links on the slide titled `title` go to: its text's, then its rectangle's. */
const linksOn = (d: Deck, title: string) => {
  const c = d.docOf(d.slides.findIndex((_, k) => titleOf(d, k) === title)).contents();
  const at = (link: string | undefined) => { if (!link) return 'none'; const k = d.slides.findIndex((s) => `#slide=${s.id}` === link); return k < 0 ? 'nothing' : titleOf(d, k); };
  return [at(c.captions.flatMap((x) => x.runs).find((r) => r.text.includes('this slide'))?.link), at(c.shapes.find((s) => s.kind === 'rect')?.link)];
};
const compared = (a: Deck, b: Deck, f: (press: (head: string) => void, all: () => void) => void) => {
  const pane = new SlideComparePane({ deck: () => a, flash: noop, changed: noop });
  try {
    pane.start(a, b, 'Reviewer.pptx');
    f((head) => {
      const row = [...document.querySelectorAll('.sc-pane:not([hidden]) .sc-item')].find((r) => r.querySelector('.sc-act') && r.querySelector('.sc-head')!.textContent!.startsWith(head))!;
      ([...row.querySelectorAll('.sc-act button')].find((x) => x.textContent === 'Accept') as HTMLButtonElement).click();
    }, () => (document.querySelector('.sc-pane:not([hidden]) .sc-bar button') as HTMLButtonElement).click());
  } finally { pane.close(); }
};

describe('Compare ▸ a slide accepted before the one it links to', () => {
  it('gets its links once that slide is accepted', () => {
    const a = deckOf(['Intro', 'Thanks'], {}, true), b = deckOf(['Intro', 'Scope', 'More', 'Thanks'], { Scope: 'More' });
    compared(a, b, (press) => {
      press('Inserted slide: Scope');
      expect(linksOn(a, 'Scope')).toEqual(['none', 'none']);
      press('Inserted slide: More');
      expect(linksOn(a, 'Scope')).toEqual(['More', 'More']);
      // (in one step with the slide)
      a.undo();
      expect(linksOn(a, 'Scope')).toEqual(['none', 'none']);
      a.redo();
      expect(linksOn(a, 'Scope')).toEqual(['More', 'More']);
    });
  });
  it('with the look of a link, as Accept All gives it', () => {
    const a = deckOf(['Intro', 'Thanks'], {}, true), b = deckOf(['Intro', 'Scope', 'More', 'Thanks'], { Scope: 'More' });
    b.editSlides('Link', [1], (doc) => { for (const c of [...doc.captions.values()]) if (c.runs.some((r) => r.link)) doc.updateCaption(c.id, { runs: c.runs.map((r) => (r.link ? { ...r, color: '#0563c1', underline: true } : r)) }); });
    compared(a, b, (press) => { press('Inserted slide: Scope'); press('Inserted slide: More'); });
    const run = a.docOf(1).contents().captions.flatMap((c) => c.runs).find((r) => r.link)!;
    expect([run.text, run.color, run.underline]).toEqual(['this slide', '#0563c1', true]);
  });
  it('and Accept All after it does the same, but not for text typed over since', () => {
    const make = () => { const a = deckOf(['Intro', 'Thanks'], {}, true), b = deckOf(['Intro', 'Scope', 'More', 'Thanks'], { Scope: 'More' }); return { a, b }; };
    const x = make();
    compared(x.a, x.b, (press, all) => { press('Inserted slide: Scope'); all(); });
    expect(linksOn(x.a, 'Scope')).toEqual(['More', 'More']);
    const y = make();
    compared(y.a, y.b, (press, all) => {
      press('Inserted slide: Scope');
      const i = y.a.slides.findIndex((_, k) => titleOf(y.a, k) === 'Scope');
      y.a.editSlides('Typing', [i], (doc) => { for (const c of [...doc.captions.values()]) if (!c.ph && c.runs.length) doc.updateCaption(c.id, { runs: [{ text: 'Not this slide' }] }); });
      all();
    });
    expect(linksOn(y.a, 'Scope')).toEqual(['none', 'More']);
  });
});

const ref = (id: string, more: Partial<Reference> = {}): Reference => ({ id, type: 'article', authors: ['Researcher, A.'], title: '', journal: 'Example J.', year: '2019', volume: '4', issue: '', pages: '12–15', doi: '', url: '', publisher: '', note: '', ...more }) as Reference;

describe('Compare ▸ references', () => {
  it('Accept All takes one out that no slide cites any more, also with the References slide first', () => {
    const make = (cited: boolean, attach = false) => {
      const d = deckOf(['Intro'], {}, attach), list = [ref('r-aaaaaa', { title: 'First' }), ref('r-bbbbbb', { title: 'Second' })];
      d.setRefs({ list: cited ? list : list.slice(1) });
      d.setSlideRefs([0], cited ? ['r-aaaaaa', 'r-bbbbbb'] : ['r-bbbbbb']);
      d.insertRefsSlide(0, { which: 'all' });
      return d;
    };
    const a = make(true, true);
    compared(a, make(false), (_press, all) => all());
    expect(a.references.map((r) => r.id)).toEqual(['r-bbbbbb']);
    a.undo();
    expect(a.references.map((r) => r.id)).toEqual(['r-aaaaaa', 'r-bbbbbb']);
  });
  it('one with no title is corrected where it is, not added for each slide that cites it', () => {
    const make = (year: string, attach = false) => {
      const d = deckOf(['Intro', 'Results'], {}, attach);
      d.setRefs({ list: [ref('r-aaaaaa', { year })] });
      d.setSlideRefs([0, 1], ['r-aaaaaa']);
      return d;
    };
    const a = make('2019', true);
    compared(a, make('2020'), (press) => { press('Changed slide'); press('Changed slide'); });
    expect(a.references.map((r) => [r.id, r.year])).toEqual([['r-aaaaaa', '2020']]);
    // (also one with nothing but its year)
    const bare = (year: string, attach = false) => { const d = make(year, attach); d.setRefs({ list: [ref('r-aaaaaa', { year, volume: '', pages: '' })] }); return d; };
    const e = bare('2019', true);
    compared(e, bare('2020'), (press) => { press('Changed slide'); press('Changed slide'); });
    expect(e.references.map((r) => [r.id, r.year])).toEqual([['r-aaaaaa', '2020']]);
    // (two papers of one group in one journal are two)
    const c = make('2019', true), d = make('2019');
    d.setRefs({ list: [ref('r-aaaaaa', { volume: '5', year: '2020', pages: '100' })] });
    compared(c, d, (press) => { press('Changed slide'); press('Changed slide'); });
    expect(c.references.map((r) => r.pages)).toEqual(['12–15', '100']);
  });
});

describe('a paragraph added to a text box whose every paragraph has its own animation', () => {
  /** A deck of one slide with this text, the paragraphs `paras` animated. */
  const typed = (text: string, paras: number[], how: (a: Anim, k: number) => Anim = (a) => a) => {
    const d = new Deck(new Doc()), doc = new Doc();
    const id = doc.edit('Text', () => doc.addCaption({ x: 60, y: 120, runs: [{ text }], justify: 'left', wrap: 400 }).id);
    d.load([d.makeSlide('blank', doc.contents(), '', { anims: paras.map((p, k) => how({ ...newAnim({ kind: 'caption', id }, 'wipe'), target: { kind: 'caption', id, para: p } }, k)) })], { ...WIDE }, defaultMaster());
    d.attach();
    return { d, type: (t: string) => d.host.edit('Typing', () => d.host.updateCaption(id, { runs: [{ text: t }] })), on: () => (d.slides[0].anims ?? []).map((a) => [a.target.para, a.effect]) };
  };
  it('comes in as the one before it does, in its place', () => {
    const { d, type, on } = typed('One\nTwo\nThree', [0, 1, 2]);
    type('One\nTwo\nNew\nThree');
    expect(on()).toEqual([[0, 'wipe'], [1, 'wipe'], [2, 'wipe'], [3, 'wipe']]);
    d.undo();
    expect(on().map(([p]) => p)).toEqual([0, 1, 2]);
    d.redo();
    type('Zero\nOne\nTwo\nNew\nThree\n\nFive');
    expect(on().map(([p]) => p)).toEqual([0, 1, 2, 3, 4, 6]);
  });
  it('keeps what plays together together', () => {
    const starts = (list: Anim[]) => list.map((a) => [a.target.kind === 'caption' ? a.target.para : 'shape', a.start]);
    const on = (para: number, start: Anim['start']): Anim => ({ ...newAnim({ kind: 'caption', id: 1 }, 'wipe'), target: { kind: 'caption', id: 1, para }, start });
    const shape: Anim = { ...newAnim({ kind: 'shape', id: 2 }, 'fade'), start: 'with' };
    const add = (list: Anim[], was: string, now: string) => starts(followParas(list, (id) => (id === 1 ? { was: was.split('/'), now: now.split('/') } : null)));
    // a shape that comes in with Two still does
    expect(add([on(0, 'click'), on(1, 'click'), shape, on(2, 'click')], 'One/Two/Three', 'One/Two/New/Three')).toEqual([[0, 'click'], [1, 'click'], ['shape', 'with'], [2, 'click'], [3, 'click']]);
    // three that come in on one click are four on one click, wherever the new one is
    const once = [on(0, 'click'), on(1, 'with'), on(2, 'with')], four = [[0, 'click'], [1, 'with'], [2, 'with'], [3, 'with']];
    for (const now of ['New/One/Two/Three', 'One/New/Two/Three', 'One/Two/New/Three', 'One/Two/Three/New']) expect(add(once, 'One/Two/Three', now), now).toEqual(four);
    // two new ones first, on one click and on a click each
    const five = [[0, 'click'], [1, 'with'], [2, 'with'], [3, 'with'], [4, 'with']];
    expect(add(once, 'One/Two/Three', 'New/Newer/One/Two/Three')).toEqual(five);
    expect(add([on(0, 'click'), on(1, 'click')], 'One/Two', 'New/Newer/One/Two')).toEqual([0, 1, 2, 3].map((k) => [k, 'click']));
    // one that comes in after the paragraph before it leaves that one its shape
    expect(add([on(0, 'click'), on(1, 'after'), shape, on(2, 'after')], 'One/Two/Three', 'One/Two/New/Three')).toEqual([[0, 'click'], [1, 'after'], ['shape', 'with'], [2, 'after'], [3, 'after']]);
    expect(add([on(0, 'click'), on(1, 'after'), shape], 'One/Two', 'One/Two/New')).toEqual([[0, 'click'], [1, 'after'], ['shape', 'with'], [2, 'after']]);
  });
  it('comes in its place where the last paragraph comes first', () => {
    const on = (para: number, start: Anim['start']): Anim => ({ ...newAnim({ kind: 'caption', id: 1, para }, 'wipe'), start });
    const add = (starts: Anim['start'][], now: string) => followParas(starts.map((s, i) => on(2 - i, s)), () => ({ was: ['One', 'Two', 'Three'], now: now.split('/') })).map((a) => [a.target.para, a.start]);
    for (const now of ['New/One/Two/Three', 'One/New/Two/Three', 'One/Two/Three/New']) {
      expect(add(['click', 'click', 'click'], now), now).toEqual([3, 2, 1, 0].map((k) => [k, 'click']));
      expect(add(['click', 'with', 'with'], now), now).toEqual([[3, 'click'], [2, 'with'], [1, 'with'], [0, 'with']]);
    }
  });
  it('has none where some paragraph had none, or they come in differently', () => {
    const some = typed('One\nTwo\nThree', [0, 1]);
    some.type('One\nTwo\nNew\nThree');
    expect(some.on().map(([p]) => p)).toEqual([0, 1]);
    const mixed = typed('One\nTwo', [0, 1], (a, k) => (k ? { ...a, effect: 'fade' } : a));
    mixed.type('One\nNew\nTwo');
    expect(mixed.on()).toEqual([[0, 'wipe'], [2, 'fade']]);
  });
});

describe('the text bar along the top of the drawing', () => {
  it('is clear of a toolbox beside its second row too', () => {
    const host = document.createElement('div'), box = document.createElement('div');
    box.className = 'toolbox floating';
    document.body.append(host, box);
    Object.defineProperty(host, 'clientWidth', { value: 900 });
    const rect = (x: number, y: number, w: number, h: number) => () => ({ left: x, top: y, right: x + w, bottom: y + h, width: w, height: h, x, y }) as DOMRect;
    host.getBoundingClientRect = rect(0, 0, 900, 600);
    box.getBoundingClientRect = rect(6, 40, 64, 300);
    const was = CaptionEditor.barPlace;
    CaptionEditor.barPlace = 'docked';
    try {
      const h: EditorHost = { host, view: { scale: 1 }, toScreen: (p) => p, measure: (t, size) => t.length * size * 0.5, defaultSize: 10, redraw: noop };
      const ed = new CaptionEditor(h, { x: 200, y: 200 }, { runs: [{ text: 'ab' }] }, {}, noop);
      const bar = (ed as unknown as { bar: HTMLElement }).bar;
      let rows = 1;
      Object.defineProperty(bar, 'offsetHeight', { get: () => 34 * rows });
      ed.place();
      expect(bar.style.left).toBe('');
      rows = 2;
      ed.place();
      expect(parseFloat(bar.style.left)).toBe(70);
    } finally { CaptionEditor.barPlace = was; }
  });
});

describe('checks that go over every slide', () => {
  // (a module of this change: loaded here, so the other tests run without it)
  const checks = () => import(/* @vite-ignore */ '../src/deck/deck-checks'.slice()) as Promise<typeof DeckChecks>;
  it('the Problems box has the slides\' own structures while Slide Master view is open', async () => {
    const { deckDrawings } = await checks();
    const d = deckOf(['Intro', 'Results'], {}, true);
    d.editSlides('Draw', [1], (doc) => { doc.addAtom(200, 300, 6); });
    const at = () => deckDrawings(d, false).map((x) => [x.where, x.doc.atoms.size]);
    expect(at()).toEqual([['Slide 1', 0], ['Slide 2', 1]]);
    d.openMasterView();
    expect(at()).toEqual([['Slide 1', 0], ['Slide 2', 1]]);
    expect(d.inMasterView).toBe(true);
  });
  it('Check Accessibility finds the same whichever slide shows', async () => {
    const { deckIssues } = await checks();
    const d = deckOf(['Intro', 'Results'], {}, true);
    // narrow letters, and a dark shape just past where they end
    d.editSlides('Draw', [1], (doc) => {
      doc.addShape({ kind: 'rect', x1: 175, y1: 380, x2: 400, y2: 420, filled: true, fill: '#111111', color: '#111111' });
      doc.addCaption({ x: 100, y: 400, runs: [{ text: 'illicit little', size: 14, color: '#000000' }], justify: 'left' });
    });
    const found = (i: number) => { d.go(i); return deckIssues(d).filter((x) => x.rule === 'contrast'); };
    expect(found(1)).toEqual([]);
    expect(found(0)).toEqual([]);
    // (text over the shape is found, from either slide)
    d.editSlides('Move', [1], (doc) => { for (const c of [...doc.captions.values()]) if (c.runs[0]?.text === 'illicit little') doc.updateCaption(c.id, { x: 200 }); });
    expect(found(1)).toHaveLength(1);
    expect(found(0)).toHaveLength(1);
  });
});
