// @vitest-environment jsdom
//
// Presentation and Design lows: Compare for slides, energy and MO diagrams, Animate Reaction, the Animation
// pane's marks, Slide Master and Notes Page. Each test fails before its fix. Chemistry used:
// cis- and trans-1,4-disubstituted cyclohexanes are diastereomers, told apart by which faces their two hydrogens are
// on (Clayden, Greeves and Warren, Organic Chemistry, 2nd ed., OUP 2012, ch. 16); argon's valence shell is 3s2 3p6
// and fluorine's 2s2 2p5 (Housecroft and Sharpe, Inorganic Chemistry, 5th ed., Pearson 2018, table 1.3).

import { describe, expect, it, vi } from 'vitest';
import { Doc } from '../src/model';
import { keyAsSaved } from '../src/deck/canvas';
import { Deck, type NotesKept } from '../src/deck/deck';
import { slideDifferences, type SlideView } from '../src/deck/compare';
import { morphKey } from '../src/deck/playback';
import { newAnim, slideParts, type Anim } from '../src/deck/animation';
import { otherVersionOfDeck } from '../src/deck/other-version';
import type { Reference } from '../src/document/references';
import { ENERGY_DEFAULTS, putEnergy, type EnergyData } from '../src/design/energy';
import { fillElectrons, fromAtoms, type MoSpec } from '../src/design/mo';
import { equivSigns } from '../src/morph/clip';
import { atomNumbers } from '../src/morph/numbers';
import { plainMeasure } from '../src/chem/reaction';
import { fitPasted } from '../src/io/fit-drawing';
import { withMeasure } from '../src/render/renderer';
import { arialWidth } from '../src/text-metrics';
import { StepCache } from '../src/chem/step-cache';
import { AnimationUI } from '../src/ui/animation-ui';
import { MasterPanel } from '../src/ui/master-panel';
import { NotesPageView } from '../src/ui/notes-page-view';
import { SlideComparePane, viewsOf } from '../src/ui/slide-compare';
import { depthFractions } from '../src/render/depth-shade';
import { captionGroups, paraBands } from '../src/deck/playback';
import { otherVersionOfFile } from '../src/deck/other-version';
import { readPptx } from '../src/io/pptx-read';

const noop = () => undefined;
const view = (extra: SlideView['extra'], notes = 'Say hello', contents = new Doc().contents()): SlideView => ({ layout: 'blank', contents, notes, extra });

/** A deck of slides with these titles, and on each a text box linking to the slide `links` names. */
function deckOf(titles: string[], links: Record<string, string> = {}, attach = false): Deck {
  const d = Deck.blank(new Doc());
  if (attach) d.attach();
  for (let i = 1; i < titles.length; i++) d.addSlide('title-content');
  d.editSlides('Fill', titles.map((_, i) => i), (doc, i) => {
    for (const c of [...doc.captions.values()]) if (c.ph === 'title') doc.updateCaption(c.id, { runs: [{ text: titles[i] }] });
    const to = links[titles[i]];
    if (to) doc.addCaption({ x: 100, y: 400, runs: [{ text: 'See also', link: `#slide=${d.slides[titles.indexOf(to)].id}` }], justify: 'left' });
  });
  return d;
}
const titleOf = (d: Deck, i: number) => d.docOf(i).contents().captions.find((c) => c.ph === 'title')!.runs.map((r) => r.text).join('');
/** Where the link on the slide titled `title` goes: that slide's title, or null with no link. */
const linkOn = (d: Deck, title: string) => {
  const i = d.slides.findIndex((_, k) => titleOf(d, k) === title);
  const link = d.docOf(i).contents().captions.flatMap((c) => c.runs).find((r) => r.link)?.link;
  return link ? titleOf(d, d.slides.findIndex((s) => `#slide=${s.id}` === link)) : null;
};
const paneOn = (a: Deck) => new SlideComparePane({ deck: () => a, flash: noop, changed: noop });
const acceptOn = (head: string) => {
  const row = [...document.querySelectorAll('.sc-pane:not([hidden]) .sc-item')].find((r) => r.querySelector('.sc-head')!.textContent!.startsWith(head))!;
  ([...row.querySelectorAll('.sc-act button')].find((x) => x.textContent === 'Accept') as HTMLButtonElement).click();
};
const acceptAll = () => (document.querySelector('.sc-pane:not([hidden]) .sc-bar button') as HTMLButtonElement).click();

describe('Compare for slides: what differs', () => {
  /** Two pictures as long as each other that end alike, as an edited picture can. */
  const tail = 'A'.repeat(80);
  const picture = (c: string) => { const d = new Doc(); const s = d.edit('p', () => d.addShape({ kind: 'picture', x1: 0, y1: 0, x2: 50, y2: 50, src: `data:image/png;base64,${c.repeat(40)}${tail}` } as never)); return { d, s }; };

  it('sees a picture edited where only the middle of its data differs', () => {
    expect(slideDifferences(view({}, '', picture('B').d.contents()), view({}, '', picture('C').d.contents()))).toContain('Picture changed');
    expect(slideDifferences(view({}, '', picture('B').d.contents()), view({}, '', picture('B').d.contents()))).toEqual([]);
  });

  it('Morph pairs a picture by all of its data too', () => {
    const key = (c: string) => { const { d } = picture(c); return morphKey(d, slideParts(d)[0]).key; };
    expect(key('B')).toBe(key('B'));
    expect(key('B')).not.toBe(key('C'));
  });

  it('takes a comment as the same when a PowerPoint file rounded its place and numbered its replies and people anew', () => {
    const c = (x: number, id: number, who?: string) => ({ id, x, y: 20, author: 'Researcher', text: 'Check this yield', date: '2026-01-01', ...(who ? { pptAuthor: who } : {}), replies: [{ id: id + 1, author: 'Researcher', text: 'Done', date: '2026-01-02' }] }) as never;
    // (PowerPoint keeps places in eighths of a point: ECMA-376 Part 1, 19.4.1 cm and its pos)
    expect(slideDifferences(view({ comments: [c(10.1, 1)] }), view({ comments: [c(10.125, 7, 'a-2')] }))).toEqual([]);
    expect(slideDifferences(view({ comments: [c(10.1, 1)] }), view({ comments: [c(30, 1)] }))).toEqual(['Comments changed']);
  });

  it('takes canvas keyframes as the same when a PowerPoint file rounded them', () => {
    const k = { id: 1, x: 10.12345, y: 20.98765, zoom: 1.234567891 } as never;
    expect(slideDifferences(view({ canvas: { keys: [k] } }), view({ canvas: { keys: [keyAsSaved(k)] } }))).toEqual([]);
  });

  it('lists no change for a citation of a reference that is no longer in the deck\'s list', () => {
    const a = deckOf(['Intro']), b = deckOf(['Intro']);
    a.slides[0].refs = ['r-gone00'];
    expect(slideDifferences(viewsOf(a)[0], viewsOf(b)[0])).toEqual([]);
  });

  it('lists notes whose color changed in PowerPoint, and not a change of proofing language or of runs', () => {
    const kept = (xml: string): NotesKept => ({ text: 'Say hello', xml: `<p:txBody xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">${xml}</p:txBody>`, rels: [] });
    const run = (pr: string, t: string) => `<a:r>${pr}<a:t>${t}</a:t></a:r>`;
    const red = '<a:rPr lang="en-US" dirty="0"><a:solidFill><a:srgbClr val="FF0000"/></a:solidFill></a:rPr>';
    const v = (xml: string) => view({ notesKept: kept(xml) });
    const plain = v(`<a:p>${run('<a:rPr lang="en-US"/>', 'Say hello')}</a:p>`);
    expect(slideDifferences(plain, v(`<a:p>${run(red, 'Say hello')}</a:p>`))).toEqual(['Speaker notes formatting changed']);
    expect(slideDifferences(plain, v(`<a:p>${run('<a:rPr lang="de-DE" dirty="0"/>', 'Say ')}${run('<a:rPr lang="de-DE"/>', 'hello')}<a:endParaRPr lang="de-DE"/></a:p>`))).toEqual([]);
    // (notes with no copy of PowerPoint's are plain ones: a color in the other version is a change, plain runs there are none)
    expect(slideDifferences(view({}), v(`<a:p>${run(red, 'Say hello')}</a:p>`))).toEqual(['Speaker notes formatting changed']);
    expect(slideDifferences(view({}), plain)).toEqual([]);
    // (a link by its address, also one with a > in it)
    const link = (target: string) => view({ notesKept: { ...kept(`<a:p>${run('<a:rPr lang="en-US" tooltip="a > b"><a:hlinkClick r:id="__REL_0__"/></a:rPr>', 'Say hello')}</a:p>`), rels: [{ type: 'hyperlink', target, external: true }] as never } });
    expect(slideDifferences(link('https://example.org/a'), link('https://example.org/a'))).toEqual([]);
    expect(slideDifferences(link('https://example.org/a'), link('https://example.org/b'))).toEqual(['Speaker notes formatting changed']);
  });

  it('lists no change for bulleted and bold notes typed here and read again from a saved PowerPoint file', async () => {
    const { writePptx } = await import('../src/io/pptx-write');
    const d = deckOf(['Intro']);
    d.slides[0].notes = 'Say hello\n• First point\n• Second point';
    d.slides[0].notesLook = { text: d.slides[0].notes, runs: [{ text: 'Say', bold: true }, { text: d.slides[0].notes.slice(3) }] };
    const file = await writePptx({ size: d.size, master: d.master, slides: d.slides.map((s, i) => ({ ...s, doc: d.docOf(i) })) } as never, { async picture() { return null; }, async svgToPng() { return null; }, notes: [] } as never);
    const theirs = otherVersionOfFile((await readPptx(file)) as never);
    expect(slideDifferences(viewsOf(d)[0], viewsOf(theirs)[0]).filter((x) => /notes/i.test(x))).toEqual([]);
  });

  it('works a picture\'s hash out once, not again for each comparison', () => {
    const d = deckOf(['Intro']);
    d.docOf(0).edit('p', () => d.docOf(0).addShape({ kind: 'picture', x1: 0, y1: 0, x2: 50, y2: 50, src: `data:image/png;base64,${'Q'.repeat(20000)}` } as never));
    const read = vi.spyOn(String.prototype, 'charCodeAt');
    const count = () => { read.mockClear(); const [v] = viewsOf(d), [w] = viewsOf(d); slideDifferences(v, w); return read.mock.calls.length; };
    const first = count(), again = count();
    read.mockRestore();
    expect(first).toBeGreaterThanOrEqual(20000);
    expect(again).toBeLessThan(20000);
  });

  it('tells cis from trans by hydrogens drawn as dots and dashes in a structure of over 400 atoms', () => {
    // cis- and trans-1,4-disubstituted cyclohexanes are diastereomers, each its own mirror image (Clayden, Greeves and
    // Warren, Organic Chemistry, 2nd ed., OUP 2012, ch. 14 and 16): the hydrogens on one face, or on opposite faces
    /** A cyclohexane with a hydrogen mark (or its chain on a wedge or hash) and a long chain on carbons 1 and 4; `back`: seen from behind, left to right. */
    type Mark = 'dot' | 'dash' | 'wedge' | 'hashWedge';
    const ring = (h1: Mark, h4: Mark, back = false) => {
      const at0 = (m: Mark) => (m === 'dot' || m === 'dash' ? { hDot: m } : {});
      const d = new Doc();
      d.edit('draw', () => {
        const at = [0, 1, 2, 3, 4, 5].map((i) => d.addAtom(300 + 30 * Math.cos((i * Math.PI) / 3), 300 + 30 * Math.sin((i * Math.PI) / 3), 6, (i === 0 ? at0(h1) : i === 3 ? at0(h4) : {}) as never).id);
        at.forEach((a, i) => d.addBond(a, at[(i + 1) % 6], 1));
        for (const [from, s, mark] of [[at[0], 1, h1], [at[3], -1, h4]] as const) {
          let prev = from;
          for (let i = 0; i < 200; i++) { const c = d.addAtom(300 + s * (60 + i * 26), 300 + (i % 2) * 15, 6).id; d.addBond(prev, c, 1, prev === from && (mark === 'wedge' || mark === 'hashWedge') ? mark : 'solid'); prev = c; }
        }
        if (back) for (const a of [...d.atoms.values()]) d.updateAtom(a.id, { x: 600 - a.x });
      });
      return view({}, '', d.contents());
    };
    expect(slideDifferences(ring('dot', 'dot'), ring('dot', 'dash'))).toContain('Structure changed');
    expect(slideDifferences(ring('dot', 'dot'), ring('dot', 'dot'))).toEqual([]);
    // (the same compound turned over, every mark with it, is no change)
    expect(slideDifferences(ring('dot', 'dot'), ring('dash', 'dash', true))).toEqual([]);
    expect(slideDifferences(ring('dot', 'dash'), ring('dash', 'dot', true))).toEqual([]);
    // (one hydrogen's mark beside a wedge on the other carbon: cis and trans differ, and each is the same turned over)
    expect(slideDifferences(ring('dot', 'wedge'), ring('dot', 'hashWedge'))).toContain('Structure changed');
    expect(slideDifferences(ring('dot', 'wedge'), ring('dash', 'hashWedge', true))).toEqual([]);
  }, 60_000);
});

describe('Compare for slides: Accept', () => {
  it('from another open deck, points a link at the slide its slide was matched with, or at the one accepted before it', () => {
    // (each deck numbers its slides by their places, so their Methods has the number Results has here)
    const a = deckOf(['Intro', 'Methods', 'Results', 'Thanks'], {}, true);
    const b = deckOf(['Intro', 'New', 'Methods', 'Results', 'Thanks'], { Results: 'Methods', Thanks: 'New' });
    const pane = paneOn(a);
    pane.start(a, otherVersionOfDeck(b), 'Reviewer.pptx');
    acceptOn('Inserted slide');
    acceptOn('Changed slide: Results');
    acceptOn('Changed slide: Thanks');
    expect(linkOn(a, 'Results')).toBe('Methods');
    expect(linkOn(a, 'Thanks')).toBe('New');
    pane.close();
  });

  it('points a link at the slide of the same title and number when two slides were swapped', () => {
    // (Alpha and Beta swapped round two slides that stayed are matched by their places)
    const titles = ['Alpha', 'Methods', 'Results', 'Beta'];
    const a = deckOf(titles, {}, true);
    const b = deckOf(titles, { Results: 'Alpha' });
    [b.slides[0], b.slides[3]] = [b.slides[3], b.slides[0]];
    const pane = paneOn(a);
    pane.start(a, otherVersionOfDeck(b), 'Reviewer.pptx');
    acceptOn('Changed slide: Results');
    expect(linkOn(a, 'Results')).toBe('Alpha');
    pane.close();
    // (all accepted: Alpha where the other version has it)
    const c = deckOf(titles, {}, true), all = paneOn(c);
    all.start(c, otherVersionOfDeck(b), 'Reviewer.pptx');
    acceptAll();
    expect(c.slides.map((_, i) => titleOf(c, i))).toEqual(['Beta', 'Methods', 'Results', 'Alpha']);
    expect(linkOn(c, 'Results')).toBe('Alpha');
    all.close();
  });

  it('accepted one at a time in any order, points a link where accepting them all does', () => {
    // (Alpha and Beta swapped, and links to each on two slides that were accepted before, between or after them)
    const titles = ['Alpha', 'Methods', 'Results', 'Beta'];
    const theirs = () => { const b = deckOf(titles, { Results: 'Alpha', Methods: 'Beta' }); [b.slides[0], b.slides[3]] = [b.slides[3], b.slides[0]]; return otherVersionOfDeck(b); };
    const rows = ['Alpha', 'Methods', 'Results', 'Beta'];
    const orders = rows.flatMap((a) => rows.filter((x) => x !== a).flatMap((b) => rows.filter((x) => x !== a && x !== b).map((c) => [a, b, c, rows.find((x) => ![a, b, c].includes(x))!])));
    for (const order of orders) for (const last of [false, true]) {
      const a = deckOf(titles, {}, true), pane = paneOn(a);
      pane.start(a, theirs(), 'Reviewer.pptx');
      for (const t of last ? order.slice(0, 2) : order) acceptOn(`Changed slide: ${t}`);
      if (last) acceptAll();
      expect(a.slides.map((_, i) => titleOf(a, i)), order.join()).toEqual(['Beta', 'Methods', 'Results', 'Alpha']);
      expect([linkOn(a, 'Results'), linkOn(a, 'Methods')], order.join()).toEqual(['Alpha', 'Beta']);
      pane.close();
    }
    // (one Undo takes the last Accept back with the links it moved, and Redo makes both again)
    const a = deckOf(titles, {}, true), pane = paneOn(a);
    pane.start(a, theirs(), 'Reviewer.pptx');
    acceptOn('Changed slide: Results');
    acceptOn('Changed slide: Alpha');
    const linkTo = () => { const d = a.docOf(2); return [...d.captions.values()].flatMap((c) => c.runs.map((r) => r.link)).concat([...d.shapes.values()].map((s) => s.link)).find((l) => !!l); };
    const now = linkTo();
    expect(now).toBe(`#slide=${a.slides[3].id}`);
    a.undo();
    expect(titleOf(a, 3)).toBe('Beta');
    expect(linkTo()).toBe(`#slide=${a.slides[0].id}`);
    a.redo();
    expect(titleOf(a, 3)).toBe('Alpha');
    expect(linkTo()).toBe(now);
    pane.close();
  });

  it('on a References slide that lists them all, takes out the references the other version took out', () => {
    // Clayden, Greeves and Warren, Organic Chemistry, 2nd ed., OUP 2012; Fulmer et al., Organometallics 2010, 29, 2176
    const book = { id: 'r-aaaaaa', type: 'book', authors: ['Clayden, Jonathan'], title: 'Organic Chemistry', journal: '', year: '2012', volume: '', issue: '', pages: '', doi: '', url: '', publisher: 'Oxford University Press', note: '' } as Reference;
    const paper = { ...book, id: 'r-bbbbbb', type: 'article', authors: ['Fulmer, Gregory R.'], title: 'NMR Chemical Shifts of Trace Impurities', journal: 'Organometallics', year: '2010', volume: '29', doi: '10.1021/om100106e', publisher: '' } as Reference;
    const make = (refs: Reference[], attach = false, cited: string[] = []) => {
      const d = deckOf(['Intro'], {}, attach);
      d.setRefs({ list: refs });
      if (cited.length) d.setSlideRefs([0], cited);
      d.insertRefsSlide(1, { which: 'all' });
      return d;
    };
    const accept = (a: Deck, b: Deck) => { const pane = paneOn(a); pane.start(a, b, 'Reviewer.pptx'); acceptOn('Changed slide: References'); pane.close(); };
    const a = make([book, paper], true);
    accept(a, make([paper]));
    expect(a.references.map((r) => r.id)).toEqual(['r-bbbbbb']);
    a.undo();
    expect(a.references.map((r) => r.id)).toEqual(['r-aaaaaa', 'r-bbbbbb']);
    // (one another slide here still cites stays, in its place)
    const c = make([book, paper], true, ['r-aaaaaa']);
    accept(c, make([paper]));
    expect(c.references.map((r) => r.id)).toEqual(['r-aaaaaa', 'r-bbbbbb']);
  });

  it('on such a References slide, keeps a reference with no title or DOI that both versions have', () => {
    const ref = (id: string, title: string, more = {}) => ({ id, type: 'article', authors: ['Researcher, A.'], title, journal: 'Org. Synth.', year: '2020', volume: '', issue: '', pages: '1', doi: '', url: '', publisher: '', note: '', ...more }) as Reference;
    const make = (refs: Reference[], attach = false) => { const d = deckOf(['Intro'], {}, attach); d.setRefs({ list: refs }); d.insertRefsSlide(1, { which: 'all' }); return d; };
    const one = ref('r-aaaaaa', 'First'), bare = ref('r-bbbbbb', ''), added = ref('r-cccccc', 'Third');
    const a = make([one, bare], true), pane = paneOn(a);
    pane.start(a, make([one, bare, added]), 'Reviewer.pptx');
    acceptOn('Changed slide: References');
    expect(a.references.map((r) => r.id)).toEqual(['r-aaaaaa', 'r-bbbbbb', 'r-cccccc']);
    pane.close();
  });

  it('on such a References slide, keeps a reference added here since and one another such slide here lists', () => {
    const ref = (id: string, title: string) => ({ id, type: 'article', authors: ['Researcher, A.'], title, journal: '', year: '2020', volume: '', issue: '', pages: '', doi: '', url: '', publisher: '', note: '' }) as Reference;
    const one = ref('r-aaaaaa', 'First'), two = ref('r-bbbbbb', 'Second'), late = ref('r-cccccc', 'Added since');
    const make = (refs: Reference[], attach = false, slides = 1) => {
      const d = deckOf(['Intro'], {}, attach);
      d.setRefs({ list: refs });
      for (let i = 0; i < slides; i++) d.insertRefsSlide(1 + i, { which: 'all' }, `References ${i + 1}`);
      return d;
    };
    // (new references go in at the end of the list: one after the last both have may have been added here since)
    const a = make([one, two, late], true);
    let pane = paneOn(a);
    pane.start(a, make([two]), 'Reviewer.pptx');
    acceptOn('Changed slide: References 1');
    expect(a.references.map((r) => r.id)).toEqual(['r-bbbbbb', 'r-cccccc']);
    pane.close();
    // (a second slide here lists the first too, until it is accepted as well)
    const b = make([one, two], true, 2);
    pane = paneOn(b);
    pane.start(b, make([two], false, 2), 'Reviewer.pptx');
    acceptOn('Changed slide: References 1');
    expect(b.references.map((r) => r.id)).toEqual(['r-aaaaaa', 'r-bbbbbb']);
    acceptOn('Changed slide: References 2');
    expect(b.references.map((r) => r.id)).toEqual(['r-bbbbbb']);
    pane.close();
  });
});

describe('Animate Reaction', () => {
  const line = (d: Doc, x1: number, y1: number, x2: number, y2: number) => d.addShape({ kind: 'line', x1, y1, x2, y2 } as never);

  it('takes no plus sign drawn as two crossing lines for an equivalency sign', () => {
    const d = new Doc();
    d.edit('plus', () => { line(d, 95, 100, 105, 100); line(d, 100, 95, 100, 105); });
    expect(equivSigns(d)).toEqual([]);
    // (three short bars above each other are one, whichever way each was drawn)
    d.edit('sign', () => { line(d, 195, 96, 205, 96); line(d, 205, 100, 195, 100); line(d, 195, 104, 205, 104); });
    expect(equivSigns(d)).toEqual([{ x: 200, y: 100 }]);
  });

  it('numbers each atom once in a mapping file when two atoms came with the same number', () => {
    const d = new Doc();
    const ids = d.edit('a', () => [d.addAtom(0, 0, 6).id, d.addAtom(20, 0, 6).id, d.addAtom(40, 0, 8).id]);
    d.source = { text: '<CDXML><n AtomID="5"/><n AtomID="5"/><n AtomID="7"/></CDXML>', ord: new Map(ids.map((id, i) => [`a${id}`, i])) } as never;
    const got = atomNumbers(d);
    expect(got.get(ids[0])).toBe('5');
    expect(got.get(ids[2])).toBe('7');
    expect(new Set(got.values()).size).toBe(3);
  });
});

describe('MO diagrams', () => {
  it('Fill Ground State gives an atom\'s electrons to one of two levels made from the same orbital', () => {
    // argon's valence shell is 3s2 3p6 and fluorine's 2s2 2p5: 15 electrons in ArF, six of them argon's 3p (Housecroft
    // and Sharpe, Inorganic Chemistry, 5th ed., Pearson 2018, table 1.3)
    const spec = fromAtoms('Ar', 'F')!;
    const p = spec.levels.find((l) => l.column === 'middle' && l.fromSide === 'left' && l.from === '3p')!;
    // (a second level said to be from argon's 3p, added by hand below it)
    const added: MoSpec = { ...spec, levels: [...spec.levels, { ...p, label: 'x', e: p.e - 0.2, electrons: 0 }] };
    const got = fillElectrons(added, 15).levels.filter((l) => l.column === 'middle');
    expect(got.find((l) => l.label === 'x')!.electrons).toBe(0);
    expect(got.filter((l) => l.fromSide === 'left' && l.from === '3p' && l.label !== 'x')[0].electrons).toBe(6);
  });
});

describe('Energy diagrams', () => {
  it('keep a drawn structure\'s colors and line widths changed by hand through a redraw', () => {
    const t = new Doc();
    t.edit('d', () => { const a = t.addAtom(0, 0, 6), b = t.addAtom(26, 0, 8); t.addBond(a.id, b.id, 1); });
    const data: EnergyData = { ...ENERGY_DEFAULTS, quantity: 'ΔG', unit: 'kcal/mol', w: 240, h: 160, paths: [{ name: '', color: '#000000', points: [{ label: 'SM', g: 0, drawn: t.contents() }, { label: 'P', g: -5 }] }] };
    const doc = new Doc(), m = plainMeasure(doc);
    const frame = doc.edit('e', () => putEnergy(doc, m, data, { x: 100, y: 100 }));
    doc.edit('look', () => {
      doc.updateAtom([...doc.atoms.values()].find((a) => a.z === 8)!.id, { color: '#ff0000' });
      doc.updateBond([...doc.bonds.values()][0].id, { color: '#0000ff', s: 2 });
    });
    for (let i = 0; i < 2; i++) {
      doc.edit('re', () => putEnergy(doc, m, doc.shapes.get(frame)!.energy!, { x: 100, y: 100 }, frame));
      expect([...doc.atoms.values()].map((a) => a.color), `redraw ${i + 1}`).toEqual([undefined, '#ff0000']);
      expect([...doc.bonds.values()].map((b) => [b.color, b.s]), `redraw ${i + 1}`).toEqual([['#0000ff', 2]]);
    }
  });

  it('keep a double bond\'s color and the side of its second line when it was drawn again from its other end', () => {
    // formaldehyde, its oxygen to the right
    const t = new Doc();
    t.edit('d', () => { const a = t.addAtom(0, 0, 6), b = t.addAtom(26, 0, 8); t.addBond(a.id, b.id, 2); });
    const data: EnergyData = { ...ENERGY_DEFAULTS, quantity: 'ΔG', unit: 'kcal/mol', w: 240, h: 160, paths: [{ name: '', color: '#000000', points: [{ label: 'SM', g: 0, drawn: t.contents() }, { label: 'P', g: -5 }] }] };
    const doc = new Doc(), m = plainMeasure(doc);
    const frame = doc.edit('e', () => putEnergy(doc, m, data, { x: 100, y: 100 }));
    doc.edit('again', () => { const b = [...doc.bonds.values()][0]; doc.removeBond(b.id); doc.addBond(b.a2, b.a1, 2, 'solid', { color: '#0000ff', dpos: 'left' }); });
    doc.edit('re', () => putEnergy(doc, m, doc.shapes.get(frame)!.energy!, { x: 100, y: 100 }, frame));
    const [b] = [...doc.bonds.values()];
    expect(doc.bonds.size).toBe(1);
    expect(b.color).toBe('#0000ff');
    // (left from the oxygen is right from the carbon)
    expect(b.dpos).toBe(doc.atoms.get(b.a1)!.z === 8 ? 'left' : 'right');
  });
});

describe('Pasting', () => {
  it('sizes an equation\'s letters with its box when the drawing is resized to fit', () => {
    const src = new Doc();
    const id = src.edit('d', () => {
      const a = src.addAtom(0, 0, 6), b = src.addAtom(20, 0, 6);
      src.addBond(a.id, b.id, 1);
      return src.addShape({ kind: 'picture', x1: 0, y1: 40, x2: 100, y2: 60, src: '', math: { tex: 'E = mc^2', size: 18 } } as never).id;
    });
    fitPasted(src, { ...src.style }, 40);
    const s = src.shapes.get(id)!;
    expect(s.x2 - s.x1).toBeCloseTo(200);
    expect(s.math!.size).toBeCloseTo(36);
  });
});

describe('Slide Size', () => {
  it('sizes an equation\'s letters with its box when the slides are scaled to fit', () => {
    const d = deckOf(['Intro'], {}, true);
    const id = d.docOf(0).edit('e', () => d.docOf(0).addShape({ kind: 'picture', x1: 100, y1: 100, x2: 200, y2: 120, src: '', math: { tex: 'E = mc^2', size: 18 } } as never)).id;
    d.setSize({ w: d.size.w / 2, h: d.size.h / 2 } as never, 'fit' as never);
    const s = d.docOf(0).shapes.get(id)!;
    expect(s.x2 - s.x1).toBeCloseTo(50);
    expect(s.math!.size).toBeCloseTo(9);
  });
});

describe('Animation marks on the slide', () => {
  const noSel = () => ({ atoms: new Set<number>(), bonds: new Set<number>(), captions: new Set<number>(), arrows: new Set<number>(), shapes: new Set<number>() });
  const draw = (doc: Doc, anims: Anim[]) => {
    const moves: { x: number; y: number }[] = [], tags: { x: number; y: number; w: number; h: number }[] = [];
    const ctx = new Proxy({}, {
      get: (_t, k) => (k === 'measureText' ? () => ({ width: 10 }) : k === 'moveTo' ? (x: number, y: number) => moves.push({ x, y }) : k === 'rect' ? (x: number, y: number, w: number, h: number) => tags.push({ x, y, w, h }) : noop),
      set: () => true,
    }) as unknown as CanvasRenderingContext2D;
    const fake = { showsMarkers: true, anims: () => anims, current: () => [], hooks: { doc: () => doc, deck: () => null, selection: noSel } };
    (AnimationUI.prototype as unknown as { drawMarkers(c: CanvasRenderingContext2D, s: number): void }).drawMarkers.call(fake, ctx, 1);
    return { moves, tags };
  };

  it('stand at each paragraph of a text box played by paragraph', () => {
    const doc = new Doc();
    const c = doc.edit('t', () => doc.addCaption({ x: 100, y: 100, runs: [{ text: 'First\nSecond\nThird' }], justify: 'left' }));
    const { moves, tags } = withMeasure((t, z) => arialWidth(t, z), () => draw(doc, [0, 2].map((para) => ({ ...newAnim({ kind: 'caption', id: c.id, para }, 'path'), path: 'M 0 0 L 0.1 0 E' }))));
    expect(moves.length).toBe(2);
    // (the third paragraph is two lines under the first)
    expect(moves[1].y - moves[0].y).toBeGreaterThan(15);
    expect(tags.length).toBe(2);
    expect(tags[1].y - tags[0].y).toBeCloseTo(moves[1].y - moves[0].y, 3);
  });

  it('count a paragraph with a line break in it as one click, as the show plays it', () => {
    const doc = new Doc();
    // (a line break: the paragraph it is in goes on, as a PowerPoint file has it)
    const c = doc.edit('t', () => doc.addCaption({ x: 100, y: 100, runs: [{ text: 'First\nstill first\nSecond' }], paras: [{}, { soft: true }, {}], justify: 'left' }));
    expect(captionGroups(doc, c.id)).toEqual([[0, 1], [2]]);
    const said: string[] = [];
    const ctx = new Proxy({}, { get: (_t, k) => (k === 'measureText' ? () => ({ width: 10 }) : k === 'fillText' ? (x: string) => said.push(x) : noop), set: () => true }) as unknown as CanvasRenderingContext2D;
    const anims: Anim[] = [{ ...newAnim({ kind: 'caption', id: c.id }, 'fade'), byPara: true }];
    const fake = { showsMarkers: true, anims: () => anims, current: () => [], hooks: { doc: () => doc, deck: () => null, selection: noSel } };
    withMeasure((x, z) => arialWidth(x, z), () => (AnimationUI.prototype as unknown as { drawMarkers(c: CanvasRenderingContext2D, s: number): void }).drawMarkers.call(fake, ctx, 1));
    expect(said.join(' ')).toMatch(/2/);
    expect(said.join(' ')).not.toMatch(/3/);
  });

  it('stand at the place of an empty paragraph too, not in the slide\'s corner', () => {
    const doc = new Doc();
    const c = doc.edit('t', () => doc.addCaption({ x: 100, y: 100, runs: [{ text: 'First\n\nThird' }], justify: 'left' }));
    const [first, empty, third] = withMeasure((t, z) => arialWidth(t, z), () => paraBands(doc, c.id));
    expect(empty.x1).toBeCloseTo(first.x1, 3);
    const ends = doc.edit('u', () => doc.addCaption({ x: 100, y: 100, runs: [{ text: '\nB\n' }], justify: 'left' }));
    for (const t of withMeasure((t, z) => arialWidth(t, z), () => paraBands(doc, ends.id))) expect(t.x1).toBeGreaterThan(50);
    expect(empty.y1).toBeGreaterThanOrEqual(first.y2 - 3);
    expect(empty.y2).toBeLessThanOrEqual(third.y1 + 3);
  });

  it('stand clear of the glow of a structure\'s highlight', () => {
    const tag = (hl: object) => {
      const doc = new Doc();
      const a = doc.edit('s', () => { const x = doc.addAtom(100, 100, 6), y = doc.addAtom(130, 100, 6); doc.addBond(x.id, y.id, 1); doc.updateAtom(x.id, { highlight: '#ffee00', hl } as never); return x; });
      return draw(doc, [newAnim({ kind: 'atom', id: a.id }, 'fade')]).tags[0];
    };
    const plain = tag({}), glowing = tag({ glow: true, glowSize: 1 });
    // (a glow a bond length wide)
    expect(plain.x - glowing.x).toBeCloseTo(new Doc().style.bondLength, 3);
  });

  it('stand clear of a shape\'s glow', () => {
    const tag = (glow: object) => {
      const doc = new Doc();
      const s = doc.edit('s', () => doc.addShape({ kind: 'rect', x1: 100, y1: 100, x2: 200, y2: 150, ...glow } as never));
      return draw(doc, [newAnim({ kind: 'shape', id: s.id }, 'fade')]).tags[0];
    };
    const plain = tag({}), glowing = tag({ glow: { size: 20, color: '#ff0000' } });
    expect(plain.x - glowing.x).toBeCloseTo(20, 3);
    expect(glowing.x + glowing.w).toBeLessThanOrEqual(80);
  });
});

describe('Slide Master ▸ a size out of range', () => {
  it('shows the size kept, not the one typed, when it was refused by a hair', () => {
    document.body.replaceChildren();
    const d = Deck.blank(new Doc());
    d.attach();
    d.openMasterView();
    const el = document.createElement('div');
    document.body.append(el);
    const title = () => [...d.host.captions.values()].filter((c) => c.ph === 'title');
    const panel = new MasterPanel(el, { deck: () => d, doc: () => d.host, picked: title, finishTyping: noop, pickPicture: async () => null });
    d.go(0);
    panel.refresh();
    const size = el.querySelector<HTMLInputElement>('input[aria-label="Size"]')!;
    const type = (v: string) => { size.value = v; size.dispatchEvent(new Event('change')); return size.value; };
    expect(type('4')).toBe('4');
    // (the smallest size is 4 pt)
    expect(type('3.96')).toBe('4');
    // (one taken is shown as typed)
    expect(type('19.25')).toBe('19.25');
  });
});

describe('Notes Page view', () => {
  it('marks the window while it shows, so the floating Drawing Tools stay off its pages', () => {
    const d = deckOf(['Intro'], {}, true);
    const parent = document.createElement('div');
    document.body.append(parent);
    const pages = new NotesPageView(parent, { deck: () => d, open: noop });
    pages.show(true);
    expect(document.body.classList.contains('notes-view')).toBe(true);
    pages.show(false);
    expect(document.body.classList.contains('notes-view')).toBe(false);
    parent.remove();
  });
});

describe('What is worked out from a drawing', () => {
  it('is worked out again after a change given up and another made, though the change counter comes round to the same number', () => {
    const doc = new Doc();
    const cache = new StepCache();
    const atom = (y: number) => doc.addAtom(0, y, 8);
    const before = doc.version;
    doc.edit('one', () => atom(0));
    const at = doc.version;
    const one = cache.get(doc, () => plainMeasure(doc)).items.length;
    doc.undo();
    doc.restoreVersion(before);
    doc.edit('two', () => { atom(0); });
    doc.edit('more', () => { atom(100); });
    doc.version = at;
    expect(cache.get(doc, () => plainMeasure(doc)).items.length).toBe(one + 1);
  });

  it('(how far back each atom of a turned structure lies) is too', () => {
    const doc = new Doc();
    const [a, b] = doc.edit('d', () => { const x = doc.addAtom(0, 0, 6), y = doc.addAtom(20, 0, 6); doc.addBond(x.id, y.id, 1); doc.updateAtom(x.id, { depth: 0 }); doc.updateAtom(y.id, { depth: 20 }); return [x.id, y.id]; });
    const before = doc.version;
    depthFractions(doc);
    // (a change given up, as writing a file with pages added before the first makes one, and then another that brings the counter to the same number)
    doc.begin('Save');
    doc.updateAtom(a, { depth: 40 });
    const at = doc.version;
    expect(depthFractions(doc).get(a)).toBe(0);
    doc.abandon();
    doc.restoreVersion(before);
    doc.edit('turn', () => doc.updateAtom(b, { depth: 40 }));
    doc.version = at;
    expect(depthFractions(doc).get(a)).toBe(1);
  });
});
