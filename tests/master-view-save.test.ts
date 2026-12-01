// @vitest-environment jsdom
//
// Saving while Slide Master view is open saves the master and layouts as the view's pages have
// them (issue #403): the file used to get the master from before the view opened, and the tab
// counted as saved, so closing it (or the app) lost the view's changes without asking.

import { describe, expect, it } from 'vitest';
import { Doc, type Caption } from '../src/model';
import { Workspace, type Tab, type WorkspaceHooks } from '../src/workspace';
import { type PptxOptions } from '../src/io/pptx-write';
import { readPptx } from '../src/io/pptx-read';
import { Deck, defaultMaster, deckLayouts, layoutDef } from '../src/deck/deck';
import { MASTER_PAGE } from '../src/deck/master-view';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 40, 0, 0, 0, 30]);
const pptx: PptxOptions = { async picture() { return null; }, async svgToPng() { return PNG; } };

function workspace(): Workspace {
  const hooks = {
    leave: () => {}, enter: () => {}, changed: () => {}, flash: () => {},
    pptx,
    measure: (t: string, s: number) => t.length * s * 0.5,
  } as unknown as WorkspaceHooks;
  return new Workspace(new Doc(), hooks);
}

const ph = (doc: Doc, kind: Caption['ph']) => [...doc.captions.values()].find((c) => c.ph === kind)!;

describe('Saving in Slide Master view', () => {
  it('saves the master and layouts as the view has them, and leaves the view and the slides as they were', async () => {
    const ws = workspace();
    const tab = ws.newSlides();
    const d = tab.deck!;
    d.addSlide('title-content');
    const slidesBefore = JSON.stringify(d.slides.map((s, i) => [s.layout, d.docOf(i).contents()]));
    d.openMasterView();
    // the master's page: a new title font, and a shape drawn on Title and Content's page
    d.go(0);
    const t = ph(d.host, 'title');
    d.host.edit('Format', () => d.host.updateCaption(t.id, { runs: t.runs.map((r) => ({ ...r, font: 'Georgia' })) }));
    d.go(d.slides.findIndex((s) => s.layout === 'title-content'));
    d.host.edit('Shape', () => d.host.addShape({ kind: 'rect', x1: 10, y1: 500, x2: 100, y2: 530, color: '#336699', fill: '#336699', width: 1 } as never));
    const edits = d.edits;
    const index = d.index;
    const undoSteps = d.canUndo();

    const { data } = await ws.encode(tab, 'Talk.pptx');
    const back = readPptx(data as Uint8Array);
    expect(back.slides.map((s) => s.layout)).toEqual(['title', 'title-content']);
    expect(back.master.titleFont).toBe('Georgia');
    expect(layoutDef(back.master, 'title-content').items?.shapes).toHaveLength(1);

    // the view is still open, on the same page, with nothing new to undo and nothing counted as a change
    expect(d.inMasterView).toBe(true);
    expect(d.slides[0].layout).toBe(MASTER_PAGE);
    expect(d.index).toBe(index);
    expect(d.edits).toBe(edits);
    expect(d.canUndo()).toBe(undoSteps);
    expect(d.master.titleFont).toBe('Georgia');
    // the deck's own slides and master are untouched until the view closes
    expect(d.outOfView(() => d.master.titleFont)).toBe(defaultMaster().titleFont);
    expect(d.outOfView(() => JSON.stringify(d.slides.map((s, i) => [s.layout, d.docOf(i).contents()])))).toBe(slidesBefore);

    // closing the view still applies the changes, in one undo step
    d.closeMasterView();
    expect(d.master.titleFont).toBe('Georgia');
    d.undo();
    expect(d.master.titleFont).toBe(defaultMaster().titleFont);
  });

  // Saving in the view writes the same slides as closing the view and then saving would: the
  // slides follow the layouts as Close Master View makes them follow.
  const saved = async (ws: Workspace, tab: Tab) => readPptx((await ws.encode(tab, 'Talk.pptx')).data as Uint8Array);
  // (the file reopened as a deck, so each slide's drawing is a document)
  const slidesOf = (back: ReturnType<typeof readPptx>) => {
    const d = new Deck(new Doc());
    d.load(back.slides.map((s) => d.makeSlide(s.layout, s.contents, s.notes, s, back.master)), back.size, back.master, back.sections, back.settings);
    return d.slides.map((s, i) => ({
      layout: s.layout,
      ownItems: !!s.ownItems,
      shapes: d.docOf(i).shapes.size,
      boxes: [...d.docOf(i).captions.values()].filter((c) => c.ph).map((c) => [c.ph, Math.round(c.x), Math.round(c.y)]).sort(),
    }));
  };
  async function sameAsClosing(ws: Workspace, tab: Tab): Promise<ReturnType<typeof slidesOf>> {
    const d = tab.deck!;
    const inView = slidesOf(await saved(ws, tab));
    d.closeMasterView();
    const closed = slidesOf(await saved(ws, tab));
    expect(inView).toEqual(closed);
    return inView;
  }
  const goTo = (d: Deck, layout: string) => d.go(d.slides.findIndex((s) => s.layout === layout));
  const bodyAt = (d: Deck, i: number) => d.outOfView(() => { const b = ph(d.docOf(i), 'body'); return [Math.round(b.x), Math.round(b.y)]; });

  it('saves slides that follow a layout placeholder moved in the view', async () => {
    const ws = workspace();
    const tab = ws.newSlides();
    const d = tab.deck!;
    d.addSlide('title-content');
    const [x, y] = bodyAt(d, 1);
    d.openMasterView();
    goTo(d, 'title-content');
    const b = ph(d.host, 'body');
    d.host.edit('Move', () => d.host.updateCaption(b.id, { x: b.x + 100, y: b.y + 50 }));
    const slides = await sameAsClosing(ws, tab);
    expect(slides[1].boxes).toContainEqual(['body', x + 100, y + 50]);
  });

  it('saves slides with their own copies of the layout items after Unlock Layout Items in the view', async () => {
    const ws = workspace();
    const tab = ws.newSlides();
    const d = tab.deck!;
    d.addSlide('title-content');
    d.openMasterView();
    goTo(d, 'title-content');
    d.host.edit('Shape', () => d.host.addShape({ kind: 'rect', x1: 10, y1: 500, x2: 100, y2: 530, color: '#336699', fill: '#336699', width: 1 } as never));
    d.closeMasterView();
    d.openMasterView();
    d.setItemsLocked(false);
    const slides = await sameAsClosing(ws, tab);
    expect(slides[1]).toMatchObject({ layout: 'title-content', ownItems: true, shapes: 1 });
  });

  it('saves the slides of a layout deleted in the view on Title and Content', async () => {
    const ws = workspace();
    const tab = ws.newSlides();
    const d = tab.deck!;
    d.addSlide('title-content');
    const [x, y] = bodyAt(d, 1);
    d.openMasterView();
    d.insertLayout();
    const id = d.current!.layout;
    const b = ph(d.host, 'body');
    d.host.edit('Move', () => d.host.updateCaption(b.id, { x: b.x + 200, y: b.y + 150 }));
    d.closeMasterView();
    d.setLayout(id, 1);
    expect(bodyAt(d, 1)).toEqual([x + 200, y + 150]);
    d.openMasterView();
    goTo(d, id);
    expect(d.deleteLayout()).toBe(true);
    const slides = await sameAsClosing(ws, tab);
    expect(slides[1].layout).toBe('title-content');
    expect(slides[1].boxes).toContainEqual(['body', x, y]);
  });

  it('saves a layout renamed in the view', async () => {
    const ws = workspace();
    const tab = ws.newSlides();
    const d = tab.deck!;
    d.addSlide('title-content');
    d.openMasterView('title-content');
    expect(d.pageLayout()?.id).toBe('title-content');
    d.setLayoutMeta({ name: 'Renamed Layout' }, 'Rename Layout');
    const back = await saved(ws, tab);
    expect(deckLayouts(back.master).map((l) => l.name)).toContain('Renamed Layout');
    expect(d.pageLayout()?.name).toBe('Renamed Layout');
  });

  it('saves a master setting changed in the view', async () => {
    const ws = workspace();
    const tab = ws.newSlides();
    const d = tab.deck!;
    d.openMasterView();
    d.setMaster({ ...d.master, accent: '#336699' });
    expect((await saved(ws, tab)).master.accent).toBe('#336699');
    expect(d.inMasterView).toBe(true);
  });

  it('still saves a deck that is not in the view as before', async () => {
    const ws = workspace();
    const tab = ws.newSlides();
    const d = tab.deck!;
    d.addSlide('title-content');
    const edits = d.edits;
    const back = await saved(ws, tab);
    expect(back.slides.map((s) => s.layout)).toEqual(['title', 'title-content']);
    expect(d.edits).toBe(edits);
    expect(d.canUndo()).toBe(true);
  });
});
