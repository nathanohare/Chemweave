// @vitest-environment jsdom
//
// Slides, low batch: Compare on hydrogens drawn as marks and on references, a text typed over in an energy
// diagram's structure, and the text of slide shapes on a paste.

import { beforeAll, describe, expect, it } from 'vitest';
import { Doc, type Bond, type Contents } from '../src/model';
import type { Reference } from '../src/document/references';
import { slideDifferences, type SlideView } from '../src/deck/compare';
import { Deck } from '../src/deck/deck';
import { mergeReferences } from '../src/deck/slide-refs';
import { SlideComparePane } from '../src/ui/slide-compare';
import { ENERGY_DEFAULTS, putEnergy, type EnergyData } from '../src/design/energy';
import { plainMeasure } from '../src/chem/reaction';
import { fitPasted } from '../src/io/fit-drawing';
import { drawingSvg, extractDrawing, nativeDrawing, nativeDrawingText } from '../src/io/clipboard';
import { ACS_1996 } from '../src/style';

beforeAll(() => {
  window.requestAnimationFrame = () => 0;
  HTMLCanvasElement.prototype.getContext = (() => new Proxy<Record<string, unknown>>({}, { get: (t, k: string) => (k in t ? t[k] : () => ({ width: 0 })), set: (t, k: string, v) => { t[k] = v; return true; } })) as never;
});

const drawn = (draw: (d: Doc) => void): SlideView => {
  const d = new Doc();
  d.edit('draw', () => draw(d));
  return { layout: 'blank', contents: d.contents(), notes: '' };
};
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

  it('a mark turned over on one of two such carbons is no change: each has a hydrogen up and one down either way', () => {
    const butane = (h1: Mark, h2: Mark) => drawn((d) => {
      const ids = [h1, h2].map((h, i) => d.addAtom(300 + 26 * i, 300 + 15 * i, 6, h ? { hDot: h } as never : {}).id);
      d.addBond(ids[0], ids[1], 1);
      d.addBond(ids[0], d.addAtom(274, 315, 6).id, 1);
      d.addBond(ids[1], d.addAtom(352, 300, 6).id, 1);
    });
    expect(slideDifferences(butane('dot', 'dot'), butane('dot', 'dash'))).toEqual([]);
    expect(slideDifferences(butane('dot', 'dot'), butane('dot', undefined))).toContain('Structure changed');
  });

  // A phosphorus with P=O, a hydrogen and two other groups is a stereocenter (IUPAC, Nomenclature of Organic Chemistry 2013, chapter P-9)
  it('a mark turned over on a phosphorus with P=O is still a change', () => {
    const oxide = (h: Mark) => drawn((d) => {
      const p = d.addAtom(300, 300, 15, { hDot: h } as never);
      d.addBond(p.id, d.addAtom(274, 285, 6).id, 1);
      d.addBond(p.id, d.addAtom(326, 285, 9).id, 1);
      d.addBond(p.id, d.addAtom(300, 330, 8).id, 2);
    });
    expect(slideDifferences(oxide('dot'), oxide('dash'))).toContain('Structure changed');
  });

  // A phosphine-borane R₂PH·BH₃ with two different R groups has four different groups on phosphorus: a stereocenter
  // (IUPAC, Nomenclature of Organic Chemistry 2013, chapter P-9)
  it('a mark turned over on a phosphorus with a dative bond to boron is still a change', () => {
    const borane = (h: Mark) => drawn((d) => {
      const p = d.addAtom(300, 300, 15, { hDot: h } as never);
      d.addBond(p.id, d.addAtom(274, 285, 6).id, 1);
      const c = d.addAtom(326, 285, 6);
      d.addBond(p.id, c.id, 1);
      d.addBond(c.id, d.addAtom(352, 300, 6).id, 1);
      d.addBond(p.id, d.addAtom(300, 330, 5).id, 1, 'dative');
    });
    expect(slideDifferences(borane('dot'), borane('dash'))).toContain('Structure changed');
  });

  it('marks on other carbons of a ring are a change, wherever its numbering starts', () => {
    const ring = (...at: number[]) => drawn((d) => {
      const ids = [0, 1, 2, 3, 4, 5].map((i) => d.addAtom(300 + 30 * Math.cos((i * Math.PI) / 3), 300 + 30 * Math.sin((i * Math.PI) / 3), 6, at.includes(i) ? { hDot: 'dot' } as never : {}).id);
      ids.forEach((id, i) => d.addBond(id, ids[(i + 1) % 6], 1));
    });
    expect(slideDifferences(ring(0, 1), ring(0, 3))).toContain('Structure changed');
    expect(slideDifferences(ring(0, 1), ring(0, 2))).toContain('Structure changed');
    expect(slideDifferences(ring(0, 2), ring(1, 3)).filter((x) => x === 'Structure changed')).toEqual([]);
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
// Fulmer, G. R. et al., Organometallics 2010, 29, 2176-2179 (doi 10.1021/om100106e)
const fulmer: Omit<Reference, 'id'> = { type: 'article', authors: ['Fulmer, Gregory R.'], title: 'NMR Chemical Shifts of Trace Impurities', journal: 'Organometallics', year: '2010', volume: '29', issue: '9', pages: '2176–2179', doi: '10.1021/om100106e', url: '', publisher: '', note: '' };

describe('Compare: references', () => {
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

  it('a slide accepted later with only the second copy does not undo the correction', () => {
    const a = deckOf(['Intro', 'More'], {}, true), b = deckOf(['Intro', 'More']);
    a.setRefs({ list: [{ ...fulmer, id: 'r-aaaaaa', year: '2001' }] });
    a.setSlideRefs([0, 1], ['r-aaaaaa']);
    b.setRefs({ list: [{ ...fulmer, id: 'r-aaaaaa' }, { ...fulmer, id: 'r-bbbbbb', volume: '92' }] });
    b.setSlideRefs([0], ['r-aaaaaa']);
    b.setSlideRefs([1], ['r-bbbbbb']);
    accept(a, b, 'Changed slide', 'Changed slide');
    expect(a.references.map((r) => [r.id, r.year, r.volume])).toEqual([['r-aaaaaa', '2010', '29']]);
  });

  it('two copies of a reference this presentation does not have come in as the first, once', () => {
    const { list, added } = mergeReferences([], [{ ...fulmer, id: 'r-aaaaaa' }, { ...fulmer, id: 'r-bbbbbb', volume: '92' }], true);
    expect([list.map((r) => r.volume), added.map((r) => r.volume)]).toEqual([['29'], ['29']]);
  });
});

const energy = (paths: EnergyData['paths']): EnergyData => ({ ...ENERGY_DEFAULTS, quantity: 'ΔG', unit: 'kcal/mol', w: 240, h: 160, paths });

/** Ethanol's skeleton (C-C-O) with a text under it, as drawn for a species. */
const ethanol = (): Contents => {
  const t = new Doc();
  t.edit('d', () => {
    const a = t.addAtom(0, 0, 6), b = t.addAtom(14.4, -8, 6), o = t.addAtom(28.8, 0, 8);
    t.addBond(a.id, b.id, 1); t.addBond(b.id, o.id, 1);
    t.addCaption({ x: 0, y: 24, runs: [{ text: 'alcohol' }] });
  });
  return t.contents();
};
/** An energy diagram with ethanol drawn for its first level, and what redraws it. */
const diagram = (doc = new Doc(), drawn = ethanol()) => {
  const m = plainMeasure(doc);
  const frame = doc.edit('e', () => putEnergy(doc, m, energy([{ name: '', color: '#000000', points: [{ label: 'SM', g: 0, drawn }, { label: 'P', g: -5 }] }]), { x: 100, y: 100 }));
  // (as the Energy Diagram window's OK does, where its plot now is)
  const redraw = (d = doc, id = frame) => {
    const s = d.shapes.get(id)!, mg = s.energy!.margins!;
    d.edit('re', () => putEnergy(d, plainMeasure(d), s.energy!, { x: Math.min(s.x1, s.x2) + mg.l, y: Math.min(s.y1, s.y2) + mg.t }, id));
  };
  return { doc, redraw };
};

describe('an energy diagram species changed by hand', () => {
  it('keeps the words typed over a text of the structure', () => {
    const { doc, redraw } = diagram();
    const text = () => [...doc.captions.values()].map((c) => c.runs.map((r) => r.text).join(''));
    const cap = [...doc.captions.values()].find((c) => c.runs[0].text === 'alcohol')!;
    doc.edit('type', () => doc.updateCaption(cap.id, { runs: [{ text: 'ethanol' }] }));
    for (let i = 0; i < 2; i++) redraw();
    expect(text().filter((t) => t === 'ethanol').length).toBe(1);
    expect(text()).not.toContain('alcohol');
  });

  const words = (d: Doc) => [...d.captions.values()].map((c) => c.runs.map((r) => r.text).join('')).filter((t) => /ohol|anol|EtOH|SM2/.test(t));

  it('keeps words typed over centered or right-aligned text, whose start moves', () => {
    for (const justify of ['center', 'right'] as const) {
      const c = ethanol();
      Object.assign(c.captions[0], { justify, width: 40 });
      const { doc, redraw } = diagram(new Doc(), c);
      const cap = [...doc.captions.values()].find((x) => x.runs[0].text === 'alcohol')!;
      // (as the caption editor hands it back: 27 wide now, its middle or right end where it was)
      const x = cap.x + (justify === 'center' ? 6.5 : 13);
      doc.edit('type', () => doc.updateCaption(cap.id, { x, width: 27, runs: [{ text: 'ethanol' }] }));
      for (let i = 0; i < 2; i++) redraw();
      expect(words(doc)).toEqual(['ethanol']);
      expect([...doc.captions.values()].find((q) => q.runs[0].text === 'ethanol')!.x).toBeCloseTo(x, 1);
    }
  });

  it('shows a text as changed in the Structure editor after it was typed over on the diagram', () => {
    const given = (change: (c: Contents) => void) => {
      const { doc } = diagram();
      const cap = [...doc.captions.values()].find((c) => c.runs[0].text === 'alcohol')!;
      doc.edit('type', () => doc.updateCaption(cap.id, { runs: [{ text: 'ethanol' }] }));
      const [id, s] = [...doc.shapes].find(([, x]) => x.energy)!, mg = s.energy!.margins!, p = s.energy!.paths[0];
      const drawn = structuredClone(p.points[0].drawn!);
      change(drawn);
      doc.edit('window', () => putEnergy(doc, plainMeasure(doc), { ...s.energy!, paths: [{ ...p, points: [{ ...p.points[0], drawn }, p.points[1]] }] }, { x: s.x1 + mg.l, y: s.y1 + mg.t }, id));
      return words(doc);
    };
    expect(given((c) => { c.captions[0].runs = [{ text: 'EtOH' }]; })).toEqual(['EtOH']);
    // (not changed there, put elsewhere on the editor's page: as typed on the diagram)
    expect(given((c) => { for (const o of [...c.atoms, ...c.captions]) { o.x += 50; o.y += 20; } })).toEqual(['ethanol']);
    expect(given((c) => { c.captions.push({ ...c.captions[0], id: 99, y: 40, runs: [{ text: 'SM2' }] }); }).sort()).toEqual(['SM2', 'ethanol']);
    expect(given((c) => { c.captions = []; })).toEqual([]);
  });

  it('keeps them when a pathway is added before the structure\'s own, as the Energy Diagram window gives it', () => {
    const { doc } = diagram();
    const cap = [...doc.captions.values()].find((c) => c.runs[0].text === 'alcohol')!;
    doc.edit('type', () => doc.updateCaption(cap.id, { runs: [{ text: 'ethanol' }] }));
    const [id, s] = [...doc.shapes].find(([, x]) => x.energy)!, mg = s.energy!.margins!;
    const route = { name: 'Route 2', color: '#111111', points: [{ label: 'X', g: 3 }, { label: 'Y', g: 1 }] };
    doc.edit('add', () => putEnergy(doc, plainMeasure(doc), { ...s.energy!, paths: [route, ...s.energy!.paths] }, { x: s.x1 + mg.l, y: s.y1 + mg.t }, id));
    const text = [...doc.captions.values()].map((c) => c.runs.map((r) => r.text).join(''));
    expect(text.filter((t) => t === 'ethanol').length).toBe(1);
    expect(text).not.toContain('alcohol');
  });
});

describe('text with no size of its own in a slide\'s shape, pasted', () => {
  /** A slide whose body text is 20 pt and captions 12, with a structure (bonds `L` long) and a box of words. */
  const slide = (L = ACS_1996.bondLength) => {
    const d = new Doc();
    d.style = { ...ACS_1996, captionSize: 12 };
    d.textStyles = { body: { size: 20 } };
    d.edit('Build', () => {
      d.addBond(d.addAtom(0, 0).id, d.addAtom(L, 0).id);
      d.addShape({ kind: 'geo', geo: 'rect', x1: 0, y1: 20, x2: 80, y2: 60, text: { runs: [{ text: 'Note' }] } });
    });
    return d;
  };
  const size = (d: Doc) => [...d.shapes.values()][0].text!.runs[0].size;

  it('made smaller, goes down from the body size it showed at, not the caption size', () => {
    const src = slide(), to = slide();
    const part = extractDrawing(src, null);
    fitPasted(part, to.style, ACS_1996.bondLength / 2, to.textStyles);
    expect(size(part)).toBeCloseTo(10, 6);
    // (and through the whole-drawing copy another window reads)
    const read = nativeDrawing(nativeDrawingText(extractDrawing(src, null)))!;
    fitPasted(read, to.style, ACS_1996.bondLength / 2, to.textStyles);
    expect(size(read)).toBeCloseTo(10, 6);
  });

  it('goes on following the slide\'s body size when it comes out that size', () => {
    const to = slide();
    // (from a drawing with 10 pt captions, twice as large on the slide)
    const src = slide();
    src.style = { ...src.style, captionSize: 10 };
    src.textStyles = null;
    const part = extractDrawing(src, null);
    fitPasted(part, to.style, 2 * ACS_1996.bondLength, to.textStyles);
    expect(size(part)).toBeUndefined();
  });

  it('from a drawing that is not from a slide, not resized, goes on following the slide\'s body size', () => {
    const to = slide(), src = slide();
    src.textStyles = null;
    const part = extractDrawing(src, null);
    fitPasted(part, to.style, undefined, to.textStyles);
    expect(size(part)).toBeUndefined();
  });

  it('keeps its size on the Canvas, where the caption size is another', () => {
    const src = slide(), part = extractDrawing(src, null);
    fitPasted(part, { ...src.style });
    expect(size(part)).toBeCloseTo(20, 6);
  });

  it('is as large in a picture of the selection as on the slide', () => {
    const doc = slide();
    const all = { atoms: new Set(doc.atoms.keys()), bonds: new Set(doc.bonds.keys()), captions: new Set<number>(), arrows: new Set<number>(), shapes: new Set(doc.shapes.keys()) };
    expect(drawingSvg(doc, all)).toContain('font-size="20"');
  });
});
