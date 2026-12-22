// @vitest-environment jsdom
//
// Slides: things that stayed behind, or came out wrong, when a deck changed (coordinators #1509).
// Layout items copied onto a slide, Outline View's lines, Slide Master view, Slide Size, pasted
// slides, sections, reference lines and Slide Zooms. Slides are built here; the structures are
// plain hexagons and nothing checks a chemistry value.

import { describe, it, expect, vi, afterEach } from 'vitest';
import { unzipSync } from 'fflate';
import { Doc, type Caption, type Contents, type ParaStyle, type Shape } from '../src/model';
import { Deck, STANDARD, defaultMaster, layoutDef, layoutFrames, placeholderRect, textStyles, type ArtLayer, type LayoutDef, type Master } from '../src/deck/deck';
import { applyOutline, slideOutline } from '../src/deck/outline';
import { MASTER_PAGE } from '../src/deck/master-view';
import { newAnim, pathPoints } from '../src/deck/animation';
import { layoutEntries } from '../src/deck/slide-refs';
import { otherVersionOfDeck } from '../src/deck/other-version';
import { stackItems } from '../src/editor/stacking';
import { shapeOrder } from '../src/objects';
import { ACS_1996 } from '../src/style';
import { writePptx, type PptxOptions } from '../src/io/pptx-write';
import { readPptx } from '../src/io/pptx-read';
import { Workspace, type WorkspaceHooks } from '../src/workspace';

const b64 = (b: Uint8Array) => btoa(String.fromCharCode(...b));
const HEAD = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 40, 0, 0, 0, 30];
const PNG = new Uint8Array(HEAD);
const pic = (tag: number) => `data:image/png;base64,${b64(new Uint8Array([...HEAD, tag]))}`;
const opts: PptxOptions = { async picture() { return null; }, async svgToPng() { return PNG; } };

const save = (d: Deck) => writePptx(d.asSaved(() => ({
  size: d.size, master: d.master, settings: d.settings, sections: d.sectionCounts(),
  slides: d.slides.map((s, i) => ({ id: s.id, layout: s.layout, doc: d.docOf(i), notes: s.notes, anims: s.anims, comments: s.comments, hideGraphics: s.hideGraphics, background: s.background, ownItems: s.ownItems })),
})), opts);
async function reopen(d: Deck): Promise<Deck> {
  const got = readPptx(await save(d));
  const out = new Deck(new Doc());
  out.load(got.slides.map((s) => out.makeSlide(s.layout, s.contents, s.notes, s, got.master)), got.size, got.master, got.sections, got.settings);
  return out;
}

/** A deck with one slide of a layout, attached as the app has it. */
function deck(layout = 'title-content', master?: Partial<Master>): Deck {
  const d = Deck.blank(new Doc());
  d.attach();
  if (master) d.useMaster({ ...defaultMaster(), ...master });
  d.addSlide(layout);
  d.remove([0]);
  return d;
}
const contentsOf = (fn: (d: Doc) => void): Contents => { const d = new Doc(); d.bulk(() => fn(d)); return d.contents(); };
const picture = (src: string, x1 = 0, y1 = 0, x2 = 960, y2 = 540): Omit<Shape, 'id'> => ({ kind: 'picture', x1, y1, x2, y2, src, px: { w: 40, h: 30 } });
const panel = (color: string): Omit<Shape, 'id'> => ({ kind: 'rect', x1: 0, y1: 0, x2: 960, y2: 100, filled: true, color, fillColor: color });
const withItems = (id: string, items: Contents): LayoutDef => ({ ...layoutDef(undefined, id), items });
const cap = (doc: Doc, ph: Caption['ph'], k = 0) => [...doc.captions.values()].filter((c) => c.ph === ph).sort((a, b) => a.x - b.x)[k];
/** A ring of six atoms, `r` points from its middle. */
const ring = (d: Doc, cx: number, cy: number, r: number) => {
  const at = Array.from({ length: 6 }, (_, k) => d.addAtom(cx + r * Math.cos(k * Math.PI / 3), cy + r * Math.sin(k * Math.PI / 3), 6).id);
  at.forEach((a, k) => d.addBond(a, at[(k + 1) % 6], 1));
};
const bondLength = (c: { atoms: { id: number; x: number; y: number }[]; bonds: { a1: number; a2: number }[] }) => {
  const at = new Map(c.atoms.map((a) => [a.id, a])), b = c.bonds[0], p = at.get(b.a1)!, q = at.get(b.a2)!;
  return Math.hypot(p.x - q.x, p.y - q.y);
};

afterEach(() => { vi.restoreAllMocks(); });

describe('Unlock Layout Items', () => {
  const srcs = (doc: Doc) => shapeOrder([...doc.shapes.values()]).map((s) => s.src ?? s.fillColor);

  it('puts the layout\'s pictures and panels behind the slide\'s own', async () => {
    const d = deck();
    d.useMaster({ ...d.master, items: contentsOf((t) => { t.addShape(picture(pic(1))); }), layouts: [withItems('title-content', contentsOf((t) => { t.addShape({ ...picture(pic(2)), z: 3 }); t.addShape(panel('#aa0000')); }))] });
    d.host.edit('Insert', () => { d.host.addShape(picture(pic(9), 100, 100, 300, 250)); });
    const before = srcs(d.host);
    d.setOwnItems([0], true);
    // the master's, then the layout's in their own order (the panel under its picture), then the slide's
    expect(srcs(d.host)).toEqual([pic(1), '#aa0000', pic(2), pic(9)]);
    d.undo();
    expect(srcs(d.host)).toEqual(before);
    d.redo();
    const back = await reopen(d);
    expect(srcs(back.docOf(0)).at(-1)).toBe(pic(9));
    // and Lock Layout Items still knows them
    d.setOwnItems([0], false);
    expect(srcs(d.host)).toEqual([pic(9)]);
  });

  it('keeps a new layout\'s items between the master\'s and the slide\'s own', () => {
    const d = deck();
    d.useMaster({ ...d.master, items: contentsOf((t) => { t.addShape(picture(pic(1))); }), layouts: [withItems('title-content', contentsOf((t) => { t.addShape(picture(pic(2))); })), withItems('title-only', contentsOf((t) => { t.addShape(picture(pic(3))); t.addShape(panel('#00aa00')); }))] });
    d.host.edit('Insert', () => { d.host.addShape(picture(pic(9), 100, 100, 300, 250)); });
    d.setOwnItems([0], true);
    d.setLayout('title-only');
    expect(srcs(d.host)).toEqual([pic(1), '#00aa00', pic(3), pic(9)]);
    d.undo();
    expect(srcs(d.host)).toEqual([pic(1), pic(2), pic(9)]);
  });

  it('a logo brought to the front of an unlocked slide stays there with Change Layout', () => {
    const d = deck();
    d.useMaster({ ...d.master, items: contentsOf((t) => { t.addShape(picture(pic(1))); t.addShape(picture(pic(2))); }) });
    d.host.edit('Insert', () => { d.host.addShape(picture(pic(9), 100, 100, 300, 250)); });
    d.setOwnItems([0], true);
    d.host.edit('Bring to Front', () => { const s = [...d.host.shapes.values()].find((x) => x.src === pic(2))!; d.host.updateShape(s.id, { z: 10 }); });
    d.setLayout('title-only');
    expect(srcs(d.host)).toEqual([pic(1), pic(9), pic(2)]);
  });

  it('puts items brought to the front on the master, and its text, behind the slide\'s own things', () => {
    const d = deck();
    const text = (s: string) => ({ x: 100, y: 100, runs: [{ text: s, size: 18 }], justify: 'left' }) as unknown as Omit<Caption, 'id'>;
    d.useMaster({
      ...d.master,
      items: contentsOf((t) => { t.addShape({ ...picture(pic(1)), stack: 4, z: 4 }); t.addShape({ ...picture(pic(4)), stack: 2, z: 2 }); t.addCaption(text('DRAFT')); }),
      layouts: [withItems('title-content', contentsOf((t) => { t.addShape(picture(pic(2))); })), withItems('title-only', contentsOf((t) => { t.addShape(picture(pic(3))); }))],
    });
    d.host.edit('Insert', () => { d.host.addShape(picture(pic(9), 100, 100, 300, 250)); });
    const order = (doc: Doc) => stackItems(doc).flatMap((x) => (x.kind === 'shape' ? [doc.shapes.get(x.ids[0])!.src] : x.kind === 'caption' && !doc.captions.get(x.ids[0])!.ph ? [doc.captions.get(x.ids[0])!.runs[0].text] : []));
    const before = order(d.host);
    d.setOwnItems([0], true);
    expect(order(d.host)).toEqual([pic(4), pic(1), 'DRAFT', pic(2), pic(9)]);
    // another layout's items go between the master's and the slide's own
    d.setLayout('title-only');
    const now = order(d.host).filter((x) => x !== 'DRAFT');
    expect(now).toEqual([pic(4), pic(1), pic(3), pic(9)]);
    d.undo();
    d.undo();
    expect(order(d.host)).toEqual(before);
    d.redo();
    d.setOwnItems([0], false);
    expect(order(d.host)).toEqual([pic(9)]);
  });

  it('keeps the master\'s and the layout\'s items in their order among themselves, so text on the layout shows over a panel on the master', () => {
    const text = (t: string) => ({ x: 100, y: 60, runs: [{ text: t, size: 18 }], justify: 'left' }) as unknown as Omit<Caption, 'id'>;
    const kinds = (doc: Doc) => stackItems(doc).flatMap((x) => (x.kind === 'shape' ? [doc.shapes.get(x.ids[0])!.src ?? doc.shapes.get(x.ids[0])!.fillColor] : x.kind === 'caption' && !doc.captions.get(x.ids[0])!.ph ? [doc.captions.get(x.ids[0])!.runs[0].text] : []));
    const unlocked = (master: (t: Doc) => void, layout: (t: Doc) => void) => {
      const d = deck();
      d.useMaster({ ...d.master, items: contentsOf(master), layouts: [withItems('title-content', contentsOf(layout))] });
      d.host.edit('Insert', () => { d.host.addShape(picture(pic(9), 100, 100, 300, 250)); });
      d.setOwnItems([0], true);
      return kinds(d.host);
    };
    expect(unlocked((t) => { t.addShape(panel('#aa0000')); }, (t) => { t.addCaption(text('Example Lab')); })).toEqual(['#aa0000', 'Example Lab', pic(9)]);
    expect(unlocked((t) => { t.addShape(panel('#aa0000')); t.addShape(picture(pic(1))); }, (t) => { t.addShape(panel('#00aa00')); t.addCaption(text('Example Lab')); })).toEqual(['#aa0000', pic(1), '#00aa00', 'Example Lab', pic(9)]);
    // (as a slide that follows the layout draws them: the master's things, then the layout's)
    expect(unlocked((t) => { t.addCaption(text('DRAFT')); }, (t) => { t.addShape(panel('#00aa00')); })).toEqual(['DRAFT', '#00aa00', pic(9)]);
  });
});

describe('Outline View keeps each line\'s formatting', () => {
  const body = (paras: ParaStyle[] | undefined, text: string) => {
    const d = deck();
    const c = cap(d.host, 'body');
    d.host.edit('Fill', () => d.host.updateCaption(c.id, { runs: [{ text }], paras }));
    const edit = (lines: string[], levels: number[] = []) => {
      d.editSlides('Edit Outline', [0], (doc) => { applyOutline(doc, slideOutline(doc).title, lines.map((t, i) => ({ text: t, level: levels[i] ?? 0 }))); });
      return cap(d.host, 'body').paras;
    };
    return { d, edit };
  };
  const LIST: ParaStyle[] = [{}, { list: 'bullet' }, { list: 'number', startAt: 3, spaceBefore: 6 }];

  it('when a line is added above or between the others', async () => {
    const { d, edit } = body(LIST, 'Aims\nFirst\nSecond');
    expect(edit(['Overview', 'Aims', 'First', 'Second'])).toEqual([{}, {}, { list: 'bullet' }, { list: 'number', startAt: 3, spaceBefore: 6 }]);
    const back = await reopen(d);
    expect(cap(back.docOf(0), 'body').paras!.map((p) => p.list)).toEqual([undefined, undefined, 'bullet', 'number']);
    d.undo();
    expect(cap(d.host, 'body').paras).toEqual(LIST);
    // a new line takes the look of the line before it, but not its list's start number
    expect(edit(['Aims', 'First', 'Second', 'Third'])!.at(-1)).toEqual({ list: 'number', spaceBefore: 6 });
  });

  it('when a line is deleted', () => {
    const { edit } = body(LIST, 'Aims\nFirst\nSecond');
    expect(edit(['First', 'Second'])).toEqual([{ list: 'bullet' }, { list: 'number', startAt: 3, spaceBefore: 6 }]);
  });

  it('and puts no bullets on a text box that has none', async () => {
    const { d, edit } = body(undefined, 'One\nTwo');
    expect(edit(['One', 'Two!'])).toBeUndefined();
    const back = await reopen(d);
    expect(cap(back.docOf(0), 'body').paras?.some((p) => p.list) ?? false).toBe(false);
    // nor once it is emptied and typed in again
    edit([]);
    expect(edit(['New'])).toBeUndefined();
  });

  it('a new slide\'s text still starts bulleted, as its layout says', () => {
    const d = deck();
    d.editSlides('Edit Outline', [0], (doc) => { applyOutline(doc, '', [{ text: 'A', level: 0 }, { text: 'B', level: 1 }]); });
    expect(cap(d.host, 'body').paras).toEqual([{ list: 'bullet' }, { list: 'bullet', level: 1 }]);
  });
});

describe('Slide Master view', () => {
  const goTo = (d: Deck, layout: string) => d.go(d.slides.findIndex((s) => s.layout === layout));
  const noBullets = (d: Deck) => { const c = cap(d.host, 'body'); d.host.edit('No Bullets', () => d.host.updateCaption(c.id, { paras: undefined })); };
  const bulleted = (d: Deck, layout: string) => !!cap(d.docOf(d.slides.findIndex((s) => s.layout === layout)), 'body').paras?.[0]?.list;

  it('undoing a master change leaves a layout\'s own bullets setting', () => {
    const d = deck();
    d.openMasterView();
    goTo(d, 'two-content');
    noBullets(d);
    d.go(0);
    noBullets(d);
    expect(bulleted(d, 'title-content')).toBe(false);
    d.undo();
    expect(bulleted(d, 'title-content')).toBe(true);
    expect(bulleted(d, 'two-content')).toBe(false);
    d.redo();
    d.undo();
    expect(bulleted(d, 'two-content')).toBe(false);
    // the layout's own change undone too: it follows the master again
    d.undo();
    expect(bulleted(d, 'two-content')).toBe(true);
    d.go(0);
    noBullets(d);
    expect(bulleted(d, 'two-content')).toBe(false);
    d.undo();
    expect(bulleted(d, 'two-content')).toBe(true);
  });

  it('a guide added in the view is undone with the view\'s other changes after it closes', async () => {
    const view = { guides: { x: [480], y: [] }, showGuides: true, showGrid: false, snapGrid: false, spacing: 12 } as never;
    const d = deck();
    d.setHidden(true, [0]);
    const n = d.historyLength;
    d.openMasterView();
    d.setSettings({ ...d.settings, view }, 'Add Guide');
    d.closeMasterView();
    expect(d.settings.view).toEqual(view);
    expect(d.historyLength).toBe(n + 1);
    d.undo();
    expect(d.settings.view).toBeUndefined();
    expect(d.slides[0].hidden).toBe(true);
    d.redo();
    expect((await reopen(d)).settings.view?.guides.x).toEqual([480]);
    // one step too when the master changed as well, and none when nothing did
    d.openMasterView();
    d.go(0);
    noBullets(d);
    d.setSettings({}, 'Remove Guide');
    d.closeMasterView();
    expect(d.historyLength).toBe(n + 2);
    d.undo();
    expect(d.settings.view).toEqual(view);
    expect(d.master.phFmt).toBeUndefined();
    const m = d.historyLength;
    d.openMasterView();
    d.closeMasterView();
    expect(d.historyLength).toBe(m);
  });

  const art = (tag: number): ArtLayer => ({ contents: contentsOf((t) => { t.addShape(picture(pic(tag), 0, 0, 200, 100)); }), xml: [`<p:pic><p:nvPicPr><p:cNvPr id="50" name="Art"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="__REL_0__"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="2540000" cy="1270000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>`], rels: [{ type: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/image', data: pic(tag), ext: 'png' }] });
  const template = (): Deck => {
    const own: LayoutDef = { ...layoutDef(undefined, 'title-content'), id: 'u1', name: 'Section Header' };
    return deck('title-content', { layouts: [own], art: { size: { w: 960, h: 540 }, layouts: { u1: art(5) } } });
  };

  it('Duplicate Layout copies the layout\'s template artwork', async () => {
    const d = template();
    d.openMasterView('u1');
    d.duplicateLayout();
    const id = d.current!.layout;
    expect(id).not.toBe('u1');
    const src = (x: Deck, l: string) => x.master.art?.layouts?.[l]?.contents.shapes[0]?.src;
    expect(src(d, id)).toBe(pic(5));
    d.undo();
    expect(src(d, id)).toBeUndefined();
    d.redo();
    expect(src(d, id)).toBe(pic(5));
    d.closeMasterView();
    const back = await reopen(d);
    const copy = back.master.layouts!.find((l) => l.name === 'Section Header copy')!;
    expect(src(back, copy.id)).toBe(pic(5));
  });

  it('a new layout does not show a deleted layout\'s template artwork', () => {
    const d = template();
    d.openMasterView('u1');
    d.deleteLayout();
    d.closeMasterView();
    d.openMasterView();
    d.insertLayout();
    const id = d.current!.layout;
    expect(id).not.toBe(MASTER_PAGE);
    expect(d.master.art?.layouts?.[id]).toBeUndefined();
  });
});

describe('Slide Size', () => {
  it('motion paths go as far as they did', async () => {
    const d = deck('blank');
    let id = 0;
    d.host.edit('Insert', () => { id = d.host.addShape(panel('#336699')).id; });
    d.slides[0].anims = [{ ...newAnim({ kind: 'shape', id }, 'path'), pathKind: 'custom', path: 'M 0 0 L 0.25 0.1 E' }];
    const end = (x: Deck) => { const p = pathPoints(x.slides[0].anims![0].path!).at(-1)!; return [p.x * x.size.w, p.y * x.size.h].map((v) => Math.round(v)); };
    expect(end(d)).toEqual([240, 54]);
    d.setSize(STANDARD);
    expect(end(d)).toEqual([240, 54]);
    expect(end(await reopen(d))).toEqual([240, 54]);
    d.undo();
    expect(d.slides[0].anims![0].path).toBe('M 0 0 L 0.25 0.1 E');
    d.redo();
    expect(end(d)).toEqual([240, 54]);
    // shrunk with the slide: as much shorter as the drawing is smaller
    d.undo();
    d.setSize(STANDARD, 'fit');
    expect(end(d)).toEqual([180, 41]);
    // and on a slide pasted into a deck of another size
    d.undo();
    const wide = d.copySlides([0]), other = deck('blank');
    other.setSize(STANDARD);
    other.pasteSlides(wide);
    const p = pathPoints(other.current!.anims![0].path!).at(-1)!;
    expect(Math.round(p.x * 720)).toBe(240);
  });

  it('comments stay beside what they are about', async () => {
    const d = deck('blank');
    d.slides[0].comments = [{ id: 1, x: 850, y: 100, author: 'Researcher', initials: 'R', date: '2026-01-01T00:00:00Z', text: 'Here' } as never];
    const at = (x: Deck, i = 0) => x.slides[i].comments!.map((c) => [Math.round(c.x), Math.round(c.y)]);
    d.setSize(STANDARD);
    expect(at(d)).toEqual([[730, 100]]);
    expect(at(await reopen(d))).toEqual([[730, 100]]);
    d.undo();
    expect(at(d)).toEqual([[850, 100]]);
    d.redo();
    expect(at(d)).toEqual([[730, 100]]);
    d.undo();
    const other = deck('blank');
    other.setSize(STANDARD);
    other.pasteSlides(d.copySlides([0]));
    expect(at(other, other.index)).toEqual([[730, 100]]);
  });
});

describe('Slides pasted from another deck of the same size', () => {
  const moved: LayoutDef = { ...layoutDef(undefined, 'title-content'), boxes: layoutDef(undefined, 'title-content').boxes.map((b) => ({ ...b, y: b.y + 0.08, h: b.h - 0.05 })), fmt: { body: { bullet: 'none' } } };
  const box = (d: Deck, ph: 'title' | 'body') => { const c = cap(d.docOf(d.index), ph); const r = placeholderRect(c, textStyles(d.master, d.current!.layout)[ph]); return [r.x1, r.y1, r.x2 - r.x1, r.y2 - r.y1].map((v) => Math.round(v)); };
  const frame = (d: Deck, ph: 'title' | 'body') => { const f = layoutFrames('title-content', d.size, d.master).find((x) => x.ph === ph)!; return [f.x, f.y, f.w, f.h].map((v) => Math.round(v)); };
  const source = () => { const d = deck(); d.host.edit('Fill', () => { d.host.updateCaption(cap(d.host, 'body').id, { runs: [{ text: 'A\nB' }], paras: [{ list: 'bullet' }, { list: 'bullet' }] }); }); return d; };

  it('take this deck\'s places and bullets for their title and text', async () => {
    const from = source(), to = deck('title-content', { layouts: [moved], titleSize: 40 });
    to.pasteSlides(from.copySlides([0]));
    expect(box(to, 'title')).toEqual(frame(to, 'title'));
    expect(box(to, 'body')).toEqual(frame(to, 'body'));
    expect(cap(to.host, 'body').paras).toBeUndefined();
    const back = await reopen(to);
    expect(cap(back.docOf(1), 'body').paras?.some((p) => p.list) ?? false).toBe(false);
    to.undo();
    expect(to.slides).toHaveLength(1);
    to.redo();
    expect(box(to, 'title')).toEqual(frame(to, 'title'));
  });

  it('but a title moved by hand stays, and Keep Source Formatting keeps everything', () => {
    const from = source(), to = deck('title-content', { layouts: [moved] });
    from.host.edit('Move', () => { const c = cap(from.host, 'title'); from.host.updateCaption(c.id, { x: c.x + 60, y: c.y + 90 }); });
    const was = box(from, 'title');
    to.pasteSlides(from.copySlides([0]));
    expect(box(to, 'title')).toEqual(was);
    to.pasteSlides(from.copySlides([0]), true);
    expect(cap(to.host, 'body').paras).toEqual([{ list: 'bullet' }, { list: 'bullet' }]);
  });

  it('a title or text moved straight down, its size and sides as they were, stays too', () => {
    const from = source(), to = deck('title-content', { layouts: [moved] });
    from.host.edit('Move', () => { for (const [ph, by] of [['title', 20], ['body', 80]] as const) { const c = cap(from.host, ph); from.host.updateCaption(c.id, { y: c.y + by }); } });
    const was = [box(from, 'title'), box(from, 'body')];
    to.pasteSlides(from.copySlides([0]));
    expect([box(to, 'title'), box(to, 'body')]).toEqual(was);
  });

  it('with Keep Source Formatting bring the source\'s template artwork and master drawings', async () => {
    const layer = (c: Contents): ArtLayer => ({ contents: c, xml: ['<p:sp/>'], rels: [] });
    const from = deck('title-content', {
      titleColor: '#ffffff', items: contentsOf((t) => { t.addShape(picture(pic(7), 800, 0, 900, 60)); }),
      art: { size: { w: 960, h: 540 }, master: layer(contentsOf((t) => { t.addShape(panel('#102040')); })) },
    });
    from.host.edit('Insert', () => { from.host.addShape(picture(pic(9), 100, 200, 300, 350)); });
    const to = deck();
    to.pasteSlides(from.copySlides([0]), true);
    const seen = (doc: Doc) => shapeOrder([...doc.shapes.values()]).map((s) => s.src ?? s.fillColor);
    expect(seen(to.host)).toEqual(['#102040', pic(7), pic(9)]);
    expect([...to.host.shapes.values()].map((s) => !!s.locked).sort()).toEqual([false, true, true]);
    const back = await reopen(to);
    expect(seen(back.docOf(1))).toEqual(['#102040', pic(7), pic(9)]);
    to.undo();
    expect(to.slides).toHaveLength(1);
    to.redo();
    expect(seen(to.host)).toEqual(['#102040', pic(7), pic(9)]);
    // in the deck they came from nothing is copied: the master draws it
    from.pasteSlides(from.copySlides([0]), true);
    expect(seen(from.host)).toEqual([pic(9)]);
  });
});

describe('Sections and the References slide', () => {
  it('Remove Section & Slides goes to the slide after the ones deleted', () => {
    const d = deck();
    for (let i = 0; i < 5; i++) d.addSlide();
    d.addSection(2, 'Middle');
    d.addSection(4, 'End');
    d.go(3);
    const next = d.slides[4];
    d.removeSection(d.sections[1].id, true);
    expect(d.current).toBe(next);
    expect(d.index).toBe(2);
    d.undo();
    expect(d.index).toBe(3);
    d.redo();
    expect(d.current).toBe(next);
    // the last section: the last slide left
    d.removeSection(d.sections.at(-1)!.id, true);
    expect(d.index).toBe(d.slides.length - 1);
  });

  it('the References slide\'s title follows the theme', async () => {
    const d = deck();
    d.insertRefsSlide(1, { which: 'shown' } as never);
    expect(cap(d.docOf(1), 'title').runs).toEqual([{ text: 'References' }]);
    d.setMaster({ ...d.master, titleColor: '#ffeecc', titleFont: 'Georgia' });
    const back = await reopen(d);
    expect(cap(back.docOf(1), 'title').runs).toEqual([{ text: 'References' }]);
  });
});

describe('Drawing Style', () => {
  const styled = (n: number) => ({ ...ACS_1996, name: 'Mine', bondLength: n });
  const drawn = () => {
    const d = deck();
    d.useMaster({ ...d.master, items: contentsOf((t) => { ring(t, 700, 60, d.master.drawing.bondLength); }), layouts: [withItems('title-content', contentsOf((t) => { ring(t, 200, 60, d.master.drawing.bondLength); }))] });
    return d;
  };
  const lengths = (d: Deck) => [d.master.items!, layoutDef(d.master, 'title-content').items!].map((c) => +bondLength(c).toFixed(2));

  it('restyles the structures on the slide master and its layouts too', async () => {
    const d = drawn(), old = d.master.drawing.bondLength;
    d.setOwnItems([0], true);
    d.setDrawingStyle(styled(20), 'restyle');
    expect(lengths(d)).toEqual([20, 20]);
    // so the slide's copies are still the layout's: Lock Layout Items takes them off
    d.setOwnItems([0], false);
    expect(d.host.atoms.size).toBe(0);
    d.undo();
    d.undo();
    expect(lengths(d)).toEqual([old, old]);
    d.redo();
    expect(lengths(d)).toEqual([20, 20]);
    expect(lengths(await reopen(d))).toEqual([20, 20]);
  });

  it('restyles them from the slide master\'s settings, in Slide Master view and out of it', () => {
    const d = drawn(), old = d.master.drawing.bondLength;
    d.setMaster({ ...d.master, drawing: styled(18) });
    expect(lengths(d)).toEqual([18, 18]);
    d.undo();
    expect(lengths(d)).toEqual([old, old]);
    d.openMasterView();
    d.setMaster({ ...d.master, drawing: styled(22) });
    expect(lengths(d)).toEqual([22, 22]);
    d.undo();
    expect(lengths(d)).toEqual([old, old]);
    d.redo();
    d.closeMasterView();
    expect(lengths(d)).toEqual([22, 22]);
  });
});

describe('Compare and reference lines', () => {
  it('comparing with a presentation left in Slide Master view compares its slides', () => {
    const d = deck();
    d.addSlide('two-content');
    d.addSection(1, 'Results');
    d.openMasterView();
    const theirs = otherVersionOfDeck(d);
    expect(theirs.slides.map((s) => s.layout)).toEqual(['title-content', 'two-content']);
    expect(theirs.sectionCounts()?.map((s) => s.name)).toEqual(['Default Section', 'Results']);
    expect(d.inMasterView).toBe(true);
  });

  it('a reference line never starts with the comma after a bold year', () => {
    const measure = (t: string, s: number) => t.length * s * 0.5;
    const lines = layoutEntries([{ id: 'a', label: '', pieces: [{ text: 'Example Journal ' }, { text: '2020', bold: true }, { text: ', ' }, { text: '12', italic: true }, { text: ', 345.' }] }], 100, 10, measure);
    expect(lines.map((l) => l.pieces.map((p) => p.text).join(''))).toEqual(['Example Journal', '2020, 12, 345.']);
    // each piece where the one before it ends
    expect(lines[1].pieces.map((p) => p.x)).toEqual([0, 20, 30, 40]);
    expect(lines[1].width).toBe(70);
  });
});

describe('Slide Zoom', () => {
  it('a saved presentation shows the slide a zoom goes to as it is now', async () => {
    const now = new Uint8Array([...HEAD, 0x4e, 0x4f, 0x57]);
    const ctx = new Proxy<Record<string, unknown>>({}, { get: (t, k: string) => (k in t ? t[k] : () => ({ width: 0 })), set: (t, k: string, v) => { t[k] = v; return true; } });
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => ctx as unknown as CanvasRenderingContext2D);
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockImplementation(() => `data:image/png;base64,${b64(now)}`);
    const hooks: Partial<WorkspaceHooks> = {
      leave: () => {}, enter: () => {}, changed: () => {}, flash: () => {}, pptx: opts, measure: (t: string, s: number) => t.length * s * 0.5,
    };
    const ws = new Workspace(new Doc(), hooks as WorkspaceHooks);
    ws.newSlides();
    const d = ws.active.deck!;
    d.addSlide('title-content');
    d.go(0);
    d.host.edit('Insert Slide Zoom', () => { d.host.addShape({ ...picture(pic(1), 100, 100, 300, 220), link: `#slide=${d.slides[1].id}`, zoom: {} }); });
    const n = d.historyLength;
    const { data } = await ws.encode(ws.active, 'Talk.pptx');
    const media = Object.entries(unzipSync(data as Uint8Array)).filter(([k]) => /media\//.test(k)).map(([, b]) => b64(b));
    expect(media).toContain(b64(now));
    // (only its picture is fresh: nothing to undo)
    expect(d.historyLength).toBe(n);
  });
});
