// @vitest-environment jsdom
//
// Review > Compare on slides, low batch: hydrogens drawn as marks, comments and keyframes as a file
// keeps them, notes formatting, references and links.

import { describe, expect, it } from 'vitest';
import { Doc, type Bond } from '../src/model';
import type { Reference } from '../src/document/references';
import { slideDifferences, type SlideView } from '../src/deck/compare';
import { Deck } from '../src/deck/deck';
import { SlideComparePane, viewsOf } from '../src/ui/slide-compare';
import { otherVersionOfDeck } from '../src/deck/other-version';
import { readLegacyComments, readCommentAuthors, writeSlideComments } from '../src/io/pptx-comments';
import { canvasTag, readCanvasTag, type CanvasData } from '../src/deck/canvas';
import type { PinnedComment } from '../src/document/comments';

const drawn = (draw: (d: Doc) => void): SlideView => {
  const d = new Doc();
  d.edit('draw', () => draw(d));
  return { layout: 'blank', contents: d.contents(), notes: '' };
};
const withExtra = (extra: SlideView['extra'], notes = 'Say hello'): SlideView => ({ layout: 'blank', contents: new Doc().contents(), notes, extra });
type Mark = 'dot' | 'dash' | undefined;
const TURNED = { dot: 'dash', dash: 'dot' } as const;

describe('Compare: hydrogens drawn as dots and dashes no hand is worked out from', () => {
  /** Propane bent at its middle carbon, which has this mark. */
  const propane = (h: Mark) => drawn((d) => {
    const c = d.addAtom(300, 300, 6, h ? { hDot: h } as never : {});
    d.addBond(c.id, d.addAtom(274, 285, 6).id, 1);
    d.addBond(c.id, d.addAtom(326, 285, 6).id, 1);
  });

  it('a mark put on a carbon with two bonds is a change', () => {
    expect(slideDifferences(propane(undefined), propane('dot'))).toContain('Structure changed');
    expect(slideDifferences(propane('dot'), propane('dot'))).toEqual([]);
    // (CH2 has two hydrogens, one each way: a dot for one or a dash for the other is the same molecule, seen from behind)
    expect(slideDifferences(propane('dot'), propane('dash'))).toEqual([]);
  });

  // A carbon with two single bonds and a hydrogen bond to it has two hydrogens (four bonds to carbon: IUPAC Gold Book,
  // "tetravalent carbon"), so it is no stereocenter and a dot or a dash on it is one molecule (Clayden, Greeves and
  // Warren, Organic Chemistry, 2nd ed., OUP 2012, ch. 14).
  it('a mark on a carbon whose third bond is a hydrogen or dative bond makes no stereocenter', () => {
    for (const display of ['hydrogen', 'dative'] as Bond['display'][]) {
      const centre = (h: Mark) => drawn((d) => {
        const c = d.addAtom(300, 300, 6, h ? { hDot: h } as never : {});
        d.addBond(c.id, d.addAtom(274, 285, 6).id, 1);
        d.addBond(c.id, d.addAtom(326, 285, 9).id, 1);
        d.addBond(d.addAtom(300, 330, 8).id, c.id, 1, display);
      });
      expect(slideDifferences(centre('dot'), centre('dash')), display).toEqual([]);
      expect(slideDifferences(centre('dot'), centre(undefined)), display).toContain('Structure changed');
    }
  });

  // 1,4-Disubstituted cyclohexanes are cis or trans, each achiral, so the same turned over (Clayden, Greeves and Warren,
  // Organic Chemistry, 2nd ed., OUP 2012, ch. 14 and 16).
  it('cis and trans in a very large symmetric ring compound differ, and each is the same turned over', () => {
    /** Cyclohexane with a chain of 200 carbons on carbons 1 and 4, whose hydrogens are marks. */
    const ring = (h1: Mark, h4: Mark, over = false) => drawn((d) => {
      const at = (x: number, y: number) => ({ x: 9000 + (over ? -x : x), y: 300 + y });
      const mark = (h: Mark) => (h ? { hDot: over ? TURNED[h] : h } as never : {});
      const ids = [0, 60, 120, 180, 240, 300].map((deg, i) => {
        const p = at(30 * Math.cos((deg * Math.PI) / 180), 30 * Math.sin((deg * Math.PI) / 180));
        return d.addAtom(p.x, p.y, 6, i === 0 ? mark(h1) : i === 3 ? mark(h4) : {}).id;
      });
      ids.forEach((id, i) => d.addBond(id, ids[(i + 1) % 6], 1));
      for (const [start, way] of [[ids[0], 1], [ids[3], -1]]) {
        let prev = start;
        for (let k = 1; k <= 200; k++) { const p = at(way * (30 + 30 * k), 0), a = d.addAtom(p.x, p.y, 6); d.addBond(prev, a.id, 1); prev = a.id; }
      }
    });
    expect(slideDifferences(ring('dot', 'dot'), ring('dot', 'dash'))).toContain('Structure changed');
    expect(slideDifferences(ring('dot', 'dot'), ring('dash', 'dash'))).toEqual([]);
    expect(slideDifferences(ring('dot', 'dash'), ring('dot', 'dash', true))).not.toContain('Structure changed');
  });
});

describe('Compare: what a saved file rounds or numbers its own way', () => {
  const note = { x: 10.1, y: 20.3, author: 'Researcher', text: 'Check this yield', date: '2026-01-01T09:00:00.000Z' };

  it('a comment moved by hand reads the same from the saved PowerPoint file', () => {
    const mine: PinnedComment[] = [{ id: 1, ...note }];
    const { authors, slides } = writeSlideComments([mine]);
    const xml = (s: string) => new DOMParser().parseFromString(s, 'application/xml');
    const read = readLegacyComments(xml(slides[0]!), readCommentAuthors(xml(authors!)));
    // (kept in eighths of a point: 10.1 comes back as 10.125)
    expect(read[0].x).toBe(10.125);
    expect(slideDifferences(withExtra({ comments: mine }), withExtra({ comments: read }))).toEqual([]);
    expect(slideDifferences(withExtra({ comments: mine }), withExtra({ comments: [{ ...read[0], x: 11 }] }))).toEqual(['Comments changed']);
  });

  it('canvas keyframes read the same from the saved PowerPoint file', () => {
    const mine: CanvasData = { keys: [{ id: 1, x: 100 / 3, y: 200 / 7, zoom: 1 / 3 }] };
    const read = readCanvasTag(canvasTag(mine))!;
    expect(read.keys[0].x).not.toBe(mine.keys[0].x);
    expect(slideDifferences(withExtra({ canvas: mine }), withExtra({ canvas: read }))).toEqual([]);
    expect(slideDifferences(withExtra({ canvas: mine }), withExtra({ canvas: { keys: [{ ...mine.keys[0], x: 40 }] } }))).toEqual(['Canvas keyframes changed']);
  });

  it('a comment whose replies are numbered otherwise in the other version is no change', () => {
    const reply = { author: 'Researcher', text: 'Done', date: '2026-01-02T09:00:00.000Z' };
    const c = (id: number, text = 'Done') => [{ id: 1, ...note, replies: [{ ...reply, text, id }] } as unknown as PinnedComment];
    expect(slideDifferences(withExtra({ comments: c(1) }), withExtra({ comments: c(5) }))).toEqual([]);
    expect(slideDifferences(withExtra({ comments: c(1) }), withExtra({ comments: c(1, 'Not yet') }))).toEqual(['Comments changed']);
  });
});

/** A deck of Title and Content slides with these titles; `links`: from each title, the title of the slide its text links to. */
const deckOf = (titles: string[], links: Record<string, string> = {}, attach = false): Deck => {
  const d = Deck.blank(new Doc());
  if (attach) d.attach();
  for (let i = 1; i < titles.length; i++) d.addSlide('title-content');
  d.editSlides('Fill', titles.map((_, i) => i), (doc, i) => {
    for (const c of [...doc.captions.values()]) if (c.ph === 'title') doc.updateCaption(c.id, { runs: [{ text: titles[i] }] });
    const to = links[titles[i]];
    if (to) doc.addCaption({ x: 100, y: 400, runs: [{ text: 'See also', link: `#slide=${d.slides[titles.indexOf(to)].id}` }], justify: 'left' });
  });
  return d;
};
const titleOf = (d: Deck, i: number) => d.docOf(i).contents().captions.find((c) => c.ph === 'title')!.runs.map((r) => r.text).join('');
/** Where each slide's link goes, by title. */
const linksOf = (d: Deck) => Object.fromEntries(d.slides.flatMap((_, i) => {
  const link = d.docOf(i).contents().captions.flatMap((c) => c.runs).find((r) => r.link)?.link;
  if (!link) return [];
  const k = d.slides.findIndex((x) => `#slide=${x.id}` === link);
  return [[titleOf(d, i), k < 0 ? `missing ${link}` : titleOf(d, k)]];
}));
/** Compare `a` with `b`, then press Accept on the first change listed whose heading starts so, for each in turn. */
const accept = (a: Deck, b: Deck, ...heads: string[]) => {
  const pane = new SlideComparePane({ deck: () => a, flash: () => {}, changed: () => {} });
  try {
    pane.start(a, b, 'Reviewer.pptx');
    for (const head of heads) {
      const row = [...document.querySelectorAll('.sc-pane:not([hidden]) .sc-item')].find((r) => r.querySelector('.sc-act') && r.querySelector('.sc-head')!.textContent!.startsWith(head))!;
      ([...row.querySelectorAll('.sc-act button')].find((x) => x.textContent === 'Accept') as HTMLButtonElement).click();
    }
  } finally { pane.close(); }
};

describe('Compare: links in an accepted slide of another open presentation', () => {
  it('go to the matching slide here when the two number their slides differently', () => {
    const a = deckOf(['Intro', 'Methods', 'Results'], {}, true);
    // (the other one has had a slide deleted, so its Methods is number 3, which here is Results)
    const b = deckOf(['Intro', 'Draft', 'Methods', 'Results'], { Results: 'Methods' });
    b.remove([1]);
    accept(a, otherVersionOfDeck(b), 'Changed slide');
    expect(linksOf(a)).toEqual({ Results: 'Methods' });
  });

  it('are let go when they name a slide this presentation does not have, not left on another slide', () => {
    const a = deckOf(['Intro', 'Methods', 'Results'], {}, true);
    // (Scope is number 2 there; here number 2 is Methods)
    const b = deckOf(['Intro', 'Scope', 'Methods', 'Results'], { Results: 'Scope' });
    accept(a, otherVersionOfDeck(b), 'Changed slide');
    expect(linksOf(a)).toEqual({});
  });

  it('stay on a slide only moved in the other version', () => {
    const a = deckOf(['Intro', 'Methods', 'Results', 'Thanks'], {}, true);
    const b = deckOf(['Intro', 'Methods', 'Results', 'Thanks'], { Thanks: 'Results' });
    b.move([2], 1);
    accept(a, otherVersionOfDeck(b), 'Changed slide');
    expect(linksOf(a).Thanks).toBe('Results');
  });
});

describe('Compare: notes formatting that only PowerPoint\'s own copy of the notes has', () => {
  const A = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';
  const deck = (rPr: string | null, split = false) => {
    const d = deckOf(['Intro']);
    d.slides[0].notes = 'Say hello';
    const run = (t: string) => `<a:r>${rPr}<a:t>${t}</a:t></a:r>`;
    if (rPr !== null) d.slides[0].notesKept = { text: 'Say hello', rels: [], look: '', xml: `<p:txBody ${A}><a:bodyPr/><a:p>${split ? run('Say ') + run('hello') : run('Say hello')}</a:p></p:txBody>` };
    return viewsOf(d)[0];
  };
  const red = '<a:rPr lang="en-US" dirty="0"><a:solidFill><a:srgbClr val="FF0000"/></a:solidFill></a:rPr>';

  it('a color taken off or changed is listed', () => {
    expect(slideDifferences(deck(red), deck(null))).toEqual(['Speaker notes formatting changed']);
    expect(slideDifferences(deck(red), deck(red.replace('FF0000', '0000FF')))).toEqual(['Speaker notes formatting changed']);
    // (the same color with other language marks, or its words in two pieces; or no formatting at all)
    expect(slideDifferences(deck(red), deck(red.replace(' dirty="0"', ' err="1"'), true))).toEqual([]);
    expect(slideDifferences(deck('<a:rPr lang="en-US"/>'), deck(null))).toEqual([]);
  });
});

// Clayden, Greeves and Warren, Organic Chemistry, 2nd ed., OUP 2012
const clayden: Omit<Reference, 'id'> = { type: 'book', authors: ['Clayden, Jonathan'], title: 'Organic Chemistry', journal: '', year: '2012', volume: '', issue: '', pages: '', doi: '', url: '', publisher: 'Oxford University Press', note: '' };
// Fulmer, G. R. et al., Organometallics 2010, 29, 2176-2179 (doi 10.1021/om100106e)
const fulmer: Omit<Reference, 'id'> = { type: 'article', authors: ['Fulmer, Gregory R.'], title: 'NMR Chemical Shifts of Trace Impurities', journal: 'Organometallics', year: '2010', volume: '29', issue: '9', pages: '2176–2179', doi: '10.1021/om100106e', url: '', publisher: '', note: '' };

describe('Compare: references', () => {
  it('a slide naming a reference its list no longer has, which shows nothing, is no change', () => {
    const cite = (ids: string[]) => { const d = deckOf(['Intro']); d.setRefs({ list: [{ ...clayden, id: 'r-aaaaaa' }] }); d.slides[0].refs = ids; return viewsOf(d)[0]; };
    expect(slideDifferences(cite(['r-aaaaaa', 'r-gone11']), cite(['r-aaaaaa', 'r-gone22']))).toEqual([]);
    expect(slideDifferences(cite(['r-aaaaaa']), cite(['r-gone22']))).toEqual(['References changed']);
  });

  const listing = (refs: Reference[], attach = false, shown: string[] = []) => {
    const d = deckOf(['Intro'], {}, attach);
    d.setRefs({ list: refs });
    if (shown.length) d.setSlideRefs([0], shown);
    d.insertRefsSlide(1, { which: 'all' });
    return d;
  };

  it('accepting a References slide takes out a reference the other version deleted', () => {
    const a = listing([{ ...clayden, id: 'r-aaaaaa' }, { ...fulmer, id: 'r-bbbbbb' }], true);
    const b = listing([{ ...clayden, id: 'r-cccccc' }]);
    accept(a, b, 'Changed slide');
    expect(a.references.map((r) => r.id)).toEqual(['r-aaaaaa']);
    expect(slideDifferences(viewsOf(a)[1], viewsOf(b)[1])).toEqual([]);
    a.undo();
    expect(a.references.map((r) => r.id)).toEqual(['r-aaaaaa', 'r-bbbbbb']);
    // (the last one too; and one another slide here still shows stays)
    const c = listing([{ ...clayden, id: 'r-aaaaaa' }, { ...fulmer, id: 'r-bbbbbb' }], true, ['r-bbbbbb']);
    accept(c, listing([]), 'Changed slide: References');
    expect(c.references.map((r) => r.id)).toEqual(['r-bbbbbb']);
  });

  it('two references of the other version that are one here correct it by the one with its own id', () => {
    const a = deckOf(['Intro'], {}, true), b = deckOf(['Intro']);
    a.setRefs({ list: [{ ...fulmer, id: 'r-aaaaaa', year: '2001' }] });
    a.setSlideRefs([0], ['r-aaaaaa']);
    // (the same DOI twice: the slide's own reference corrected, and a second copy with a wrong volume)
    b.setRefs({ list: [{ ...fulmer, id: 'r-aaaaaa' }, { ...fulmer, id: 'r-bbbbbb', volume: '92' }] });
    b.setSlideRefs([0], ['r-aaaaaa', 'r-bbbbbb']);
    accept(a, b, 'Changed slide');
    expect(a.references.map((r) => [r.id, r.year, r.volume])).toEqual([['r-aaaaaa', '2010', '29']]);
  });
});
